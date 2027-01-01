// What the player can build, made of separate boards, poles, lashings and stones. Every piece is modelled once; the
// builder draws all copies of it as instances. A cell is 3 x 3 m and a storey 3 m high.
//   origin: foundation, ceiling: middle of the top face · wall, doorway, window, railing: middle of the lower edge, +z outside
//   roof, stairs: middle of the cell at the lower end, rising towards +z
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { box, cyl, strut, bake } from '../world/build.js';
import { photo } from '../world/surfaces.js';
import { cloneAsset, hasAsset } from '../assets.js';
import { mulberry32 } from '../util/noise.js';

export const S = 3, H = 3;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
let M = null;
function mats() {
  if (M) return M;
  // the multipliers bring every photo texture to the brightness of the real thing: dry timber, thatch, basalt, lime
  const C = (r, g, b) => new THREE.Color().setRGB(r, g, b);
  M = {
    board: photo('deck', { color: C(3.0, 2.4, 1.8), wrap: true, vary: .34, grime: .3 }), dark: photo('planks', { color: C(1.25, 1.3, 1.35), wrap: true, vary: .3 }), pole: photo('wood', { color: C(1.2, 1.02, .84), wrap: true, vary: .28 }),
    rope: photo('burlap', { color: C(1.15, 1.15, 1.2), scale: .5 }), thatch: photo('thatch', { color: C(2.1, 1.75, 1.15), side: THREE.DoubleSide, normal: 1.3 }), bamboo: photo('bamboo', { color: C(1.05, 1.1, 1.05), wrap: true, vary: .3 }),
    stone: photo('basalt', { color: C(1.53, 1.65, 1.78), scale: .62, normal: 1.25, vertexColors: true }), mortar: photo('plaster', { color: C(.46, .43, .39), scale: .8 }), cloth: photo('burlap', { color: C(.95, .95, .95), scale: .9 }), hide: photo('canvas', { color: C(.30, .17, .085), scale: 1.1 }),
    iron: photo('rust', { color: C(1.1, 1.3, 1.9), metal: .7, rough: .8 }), coal: new THREE.MeshStandardMaterial({ color: 0x120d0a, emissive: 0xff5a14, emissiveIntensity: 2.2, roughness: 1 }),
  };
  return M;
}
// lashing: a few turns of rope round a joint
function lash(g, x, y, z, r, axis = 'y', w = .07) { for (let i = 0; i < 3; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(r, .011, 5, 14), M.rope); const o = (i - 1) * w * .42; if (axis === 'y') { t.rotation.x = Math.PI / 2; t.position.set(x, y + o, z); } else if (axis === 'x') { t.rotation.y = Math.PI / 2; t.position.set(x + o, y, z); } else t.position.set(x, y, z + o); g.add(t); } }
// a wall of uneven stones, laid in courses with broken joints; `hole` = [x0, x1, y0, y1] stays open
function masonry(x0, x1, y0, y1, depth, seed, hole = null, bothEnds = true) {
  const R = mulberry32(seed), out = []; let y = y0, c = new THREE.Color();
  const block = (a, b, lo, hi) => {
    const w = b - a, h = hi - lo; if (w < .05 || h < .05) return;
    const g = new THREE.BoxGeometry(w - .018, h - .018, depth * (.96 + R() * .12), 3, 3, 1), p = g.attributes.position, n = p.count, sx = R() * 9, sy = R() * 9;
    for (let i = 0; i < n; i++) { let px = p.getX(i) / (w / 2), py = p.getY(i) / (h / 2), pz = p.getZ(i) / (depth / 2); const e = (Math.abs(px) > .8 ? 1 : 0) + (Math.abs(py) > .8 ? 1 : 0) + (Math.abs(pz) > .8 ? 1 : 0), k = e >= 3 ? .05 : e === 2 ? .026 : 0, b2 = Math.sin(px * 2.1 + sx) * Math.cos(py * 1.9 + sy) * .014; p.setXYZ(i, p.getX(i) - Math.sign(px) * k * .5, p.getY(i) - Math.sign(py) * k * .5, p.getZ(i) * (1 - k * 1.4) + Math.sign(pz) * b2); }
    const q = g.toNonIndexed(); q.computeVertexNormals(); q.translate((a + b) / 2, (lo + hi) / 2, (R() - .5) * .02);
    const P = q.attributes.position, N = q.attributes.normal, U = q.attributes.uv, C = new Float32Array(P.count * 3), l = 1.15 + R() * .75; c.setRGB(l * (1 + (R() - .5) * .10), l, l * (1 - R() * .10)); const ox = R() * 5, oy = R() * 5;
    for (let i = 0; i < P.count; i++) { const ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i)), az = Math.abs(N.getZ(i)); if (az >= ax && az >= ay) U.setXY(i, P.getX(i) + ox, P.getY(i) + oy); else if (ax > ay) U.setXY(i, P.getZ(i) + ox, P.getY(i) + oy); else U.setXY(i, P.getX(i) + ox, P.getZ(i) + oy); c.toArray(C, i * 3); }
    q.setAttribute('color', new THREE.BufferAttribute(C, 3)); out.push(q);
  };
  while (y < y1 - .01) {
    let h = .24 + R() * .14; if (y1 - y - h < .18) h = y1 - y; const top = y + h;
    const spans = hole && top > hole[2] + .02 && y < hole[3] - .02 ? [[x0, hole[0]], [hole[1], x1]] : [[x0, x1]];
    for (const [a, b] of spans) { let x = a; while (x < b - .01) { let w = .30 + R() * .42; if (b - x - w < .22) w = b - x; block(x, x + w, y, top); x += w; } }
    y = top;
  }
  void bothEnds; return mergeGeometries(out, false);
}

