// Hand-laid dressing: what lies around at each place, on top of the buildings and loot in structures.js / outposts.js.
// Every site is two baked groups — `far` (tents, nets, stacks, sandbags: seen across the bay) and `near` (cups, coils,
// tools: hidden beyond ~100 m) — plus instanced CC0 scans, so a whole camp costs a few dozen draw calls.
import * as THREE from 'three';
import { heightAt, POOL, coastRadius } from './heightfield.js';
import { bakeAssetParts } from '../assets.js';
import { bake, box, cyl, strut } from './build.js';
import { mulberry32 } from '../util/noise.js';
import * as K from './props.js';
import { MAT } from './props.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
const hidden = new THREE.MeshBasicMaterial(); hidden.visible = false;
const NEAR = 105;

// scans that block the way: [radius, height] at scale 1
const SOLID = { 'cc0/Barrel_01': [0.3, 0.9], 'cc0/Barrel_02': [0.27, 0.9], 'cc0/barrel_03': [0.34, 0.95], 'cc0/old_tyre': [0.3, 0.2], 'cc0/wooden_military_crate': [0.5, 0.46], 'cc0/old_military_crate': [0.36, 0.3], 'cc0/wooden_crate_01': [0.36, 0.35], 'cc0/wooden_crate_02': [0.42, 0.46], 'cc0/portable_generator': [0.4, 0.6], 'cc0/propane_tank': [0.2, 0.5], 'cc0/ocean_buoy': [0.5, 2.6] };

class Site {
  constructor(sites, x, z, far = 420) {
    this.s = sites; this.G = sites.G; this.x = x; this.z = z; this.y = heightAt(x, z); this.range = far;
    this.far = new THREE.Group(); this.near = new THREE.Group();
    for (const g of [this.far, this.near]) g.position.set(x, this.y, z);
    this.scans = new Map(); this.rnd = mulberry32(Math.round(x * 13 + z * 7) & 0xffff);
    sites.list.push(this);
  }
  gy(x, z) { return heightAt(x, z); }
  // place a built object on the ground at world x,z
  add(obj, x, z, ry = 0, { near = false, y = null, tilt = false, sink = 0 } = {}) {
    obj.position.set(x - this.x, (y ?? heightAt(x, z)) - this.y - sink, z - this.z);
    obj.rotation.y = ry;
    if (tilt) { const e = 0.7; obj.rotation.set(Math.atan2(heightAt(x, z + e) - heightAt(x, z - e), 2 * e) * -1 * -1, ry, 0, 'XYZ'); obj.rotation.z = Math.atan2(heightAt(x + e, z) - heightAt(x - e, z), 2 * e); }
    (near ? this.near : this.far).add(obj);
    return obj;
  }
  // scatter a scan: [x, z, ry, scale, yOffset, rx, rz]
  scan(name, list, { near = true } = {}) {
    const key = name + (near ? ':n' : ':f'); let l = this.scans.get(key); if (!l) this.scans.set(key, l = { name, near, m: [] });
    for (const [x, z, ry = this.rnd() * 6.28, s = 1, dy = 0, rx = 0, rz = 0] of list) {
      const y = heightAt(x, z);
      l.m.push(new THREE.Matrix4().compose(V(x - this.x, y - this.y + dy, z - this.z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')).clone(), V(s, s, s)));
      const c = SOLID[name]; if (c && dy < 1.2) this.G.collision.addCircle(x, z, c[0] * s, y + dy - 0.05, y + dy + c[1] * s);
    }
  }
  bags(pts, rows, seed = 1) {   // sandbag wall through world points, with something solid behind the pretty part
    const g = new THREE.Group(); this.far.add(g);
    const loc = pts.map(([x, z]) => [x - this.x, z - this.z]), gh = (x, z) => heightAt(x + this.x, z + this.z) - this.y;
    K.sandbags(g, loc, rows, gh, seed);
    for (let k = 0; k < loc.length - 1; k++) {
      const [ax, az] = loc[k], [bx, bz] = loc[k + 1], len = Math.hypot(bx - ax, bz - az), h = rows * 0.155;
      box(g, len + 0.25, h, 0.32, hidden, (ax + bx) / 2, gh((ax + bx) / 2, (az + bz) / 2) + h / 2, (az + bz) / 2, -Math.atan2(bz - az, bx - ax));
    }
  }
  // festoon of bulbs from point to point [x, y above ground, z]
  lights(pts) {
    for (let k = 0; k < pts.length - 1; k++) {
      const [a, b] = [pts[k], pts[k + 1]].map(([x, y, z]) => V(x - this.x, heightAt(x, z) - this.y + y, z - this.z)), sag = a.distanceTo(b) * 0.045;
      K.rope(this.far, a, b, sag, 0.007, MAT.rubber);
      const n = Math.max(2, Math.round(a.distanceTo(b) / 1.6));
      for (let i = 1; i < n; i++) { const t = i / n, p = a.clone().lerp(b, t); p.y -= sag * 4 * t * (1 - t); cyl(this.near, 0.018, 0.022, 0.05, MAT.rubber, p.x, p.y - 0.03, p.z, 8).userData.noCollide = true; const m = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), MAT.glow); m.position.set(p.x, p.y - 0.085, p.z); m.userData.noCollide = true; this.far.add(m); }
    }
  }
  post(x, z, h = 3.2) { cyl(this.far, 0.05, 0.065, h + 0.4, MAT.woodDark, x - this.x, heightAt(x, z) - this.y + h / 2 - 0.2, z - this.z, 8); return [x, h - 0.05, z]; }
  done() {
    for (const { name, near, m } of this.scans.values()) {
      const parts = bakeAssetParts(name); if (!parts) { console.warn('[sites] no scan', name); continue; }
      for (const p of parts) { const im = new THREE.InstancedMesh(p.geometry, p.material, m.length); m.forEach((x, i) => im.setMatrixAt(i, x)); im.userData.noCollide = true; im.computeBoundingSphere(); (near ? this.near : this.far).add(im); }
    }
    for (const g of [this.far, this.near]) {
      g.updateMatrixWorld(true); bake(g);
      g.traverse((o) => { if (o.isMesh) { o.castShadow = o.material !== MAT.glow; o.receiveShadow = true; } });
      this.G.scene.add(g); this.G.collision.addMesh(g, { walkable: true, solid: true });
      g.traverse((o) => { if (o !== g) { o.updateMatrix(); o.matrixAutoUpdate = false; } });
    }
  }
  update(p) { const d = Math.hypot(p.x - this.x, p.z - this.z); this.near.visible = d < NEAR + this.spread; this.far.visible = d < this.range + this.spread; }
}

// electrical cable drum on its side or edge
function cableDrum(r = 0.55, w = 0.5) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) { const m = cyl(g, r, r, 0.045, MAT.board, 0, r, s * w / 2, 26, Math.PI / 2); void m; for (let i = 0; i < 3; i++) box(g, r * 1.7, 0.1, 0.02, MAT.wood, 0, r, s * (w / 2 + 0.03), 0, 0, i * 1.047).userData.noCollide = true; }
  for (let i = 0; i < 9; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(r * 0.62, 0.032, 6, 24), MAT.rubber); t.position.set(0, r, -w / 2 + 0.07 + i * (w - 0.12) / 9); t.userData.noCollide = true; g.add(t); }
  return g;
}
// the gang's colours on a leaning pole
function flag() {
  const g = new THREE.Group(); cyl(g, 0.035, 0.05, 5.2, MAT.woodDark, 0, 2.5, 0, 8, 0.03, 0, 0.04);
  const c = document.createElement('canvas'); c.width = 256; c.height = 160; const x = c.getContext('2d');
  x.fillStyle = '#8e1a16'; x.fillRect(0, 0, 256, 160); x.strokeStyle = '#17110f'; x.lineWidth = 13; for (const y of [62, 92, 122]) { x.beginPath(); for (let i = 0; i <= 256; i += 6) x.lineTo(i, y + Math.sin(i / 22 + y) * 11); x.stroke(); }
  x.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 26; i++) { x.beginPath(); const y = Math.random() * 160; x.moveTo(256, y); x.lineTo(256 - Math.random() * 42, y + 5); x.lineTo(256, y + 12); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = K.sheet(g, new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 }), 18, 10, 1, 1, (u, v, p) => p.set(-0.16 + u * 1.5, 4.85 - (1 - v) * 0.95 - u * u * 0.25, Math.sin(u * 7 + v) * 0.12 * u)); void m;
  return g;
}

