// The dressing kit: everything the gang, the castaways and the crash left lying around. Canvas tents with guy ropes,
// sandbag walls, camouflage and fishing nets, tarpaulins over stacked stores, rope coils, lobster pots, washing lines,
// torn aircraft skin, burst suitcases. All built from code in photographed materials (surfaces.js); scanned CC0 props
// (jerrycans, tyres, toolboxes…) are placed through instancing. sites.js decides what goes where.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { photo } from './surfaces.js';
import { box, cyl, cylGeo, strut, instanced, textPlane } from './build.js';
import { mulberry32 } from '../util/noise.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const RGB = (r, g, b) => new THREE.Color().setRGB(r, g, b);
const _q = new THREE.Quaternion(), _up = V(0, 1, 0);

// ------------------------------------------------------------------ materials (made once, on first use)
const made = new Map();
const once = (k, f) => { let m = made.get(k); if (!m) made.set(k, m = f()); return m; };
const grain = (m, vary) => { m.vertexColors = true; m.userData.wrap = true; m.userData.vary = vary; return m; };
export const MAT = {
  get wood() { return once('wood', () => grain(photo('wood', { color: RGB(1.15, 1.02, 0.86) }), 0.32)); },
  get woodDark() { return once('woodDark', () => grain(photo('wood', { color: RGB(0.5, 0.42, 0.34) }), 0.25)); },
  get board() { return once('board', () => grain(photo('wood', { color: RGB(1.3, 1.0, 0.68), normal: 0.7 }), 0.35)); },
  get rope() { return once('rope', () => photo('burlap', { color: RGB(1.05, 0.95, 0.75), scale: 0.35, normal: 1.4 })); },
  get burlap() { return once('burlap', () => photo('burlap', { color: RGB(1.1, 1.05, 0.95), normal: 1.3 })); },
  get tin() { return once('tin', () => photo('tin', { metal: 0.4, side: THREE.DoubleSide })); },
  get rust() { return once('rust', () => photo('rust', { metal: 0.35 })); },
  get flake() { return once('flake', () => photo('flake', { color: RGB(0.8, 0.8, 0.8), metal: 0.45 })); },
  get steel() { return once('steel', () => photo('flake', { color: RGB(0.28, 0.28, 0.29), metal: 0.6, scale: 0.6 })); },
  get concrete() { return once('concrete', () => photo('concrete', {})); },
  get rubber() { return once('rubber', () => new THREE.MeshStandardMaterial({ color: 0x1b1a19, roughness: 0.9 })); },
  get paper() { return once('paper', () => new THREE.MeshStandardMaterial({ color: 0xd9ceb2, roughness: 0.95, side: THREE.DoubleSide })); },
  get orange() { return once('orange', () => new THREE.MeshStandardMaterial({ color: 0xc94a18, roughness: 0.6 })); },
  get white() { return once('white', () => new THREE.MeshStandardMaterial({ color: 0xcfccc2, roughness: 0.6 })); },
  get glass() { return once('glass', () => new THREE.MeshStandardMaterial({ color: 0x2f4a30, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.72 })); },
  get glow() { return once('glow', () => new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffa040, emissiveIntensity: 2.2, roughness: 0.4 })); },
  get chrome() { return once('chrome', () => new THREE.MeshStandardMaterial({ color: 0x9a9da0, roughness: 0.35, metalness: 0.9 })); },
  // dyed canvas: tents, tarps, shirts, bags
  cloth(hex, opts = {}) { return once('cloth' + hex + JSON.stringify(opts), () => photo('canvas', { color: hex, side: THREE.DoubleSide, normal: 0.8, ...opts })); },
  get camo() { return once('camo', camoMaterial); },
  get net() { return once('net', netMaterial); },
};

function canvasTexture(size, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// scrim net: a cord mesh garnished with ragged leaf-shaped strips
function camoMaterial() {
  const rnd = mulberry32(5150);
  const t = canvasTexture(1024, (g, S) => {
    g.clearRect(0, 0, S, S);
    g.strokeStyle = '#3a3a26'; g.lineWidth = 3;
    for (let i = -S; i < S * 2; i += 42) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + S, S); g.moveTo(i + S, 0); g.lineTo(i, S); g.stroke(); }
    const cols = ['#4c5a2e', '#3b4a26', '#6a6a3a', '#5a4a2e', '#39422a', '#74703f'];
    for (let k = 0; k < 620; k++) {
      const x = rnd() * S, y = rnd() * S, a = rnd() * 6.28, l = 26 + rnd() * 46, w = 10 + rnd() * 17;
      g.fillStyle = cols[(rnd() * cols.length) | 0];
      for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
        if (x + ox < -80 || x + ox > S + 80 || y + oy < -80 || y + oy > S + 80) continue;
        g.save(); g.translate(x + ox, y + oy); g.rotate(a); g.beginPath();
        g.moveTo(-l, 0); g.quadraticCurveTo(-l * 0.4, -w, l * 0.1, -w * 0.55); g.quadraticCurveTo(l * 0.4, -w * 1.1, l, -w * 0.1);
        g.quadraticCurveTo(l * 0.35, w * 0.35, l * 0.15, w); g.quadraticCurveTo(-l * 0.5, w * 0.5, -l, 0); g.fill(); g.restore();
      }
    }
  });
  const m = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95 });
  t.repeat.set(1 / 2.6, 1 / 2.6);
  return m;
}
// fishing net: knotted diamond mesh
function netMaterial() {
  const t = canvasTexture(512, (g, S) => {
    g.clearRect(0, 0, S, S);
    g.strokeStyle = '#5d6b5a'; g.lineWidth = 7;
    const n = 8, d = S / n;
    for (let i = -n; i <= n * 2; i++) { g.beginPath(); g.moveTo(i * d, 0); g.lineTo(i * d + S, S); g.moveTo(i * d + S, 0); g.lineTo(i * d, S); g.stroke(); }
    g.fillStyle = '#7d8a74';
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (const o of [0, 0.5]) { g.beginPath(); g.arc((i + o) * d, (j + o) * d, 7, 0, 7); g.fill(); }
  });
  t.repeat.set(1 / 0.5, 1 / 0.5);
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.03, depthWrite: false, side: THREE.DoubleSide, roughness: 0.95 });
}

