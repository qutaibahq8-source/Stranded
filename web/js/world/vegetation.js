// Instanced vegetation + harvestable resource nodes + GPU grass.
import * as THREE from 'three';
import { bakeAssetParts, hasAsset } from '../assets.js';
import { heightAt, normalAt, POOL, AIRSTRIP, LAVA, GRID, LAND_EXTENT, regionAt, MOTU } from './heightfield.js';
import { plantationPalms, mangroveTrees, CLEARINGS } from './regions.js';
import { mulberry32, Simplex2, smoothstep, clamp } from '../util/noise.js';
import { POIS, WORLD } from '../data.js';
import { patchVegMaterial, vegDepthMaterial, vegUniforms, dedupeTextures } from './vegmaterial.js';
import { loadImpostorSet, makeImpostorMesh } from './vegimpostor.js';

// floors the player has laid: no grass grows through them (x, z, cos, sin of the nearest 24)
const PADS = `
          uniform vec4 uPads[24]; uniform int uPadN;
          float pads(vec2 p, float r) { for (int i = 0; i < 24; i++) { if (i >= uPadN) break; vec4 k = uPads[i]; vec2 d = p - k.xy; if (abs(d.x * k.z - d.y * k.w) < r && abs(d.x * k.w + d.y * k.z) < r) return 0.0; } return 1.0; }`;
const CELL = 160;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export const NODE_TYPES = {
  palm:   { name: 'Palm Tree',  hp: 10, gather: 'hit', yields: 'wood',  colR: 0.32, top: 12, respawn: 600 },
  tree:   { name: 'Jungle Tree',hp: 14, gather: 'hit', yields: 'wood',  colR: 0.55, top: 14, respawn: 720 },
  bush:   { name: 'Bush',       hp: 1,  gather: 'use', yields: 'fiber', colR: 0,    top: 1.4, respawn: 300 },
  berry:  { name: 'Berry Bush', hp: 1,  gather: 'use', yields: 'berries', colR: 0,  top: 1.4, respawn: 360 },
  fern:   { name: 'Fern',       hp: 1,  gather: 'use', yields: 'fiber', colR: 0,    top: 1.0, respawn: 240 },
  rock:   { name: 'Boulder',    hp: 12, gather: 'hit', yields: 'stone', colR: 1.0,  top: 1.6, respawn: 900 },
};

export class Vegetation {
  constructor(scene, collision, settings) {
    this.scene = scene;
    this.collision = collision;
    this.group = new THREE.Group(); this.group.name = 'vegetation';
    scene.add(this.group);
    this.cells = new Map();
    this.nodes = [];
    this.nodeHash = new Map();
    this.windUniforms = vegUniforms; // shared with web/assets/veg materials (uTime, uWind, uWindDir)
    this.density = settings.vegetation;
    this.viewDistance = settings.viewDistance;
    this.hiDist = 190;
    this.impDist = 420; // veg palms/trees switch from _lod1 meshes to impostors beyond this
    this.nearDist = 70; // full-detail meshes only for instances closer than this
    this.noise = new Simplex2(555);
    this.patchedMats = new WeakSet();
  }