const MAKE = {
  foundation(g, tier) {
    if (tier === 'stone') {
      for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(masonry(-1.5, 1.5, -2.3, -.10, .34, 11 + k), M.stone); const a = k * Math.PI / 2; m.position.set(Math.sin(a) * 1.33, 0, Math.cos(a) * 1.33); m.rotation.y = a; g.add(m); }
      const R = mulberry32(5), n = 5; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const w = 3 / n, l = .80 + R() * .2, t = masonry(-w / 2, w / 2, -.12 - R() * .006, 0 - R() * .010, w, 60 + i * 9 + j); void l; const m = new THREE.Mesh(t, M.stone); m.position.set(-1.5 + w * (i + .5), 0, -1.5 + w * (j + .5)); g.add(m); }
      box(g, 2.7, .1, 2.7, M.mortar, 0, -.14, 0); return;
    }
    const n = 13, w = 3 / n; for (let i = 0; i < n; i++) box(g, w - .012, .055, 3.0 - (i % 3) * .012, M.board, -1.5 + w * (i + .5), -.0275 - (i * 7 % 5) * .0016, (i % 2 ? .006 : -.006));
    for (const z of [-1.28, 0, 1.28]) box(g, 3.0, .15, .12, M.dark, 0, -.13, z);
    for (const x of [-1.38, 1.38]) for (const z of [-1.38, 1.38]) { cyl(g, .10, .115, 2.5, M.pole, x, -1.32, z, 10); lash(g, x, -.24, z, .112); }
    for (const s of [-1, 1]) { box(g, 3.02, .16, .05, M.dark, 0, -.14, s * 1.475); box(g, .05, .16, 3.02, M.dark, s * 1.475, -.14, 0); strut(g, V(-1.38, -.3, s * 1.40), V(1.38, -1.9, s * 1.40), .045, M.pole); strut(g, V(s * 1.40, -.3, 1.38), V(s * 1.40, -1.9, -1.38), .045, M.pole); }
  },
  ceiling(g, tier) {
    if (tier === 'stone') { const R = mulberry32(8), n = 5; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const w = 3 / n, m = new THREE.Mesh(masonry(-w / 2, w / 2, -.13, 0 - R() * .008, w, 90 + i * 9 + j), M.stone); m.position.set(-1.5 + w * (i + .5), 0, -1.5 + w * (j + .5)); g.add(m); } for (const x of [-1.2, -.4, .4, 1.2]) box(g, .17, .15, 3.0, M.dark, x, -.20, 0); return; }
    const n = 13, w = 3 / n; for (let i = 0; i < n; i++) box(g, 3.0, .045, w - .012, M.board, (i % 2 ? .006 : -.006), -.0225 - (i * 5 % 4) * .0015, -1.5 + w * (i + .5));
    for (const x of [-1.40, -.47, .47, 1.40]) cyl(g, .062, .068, 3.02, M.pole, x, -.105, 0, 9, Math.PI / 2);
    for (const s of [-1, 1]) { box(g, 3.02, .11, .045, M.dark, 0, -.085, s * 1.48); for (const x of [-1.40, 1.40]) lash(g, x, -.105, s * 1.30, .070, 'z'); }
  },
  wall(g, tier, opt = {}) {
    const hole = opt.hole || null;
    if (tier === 'stone') {
      g.add(new THREE.Mesh(masonry(-1.5, 1.5, 0, 3, .30, 21 + (opt.seed || 0), hole), M.stone));
      if (!hole) box(g, 2.9, 2.9, .17, M.mortar, 0, 1.5, 0);
      else { const [a, b, c, d] = hole; box(g, a + 1.47, 2.9, .17, M.mortar, (a - 1.47) / 2, 1.5, 0); box(g, 1.47 - b, 2.9, .17, M.mortar, (b + 1.47) / 2, 1.5, 0); if (d < 2.9) box(g, b - a, 2.95 - d, .17, M.mortar, (a + b) / 2, (d + 2.95) / 2, 0); if (c > .1) box(g, b - a, c - .05, .17, M.mortar, (a + b) / 2, c / 2, 0); box(g, b - a + .34, .15, .34, M.dark, (a + b) / 2, d + .07, 0); if (c > .1) box(g, b - a + .2, .07, .36, M.dark, (a + b) / 2, c, 0); }
      return;
    }
    for (const x of [-1.42, 1.42]) { cyl(g, .072, .080, 3.0, M.pole, x, 1.5, 0, 10); lash(g, x, 2.84, 0, .082); lash(g, x, .16, 0, .086); }
    cyl(g, .058, .058, 2.95, M.pole, 0, 2.87, -.055, 9, 0, 0, Math.PI / 2);
    if (hole && hole[2] < .1) for (const s of [-1, 1]) cyl(g, .058, .058, .84, M.pole, s * 1.05, .13, -.055, 9, 0, 0, Math.PI / 2); else cyl(g, .058, .058, 2.95, M.pole, 0, .13, -.055, 9, 0, 0, Math.PI / 2);
    if (!hole) cyl(g, .050, .050, 2.95, M.pole, 0, 1.5, -.07, 9, 0, 0, Math.PI / 2);
    const n = 15, w = 2.76 / n; for (let i = 0; i < n; i++) { const x = -1.38 + w * (i + .5), z = .030 + (i % 2) * .008, y0 = -.075 + (i * 7 % 5) * .006, y1 = 2.92 - (i * 11 % 6) * .007; const parts = hole && x + w / 2 > hole[0] + .01 && x - w / 2 < hole[1] - .01 ? [[y0, hole[2]], [hole[3], y1]] : [[y0, y1]]; for (const [a, b] of parts) if (b - a > .04) box(g, w - .008, b - a, .034, M.board, x, (a + b) / 2, z, 0, 0, ((i * 13 % 7) - 3) * .0012); }
    if (hole) { const [a, b, c, d] = hole; for (const x of [a - .045, b + .045]) box(g, .09, (c > .1 ? d - c + .18 : d + .09), .13, M.dark, x, c > .1 ? (c + d) / 2 : (d + .09) / 2, 0); box(g, b - a + .18, .10, .14, M.dark, (a + b) / 2, d + .045, 0); if (c > .1) box(g, b - a + .30, .06, .24, M.dark, (a + b) / 2, c - .02, .03); }
  },
  doorway(g, tier) { MAKE.wall(g, tier, { hole: [-.58, .58, 0, 2.2], seed: 3 }); },
  window(g, tier) {
    MAKE.wall(g, tier, { hole: tier === 'stone' ? [-.36, .36, 1.05, 1.95] : [-.58, .58, 1.02, 1.98], seed: 6 });
    if (tier !== 'stone') for (const s of [-1, 1]) { const a = new THREE.Group(); a.position.set(s * .60, 1.5, .07); a.rotation.y = s * 1.95; for (let i = 0; i < 4; i++) box(a, .135, .92, .022, M.board, -s * (.075 + i * .140), 0, 0); for (const y of [-.32, .32]) box(a, .56, .07, .025, M.dark, -s * .28, y, .022); g.add(a); }
  },
  door(g) { for (let i = 0; i < 6; i++) box(g, .183, 2.13 - (i % 2) * .012, .042, M.board, .095 + i * .187, 1.085, 0); for (const y of [.36, 1.08, 1.84]) box(g, 1.08, .11, .030, M.dark, .56, y, -.034); strut(g, V(.10, .42, -.036), V(1.02, 1.78, -.036), .030, M.dark, 4); for (const y of [.36, 1.84]) { box(g, .44, .045, .010, M.iron, .20, y, .027); cyl(g, .020, .020, .12, M.iron, -.01, y, .02, 8); } const r = new THREE.Mesh(new THREE.TorusGeometry(.055, .010, 6, 16), M.iron); r.position.set(.98, 1.06, .040); g.add(r); box(g, .05, .09, .012, M.iron, .98, 1.10, .026); },
  roof(g) {
    const L = Math.hypot(3.35, 1.9), ang = Math.atan2(1.9, 3.35), up = (x, t, d = 0) => V(x, -.18 + t * 1.9 + d * Math.cos(ang), -1.85 + t * 3.35 - d * Math.sin(ang));
    for (const x of [-1.36, -.45, .45, 1.36]) strut(g, up(x, 0), up(x, 1), .048, M.pole, 8);
    for (const t of [.06, .30, .54, .78, .97]) strut(g, up(-1.54, t, .065), up(1.54, t, .065), .028, M.bamboo, 7);
    // thatch in overlapping courses with ragged ends
    const R = mulberry32(31), N = 9; for (let k = 0; k < N; k++) {
      const t0 = k / N - .035, t1 = (k + 1) / N + .10, nx = 30, pos = [], uv = [], ix = [];
      for (let j = 0; j < 4; j++) for (let i = 0; i <= nx; i++) { const x = -1.56 + 3.12 * i / nx, f = j / 3, rag = j === 0 ? (R() * .055 + (i % 2) * .02) : 0, t = t0 + (t1 - t0) * f - rag * .6, lift = .085 + .085 * (1 - f) + Math.sin(i * 2.3 + k * 1.7) * .010 + (j === 0 ? -.012 : 0), p = up(x, Math.min(1.02, t), lift); pos.push(p.x, p.y, p.z); uv.push(x + k * .37, t * L + k * .21); }
      for (let j = 0; j < 3; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; ix.push(a, c, b, b, c, d); }
      const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); q.setIndex(ix); q.computeVertexNormals(); g.add(new THREE.Mesh(q, M.thatch));
    }
    for (const x of [-1.36, 1.36]) for (const t of [.06, .97]) { const p = up(x, t, .03); lash(g, p.x, p.y, p.z, .058, 'x'); }
  },
  // boards that close the triangle between a wall and the roof; the builder adds them by itself (x = 0, rising towards +z)
  gable(g) {
    const n = 15, w = 2.94 / n, top = (z) => -.18 + (z + 1.85) / 3.35 * 1.9 - .02; for (let i = 0; i < n; i++) { const z = -1.47 + w * (i + .5), h = top(z - w / 2); if (h < .05) continue; const q = new THREE.BoxGeometry(.030, h + .07, w - .008), p = q.attributes.position; for (let k = 0; k < p.count; k++) { const up = p.getY(k) > 0; p.setY(k, p.getY(k) + (h - .07) / 2 + (up ? (p.getZ(k) + w / 2) / 3.35 * 1.9 : 0)); } q.computeVertexNormals(); const m = new THREE.Mesh(q, M.board); m.position.set((i % 2) * .008, 0, z); g.add(m); }
    strut(g, V(-.05, .0, -1.44), V(-.05, .0, 1.5), .045, M.pole, 8); strut(g, V(-.05, .10, .55), V(-.05, 1.38, .55), .040, M.pole, 8);
  },
  stairs(g) { const n = 11; for (const x of [-1.2, 1.2]) { const a = V(x, -.02, -1.45), b = V(x, 2.90, 1.46); _beam(g, a, b, .065, .24); } for (let i = 0; i < n; i++) { const y = (i + 1) * 3 / n, z = -1.5 + (i + .5) * 3 / n; box(g, 2.52, .045, .30, M.board, 0, y - .0225, z); box(g, 2.34, .05, .05, M.dark, 0, y - .07, z + .09); } for (const x of [-1.2, 1.2]) cyl(g, .055, .055, 2.72, M.pole, x, 1.36, 1.38, 8); },
  railing(g) { for (const x of [-1.42, -.48, .48, 1.42]) { cyl(g, .045, .050, 1.05, M.pole, x, .525, 0, 9); lash(g, x, .98, 0, .052); } for (const y of [1.0, .58]) cyl(g, .038, .038, 3.0, M.pole, 0, y, 0, 9, 0, 0, Math.PI / 2); },
  spikes(g) {
    const R = mulberry32(4); for (let i = 0; i < 8; i++) { const s = i % 2 ? 1 : -1, x = -1.22 + i * .35, len = 1.55 + R() * .25, a = .78 + (R() - .5) * .16; const o = new THREE.Group(); o.position.set(x, -.12, s * -.42); o.rotation.set(s * a, 0, (R() - .5) * .16); cyl(o, .046, .060, len, M.pole, 0, len / 2, 0, 8); const c = new THREE.Mesh(new THREE.ConeGeometry(.047, .26, 8), M.board); c.position.y = len + .125; o.add(c); g.add(o); }
    cyl(g, .060, .060, 2.75, M.pole, 0, .44, .03, 9, 0, 0, Math.PI / 2); for (let i = 0; i < 8; i += 1) lash(g, -1.22 + i * .35, .46, 0, .075, 'x');
  },
  chest(g) { for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) box(g, 1.04, .135, .035, M.board, 0, .10 + i * .142, s * .29); for (let i = 0; i < 3; i++) box(g, .035, .135, .56, M.board, s * .50, .10 + i * .142, 0); } box(g, 1.0, .04, .58, M.dark, 0, .04, 0); for (let i = 0; i < 5; i++) { const a = (i - 2) * .30; box(g, 1.08, .030, .150, M.board, 0, .465 + Math.cos(a) * .145, Math.sin(a) * .40, 0, a); } for (const x of [-.36, .36]) { for (const s of [-1, 1]) box(g, .055, .46, .010, M.iron, x, .25, s * .313); for (let i = 0; i < 5; i++) { const a = (i - 2) * .30; box(g, .055, .008, .152, M.iron, x, .482 + Math.cos(a) * .146, Math.sin(a) * .402, 0, a); } } box(g, .11, .13, .022, M.iron, 0, .43, .322); for (const s of [-1, 1]) { const t = new THREE.Mesh(new THREE.TorusGeometry(.07, .012, 6, 14, Math.PI), M.rope); t.rotation.set(0, Math.PI / 2, Math.PI); t.position.set(s * .53, .33, 0); g.add(t); } },
  bed(g) {
    for (const x of [-.52, .52]) { cyl(g, .045, .045, 2.06, M.pole, x, .30, 0, 9, Math.PI / 2); for (const z of [-.94, .94]) { cyl(g, .048, .052, z < 0 ? .78 : .46, M.pole, x, z < 0 ? .39 : .23, z, 9); lash(g, x, .30, z, .055); } } for (const z of [-.94, .94]) cyl(g, .040, .040, 1.1, M.pole, 0, .30, z, 9, 0, 0, Math.PI / 2); cyl(g, .035, .035, 1.1, M.pole, 0, .66, -.94, 9, 0, 0, Math.PI / 2);
    const soft = (w, h, d, y, z, m, wob, seed) => { const q = new THREE.BoxGeometry(w, h, d, 14, 3, 22), p = q.attributes.position, u = q.attributes.uv; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / (w / 2), yy = p.getY(i) / (h / 2), zz = p.getZ(i) / (d / 2), e = Math.max(Math.abs(x), Math.abs(zz)); p.setY(i, p.getY(i) * (1 - .55 * Math.pow(e, 6)) + (yy > 0 ? (Math.sin(x * 5 + seed) * Math.cos(zz * 9 + seed * 2) * wob + Math.sin(zz * 17 + x * 3) * wob * .5) : 0)); u.setXY(i, p.getX(i), p.getZ(i)); } q.computeVertexNormals(); const o = new THREE.Mesh(q, m); o.position.set(0, y, z); g.add(o); };
    soft(1.0, .15, 1.86, .36, 0, M.cloth, .008, 1); soft(1.06, .085, 1.18, .445, .32, M.hide, .014, 2); soft(.62, .13, .30, .475, -.72, M.cloth, .006, 4);
  },
  workbench(g) { if (hasAsset('workbench')) g.add(cloneAsset('workbench')); else box(g, 2, .9, .8, M.board, 0, .45, 0); },
  forge(g) {
    const ring = (y0, y1, r, n, seed, gap) => { const R = mulberry32(seed); for (let i = 0; i < n; i++) { const a = i / n * 6.283 + (seed % 2) * .2; if (gap && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < gap) continue; const w = 6.283 * r / n, m = new THREE.Mesh(masonry(-w / 2, w / 2, y0, y1 - .001, .30, seed * 31 + i), M.stone); m.position.set(Math.sin(a) * r, 0, Math.cos(a) * r); m.rotation.y = a; m.rotation.x = -(R() * .02); g.add(m); } };
    ring(-.25, .28, .68, 9, 2); ring(.28, .60, .64, 9, 3, .34); ring(.60, .92, .58, 8, 4, .34); ring(.92, 1.22, .48, 7, 5); ring(1.22, 1.52, .36, 6, 6); ring(1.52, 1.84, .27, 5, 7);
    box(g, .56, .13, .36, M.stone0 || M.mortar, 0, .97, .50); const c = new THREE.Mesh(new THREE.CylinderGeometry(.46, .50, .16, 18), M.coal); c.position.y = .36; c.userData.keep = true; c.name = 'coal'; g.add(c); cyl(g, .62, .66, .5, M.mortar, 0, .05, 0, 16);
    for (let i = 0; i < 5; i++) cyl(g, .06, .065, .62, M.pole, -.86, .06 + (i > 2 ? .11 : 0), -.28 + (i % 3) * .125 + (i > 2 ? .06 : 0), 8, 0, 0, Math.PI / 2 + (i - 2) * .02);
    box(g, .50, .05, .34, M.iron, .92, .30, .20, .3); cyl(g, .10, .13, .26, M.pole, .92, .13, .20, 9);
  },
};
function _beam(g, a, b, w, h) { const d = new THREE.Vector3().subVectors(b, a), L = d.length(), m = box(g, w, h, L, M.dark, 0, 0, 0); m.position.addVectors(a, b).multiplyScalar(.5); m.rotation.set(-Math.atan2(d.y, Math.hypot(d.x, d.z)), 0, 0); }