export class Sites {
  constructor(S) { this.S = S; this.G = S.G; this.list = []; this.t = 0; }

  build() {
    for (const f of ['crash', 'rudder', 'falls', 'bunker', 'depot', 'lighthouse', 'caldera', 'cove', 'estate', 'ridge', 'village', 'motu', 'gorge']) {
      try { this[f](); } catch (e) { console.error('[sites] ' + f, e); }
    }
    for (const s of this.list) s.done();
  }
  update(dt, cam) { this.t -= dt; if (this.t > 0) return; this.t = 0.3; for (const s of this.list) s.update(cam); }
  site(x, z, spread, far) { const s = new Site(this, x, z, far); s.spread = spread; return s; }

  // ------------------------------------------------------------------ the wake-up beach
  crash() {
    const s = this.site(40, 575, 90), r = s.rnd;
    const P = [[31, 571, 2.6, 1.6, 1], [17.5, 577, 1.5, 1.1, 0], [38, 578, 1.9, 1.3, 2], [47, 569, 1.3, 0.9, 1], [56, 577, 2.2, 1.4, 0], [3, 574, 1.2, 0.8, 1], [-9, 571, 1.7, 1.1, 0], [71, 580, 1.8, 1.2, 1], [86, 576, 1.3, 1, 0], [99, 582, 2.1, 1.3, 2], [118, 577, 1.4, 1, 1], [27, 563, 0.8, 0.6, 0], [12, 564, 0.7, 0.5, 2], [44, 586, 2, 1.4, 0], [65, 568, 0.9, 0.7, 0]];
    P.forEach(([x, z, w, d, k], i) => s.add(K.skinPanel(w, d, k, i + 3), x, z, r() * 6.28, { tilt: true, sink: 0.03, near: w < 1.5 }));
    s.add(K.cabinSeat(), 24.5, 567, 2.5, { near: true }); s.add(K.cabinSeat(), -13, 566, 0.7, { near: true });
    [[15.5, 566.2, 0x6a3f26, true, 0.4], [27.5, 569.4, 0x2f4256, false, 2.2], [33.5, 564.4, 0x5b5a4c, true, 4.1], [5.4, 567.7, 0x7a2f28, false, 1.2], [51, 573, 0x3c3a36, false, 5.1]].forEach(([x, z, c, o, a], i) => s.add(K.suitcase(c, o, i + 1), x, z, a, { near: true, tilt: true }));
    [[10.4, 573.4, false, 0.9], [11.3, 574.6, true, 2.4], [29.8, 574.5, false, 4.2], [42.6, 572.6, false, 0.2]].forEach(([x, z, o, a]) => s.add(K.medCase(o), x, z, a, { near: true, tilt: true }));
    { const g = new THREE.Group(); K.lifeVest(g, 0, 0, 0, 0.6); s.add(g, 18.2, 563.2, 0.4, { near: true }); const h = new THREE.Group(); K.lifeVest(h, 0, 0, 0, 0); s.add(h, 36.5, 571.5, 2.4, { near: true }); }
    { const g = new THREE.Group(); K.headset(g, 0, 0.05, 0); s.add(g, 21.6, 562.4, 1, { near: true }); const c = new THREE.Group(); K.chart(c, 0, 0.015, 0, 0); s.add(c, 23.2, 563.6, 0.7, { near: true, tilt: true }); }
    { const g = new THREE.Group(); K.ropeCoil(g, 0, 0, 0, 0.26); K.oar(g, V(0.9, 0.05, -0.4), V(2.0, 0.07, 0.5)); s.add(g, 7, 563.4, 1.3, { near: true, tilt: true }); }
    s.scan('cc0/lifebuoy', [[13.4, 569.6, 0.8, 0.9, 0.05, -1.45]]); s.scan('cc0/cardboard_box_01', [[9.2, 575.2, 1, 1.1], [30.9, 575.8, 2.6, 1], [35.6, 566.5, 0.3, 0.9]]);
    s.scan('cc0/metal_toolbox', [[28.6, 566.2, 0.9]]); s.scan('cc0/plastic_jerrycan', [[45, 565.5, 1.2, 1, 0.12, 0, 1.45], [-3, 566.8, 2]]);
    // tide-line litter: branches and roots the storm threw up
    const br = []; for (let i = 0; i < 26; i++) { const x = -50 + r() * 180, z = 556 + r() * 26; if (heightAt(x, z) > 0.35) br.push([x, z, r() * 6.28, 0.8 + r() * 1.3]); } s.scan('cc0/dry_branches_medium_01_a', br);
    s.scan('cc0/root_cluster_01', [[-28, 561, 0.6, 0.7], [79, 583, 2.4, 0.8], [128, 580, 4, 0.75]], { near: false });
  }

