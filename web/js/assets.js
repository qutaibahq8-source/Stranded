// Loads the Blender-made GLB models that the build step embeds as base64.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import EMBEDDED from './generated/assets_embedded.js';

const cache = new Map();

function b64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export async function loadAssets(onProgress) {
  const loader = new GLTFLoader();
  const names = Object.keys(EMBEDDED);
  let done = 0;
  for (const name of names) {
    try {
      const gltf = await new Promise((resolve, reject) => loader.parse(b64ToArrayBuffer(EMBEDDED[name]), '', resolve, reject));
      const root = gltf.scene;
      root.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (!m) continue;
            if (m.transparent || m.opacity < 1) { m.depthWrite = false; }
            if (m.map) m.map.anisotropy = 4;
          }
        }
      });
      cache.set(name, root);
    } catch (e) {
      console.warn('[assets] failed to parse', name, e);
    }
    done++;
    onProgress?.(done / Math.max(1, names.length), name);
    // yield so the loading bar can paint
    await new Promise((r) => setTimeout(r, 0));
  }
}

export function hasAsset(name) { return cache.has(name); }

// Returns a deep clone (materials shared) or null when the asset is missing.
export function cloneAsset(name) {
  const src = cache.get(name);
  if (!src) return null;
  return src.clone(true);
}

// Like cloneAsset but materials are cloned too (for per-instance tinting / fading).
export function cloneAssetUnique(name) {
  const obj = cloneAsset(name);
  if (!obj) return null;
  obj.traverse((o) => {
    if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
  });
  return obj;
}

export function getAssetSource(name) { return cache.get(name) || null; }

// Flattens an asset into [{ geometry (baked to root space), material }] grouped by material,
// for InstancedMesh use. Optionally excludes nodes by name.
export function bakeAssetParts(name, { exclude = [] } = {}) {
  const src = cache.get(name);
  if (!src) return null;
  src.updateMatrixWorld(true);
  const byMat = new Map();
  src.traverse((o) => {
    if (!o.isMesh) return;
    let p = o; let skip = false;
    while (p) { if (exclude.includes(p.name)) { skip = true; break; } p = p.parent; }
    if (skip) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const g = o.geometry;
    if (mats.length === 1 || !g.groups?.length) {
      const geo = g.clone().applyMatrix4(o.matrixWorld);
      pushPart(byMat, mats[0], geo);
    } else {
      for (const grp of g.groups) {
        const geo = extractGroup(g, grp).applyMatrix4(o.matrixWorld);
        pushPart(byMat, mats[grp.materialIndex], geo);
      }
    }
  });
  const out = [];
  for (const [mat, geos] of byMat) {
    const merged = mergeSimple(geos);
    out.push({ geometry: merged, material: mat });
  }
  return out;
}

function pushPart(map, mat, geo) {
  if (!map.has(mat)) map.set(mat, []);
  map.get(mat).push(geo);
}

function extractGroup(g, grp) {
  const idx = g.index;
  const out = new THREE.BufferGeometry();
  for (const k of Object.keys(g.attributes)) out.setAttribute(k, g.attributes[k]);
  if (idx) {
    const arr = idx.array.slice(grp.start, grp.start + grp.count);
    out.setIndex(new THREE.BufferAttribute(arr, 1));
  }
  return out.toNonIndexed ? out : out;
}

// Merge geometries that share attribute layout (position/normal/uv/color subset).
export function mergeSimple(geos) {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const names = ['position', 'normal', 'uv', 'color'].filter((n) => parts.every((p) => p.attributes[n]));
  let total = 0;
  for (const p of parts) total += p.attributes.position.count;
  const merged = new THREE.BufferGeometry();
  for (const n of names) {
    const size = parts[0].attributes[n].itemSize;
    const arr = new Float32Array(total * size);
    let off = 0;
    for (const p of parts) {
      const a = p.attributes[n];
      for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) arr[(off + i) * size + c] = a.getComponent(i, c);
      off += a.count;
    }
    merged.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}