// ------------------------------------------------------------------ building blocks
// A sheet of cloth: f(u, v) gives the position, w x h its size in metres (for the weave).
export function sheet(parent, mat, nx, ny, w, h, f, { collide = false } = {}) {
  const pos = [], uv = [], idx = [], p = V(0, 0, 0);
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const q = f(i / nx, j / ny, p) || p; pos.push(q.x, q.y, q.z); uv.push(i / nx * w, j / ny * h); }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.userData.noCollide = !collide;
  parent.add(m);
  return m;
}
// a rope between two points, hanging by `sag` metres
export function rope(parent, a, b, sag = 0, r = 0.008, mat = MAT.rope) {
  const pts = [];
  const n = sag > 0 ? 8 : 1;
  for (let i = 0; i <= n; i++) { const t = i / n, p = a.clone().lerp(b, t); p.y -= sag * 4 * t * (1 - t); pts.push(p); }
  const len = a.distanceTo(b);
  const g = new THREE.TubeGeometry(n > 1 ? new THREE.CatmullRomCurve3(pts) : new THREE.LineCurve3(a, b), n * 2, r, 5, false);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * r * 6.28, uv.getX(i) * len);
  const m = new THREE.Mesh(g, mat); m.userData.noCollide = true; parent.add(m);
  return m;
}
export function soft(parent, w, h, d, mat, x, y, z, ry = 0, rad = 0.05, rx = 0, rz = 0) {
  const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(rad, Math.min(w, h, d) * 0.49));
  const P = g.attributes.position, N = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < P.count; i++) {
    const ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, P.getX(i), P.getZ(i)); else if (ax >= az) uv.setXY(i, P.getZ(i), P.getY(i)); else uv.setXY(i, P.getX(i), P.getY(i));
  }
  const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz, 'YXZ'); parent.add(m);
  return m;
}
const quiet = (m) => { m.userData.noCollide = true; return m; };

// ------------------------------------------------------------------ camp gear
// A canvas ridge tent, mouth toward +z: sagging roof panels, low side walls, tied-back flaps, guy ropes and pegs,
// a groundsheet, a bedroll and a lamp inside.
export function tent(color = 0x56603c, seed = 1) {
  const g = new THREE.Group(), rnd = mulberry32(seed * 97 + 3);
  const c = MAT.cloth(color, { fade: 1.3 }), L = 2.1, W = 1.18, H = 1.72, EH = 0.42;
  const ridge = (z) => H - 0.09 * (1 - (z / L) ** 2) + Math.sin(z * 5 + seed) * 0.008;
  for (const s of [-1, 1]) {
    // roof panel: pulled tight at the poles and at three guy points, slack between
    sheet(g, c, 24, 10, L * 2, 1.75, (u, v, p) => {
      const z = -L + u * L * 2, pull = Math.abs(Math.sin(u * Math.PI * 3)) * 0.055 * Math.sin(v * Math.PI * 0.9);
      const x = v * W, y = ridge(z) + (EH - ridge(z)) * v;
      const belly = Math.sin(v * Math.PI) * 0.075 * (0.6 + 0.4 * Math.sin(u * Math.PI)) + pull + Math.sin(u * 40 + v * 9) * 0.004;
      return p.set(s * (x - belly * 0.62), y - belly * 0.7, z);
    }, { collide: true });
    // wall down to the ground, scalloped between the pegs
    sheet(g, c, 24, 3, L * 2, EH, (u, v, p) => p.set(s * (W + 0.03 * v + Math.sin(u * Math.PI * 6) * 0.02 * v + 0.012 * Math.sin(u * 50)), EH * (1 - v) + (v === 1 ? Math.abs(Math.sin(u * Math.PI * 6)) * 0.025 : 0), -L + u * L * 2));
    // the flap this side, tied back
    sheet(g, c, 8, 10, 0.7, 1.5, (u, v, p) => {
      const y0 = H - 0.05 - v * (H - 0.08), open = v ** 0.8;
      const x = (1 - y0 / H) * W * (1 - u * 0.42) * 0.98 + 0.01;
      return p.set(s * x * 0.985, y0 - 0.02, L + 0.035 + (1 + Math.sin(u * Math.PI * 3.5 + s)) * 0.05 * open + u * 0.16 * open);
    });
    // side guys
    for (const z of [-L * 0.66, 0, L * 0.66]) { const pg = V(s * (W + 0.85), 0.02, z * 1.06); rope(g, V(s * W, EH, z), pg, 0, 0.005); quiet(cyl(g, 0.012, 0.006, 0.26, MAT.woodDark, pg.x, 0.05, pg.z, 5, 0, 0, s * 0.45)); }
  }
  // back wall and its seam
  sheet(g, c, 10, 8, W * 2, H, (u, v, p) => { const y = v * (ridge(-L)), hw = W * Math.min(1, (H - y) / (H - EH)); return p.set((u - 0.5) * 2 * hw, y, -L + 0.02 - Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.06); }, { collide: true });
  // poles, ridge rope, fore and aft guys
  for (const s of [-1, 1]) {
    cyl(g, 0.024, 0.028, H + 0.12, MAT.wood, 0, (H + 0.12) / 2, s * (L - 0.05), 7);
    const pg = V(rnd() * 0.2 - 0.1, 0.02, s * (L + 1.5));
    rope(g, V(0, H + 0.02, s * L), pg, 0, 0.006); quiet(cyl(g, 0.014, 0.007, 0.3, MAT.woodDark, pg.x, 0.06, pg.z, 5, s * 0.45));
  }
  rope(g, V(0, H + 0.01, -L), V(0, H + 0.01, L), 0.07, 0.007);
  // inside
  sheet(g, MAT.cloth(0x3a4650), 6, 10, 2.1, 4, (u, v, p) => p.set((u - 0.5) * 2.1, 0.02 + Math.abs(Math.sin(u * 9 + v * 13)) * 0.012, -L + 0.1 + v * (L * 2 - 0.3)));
  soft(g, 0.68, 0.1, 1.75, MAT.cloth(0x6b5a3e), -0.6, 0.09, -0.6, 0, 0.045);
  sheet(g, MAT.cloth(0x4a5a52), 10, 12, 0.8, 1.1, (u, v, p) => p.set(-0.6 + (u - 0.5) * 0.86, 0.15 - Math.max(0, Math.abs(u - 0.5) - 0.4) * 0.9 + Math.sin(u * 14 + v * 8) * 0.012, -0.35 + (v - 0.5) * 1.1 + Math.sin(u * 5) * 0.03));
  soft(g, 0.42, 0.12, 0.28, MAT.cloth(0x8a8470), -0.6, 0.18, -1.32, 0.1, 0.055);
  soft(g, 0.36, 0.3, 0.5, MAT.cloth(0x3f4a34), 0.72, 0.17, -1.4, 0.3, 0.1);
  lantern(g, 0.45, 0.02, 0.55);
  return g;
}

export function lantern(parent, x, y, z, lit = true) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  quiet(cyl(g, 0.07, 0.075, 0.06, MAT.steel, 0, 0.03, 0, 12)); quiet(cyl(g, 0.045, 0.05, 0.13, lit ? MAT.glow : MAT.glass, 0, 0.125, 0, 10));
  quiet(cyl(g, 0.03, 0.055, 0.05, MAT.steel, 0, 0.215, 0, 10));
  for (const s of [-1, 1]) quiet(strut(g, V(s * 0.065, 0.05, 0), V(s * 0.05, 0.23, 0), 0.004, MAT.steel, 4));
  const h = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.004, 5, 14, Math.PI), MAT.steel); h.position.y = 0.23; g.add(quiet(h));
  return g;
}