  // ------------------------------------------------------------------ Broken Canopy
  rudder() {
    const s = this.site(-230, 250, 20), r = s.rnd, X = (x) => -230 + x, Z = (z) => 250 + z;
    [[4.4, 1.6, 2.4, 1.5, 1], [-1.6, 6, 1.6, 1.1, 0], [7, 7.6, 1.2, 0.9, 2], [-5, -4, 1.9, 1.2, 0], [0.4, -6.4, 1.1, 0.8, 1], [9.5, -1, 1.4, 1, 0]].forEach(([x, z, w, d, k], i) => s.add(K.skinPanel(w, d, k, i + 40), X(x), Z(z), r() * 6.28, { tilt: true, sink: 0.02 }));
    // the tail cone's fabric, snagged and hanging off a snapped trunk
    const g = new THREE.Group(); const bark = MAT.woodDark;
    strut(g, V(0, -0.3, 0), V(0.35, 3.1, 0.2), 0.17, bark, 11); strut(g, V(0.3, 2.7, 0.15), V(3.6, 0.15, 2.0), 0.13, bark, 10); for (let i = 0; i < 9; i++) { const a = i * 0.7; strut(g, V(0.33, 2.85, 0.18), V(0.33 + Math.cos(a) * 0.1, 3.25 + (i % 3) * 0.14, 0.18 + Math.sin(a) * 0.1), 0.028, MAT.board, 4).userData.noCollide = true; }
    K.sheet(g, MAT.cloth(0xd5cfbf), 18, 14, 2.2, 1.8, (u, v, p) => { const x = 0.7 + u * 2.2, top = 2.75 - (x - 0.3) * 0.78 + 0.13; return p.set(x + v * 0.1, top - v * (1.5 - u * 0.7) + Math.sin(u * 9) * 0.06 * v, 0.2 + x * 0.55 + 0.16 + Math.sin(u * 11 + v * 2) * 0.1 * v); });
    s.add(g, X(-3.2), Z(2.2), 0.6);
    s.add(K.suitcase(0x5a4a38, true, 9), X(2.4), Z(-2.6), 1, { near: true }); s.add(K.medCase(true), X(-2.2), Z(-2.8), 2.2, { near: true });
    { const c = new THREE.Group(); K.rope(c, V(0, 0.03, 0), V(1.6, 0.03, 0.9), 0, 0.006, MAT.steel); K.rope(c, V(1.6, 0.03, 0.9), V(2.9, 0.2, 0.2), 0, 0.006, MAT.steel); s.add(c, X(2.6), Z(3.4), 0.4, { near: true }); }
    s.scan('cc0/dry_branches_medium_01_a', Array.from({ length: 22 }, () => { const a = r() * 6.28, d = 2 + r() * 11; return [X(Math.cos(a) * d), Z(Math.sin(a) * d), r() * 6.28, 1.2 + r() * 1.6]; }));
    s.scan('cc0/bark_debris_01_a', Array.from({ length: 26 }, () => { const a = r() * 6.28, d = 1 + r() * 9; return [X(Math.cos(a) * d), Z(Math.sin(a) * d), r() * 6.28, 0.9 + r()]; }));
  }

  // a fire with somewhere to sit: logs, tripod and pot, table, crates
  hearth(s, x, z, { table = 'food', ta = 0.8, seats = 3, tripod = true } = {}) {
    s.add(K.campSeats(s.rnd, 1.85, seats), x, z, s.rnd() * 6);
    if (tripod) s.add(K.cookTripod(), x, z, s.rnd() * 6, { near: true });
    if (table) { const tx = x + Math.sin(ta) * 4.1, tz = z + Math.cos(ta) * 4.1; s.add(K.table(table, Math.round(x)), tx, tz, ta + 0.3); s.scan('cc0/wooden_crate_01', [[tx + 0.95, tz + 0.5, 0.4, 1.2], [tx - 0.3, tz - 1.05, 1.2, 1.2]]); }
  }

