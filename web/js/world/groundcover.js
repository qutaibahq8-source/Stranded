// The small things underfoot: shells, coral bits, pebbles, seaweed along the wrack line, fallen leaves, twigs, dry palm
// fronds, wildflowers and beach vines; and the footprints left between them.
// Every kind is one instanced draw. The pieces sit on a tile that wraps around the camera. When one comes round to new
// ground, its place there is worked out once: the terrain triangle under it (so nothing floats or sinks), and from height,
// slope and the material masks whether it belongs there at all. Only the pieces that do are drawn.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util/noise.js';
import { GRID, getGrid, heightAt, regionAt } from './heightfield.js';

// ------------------------------------------------------------------ geometry (metres, lying on y = 0)
class Geo {
  constructor() { this.p = []; this.c = []; this.i = []; }
  v(x, y, z, r, g, b) { this.p.push(x, y, z); this.c.push(r, g, b); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  done() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i); g.computeVertexNormals();
    return g;
  }
}
// a grid of points turned into quads; `wrap` closes it around u
function sheet(G, nu, nv, fn, wrap = false) {
  const id = [];
  for (let v = 0; v <= nv; v++) for (let u = 0; u < (wrap ? nu : nu + 1); u++) id.push(G.v(...fn(u / nu, v / nv)));
  const w = wrap ? nu : nu + 1;
  for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) { const u1 = (u + 1) % w; G.quad(id[v * w + u], id[(v + 1) * w + u], id[(v + 1) * w + u1], id[v * w + u1]); }
}
const TAU = Math.PI * 2;
const G_ = {
  // a turret shell on its side, whorls ridged and banded
  spiral() {
    const G = new Geo();
    sheet(G, 8, 11, (u, v) => {
      const a = u * TAU, whorl = Math.abs(Math.sin((v * 4.5 + u * 0.5) * Math.PI)), r = 0.3 * Math.pow(1 - v, 0.85) * (0.8 + 0.26 * whorl) + 0.012;
      const k = 0.62 + 0.38 * whorl, s = v < 0.08 ? 0.7 : 1;
      return [(v - 0.45) * 1.0, r * Math.sin(a) + 0.22 - v * 0.14, r * Math.cos(a) * 0.95, k * s, k * s * 0.93, k * s * 0.86];
    }, true);
    return G.done();
  },
  // a scallop half: ribbed fan, hinge at the back
  scallop() {
    const G = new Geo();
    sheet(G, 14, 4, (u, v) => {
      const a = (u - 0.5) * 2.5, rib = Math.abs(Math.sin(u * 7 * Math.PI)), r = 0.06 + v * 0.5 * (1 - 0.1 * Math.abs(u - 0.5) * 2) + v * rib * 0.02;
      const k = 0.72 + 0.28 * rib, band = 0.88 + 0.12 * Math.sin(v * 16);
      return [Math.sin(a) * r, 0.2 * (1 - v * v) * (1 - 0.3 * Math.pow(Math.abs(u - 0.5) * 2, 2)) + rib * 0.02 * v + 0.005, Math.cos(a) * r - 0.25, k * band, k * band * (0.8 + 0.12 * v), k * band * (0.72 + 0.18 * v)];
    });
    return G.done();
  },
  // a broken piece of branching coral, bleached
  coral() {
    const G = new Geo(), R = mulberry32(5);
    const arm = (x, y, z, dx, dy, dz, l, r) => {
      const s = [dz, 0, -dx], sl = Math.hypot(...s) || 1;
      sheet(G, 5, 2, (u, v) => { const a = u * TAU, rr = r * (1 - v * 0.45) * (0.85 + R() * 0.3), k = 0.82 + 0.18 * v; return [x + dx * l * v + s[0] / sl * Math.cos(a) * rr, y + dy * l * v + Math.sin(a) * rr, z + dz * l * v + s[2] / sl * Math.cos(a) * rr, k, k * 0.97, k * 0.92]; }, true);
    };
    arm(-0.4, 0.08, 0, 1, 0.06, 0.1, 0.8, 0.1); arm(-0.1, 0.1, 0, 0.6, 0.5, 0.6, 0.42, 0.08); arm(0.1, 0.1, 0, 0.5, 0.25, -0.8, 0.4, 0.075); arm(-0.25, 0.08, 0, 0.1, 0.35, -0.9, 0.3, 0.07);
    return G.done();
  },
  pebble() {
    const ico = new THREE.IcosahedronGeometry(0.5, 1); ico.deleteAttribute('uv'); ico.deleteAttribute('normal');
    const g = mergeVertices(ico, 1e-4), p = g.attributes.position, c = [];
    const n = (x, y, z) => Math.sin(x * 5.1 + y * 2.3) * 0.07 + Math.sin(z * 6.3 - x * 3.1) * 0.06 + Math.sin(y * 7.7 + z * 2.9) * 0.04;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + n(x, y, z) * 1.6;
      p.setXYZ(i, x * k, y * k * 0.62 + 0.16, z * k * 0.82); const s = 0.86 + n(z * 2, x * 2, y * 2) * 1.6; c.push(s, s, s);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals();
    return g;
  },
  // torn ribbons of kelp in a tangle
  weed() {
    const G = new Geo(), R = mulberry32(9);
    for (let k = 0; k < 13; k++) {
      let a = R() * TAU, x = (R() - 0.5) * 0.75, z = (R() - 0.5) * 0.45; const turn = (R() - 0.5) * 3.2, w = 0.012 + R() * 0.02, y0 = 0.01 + R() * 0.05, pts = [];
      for (let s = 0; s <= 8; s++) { pts.push([x, y0 + Math.sin(s * 1.7 + k) * 0.02 + 0.012, z, a]); x += Math.cos(a) * 0.075; z += Math.sin(a) * 0.075; a += turn * 0.28 + (R() - 0.5) * 0.5; }
      let prev = null;
      pts.forEach(([px, py, pz, pa], s) => { const ww = w * (s === 8 ? 0.15 : 0.75 + 0.35 * Math.sin(s * 2.1 + k)), sh = 0.7 + 0.3 * R(), l = G.v(px - Math.sin(pa) * ww, py + 0.006, pz + Math.cos(pa) * ww, sh, sh, sh), r = G.v(px + Math.sin(pa) * ww, py - 0.001, pz - Math.cos(pa) * ww, sh * 0.8, sh * 0.8, sh * 0.8); if (prev) G.quad(prev[0], l, r, prev[1]); prev = [l, r]; });
    }
    return G.done();
  },
  // a dead leaf, cupped and curling at the tip
  leaf() {
    const G = new Geo(), st = []; const N = 5;
    for (let s = 0; s <= N; s++) {
      const t = s / N, w = 0.24 * Math.pow(Math.sin(Math.PI * Math.min(0.985, 0.04 + t * 0.95)), 0.75) + 0.004, y = 0.03 + 0.2 * Math.pow(Math.abs(t - 0.45), 2) * 2;
      st.push([G.v(t - 0.5, y + w * 0.28, -w, 0.92, 0.92, 0.92), G.v(t - 0.5, y, 0, 0.7, 0.68, 0.62), G.v(t - 0.5, y + w * 0.34, w, 1, 1, 1)]);
      if (s) { const [a, b] = [st[s - 1], st[s]]; G.quad(a[0], a[1], b[1], b[0]); G.quad(a[1], a[2], b[2], b[1]); }
    }
    const e = G.v(-0.68, 0.05, 0.02, 0.6, 0.55, 0.5), e2 = G.v(-0.5, 0.02, 0.012, 0.6, 0.55, 0.5); G.tri(st[0][1], e2, e);
    return G.done();
  },
  twig() {
    const G = new Geo();
    const stick = (pts, r) => sheet(G, 4, pts.length - 1, (u, v) => { const p = pts[Math.round(v * (pts.length - 1))], a = u * TAU, rr = r * (1 - v * 0.6), k = 0.8 + 0.2 * Math.cos(a); return [p[0], p[1] + Math.sin(a) * rr, p[2] + Math.cos(a) * rr, k, k, k]; }, true);
    stick([[-0.5, 0.03, 0], [-0.18, 0.05, 0.035], [0.15, 0.04, -0.02], [0.5, 0.03, 0.05]], 0.026);
    stick([[-0.05, 0.045, 0.01], [0.1, 0.07, 0.13], [0.2, 0.05, 0.24]], 0.015); stick([[0.2, 0.04, 0], [0.32, 0.07, -0.12]], 0.012);
    return G.done();
  },
  // a dropped palm frond, dry
  frond() {
    const G = new Geo(), R = mulberry32(21), arch = (t) => 0.05 + 0.16 * Math.sin(t * Math.PI) + t * 0.02;
    let pr = null;
    for (let s = 0; s <= 8; s++) { const t = s / 8, w = 0.022 * (1 - t * 0.85), x = t * 2.3 - 1.15, z = 0.12 * t * t, y = arch(t); const q = [G.v(x, y, z - w, 0.75, 0.7, 0.6), G.v(x, y + 0.02, z, 0.9, 0.85, 0.75), G.v(x, y, z + w, 0.75, 0.7, 0.6)]; if (pr) { G.quad(pr[0], pr[1], q[1], q[0]); G.quad(pr[1], pr[2], q[2], q[1]); } pr = q; }
    for (let k = 0; k < 46; k++) {
      const side = k % 2 ? 1 : -1, t = 0.16 + 0.82 * (k / 46), x = t * 2.3 - 1.15, z = 0.12 * t * t, l = (0.52 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI * 0.82) + 0.08) * (0.7 + R() * 0.45), lean = 0.55 + R() * 0.35, y = arch(t), droop = 0.02 + R() * 0.03, s = 0.7 + R() * 0.3;
      const a = G.v(x, y, z, s * 0.85, s * 0.82, s * 0.75), b = G.v(x + 0.035, y, z, s * 0.85, s * 0.82, s * 0.75);
      const mx = x + l * 0.5 * lean, mz = z + side * l * 0.5, m1 = G.v(mx, Math.max(0.015, y * 0.72 + 0.02), mz, s, s, s), m2 = G.v(mx + 0.03, Math.max(0.012, y * 0.7), mz, s * 0.86, s * 0.86, s * 0.86), e = G.v(x + l * lean, droop, z + side * l, s, s * 0.96, s * 0.9);
      G.quad(a, m1, m2, b); G.tri(m1, e, m2);
    }
    return G.done();
  },
  // a low herb with a few open blossoms (white in the vertex colours, tinted per plant)
  flower() {
    const G = new Geo(), R = mulberry32(33);
    for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + R() * 0.6, l = 0.1 + R() * 0.07, w = 0.026, c = Math.cos(a), s = Math.sin(a); const g0 = [0.13, 0.2, 0.05], g1 = [0.2, 0.34, 0.08]; const o = G.v(0, 0.01, 0, ...g0), p = G.v(c * l * 0.55 - s * w, 0.045, s * l * 0.55 + c * w, ...g1), q = G.v(c * l * 0.55 + s * w, 0.045, s * l * 0.55 - c * w, ...g1), e = G.v(c * l, 0.02, s * l, ...g1); G.tri(o, p, q); G.tri(p, e, q); }
    for (let f = 0; f < 3; f++) {
      const a = f / 3 * TAU + 0.5, x = Math.cos(a) * 0.05 * (f + 0.6), z = Math.sin(a) * 0.05 * (f + 0.6), h = 0.09 + R() * 0.08;
      const s0 = G.v(x * 0.3 - 0.003, 0, z * 0.3, 0.12, 0.2, 0.05), s1 = G.v(x * 0.3 + 0.003, 0, z * 0.3, 0.12, 0.2, 0.05), s2 = G.v(x, h, z, 0.18, 0.28, 0.08); G.tri(s0, s1, s2);
      const m = G.v(x, h + 0.004, z, 0.95, 0.72, 0.12);
      for (let p = 0; p < 5; p++) { const b = p / 5 * TAU + f, r = 0.024, w = 0.55; const l = G.v(x + Math.cos(b - w) * r, h + 0.009, z + Math.sin(b - w) * r, 1, 1, 1), t = G.v(x + Math.cos(b) * r * 1.35, h + 0.012, z + Math.sin(b) * r * 1.35, 1, 1, 1), q = G.v(x + Math.cos(b + w) * r, h + 0.009, z + Math.sin(b + w) * r, 1, 1, 1); G.quad(m, q, t, l); }
    }
    return G.done();
  },
  // beach morning glory: a runner over the sand with paired round leaves and a mauve trumpet
  vine() {
    const G = new Geo(), R = mulberry32(44), path = (t) => [t * 1.5 - 0.75, 0.018 + 0.012 * Math.sin(t * 17), 0.13 * Math.sin(t * 5.2)];
    let pr = null;
    for (let s = 0; s <= 10; s++) { const [x, y, z] = path(s / 10), q = [G.v(x, y, z - 0.006, 0.3, 0.16, 0.1), G.v(x, y + 0.006, z + 0.006, 0.36, 0.2, 0.12)]; if (pr) G.quad(pr[0], pr[1], q[1], q[0]); pr = q; }
    for (let k = 0; k < 17; k++) {
      const t = (k + 0.5) / 17, [x, y, z] = path(t), side = k % 2 ? 1 : -1, a = side * (1.1 + R() * 0.7), l = 0.05 + R() * 0.05, h = y + 0.03 + R() * 0.05, cx = x + Math.cos(a) * l, cz = z + Math.sin(a) * l, r = 0.045 + R() * 0.028, sh = 0.75 + R() * 0.35;
      const col = [0.13 * sh, 0.27 * sh, 0.075 * sh], hi = [0.19 * sh, 0.36 * sh, 0.11 * sh], m = G.v(cx, h - 0.008, cz, ...hi); let first = null, last = null;
      for (let p = 0; p <= 7; p++) { const b = a + (p / 7 - 0.5) * 2 * 2.75, rr = r * (1 - 0.22 * Math.exp(-Math.pow((p / 7 - 0.5) * 7, 2))); const v = G.v(cx + Math.cos(b) * rr, h + 0.008 + 0.012 * Math.cos(2 * (b - a)), cz + Math.sin(b) * rr, ...col); if (last !== null) G.tri(m, v, last); else first = v; last = v; }
      G.tri(m, first, last);
    }
    for (const t of [0.32, 0.74]) { const [x, y, z] = path(t), h = y + 0.075, m = G.v(x, h - 0.03, z + 0.03, 0.5, 0.1, 0.32); let last = null, first = null; for (let p = 0; p < 7; p++) { const b = p / 7 * TAU, v = G.v(x + Math.cos(b) * 0.034, h, z + 0.03 + Math.sin(b) * 0.034, 0.74, 0.36, 0.68); if (last !== null) G.tri(m, v, last); else first = v; last = v; } G.tri(m, first, last); }
    return G.done();
  },
};