// one filled sandbag, 0.62 x 0.17 x 0.36 m, slumped, with a tied neck
let bagGeo = null;
function sandbagGeo() {
  if (bagGeo) return bagGeo;
  const g = new THREE.SphereGeometry(1, 16, 10); g.rotateZ(Math.PI / 2);
  const P = g.attributes.position, uv = g.attributes.uv;
  const se = (t, e) => Math.sign(t) * Math.abs(t) ** e;
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    x = se(x, 0.55) * 0.31; z = se(z, 0.62) * 0.185; y = se(y, 0.7) * 0.092;
    const end = Math.max(0, Math.abs(x) - 0.24) / 0.07;
    z *= 1 - end * 0.18; y *= 1 - end * 0.3;
    y += Math.sin(x * 23) * 0.006 + Math.cos(z * 31 + x * 11) * 0.005;
    P.setXYZ(i, x, y, z); uv.setXY(i, x, z + y);
  }
  g.computeVertexNormals();
  return bagGeo = g;
}
// A sandbag wall along a line of points (local x,z), `rows` high, bricks staggered; gh(x,z) = ground height.
export function sandbags(parent, pts, rows, gh = () => 0, seed = 1) {
  const rnd = mulberry32(seed * 31 + 7), mats = [], cols = [], STEP = 0.58, RISE = 0.155;
  for (let r = 0; r < rows; r++) {
    let carry = (r % 2) * STEP / 2;
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1], len = Math.hypot(bx - ax, bz - az), rot = -Math.atan2(bz - az, bx - ax);
      let d = carry;
      for (; d <= len; d += STEP) {
        if (r === rows - 1 && rnd() < 0.18) continue;                       // gaps in the top course
        const t = d / len, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        _q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.12, rot + (rnd() - 0.5) * 0.16, (rnd() - 0.5) * 0.1));
        mats.push(new THREE.Matrix4().compose(V(x + (rnd() - 0.5) * 0.05, gh(x, z) + 0.06 + r * RISE, z + (rnd() - 0.5) * 0.05), _q.clone(), V(1, 1 + rnd() * 0.15, 1)));
        const v = 0.78 + rnd() * 0.36; cols.push(RGB(v, v * (0.95 + rnd() * 0.06), v * (0.86 + rnd() * 0.1)));
      }
      carry = d - len;
    }
  }
  const im = instanced(parent, sandbagGeo(), MAT.burlap, mats, cols); im.castShadow = true;
  return im;
}

// Camouflage net over four (or more) poles: local corner heights, sagging between.
export function camoNet(w, d, h, seed = 1) {
  const g = new THREE.Group(), rnd = mulberry32(seed * 13 + 1);
  const hs = [0, 1, 2, 3].map(() => h * (0.88 + rnd() * 0.24));
  sheet(g, MAT.camo, 22, 18, w + 1.6, d + 1.6, (u, v, p) => {
    const cx = Math.min(1, Math.max(0, (u * (w + 1.6) - 0.8) / w)), cz = Math.min(1, Math.max(0, (v * (d + 1.6) - 0.8) / d));
    const ox = Math.max(0, Math.abs(u - 0.5) * (w + 1.6) - w / 2), oz = Math.max(0, Math.abs(v - 0.5) * (d + 1.6) - d / 2);
    const top = (hs[0] * (1 - cx) + hs[1] * cx) * (1 - cz) + (hs[2] * (1 - cx) + hs[3] * cx) * cz;
    const sag = 0.42 * Math.sin(cx * Math.PI) ** 0.7 * 0.6 + 0.35 * Math.sin(cz * Math.PI) * 0.7;
    return p.set((u - 0.5) * (w + 1.6) * 1, top - sag * 0.75 - (ox + oz) * 0.95 + Math.sin(u * 17 + v * 11) * 0.03, (v - 0.5) * (d + 1.6));
  });
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], i) => {
    strut(g, V(sx * w / 2 * 1.02, -0.2, sz * d / 2 * 1.02), V(sx * w / 2, hs[i] + 0.05, sz * d / 2), 0.035, MAT.woodDark, 7);
    const peg = V(sx * (w / 2 + 1.5), 0.02, sz * (d / 2 + 1.3)); rope(g, V(sx * w / 2, hs[i], sz * d / 2), peg, 0, 0.006);
  });
  return g;
}

// A work awning: a stretched tarpaulin on six posts with a lamp hanging from the ridge.
export function awning(w, d, h, color = 0x6a7a80) {
  const g = new THREE.Group(), c = MAT.cloth(color, { fade: 1.4 });
  sheet(g, c, 24, 16, w + 0.5, d + 0.7, (u, v, p) => {
    const x = (u - 0.5) * (w + 0.5), z = (v - 0.5) * (d + 0.7);
    const span = Math.abs(Math.sin(u * Math.PI * 2)) * 0.1, roof = h + 0.55 * (1 - Math.abs(v - 0.5) * 2);
    return p.set(x, roof - span - 0.1 * Math.sin(Math.abs(v - 0.5) * 2 * Math.PI) - (v < 0.02 || v > 0.98 ? 0.1 + 0.04 * Math.sin(u * 30) : 0) + Math.sin(u * 23 + v * 7) * 0.01, z);
  });
  for (const x of [-w / 2, 0, w / 2]) {
    for (const s of [-1, 1]) {
      cyl(g, 0.045, 0.055, h + 0.35, MAT.wood, x, h / 2 - 0.17, s * d / 2, 8);
      rope(g, V(x, h, s * d / 2), V(x * 1.12, 0.02, s * (d / 2 + 1.35)), 0, 0.007);
      quiet(cyl(g, 0.018, 0.008, 0.34, MAT.woodDark, x * 1.12, 0.05, s * (d / 2 + 1.35), 5, s * 0.45));
    }
    quiet(strut(g, V(x, h, -d / 2), V(x, h + 0.52, 0), 0.03, MAT.wood, 6)); quiet(strut(g, V(x, h, d / 2), V(x, h + 0.52, 0), 0.03, MAT.wood, 6));
  }
  quiet(strut(g, V(-w / 2 - 0.15, h + 0.52, 0), V(w / 2 + 0.15, h + 0.52, 0), 0.035, MAT.wood, 7));
  rope(g, V(0.6, h + 0.5, 0), V(0.6, h + 0.05, 0), 0, 0.005); lantern(g, 0.6, h - 0.27, 0);
  return g;
}

