// Weathered surfaces for the hand-built places, painted procedurally at load (no extra downloads):
// rusted steel, corrugated roofing, painted planks, stained concrete and palm thatch. Each one has an
// albedo, a normal map from a height field and a roughness map, so they read under the game's lighting.
import * as THREE from 'three';
import { mulberry32 } from '../util/noise.js';

const cache = new Map();

// Build albedo / normal / roughness canvases from per-pixel functions.
function paint(size, fn, { normal = 2.0, repeat = [1, 1] } = {}) {
  const S = size;
  const H = new Float32Array(S * S);
  const alb = new Uint8ClampedArray(S * S * 4), rgh = new Uint8ClampedArray(S * S * 4), nrm = new Uint8ClampedArray(S * S * 4);
  const out = { r: 0, g: 0, b: 0, h: 0, rough: 0.8 };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    fn(i / S, j / S, out);
    const k = j * S + i;
    H[k] = out.h;
    alb[k * 4] = out.r * 255; alb[k * 4 + 1] = out.g * 255; alb[k * 4 + 2] = out.b * 255; alb[k * 4 + 3] = 255;
    const r = out.rough * 255; rgh[k * 4] = r; rgh[k * 4 + 1] = r; rgh[k * 4 + 2] = r; rgh[k * 4 + 3] = 255;
  }
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const hl = H[j * S + ((i - 1 + S) % S)], hr = H[j * S + ((i + 1) % S)], hd = H[((j - 1 + S) % S) * S + i], hu = H[((j + 1) % S) * S + i];
    let nx = (hl - hr) * normal, ny = (hd - hu) * normal, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const k = (j * S + i) * 4;
    nrm[k] = (nx * 0.5 + 0.5) * 255; nrm[k + 1] = (ny * 0.5 + 0.5) * 255; nrm[k + 2] = (nz * 0.5 + 0.5) * 255; nrm[k + 3] = 255;
  }
  const tex = (data, srgb) => {
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(alb, true), normalMap: tex(nrm, false), roughnessMap: tex(rgh, false) };
}

