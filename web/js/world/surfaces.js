// Photographed surfaces for everything people built on the island: driftwood, corrugated iron, rusted plate,
// poured concrete, peeling limewash, canvas, burlap (Poly Haven, CC0 — see web/assets/surf/CREDITS.md).
//   loadSurfaces()            fetches and decodes them once, before the world is built
//   photo(name, opts)         a material with one of them; UVs are in metres
//   dressModel(name, spec)    wraps them onto a model that shipped without textures
import * as THREE from 'three';
import { fetchBitmap, getAssetSource } from '../assets.js';

// metres covered by one tile of each texture
const TILE = {
  wood: 1.1, deck: 0.8, planks: 1.9, painted: 1.9, tin: 1.25, tinrust: 1.9, rust: 1.6, hull: 2.2, flake: 2.0,
  green: 1.8, concrete: 2.8, plaster: 2.6, canvas: 0.55, burlap: 0.42, thatch: 1.5, bamboo: 1.6, basalt: 2.4,
};
const sets = new Map();
export const hasSurface = (n) => sets.has(n);

export async function loadSurfaces(onProgress, aniso = 8) {
  const names = Object.keys(TILE);
  let done = 0;
  await Promise.all(names.map(async (n) => {
    try {
      const [a, nr, r] = await Promise.all(['a', 'n', 'r'].map((k) => fetchBitmap(`surf/${n}_${k}.webp`, null, { flipY: true })));
      const mk = (bmp, srgb) => {
        const t = new THREE.Texture(bmp);
        t.flipY = false;                       // already flipped while decoding
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = aniso;
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        t.needsUpdate = true;
        return t;
      };
      sets.set(n, { map: mk(a, true), normalMap: mk(nr, false), arm: mk(r, false) });
    } catch (e) { console.warn('[surfaces] missing', n, e); }
    onProgress?.(++done / names.length);
  }));
}

// Broad stains and sun-fading in world space, so a wall or a row of planks never shows the texture repeating,
// and grime that creeps up from the ground on whatever stands on it (uGrime = height in metres, 0 = none).
const WEATHER_VERT = '#include <worldpos_vertex>\n vSurfW = (modelMatrix * vec4(transformed, 1.0)).xyz; vSurfY = transformed.y;';
const WEATHER_FRAG = /* glsl */`#include <map_fragment>
  {
    vec3 q = vSurfW * 0.55;
    float n1 = surfNoise(q), n2 = surfNoise(vSurfW * 2.3 + 7.0), n3 = surfNoise(vec3(vSurfW.x * 3.1, vSurfW.y * 0.45, vSurfW.z * 3.1) + 21.0);
    diffuseColor.rgb *= 1.0 + (n1 - 0.5) * 0.42 * uFade + (n2 - 0.5) * 0.2 * uFade;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.58, 0.5), smoothstep(0.62, 0.95, n3) * 0.6 * uFade);
    float g = uGrime > 0.0 ? 1.0 - smoothstep(0.0, uGrime, vSurfY + (n2 - 0.5) * uGrime * 0.9) : 0.0;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uGrimeCol, g * 0.85);
  }`;
