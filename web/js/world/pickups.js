// What a thing looks like lying on the ground. Scanned CC0 props where there is one, otherwise modelled in code.
// Returns a Group resting on y = 0, or null when interact.js should fall back to its plain shapes.
import * as THREE from 'three';
import { cloneAsset } from '../assets.js';
import { photo } from './surfaces.js';
import { box, cyl, strut, bake } from './build.js';
import { MAT, sheet, soft, skinPanel, rope } from './props.js';
import { mulberry32 } from '../util/noise.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const made = new Map();
const once = (k, f) => { let m = made.get(k); if (!m) made.set(k, m = f()); return m; };
const plain = (hex, r = 0.7, m = 0, o = {}) => once('p' + hex + r + m + JSON.stringify(o), () => new THREE.MeshStandardMaterial({ color: hex, roughness: r, metalness: m, ...o }));
const lathe = (pts, mat, seg = 18) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), seg), mat);
const label = (key, w, h, draw) => once('l' + key, () => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 });
});
let serial = 1;

const BUILD = {
  wood(g, rnd) {
    for (let i = 0; i < 4; i++) {
      const l = 0.75 + rnd() * 0.3, r = 0.035 + rnd() * 0.022, a = (rnd() - 0.5) * 0.7 + (i > 2 ? 0.9 : 0), y = i > 2 ? 0.13 : 0.045, x = i > 2 ? 0 : (i - 1) * 0.1;
      const m = cyl(g, r * 0.75, r, l, MAT.woodDark, x, y, (rnd() - 0.5) * 0.12, 9, Math.PI / 2 + (rnd() - 0.5) * 0.06, a);
      strut(m, V(0, l * 0.1, 0), V(r + 0.06, l * 0.24, 0.02), 0.011, MAT.woodDark, 5);
    }
  },
  stone(g, rnd) {
    const names = ['cc0/namaqualand_rocks_01_c', 'cc0/rock_07', 'cc0/namaqualand_rocks_01_d'];
    for (let i = 0; i < 3; i++) { const m = cloneAsset(names[i]); if (!m) return false; m.scale.setScalar(i === 1 ? 0.75 : 1.1); m.position.set(Math.cos(i * 2.1 + 1) * 0.12, 0, Math.sin(i * 2.1 + 1) * 0.12); m.rotation.y = rnd() * 6; g.add(m); }
  },
  fiber(g, rnd) {
    const m = plain(0x8c9250, 0.9, 0, { side: THREE.DoubleSide }), d = plain(0xa99c62, 0.9, 0, { side: THREE.DoubleSide });
    for (let i = 0; i < 26; i++) { const a = (rnd() - 0.5) * 0.35, l = 0.5 + rnd() * 0.25, x = (rnd() - 0.5) * 0.12, y = 0.03 + rnd() * 0.05, w = 0.006 + rnd() * 0.006, b = rnd() * 0.05; sheet(g, i % 3 ? m : d, 1, 5, 1, 1, (u, v, p) => p.set(x + (u - 0.5) * w * (1.2 - Math.abs(v - 0.4)) + Math.sin(a) * (v - 0.5) * l * (1 + Math.abs(v - 0.5)), y + b * (v - 0.5) ** 2 * 4, (v - 0.5) * l)); }
    for (const z of [-0.07, 0.07]) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.008, 5, 16), MAT.rope); t.scale.y = 0.62; t.position.set(0, 0.052, z); g.add(t); }
  },
  scrap(g, rnd) { g.add(skinPanel(0.52, 0.38, (rnd() * 3) | 0, (rnd() * 1000) | 0)); },
  coconut(g, rnd) { const m = cloneAsset('veg/coconut'); if (!m) return false; m.traverse((o) => { if (o.isMesh) { const src = o.material; o.material = once('coco', () => { const c = src.clone(); c.color.setRGB(2.3, 1.75, 1.25); return c; }); } }); m.rotation.set(rnd() * 0.5, rnd() * 6, rnd() * 0.5); g.add(m); },
  toolbox(g) { const m = cloneAsset('cc0/metal_toolbox'); if (!m) return false; m.scale.setScalar(1.15); g.add(m); },
  fuel_can(g) { const m = cloneAsset('cc0/metal_jerrycan'); if (!m) return false; g.add(m); },
  ammo_rifle(g) { const m = cloneAsset('cc0/ammo_box'); if (!m) return false; m.scale.setScalar(1.15); g.add(m); },
  ammo_pistol(g, rnd) {
    const m = label('9mm', 256, 128, (c, w, h) => { c.fillStyle = '#b8562a'; c.fillRect(0, 0, w, h); c.fillStyle = '#efe3c6'; c.fillRect(0, 34, w, 60); c.fillStyle = '#2a2320'; c.font = 'bold 44px Arial'; c.textAlign = 'center'; c.fillText('9 mm', w / 2, 80); c.font = '14px Arial'; c.fillText('50 CARTRIDGES', w / 2, 114); });
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.055, 0.075), m); b.position.y = 0.028; g.add(b);
    for (let i = 0; i < 6; i++) { const r = lathe([[0, 0], [0.0049, 0], [0.0049, 0.019], [0.0045, 0.022], [0.002, 0.029], [0, 0.03]], plain(0xb48a3c, 0.3, 0.9), 10); r.position.set(0.09 + rnd() * 0.05, 0.005, (rnd() - 0.5) * 0.12); r.rotation.set(Math.PI / 2, 0, rnd() * 6); g.add(r); }
  },
  medkit(g) {
    const c = MAT.cloth(0x8e1f1c, { scale: 0.6 }); soft(g, 0.32, 0.13, 0.21, c, 0, 0.067, 0, 0, 0.035);
    box(g, 0.325, 0.006, 0.012, MAT.chrome, 0, 0.098, 0.104); for (const x of [-0.11, 0.11]) box(g, 0.022, 0.14, 0.218, MAT.cloth(0x2a2422), x, 0.067, 0);
    const w = plain(0xe8e4da, 0.8); box(g, 0.1, 0.003, 0.032, w, 0, 0.134, 0); box(g, 0.032, 0.003, 0.1, w, 0, 0.1345, 0); box(g, 0.07, 0.024, 0.003, w, 0, 0.055, 0.106); box(g, 0.024, 0.07, 0.003, w, 0, 0.055, 0.1065);
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.007, 6, 14, Math.PI), MAT.cloth(0x2a2422)); h.position.set(0, 0.128, 0); g.add(h);
  },
  bandage(g) {
    const m = plain(0xe6dfcf, 0.95);
    for (const [x, z, r] of [[-0.05, 0, 0.032], [0.045, 0.02, 0.028]]) { cyl(g, r, r, 0.075, m, x, r, z, 18, Math.PI / 2, z * 20); cyl(g, r * 0.3, r * 0.3, 0.078, plain(0xb8ae98, 0.95), x, r, z, 10, Math.PI / 2, z * 20); }
    sheet(g, plain(0xe6dfcf, 0.95, 0, { side: THREE.DoubleSide }), 10, 2, 1, 1, (u, v, p) => p.set(0.05 + u * 0.16, 0.004 + Math.sin(u * 7) * 0.006 + (1 - u) * 0.01, 0.02 + (v - 0.5) * 0.07 + u * 0.03));
  },
  canned_food(g) {
    const l = label('beans', 512, 128, (c, w, h) => { c.fillStyle = '#7d2a1c'; c.fillRect(0, 0, w, h); c.fillStyle = '#d9b64e'; c.fillRect(0, 10, w, 7); c.fillRect(0, h - 17, w, 7); c.fillStyle = '#f1e6c8'; c.font = 'bold 42px Georgia'; c.textAlign = 'center'; for (const x of [128, 384]) { c.fillText('BEANS', x, 66); c.font = '18px Georgia'; c.fillText('in tomato sauce', x, 94); c.font = 'bold 42px Georgia'; } c.fillStyle = 'rgba(40,20,10,.25)'; for (let i = 0; i < 40; i++) c.fillRect((i * 97) % w, (i * 53) % h, 14, 2); });
    for (const [x, z, y] of [[0, 0, 0], [0.09, 0.03, 0]]) { const s = lathe([[0, 0.004], [0.034, 0.004], [0.037, 0], [0.038, 0.004], [0.036, 0.007], [0.036, 0.103], [0.038, 0.106], [0.037, 0.11], [0.034, 0.106], [0, 0.106]], plain(0xb9bbbb, 0.32, 0.95), 24); s.position.set(x, y, z); g.add(s); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0366, 0.0366, 0.088, 24, 1, true), l); b.position.set(x, y + 0.055, z); b.rotation.y = x * 30; g.add(b); }
  },
  bottled_water(g) {
    const pet = plain(0xbfe0ee, 0.08, 0, { transparent: true, opacity: 0.5 }), l = label('water', 512, 96, (c, w, h) => { c.fillStyle = '#1f5f92'; c.fillRect(0, 0, w, h); c.fillStyle = '#eaf3f8'; c.font = 'bold 40px Arial'; c.textAlign = 'center'; c.fillText('MOANA', 128, 58); c.fillText('MOANA', 384, 58); c.strokeStyle = '#8fc3e2'; c.lineWidth = 4; c.beginPath(); for (let x = 0; x <= w; x += 8) c.lineTo(x, 78 + Math.sin(x / 20) * 5); c.stroke(); });
    const b = lathe([[0, 0.006], [0.024, 0], [0.034, 0.006], [0.036, 0.03], [0.0335, 0.045], [0.036, 0.06], [0.036, 0.12], [0.0335, 0.13], [0.036, 0.14], [0.034, 0.17], [0.016, 0.205], [0.0135, 0.215], [0.0135, 0.225]], pet, 22); g.add(b);
    const w = lathe([[0, 0.008], [0.032, 0.008], [0.034, 0.03], [0.034, 0.165], [0, 0.166]], plain(0x9cc9dc, 0.05, 0, { transparent: true, opacity: 0.45 }), 18); g.add(w);
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.0365, 0.0365, 0.055, 22, 1, true), l); s.position.y = 0.09; g.add(s); cyl(g, 0.0155, 0.0155, 0.018, plain(0x1f5f92, 0.5), 0, 0.231, 0, 16);
  },
  raw_meat(g) { steak(g, 0x8e2b2b, 0xd9b8a0, 0x7a2222, 0.32); }, cooked_meat(g) { steak(g, 0x5b3218, 0x8a5a30, 0x3a1f10, 0.55); },
  hide(g, rnd) {
    const m = photo('canvas', { color: 0x5a4332, side: THREE.DoubleSide, normal: 1.6, scale: 1.4 }), ph = rnd() * 6;
    sheet(g, m, 18, 14, 0.8, 0.6, (u, v, p) => { const a = Math.atan2(v - 0.5, u - 0.5), r = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2, k = r * (0.75 + 0.16 * Math.sin(a * 4 + ph) + 0.08 * Math.sin(a * 9)); return p.set(Math.cos(a) * k * 0.42, 0.02 + Math.abs(Math.sin(u * 7 + ph) * Math.cos(v * 6)) * 0.035 * (1.3 - r), Math.sin(a) * k * 0.32); });
  },
  flare_gun(g) {
    const o = plain(0xd2541a, 0.45), k = plain(0x1c1c1e, 0.5); const b = new THREE.Group(); b.rotation.z = Math.PI / 2 - 0.05; b.position.y = 0.02; g.add(b);
    cyl(b, 0.019, 0.019, 0.13, o, 0, 0.05, 0.05, 16, Math.PI / 2); cyl(b, 0.0145, 0.0145, 0.132, k, 0, 0.05, 0.051, 14, Math.PI / 2); soft(b, 0.026, 0.045, 0.1, o, 0, 0.035, -0.03, 0, 0.01); soft(b, 0.027, 0.095, 0.042, k, 0, -0.03, -0.06, 0, 0.01, 0.28);
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.003, 5, 14), o); t.rotation.y = Math.PI / 2; t.position.set(0, 0.002, -0.015); b.add(t); box(b, 0.008, 0.022, 0.016, k, 0, 0.066, -0.075, 0, -0.4);
    for (let i = 0; i < 2; i++) { cyl(g, 0.0135, 0.0135, 0.06, plain(0xa8241c, 0.7), 0.1, 0.0135, 0.02 + i * 0.05, 14, Math.PI / 2, 0.4 + i); cyl(g, 0.0142, 0.0142, 0.014, plain(0xb48a3c, 0.35, 0.85), 0.1 - Math.sin(0.4 + i) * 0.03, 0.0142, 0.02 + i * 0.05 - Math.cos(0.4 + i) * 0.03, 14, Math.PI / 2, 0.4 + i); }
  },
  berries(g, rnd) {
    const b = plain(0x6d1530, 0.35), l = plain(0x3f6a2a, 0.8, 0, { side: THREE.DoubleSide });
    for (let i = 0; i < 16; i++) { const a = rnd() * 6.28, r = Math.sqrt(rnd()) * 0.09; const s = new THREE.Mesh(new THREE.SphereGeometry(0.014 + rnd() * 0.005, 10, 8), b); s.position.set(Math.cos(a) * r, 0.02 + (0.09 - r) * 0.35, Math.sin(a) * r); g.add(s); }
    for (let i = 0; i < 6; i++) { const a = i + rnd(), c = Math.cos(a), s = Math.sin(a); sheet(g, l, 6, 4, 1, 1, (u, v, p) => { const w = Math.sin(u * Math.PI) * 0.032 * (v - 0.5) * 2, x = 0.04 + u * 0.12; return p.set(c * x - s * w, 0.012 + Math.abs(v - 0.5) * 0.02 + Math.sin(u * 3) * 0.02, s * x + c * w); }); }
  },
  arrow(g, rnd) {
    const f = plain(0xc8bfa8, 0.9, 0, { side: THREE.DoubleSide });
    for (let i = 0; i < 4; i++) { const a = new THREE.Group(); a.position.set((i - 1.5) * 0.025, 0.012 + (i % 2) * 0.01, 0); a.rotation.y = (rnd() - 0.5) * 0.16; g.add(a); cyl(a, 0.0045, 0.0045, 0.74, MAT.board, 0, 0, 0, 6, Math.PI / 2); const t = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.05, 4), MAT.steel); t.rotation.x = Math.PI / 2; t.position.z = 0.39; t.scale.x = 0.4; a.add(t); for (let k = 0; k < 3; k++) { const q = new THREE.Mesh(new THREE.PlaneGeometry(0.018, 0.09), f); q.rotation.set(Math.PI / 2, k * 2.09, 0, 'ZYX'); q.position.set(Math.cos(k * 2.09) * 0.011, Math.sin(k * 2.09) * 0.011, -0.31); a.add(q); } }
  },
  rope(g) { for (let i = 0; i < 5; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.13 - (i % 2) * 0.02, 0.011, 6, 22), MAT.rope); t.rotation.x = Math.PI / 2 + (i % 2 ? 0.08 : -0.05); t.position.y = 0.012 + i * 0.016; g.add(t); } rope(g, V(0.13, 0.012, 0), V(0.32, 0.01, 0.1), 0, 0.011); },
};
function steak(g, meat, fat, dark, rough) {
  const m = plain(meat, rough), f = plain(fat, rough + 0.15);
  const mk = (r, h, mat, y) => { const s = new THREE.Shape(); for (let i = 0; i <= 24; i++) { const a = i / 24 * 6.283, q = r * (1 + 0.2 * Math.cos(a) + 0.14 * Math.sin(a * 2 + 1) - 0.08 * Math.cos(a * 3)); s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q * 0.72); } const geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.007, bevelSegments: 2, curveSegments: 4 }); const o = new THREE.Mesh(geo, mat); o.rotation.x = -Math.PI / 2; o.position.y = y; g.add(o); return o; };
  mk(0.105, 0.022, f, 0.008); mk(0.093, 0.026, m, 0.008);
  for (let i = 0; i < 4; i++) { const b = box(g, 0.05 + i * 0.012, 0.002, 0.004, f, -0.02 + i * 0.013, 0.0425, -0.035 + i * 0.022, 0.5 + i * 0.4); void b; }
  cyl(g, 0.014, 0.014, 0.032, plain(0xe2d6bd, 0.6), 0.075, 0.03, 0.01, 12); cyl(g, 0.007, 0.007, 0.034, plain(dark, 0.6), 0.075, 0.03, 0.01, 10);
}