  falls() {
    const f = this.S.fallsSpot; if (!f) return; const s = this.site(f.x, f.z, 20), L = (lx, lz) => this.S.local(f.x, f.z, f.rot, lx, lz), dry = (p) => heightAt(...p) > POOL.level + 0.25;
    const at = (o, lx, lz, ry, opt) => { const p = L(lx, lz); if (dry(p)) s.add(o, p[0], p[1], f.rot + ry, opt); };
    const [fx, fz] = L(0, 7); s.add(K.campSeats(s.rnd, 1.85, 3), fx, fz, 0.5); s.add(K.cookTripod(), fx, fz, 0.3, { near: true });
    at(K.table('food', 3), -3.8, 5.4, 0.7); at(K.clothesline(3.8, 2), 4.6, 3.2, 1.2); at(K.hammock(), -4.6, 0.4, 0.3); at(K.tarpStack(1.3, 1, 0.8, 0x4a5a3a, 3), 3.6, 0.6, 0.1);
    { const g = new THREE.Group(); K.ropeCoil(g, 0, 0, 0); at(g, 1.7, 3.4, 0.2, { near: true }); }
    s.scan('cc0/metal_jerrycan_green', [L(1.9, 2.4), L(2.2, 2.7)].filter(dry).map((p, i) => [...p, i])); s.scan('cc0/wooden_bucket_01', [L(-1.6, 5.6), L(1.4, 5)].filter(dry).map((p) => [...p])); s.scan('cc0/wooden_crate_01', [L(-3.4, 6.4), L(-4.8, 5.9)].filter(dry).map((p) => [...p, 1, 1.2])); s.scan('cc0/trashbag', [L(-3.2, -1.8)].filter(dry).map((p) => [...p]));
  }

  bunker() {
    const s = this.site(-316, -293, 25), rot = -Math.PI * 0.75, L = (lx, lz) => this.S.local(-320, -300, rot, lx, lz);
    const at = (o, lx, lz, ry = 0, opt) => { const p = L(lx, lz); return s.add(o, p[0], p[1], rot + ry, opt); }, sc = (n, list, opt) => s.scan(n, list.map(([x, z, ...r]) => [...L(x, z), ...r]), opt);
    s.bags([L(-3.6, -6.4), L(-2.4, -7.4), L(-0.9, -7.7)], 5, 1); s.bags([L(1.5, -7.7), L(3.0, -7.3), L(4, -6.3)], 5, 2);
    s.bags([L(7.2, -11.2), L(9, -11.8), L(10.9, -11.2)], 4, 3);
    at(K.camoNet(6.2, 5, 2.6, 3), -9.4, -7.8, 0.1); at(K.table('radio', 5), -9.6, -8.2, 0.2); at(K.tarpStack(1.8, 1.3, 1.1, 0x4a5238, 7), -11, -6.3, 0.2);
    at(K.tent(0x4e573a, 5), 3.4, -13.6, 0.15); at(K.clothesline(4, 5), 7.6, -15.2, 0.4); at(flag(), 5.6, -7.8, 0.4);
    { const p = L(-1.8, -12.4); this.hearth(s, p[0], p[1], { table: 'cards', ta: rot + 2.2 }); }
    { const g = new THREE.Group(); K.pallet(g, 0, 0, 0, 0); at(g, -7, -9.6, 0.4, { near: true }); }
    sc('cc0/wooden_military_crate', [[-7, -9.6, rot + 0.4, 0.95, 0.12], [-7.1, -9.55, rot + 0.6, 0.85, 0.56], [6.3, -5.2, rot + 1.2]], { near: false }); sc('cc0/old_military_crate', [[-8.2, -6.6, 0.4, 1.2], [4.8, -2.8, 1.9, 1.3], [-10, -9.6, 0.9, 1.2]]);
    sc('cc0/ammo_box', [[-7.4, -8.7, 0.3], [-7.1, -8.6, 0.9], [-8.1, -6.6, 0.5, 1, 0.36], [2.2, -7.0, 1.1], [-2.6, -6.8, 0.2]]); sc('cc0/metal_jerrycan_green', [[-6.3, -4.3], [-6.1, -4.8], [-5.9, -4.1], [-10.6, -4.6]]);
    sc('cc0/old_tyre', [[-12.4, -4.4, 1, 1.1], [-12.38, -4.45, 2, 1.1, 0.18], [-11.8, -3.7, 0, 1.1, 0.28, 1.2]]); sc('cc0/oil_tin', [[-5, -4.2], [-4.8, -4.5]]); sc('cc0/metal_toolbox', [[-4.7, -5.6, 1]]); sc('cc0/trashbag', [[6.6, -2.2], [7.2, -2.6]]); sc('cc0/rusted_spade_01', [[4.4, -7.1, 1, 1, 0.02, -0.35]]); sc('cc0/cement_bag', [[8, -3.8, 0], [8.05, -3.8, 0.2, 1, 0.14], [8.7, -4, 1.2]]);
    at(cableDrum(), -13.5, -7, 0.6);
  }