const NOISE = /* glsl */`
  varying vec3 vSurfW; varying float vSurfY; uniform float uFade; uniform float uGrime; uniform vec3 uGrimeCol;
  float surfHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float surfNoise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(surfHash(i), surfHash(i + vec3(1,0,0)), f.x), mix(surfHash(i + vec3(0,1,0)), surfHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(surfHash(i + vec3(0,0,1)), surfHash(i + vec3(1,0,1)), f.x), mix(surfHash(i + vec3(0,1,1)), surfHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

function weather(m, fade, grime, grimeCol) {
  const u = { uFade: { value: fade }, uGrime: { value: grime }, uGrimeCol: { value: new THREE.Color(grimeCol) } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSurfW; varying float vSurfY;').replace('#include <worldpos_vertex>', WEATHER_VERT);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + NOISE).replace('#include <map_fragment>', WEATHER_FRAG);
  };
  m.customProgramCacheKey = () => 'surf-weather';
}

export function photo(name, { color = 0xffffff, scale = 1, metal = 0, rough = 1, normal = 1, ao = 1, side, fade = 1, grime = 0, grimeCol = 0x8a8268, vertexColors = false, turn = 0, wrap = false, vary = 0.25 } = {}) {
  const s = sets.get(name);
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, vertexColors });
  m.name = 'photo-' + name;
  // wrap: bake() turns the grain along each piece and shades every piece a little differently
  if (wrap) { m.userData.wrap = true; m.userData.vary = vary; m.vertexColors = true; }
  if (side !== undefined) m.side = side;
  if (!s) return m;
  const k = 1 / (TILE[name] * scale);
  const use = (t) => { const c = t.clone(); c.repeat.set(k, k); c.rotation = turn; c.needsUpdate = true; return c; };
  m.map = use(s.map); m.normalMap = use(s.normalMap); m.normalScale.set(normal, normal);
  const arm = use(s.arm); m.roughnessMap = arm; m.aoMap = arm; m.aoMapIntensity = ao;
  weather(m, fade, grime, grimeCol);
  return m;
}

// ------------------------------------------------------------------ wrapping textures onto plain models
// Splits a mesh into its loose pieces (each plank, post, bolt), finds the long axis of every piece, and lays the
// texture along it in metres: grain runs down each board, round things are wrapped around their axis. Every piece
// gets its own patch of the texture and a slightly different shade.
export function wrapUVs(src, { vary = 0.16, axis = null, round = null } = {}) {
  const g = src.index ? src.toNonIndexed() : src.clone();
  const P = g.attributes.position, n = P.count, T = n / 3;
  if (!g.attributes.normal) g.computeVertexNormals();
  // weld corners by position, then join triangles that share a corner
  const ids = new Map(), vid = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(P.getX(i) * 5000)},${Math.round(P.getY(i) * 5000)},${Math.round(P.getZ(i) * 5000)}`;
    let v = ids.get(key); if (v === undefined) ids.set(key, v = ids.size);
    vid[i] = v;
  }
  const par = new Int32Array(ids.size).map((_, i) => i);
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let t = 0; t < T; t++) { const a = find(vid[t * 3]); for (const k of [1, 2]) { const b = find(vid[t * 3 + k]); if (b !== a) par[b] = a; } }
  const parts = new Map();
  for (let t = 0; t < T; t++) { const r = find(vid[t * 3]); let l = parts.get(r); if (!l) parts.set(r, l = []); l.push(t); }

  const uv = new Float32Array(n * 2), col = new Float32Array(n * 3), old = g.attributes.color;
  const p = new THREE.Vector3(), q = new THREE.Vector3(), r = new THREE.Vector3(), fn = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ctr = new THREE.Vector3();
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const tris of parts.values()) {
    // centre and spread
    ctr.set(0, 0, 0); let W = 0;
    const lo = new THREE.Vector3(1e9, 1e9, 1e9), hi = new THREE.Vector3(-1e9, -1e9, -1e9);
    for (const t of tris) for (let k = 0; k < 3; k++) { p.fromBufferAttribute(P, t * 3 + k); ctr.add(p); lo.min(p); hi.max(p); W++; }
    ctr.divideScalar(W);
    const ext = hi.clone().sub(lo);
    if (axis) a.copy(axis);
    else {
      let square = true;
      for (const t of tris) { for (let k = 0; k < 3 && square; k++) { p.fromBufferAttribute(P, t * 3 + k); for (const x of ['x', 'y', 'z']) if (Math.min(p[x] - lo[x], hi[x] - p[x]) > 0.02 + ext[x] * 0.06) { square = false; break; } } if (!square) break; }
      if (square) a.set(ext.x >= ext.y && ext.x >= ext.z ? 1 : 0, 0, 0), a.y = !a.x && ext.y >= ext.z ? 1 : 0, a.z = !a.x && !a.y ? 1 : 0;
      else {
        let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
        for (const t of tris) for (let k = 0; k < 3; k++) { p.fromBufferAttribute(P, t * 3 + k).sub(ctr); xx += p.x * p.x; xy += p.x * p.y; xz += p.x * p.z; yy += p.y * p.y; yz += p.y * p.z; zz += p.z * p.z; }
        a.set(xx + 1e-6, yy + 2e-6, zz).normalize();
        for (let i = 0; i < 24; i++) a.set(xx * a.x + xy * a.y + xz * a.z, xy * a.x + yy * a.y + yz * a.z, xz * a.x + yz * a.y + zz * a.z).normalize();
      }
    }
    b.set(0, 1, 0); if (Math.abs(a.y) > 0.9) b.set(1, 0, 0);
    b.cross(a).normalize(); c.crossVectors(a, b).normalize();
    // round or square: how many different ways do its sides face?
    const face = new Set(); let R = 0;
    for (const t of tris) {
      p.fromBufferAttribute(P, t * 3); q.fromBufferAttribute(P, t * 3 + 1); r.fromBufferAttribute(P, t * 3 + 2);
      fn.crossVectors(q.sub(p), r.sub(p)).normalize();
      if (Math.abs(fn.dot(a)) < 0.7) face.add(Math.round(Math.atan2(fn.dot(c), fn.dot(b)) * 6));
      p.sub(ctr); R = Math.max(R, Math.hypot(p.dot(b), p.dot(c)));
    }
    const wrap = round ?? (face.size > 5);
    const ou = rnd() * 7, ov = rnd() * 7, sh = 1 - vary * 0.6 + rnd() * vary, warm = (rnd() - 0.5) * vary * 0.35;
    for (const t of tris) {
      p.fromBufferAttribute(P, t * 3); q.fromBufferAttribute(P, t * 3 + 1); r.fromBufferAttribute(P, t * 3 + 2);
      fn.crossVectors(q.clone().sub(p), r.clone().sub(p)).normalize();
      const end = Math.abs(fn.dot(a)) > 0.7;
      const s = new THREE.Vector3();
      if (!end && !wrap) s.crossVectors(a, fn).normalize();
      let th0 = 0;
      for (let k = 0; k < 3; k++) {
        const v = k === 0 ? p : k === 1 ? q : r, i = t * 3 + k;
        const x = v.x - ctr.x, y = v.y - ctr.y, z = v.z - ctr.z;
        let U, Vv;
        if (end) { U = x * b.x + y * b.y + z * b.z; Vv = x * c.x + y * c.y + z * c.z; }
        else if (wrap) {
          let th = Math.atan2(x * c.x + y * c.y + z * c.z, x * b.x + y * b.y + z * b.z);
          if (k === 0) th0 = th; else { while (th - th0 > Math.PI) th -= Math.PI * 2; while (th - th0 < -Math.PI) th += Math.PI * 2; }
          U = th * R; Vv = x * a.x + y * a.y + z * a.z;
        } else { U = x * s.x + y * s.y + z * s.z; Vv = x * a.x + y * a.y + z * a.z; }
        uv[i * 2] = U + ou; uv[i * 2 + 1] = Vv + ov;
        const base = old ? [old.getX(i), old.getY(i), old.getZ(i)] : [1, 1, 1];
        col[i * 3] = base[0] * (sh + warm); col[i * 3 + 1] = base[1] * sh; col[i * 3 + 2] = base[2] * (sh - warm);
      }
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// spec: { materialName: { surf: 'wood', ...photo options, vary, axis, round } }
export function dressModel(name, spec) {
  const root = getAssetSource(name);
  if (!root) return;
  const mats = new Map();
  root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return;
    const s = spec[o.material.name];
    if (!s || !hasSurface(s.surf)) return;
    const { surf, vary, axis, round, ...opts } = s;
    let m = mats.get(o.material.name);
    if (!m) { m = photo(surf, { ...opts, vertexColors: true }); mats.set(o.material.name, m); }
    o.geometry = wrapUVs(o.geometry, { vary, axis: axis ? new THREE.Vector3(...axis) : null, round });
    o.material = m;
  });
}