// Stores stacked on a pallet under a lashed tarpaulin.
export function tarpStack(w = 1.7, d = 1.2, h = 1.05, color = 0x3f5a6a, seed = 1) {
  const g = new THREE.Group(), rnd = mulberry32(seed * 71 + 5);
  pallet(g, 0, 0, 0, 0, w + 0.1, d + 0.1);
  const step = (x) => (x < -w * 0.08 ? 1 : 0.72 + rnd.k);                        // two stacks of unequal height
  rnd.k = 0.06;
  sheet(g, MAT.cloth(color, { fade: 1.4 }), 30, 26, w + 1.6, d + 1.6, (u, v, p) => {
    const x = (u - 0.5) * (w + 1.5), z = (v - 0.5) * (d + 1.5);
    const ox = Math.max(0, Math.abs(x) - w / 2), oz = Math.max(0, Math.abs(z) - d / 2), o = Math.max(ox, oz);
    const top = h * step(x) + 0.14;
    const drop = Math.min(1, o / 0.12);
    const fold = Math.sin((Math.abs(x) > w / 2 ? z : x) * 13 + seed) * 0.035 * drop;
    const y = top + (0.03 - top) * Math.min(1, Math.max(0, o - 0.03) / 0.62) - 0.03 * Math.sin((x / w + 0.5) * Math.PI * 2) ** 2;
    return p.set(Math.sign(x) * (Math.min(Math.abs(x), w / 2) + Math.min(ox, 0.1 + ox * 0.22)) + fold, Math.max(0.015 + (o > 0.6 ? 0.01 : 0), y), Math.sign(z) * (Math.min(Math.abs(z), d / 2) + Math.min(oz, 0.1 + oz * 0.22)) + fold);
  });
  const core = box(g, w, h * 0.95, d, MAT.board, 0, h * 0.5, 0); core.visible = true;
  for (const x of [-w * 0.3, w * 0.28]) {                                     // lashings
    const t = h * step(x) + 0.17;
    rope(g, V(x, t, -d / 2 - 0.08), V(x, t, d / 2 + 0.08), 0, 0.009);
    for (const s of [-1, 1]) rope(g, V(x, t, s * (d / 2 + 0.08)), V(x, 0.1, s * (d / 2 + 0.22)), 0, 0.009);
  }
  return g;
}

export function pallet(parent, x, y, z, ry = 0, w = 1.2, d = 1.0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
  for (const s of [-0.44, 0, 0.44]) box(g, w, 0.08, 0.07, MAT.woodDark, 0, 0.05, s * d);
  const n = 7; for (let i = 0; i < n; i++) box(g, w / n * 0.78, 0.022, d, MAT.board, -w / 2 + (i + 0.5) * w / n, 0.102, 0);
  return g;
}

// A plank table with whatever is on it: 'cards', 'map', 'radio', 'food'
export function table(kind = 'cards', seed = 1) {
  const g = new THREE.Group(), rnd = mulberry32(seed * 211 + 9), H = 0.74;
  for (let i = 0; i < 5; i++) box(g, 1.5 + rnd() * 0.08, 0.035, 0.158, MAT.board, (rnd() - 0.5) * 0.04, H, -0.33 + i * 0.165);
  for (const x of [-0.58, 0.58]) { box(g, 0.05, 0.07, 0.76, MAT.wood, x, H - 0.05, 0); for (const s of [-1, 1]) quiet(strut(g, V(x, H - 0.03, s * 0.3), V(x, 0, -s * 0.34), 0.028, MAT.wood, 5)); }
  quiet(strut(g, V(-0.58, H * 0.48, 0), V(0.58, H * 0.48, 0), 0.025, MAT.wood, 5));
  const T = H + 0.02;
  if (kind === 'cards') {
    for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.062, 0.088), MAT.paper); m.rotation.set(-Math.PI / 2, 0, rnd() * 6); m.position.set((rnd() - 0.5) * 0.7, T + 0.002 + i * 0.0006, (rnd() - 0.5) * 0.4); g.add(quiet(m)); }
    for (let i = 0; i < 4; i++) bottle(g, -0.55 + rnd() * 1.1, T, -0.25 + rnd() * 0.5, rnd() < 0.25);
    for (let i = 0; i < 3; i++) mug(g, (rnd() - 0.5) * 1.1, T, (rnd() - 0.5) * 0.5);
  } else if (kind === 'map' || kind === 'radio') {
    chart(g, 0.05, T + 0.003, 0.02, 0.2);
    quiet(strut(g, V(-0.2, T + 0.012, 0.16), V(-0.05, T + 0.012, 0.2), 0.004, MAT.orange, 5)); mug(g, 0.5, T, 0.2); mug(g, -0.44, T, 0.24);
    if (kind === 'radio') fieldRadio(g, -0.42, T, -0.18, 0.2);
  } else {
    for (let i = 0; i < 5; i++) { const t = quiet(cyl(g, 0.037, 0.037, 0.105, i % 2 ? MAT.chrome : MAT.flake, -0.5 + rnd() * 1, T + 0.052, (rnd() - 0.5) * 0.5, 12)); if (i === 3) { t.rotation.z = Math.PI / 2; t.position.y = T + 0.037; } }
    mug(g, 0.3, T, 0.18); mug(g, -0.1, T, -0.2); bottle(g, 0.52, T, -0.2);
    quiet(cyl(g, 0.16, 0.12, 0.09, MAT.steel, 0.05, T + 0.045, 0.05, 16));
  }
  lantern(g, 0.62, T, -0.27);
  return g;
}
export function bottle(parent, x, y, z, fallen = false) {
  const pts = [[0, 0], [0.034, 0], [0.036, 0.02], [0.036, 0.14], [0.03, 0.17], [0.014, 0.2], [0.013, 0.25], [0.016, 0.255], [0.016, 0.27], [0, 0.27]].map(([a, b]) => new THREE.Vector2(a, b));
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 14), MAT.glass); m.position.set(x, y + (fallen ? 0.036 : 0), z); if (fallen) m.rotation.set(Math.PI / 2, 0, x * 40); parent.add(quiet(m));
}
export function mug(parent, x, y, z) {
  const pts = [[0, 0.004], [0.034, 0.004], [0.038, 0.09], [0.041, 0.09], [0.039, 0], [0, 0]].map(([a, b]) => new THREE.Vector2(a, b));
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 14), MAT.flake); m.position.set(x, y, z); parent.add(quiet(m));
  const h = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.004, 5, 10, Math.PI), MAT.flake); h.rotation.z = -Math.PI / 2; h.position.set(x + 0.038, y + 0.045, z); parent.add(quiet(h));
}
// a nautical chart with the island pencilled in
const chartMat = () => once('chart', () => new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide, map: (() => { const t = canvasTexture(512, (c, S) => {
  c.fillStyle = '#d8cda9'; c.fillRect(0, 0, S, S); c.strokeStyle = 'rgba(60,80,95,.45)'; c.lineWidth = 1;
  for (let i = 0; i <= 8; i++) { c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64, S); c.moveTo(0, i * 64); c.lineTo(S, i * 64); c.stroke(); }
  const blob = (r, w) => { c.beginPath(); for (let k = 0; k <= 60; k++) { const a = k / 60 * 6.283, q = r * (1 + 0.16 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 7)); c.lineTo(250 + Math.cos(a) * q * w, 265 + Math.sin(a) * q); } c.closePath(); };
  c.fillStyle = 'rgba(120,160,170,.35)'; blob(175, 1.15); c.fill(); c.fillStyle = '#c9b77f'; blob(120, 1.15); c.fill(); c.strokeStyle = '#4a4030'; c.lineWidth = 2; c.stroke();
  for (const r of [85, 55, 28]) { blob(r, 1.1); c.lineWidth = 1; c.stroke(); }
  c.strokeStyle = '#a02a1a'; c.lineWidth = 4; for (const [x, y] of [[360, 285], [150, 190], [235, 150], [330, 145]]) { c.beginPath(); c.moveTo(x - 9, y - 9); c.lineTo(x + 9, y + 9); c.moveTo(x + 9, y - 9); c.lineTo(x - 9, y + 9); c.stroke(); }
  c.setLineDash([10, 7]); c.lineWidth = 2; c.beginPath(); c.moveTo(360, 285); c.quadraticCurveTo(300, 180, 235, 150); c.lineTo(150, 190); c.stroke();
  c.setLineDash([]); c.fillStyle = 'rgba(90,60,30,.12)'; for (const [x, y, r] of [[90, 420, 46], [430, 90, 30]]) { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
}); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })() }));
export function chart(parent, x, y, z, ry = 0, w = 0.72) {
  const m = sheet(parent, chartMat(), 8, 6, 1, 1, (u, v, p) => p.set((u - 0.5) * w, Math.max(0, Math.abs(u - 0.5) - 0.42) * 0.25 + Math.sin(v * 9) * 0.002, (0.5 - v) * w * 0.72));
  m.position.set(x, y, z); m.rotation.y = ry; return m;
}
export function fieldRadio(parent, x, y, z, ry = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
  soft(g, 0.4, 0.24, 0.24, MAT.cloth(0x4a5238, { normal: 0.2 }), 0, 0.125, 0, 0, 0.012);
  quiet(box(g, 0.36, 0.2, 0.01, MAT.steel, 0, 0.125, 0.122));
  for (const [a, b, r] of [[-0.12, 0.16, 0.03], [-0.03, 0.16, 0.018], [0.04, 0.16, 0.018], [-0.03, 0.08, 0.014], [0.04, 0.08, 0.014]]) quiet(cyl(g, r, r, 0.02, MAT.rubber, a, b, 0.135, 12, Math.PI / 2));
  quiet(box(g, 0.09, 0.05, 0.006, MAT.glow, 0.12, 0.16, 0.128)); quiet(cyl(g, 0.04, 0.04, 0.012, MAT.steel, 0.12, 0.075, 0.13, 14, Math.PI / 2));
  quiet(strut(g, V(0.17, 0.24, -0.08), V(0.2, 1.15, -0.1), 0.004, MAT.chrome, 4));
  rope(g, V(-0.15, 0.06, 0.14), V(-0.3, 0.02, 0.24), 0.03, 0.006, MAT.rubber); soft(g, 0.06, 0.035, 0.09, MAT.rubber, -0.31, 0.02, 0.27, 0.4, 0.012);
}