  depot() {
    const s = this.site(-44, -408, 45);
    { const g = new THREE.Group(); K.pallet(g, 0, 0, 0, 0.1, 1.7, 1.3); s.add(g, -26.4, -409.5, 0.1, { near: true }); }
    s.add(K.camoNet(7, 5.4, 2.8, 8), -47.5, -412.5, 0.1); s.add(K.tarpStack(2, 1.4, 1.2, 0x4d5b46, 2), -49, -413.5, 0.2); s.add(K.tarpStack(1.6, 1.2, 0.9, 0x6a6048, 4), -46, -413.8, -0.1); s.add(K.table('map', 2), -47.6, -410.6, 0.3);
    s.bags([[-39.5, -401.5], [-38, -400.4], [-36, -400.2], [-34.4, -401.2]], 5, 5); s.bags([[-82.6, -412], [-81, -411.2], [-79, -411.3]], 4, 6);
    this.hearth(s, -55.5, -406.5, { table: 'cards', ta: -1.4 }); s.add(K.clothesline(4.4, 7), -64.5, -412, 1.4); s.add(K.tent(0x5b5a44, 9), -67, -417, 0.5); s.add(flag(), -34, -409, 0.2); s.add(cableDrum(0.6), -36, -414.5, 0.8); s.add(cableDrum(0.45, 0.4), -34.6, -415.4, 1.9, { near: true });
    s.scan('cc0/wooden_military_crate', [[-46.5, -409.4, 0.2], [-51.2, -411.4, 1.6], [-51.2, -411.4, 1.7, 0.95, 0.46], [-38.4, -413, 0.4]], { near: false }); s.scan('cc0/wooden_crate_02', [[-37.8, -411.4, 0.3], [-44, -412, 1.2]], { near: false });
    s.scan('cc0/ammo_box', [[-46.6, -409.4, 0.1, 1, 0.47], [-38.4, -401.4, 0.7], [-36.6, -401, 1.5]]); s.scan('cc0/metal_jerrycan', [[-27.2, -409.3, 0.2, 1, 0.12], [-25.6, -409.2, 1.1, 1, 0.12]]); s.scan('cc0/oil_tin', [[-30.2, -411.6], [-29.8, -411.9], [-32, -411.8]]); s.scan('cc0/metal_toolbox', [[-32.4, -412.2, 0.6]]); s.scan('cc0/pipe_wrench', [[-32, -412.6, 1]]);
    s.scan('cc0/old_tyre', [[-14, -406, 0, 1.2], [-14, -406.05, 1, 1.2, 0.19], [-13.95, -406, 2, 1.2, 0.38], [-13.2, -405.2, 0, 1.2]]); s.scan('cc0/trashbag', [[-61.8, -416.8], [-62.5, -416.3]]); s.scan('cc0/propane_tank', [[-56.8, -409.6, 1]]); s.scan('cc0/plastic_jerrycan', [[-57.4, -409.3, 0.4]]);
    { const g = new THREE.Group(); K.rope(g, V(0, 1.0, 0), V(-1.7, 0.03, 0.9), 0.2, 0.024, MAT.rubber); K.rope(g, V(-1.7, 0.03, 0.9), V(-3.6, 0.2, 2.2), 0.02, 0.024, MAT.rubber); s.add(g, -23.4, -411, 0, { near: true }); }
    { const a = s.post(-52, -408), b = s.post(-41, -407.5), c = s.post(-30.5, -408.5); s.lights([a, b, c]); }
  }

  lighthouse() {
    const s = this.site(265, -426, 25);
    s.add(K.dinghy(true, 0x9a5a48), 259.5, -421, 0.5); s.add(K.netRack(3.6), 256.5, -427.5, 1.2); s.add(K.table('food', 4), 264.2, -424.4, 0.5); s.add(K.netHeap(1.8, 1.3, 0.35, 5), 260.6, -425.4, 0.4); s.add(K.tarpStack(1.4, 1, 0.8, 0x4a4f54, 6), 277, -425.2, 0.7);
    s.bags([[262, -416.5], [263.8, -415.6], [265.8, -415.6]], 4, 9);
    const g = new THREE.Group(); K.ropeCoil(g, 0, 0, 0, 0.28); K.ropeCoil(g, 0.7, 0, 0.3, 0.2, 5); K.lobsterPot(g, 1.7, 0, 0.6, 0.4); K.lobsterPot(g, 1.8, 0.31, 0.6, 0.6, false); K.lobsterPot(g, 2.6, 0, 0.9, 1.6); K.oar(g, V(-1.4, 0.05, 0.3), V(-0.2, 0.07, 1.6)); for (let i = 0; i < 4; i++) K.buoyBall(g, 0.3 + i * 0.32, 0.13, 1.4 + (i % 2) * 0.2, 0.13, i % 2); s.add(g, 257.8, -423.6, 0.3, { near: true });
    s.scan('cc0/wooden_bucket_01', [[261.6, -422.3], [265.6, -423.6]]); s.scan('cc0/wooden_crate_01', [[263.4, -423.3, 0.6, 1.2], [265.2, -425.4, 1.5, 1.2]]); s.scan('cc0/Barrel_02', [[275.6, -428.6, 1], [276.2, -428, 2]], { near: false }); s.scan('cc0/lifebuoy', [[256.6, -427.4, 1.2, 0.9, 0.42]]); s.scan('cc0/oil_tin', [[266.6, -428.4]]); s.scan('cc0/ammo_box', [[263, -416.6, 0.2], [264.4, -416.4, 1]]);
  }

  caldera() {
    const f = this.S.calderaSpot; if (!f) return; const s = this.site(f.x, f.z, 20, 260), at = (o, lx, lz, ry = 0, opt) => { const p = this.S.local(f.x, f.z, f.rot, lx, lz); s.add(o, p[0], p[1], f.rot + ry, opt); }, L = (lx, lz) => this.S.local(f.x, f.z, f.rot, lx, lz);
    at(K.tarpStack(1.4, 1.1, 0.9, 0x4a5232, 5), 3.8, -0.4, 0.3); at(K.table('map', 6), -3.2, 4.2, 0.6); { const p = L(0.3, 6.2); s.add(K.campSeats(s.rnd, 1.6, 3), p[0], p[1], 0); }
    s.scan('cc0/metal_jerrycan_green', [[...L(-1.8, 1.6)], [...L(-2.1, 1.9)]]); s.scan('cc0/ammo_box', [[...L(3.4, 2.6)], [...L(3.6, 2.9)]]); s.scan('cc0/plastic_jerrycan', [[...L(1.7, 2.6)]]); s.scan('cc0/rusted_spade_01', [[...L(4.8, 0.6), 1, 1, 0.02, -0.35]]);
    { const g = new THREE.Group(); K.ropeCoil(g, 0, 0, 0); at(g, 2, 4, 0, { near: true }); }
  }

