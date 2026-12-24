// The boar and the shore crab, modelled in code: lofted bodies, shell-rendered bristles, jointed legs.
// makeCreature('boar' | 'crab') returns a Group whose parts share geometry between animals. Boars face +z.
//   userData.gait(phase, amount, time)  poses the legs; ai.js calls it every frame
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './util/noise.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Skin over a list of rings { c: centre, r: half width, u: reach up, d: reach down, e: squareness, col }, smoothed
// between rings. `axis` 'z' (bodies, heads) or 'y' (legs: r across, u forward, d back). UVs in metres.
function loft(rings, seg, { axis = 'z', sub = 4, noise = 0, seed = 1 } = {}) {
  const K = ['x', 'y', 'z', 'r', 'u', 'd', 'e', 'R', 'G', 'B'], rows = rings.map((q) => [...q.c, q.r, q.u ?? q.r, q.d ?? q.u ?? q.r, q.e ?? 1, ...(q.col || [1, 1, 1])]);
  const cat = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const fine = [];
  for (let i = 0; i < rows.length - 1; i++) for (let s = 0; s < sub; s++) { const t = s / sub; fine.push(K.map((_, k) => { const g = (j) => rows[Math.min(rows.length - 1, Math.max(0, j))][k]; const v = cat(g(i - 1), g(i), g(i + 1), g(i + 2), t); return k > 2 ? Math.max(k < 6 ? 0.0005 : 0, v) : v; })); }
  fine.push(rows[rows.length - 1]);
  const pos = [], uv = [], col = [], idx = [], rnd = mulberry32(seed); let len = 0;
  const ph = [rnd() * 6, rnd() * 6, rnd() * 6];
  fine.forEach((f, j) => {
    if (j) len += Math.hypot(f[0] - fine[j - 1][0], f[1] - fine[j - 1][1], f[2] - fine[j - 1][2]);
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), sg = (t, e) => Math.sign(t) * Math.abs(t) ** e;
      const n = 1 + noise * (Math.sin(a * 3 + len * 17 + ph[0]) * 0.5 + Math.sin(a * 5 - len * 29 + ph[1]) * 0.35);
      const w = sg(ca, f[6]) * f[3] * n, h = sg(sa, f[6]) * (sa > 0 ? f[4] : f[5]) * n;
      if (axis === 'z') pos.push(f[0] + w, f[1] + h, f[2]); else pos.push(f[0] + w, f[1], f[2] + h);
      uv.push(i / seg * Math.PI * (f[3] + (f[4] + f[5]) / 2), len); col.push(f[7], f[8], f[9]);
    }
  });
  const N = seg + 1, flip = axis === 'z' ? (fine[fine.length - 1][2] > fine[0][2]) : (fine[fine.length - 1][1] < fine[0][1]);
  for (let j = 0; j < fine.length - 1; j++) for (let i = 0; i < seg; i++) { const a = j * N + i, b = a + N; if (flip) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  // weld the seam's normals
  const nm = g.attributes.normal; for (let j = 0; j < fine.length; j++) { const a = j * N, b = a + seg, x = nm.getX(a) + nm.getX(b), y = nm.getY(a) + nm.getY(b), z = nm.getZ(a) + nm.getZ(b), l = Math.hypot(x, y, z) || 1; nm.setXYZ(a, x / l, y / l, z / l); nm.setXYZ(b, x / l, y / l, z / l); }
  return g;
}
const tint = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
const clean = (g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color', 'aShell'].includes(k)) g.deleteAttribute(k); return g.index ? g : g; };
const merge = (l) => mergeGeometries(l.map((g) => clean(g.index ? g.toNonIndexed() : g)), false);
const ball = (r, x, y, z, c, sx = 1, sy = 1, sz = 1, s = 10) => { const g = new THREE.SphereGeometry(r, s, Math.max(6, s - 2)); g.scale(sx, sy, sz); g.translate(x, y, z); return tint(g, c); };
function horn(pts, r0, r1, c, seg = 7) {   // tapering tube through points
  const curve = new THREE.CatmullRomCurve3(pts), n = 10, g = new THREE.TubeGeometry(curve, n, 1, seg, false), P = g.attributes.position, p = V(0, 0, 0), q = V(0, 0, 0);
  for (let j = 0; j <= n; j++) { curve.getPointAt(j / n, q); const r = r0 + (r1 - r0) * j / n; for (let i = 0; i <= seg; i++) { const k = j * (seg + 1) + i; p.fromBufferAttribute(P, k).sub(q).multiplyScalar(r).add(q); P.setXYZ(k, p.x, p.y, p.z); } }
  g.computeVertexNormals(); return tint(g, c);
}

// ------------------------------------------------------------------ fur: the skin repeated outward in shells
const SHELLS = 9;
function furry(g, lengthAt, comb) {
  const base = g.index ? g.toNonIndexed() : g, list = [], P = base.attributes.position, N = base.attributes.normal, n = P.count;
  for (let s = 0; s <= SHELLS; s++) {
    const c = base.clone(), t = s / SHELLS, p = c.attributes.position, a = new Float32Array(n).fill(t);
    if (s) for (let i = 0; i < n; i++) { const L = lengthAt(P.getX(i), P.getY(i), P.getZ(i)) * t; p.setXYZ(i, P.getX(i) + N.getX(i) * L * 0.62 + comb[0] * L * t, P.getY(i) + N.getY(i) * L * 0.62 + comb[1] * L * t, P.getZ(i) + N.getZ(i) * L * 0.62 + comb[2] * L * t); }
    c.setAttribute('aShell', new THREE.BufferAttribute(a, 1)); list.push(clean(c));
  }
  return mergeGeometries(list, false);
}
function furMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.FrontSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aShell; varying float vShell; varying vec2 vFur;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vShell = aShell; vFur = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying float vShell; varying vec2 vFur;
      float furHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        // hairs: long thin cells lying along the body, each column slipped by its own amount and bent a little, so no grid shows
        vec2 w = vFur + vec2(sin(vFur.y * 61.0) * 0.0035 + sin(vFur.y * 23.0 + vFur.x * 40.0) * 0.005, 0.0);
        float cx = floor(w.x * 330.0), slip = furHash(vec2(cx, 3.0)); vec2 q = vec2(w.x * 330.0, w.y * 95.0 + slip * 17.0), c = vec2(cx, floor(q.y)), f = vec2(fract(q.x) - 0.5, fract(q.y) - 0.5); float h = furHash(c);
        vec2 cq = vFur * vec2(38.0, 17.0) + vec2(sin(vFur.y * 40.0), sin(vFur.x * 50.0)) * 0.6; float clump = mix(furHash(floor(cq)), furHash(floor(cq * 1.7 + 0.5) + 9.0), 0.5);
        float far = clamp((fwidth(q.x) + fwidth(q.y)) * 0.5 - 0.6, 0.0, 1.0);          // too small to resolve: thin the outer shells instead of sparkling
        float len = mix(0.35 + 0.65 * h, 0.62, far) * (0.72 + 0.28 * clump);
        if (vShell > 0.02 && (vShell > len || (far < 0.9 && abs(f.x) * 1.15 + f.y * f.y * 0.8 > 0.62 - 0.4 * vShell / len))) discard;
        diffuseColor.rgb *= (0.34 + 0.95 * vShell) * (0.72 + 0.5 * h) * (0.8 + 0.4 * clump);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.36, 0.27), smoothstep(0.82, 1.0, h) * vShell * 0.45);   // grizzled tips
      }`);
  };
  m.customProgramCacheKey = () => 'boar-fur';
  return m;
}
let mats = null;
const M = () => mats ||= { fur: furMaterial(), skin: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }), wet: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22 }), shell: shellMaterial() };

// ------------------------------------------------------------------ boar
function buildBoar() {
  const F = [0.17, 0.125, 0.085], D = [0.07, 0.052, 0.04], C = [0.195, 0.148, 0.103], S = [0.115, 0.07, 0.06];
  const ring = (z, y, r, u, d, col = F, e = 0.92) => ({ c: [0, y, z], r, u, d, e, col });
  const g = new THREE.Group(), m = M();
  const body = loft([ring(-0.63, 0.6, 0.02, 0.02, 0.02), ring(-0.6, 0.585, 0.095, 0.1, 0.12), ring(-0.48, 0.565, 0.165, 0.165, 0.18), ring(-0.22, 0.545, 0.185, 0.19, 0.195), ring(0.06, 0.545, 0.195, 0.225, 0.205), ring(0.27, 0.56, 0.185, 0.265, 0.215), ring(0.42, 0.57, 0.15, 0.235, 0.2), ring(0.55, 0.56, 0.115, 0.18, 0.15), ring(0.62, 0.55, 0.06, 0.1, 0.08)], 30, { noise: 0.018, seed: 4 });
  const mane = (x, y, z) => { const top = Math.max(0, y - 0.62) / 0.2, k = Math.exp(-((x / 0.055) ** 2)) * Math.min(1, top); return 0.034 + 0.085 * k * Math.min(1, Math.max(0, (z + 0.45) / 0.5)) - (y < 0.42 ? 0.014 : 0); };
  const bm = new THREE.Mesh(furry(body, mane, [0, -0.35, -0.85]), m.fur); bm.name = 'body'; g.add(bm);
  // head
  const head = new THREE.Group(); head.name = 'head'; head.position.set(0, 0.6, 0.46); head.rotation.x = 0.22; g.add(head);
  const hg = loft([ring(-0.06, 0.0, 0.1, 0.14, 0.13), ring(0.02, 0, 0.12, 0.15, 0.145), ring(0.13, -0.02, 0.112, 0.118, 0.135, C), ring(0.23, -0.05, 0.088, 0.082, 0.108, C), ring(0.33, -0.085, 0.06, 0.056, 0.078, D), ring(0.43, -0.11, 0.045, 0.042, 0.052, D), ring(0.475, -0.115, 0.044, 0.044, 0.046, S)], 24, { noise: 0.012, seed: 8 });
  head.add(new THREE.Mesh(furry(hg, (x, y, z) => Math.max(0.0015, 0.03 * (1 - z / 0.4)) + (Math.abs(x) > 0.07 && y < 0 && z < 0.2 ? 0.014 : 0) + 0.05 * Math.exp(-((x / 0.04) ** 2)) * Math.max(0, 1 - z / 0.12) * (y > 0.08 ? 1 : 0), [0, -0.3, -0.9]), m.fur));
  const hard = [];
  const disc = loft([ring(0.468, -0.115, 0.043, 0.042, 0.044, S), ring(0.488, -0.112, 0.046, 0.046, 0.041, S), ring(0.503, -0.112, 0.042, 0.042, 0.037, S), ring(0.507, -0.113, 0.004, 0.004, 0.004, [0.09, 0.055, 0.048])], 20, { sub: 3 }); hard.push(disc);
  for (const s of [-1, 1]) {
    hard.push(ball(0.011, s * 0.019, -0.112, 0.503, [0.015, 0.01, 0.01], 0.8, 1.2, 0.5), ball(0.0125, s * 0.0845, 0.018, 0.185, [0.012, 0.009, 0.008]), ball(0.021, s * 0.0775, 0.018, 0.182, [0.06, 0.045, 0.035], 0.8, 0.75, 1.1));
    hard.push(horn([V(s * 0.038, -0.15, 0.37), V(s * 0.066, -0.148, 0.39), V(s * 0.079, -0.112, 0.392), V(s * 0.074, -0.075, 0.375)], 0.0105, 0.002, [0.62, 0.54, 0.38]), horn([V(s * 0.036, -0.135, 0.335), V(s * 0.06, -0.128, 0.345), V(s * 0.068, -0.1, 0.342)], 0.009, 0.003, [0.55, 0.47, 0.33]));
    // ears: cupped leaves
    const e = new THREE.PlaneGeometry(1, 1, 6, 8), P = e.attributes.position; for (let i = 0; i < P.count; i++) { const u = P.getX(i), v = P.getY(i) + 0.5, w = 0.052 * Math.sin(Math.min(1, v * 1.15 + 0.12) * Math.PI) ** 0.6 * (1 - v * 0.35); P.setXYZ(i, s * (0.082 + v * 0.05) + u * w * 1.6, 0.095 + v * 0.125, 0.015 - v * 0.02 + (0.25 - u * u) * -0.055); }
    e.computeVertexNormals(); hard.push(tint(e, [0.09, 0.065, 0.05])); const b = e.clone(); { const ix = b.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } b.computeVertexNormals(); tint(b, [0.13, 0.09, 0.075]); } hard.push(b);
  }
  hard.push(horn([V(-0.03, -0.158, 0.44), V(0, -0.165, 0.455), V(0.03, -0.158, 0.44)], 0.004, 0.004, [0.05, 0.03, 0.03]));
  head.add(new THREE.Mesh(merge(hard), m.skin));
  // tail
  g.add(new THREE.Mesh(merge([horn([V(0, 0.66, -0.6), V(0.01, 0.62, -0.66), V(0.02, 0.5, -0.68), V(0, 0.42, -0.67)], 0.014, 0.006, D), horn([V(0, 0.43, -0.67), V(0.005, 0.38, -0.68), V(0, 0.33, -0.675)], 0.013, 0.002, [0.03, 0.022, 0.018])]), m.skin));
  // legs: thigh or shoulder on a pivot, shin on a second one, cloven hooves
  const R = (y, z, r, u, d, col) => ({ c: [0, y, z], r, u, d, col });
  const leg = (rear) => {
    const up = rear ? loft([R(0.1, -0.02, 0.05, 0.09, 0.09, F), R(0.02, -0.015, 0.078, 0.115, 0.1, F), R(-0.1, 0.0, 0.06, 0.08, 0.075, F), R(-0.2, -0.03, 0.036, 0.045, 0.045, D), R(-0.25, -0.05, 0.028, 0.032, 0.034, D)], 14, { axis: 'y' })
      : loft([R(0.1, 0, 0.045, 0.07, 0.07, F), R(0.0, 0, 0.07, 0.085, 0.085, F), R(-0.12, 0, 0.05, 0.055, 0.055, F), R(-0.22, 0.005, 0.034, 0.038, 0.036, D), R(-0.27, 0.004, 0.032, 0.036, 0.032, D)], 14, { axis: 'y' });
    const lo = [loft([R(0.03, 0, 0.033, 0.037, 0.037, D), R(-0.05, 0.002, 0.028, 0.03, 0.033, D), R(-0.13, 0.004, 0.024, 0.026, 0.029, D), R(-0.18, 0.006, 0.03, 0.033, 0.033, D), R(-0.205, 0.014, 0.024, 0.026, 0.024, D)], 12, { axis: 'y' })];
    for (const s of [-1, 1]) { const h = new THREE.CylinderGeometry(0.0135, 0.02, 0.05, 9); h.scale(1, 1, 1.45); h.rotateX(-0.22); h.translate(s * 0.0165, -0.222, 0.026); lo.push(tint(h, [0.022, 0.018, 0.016])); const dw = new THREE.ConeGeometry(0.008, 0.028, 6); dw.rotateX(2.6); dw.translate(s * 0.018, -0.17, -0.028); lo.push(tint(dw, [0.022, 0.018, 0.016])); }
    return [furry(up, (x, y) => 0.005 + 0.036 * Math.min(1, Math.max(0, (y + 0.24) / 0.26)), [0, -0.7, -0.35]), merge(lo)];
  };
  const L = [leg(false), leg(true)];
  for (const [n, x, z, k] of [['leg_fl', 0.105, 0.29, 0], ['leg_fr', -0.105, 0.29, 0], ['leg_bl', 0.1, -0.41, 1], ['leg_br', -0.1, -0.41, 1]]) {
    const p = new THREE.Group(); p.name = n; p.position.set(x, 0.505, z); p.add(new THREE.Mesh(L[k][0], m.fur));
    const q = new THREE.Group(); q.name = 'shin_' + n.slice(4); q.position.set(0, -0.255, k ? -0.05 : 0.004); q.add(new THREE.Mesh(L[k][1], m.skin)); p.add(q); g.add(p);
  }
  return g;
}

// ------------------------------------------------------------------ crab
function shellMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 });
  m.onBeforeCompile = (s) => {      // mottling and fine granules in object space
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vObj = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vObj; float ch(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float cn(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(ch(i), ch(i + vec3(1,0,0)), f.x), mix(ch(i + vec3(0,1,0)), ch(i + vec3(1,1,0)), f.x), f.y), mix(mix(ch(i + vec3(0,0,1)), ch(i + vec3(1,0,1)), f.x), mix(ch(i + vec3(0,1,1)), ch(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      { float a = cn(vObj * 60.0), b = cn(vObj * 170.0 + 5.0), c = cn(vObj * 480.0); diffuseColor.rgb *= 0.62 + 0.55 * a + 0.3 * (b - 0.5); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.42, 0.24), smoothstep(0.7, 0.86, b) * 0.4); diffuseColor.rgb *= 0.86 + 0.28 * c; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor + (cn(vObj * 300.0) - 0.5) * 0.35, 0.15, 1.0);');
  };
  m.customProgramCacheKey = () => 'crab-shell';
  return m;
}
function buildCrab() {
  const g = new THREE.Group(), m = M(), T = [0.34, 0.085, 0.035], U = [0.55, 0.36, 0.22], K = [0.05, 0.03, 0.025], O = [0.5, 0.17, 0.06];
  const H = 0.062, parts = [];
  // carapace: broader than long, arched, toothed along the front edge, creased into regions; paler underneath
  const NA = 56, NR = 12, pos = [], col = [], idx = [], uv = [];
  const edge = (a) => { const s = Math.sin(a), c = Math.cos(a); let r = 1 / Math.hypot(c / 0.098, s / (s > 0 ? 0.066 : 0.074)); r *= 1 - 0.12 * Math.max(0, -s) ** 3; if (s > 0.12 && s < 0.86) r += 0.0052 * Math.abs(Math.sin(a * 13)); if (s > 0.9) r -= 0.004 * Math.cos((a - Math.PI / 2) * 24); return r; };
  for (const up of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= NR; j++) for (let i = 0; i <= NA; i++) {
      const a = i / NA * Math.PI * 2, t = j / NR, r = edge(a) * t, x = Math.cos(a) * r, z = Math.sin(a) * r;
      let y = up > 0 ? 0.034 * (1 - t ** 2.6) + 0.004 * Math.cos(x * 90) * Math.cos(z * 80) * (1 - t) - 0.005 * Math.exp(-(((Math.abs(x) - 0.03 - z * 0.2) / 0.006) ** 2)) * (1 - t) : -0.03 * (1 - t ** 3.2) - (Math.abs(x) < 0.03 && z < 0 ? 0.003 : 0);
      pos.push(x, H + y, z); uv.push(x, z); const c = up > 0 ? T.map((v, k) => v + (O[k] - v) * t * t * 0.7) : U; col.push(...c);
    }
    for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) { const a = base + j * (NA + 1) + i, b = a + NA + 1; if (up > 0) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); cg.setIndex(idx); cg.computeVertexNormals();
  parts.push(cg);
  // mouthparts and eye stalks
  for (const s of [-1, 1]) { parts.push(ball(0.012, s * 0.009, H - 0.012, 0.058, U, 0.7, 1.2, 0.5)); parts.push(horn([V(s * 0.02, H + 0.008, 0.058), V(s * 0.026, H + 0.024, 0.067), V(s * 0.028, H + 0.034, 0.068)], 0.0048, 0.004, O)); parts.push(horn([V(s * 0.008, H + 0.004, 0.064), V(s * 0.016, H + 0.016, 0.085), V(s * 0.03, H + 0.02, 0.1)], 0.0014, 0.0005, O, 5)); }
  g.add(new THREE.Mesh(merge(parts), m.shell));
  g.add(new THREE.Mesh(merge([-1, 1].map((s) => ball(0.0078, s * 0.0285, H + 0.04, 0.0685, K, 0.9, 1.25, 0.9, 12))), m.wet));
  // eight walking legs: flattened thigh up and out, shin down, a dark pointed toe
  const legGeo = (L) => merge([
    seg3([V(0, 0, 0), V(0.028 * L, 0.02 * L, 0), V(0.062 * L, 0.036 * L, 0)], [0.0078, 0.0105, 0.0072], 0.62, T),
    seg3([V(0.06 * L, 0.036 * L, 0), V(0.084 * L, 0.028 * L, 0), V(0.106 * L, -0.002 * L, 0)], [0.0078, 0.0076, 0.0052], 0.62, O),
    seg3([V(0.105 * L, 0, 0), V(0.118 * L, -0.03 * L, 0), V(0.122 * L, -0.056, 0)], [0.0052, 0.0034, 0.0006], 0.7, K)]);
  const legs = [];
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const L = [1.02, 1.12, 1.08, 0.9][i], fan = [0.55, 0.16, -0.22, -0.68][i], p = new THREE.Group(); p.name = `leg_c${s > 0 ? i : i + 4}`;
    p.position.set(s * [0.062, 0.072, 0.07, 0.056][i], H - 0.012, [0.032, 0.008, -0.018, -0.042][i]);
    p.rotation.order = 'YXZ'; const base = s > 0 ? -fan : Math.PI + fan; p.rotation.y = base; p.add(new THREE.Mesh(legGeo(L), m.shell)); g.add(p);
    legs.push({ base, ph: (i * 0.5 + (s > 0 ? 0 : 0.25)) * Math.PI * 2 });
  }
  // claws, one heavier than the other
  for (const s of [-1, 1]) {
    const k = s > 0 ? 1.28 : 1, c = new THREE.Group(); c.name = s > 0 ? 'claw_l' : 'claw_r'; c.position.set(s * 0.058, H - 0.008, 0.045); g.add(c);
    const palm = []; const W = (x, y, z) => V(s * x * k, y * k, z * k);
    palm.push(seg3([W(0, 0, 0), W(0.026, 0.006, 0.016), W(0.042, 0.004, 0.034)], [0.011 * k, 0.014 * k, 0.011 * k], 0.85, T), seg3([W(0.04, 0.004, 0.032), W(0.042, 0.006, 0.046), W(0.034, 0.005, 0.056)], [0.012 * k, 0.0145 * k, 0.011 * k], 0.85, O));
    palm.push(seg3([W(0.036, 0.004, 0.054), W(0.024, 0.006, 0.075), W(0.008, 0.002, 0.089), W(-0.006, -0.004, 0.096)], [0.011 * k, 0.0215 * k, 0.0125 * k, 0.0022 * k], 0.6, O), seg3([W(0.02, 0.018, 0.08), W(0.006, 0.022, 0.093), W(-0.01, 0.008, 0.1)], [0.0085 * k, 0.0078 * k, 0.0018 * k], 0.7, U));
    for (let t = 0; t < 4; t++) palm.push(ball(0.0026 * k, s * (0.011 - t * 0.0045) * k, (0.009 - t * 0.002) * k, (0.0895 + t * 0.0022) * k, [0.7, 0.6, 0.48], 1, 1, 1, 6));
    c.add(new THREE.Mesh(merge(palm), m.shell));
  }
  g.userData.legs = legs;
  return g;
}
// one segment of a jointed limb: a flattened tapering tube through 3–4 points
function seg3(pts, radii, flat, c) {
  const curve = new THREE.CatmullRomCurve3(pts), n = 9, sg = 9, pos = [], idx = [], uv = [], p = V(0, 0, 0), t = V(0, 0, 0), a = V(0, 0, 0), b = V(0, 0, 0);
  for (let j = 0; j <= n; j++) {
    const u = j / n, q = u * (radii.length - 1), i0 = Math.min(radii.length - 2, Math.floor(q)), f = q - i0; let r = radii[i0] + (radii[i0 + 1] - radii[i0]) * (f * f * (3 - 2 * f)); if (j === 0 || j === n) r *= 0.55;
    curve.getPoint(u, p); curve.getTangent(u, t); a.set(0, 1, 0).cross(t).normalize(); if (a.lengthSq() < 0.5) a.set(0, 0, 1); b.crossVectors(t, a).normalize();
    for (let i = 0; i <= sg; i++) { const w = i / sg * 6.2832, x = Math.cos(w) * r * flat, y = Math.sin(w) * r; pos.push(p.x + a.x * x + b.x * y, p.y + a.y * x + b.y * y, p.z + a.z * x + b.z * y); uv.push(i / sg, u); }
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < sg; i++) { const k = j * (sg + 1) + i, l = k + sg + 1; idx.push(k, k + 1, l, k + 1, l + 1, l); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return tint(g, c);
}

// ------------------------------------------------------------------
const templates = {};
export function makeCreature(kind) {
  const build = { boar: buildBoar, crab: buildCrab }[kind]; if (!build) return null;
  const t = templates[kind] ||= build(), g = t.clone(true), get = (n) => g.getObjectByName(n);
  if (kind === 'boar') {
    const s = 0.94 + Math.random() * 0.22; g.scale.setScalar(s);
    const legs = [['fl', 0], ['br', 0.12], ['fr', Math.PI], ['bl', Math.PI + 0.12]].map(([n, p]) => [get('leg_' + n), get('shin_' + n), p, n[0] === 'b']), head = get('head'), body = get('body'), off = Math.random() * 9;
    g.userData.gait = (ph, amt, time) => {
      for (const [l, q, p, rear] of legs) { const a = Math.sin(ph + p); l.rotation.x = a * amt * 0.75; q.rotation.x = Math.max(0, Math.cos(ph + p)) * amt * 1.1 * (rear ? 0.8 : 1); }
      const graze = amt < 0.06 ? Math.max(0, Math.sin(time * 0.35 + off)) ** 0.5 : 0;               // roots about when standing
      head.rotation.x += ((0.22 + graze * 0.62 + Math.sin(ph) * amt * 0.08 + (graze > 0.6 ? Math.sin(time * 7 + off) * 0.05 : 0)) - head.rotation.x) * 0.12;
      head.rotation.y = Math.sin(time * 0.6 + off) * 0.18 * (1 - Math.min(1, amt * 2)); body.position.y = Math.abs(Math.sin(ph)) * amt * 0.03;
    };
  } else {
    const s = 0.95 + Math.random() * 0.5; g.scale.setScalar(s); const inner = new THREE.Group(); g.rotation.y = Math.PI / 2; inner.add(g);   // crabs go sideways
    const legs = t.userData.legs.map((l, i) => [get('leg_c' + i), l]), cl = get('claw_l'), cr = get('claw_r'), off = Math.random() * 9;
    inner.userData.gait = (ph, amt, time) => {
      for (const [o, l] of legs) { const a = ph * 2.2 + l.ph; o.rotation.y = l.base + Math.cos(a) * amt * 0.12; o.rotation.z = Math.max(0, Math.sin(a)) * amt * 0.5 + Math.cos(a) * amt * 0.12; }
      const w = Math.max(0, Math.sin(time * 0.9 + off) - 0.55) * (1 - amt); cl.rotation.x = -w * 1.6; cr.rotation.x = -Math.max(0, Math.sin(time * 1.3 + off * 2) - 0.7) * 1.2; g.position.y = Math.abs(Math.sin(ph * 2.2)) * amt * 0.004;
    };
    return inner;
  }
  return g;
}