// The first-generation Blender models, dressed. Colours multiply the photo.
export function dressModels() {
  const DS = THREE.DoubleSide;
  dressModel('bunker', {
    concrete: { surf: 'concrete', color: 0xd8d2c2, grime: 0.9, grimeCol: 0x7d7a58, normal: 1.3 },
    bunker_rust: { surf: 'rust', metal: 0.35 },
    sandbag: { surf: 'burlap', vary: 0.3, normal: 1.4, grime: 0.35 },
  });
  dressModel('watchtower', {
    tower_wood_dark: { surf: 'wood', color: 0xa08c78, grime: 0.8 }, tower_wood: { surf: 'wood', color: 0xd6c2a8, vary: 0.3 },
    tower_tin: { surf: 'tin', metal: 0.4, side: DS },
  });
  dressModel('shack', {
    shack_wood_dark: { surf: 'wood', color: 0x9c8874, grime: 1.1 }, shack_wood: { surf: 'wood', color: 0xdcc6aa, vary: 0.34 },
    corrugated_tin: { surf: 'tin', metal: 0.4, side: DS },
  });
  dressModel('dock', {
    dock_wood: { surf: 'wood', color: 0xe0d2c0, vary: 0.34 }, dock_piling: { surf: 'wood', color: 0x7e7264, normal: 1.5 },
    dock_metal: { surf: 'rust', metal: 0.4 },
  });
  dressModel('workbench', {
    bench_wood: { surf: 'wood', color: 0xd8b88e, vary: 0.25 }, bench_metal: { surf: 'flake', color: 0x9aa0a4, metal: 0.5 }, bench_red: { surf: 'flake', color: 0xd06a5a, metal: 0.3 },
  });
  dressModel('fuel_tank', {
    tank_paint: { surf: 'hull', color: 0xe8e6e0, metal: 0.15, vary: 0 }, tank_concrete: { surf: 'concrete', color: 0xd0cabc, grime: 0.4 }, tank_steel: { surf: 'rust', metal: 0.45, color: 0xb0a8a0 },
  });
  dressModel('lighthouse', {
    lighthouse_white: { surf: 'plaster', color: 0xf4f0e6, vary: 0, axis: [0, 1, 0], round: true, normal: 1.2, grime: 1.6, grimeCol: 0x8f8a66 },
    lighthouse_red: { surf: 'plaster', color: 0xb03a2c, vary: 0, axis: [0, 1, 0], round: true, normal: 1.2 },
    lighthouse_stone: { surf: 'concrete', color: 0xb8b0a0, grime: 0.5 }, lighthouse_metal: { surf: 'flake', color: 0x6a6866, metal: 0.5 },
  });
}