  // ------------------------------------------------------------------ Smugglers' Cove: the gang's main camp
  cove() {
    const s = this.site(458, 60, 45, 620), r = s.rnd;
    // the propeller workshop
    const wr = -Math.PI / 2 + 0.2; s.add(K.awning(5.6, 4.6, 2.45, 0x6e7c80), 460.3, 54, wr); s.scan('cc0/metal_toolbox', [[460.9, 51.4, 0.5, 1.2]]); s.scan('cc0/pipe_wrench', [[461.4, 56.2, 1], [460.9, 51.9, 2]]); s.scan('cc0/oil_tin', [[461.6, 55.7], [461.9, 55.4], [461.7, 52.2]]); s.scan('cc0/crowbar_01', [[459.2, 56.6, 1]]);
    // stores under netting beside the buyer's crates
    s.add(K.camoNet(9, 6, 2.9, 4), 447, 49.2, -0.3); s.add(K.tarpStack(2, 1.4, 1.25, 0x3f5a6a, 1), 450.2, 47.8, -0.2); s.add(K.tarpStack(1.6, 1.2, 0.9, 0x5a5a44, 9), 448.4, 46.4, 0.3); for (const [x, z, a] of [[452.8, 49.4, 0.3], [454.4, 50.6, 0.7]]) { const g = new THREE.Group(); K.pallet(g, 0, 0, 0); s.add(g, x, z, a, { near: true }); }
    s.scan('cc0/wooden_military_crate', [[452.8, 49.4, 0.35, 0.95, 0.12], [452.85, 49.4, 0.5, 0.9, 0.56], [454.4, 50.6, 0.8, 0.95, 0.12], [441, 49.4, 1.8]], { near: false }); s.scan('cc0/ammo_box', [[454.4, 50.6, 0.6, 1, 0.56], [454.1, 50.5, 0.9, 1, 0.56], [441, 49.2, 0.4, 1, 0.47], [451.6, 49.6, 0.2]]); s.scan('cc0/cardboard_box_01', [[449.5, 49.8, 0.4, 1.2], [450.1, 50, 1.6, 1.1], [449.8, 49.9, 0.9, 1, 0.42]]);
    // the fire, cards, hammock, washing, tents
    this.hearth(s, 446, 66, { table: 'cards', ta: -2.0 }); s.add(K.table('map', 1), 452.6, 58.6, 0.5); s.scan('cc0/wooden_crate_01', [[453.7, 58.9, 0.6, 1.2], [452, 59.7, 2, 1.2]]);
    s.add(K.tent(0x56603c, 2), 427, 45, 1.0); s.add(K.tent(0x6a6450, 3), 424.5, 68, 1.75); s.add(K.tent(0x47524a, 4), 432.5, 90.5, 2.6); s.add(K.hammock(), 437.4, 73.5, 0.7); s.add(K.clothesline(4.6, 3), 441, 79.5, 0.35); s.add(K.clothesline(3.6, 8), 430, 51.5, -0.6); s.add(flag(), 455.4, 66.4, 0.6);
    // sandbagged gun pits at the dock and below the tower
    s.bags([[476.4, 53.6], [478.2, 54.6], [478.9, 56.4]], 5, 11); s.bags([[478.9, 64], [478.2, 65.9], [476.4, 66.9]], 5, 12); s.bags([[425.6, 55.4], [426.6, 57], [426.8, 58.8], [426.2, 60.4]], 4, 13);
    // the waterfront: boats, nets, pots, floats
    s.add(K.dinghy(true, 0x4f7f86), 468.8, 46.5, 0.3); s.add(K.dinghy(false, 0xb0a070), 478.4, 76.5, 1.9, { sink: 0.06 }); s.add(K.netRack(4.2), 469, 76.5, 1.3); s.add(K.netRack(3.4), 473.6, 40.5, 1.75); s.add(K.netHeap(2.4, 1.7, 0.45, 1), 473, 74, 0.3); s.add(K.netHeap(1.7, 1.3, 0.35, 2), 474.6, 47, 1.1);
    const w = new THREE.Group(); [[0, 0, 0, 0.2], [0.9, 0, 0.2, 0.35], [0.4, 0.31, 0.1, 0.25], [2.1, 0, -0.5, 1.4], [1.2, 0, 1.3, 2.4]].forEach(([x, y, z, a], i) => K.lobsterPot(w, x, y, z, a, i > 2)); K.ropeCoil(w, -0.8, 0, 0.8, 0.3); K.ropeCoil(w, 2.8, 0, 0.8, 0.22); for (let i = 0; i < 6; i++) K.buoyBall(w, -1.2 + r() * 1.2, 0.13, -0.9 + r() * 0.9, 0.1 + r() * 0.06, i % 2); s.add(w, 475.4, 50.6, 0.3, { near: true });
    { const g = new THREE.Group(); K.oar(g, V(0, 0.05, 0), V(1.7, 0.06, 0.9)); K.oar(g, V(0.2, 0.05, 0.4), V(1.9, 0.06, 0.8)); K.ropeCoil(g, 2.6, 0, 1.4); s.add(g, 474.4, 78.2, 0.9, { near: true }); }
    s.scan('cc0/ocean_buoy', [[470.6, 81.4, 0.6, 0.8, -0.1, 0, 0.35]], { near: false }); s.scan('cc0/lifebuoy', [[469.2, 76.5, 1.3, 0.9, 0.5]]);
    // fuel, junk and tools
    s.scan('cc0/metal_jerrycan', [[442.7, 44.3, 0.2], [442.4, 44.7, 0.5], [442.9, 44.8, 1.2], [466.9, 65.2, 0.4], [466.6, 65.6, 0.9]]); s.scan('cc0/Barrel_01', [[467.1, 67.6, 1], [434.6, 40.2, 2]], { near: false }); s.scan('cc0/old_tyre', [[435.4, 84.2, 0, 1.15], [435.42, 84.2, 1, 1.15, 0.18], [436.2, 84.9, 2, 1.15, 0.28, 1.2], [465, 60.8, 0, 1.15]]); s.scan('cc0/trashbag', [[444.6, 39.6], [445.3, 39.2], [444.9, 38.7], [457, 87]]); s.scan('cc0/propane_tank', [[443.6, 40.4, 1], [426.4, 83.4, 2]]); s.scan('cc0/cement_bag', [[434.2, 76.6, 0.1], [434.25, 76.6, 0.3, 1, 0.14], [434.9, 76.9, 1.2]]); s.scan('cc0/wooden_bucket_01', [[448.4, 67.6], [470.8, 48.2], [441.6, 81]]); s.scan('cc0/rusted_spade_01', [[426.9, 60.9, 1, 1, 0.02, -0.35]]);
    s.add(cableDrum(0.65, 0.6), 439.4, 45.2, 0.4); { const g = new THREE.Group(); K.rope(g, V(0, 0.4, 0), V(1.5, 0.03, 2.2), 0.05, 0.012, MAT.rubber); K.rope(g, V(1.5, 0.03, 2.2), V(5.4, 0.03, 4.6), 0, 0.012, MAT.rubber); s.add(g, 444, 45.4, 0, { near: true }); }
    // bulbs strung between the shacks
    const a = s.post(451.6, 44), b = s.post(441.6, 60), c = s.post(455, 71.5), d = s.post(438.6, 86), e = s.post(471.5, 60); s.lights([a, b, c, e]); s.lights([b, d]);
  }