// logs to sit on, a tripod with a pot over the fire
export function campSeats(rnd = Math.random, r = 1.75, n = 3) {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) { const a = i / n * 6.283 + rnd() * 0.5, l = 1.1 + rnd() * 0.5; cyl(g, 0.17, 0.19, l, MAT.woodDark, Math.cos(a) * r, 0.15, Math.sin(a) * r, 11, Math.PI / 2, -a, 0); }
  return g;
}
export function cookTripod() {
  const g = new THREE.Group(), top = V(0, 1.35, 0);
  for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.4; quiet(strut(g, V(Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72), top.clone().add(V(-Math.cos(a) * 0.08, 0.14, -Math.sin(a) * 0.08)), 0.022, MAT.woodDark, 6)); }
  rope(g, top, V(0, 0.86, 0), 0, 0.005, MAT.steel);
  const pot = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.11, 0.005], [0.15, 0.05], [0.155, 0.17], [0.165, 0.18], [0.15, 0.18], [0.145, 0.06], [0, 0.02]].map(([a, b]) => new THREE.Vector2(a, b)), 18), MAT.steel); pot.position.y = 0.56; g.add(quiet(pot));
  const h = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.006, 5, 16, Math.PI), MAT.steel); h.position.y = 0.72; g.add(quiet(h));
  return g;
}

// Washing between two posts: shirts, trousers and a towel, pegged on a sagging line.
export function clothesline(L = 4.2, seed = 1) {
  const g = new THREE.Group(), rnd = mulberry32(seed * 401 + 11), H = 1.85, sag = 0.22;
  for (const s of [-1, 1]) { cyl(g, 0.035, 0.045, H + 0.3, MAT.woodDark, s * L / 2, (H + 0.1) / 2, 0, 7, 0, 0, s * -0.05); }
  rope(g, V(-L / 2, H, 0), V(L / 2, H, 0), sag, 0.005);
  const line = (x) => { const t = x / L + 0.5; return H - sag * 4 * t * (1 - t); };
  const cols = [0x8a2f24, 0xc9c2ae, 0x3a4d63, 0x5a6140, 0x7a7468, 0xb08a4a];
  let x = -L / 2 + 0.45;
  while (x < L / 2 - 0.4) {
    const kind = (rnd() * 3) | 0, c = MAT.cloth(cols[(rnd() * cols.length) | 0]), ph = rnd() * 6;
    if (kind === 0) {   // shirt: body and two drooping sleeves
      const w = 0.5, h = 0.66; const y0 = line(x + w / 2);
      sheet(g, c, 10, 10, w, h, (u, v, p) => p.set(x + u * w + (u - 0.5) * 0.06 * v, y0 - v * h - (v < 0.05 ? 0.05 * Math.sin(u * Math.PI) : 0), Math.sin(u * 9 + ph) * 0.03 * (0.3 + v) + Math.sin(v * 5 + ph) * 0.03 * v));
      for (const s of [0, 1]) sheet(g, c, 4, 7, 0.2, 0.42, (u, v, p) => p.set(x + s * w + (s ? 1 : -1) * (u * 0.13 + v * 0.1), y0 - 0.02 - u * 0.05 - v * 0.4, Math.sin(u * 5 + ph + s) * 0.03));
      x += w + 0.36;
    } else if (kind === 1) {   // trousers, hung by the waist
      const w = 0.4, h = 0.95; const y0 = line(x + w / 2);
      for (const s of [0, 1]) sheet(g, c, 6, 12, 0.24, h, (u, v, p) => p.set(x + (s ? 0.2 : 0) + u * 0.21 + (s ? 0.05 : -0.05) * v, y0 - v * h, Math.sin(u * Math.PI) * 0.05 + Math.sin(v * 6 + ph + s) * 0.035 * v));
      x += w + 0.3;
    } else {
      const w = 0.55, h = 0.8; const y0 = line(x + w / 2);
      sheet(g, c, 9, 9, w, h, (u, v, p) => p.set(x + u * w, y0 - v * h, Math.sin(u * 11 + ph) * 0.03 * (0.4 + v) + Math.sin(v * 4 + ph) * 0.04 * v));
      x += w + 0.25;
    }
  }
  return g;
}