// ------------------------------------------------------------------ the kinds
// n: pieces per tile; area: half-width of the tile; size: metres; sink: how much of it is in the ground; lift: metres above; pal: tints, one per piece; cover: the chance (0..1) that a
// piece stays, from g: h (height), land (0 beach .. 1 inland), wrack (1 on the last high tide's line), dirt, jungle, scoria,
// coral, grass (0..1 masks) and patchy (drifts a few metres wide)
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const sand = (g) => ss(-1.4, -0.6, g.h) * (1 - ss(3.4, 5.2, g.h));
const KINDS = [
  { id: 'spiral', n: 420, area: 13, size: [0.04, 0.1], cover: (g) => sand(g) * (0.24 + 0.7 * g.wrack), pal: [[0.86, 0.72, 0.55], [0.72, 0.5, 0.36], [0.9, 0.86, 0.78]], sink: 0.06, round: 1, rough: 0.38 },
  { id: 'scallop', n: 460, area: 13, size: [0.045, 0.105], cover: (g) => sand(g) * (0.24 + 0.7 * g.wrack), pal: [[0.92, 0.7, 0.56], [0.94, 0.88, 0.8], [0.78, 0.46, 0.4]], sink: 0.02, round: 1, rough: 0.42 },
  { id: 'coral', n: 620, area: 15, size: [0.04, 0.13], cover: (g) => sand(g) * (0.3 + 0.6 * g.wrack + g.coral * 0.6), pal: [[0.86, 0.83, 0.76], [0.8, 0.74, 0.66], [0.9, 0.78, 0.7]], sink: 0.05, round: 1, rough: 0.85 },
  { id: 'weed', n: 1500, area: 24, size: [0.35, 1.05], cover: (g) => ss(0.25, 0.6, g.h) * (1 - ss(1.9, 2.6, g.h)) * (g.wrack * 0.95 + 0.05) * (1 - g.mud), pal: [[0.17, 0.12, 0.045], [0.1, 0.105, 0.035], [0.25, 0.145, 0.06]], lift: 0.006, rough: 0.78, flat: 1 },
  { id: 'pebble', n: 3000, area: 15, size: [0.012, 0.06], big: 0.13, cover: (g) => ss(-1.6, -0.8, g.h) * (0.12 + 0.16 * g.wrack * (1 - g.land) + 0.3 * g.land * (1 - g.grass) + 0.55 * Math.max(g.dirt, g.scoria) + 0.12 * g.jungle), pal: [[0.36, 0.33, 0.3], [0.52, 0.47, 0.4], [0.24, 0.22, 0.21]], scoria: [0.2, 0.1, 0.075], sink: 0.12, round: 1, rough: 0.8 },
  { id: 'leaf', n: 7500, area: 15, size: [0.07, 0.17], cover: (g) => g.land * (0.8 * g.jungle + 0.22 * g.grass) * (0.35 + 0.65 * g.patchy), pal: [[0.4, 0.22, 0.075], [0.52, 0.36, 0.1], [0.2, 0.115, 0.06], [0.2, 0.26, 0.06]], lift: 0.004, rough: 0.7 },
  { id: 'twig', n: 1100, area: 18, size: [0.16, 0.6], cover: (g) => g.land * (0.6 * g.jungle + 0.2 * g.grass) + (1 - g.land) * ss(0.4, 1, g.h) * (0.05 + 0.3 * g.wrack), pal: [[0.26, 0.18, 0.12], [0.36, 0.29, 0.21], [0.17, 0.12, 0.085]], lift: 0.002, round: 1, rough: 0.9 },
  { id: 'frond', n: 90, area: 42, size: [0.7, 1.15], cover: (g) => ss(1.7, 2.4, g.h) * (1 - ss(12, 20, g.h)) * (0.55 - 0.35 * g.grass), pal: [[0.42, 0.31, 0.17], [0.5, 0.4, 0.23], [0.3, 0.24, 0.12]], lift: 0.012, rough: 0.8 },
  { id: 'flower', n: 1700, area: 18, size: [0.8, 1.5], cover: (g) => g.grass * (1 - g.jungle * 0.7) * ss(0.45, 0.75, g.patchy) * 0.9, pal: [[1, 0.96, 0.9], [0.95, 0.75, 0.16], [0.86, 0.5, 0.78]], blossom: 1, rough: 0.7 },
  { id: 'vine', n: 900, area: 24, size: [0.8, 1.45], cover: (g) => ss(2.1, 2.8, g.h) * (1 - ss(5, 6.8, g.h)) * ss(0.35, 0.62, g.patchy), pal: [[1, 1, 1], [0.9, 1, 0.8], [1.1, 1.02, 0.85]], lift: 0.008, rough: 0.55 },
];