  // ------------------------------------------------------------------ the far side
  estate() {
    const s = this.site(590, 330, 45), S = this.S;
    const H = (lx, lz) => S.local(562, 338, 0.5 + Math.PI / 2, lx, lz), fy = heightAt(562, 338) + 0.9;
    { const [x, z] = H(-3.6, 5.9); s.add(K.table('food', 8), x, z, 0.5 + Math.PI / 2, { y: fy }); }
    this.hearth(s, 574, 344.5, { table: null, seats: 2 }); s.add(K.clothesline(4.2, 11), 572, 352.6, 0.9); s.add(K.tarpStack(1.6, 1.2, 0.9, 0x6a5a40, 8), 597.6, 319.6, 0.4); s.add(K.hammock(), 583.6, 336.6, 0.8);
    s.scan('cc0/Barrel_02', [[585.4, 325.2, 1], [594.6, 356.6, 2]], { near: false }); s.scan('cc0/old_tyre', [[581.8, 355.4, 0, 1.3], [582.6, 354.6, 1, 1.3, 0.3, 1.25], [575.4, 349.6, 2, 1.3]]); s.scan('cc0/wooden_bucket_01', [[592, 353.4], [597.8, 309.6], [599.2, 317.6]]); s.scan('cc0/rusted_spade_01', [[598.6, 308.6, 0.6, 1, 0.02, -0.35]]); s.scan('cc0/wooden_crate_02', [[598.2, 315.8, 0.4, 1.1], [598.3, 316, 0.6, 1.05, 0.5], [595.2, 311.4, 1.9, 1.1]], { near: false }); s.scan('cc0/metal_toolbox', [[581.4, 351.4, 1]]); s.scan('cc0/pipe_wrench', [[581.7, 352.1, 2]]); s.scan('cc0/oil_tin', [[582, 350.8], [581, 350.5]]); s.scan('cc0/crowbar_01', [[596, 312.8, 1]]);
    // fallen posts of the old copra yard fence
    const g = new THREE.Group(); for (let i = 0; i < 9; i++) { const x = 586 + i * 2.6, z = 299 + Math.sin(i) * 0.4, t = i % 4 === 2 ? 1.1 : (s.rnd() - 0.5) * 0.25, y = heightAt(x, z) - s.y; strut(g, V(x - s.x, y - 0.2, z - s.z), V(x - s.x + Math.sin(t) * 1.25, y + Math.cos(t) * 1.25, z - s.z), 0.055, MAT.woodDark, 7); if (i && i % 4 !== 2 && (i - 1) % 4 !== 2) for (const h of [0.45, 0.95]) strut(g, V(x - s.x - 2.6, heightAt(x - 2.6, z) - s.y + h, z - s.z), V(x - s.x, y + h, z - s.z), 0.035, MAT.wood, 6).userData.noCollide = true; } s.far.add(g);
  }

  ridge() {
    const s = this.site(598, -266, 45);
    s.add(K.camoNet(5.6, 4.4, 2.6, 12), 584, -264.8, 0.3); s.add(K.tarpStack(1.7, 1.2, 1, 0x4c5548, 3), 584.6, -265.6, 0.2); s.add(K.tent(0x4a4f3c, 7), 603.4, -271.6, -0.6); this.hearth(s, 597.6, -262.4, { table: 'cards', ta: 1.6 }); s.add(cableDrum(0.65, 0.6), 600.8, -256.6, 0.3); s.add(cableDrum(0.45, 0.4), 602, -255.6, 1.3, { near: true }); s.add(flag(), 594, -256.6, 0.9);
    s.bags([[632.6, -271.6], [634.4, -271], [636.4, -271.2]], 4, 21); s.bags([[584.6, -254.8], [586, -253.8], [587.8, -253.6]], 5, 22);
    s.scan('cc0/wooden_military_crate', [[582.4, -263.6, 0.4], [582.4, -263.6, 0.6, 0.95, 0.46]], { near: false }); s.scan('cc0/metal_jerrycan_green', [[595, -269.2], [595.3, -268.8], [594.8, -268.6]]); s.scan('cc0/ammo_box', [[585, -263.4, 1], [586.2, -254.8, 0.3]]); s.scan('cc0/metal_toolbox', [[600.2, -257.8, 0.4]]); s.scan('cc0/trashbag', [[606, -273], [606.6, -272.5]]); s.scan('cc0/old_tyre', [[580.6, -268, 0, 1.1]]); s.scan('cc0/plastic_jerrycan', [[599.4, -264.4]]);
    const a = s.post(594.4, -266.4), b = s.post(603.6, -265.6); s.lights([a, b]);
  }

