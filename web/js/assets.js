// Loads every GLB listed in the build manifest (web/assets/**, copied to dist/assets/**).
// Models are addressed by their path without extension: 'plane', 'cc0/boulder_01', 'veg/palm_a', ...
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import MANIFEST from './generated/asset_manifest.js';

export const ASSET_BASE = 'assets/';
export const MANIFEST_DATA = MANIFEST;
const cache = new Map();
let maxAniso = 8;
export function setMaxAnisotropy(n) { maxAniso = n || 8; }
// Low and Medium quality keep the models' textures smaller: it saves several hundred MB of video memory. Read once, while loading.
let maxTexture = Infinity;
export function setTextureLimit(quality) { maxTexture = { low: 512, medium: 1024 }[quality] || Infinity; }
async function shrink(root) {
  if (maxTexture === Infinity) return; const todo = new Set();
  root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m?.[k]?.image?.width > maxTexture) todo.add(m[k]); });
  const done = new Map();
  for (const t of todo) {
    const im = t.image, w = maxTexture, h = Math.max(1, Math.round(im.height * w / im.width));
    try { if (!done.has(im)) done.set(im, await createImageBitmap(im, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })); t.image = done.get(im); t.needsUpdate = true; } catch { /* keep the full size */ }
  }
  for (const im of done.keys()) im.close?.();
}

// The artifact host doesn't serve .glb files, so its build ships each model as base64 text (`name.glb.b64.txt`)
// and sets window.__STRANDED_WRAP. Decoding gives back the same bytes.
const WRAPPED = typeof window !== 'undefined' && !!window.__STRANDED_WRAP;

async function readAll(res, onBytes, scale = 1) {
  if (!res.body || !res.body.getReader) { const b = new Uint8Array(await res.arrayBuffer()); onBytes?.(b.byteLength * scale); return b; }
  const reader = res.body.getReader();
  const chunks = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); n += value.byteLength; onBytes?.(value.byteLength * scale);
  }
  const out = new Uint8Array(n); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  return out;
}

// fetch a file, reporting bytes as they arrive
export async function fetchBytes(rel, onBytes) {
  if (WRAPPED && rel.endsWith('.glb')) {
    const res = await fetch(ASSET_BASE + rel + '.b64.txt');
    if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
    const bin = atob(new TextDecoder().decode(await readAll(res, onBytes, 0.75)));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  const res = await fetch(ASSET_BASE + rel);
  if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
  return (await readAll(res, onBytes)).buffer;
}

// decode an image file from the asset folder into an ImageBitmap (no premultiply, no colour conversion)
export async function fetchBitmap(rel, onBytes, opts = {}) {
  const buf = await fetchBytes(rel, onBytes);
  const type = rel.endsWith('.png') ? 'image/png' : rel.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  return createImageBitmap(new Blob([buf], { type }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: opts.flipY ? 'flipY' : 'none', ...(opts.size ? { resizeWidth: opts.size, resizeHeight: opts.size, resizeQuality: 'high' } : {}) });
}

function prepare(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      if (m.transparent && m.alphaTest === 0) m.depthWrite = false;
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[k]) m[k].anisotropy = maxAniso;
    }
  });
}

// Loads all models. onProgress(fraction, label) is driven by bytes received.
// `extraBytes` lets the caller reserve part of the bar for textures it loads afterwards.
export async function loadAssets(onProgress) {
  const loader = new GLTFLoader();
  const items = MANIFEST.models;
  const total = items.reduce((a, it) => a + it.bytes, 0) || 1;
  let got = 0; let last = '';
  const report = () => onProgress?.(got / total, `${last} · ${(got / 1048576).toFixed(0)} of ${(total / 1048576).toFixed(0)} MB`);
  const queue = items.slice();
  const worker = async () => {
    while (queue.length) {
      const it = queue.shift();
      try {
        const buf = await fetchBytes(it.url, (n) => { got += n; last = it.name.split('/').pop().replace(/_/g, ' '); report(); });
        const base = ASSET_BASE + it.url.slice(0, it.url.lastIndexOf('/') + 1);
        const gltf = await new Promise((resolve, reject) => loader.parse(buf, base, resolve, reject));
        const root = gltf.scene;
        root.userData.animations = gltf.animations || [];
        prepare(root); await shrink(root);
        cache.set(it.name, root);
      } catch (e) {
        console.warn('[assets] failed to load', it.name, e);
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

export function assetNames(prefix = '') { return [...cache.keys()].filter((k) => k.startsWith(prefix)); }
export function assetAnimations(name) { return cache.get(name)?.userData.animations || []; }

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

// Clone for skinned / animated models (rebinds skeletons). Materials stay shared unless `unique`.
export function cloneSkinned(name, unique = false) {
  const src = cache.get(name);
  if (!src) return null;
  const obj = skeletonClone(src);
  obj.userData.animations = src.userData.animations || [];
  if (unique) obj.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone(); });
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