export class GroundCover {
  constructor(scene, terrain) {
    this.grid = getGrid();
    this.ctrl = terrain.ctrlTexture.image.data; this.mask = terrain.grassTexture.image.data; this.maskN = terrain.grassTexture.image.width;
    this.u = { uCenter: { value: new THREE.Vector2() } };
    this.g = { h: 0, nx: 0, ny: 1, nz: 0, land: 0, wrack: 0, dirt: 0, jungle: 0, scoria: 0, coral: 0, grass: 0, patchy: 0, mud: 0 };
    this.group = new THREE.Group(); this.group.name = 'groundcover'; scene.add(this.group);
    this.kinds = KINDS.map((k, i) => this.make(k, i));
    this.on = true; this.at = null;
    this.prints = new Footprints(scene);
  }

  make(k, seed) {
    const src = G_[k.id](), geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(src.index); for (const a of ['position', 'normal', 'color']) geo.setAttribute(a, src.attributes[a]);
    const R = mulberry32(700 + seed * 13), n = k.n;
    const o = { k, n, use: n, ox: new Float32Array(n), oz: new Float32Array(n), keep: new Float32Array(n), size: new Float32Array(n), yaw: new Float32Array(n), r: new Float32Array(n * 3), tile: new Int32Array(n * 2).fill(0x7fffffff), ok: new Uint8Array(n), place: new Float32Array(n * 6), tint: new Float32Array(n * 3) };
    for (let i = 0; i < n; i++) {
      const s = R();
      o.ox[i] = (R() - 0.5) * 2 * k.area; o.oz[i] = (R() - 0.5) * 2 * k.area; o.keep[i] = R(); o.yaw[i] = R() * TAU;
      o.size[i] = k.big && R() < 0.035 ? k.big * (0.6 + R() * 0.6) : k.size[0] + (k.size[1] - k.size[0]) * s * s;
      for (let c = 0; c < 3; c++) o.r[i * 3 + c] = R();
    }
    const at = (name, size) => { const b = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size); b.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, b); return b; };
    o.aPos = at('aPos', 4); o.aUp = at('aUp', 4); o.aTint = at('aTint', 3);
    geo.instanceCount = 0; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: k.rough, metalness: 0, side: THREE.DoubleSide, envMapIntensity: k.round ? 0.45 : 0.7 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u, { uArea: { value: k.area } });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 aPos, aUp; attribute vec3 aTint; uniform vec2 uCenter; uniform float uArea;`)
        .replace('#include <color_vertex>', `vColor = ${k.blossom ? 'mix(color, color * aTint, step(0.98, color.b))' : 'color * aTint'};`)
        .replace('#include <beginnormal_vertex>', `
          vec3 rt = normalize(cross(aUp.xyz, vec3(sin(aUp.w), 0.0, cos(aUp.w))));
          mat3 B = mat3(rt, aUp.xyz, cross(rt, aUp.xyz));
          float sz = aPos.w * (1.0 - smoothstep(uArea * 0.62, uArea * 0.97, length(aPos.xz - uCenter)));   // shrink away before the tile's edge
          vec3 objectNormal = B * normal;`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = B * (position * sz) + aPos.xyz;
          ${k.round ? 'vColor *= mix(vec3(0.72, 0.5, 0.33), vec3(1.0), smoothstep(-0.25, 0.8, objectNormal.y));   // the sides face sand, not blue sky' : ''}
          ${k.flat ? 'vColor = mix(vColor, vec3(0.36, 0.28, 0.18), 0.8 * smoothstep(4.0, 15.0, length(aPos.xz - uCenter)));   // far strands are thinner than a pixel: sink them into the sand instead of dotting it black' : ''}`);
      // lying flat, both faces are lit from the sky
      if (k.flat) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);');
    };
    mat.customProgramCacheKey = () => 'groundcover' + (k.blossom ? '-blossom' : '') + (k.round ? '-round' : '') + (k.flat ? '-flat' : '');
    o.mesh = new THREE.Mesh(geo, mat);
    o.mesh.name = 'groundcover:' + k.id; o.mesh.frustumCulled = false; o.mesh.receiveShadow = true; o.mesh.matrixAutoUpdate = false;
    this.group.add(o.mesh);
    return o;
  }

  applySettings(s) {
    this.on = !!s.grass; this.at = null;
    for (const o of this.kinds) o.use = Math.round(o.n * (0.35 + 0.65 * s.vegetation));
  }

  // everything about the ground at (x, z)
  look(x, z) {
    const g = this.g, n = GRID.n, H = this.grid, fx = (x + GRID.half) / GRID.step, fz = (z + GRID.half) / GRID.step;
    const i = Math.min(n - 2, Math.max(0, Math.floor(fx))), j = Math.min(n - 2, Math.max(0, Math.floor(fz))), u = fx - i, v = fz - j;
    // the same two triangles per cell as the terrain mesh
    const b = H[j * n + i + 1], d = H[(j + 1) * n + i]; let gx, gz;
    if (u + v < 1) { const a = H[j * n + i]; gx = b - a; gz = d - a; g.h = a + gx * u + gz * v; }
    else { const e = H[(j + 1) * n + i + 1]; gx = e - d; gz = e - b; g.h = e - gx * (1 - u) - gz * (1 - v); }
    const l = 1 / Math.hypot(gx / GRID.step, 1, gz / GRID.step); g.nx = -gx / GRID.step * l; g.ny = l; g.nz = -gz / GRID.step * l;
    const c = (Math.round(fz) * n + Math.round(fx)) * 4, C = this.ctrl, S = this.maskN;
    g.dirt = (C[c] || 0) / 255; g.jungle = (C[c + 1] || 0) / 255; g.scoria = (C[c + 2] || 0) / 255; g.coral = (C[c + 3] || 0) / 255;
    g.grass = (this.mask[Math.floor((z + GRID.half) / (2 * GRID.half) * S) * S + Math.floor((x + GRID.half) / (2 * GRID.half) * S)] || 0) / 255;
    g.land = ss(2.6, 4.6, g.h);
    const line = 1.25 + 0.3 * Math.sin(x * 0.13 + 1) * Math.cos(z * 0.11) + 0.12 * Math.sin(x * 0.61 + z * 0.47), w = (g.h - line) / 0.26;
    g.wrack = Math.exp(-w * w);
    g.mud = x < 0 && z > 0 ? regionAt(x, z).mangroves : 0;
    g.patchy = 0.5 + 0.28 * Math.sin(x * 0.37 + 2 * Math.sin(z * 0.21)) + 0.28 * Math.sin(z * 0.43 + 1.7 * Math.sin(x * 0.19));
    return g;
  }

  settle(o, cx, cz) {
    const { k } = o, A = k.area, W = A * 2; let changed = o.drawn !== o.use;
    for (let i = 0; i < o.use; i++) {
      const tx = Math.floor((cx - o.ox[i] + A) / W), tz = Math.floor((cz - o.oz[i] + A) / W);
      if (o.tile[i * 2] === tx && o.tile[i * 2 + 1] === tz) continue;
      o.tile[i * 2] = tx; o.tile[i * 2 + 1] = tz;
      const x = o.ox[i] + tx * W, z = o.oz[i] + tz * W, g = this.look(x, z), was = o.ok[i];
      const ok = o.ok[i] = o.keep[i] < k.cover(g) * ss(0.7, 0.86, g.ny) ? 1 : 0;
      if (ok || was) changed = true;
      if (!ok) continue;
      const r0 = o.r[i * 3], r1 = o.r[i * 3 + 1], r2 = o.r[i * 3 + 2], tilt = k.flat || k.size[1] > 0.5 ? 0.04 : 0.35;
      let ux = g.nx + (r2 - 0.5) * tilt, uz = g.nz + (r1 - 0.5) * tilt; const l = 1 / Math.hypot(ux, g.ny, uz);
      o.place.set([x, g.h - (k.sink || 0) * o.size[i] + (k.lift || 0), z, ux * l, g.ny * l, uz * l], i * 6);
      const p = k.pal[Math.min(k.pal.length - 1, Math.floor(r0 * k.pal.length))], b = 0.82 + 0.36 * r1, sc = k.scoria ? Math.min(1, g.scoria * 1.4) : 0;
      for (let c = 0; c < 3; c++) o.tint[i * 3 + c] = (p[c] * (1 - sc) + (sc ? k.scoria[c] : 0) * sc) * b;
    }
    if (!changed) return;
    o.drawn = o.use;
    const P = o.aPos.array, U = o.aUp.array, T = o.aTint.array; let m = 0;
    for (let i = 0; i < o.use; i++) {
      if (!o.ok[i]) continue;
      const a = i * 6, q = m * 4;
      P[q] = o.place[a]; P[q + 1] = o.place[a + 1]; P[q + 2] = o.place[a + 2]; P[q + 3] = o.size[i];
      U[q] = o.place[a + 3]; U[q + 1] = o.place[a + 4]; U[q + 2] = o.place[a + 5]; U[q + 3] = o.yaw[i];
      T[m * 3] = o.tint[i * 3]; T[m * 3 + 1] = o.tint[i * 3 + 1]; T[m * 3 + 2] = o.tint[i * 3 + 2];
      m++;
    }
    for (const [b, s] of [[o.aPos, 4], [o.aUp, 4], [o.aTint, 3]]) { b.clearUpdateRanges(); b.addUpdateRange(0, m * s); b.needsUpdate = true; }
    o.mesh.geometry.instanceCount = m; o.mesh.visible = m > 0;
  }

  update(dt, G, camera) {
    const x = camera.position.x, z = camera.position.z;
    this.u.uCenter.value.set(x, z);
    this.group.visible = this.on && camera.position.y - Math.max(0, heightAt(x, z)) < 30;
    if (this.group.visible && (!this.at || Math.hypot(x - this.at.x, z - this.at.z) > 0.5)) {
      this.at = { x, z };
      for (const o of this.kinds) this.settle(o, x, z);
    }
    this.prints.update(dt, G);
  }
}