  village() {
    const s = this.site(-602, 324, 45), DY = 3.3, c = { x: -602, z: 324 };
    const on = (o, x, z, a, opt = {}) => s.add(o, x, z, a, { near: true, y: DY, ...opt });
    on(K.netHeap(1.7, 1.2, 0.35, 31), c.x + 2, c.z - 2.2, 0.4); { const g = new THREE.Group(); K.ropeCoil(g, 0, 0, 0); K.lobsterPot(g, 1, 0, 0.2, 0.3, false); K.lobsterPot(g, 1.05, 0.31, 0.2, 0.5, false); K.buoyBall(g, 0.3, 0.13, 0.8, 0.13, 1); K.buoyBall(g, 0.6, 0.12, 0.9, 0.12, 0); on(g, c.x - 2.6, c.z - 2.4, 0.2); } on(K.table('food', 12), c.x + 2.2, c.z + 2.2, 0.8);
    [[-585, 312], [-608, 341], [-623, 315], [-590, 344], [-612, 300]].forEach(([x, z], i) => {
      const rot = Math.atan2(c.x - x, c.z - z), L = (lx, lz) => this.S.local(x, z, rot, lx, lz);
      { const g = new THREE.Group(); if (i % 2) K.lobsterPot(g, 0, 0, 0, 0.3, false); else K.ropeCoil(g, 0, 0, 0); K.buoyBall(g, 0.1, 0.12, 0.55, 0.12, i % 2); const p = L(-1.4, 2.3); on(g, p[0], p[1], rot); }
      { const g = new THREE.Group(); K.soft(g, 0.8, 0.05, 1.8, MAT.cloth([0x8a5a3a, 0x4a6a70, 0x9a8a4a, 0x6a3a3a, 0x5a6a4a][i]), 0, 0.03, 0, 0, 0.02); K.soft(g, 0.4, 0.1, 0.25, MAT.cloth(0xb0a888), 0, 0.08, -0.7, 0, 0.045); const p = L(-1.3, -1.6); on(g, p[0], p[1], rot); }
      { const g = new THREE.Group(); const m = i % 2 ? MAT.net : MAT.cloth(0x7a5a44); K.sheet(g, m, 12, 8, 1.4, 0.8, (u, v, p) => p.set(0, 0.96 - v * 0.75, (u - 0.5) * 1.5 + Math.sin(u * 14) * 0.02).setX((i % 2 ? 0.05 : 0.07) + Math.sin(u * 12) * 0.03 * v)); const p = L(2.12, 2.0); on(g, p[0], p[1], rot); }
    });
    s.add(K.netRack(3.6), -571, 318.6, 0.6); s.add(K.dinghy(false, 0x5a7f80), -566, 327.6, 2.2, { y: Math.max(0.05, heightAt(-566, 327.6)) });
    s.scan('cc0/wooden_bucket_01', [[c.x + 2.8, c.z - 0.6, 0, 1, DY - heightAt(c.x + 2.8, c.z - 0.6)], [c.x - 1.8, c.z + 2.6, 0, 1, DY - heightAt(c.x - 1.8, c.z + 2.6)]]);
  }

  // Boulders and turf-capped blocks along the lip of the plunge-pool gorge, where the ground breaks away
  gorge() {
    const s = this.site(POOL.x, POOL.z, 30, 330), r = s.rnd, names = ['cc0/rock_moss_set_01_a', 'cc0/namaqualand_boulder_02', 'cc0/boulder_01'], lists = names.map(() => []);
    let last = null;
    for (let i = 0; i < 260; i++) {
      const a = i / 260 * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); let rim = 0;
      for (let d = 13; d < 34; d += 0.5) { const h0 = heightAt(POOL.x + ca * d, POOL.z + sa * d), h1 = heightAt(POOL.x + ca * (d + 2.5), POOL.z + sa * (d + 2.5)); if (h1 > 29 && h1 - h0 > 6) rim = d + 2.4; }
      if (!rim) continue;
      const x = POOL.x + ca * rim, z = POOL.z + sa * rim; if (x > POOL.x + 8 && Math.abs(z - POOL.z) < 9) continue;      // leave the river mouth open
      if (last && Math.hypot(x - last[0], z - last[1]) < 1.55) continue; last = [x, z];
      const k = Math.min(2, Math.floor(r() * 3)), sc = [1.0, 1.35, 1.6][k] * (0.85 + r() * 0.55); lists[k].push([x + ca * 0.2, z + sa * 0.2, r() * 6.28, sc, -0.42 * sc - Math.max(0, heightAt(x, z) - heightAt(x + ca * 1.5, z + sa * 1.5)) * 0.2, (r() - 0.5) * 0.4, (r() - 0.5) * 0.4]);
      this.G.collision.addCircle(x, z, 0.75 * sc, heightAt(x, z) - 1, heightAt(x, z) + 0.8 * sc);
    }
    names.forEach((n, i) => { if (lists[i].length) s.scan(n, lists[i], { near: false }); }); this.rimCount = lists.map((l) => l.length);
  }

  motu() {
    const mx = 880, mz = 305, s = this.site(mx, mz, 30), ok = (x, z) => heightAt(x, z) > 0.7;
    const P = [[() => K.campSeats(s.rnd, 1.7, 3), mx + 2, mz + 9], [() => K.cookTripod(), mx + 2, mz + 9], [() => K.hammock(), mx - 6, mz + 1], [() => K.clothesline(3.4, 14), mx + 7, mz + 4], [() => K.tarpStack(1.2, 0.9, 0.6, 0x5a6048, 11), mx - 5, mz + 9]];
    P.forEach(([f, x, z], i) => { if (ok(x, z)) s.add(f(), x, z, i * 0.9); });
    s.scan('cc0/old_military_crate', [[mx - 0.2, mz + 5, 0.4, 1.2], [mx + 4.6, mz + 7.4, 1.6, 1.2]].filter(([x, z]) => ok(x, z))); s.scan('cc0/ammo_box', [[mx + 0.4, mz + 5.6, 1]]); s.scan('cc0/can_rusted', [[mx + 1, mz + 8, 0], [mx + 0.8, mz + 8.3, 1], [mx + 3.1, mz + 10.2, 2]]); s.scan('cc0/metal_jerrycan_green', [[mx - 4, mz + 7.6, 1]]); void coastRadius;
  }
}