export function hammock(L = 3.0) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) { cyl(g, 0.055, 0.075, 1.9, MAT.woodDark, s * L / 2, 0.85, 0, 8, 0, 0, s * -0.1); }
  const e = L / 2 - 0.55;
  sheet(g, MAT.cloth(0xa88f5e, { fade: 1.2 }), 22, 9, L - 0.9, 1.1, (u, v, p) => {
    const x = (u - 0.5) * 2 * e, t = Math.sin(u * Math.PI), w = 0.1 + 0.42 * t ** 0.6;
    return p.set(x, 1.22 - 0.62 * t + ((v - 0.5) * 2) ** 2 * 0.24 * t, (v - 0.5) * 2 * w + Math.sin(u * 20) * 0.008);
  });
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) rope(g, V(s * L / 2 * 0.98, 1.5, 0), V(s * e, 1.22 + Math.abs(i - 2) * 0.01, (i - 2) * 0.05), 0, 0.004);
  return g;
}

// ------------------------------------------------------------------ the waterfront
export function ropeCoil(parent, x, y, z, r = 0.24, turns = 6) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  for (let i = 0; i < turns; i++) {
    const R = r * (1 - (i % 3) * 0.17), geo = new THREE.TorusGeometry(R, 0.017, 6, 26);
    const uv = geo.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getY(k) * 0.1, uv.getX(k) * R * 6.28);
    const t = new THREE.Mesh(geo, MAT.rope); t.rotation.x = Math.PI / 2 + (i % 2 ? 0.05 : -0.04); t.position.set((i % 2) * 0.012, 0.018 + Math.floor(i / 3) * 0.032 + (i % 3) * 0.004, (i % 3) * 0.008); g.add(quiet(t));
  }
  rope(g, V(r, 0.02, 0), V(r + 0.7, 0.015, 0.35), 0.0, 0.016);
  return g;
}
// half-round pot: slat floor, three hoops, netting and a tether float
export function lobsterPot(parent, x, y, z, ry = 0, float = true) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
  const L = 0.8, R = 0.27;
  for (let i = 0; i < 4; i++) quiet(box(g, L, 0.018, 0.07, MAT.wood, 0, 0.02, -R + 0.06 + i * (R * 2 - 0.12) / 3));
  for (const h of [-L / 2 + 0.03, 0, L / 2 - 0.03]) { const t = new THREE.Mesh(new THREE.TorusGeometry(R, 0.012, 5, 14, Math.PI), MAT.wood); t.rotation.y = Math.PI / 2; t.position.set(h, 0.03, 0); g.add(quiet(t)); }
  for (const a of [0.5, 1.57, 2.64]) quiet(strut(g, V(-L / 2, 0.03 + Math.sin(a) * R, Math.cos(a) * R), V(L / 2, 0.03 + Math.sin(a) * R, Math.cos(a) * R), 0.01, MAT.wood, 4));
  sheet(g, MAT.net, 12, 6, L, R * 3.14, (u, v, p) => { const a = v * Math.PI; return p.set((u - 0.5) * L, 0.03 + Math.sin(a) * R * 1.01, Math.cos(a) * R * 1.01); });
  if (float) { rope(g, V(L / 2, 0.05, 0), V(L / 2 + 0.55, 0.05, 0.3), 0.02, 0.007); quiet(buoyBall(g, L / 2 + 0.62, 0.1, 0.34, 0.1, 1)); }
  return g;
}
export function buoyBall(parent, x, y, z, r = 0.14, k = 0) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), k ? MAT.orange : MAT.white); m.position.set(x, y, z); parent.add(quiet(m)); return m;
}
// a fishing net heaped on the ground (or hung from a rail) with its floats
export function netHeap(w = 2.2, d = 1.5, h = 0.4, seed = 1) {
  const g = new THREE.Group(), rnd = mulberry32(seed * 17 + 2);
  for (let k = 0; k < 3; k++) sheet(g, MAT.net, 20, 16, w * 1.4, d * 1.4, (u, v, p) => {
    const x = (u - 0.5) * w * (1 - k * 0.14), z = (v - 0.5) * d * (1 - k * 0.12), r2 = (u - 0.5) ** 2 + (v - 0.5) ** 2;
    return p.set(x + Math.sin(v * 13 + k) * 0.06, Math.max(0.02, h * Math.max(0, 1 - r2 * 4.4) * (0.55 + k * 0.25) + Math.sin(u * 15 + k * 2) * Math.cos(v * 12 + k) * 0.06 + 0.02), z + Math.sin(u * 12 + k) * 0.06);
  });
  for (let i = 0; i < 9; i++) { const a = rnd() * 6.28, r = 0.55 + rnd() * 0.4; buoyBall(g, Math.cos(a) * w * 0.5 * r, 0.09 + h * Math.max(0, 1 - r) * 0.8, Math.sin(a) * d * 0.5 * r, 0.06 + rnd() * 0.05, rnd() < 0.55 ? 1 : 0); }
  for (let i = 0; i < 3; i++) { const a = rnd() * 6.28; rope(g, V(Math.cos(a) * w * 0.4, 0.14, Math.sin(a) * d * 0.4), V(Math.cos(a + 0.9) * w * 0.62, 0.02, Math.sin(a + 0.9) * d * 0.62), 0.0, 0.012); }
  return g;
}
export function netRack(L = 4) {
  const g = new THREE.Group();
  for (const s of [-1, 0, 1]) { quiet(strut(g, V(s * L / 2, 0, -0.45), V(s * L / 2, 1.75, 0.03), 0.035, MAT.woodDark, 6)); quiet(strut(g, V(s * L / 2, 0, 0.45), V(s * L / 2, 1.75, -0.03), 0.035, MAT.woodDark, 6)); }
  quiet(strut(g, V(-L / 2 - 0.2, 1.68, 0), V(L / 2 + 0.2, 1.68, 0), 0.035, MAT.wood, 7));
  for (const s of [-1, 1]) sheet(g, MAT.net, 26, 12, L * 1.3, 1.6, (u, v, p) => p.set((u - 0.5) * L * 0.96, 1.72 - v * (1.35 + 0.12 * Math.sin(u * 9 + s)), s * (0.04 + v * 0.3 + Math.sin(u * 22 + s) * 0.05 * v)));
  for (let i = 0; i < 8; i++) buoyBall(g, -L / 2 + 0.3 + i * (L - 0.6) / 7, 0.42 + Math.sin(i * 2) * 0.06, 0.33, 0.055, i % 2);
  return g;
}
// clinker dinghy, keel along z; upturned on trestles when `over`
export function dinghy(over = true, color = 0x9fb0a8) {
  const g = new THREE.Group(), b = new THREE.Group(); g.add(b);
  const paint = MAT.cloth(color, { normal: 0.25, scale: 2, fade: 1.6 }), L = 3.3, B = 0.66, D = 0.5, ST = 6;
  const half = (u) => B * (u < 0.5 ? 0.82 + 0.18 * Math.sin(u * Math.PI) : Math.max(0.02, Math.cos((u - 0.5) * Math.PI) ** 0.62));
  const prof = (u, t) => { const a = t * Math.PI / 2, k = 1.6 - 0.9 * u; return [half(u) * Math.sin(a) ** (0.7 / k * 1.1), D * (1 - Math.cos(a)) * (1 + 0.22 * u * u) + 0.16 * Math.max(0, u - 0.7) * (1 - t)]; };
  for (const s of [-1, 1]) for (let k = 0; k < ST; k++) {               // lapped strakes
    sheet(b, paint, 20, 1, L, 0.14, (u, v, p) => { const [x, y] = prof(u, (k + v * 1.12) / ST); return p.set(s * (x + 0.012 * (1 - v)), y, -L / 2 + u * L); });
  }
  sheet(b, MAT.board, 6, 3, 1, D, (u, v, p) => { const [x, y] = prof(0, v); return p.set((u - 0.5) * 2 * x, y, -L / 2 + 0.01); });
  quiet(box(b, 0.05, 0.07, L * 0.9, MAT.wood, 0, 0.0, -0.08));
  for (const z of [-0.95, -0.1, 0.75]) quiet(box(b, half(z / L + 0.5) * 1.85, 0.03, 0.22, MAT.board, 0, D * 0.68, z));
  for (const s of [-1, 1]) { const pts = []; for (let i = 0; i <= 12; i++) { const [x, y] = prof(i / 12, 1); pts.push(V(s * x, y, -L / 2 + i / 12 * L)); } const t = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.025, 6), MAT.wood); b.add(quiet(t)); }
  if (over) {
    b.rotation.z = Math.PI; b.position.y = 1.24;
    for (const z of [-0.85, 0.75]) { box(g, 1.5, 0.08, 0.1, MAT.wood, 0, 0.72, z); for (const s of [-1, 1]) for (const t of [-1, 1]) quiet(strut(g, V(s * 0.6, 0.7, z), V(s * 0.72, 0, z + t * 0.28), 0.03, MAT.wood, 5)); }
  }
  return g;
}
export function oar(parent, a, b) {
  const d = b.clone().sub(a).normalize(); quiet(strut(parent, a, b, 0.02, MAT.wood, 7));
  const m = quiet(box(parent, 0.13, 0.55, 0.018, MAT.board, 0, 0, 0)); m.position.copy(b).addScaledVector(d, 0.2); m.quaternion.setFromUnitVectors(_up, d);
}