// ------------------------------------------------------------------ footprints
// Prints pressed into sand and mud: quads that multiply the ground under them by the light their dents catch and lose.
const PRINTS = 260;
function printTexture() {
  // r, g = slope, b = depth
  const W = 64, H = 128, hgt = new Float32Array(W * H), d = new Uint8Array(W * H * 4), sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = (i + 0.5) / W * 2 - 1, y = (j + 0.5) / H * 2 - 1;
    const sole = Math.hypot((x + 0.04) / 0.52, (y - 0.34) / 0.5), heel = Math.hypot(x / 0.4, (y + 0.58) / 0.27), arch = Math.max(Math.abs(x + 0.08) / 0.3, Math.abs(y + 0.2) / 0.34);
    const r = Math.min(sole, heel, arch), inside = 1 - sm(0.86, 1.02, r), rim = Math.exp(-Math.pow((r - 1.14) / 0.12, 2)) * 0.35;
    const tread = inside * 0.16 * (Math.sin(y * 34) > 0.1 ? 1 : 0);
    hgt[j * W + i] = -inside * 0.8 + rim + tread;
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const at = (a, b) => hgt[Math.min(H - 1, Math.max(0, b)) * W + Math.min(W - 1, Math.max(0, a))], k = (j * W + i) * 4;
    d[k] = 128 + Math.max(-127, Math.min(127, (at(i + 1, j) - at(i - 1, j)) * 150)); d[k + 1] = 128 + Math.max(-127, Math.min(127, (at(i, j + 1) - at(i, j - 1)) * 150)); d[k + 2] = Math.max(0, Math.min(255, -hgt[j * W + i] * 255)); d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, W, H); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