// strength, colliders (local boxes) and how each kind of piece is used
export const PIECES = {
  foundation: { kind: 'cell', hp: 900, boxes: [{ hx: 1.5, hz: 1.5, y0: -2.4, y1: 0 }] },
  ceiling:    { kind: 'cell', hp: 500, boxes: [{ hx: 1.5, hz: 1.5, y0: -.16, y1: 0 }] },
  wall:       { kind: 'edge', hp: 420, boxes: [{ hx: 1.5, hz: .11, y0: 0, y1: 3 }] },
  doorway:    { kind: 'edge', hp: 380, boxes: [{ x: -1.04, hx: .46, hz: .11, y0: 0, y1: 3 }, { x: 1.04, hx: .46, hz: .11, y0: 0, y1: 3 }, { hx: .6, hz: .11, y0: 2.2, y1: 3 }] },
  window:     { kind: 'edge', hp: 380, boxes: [{ x: -1.04, hx: .46, hz: .11, y0: 0, y1: 3 }, { x: 1.04, hx: .46, hz: .11, y0: 0, y1: 3 }, { hx: .6, hz: .11, y0: 1.98, y1: 3 }, { hx: .6, hz: .11, y0: 0, y1: 1.02 }] },
  railing:    { kind: 'edge', hp: 160, boxes: [{ hx: 1.5, hz: .06, y0: 0, y1: 1.02 }] },
  door:       { kind: 'door', hp: 260, boxes: [] },
  roof:       { kind: 'roof', hp: 260, boxes: [{ hx: 1.55, hz: 1.67, z: -.175, y0: -.08, y1: 1.84, ramp: true, solid: false, thick: .22 }] },
  stairs:     { kind: 'cell2', hp: 420, boxes: [{ hx: 1.26, hz: 1.5, y0: .1, y1: 3, ramp: true, solid: false, thick: .3 }] },
  spikes:     { kind: 'free', hp: 320, r: 1.3, boxes: [{ hx: 1.3, hz: .30, y0: -.3, y1: .85 }] },
  chest:      { kind: 'free', hp: 220, r: .55, boxes: [{ hx: .52, hz: .31, y0: 0, y1: .62 }] },
  bed:        { kind: 'free', hp: 200, r: 1.0, boxes: [{ hx: .56, hz: 1.0, y0: 0, y1: .42 }] },
  workbench:  { kind: 'free', hp: 400, r: .95, boxes: [{ hx: 1.0, hz: .4, y0: 0, y1: .92 }] },
  forge:      { kind: 'free', hp: 900, r: .9, boxes: [{ hx: .62, hz: .62, y0: -.3, y1: 1.7 }] },
};
export const TIERS = { wood: { hp: 1, raptor: .5 }, stone: { hp: 4.5, raptor: .04 } };

const made = new Map();
// the finished model of a piece: a group with one mesh per material, shared by every copy
export function pieceModel(type, tier = 'wood') {
  const k = type + ':' + tier; if (made.has(k)) return made.get(k);
  mats(); const g = new THREE.Group(); MAKE[type](g, tier); bake(g); g.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.geometry.computeBoundingSphere(); } });
  made.set(k, g); return g;
}