// Periodic value noise: an fu x fv lattice over the unit square, so every texture tiles without seams.
const hash = (i, j, s) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 2147483647.5 - 1;
};
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
function vn(u, v, fu, fv, s) {
  const x = u * fu, y = v * fv, i = Math.floor(x), j = Math.floor(y), fx = fade(x - i), fy = fade(y - j);
  const i0 = ((i % fu) + fu) % fu, i1 = (i0 + 1) % fu, j0 = ((j % fv) + fv) % fv, j1 = (j0 + 1) % fv;
  const a = hash(i0, j0, s), b = hash(i1, j0, s), c = hash(i0, j1, s), d = hash(i1, j1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
// fractal sum; fu/fv are cells across the tile on each axis (anisotropic for grain, streaks and strands)
const tn2 = (u, v, fu, fv, seed = 0, o = 4) => {
  fu = Math.max(1, Math.round(fu)); fv = Math.max(1, Math.round(fv));
  let a = 0, w = 0.5;
  for (let k = 0; k < o; k++) { a += w * vn(u, v, fu, fv, (seed * 31 + k * 7) | 0); fu *= 2; fv *= 2; w *= 0.5; }
  return a;
};
const tn = (u, v, f, seed = 0, o = 4) => tn2(u, v, f, f, seed, o);
const mix = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Colours are sRGB (as a painter would pick them): weathered timber is ~0.55, not 0.35.
const RECIPES = {
  // corroded steel plate: orange-brown rust over dark scale, pitting and drip streaks running down
  rust: () => paint(256, (u, v, o) => {
    const n = tn(u, v, 4, 1), m = tn(u, v, 24, 7, 3), streak = tn2(u, v, 28, 3, 3, 3);
    const t = sstep(-0.6, 0.5, n + streak * 0.4 + m * 0.3);
    o.r = mix(0.33, 0.55, t) + m * 0.06; o.g = mix(0.21, 0.3, t) + m * 0.04; o.b = mix(0.15, 0.17, t) + m * 0.02;
    o.h = n * 0.5 + m * 0.4 + (m > 0.3 ? 0.3 : 0); o.rough = mix(0.62, 0.95, t);
  }, { normal: 3 }),
  // paint over steel: chalky and stained, flaking to rust in patches and along streaks
  hullPaint: () => paint(256, (u, v, o) => {
    const n = tn(u, v, 8, 11), m = tn(u, v, 32, 2, 3), streak = tn2(u, v, 40, 4, 12, 3);
    const flake = sstep(0.26, 0.34, n + m * 0.35);
    const stain = sstep(0.0, 0.4, streak + n * 0.3) * 0.12;
    const base = 0.8 + m * 0.04 - stain;
    o.r = mix(base, 0.52, flake); o.g = mix(base * 0.99, 0.3, flake); o.b = mix(base * 0.96, 0.18, flake);
    o.h = flake * 0.5 + m * 0.15; o.rough = mix(0.5, 0.92, flake);
  }, { normal: 2.5 }),
  // corrugated roofing: sine ribs, galvanising worn through to rust in patches
  tin: () => paint(256, (u, v, o) => {
    const rib = Math.sin(u * Math.PI * 2 * 12);
    const n = tn(u, v, 4, 5), m = tn(u, v, 24, 9, 3), run = tn2(u, v, 24, 2, 6, 3);
    const rust = sstep(0.2, 0.45, n + m * 0.25 + run * 0.3);
    o.r = mix(0.62, 0.56, rust) + m * 0.04; o.g = mix(0.63, 0.33, rust) + m * 0.03; o.b = mix(0.62, 0.2, rust);
    o.h = rib * 0.9 + m * 0.1; o.rough = mix(0.45, 0.92, rust);
  }, { normal: 1.6 }),
  // weathered planks with peeling white paint (colonial house walls); boards run horizontally
  boards: () => paint(256, (u, v, o) => {
    const board = Math.floor(v * 8), bv = (v * 8) % 1;
    const grain = tn2(u, v, 6, 96, board + 3, 3);
    const n = tn2(u, v, 5, 24, 4), m = tn2(u, v, 20, 48, 8, 3);              // peels in strips along the boards
    const peel = sstep(0.2, 0.28, n + m * 0.35 + ((board * 7) % 5) * 0.03);
    const wood = 0.56 + grain * 0.1;
    o.r = mix(0.86, wood, peel); o.g = mix(0.85, wood * 0.93, peel); o.b = mix(0.8, wood * 0.82, peel);
    const gap = bv < 0.05 ? 1 : 0, lap = 1 - bv * 0.12;                         // shadow line under each lap
    o.r *= lap * (1 - gap * 0.55); o.g *= lap * (1 - gap * 0.55); o.b *= lap * (1 - gap * 0.55);
    o.h = (gap ? -1 : bv * 0.4) + (1 - peel) * 0.12 + grain * 0.15; o.rough = mix(0.72, 0.9, peel);
  }, { normal: 2 }),
  // bare grey timber (boardwalks, poles, decks); boards run along v
  timber: () => paint(256, (u, v, o) => {
    const board = Math.floor(u * 4), bu = (u * 4) % 1;
    const grain = tn2(u, v, 96, 4, board * 3 + 1, 3);
    const n = tn(u, v, 6, 13);
    const c = 0.5 + grain * 0.12 + n * 0.06 + ((board * 5) % 3) * 0.025;
    o.r = c; o.g = c * 0.93; o.b = c * 0.84;
    const gap = bu < 0.05 ? 1 : 0;
    if (gap) { o.r *= 0.4; o.g *= 0.4; o.b *= 0.4; }
    o.h = (gap ? -1 : 0) + grain * 0.3; o.rough = 0.86;
  }, { normal: 2 }),
  // poured concrete, stained by rain runs and lichen
  concrete: () => paint(256, (u, v, o) => {
    const n = tn(u, v, 4, 21), m = tn(u, v, 48, 3, 3), run = tn2(u, v, 32, 3, 17, 3);
    const lichen = sstep(0.28, 0.5, tn(u, v, 12, 33, 3) + (1 - v) * 0.1) * 0.6;
    const c = 0.6 + n * 0.07 + m * 0.05 - Math.max(0, run) * 0.14;
    o.r = mix(c, 0.46, lichen * 0.55); o.g = mix(c * 0.985, 0.5, lichen * 0.55); o.b = mix(c * 0.95, 0.38, lichen * 0.55);
    o.h = m * 0.4 + (m > 0.4 ? -0.6 : 0); o.rough = 0.92;
  }, { normal: 1.6 }),
  // dried palm-frond thatch, laid in overlapping courses
  thatch: () => paint(256, (u, v, o) => {
    const ci = Math.floor(v * 10), course = (v * 10) % 1;
    const strand = tn2(u, v, 128, 10, ci + 5, 2);
    const n = tn(u, v, 5, 41);
    const c = 0.55 + strand * 0.14 + n * 0.06 - course * 0.14;
    o.r = c * 1.04; o.g = c * 0.9; o.b = c * 0.62;
    o.h = strand * 0.6 - course * 0.9; o.rough = 0.95;
  }, { normal: 2.5 }),
  // a woven palm-leaf mat (hut walls)
  weave: () => paint(128, (u, v, o) => {
    const a = Math.sin(u * Math.PI * 2 * 10), b = Math.sin(v * Math.PI * 2 * 10);
    const over = (Math.floor(u * 10) + Math.floor(v * 10)) % 2 ? a : b;
    const n = tn(u, v, 6, 51, 3);
    const c = 0.58 + over * 0.07 + n * 0.08;
    o.r = c; o.g = c * 0.88; o.b = c * 0.62;
    o.h = over; o.rough = 0.93;
  }, { normal: 1.2 }),
  // US Navy blue-grey over aluminium (the flying boat): sun-faded and chalky, panel lines, a few corrosion spots
  navy: () => paint(256, (u, v, o) => {
    const n = tn(u, v, 4, 61), m = tn(u, v, 32, 63, 3), streak = tn2(u, v, 48, 4, 65, 3);
    const pu = (u * 6) % 1, pv = (v * 3) % 1, panel = Math.min(pu, 1 - pu) < 0.012 || Math.min(pv, 1 - pv) < 0.02 ? 1 : 0;
    const fadeK = sstep(-0.35, 0.45, n) * 0.55 + streak * 0.12;
    const corr = sstep(0.34, 0.48, n * 0.5 + m * 0.75);
    o.r = mix(mix(0.3, 0.52, fadeK), 0.62, corr); o.g = mix(mix(0.37, 0.56, fadeK), 0.62, corr); o.b = mix(mix(0.46, 0.6, fadeK), 0.6, corr);
    o.r *= 1 - panel * 0.3; o.g *= 1 - panel * 0.3; o.b *= 1 - panel * 0.3;
    o.h = -panel + m * 0.15 + corr * 0.3; o.rough = mix(0.55, 0.85, corr + m * 0.2);
  }, { normal: 1.5 }),
};

// A MeshStandardMaterial with one of the painted surfaces. repeat scales the texture (tiles per UV unit).
export function surface(kind, { color = 0xffffff, repeat = [1, 1], metal = 0, side, rough = 1 } = {}) {
  let t = cache.get(kind);
  if (!t) { t = RECIPES[kind](); cache.set(kind, t); }
  const clone = (tx) => { const c = tx.clone(); c.repeat.set(repeat[0], repeat[1]); c.needsUpdate = true; return c; };
  const m = new THREE.MeshStandardMaterial({ color, map: clone(t.map), normalMap: clone(t.normalMap), roughnessMap: clone(t.roughnessMap), roughness: rough, metalness: metal });
  if (side !== undefined) m.side = side;
  m.name = 'surf-' + kind;
  return m;
}

// Box UVs in metres (so textures keep their scale on boxes of any size): u along the longer face axis.
export function boxMetres(w, h, d, scale = 1) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, n = g.attributes.normal, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let u, v;
    if (ny > 0.5) { u = x; v = z; } else if (nx > 0.5) { u = z; v = y; } else { u = x; v = y; }
    uv.setXY(i, u / scale, v / scale);
  }
  return g;
}

export const RNG = (seed) => mulberry32(seed);