  async build(onProgress) {
    const kinds = this.buildKinds();
    this.impostors = await this.loadImpostors();
    const rand = mulberry32(2024);
    const D = this.density;
    const exclusions = POIS.map((p) => ({ x: p.x, z: p.z, r: p.radius * (p.id === 'crash_lagoon' ? 0.35 : 0.7) }));
    exclusions.push({ x: POOL.x, z: POOL.z, r: POOL.r + 3 }, { x: LAVA.x, z: LAVA.z, r: 80 }, ...CLEARINGS);
    const excluded = (x, z) => {
      for (const e of exclusions) if ((x - e.x) ** 2 + (z - e.z) ** 2 < e.r * e.r) return true;
      // airstrip
      const abx = AIRSTRIP.bx - AIRSTRIP.ax, abz = AIRSTRIP.bz - AIRSTRIP.az;
      const t = Math.max(0, Math.min(1, ((x - AIRSTRIP.ax) * abx + (z - AIRSTRIP.az) * abz) / (abx * abx + abz * abz)));
      if (Math.hypot(x - (AIRSTRIP.ax + abx * t), z - (AIRSTRIP.az + abz * t)) < AIRSTRIP.halfWidth + 6) return true;
      return false;
    };
    const jungle = (x, z) => this.noise.fbm(x * 0.006, z * 0.006, 3) * 0.5 + 0.5;
    const R = LAND_EXTENT + 10;
    // the new land has its own planting: palm rows on the estate, mangroves on the mud
    const special = (x, z, h) => { const g = regionAt(x, z); return g.plantation > 0.5 && h > 3.5 && h < 24 ? 'estate' : g.mangroves > 0.45 && h < 2.6 ? 'mud' : null; };
    // ~30% more land than the original island: plant proportionally more
    const AF = 1.3;
    const scatter = (kind, count, accept, scaleRange, opts = {}) => {
      let placed = 0, tries = 0;
      while (placed < count && tries < count * 30) {
        tries++;
        const x = (rand() * 2 - 1) * R, z = (rand() * 2 - 1) * R;
        const h = heightAt(x, z);
        if (h < (opts.minH ?? 1.0) || h > (opts.maxH ?? 140)) continue;
        if (excluded(x, z)) continue;
        const n = normalAt(x, z);
        if (1 - n.y > (opts.maxSlope ?? 0.3)) continue;
        if (!accept(x, z, h, rand)) continue;
        const s = scaleRange[0] + rand() * (scaleRange[1] - scaleRange[0]);
        let rotY = rand() * Math.PI * 2;
        let tiltX = 0, tiltZ = 0;
        if (opts.lean) { // palms lean toward open sky / the sea
          const r = Math.hypot(x, z) || 1;
          const lean = opts.lean * (0.4 + rand() * 0.6) * smoothstep(20, 4, h);
          tiltX = (z / r) * lean; tiltZ = -(x / r) * lean;
          tiltX += (rand() - 0.5) * 0.12; tiltZ += (rand() - 0.5) * 0.12;
        }
        let variant;
        if (opts.pick) {
          const o = opts.pick(x, z, h, rand);
          variant = o.variant;
          if (o.rotY !== undefined) { rotY = o.rotY; tiltX = o.tiltX ?? tiltX; tiltZ = o.tiltZ ?? tiltZ; }
        }
        this.addInstance(kind, x, h - (opts.sink ?? 0.15), z, rotY, s, tiltX, tiltZ, rand, variant);
        placed++;
      }
    };
    onProgress?.(0.1, 'Planting palms');
    const pk = kinds.palm;
    if (pk.veg) {
      // veg/palm_* are real-scale coconut palms (tall ~18 m, medium ~11.5 m, beach_lean ~13.7 m leaning toward +Z)
      const iTall = pk.names.indexOf('palm_tall'), iMed = pk.names.indexOf('palm_medium'), iLean = pk.names.indexOf('palm_beach_lean');
      const pick = (x, z, h, r) => {
        if (iLean >= 0 && h < 6 && r() < 0.32) // beach palms lean out over the sand, toward the sea
          return { variant: iLean, rotY: Math.atan2(x, z) + (r() - 0.5) * 0.7, tiltX: 0, tiltZ: 0 };
        const tall = h < 25 ? 0.55 : 0.35;
        return { variant: r() < tall ? Math.max(iTall, 0) : Math.max(iMed, 0) };
      };
      scatter('palm', Math.round(900 * AF * D), (x, z, h, r) => !special(x, z, h) && (h < 30 ? r() < 0.9 : r() < 0.18 * (1 - jungle(x, z))), [0.82, 1.1], { minH: 1.3, maxH: 70, lean: 0.16, maxSlope: 0.25, pick });
      // the copra estate: palms in rows, all the same age, a few leaning after the cyclone
      onProgress?.(0.2, 'Planting the estate');
      const iRow = [Math.max(iTall, 0), Math.max(iMed, 0)];
      for (const p of plantationPalms()) {
        if (D < 1 && rand() > 0.55 + D * 0.45) continue;
        this.addInstance('palm', p.x, p.h - 0.15, p.z, p.rot, p.s * 1.02, Math.cos(p.leanDir) * p.lean, Math.sin(p.leanDir) * p.lean, rand, iRow[p.s > 0.97 ? 0 : 1]);
      }
      // Smugglers' Cove: palms left standing among the shacks and along the top of the beach
      const cr = mulberry32(4711);
      for (const [x, z, k] of [[424, 36, 1], [433, 29.5, 0], [449, 31, 1], [463, 33.5, 2], [418.5, 48, 0], [416.5, 74, 1], [423, 84.5, 0], [442, 93, 1], [452, 92.5, 0], [471, 88, 2], [476.5, 84, 2], [441, 55, 1], [456.5, 78, 1], [471, 53.5, 2], [434.5, 60.5, 0]]) {
        const h = heightAt(x, z), lean = k === 2 && iLean >= 0;
        this.addInstance('palm', x, h - 0.15, z, lean ? 1.5 + (cr() - 0.5) * 0.7 : cr() * 6.28, 0.78 + cr() * 0.3, lean ? 0 : (cr() - 0.5) * 0.16, lean ? 0 : (cr() - 0.5) * 0.16, rand, lean ? iLean : k ? Math.max(iMed, 0) : Math.max(iTall, 0));
      }
      // Motu Iti: a dozen wind-bent palms on the islet, clear of the airmen's camp, leaning off the trades
      const mr = mulberry32(905), RM = Math.max(MOTU.rx, MOTU.rz);
      for (let k = 0, n = 0; k < 600 && n < 14; k++) {
        const x = MOTU.x + (mr() - 0.5) * 2 * RM, z = MOTU.z + (mr() - 0.5) * 2 * RM, h = heightAt(x, z);
        if (h < 1.0 || Math.hypot(x - MOTU.x, z - MOTU.z - 3) < 13) continue;
        const out = Math.atan2(x - MOTU.x, z - MOTU.z);
        if (iLean >= 0 && mr() < 0.6) this.addInstance('palm', x, h - 0.15, z, out + (mr() - 0.5) * 0.6, 0.85 + mr() * 0.3, 0, 0, rand, iLean);
        else this.addInstance('palm', x, h - 0.15, z, mr() * 6.28, 0.85 + mr() * 0.3, Math.sin(out) * 0.1, Math.cos(out) * 0.1, rand, Math.max(iMed, 0));
        n++;
      }
    } else {
      scatter('palm', Math.round(900 * D), (x, z, h, r) => h < 30 ? r() < 0.9 : r() < 0.18 * (1 - jungle(x, z)), [0.85, 1.25], { minH: 1.3, maxH: 70, lean: 0.32, maxSlope: 0.25 });
    }
    await tick();
    onProgress?.(0.3, 'Growing the jungle');
    // veg/tree_tropical_a (~12 m tiered almond) / _b (~12 m buttressed dome) are real scale
    scatter('tree', Math.round(1100 * AF * D), (x, z, h, r) => h > 6 && !special(x, z, h) && r() < smoothstep(0.35, 0.65, jungle(x, z)) * (1 - smoothstep(90, 130, h)), kinds.tree.veg ? [0.8, 1.2] : [0.8, 1.3], { minH: 6, maxH: 130, maxSlope: 0.32 });
    // mangroves: small trees raised on prop roots over the mud (the roots are drawn by the stilt-root mesh)
    if (kinds.tree.veg) for (const t of mangroveTrees()) {
      if (D < 1 && rand() > 0.6 + D * 0.4) continue;
      this.addInstance('tree', t.x, Math.max(t.h, 0.1) + 1.1 * t.s / 0.5, t.z, t.rot, t.s, (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.08, rand);
      t.planted = true;
    }
    await tick();
    onProgress?.(0.5, 'Undergrowth');
    if (kinds.bush.veg) {
      // understory: veg/banana_a, banana_b (~3.5 m), alocasia (~1.6 m), palm_young (~2.8 m), weighted
      const w = { banana_a: 0.2, banana_b: 0.25, alocasia: 0.38, palm_young: 0.17 };
      const cum = []; let acc = 0;
      for (const n of kinds.bush.names) { acc += w[n] ?? 0.25; cum.push(acc); }
      const pick = (x, z, h, r) => { const t = r() * acc; let i = 0; while (i < cum.length - 1 && t > cum[i]) i++; return { variant: i }; };
      scatter('bush', Math.round(1700 * AF * D), (x, z, h, r) => r() < (special(x, z, h) === 'estate' ? 0.12 : 0.4 + 0.6 * jungle(x, z)), [0.72, 1.15], { minH: 3, maxH: 140, maxSlope: 0.4, sink: 0.1, pick });
    } else {
      scatter('bush', Math.round(1700 * D), (x, z, h, r) => r() < 0.4 + 0.6 * jungle(x, z), [0.7, 1.4], { minH: 3, maxH: 140, maxSlope: 0.4, sink: 0.1 });
    }
    scatter('berry', Math.round(260 * AF * D + 40), (x, z, h, r) => r() < 0.6, [0.8, 1.2], { minH: 5, maxH: 100, maxSlope: 0.35, sink: 0.1 });
    scatter('fern', Math.round(2300 * AF * D), (x, z, h, r) => r() < jungle(x, z) * (special(x, z, h) === 'estate' ? 0.25 : 1.2), kinds.fern.veg ? [0.8, 1.7] : [0.7, 1.5], { minH: 4, maxH: 120, maxSlope: 0.45, sink: 0.05 });
    await tick();
    onProgress?.(0.7, 'Placing rocks');
    scatter('rock', Math.round(380 * AF * D + 60), (x, z, h, r) => r() < 0.6, [0.7, 2.4], { minH: 0.4, maxH: 240, maxSlope: 0.7, sink: 0.4 });
    // rocks in the lagoon shallows and around the crater
    scatter('rock', 60, (x, z, h) => true, [0.5, 1.6], { minH: -2.5, maxH: 0.3, maxSlope: 0.5, sink: 0.3 });
    await tick();
    onProgress?.(0.85, 'Finalizing foliage');
    for (const cell of this.cells.values()) this.finalizeCell(cell, kinds);
    if (hasAsset('veg/grass_clump')) this.buildCardGrass(); else this.buildGrass();
    onProgress?.(1, 'Foliage ready');
  }

  // Build per-kind part lists for hi and lo detail.
  buildKinds() {
    const kinds = {};
    const mk = (kind, assetNames, loFn, fallbackFn) => {
      const variants = [];
      for (const a of assetNames) {
        const parts = hasAsset(a) ? bakeAssetParts(a) : null;
        if (parts?.length) variants.push(parts);
      }
      if (!variants.length) variants.push(fallbackFn());
      for (const v of variants) for (const p of v) this.patchFoliage(p.material, kind);
      kinds[kind] = { variants, lo: loFn(variants[0]) };
      for (const p of kinds[kind].lo) this.patchFoliage(p.material, kind);
    };
    // Photoreal web/assets/veg/* models: real-world scale, a matching <name>_lod1 per variant, wind weights in COLOR_0.
    // names: 'asset' or ['asset', windKind] (wind kinds: see WIND_PRESETS in vegmaterial.js)
    const mkVeg = (kind, names, defWind) => {
      const variants = [], los = [], used = [];
      for (const entry of names) {
        const [n, wind] = Array.isArray(entry) ? entry : [entry, defWind];
        const parts = hasAsset('veg/' + n) ? bakeAssetParts('veg/' + n) : null;
        if (!parts?.length) continue;
        const lo = hasAsset(`veg/${n}_lod1`) ? bakeAssetParts(`veg/${n}_lod1`) : null;
        for (const p of [...parts, ...(lo || [])]) this.prepVegMaterial(p.material, wind);
        variants.push(parts); los.push(lo); used.push(n);
      }
      if (!variants.length) return false;
      kinds[kind] = { variants, los, lo: null, names: used, veg: true };
      return true;
    };
    this.mkVeg = mkVeg;
    if (!mkVeg('palm', ['palm_tall', 'palm_medium', 'palm_beach_lean'], 'palm')) mk('palm', ['palm_a', 'palm_b'], (v) => loPalm(v), fallbackPalm);
    if (!mkVeg('tree', ['tree_tropical_a', 'tree_tropical_b'], 'tree')) mk('tree', ['tree_broadleaf'], (v) => loTree(v), fallbackTree);
    if (!mkVeg('bush', [['banana_a', 'banana'], ['banana_b', 'banana'], ['alocasia', 'plant'], ['palm_young', 'palm']], 'plant')) mk('bush', ['bush'], (v) => v, fallbackBush);
    mk('berry', ['bush'], (v) => v, fallbackBush);
    if (!mkVeg('fern', ['fern'], 'plant')) mk('fern', ['fern'], (v) => v, fallbackFern);
    // boulders you can break up: photo-scanned, fitted to the size of their collider
    const scans = SCANS.filter(([n]) => hasAsset('cc0/' + n)).map(([n, c]) => scannedRock(n, c));
    kinds.rock = scans.length ? { variants: scans.map((r) => r.hi), los: scans.map((r) => r.lo), lo: null } : { variants: [fallbackRock(1), fallbackRock(2), fallbackRock(3)], lo: null };
    this.kinds = kinds;
    return kinds;
  }

  prepVegMaterial(mat, wind) {
    if (!mat || this.patchedMats.has(mat)) return;
    this.patchedMats.add(mat);
    dedupeTextures(mat);
    patchVegMaterial(mat, { kind: wind });
  }

  patchFoliage(mat, kind) {
    if (!mat || this.patchedMats.has(mat)) return;
    this.patchedMats.add(mat);
    const name = (mat.name || '').toLowerCase();
    const leafy = /leaf|frond|foliage|canopy|fern|bush|green/.test(name) || (mat.color && mat.color.g > mat.color.r * 1.15 && mat.color.g > mat.color.b);
    if (leafy) { mat.side = THREE.DoubleSide; mat.shadowSide = THREE.DoubleSide; }
    if (kind === 'rock') return;
    const wu = this.windUniforms;
    const amp = kind === 'palm' ? 0.35 : kind === 'tree' ? 0.18 : 0.08;
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, r) => {
      prev?.(shader, r);
      shader.uniforms.uTime = wu.uTime; shader.uniforms.uWind = wu.uWind;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float ph = instanceMatrix[3].x * 0.07 + instanceMatrix[3].z * 0.05;
          #else
            float ph = 0.0;
          #endif
          float hgt = max(position.y, 0.0);
          float bend = hgt * hgt * ${(amp / 100).toFixed(5)} * uWind;
          transformed.x += (sin(uTime * 1.1 + ph) * 0.7 + sin(uTime * 2.3 + ph * 1.7) * 0.3) * bend;
          transformed.z += (cos(uTime * 0.9 + ph * 1.3) * 0.6) * bend;
          ${leafy ? 'transformed += normal * sin(uTime * 4.0 + ph * 3.0 + position.x * 2.0) * 0.03 * uWind * min(hgt, 3.0);' : ''}`);
    };
    mat.customProgramCacheKey = () => `veg-${kind}-${leafy}`;
  }

  addInstance(kind, x, y, z, rotY, scale, tiltX, tiltZ, rand, forceVariant) {
    const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL);
    const k = ci + ',' + cj;
    let cell = this.cells.get(k);
    if (!cell) { cell = { key: k, cx: (ci + 0.5) * CELL, cz: (cj + 0.5) * CELL, items: {}, meshes: {}, hi: [], lo: [] }; this.cells.set(k, cell); }
    const kinds = this.kinds;
    const variant = forceVariant ?? Math.floor(rand() * kinds[kind].variants.length);
    _e.set(tiltX, rotY, tiltZ, 'YXZ');
    _q.setFromEuler(_e);
    const sy = kind === 'rock' ? scale * (0.6 + rand() * 0.5) : scale;
    _s.set(scale, sy, scale);
    _p.set(x, y, z);
    const matrix = new THREE.Matrix4().compose(_p, _q, _s);
    const listKey = kind + ':' + variant;
    (cell.items[listKey] ||= []).push(matrix);
    const T = NODE_TYPES[kind];
    const node = {
      id: this.nodes.length, type: kind, x, y, z, scale, hp: T.hp * (kind === 'rock' ? Math.max(1, scale) : 1), maxHp: 0,
      cell, listKey, index: cell.items[listKey].length - 1, alive: true, respawnAt: 0, matrix, collider: null, coconuts: kind === 'palm' ? 1 + Math.floor(rand() * 3) : 0,
      color: new THREE.Color().setHSL(0, 0, 1),
    };
    node.maxHp = node.hp;
    if (T.colR > 0) node.collider = this.collision.addCircle(x, z, T.colR * scale, y - 1, y + T.top * scale, node);
    this.nodes.push(node);
    const hk = Math.floor(x / 8) + ',' + Math.floor(z / 8);
    (this.nodeHash.get(hk) || this.nodeHash.set(hk, []).get(hk)).push(node);
  }

  finalizeCell(cell, kinds) {
    for (const listKey of Object.keys(cell.items)) {
      const [kind, vi] = listKey.split(':');
      const mats = cell.items[listKey];
      const hiParts = kinds[kind].variants[+vi];
      cell.meshes[listKey] = { hi: [], lo: [] };
      const tint = new THREE.Color();
      const rand = mulberry32(mats.length * 7 + vi * 13);
      for (const part of hiParts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, mats.length);
        for (let i = 0; i < mats.length; i++) {
          im.setMatrixAt(i, mats[i]);
          const v = 0.82 + rand() * 0.3;
          if (kind === 'berry') im.setColorAt(i, tint.setRGB(1.3 * v, 0.72 * v, 0.62 * v));
          else im.setColorAt(i, tint.setRGB(v * (0.95 + rand() * 0.1), v, v * (0.9 + rand() * 0.1)));
        }
        im.castShadow = kind !== 'fern';
        im.receiveShadow = true;
        if (part.material.userData?.vegPatched) im.customDepthMaterial = vegDepthMaterial(part.material);
        if (/coconut/i.test(part.material.name || '')) im.userData.coconut = true;
        im.computeBoundingSphere();
        this.group.add(im);
        cell.hi.push(im);
        cell.meshes[listKey].hi.push(im);
      }
      const loParts = kinds[kind].los?.[+vi] ?? kinds[kind].lo;
      if (loParts) for (const part of loParts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, mats.length);
        for (let i = 0; i < mats.length; i++) im.setMatrixAt(i, mats[i]);
        im.castShadow = kind !== 'fern'; im.receiveShadow = false;
        if (part.material.userData?.vegPatched) im.customDepthMaterial = vegDepthMaterial(part.material);
        if (/coconut/i.test(part.material.name || '')) im.userData.coconut = true;
        im.computeBoundingSphere();
        im.visible = false;
        this.group.add(im);
        cell.lo.push(im);
        cell.meshes[listKey].lo.push(im);
      }
      // far impostors for veg palms / trees (same instance matrices; vertex shader billboards them)
      const vname = kinds[kind].names?.[+vi];
      const set = vname && this.impostors?.find((s) => s.meta.items[vname]);
      if (set) {
        const im = makeImpostorMesh(set, vname, mats);
        if (im) {
          im.visible = false;
          this.group.add(im);
          (cell.imp ||= []).push(im);
          cell.meshes[listKey].imp = im;
          for (const lo of cell.meshes[listKey].lo) lo.userData.hasImp = true;
        }
      }
      // small plants vanish entirely at distance
      cell.smallOnly = cell.smallOnly ?? true;
      if (kind === 'palm' || kind === 'tree' || kind === 'rock') cell.smallOnly = false;
      for (const im of cell.meshes[listKey].hi) im.userData.small = (kind === 'bush' || kind === 'fern' || kind === 'berry');
      for (const im of cell.meshes[listKey].lo) im.userData.small = kind === 'fern';
      const e = cell.meshes[listKey];
      e.n = mats.length;
      e.xz = new Float32Array(mats.length * 2);
      for (let i = 0; i < mats.length; i++) { e.xz[i * 2] = mats[i].elements[12]; e.xz[i * 2 + 1] = mats[i].elements[14]; }
      for (const im of [...e.hi, ...e.lo]) { im.userData.baseM = im.instanceMatrix.array.slice(); if (im.instanceColor) im.userData.baseC = im.instanceColor.array.slice(); }
    }
    cell.lodMode = 'full'; cell.lodX = 1e9; cell.lodZ = 1e9;
  }

  // Per-instance detail: inside the near radius an instance uses the full mesh, beyond it the _lod1 mesh.
  // Instance slots are repacked from the untouched base arrays, so node indices (harvesting) stay valid.
  repackCell(cell, cx, cz, nearDist) {
    const n2 = nearDist * nearDist;
    for (const key in cell.meshes) {
      const e = cell.meshes[key];
      if (!e.n || !e.lo.length) continue;                  // nothing to swap to: keep every instance on hi
      const sel = new Uint8Array(e.n);
      if (nearDist > 0) for (let i = 0; i < e.n; i++) { const dx = e.xz[i * 2] - cx, dz = e.xz[i * 2 + 1] - cz; sel[i] = dx * dx + dz * dz < n2 ? 1 : 0; }
      for (const im of e.hi) packInstances(im, sel, 1);
      for (const im of e.lo) packInstances(im, sel, 0);
    }
    cell.lodX = cx; cell.lodZ = cz; cell.lodDirty = false;
  }

  // hide / show just the coconut cluster of one palm (veg/palm_* keep coconuts in their own material)
  setCoconutsVisible(node, visible) {
    const ms = node.cell.meshes[node.listKey];
    for (const im of [...ms.hi, ...ms.lo]) if (im.userData.coconut) writeBase(im, node.index, visible ? node.matrix : ZERO);
    node.cell.lodDirty = true;
  }

  setNodeVisible(node, visible) {
    const ms = node.cell.meshes[node.listKey];
    for (const im of [...ms.hi, ...ms.lo]) writeBase(im, node.index, visible ? node.matrix : ZERO);
    if (ms.imp) { ms.imp.setMatrixAt(node.index, visible ? node.matrix : ZERO); ms.imp.instanceMatrix.needsUpdate = true; }
    node.cell.lodDirty = true;
  }

  async loadImpostors() {
    const sets = await Promise.all(['palm_impostors', 'tree_impostors'].map((n) => loadImpostorSet('assets/veg/', n).catch(() => null)));
    return sets.filter(Boolean);
  }

  // Ray vs. resource nodes (trunks as cylinders, plants and rocks as spheres).
  pick(origin, dir, maxDist = 3.2) {
    let best = null, bestT = maxDist;
    const steps = Math.ceil(maxDist / 4) + 1;
    const seen = new Set();
    for (let s = 0; s <= steps; s++) {
      const px = origin.x + dir.x * s * 4, pz = origin.z + dir.z * s * 4;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const list = this.nodeHash.get((Math.floor(px / 8) + di) + ',' + (Math.floor(pz / 8) + dj));
        if (!list) continue;
        for (const n of list) {
          if (seen.has(n)) continue; seen.add(n);
          if (!n.alive) continue;
          const t = this.intersectNode(n, origin, dir);
          if (t >= 0 && t < bestT) { bestT = t; best = n; }
        }
      }
    }
    return best ? { node: best, distance: bestT } : null;
  }

  intersectNode(n, o, d) {
    if (n.type === 'palm' || n.type === 'tree') {
      const r = (n.type === 'palm' ? 0.45 : 0.75) * n.scale;
      // ray vs infinite vertical cylinder, clipped to trunk height
      const ox = o.x - n.x, oz = o.z - n.z;
      const a = d.x * d.x + d.z * d.z, b = 2 * (ox * d.x + oz * d.z), c = ox * ox + oz * oz - r * r;
      const disc = b * b - 4 * a * c;
      if (disc < 0 || a < 1e-6) return -1;
      const t = (-b - Math.sqrt(disc)) / (2 * a);
      const y = o.y + d.y * t;
      if (t < 0 || y < n.y - 0.5 || y > n.y + 6 * n.scale) return -1;
      return t;
    }
    const cy = n.type === 'rock' ? n.y + 0.5 * n.scale : n.y + 0.5;
    const r = n.type === 'rock' ? 1.1 * n.scale : n.type === 'fern' ? 0.8 : 1.0 * n.scale;
    const ox = o.x - n.x, oy = o.y - cy, oz = o.z - n.z;
    const b = ox * d.x + oy * d.y + oz * d.z, c = ox * ox + oy * oy + oz * oz - r * r;
    const disc = b * b - c;
    if (disc < 0) return -1;
    const t = -b - Math.sqrt(disc);
    return t >= 0 ? t : (c < 0 ? 0 : -1);
  }

  // Damage a node; returns { yield: {id: n}, depleted, dropCoconut }
  harvest(node, amount) {
    if (!node.alive) return null;
    node.hp -= amount;
    const res = { items: {}, depleted: false, dropCoconut: false };
    const T = NODE_TYPES[node.type];
    if (node.type === 'palm' && node.coconuts > 0 && Math.random() < 0.45) {
      node.coconuts--; res.dropCoconut = true;
      if (node.coconuts === 0) this.setCoconutsVisible(node, false);
    }
    if (node.hp <= 0) {
      node.alive = false;
      node.respawnAt = performance.now() / 1000 + T.respawn;
      res.depleted = true;
      if (node.type !== 'rock') this.setNodeVisible(node, false);
      if (node.collider) node.collider.active = node.type === 'rock';
    }
    return res;
  }

  buildGrass() {
    const BLADES = 78000, AREA = 44;
    const geo = new THREE.BufferGeometry();
    const rand = mulberry32(7);
    const pos = [], offs = [], cols = [];
    for (let i = 0; i < BLADES; i++) {
      const ox = (rand() - 0.5) * AREA * 2, oz = (rand() - 0.5) * AREA * 2;
      const h = 0.16 + rand() * rand() * 0.55, w = 0.016 + rand() * 0.02, a = rand() * Math.PI;
      const cx = Math.cos(a) * w, cz = Math.sin(a) * w;
      const lx = (rand() - 0.5) * 0.3, lz = (rand() - 0.5) * 0.3;
      // a slightly curved blade: two base verts, a narrower pair at 55%, the tip
      const mx = cx * 0.6, mz = cz * 0.6, my = h * 0.55;
      pos.push(-cx, 0, -cz, cx, 0, cz, mx + lx * 0.3, my, mz + lz * 0.3,
        -cx, 0, -cz, mx + lx * 0.3, my, mz + lz * 0.3, -mx + lx * 0.3, my, -mz + lz * 0.3,
        -mx + lx * 0.3, my, -mz + lz * 0.3, mx + lx * 0.3, my, mz + lz * 0.3, lx, h, lz);
      const off = rand();
      for (let k = 0; k < 9; k++) offs.push(ox, oz, off);
      // linear-space colours: deep green roots, sunlit tips, some dry blades
      const g = 0.75 + rand() * 0.5, dry = rand() < 0.18 ? 0.5 + rand() * 0.5 : 0;
      const b0 = [0.018 * g, 0.034 * g, 0.008 * g];
      const b1 = [(0.05 + dry * 0.05) * g, (0.08 + dry * 0.02) * g, 0.018 * g];
      const b2 = [(0.09 + dry * 0.1) * g, (0.13 + dry * 0.03) * g, (0.03 + dry * 0.01) * g];
      cols.push(...b0, ...b0, ...b1, ...b0, ...b1, ...b1, ...b1, ...b1, ...b2);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('offset', new THREE.Float32BufferAttribute(offs, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.grassUniforms = {
      uTime: this.windUniforms.uTime, uWind: this.windUniforms.uWind,
      uCenter: { value: new THREE.Vector2() }, uArea: { value: AREA },
      uHeight: { value: null }, uMask: { value: null }, uHalf: { value: GRID.half },
      uDensity: { value: 1 }, uPads: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) }, uPadN: { value: 0 },
    };
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide, envMapIntensity: 0.55 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.grassUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 offset; uniform float uTime; uniform float uWind; uniform vec2 uCenter; uniform float uArea;
          uniform sampler2D uHeight; uniform sampler2D uMask; uniform float uHalf; uniform float uDensity;${PADS}`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `
          vec2 wpos = uCenter + mod(offset.xy - uCenter + uArea, uArea * 2.0) - uArea;
          vec2 huv = (wpos + uHalf) / (2.0 * uHalf);
          float ground = texture2D(uHeight, huv).r;
          float mask = texture2D(uMask, huv).r * pads(wpos, 1.58);
          float dist = length(wpos - uCenter);
          float fade = (1.0 - smoothstep(uArea * 0.55, uArea * 0.95, dist));
          float keep = step(offset.z, mask * uDensity) * fade;
          vec3 transformed = position * keep * (0.55 + mask * 0.65);
          float sway = sin(uTime * 2.2 + wpos.x * 0.35 + wpos.y * 0.25) * 0.12 + sin(uTime * 5.1 + wpos.x * 1.3) * 0.03;
          transformed.xz += sway * uWind * position.y * position.y * 2.0;
          transformed.xz += wpos;
          transformed.y += ground - 0.02;`);
      // blades are lit as a canopy facing up from both sides (no back-face flip into darkness)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);');
      this.grassShader = shader;
    };
    this.grass = new THREE.Mesh(geo, mat);
    this.grass.frustumCulled = false;
    this.grass.receiveShadow = true;
    this.scene.add(this.grass);
  }

  // Alpha-card grass from veg/grass_clump (+ veg/groundcover_clump): instanced clumps that wrap around the camera like
  // the blade grass (same uHeight / uMask / uCenter uniforms and setGrassTextures API), wind from COLOR_0.r.
  buildCardGrass() {
    const AREA = 40;
    this.grassUniforms = {
      uTime: this.windUniforms.uTime, uWind: this.windUniforms.uWind, uWindDir: this.windUniforms.uWindDir,
      uCenter: { value: new THREE.Vector2() }, uArea: { value: AREA },
      uHeight: { value: null }, uMask: { value: null }, uHalf: { value: GRID.half },
      uDensity: { value: 1 }, uPads: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) }, uPadN: { value: 0 },
    };
    const group = new THREE.Group(); group.name = 'grass';
    const fields = [['veg/grass_clump', 11000, [0.5, 1.05], 7], ['veg/groundcover_clump', 2600, [0.6, 1.25], 9]];
    for (const [name, count, sr, seed] of fields) {
      const part = hasAsset(name) ? bakeAssetParts(name)?.[0] : null;
      if (part) group.add(this.makeCardField(part, count, AREA, sr, seed));
    }
    this.grass = group;
    this.scene.add(group);
  }

  makeCardField(part, count, AREA, sr, seed) {
    const src = part.geometry;
    const geo = new THREE.InstancedBufferGeometry();
    for (const n of ['position', 'normal', 'uv', 'color']) if (src.attributes[n]) geo.setAttribute(n, src.attributes[n]);
    if (src.index) geo.setIndex(src.index);
    const rand = mulberry32(seed);
    const offs = new Float32Array(count * 4), xf = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      offs.set([(rand() - 0.5) * AREA * 2, (rand() - 0.5) * AREA * 2, rand(), rand()], i * 4);
      const s = sr[0] + rand() * (sr[1] - sr[0]);
      xf.set([rand() * Math.PI * 2, s, s * (0.75 + rand() * 0.5)], i * 3);
    }
    geo.setAttribute('offset', new THREE.InstancedBufferAttribute(offs, 4));
    geo.setAttribute('xform', new THREE.InstancedBufferAttribute(xf, 3));
    geo.instanceCount = count;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const mat = part.material.clone();
    dedupeTextures(mat);
    mat.vertexColors = false; mat.normalMap = null; mat.side = THREE.DoubleSide; mat.alphaTest = mat.alphaTest || 0.5;
    mat.transparent = false; mat.envMapIntensity = 0.6; mat.roughness = 0.9;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.grassUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 offset; attribute vec3 xform; attribute vec4 color;
          uniform float uTime; uniform float uWind; uniform vec2 uWindDir; uniform vec2 uCenter; uniform float uArea;
          uniform sampler2D uHeight; uniform sampler2D uMask; uniform float uHalf; uniform float uDensity;${PADS}
          varying float vTint;`)
        .replace('#include <beginnormal_vertex>', `
          float gc = cos(xform.x), gs = sin(xform.x);
          vec3 objectNormal = vec3(gc * normal.x + gs * normal.z, normal.y, -gs * normal.x + gc * normal.z);`)
        .replace('#include <begin_vertex>', `
          vec2 wpos = uCenter + mod(offset.xy - uCenter + uArea, uArea * 2.0) - uArea;
          vec2 huv = (wpos + uHalf) / (2.0 * uHalf);
          float ground = texture2D(uHeight, huv).r;
          float mask = texture2D(uMask, huv).r * pads(wpos, 1.9);
          float dist = length(wpos - uCenter);
          float fade = 1.0 - smoothstep(uArea * 0.6, uArea * 0.97, dist);
          float keep = step(offset.z, mask * uDensity) * fade;
          float sz = keep * (0.55 + mask * 0.6);
          vec3 transformed = vec3(gc * position.x + gs * position.z, position.y, -gs * position.x + gc * position.z);
          transformed.xz *= xform.y * sz; transformed.y *= xform.z * sz;
          float ph = dot(wpos, vec2(0.35, 0.25));
          float gust = 0.55 + 0.45 * sin(uTime * 0.6 + ph * 0.15);
          vec2 bend = uWindDir * (0.6 + 0.4 * sin(uTime * 2.2 + ph)) * gust + vec2(sin(uTime * 5.1 + wpos.x * 1.3), cos(uTime * 4.3 + wpos.y * 1.1)) * 0.15;
          transformed.xz += bend * 0.16 * uWind * color.r * xform.z * sz;
          transformed.xz += wpos;
          transformed.y += ground - 0.04;
          // colour patches: lush / yellowing / dry, from world position + a little per clump
          float pn = sin(wpos.x * 0.051 + 1.3) * sin(wpos.y * 0.043 + 0.4) + 0.5 * sin(wpos.x * 0.13 + wpos.y * 0.11);
          vTint = clamp(0.38 + 0.32 * pn + (offset.w - 0.5) * 0.45, 0.0, 1.0);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTint;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= mix(vec3(0.82, 1.0, 0.8), vec3(1.3, 1.1, 0.68), vTint);`)
        .replace('#include <alphatest_fragment>', `
          { vec2 tsz = vec2(textureSize(map, 0)); vec2 dx = dFdx(vMapUv * tsz), dy = dFdy(vMapUv * tsz);
            diffuseColor.a *= 1.0 + max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)))) * 0.3; }
          #include <alphatest_fragment>`)
        // cards are lit as a canopy facing up from both sides (no back-face flip into darkness)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);');
    };
    mat.customProgramCacheKey = () => 'veg-cardgrass';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return mesh;
  }

  // floors: [{x, z, yaw}]. Grass and small plants under them go, and come back when a floor is taken up.
  setFloors(list) {
    this.floors = list; this.padT = 0; const under = new Set();
    for (const f of list) { const c = Math.cos(f.yaw), s = Math.sin(f.yaw); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const n of this.nodeHash.get((Math.floor(f.x / 8) + i) + ',' + (Math.floor(f.z / 8) + j)) || []) { if (!/^(fern|bush|berry)$/.test(n.type)) continue; const x = n.x - f.x, z = n.z - f.z; if (Math.abs(x * c - z * s) < 2.1 && Math.abs(x * s + z * c) < 2.1) under.add(n); } }
    for (const n of under) if (!n.covered) { n.covered = true; n.alive = false; n.respawnAt = Infinity; this.setNodeVisible(n, false); }
    for (const n of this.covered || []) if (!under.has(n)) { n.covered = false; n.respawnAt = 0; }
    this.covered = under;
  }
  placeFloors(cx, cz) {
    const U = this.grassUniforms, near = this.floors.map((f) => ({ f, d: (f.x - cx) ** 2 + (f.z - cz) ** 2 })).sort((a, b) => a.d - b.d).slice(0, 24); U.uPadN.value = near.length;
    near.forEach(({ f }, i) => U.uPads.value[i].set(f.x, f.z, Math.cos(f.yaw), Math.sin(f.yaw)));
  }

  setGrassTextures(heightTex, maskTex) {
    this.grassUniforms.uHeight.value = heightTex;
    this.grassUniforms.uMask.value = maskTex;
  }

  applySettings(s) {
    this.viewDistance = s.viewDistance;
    this.grass.visible = !!s.grass;
    this.grassUniforms.uDensity.value = 0.5 + s.vegetation * 0.5;
    this.hiDist = s.quality === 'low' ? 120 : s.quality === 'medium' ? 160 : s.quality === 'ultra' ? 260 : 200;
    this.impDist = s.quality === 'low' ? 280 : s.quality === 'medium' ? 360 : s.quality === 'ultra' ? 560 : 420;
    this.nearDist = s.quality === 'low' ? 35 : s.quality === 'medium' ? 50 : s.quality === 'ultra' ? 100 : 70;
    for (const cell of this.cells.values()) cell.lodDirty = true;
  }

  update(dt, time, camera, wind = 1) {
    this.windUniforms.uTime.value = time;
    this.windUniforms.uWind.value = wind;
    this.grassUniforms.uCenter.value.set(camera.position.x, camera.position.z);
    const cx = camera.position.x, cz = camera.position.z;
    if (this.floors) { this.padT -= dt; if (this.padT <= 0) { this.padT = 0.7; this.placeFloors(cx, cz); } }
    for (const cell of this.cells.values()) {
      const d = Math.hypot(cell.cx - cx, cell.cz - cz) - CELL * 0.7;
      const inView = d < this.viewDistance;
      const hi = d < this.hiDist;
      const far = d >= this.impDist;
      if (cell.lodMode !== undefined) {
        if (hi) {
          const mx = cx - cell.lodX, mz = cz - cell.lodZ;
          if (cell.lodMode !== 'split' || cell.lodDirty || mx * mx + mz * mz > 16) { this.repackCell(cell, cx, cz, this.nearDist); cell.lodMode = 'split'; }
        } else if (cell.lodMode !== 'far' || cell.lodDirty) { this.repackCell(cell, cx, cz, 0); cell.lodMode = 'far'; }
      }
      if (hi && cell.lodMode === 'split') {
        for (const im of cell.hi) im.visible = inView && im.count > 0;
        for (const im of cell.lo) im.visible = inView && im.count > 0;
      } else {
        for (const im of cell.hi) im.visible = inView && (hi || (!cell.lo.length && (!im.userData.small || d < this.hiDist * 1.5)));
        for (const im of cell.lo) im.visible = inView && !hi && !(far && im.userData.hasImp) && !(im.userData.small && d > this.hiDist * 1.5);
      }
      if (cell.imp) for (const im of cell.imp) im.visible = inView && far;
    }
    // respawn depleted nodes
    this._respawnTimer = (this._respawnTimer || 0) - dt;
    if (this._respawnTimer <= 0) {
      this._respawnTimer = 2;
      const now = performance.now() / 1000;
      for (const n of this.nodes) if (!n.alive && now > n.respawnAt) {
        const dd = Math.hypot(n.x - cx, n.z - cz);
        if (dd < 40) continue; // don't pop in front of the player
        n.alive = true; n.hp = n.maxHp; if (n.type === 'palm') n.coconuts = 1 + Math.floor(Math.random() * 2);
        this.setNodeVisible(n, true);
        if (n.collider) n.collider.active = true;
      }
    }
  }
}