export function makePickup(id) {
  const f = BUILD[id]; if (!f) return null;
  const g = new THREE.Group(), rnd = mulberry32(serial++ * 131 + id.length);
  if (f(g, rnd) === false) return null;
  g.updateMatrixWorld(true);
  return bake(g);
}

// a handwritten page, one corner lifting
const pages = new Map();
export function makeNotePage(title = '') {
  const typed = /typed|manifest|log|ledger|tag/i.test(title);
  const key = typed ? 1 : 0;
  if (!pages.has(key)) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 340; const x = c.getContext('2d'), rnd = mulberry32(77 + key);
    x.fillStyle = '#ddd2b4'; x.fillRect(0, 0, 256, 340);
    for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(110,80,40,${rnd() * 0.07})`; x.fillRect(rnd() * 256, rnd() * 340, 1 + rnd() * 9, 1 + rnd() * 3); }
    const gr = x.createRadialGradient(200, 280, 5, 200, 280, 80); gr.addColorStop(0, 'rgba(110,70,30,.32)'); gr.addColorStop(0.85, 'rgba(110,70,30,.2)'); gr.addColorStop(1, 'rgba(110,70,30,0)'); x.fillStyle = gr; x.fillRect(0, 0, 256, 340);
    x.strokeStyle = typed ? 'rgba(40,38,40,.8)' : 'rgba(35,45,85,.8)'; x.lineWidth = typed ? 3 : 1.6;
    for (let l = 0; l < 15; l++) { let px = 24; const y = 40 + l * 18, end = l % 5 === 4 ? 110 + rnd() * 60 : 215 + rnd() * 18; while (px < end) { const w = 10 + rnd() * 26; x.beginPath(); if (typed) { x.setLineDash([3, 2]); x.moveTo(px, y); x.lineTo(px + w, y); } else for (let q = 0; q <= w; q += 2) x.lineTo(px + q, y + Math.sin(q * 1.3 + l) * 2.6 + (rnd() - 0.5) * 2); x.stroke(); px += w + 7; } }
    x.setLineDash([]); x.strokeStyle = 'rgba(90,70,40,.25)'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, 170); x.lineTo(256, 172); x.moveTo(128, 0); x.lineTo(127, 340); x.stroke();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    pages.set(key, new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, side: THREE.DoubleSide }));
  }
  const g = new THREE.Group();
  sheet(g, pages.get(key), 8, 10, 1, 1, (u, v, p) => p.set((u - 0.5) * 0.21, 0.004 + Math.max(0, u + v - 1.35) ** 2 * 0.16 + Math.abs(Math.sin(v * Math.PI)) * 0.006 + Math.max(0, 0.25 - u - v * 0.2) * 0.04, (0.5 - v) * 0.28));
  g.children[0].castShadow = true; g.children[0].receiveShadow = true;
  return g;
}

// scanned ring of stones with charred logs, ash and embers
export function makeFire() {
  const ring = cloneAsset('cc0/stone_fire_pit'); if (!ring) return null;
  const g = new THREE.Group(); ring.scale.set(0.95, 0.9, 0.95); g.add(ring);
  const logs = new THREE.Group(), rnd = mulberry32(5), char = once('char', () => { const m = photo('wood', { color: new THREE.Color().setRGB(0.12, 0.1, 0.09), normal: 1.6 }); m.vertexColors = true; m.userData.wrap = true; return m; });
  for (let i = 0; i < 6; i++) { const a = i * 1.05 + rnd() * 0.4; strut(logs, V(Math.cos(a) * 0.36, 0.05, Math.sin(a) * 0.36), V(-Math.cos(a) * 0.05, 0.34 + rnd() * 0.08, -Math.sin(a) * 0.05), 0.035 + rnd() * 0.014, i % 3 ? char : MAT.woodDark, 9); }
  logs.updateMatrixWorld(true); g.add(bake(logs));
  const ember = new THREE.Mesh(new THREE.CircleGeometry(0.27, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.8, 0.2) })); ember.rotation.x = -Math.PI / 2; ember.position.y = 0.06; g.add(ember);
  g.traverse((o) => { if (o.isMesh && o !== ember) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