// ------------------------------------------------------------------ the crash
// Livery for torn aircraft skin: white over bare metal, navy and orange stripes, rivet lines, scorch marks.
const skinMat = (k) => once('skin' + k, () => {
  const rnd = mulberry32(900 + k);
  const map = canvasTexture(512, (c, S) => {
    c.fillStyle = k === 2 ? '#1d2c4c' : '#dcdad2'; c.fillRect(0, 0, S, S);
    if (k === 1) { c.fillStyle = '#1d2c4c'; c.fillRect(0, 300, S, 130); c.fillStyle = '#c9592c'; c.fillRect(0, 268, S, 20); }
    for (let i = 0; i < 240; i++) { c.fillStyle = `rgba(${rnd() < 0.6 ? '120,122,124' : '60,50,40'},${rnd() * 0.35})`; const x = rnd() * S, y = rnd() * S; c.fillRect(x, y, 2 + rnd() * 60, 1 + rnd() * 2.5); }
    for (let i = 0; i < 26; i++) { c.fillStyle = '#9a9ea1'; c.beginPath(); const x = rnd() * S, y = rnd() * S; for (let a = 0; a < 8; a++) c.lineTo(x + Math.cos(a * 0.785) * (4 + rnd() * 22), y + Math.sin(a * 0.785) * (3 + rnd() * 12)); c.fill(); }
    const gr = c.createRadialGradient(S * 0.8, S * 0.2, 10, S * 0.8, S * 0.2, S * 0.6); gr.addColorStop(0, 'rgba(15,12,10,.75)'); gr.addColorStop(1, 'rgba(15,12,10,0)'); c.fillStyle = gr; c.fillRect(0, 0, S, S);
    c.fillStyle = 'rgba(40,40,42,.7)'; for (const y of [22, 170, 340, 490]) for (let x = 8; x < S; x += 17) { c.beginPath(); c.arc(x, y, 2.6, 0, 7); c.fill(); }
    c.strokeStyle = 'rgba(30,30,32,.6)'; c.lineWidth = 2; c.strokeRect(0, 30, S, 132);
  });
  return new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide });
});
// A torn, crumpled skin panel with bent ribs on its back
export function skinPanel(w, d, k = 0, seed = 1) {
  const g = new THREE.Group(), rnd = mulberry32(seed * 733 + 17);
  const ph = [rnd() * 6, rnd() * 6, rnd() * 6], curl = 0.15 + rnd() * 0.3, nx = 20, ny = 14;
  const tear = []; for (let i = 0; i < 64; i++) tear.push((rnd() - 0.5) * 0.16);
  const surf = (u, v, p) => {
    let U = u, W = v;
    if (u === 0) U += Math.abs(tear[(v * ny) | 0]); if (u === 1) U -= Math.abs(tear[20 + ((v * ny) | 0)]) * 1.4; if (v === 0) W += Math.abs(tear[40 + ((u * nx) | 0)]);
    const x = (U - 0.5) * w, z = (W - 0.5) * d;
    const cr = Math.abs(Math.sin(U * 4.2 + ph[0] + W * 2.1)) * 0.07 + Math.abs(Math.sin(W * 5.3 + ph[1] - U * 1.7)) * 0.045;
    return p.set(x, 0.03 + cr + curl * Math.max(0, U - 0.62) ** 1.6 * 2.2 + Math.max(0, 0.16 - W) * curl * 1.6, z);
  };
  const m = sheet(g, skinMat(k), nx, ny, 1, 1, surf);
  const uv = m.geometry.attributes.uv; const o = rnd() * 0.4; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.6 + o, uv.getY(i) * 0.55 + o);
  const p = V(0, 0, 0);
  for (const v of [0.25, 0.72]) { const pts = []; for (let i = 0; i <= 8; i++) pts.push(surf(0.04 + i / 8 * 0.9, v, p).clone().add(V(0, -0.02, 0))); g.add(quiet(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.013, 4), MAT.chrome))); }
  for (let i = 0; i < 3; i++) { const a = surf(0.98, 0.2 + i * 0.3, p).clone(); quiet(strut(g, a, a.clone().add(V(0.12 + rnd() * 0.2, 0.05 + rnd() * 0.12, (rnd() - 0.5) * 0.2)), 0.006, MAT.chrome, 4)); }
  return g;
}
// An airline seat torn off its rails
export function cabinSeat() {
  const g = new THREE.Group(), c = MAT.cloth(0x6d4a33), piping = MAT.cloth(0x2a2d33);
  const s = new THREE.Group(); s.rotation.set(-1.25, 0, 0.12, 'YXZ'); s.position.set(0, 0.32, 0); g.add(s);
  soft(s, 0.5, 0.13, 0.5, c, 0, 0.42, 0, 0, 0.05); soft(s, 0.48, 0.7, 0.12, c, 0, 0.82, -0.27, 0, 0.05, -0.18); soft(s, 0.32, 0.18, 0.1, c, 0, 1.24, -0.35, 0, 0.045, -0.18);
  for (const x of [-0.28, 0.28]) { soft(s, 0.05, 0.05, 0.42, piping, x, 0.62, -0.02, 0, 0.02); quiet(strut(s, V(x, 0.6, -0.2), V(x, 0.34, -0.2), 0.014, MAT.chrome)); for (const z of [-0.18, 0.18]) quiet(strut(s, V(x * 0.85, 0.36, z), V(x * 0.85, 0.02, z * 1.2), 0.014, MAT.chrome)); }
  for (const z of [-0.18, 0.18]) quiet(strut(s, V(-0.26, 0.35, z), V(0.26, 0.35, z), 0.014, MAT.chrome));
  sheet(s, piping, 8, 1, 0.5, 0.045, (u, v, p) => p.set(-0.24 + u * 0.3, 0.5 + Math.sin(u * 3) * 0.05, 0.05 + v * 0.045 + u * 0.18)); quiet(box(s, 0.05, 0.012, 0.055, MAT.chrome, 0.07, 0.51, 0.25));
  return g;
}
export function suitcase(color = 0x6a3f26, open = false, seed = 1) {
  const g = new THREE.Group(), rnd = mulberry32(seed * 57 + 1), c = MAT.cloth(color, { scale: 0.6 }), W = 0.68, D = 0.44, H = 0.1;
  const shell = (p, y) => { soft(p, W, H, D, c, 0, y, 0, 0, 0.035); for (const x of [-0.2, 0.2]) quiet(box(p, 0.035, H + 0.008, D + 0.008, MAT.cloth(0x3a2616), x, y, 0)); };
  if (!open) { shell(g, 0.055); shell(g, 0.158); }
  else {
    shell(g, 0.055); const lid = new THREE.Group(); lid.position.set(0, 0.11, -D / 2); lid.rotation.x = -1.95; g.add(lid); const l2 = new THREE.Group(); l2.position.set(0, 0.05, D / 2); lid.add(l2); shell(l2, 0);
    const cols = [0xb8b09a, 0x7a2f2a, 0x35506a, 0xc79a4a];
    for (let i = 0; i < 4; i++) { const a = rnd() * 6, r = i < 2 ? 0.1 : 0.55 + rnd() * 0.35, cx = Math.cos(a) * r, cz = Math.abs(Math.sin(a)) * r + (i < 2 ? -0.1 : 0.15), hh = i < 2 ? 0.12 : 0.02; sheet(g, MAT.cloth(cols[i]), 9, 9, 0.5, 0.5, (u, v, p) => p.set(cx + (u - 0.5) * 0.46 + Math.sin(v * 8 + i) * 0.03, hh + Math.abs(Math.sin(u * 6 + i) * Math.cos(v * 5 + i * 2)) * 0.055, cz + (v - 0.5) * 0.42 + Math.sin(u * 7) * 0.03)); }
  }
  const h = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.009, 6, 12, Math.PI), MAT.rubber); h.rotation.x = Math.PI / 2; h.position.set(0, 0.1, D / 2 + 0.005); g.add(quiet(h));
  for (const x of [-0.17, 0.17]) quiet(box(g, 0.045, 0.05, 0.012, MAT.chrome, x, 0.108, D / 2 + 0.004));
  return g;
}
// white medical transit case with a red cross
export function medCase(open = false) {
  const g = new THREE.Group(); soft(g, 0.62, 0.3, 0.42, MAT.white, 0, 0.15, 0, 0, 0.03);
  if (open) soft(g, 0.62, 0.05, 0.42, MAT.white, 0, 0.44, -0.3, 0, 0.02, -1.35); else soft(g, 0.64, 0.05, 0.44, MAT.white, 0, 0.325, 0, 0, 0.02);
  const red = once('red', () => new THREE.MeshStandardMaterial({ color: 0xa8201a, roughness: 0.6 }));
  quiet(box(g, 0.16, 0.05, 0.006, red, 0, 0.17, 0.212)); quiet(box(g, 0.05, 0.16, 0.006, red, 0, 0.17, 0.212));
  for (const x of [-0.22, 0.22]) quiet(box(g, 0.05, 0.07, 0.014, MAT.chrome, x, 0.29, 0.216));
  const t = textPlane('CORAL AIR · CARGO', 0.34, 0.035, { color: '#26282c', font: '600 40px "Barlow Condensed", Arial, sans-serif', px: 512 }); t.position.set(0, 0.055, 0.2125); g.add(t);
  return g;
}
export function lifeVest(parent, x, y, z, ry) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
  const o = MAT.cloth(0xd4541c); for (const s of [-1, 1]) soft(g, 0.2, 0.08, 0.5, o, s * 0.13, 0.05, 0, s * 0.08, 0.038); soft(g, 0.42, 0.09, 0.16, o, 0, 0.06, -0.3, 0, 0.04);
  for (const q of [-0.05, 0.12]) quiet(box(g, 0.5, 0.012, 0.035, MAT.cloth(0x22252a), 0, 0.1, q));
  return g;
}
export function headset(parent, x, y, z) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.set(0.2, 1, 1.4); parent.add(g);
  const t = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.008, 6, 18, Math.PI), MAT.rubber); g.add(quiet(t));
  for (const s of [-1, 1]) quiet(cyl(g, 0.034, 0.034, 0.035, MAT.cloth(0x4c5a48), s * 0.085, -0.01, 0, 14, 0, 0, Math.PI / 2));
}
void cylGeo;