// copy the selected instances (sel[i] === want) to the front of the instance buffers
function packInstances(im, sel, want) {
  const bm = im.userData.baseM, bc = im.userData.baseC, dm = im.instanceMatrix.array, dc = im.instanceColor?.array;
  let k = 0;
  for (let i = 0; i < sel.length; i++) {
    if (sel[i] !== want) continue;
    { dm.set(bm.subarray(i * 16, i * 16 + 16), k * 16); if (bc && dc) dc.set(bc.subarray(i * 3, i * 3 + 3), k * 3); }
    k++;
  }
  im.count = k;
  im.instanceMatrix.needsUpdate = true;
  if (dc) im.instanceColor.needsUpdate = true;
}
function writeBase(im, index, m) {
  if (im.userData.baseM) m.toArray(im.userData.baseM, index * 16);
  else { im.setMatrixAt(index, m); im.instanceMatrix.needsUpdate = true; }
}

// ---------- procedural fallbacks & far LODs ----------
function std(color, rough = 0.85, name = '') { const m = new THREE.MeshStandardMaterial({ color, roughness: rough }); m.name = name; return m; }

function fallbackPalm() {
  const trunk = new THREE.CylinderGeometry(0.18, 0.3, 11, 7, 6); trunk.translate(0, 5.5, 0);
  const p = trunk.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + Math.pow(y / 11, 2) * 1.2); }
  trunk.computeVertexNormals();
  const fronds = [];
  for (let k = 0; k < 9; k++) {
    const f = new THREE.PlaneGeometry(0.9, 4.2, 1, 6); f.translate(0, 2.1, 0); f.rotateX(-1.1);
    const fp = f.attributes.position; for (let i = 0; i < fp.count; i++) { const z = fp.getZ(i); fp.setY(i, fp.getY(i) - z * z * 0.08); }
    f.rotateY((k / 9) * Math.PI * 2); f.translate(1.2, 11, 0); fronds.push(f);
  }
  return [{ geometry: trunk, material: std(0x7a6a52, 0.9, 'trunk') }, { geometry: mergeGeos(fronds), material: std(0x4f7a2a, 0.7, 'frond') }];
}
function fallbackTree() {
  const trunk = new THREE.CylinderGeometry(0.35, 0.6, 9, 7); trunk.translate(0, 4.5, 0);
  const c1 = new THREE.IcosahedronGeometry(4.5, 1); c1.scale(1.2, 0.7, 1.2); c1.translate(0, 11, 0);
  const c2 = new THREE.IcosahedronGeometry(3.2, 1); c2.translate(2, 9.5, 1);
  return [{ geometry: trunk, material: std(0x5a4a3a, 0.9, 'bark') }, { geometry: mergeGeos([c1, c2]), material: std(0x2f5a22, 0.8, 'leaf') }];
}
function fallbackBush() { const g = new THREE.IcosahedronGeometry(0.9, 1); g.scale(1.2, 0.8, 1.2); g.translate(0, 0.6, 0); return [{ geometry: g, material: std(0x3d6b25, 0.8, 'bush leaf') }]; }
function fallbackFern() {
  const fr = [];
  for (let k = 0; k < 7; k++) { const f = new THREE.PlaneGeometry(0.3, 1.2); f.translate(0, 0.6, 0); f.rotateX(-0.8); f.rotateY((k / 7) * Math.PI * 2); fr.push(f); }
  return [{ geometry: mergeGeos(fr), material: std(0x4a7d2c, 0.75, 'fern leaf') }];
}
// scan name and its mean colour (web/assets/cc0/INDEX.json), pulled toward the island's basalt
const SCANS = [['namaqualand_boulder_02', [0.406, 0.312, 0.224]], ['namaqualand_boulder_03', [0.429, 0.327, 0.22]], ['namaqualand_boulder_04', [0.457, 0.337, 0.226]], ['namaqualand_boulder_06', [0.46, 0.341, 0.23]], ['boulder_01', [0.442, 0.363, 0.289]]];
function scannedRock(name, mean) {
  const hi = bakeAssetParts('cc0/' + name), lo = hasAsset(`cc0/${name}_lod1`) ? bakeAssetParts(`cc0/${name}_lod1`) : null, box = new THREE.Box3();
  for (const p of hi) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); }
  const z = box.getSize(new THREE.Vector3()), k = 2.35 / Math.max(z.x, z.z), ky = Math.max(k, 1.15 / z.y);
  const fit = new THREE.Matrix4().makeScale(k, ky, k).multiply(new THREE.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y - z.y * 0.08, -(box.min.z + box.max.z) / 2));
  const mat = hi[0].material.clone(), lin = (v) => v ** 2.2, goal = [0.36, 0.315, 0.28]; mat.name = 'rock';
  mat.color.setRGB(...goal.map((g, i) => clamp((lin(g) / lin(mean[i])) ** 0.75, 0.15, 1.6))); if (mat.map) mat.map.anisotropy = Math.max(mat.map.anisotropy, 4);
  for (const p of [...hi, ...(lo || [])]) { p.geometry.applyMatrix4(fit); p.material = mat; }
  return { hi, lo };
}
const rockMat = std(0x6b6660, 0.95, 'rock');
function fallbackRock(seed) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const n = new Simplex2(seed * 17);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = 1 + 0.28 * n.noise(x * 1.6 + seed, z * 1.6 + y) + 0.1 * n.noise(x * 4, y * 4);
    p.setXYZ(i, x * d * 1.1, Math.max(-0.3, y * d * 0.75), z * d);
  }
  g.computeVertexNormals();
  g.translate(0, 0.3, 0);
  return [{ geometry: g, material: rockMat }];
}
function loPalm(hi) {
  const leafMat = hi.find((p) => /frond|leaf/i.test(p.material.name))?.material || hi[hi.length - 1].material;
  const trunkMat = hi.find((p) => p !== undefined && p.material !== leafMat)?.material || std(0x7a6a52);
  const box = new THREE.Box3(); for (const p of hi) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); }
  const H = box.max.y;
  const trunk = new THREE.CylinderGeometry(0.15, 0.28, H * 0.9, 5); trunk.translate(0, H * 0.45, 0);
  const crown = [];
  for (let k = 0; k < 6; k++) { const f = new THREE.PlaneGeometry(1.2, H * 0.36); f.translate(0, H * 0.18, 0); f.rotateX(-1.2); f.rotateY((k / 6) * Math.PI * 2); f.translate(0, H * 0.9, 0); crown.push(f); }
  return [{ geometry: trunk, material: loMat(trunkMat) }, { geometry: mergeGeos(crown), material: loMat(leafMat) }];
}
// Far LOD meshes carry no vertex colours, so they need materials that don't read them.
function loMat(m) { const c = m.clone(); c.vertexColors = false; c.name = m.name; if (m.color) c.color.copy(m.color).multiplyScalar(0.92); return c; }
function loTree(hi) {
  const leafMat = hi.find((p) => /leaf|canopy|foliage/i.test(p.material.name))?.material || hi[hi.length - 1].material;
  const trunkMat = hi.find((p) => p.material !== leafMat)?.material || std(0x5a4a3a);
  const box = new THREE.Box3(); for (const p of hi) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); }
  const H = box.max.y, W = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
  const trunk = new THREE.CylinderGeometry(0.3, 0.5, H * 0.6, 5); trunk.translate(0, H * 0.3, 0);
  const c = new THREE.IcosahedronGeometry(W * 0.45, 0); c.scale(1, (H * 0.45) / (W * 0.9), 1); c.translate(0, H * 0.72, 0);
  return [{ geometry: trunk, material: loMat(trunkMat) }, { geometry: c, material: loMat(leafMat) }];
}
function mergeGeos(list) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0; for (const p of parts) total += p.attributes.position.count;
  const pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) { p.computeVertexNormals(); pos.set(p.attributes.position.array, o * 3); nrm.set(p.attributes.normal.array, o * 3); o += p.attributes.position.count; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.computeBoundingSphere();
  return g;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