export class Footprints {
  constructor(scene) {
    const g = new THREE.InstancedBufferGeometry(), N = 3, p = [], uv = [], ix = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { p.push(i / N - 0.5, 0, j / N - 0.5); uv.push(i / N, j / N); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; ix.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(PRINTS * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(PRINTS * 4), 4); this.c = new THREE.InstancedBufferAttribute(new Float32Array(PRINTS * 3), 3);
    for (const x of [this.a, this.b, this.c]) x.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPos', this.a); g.setAttribute('aFoot', this.b); g.setAttribute('aNrm', this.c); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.u = { tPrint: { value: printTexture() }, uNow: { value: 0 }, uSunXZ: { value: new THREE.Vector2() } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
      blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: `attribute vec4 aPos, aFoot; attribute vec3 aNrm; uniform float uNow; varying vec2 vUv; varying float vK; varying vec2 vRot;
        void main() {
          vUv = vec2(aFoot.y > 0.0 ? uv.x : 1.0 - uv.x, uv.y);
          float s = sin(aFoot.x), c = cos(aFoot.x); vRot = vec2(s, c) ;
          vec2 q = position.xz * vec2(0.17, 0.36) * abs(aFoot.y);
          vec2 w = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
          float age = uNow - aPos.w; vK = (1.0 - smoothstep(aFoot.z * 0.55, aFoot.z, age)) * aFoot.w;
          vec3 P = vec3(aPos.x + w.x, aPos.y - (aNrm.x * w.x + aNrm.z * w.y) / aNrm.y + 0.006, aPos.z + w.y);
          vec4 mv = viewMatrix * vec4(P, 1.0); vK *= 1.0 - smoothstep(22.0, 40.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform sampler2D tPrint; uniform vec2 uSunXZ; varying vec2 vUv; varying float vK; varying vec2 vRot;
        void main() {
          vec3 t = texture2D(tPrint, vUv).rgb; vec2 g = t.rg * 2.0 - 1.004;
          vec2 sl = vec2(vRot.y * g.x + vRot.x * g.y, -vRot.x * g.x + vRot.y * g.y);
          float lit = 1.0 - t.b * 0.58 - dot(sl, uSunXZ) * 1.7;
          gl_FragColor = vec4(vec3(mix(1.0, clamp(lit, 0.3, 1.5), clamp(vK, 0.0, 1.0))), 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = -6; this.mesh.matrixAutoUpdate = false; this.mesh.name = 'footprints';
    scene.add(this.mesh);
    this.next = 0; this.t = 0; this.count = 0;
    this.walkers = new WeakMap();
  }
  press(x, z, yaw, left, size = 1, depth = 1) {
    const y = heightAt(x, z);
    if (y < 0.03 || y > 5.2) return;                       // sand, from the wash to where the grass starts
    const e = 0.2, nx = (heightAt(x - e, z) - heightAt(x + e, z)) / (2 * e), nz = (heightAt(x, z - e) - heightAt(x, z + e)) / (2 * e);
    if (nx * nx + nz * nz > 0.35) return;
    const i = this.next; this.next = (i + 1) % PRINTS; this.count = Math.min(PRINTS, this.count + 1);
    const life = y < 0.75 ? 7 : y < 1.2 ? 45 : 240;        // the wash smooths its own sand
    this.a.setXYZW(i, x, y, z, this.t); this.b.setXYZW(i, yaw, left ? size : -size, life, depth * (1 - 0.35 * Math.max(0, (y - 3.4) / 1.8))); this.c.setXYZ(i, nx, 1, nz);
    for (const b of [this.a, this.b, this.c]) b.needsUpdate = true;
    this.mesh.geometry.instanceCount = this.count;
  }
  // prints at every stride of anything that walks
  track(key, x, z, stride, size) {
    let w = this.walkers.get(key);
    if (!w) { this.walkers.set(key, w = { x, z, left: false }); return; }
    const dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz);
    if (d < stride) return;
    if (d < stride * 3) { const yaw = Math.atan2(dx, dz), s = w.left ? 0.1 : -0.1; this.press(x + Math.cos(yaw) * s, z - Math.sin(yaw) * s, yaw, w.left, size); w.left = !w.left; }
    w.x = x; w.z = z;
  }
  update(dt, G) {
    this.t += dt; this.u.uNow.value = this.t;
    const s = G.sky, k = Math.min(1, s.sunFactor ?? 1) * (1 - 0.7 * Math.min(1, G.weather?.state.overcast || 0));
    this.u.uSunXZ.value.set(s.sunDir.x, s.sunDir.z).multiplyScalar(k * Math.min(2.2, 0.75 / Math.max(0.25, s.sunDir.y)));
    const P = G.player;
    if (G.state === 'playing' && P?.onGround && !P.swimming) this.track(P, P.pos.x, P.pos.z, P.sprinting ? 1.05 : 0.68, 1);
    for (const a of G.ai?.agents || []) if (a.alive !== false && a.pos && Math.abs(a.pos.x - P.pos.x) < 45 && Math.abs(a.pos.z - P.pos.z) < 45) this.track(a, a.pos.x, a.pos.z, 0.72, 1.06);
  }
}
