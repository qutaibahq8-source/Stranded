// The places on the new land: the Old Copra Estate, Radio Ridge, the Stilt Village, the wreck of the
// Kaimana Maru and Motu Iti with its wartime flying boat. Everything is built from code (no downloads):
// boxes, lathes and lofted hulls dressed in the painted surfaces from materials.js, then merged per
// material so each building costs a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, MOTU } from './heightfield.js';
import { mangroveTrees } from './regions.js';
import { surface, boxMetres } from './materials.js';
import { mulberry32 } from '../util/noise.js';
import { cloneAsset } from '../assets.js';
import { POIS } from '../data.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const poi = (id) => POIS.find((p) => p.id === id);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();

// ------------------------------------------------------------------ geometry helpers
function box(parent, w, h, d, mat, x, y, z, ry = 0, rx = 0, rz = 0, uv = 1) {
  const m = new THREE.Mesh(boxMetres(w, h, d, uv), mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz, 'YXZ');
  parent.add(m);
  return m;
}
// cylinder with UVs in metres (u around the circumference, v along the length)
function cylGeo(r0, r1, h, seg = 10, open = false) {
  const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
  const uv = g.attributes.uv, circ = Math.PI * (r0 + r1);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circ, uv.getY(i) * h);
  return g;
}
function cyl(parent, r0, r1, h, mat, x, y, z, seg = 10, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(cylGeo(r0, r1, h, seg), mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz, 'YXZ');
  parent.add(m);
  return m;
}
// a round member between two points (legs, braces, booms)
function strut(parent, a, b, r, mat, seg = 6) {
  _d.subVectors(b, a);
  const len = _d.length();
  const m = new THREE.Mesh(cylGeo(r, r, len, seg), mat);
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(_up, _d.normalize());
  parent.add(m);
  return m;
}
// matrix for a unit cylinder (radius 1, height 1) stretched between two points
function strutMatrix(a, b, r) {
  _d.subVectors(b, a);
  const len = _d.length();
  _q.setFromUnitVectors(_up, _d.clone().normalize());
  _p.addVectors(a, b).multiplyScalar(0.5);
  return new THREE.Matrix4().compose(_p, _q, _s.set(r, len, r));
}
// A wall along local X from x0 to x1 at depth z, standing on y0, with openings { c, w, h, sill }.
function wall(parent, mat, x0, x1, z, y0, H, t, openings = []) {
  const ops = openings.slice().sort((a, b) => a.c - b.c);
  let x = x0;
  for (const o of ops) {
    const a = o.c - o.w / 2, b = o.c + o.w / 2;
    if (a > x + 0.01) box(parent, a - x, H, t, mat, (x + a) / 2, y0 + H / 2, z);
    if (o.sill > 0.01) box(parent, o.w, o.sill, t, mat, o.c, y0 + o.sill / 2, z);
    const top = H - o.sill - o.h;
    if (top > 0.01) box(parent, o.w, top, t, mat, o.c, y0 + H - top / 2, z);
    x = b;
  }
  if (x1 > x + 0.01) box(parent, x1 - x, H, t, mat, (x + x1) / 2, y0 + H / 2, z);
}
// the same wall turned to run along local Z (at x)
function wallZ(parent, mat, z0, z1, x, y0, H, t, openings = []) {
  const g = new THREE.Group();
  g.rotation.y = -Math.PI / 2;
  g.position.x = x;
  wall(g, mat, z0, z1, 0, y0, H, t, openings);
  parent.add(g);
  return g;
}
// Square pyramid ("hip") roof over w x d, apex height h.
function hipRoof(w, d, h, overhang = 0) {
  const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, false);
  g.rotateY(Math.PI / 4);
  g.scale(w + overhang * 2, h, d + overhang * 2);
  return g;
}
function instanced(parent, geo, mat, mats, colors) {
  const im = new THREE.InstancedMesh(geo, mat, mats.length);
  mats.forEach((m, i) => im.setMatrixAt(i, m));
  if (colors) { const c = new THREE.Color(); colors.forEach((v, i) => im.setColorAt(i, c.set(v))); }
  im.userData.noCollide = true;
  im.computeBoundingSphere();
  parent.add(im);
  return im;
}

// Merge the plain meshes of a built group by material (keeps InstancedMeshes and anything marked keep).
function bake(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const drop = [];
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.keep || o === group) return;
    const key = o.material.uuid + (o.userData.noCollide ? ':n' : '');
    let b = buckets.get(key);
    if (!b) { b = { mat: o.material, noCollide: !!o.userData.noCollide, geos: [] }; buckets.set(key, b); }
    const g = o.geometry.index ? o.geometry.clone() : o.geometry.clone();
    g.applyMatrix4(_m.multiplyMatrices(inv, o.matrixWorld));
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    b.geos.push(g.index ? g : g);
    drop.push(o);
  });
  for (const o of drop) o.parent.remove(o);
  for (const b of buckets.values()) {
    const idx = b.geos.filter((g) => g.index), non = b.geos.filter((g) => !g.index);
    for (const list of [idx, non]) {
      if (!list.length) continue;
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (!geo) continue;
      const m = new THREE.Mesh(geo, b.mat);
      m.userData.noCollide = b.noCollide;
      group.add(m);
    }
  }
  return group;
}

// Text painted on a transparent canvas (ship names, signs)
function textPlane(text, w, h, { color = '#e8e2d0', font = 'bold 64px Georgia, serif', px = 512 } = {}) {
  const c = document.createElement('canvas');
  c.width = px; c.height = Math.round(px * h / w);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color; ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, c.height / 2);
  // weather it: knock pixels out so the paint looks flaked
  const img = ctx.getImageData(0, 0, c.width, c.height), rnd = mulberry32(text.length * 77);
  for (let i = 3; i < img.data.length; i += 4) if (rnd() < 0.22) img.data[i] *= 0.3;
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.userData.noCollide = true; mesh.userData.keep = true;
  return mesh;
}

// ------------------------------------------------------------------ notes found at the new places
const NOTES = {
  estate: ['Estate ledger, 1941', `Copra shipped this quarter: 38 tons. Price down again.\n\nThe Japanese are in the Gilberts. The district officer says the planters should leave on the next steamer. Mr Hollis says the palms do not care about the war and neither does he.\n\nWater tower leaking. Truck needs a new clutch.`, 'Estate manager'],
  estateRook: ['Scrap of paper', `Plantation house clear. Nobody here since the old man died. Good place to wait out a storm — the roof holds if you stay off the south side.\n\nTold the boys: take the bottles from the cellar, leave the ledger. Rook likes old paper.`, null],
  radio: ['Radio log', `0200 — patrol boat VICTOR on 2182, heading east. Not coming here.\n0545 — buyer's boat CALYPSO confirms the meet. Four days.\n1130 — weather service: second cyclone forming south of us.\n\nRook says if anyone calls in a seaplane down, we jam it. The pilot's flares are on the wreck — get them before he does.`, 'Red Tide radio watch'],
  village: ['Letter, never sent', `My sister —\n\nThe men with guns came in the dry season. They took the boats and told us to go. Old Tama would not leave his house and they let him stay, God knows why.\n\nWe are in Avarua now. I dream of the mud and the crabs and the sound of the mangroves at night. One day we go home.`, 'Mere'],
  trawler: ['Captain\'s log, Kaimana Maru', `Day 6. Lost the nets in the swell. Barometer falling faster than I have ever seen.\nDay 7. Engine room flooding. Steering gone. Making for the island, God help us, the pass is somewhere east.\nDay 8. Aground in the mangroves. Crew safe. Fuel and stores left aboard — whoever finds them is welcome.`, 'Capt. H. Sato'],
  catalina: ['Waterlogged logbook', `PBY-5A, VP-23. 14 Mar 1943.\nPort engine out on patrol, put her down inside the reef. Hull holed on the coral. Radio dead.\n\nFour of us on the little island. We fire one flare a night. The flare locker is aft of the wing, in the blister.\n\nIf you read this, we made it out or we did not. Either way, the plane is yours.`, 'Lt. R. Hale, USN'],
};

// ------------------------------------------------------------------ the builder
export class Outposts {
  constructor(S) {
    this.S = S; this.G = S.G;
    this.rand = mulberry32(8817);
    this.beacons = [];
    this.loops = [];
  }

  mats() {
    if (this.M) return this.M;
    const DS = THREE.DoubleSide;
    this.M = {
      boards: surface('boards', { repeat: [1 / 3, 1 / 3] }),
      timber: surface('timber', { repeat: [1 / 1.2, 1 / 1.2] }),
      timberDark: surface('timber', { repeat: [1 / 1.2, 1 / 1.2], color: 0x8a7c6c }),
      concrete: surface('concrete', { repeat: [1 / 4, 1 / 4] }),
      rust: surface('rust', { repeat: [1 / 3, 1 / 3], metal: 0.35 }),
      tin: surface('tin', { repeat: [1 / 1.2, 1 / 1.2], metal: 0.45, side: DS }),
      tinRoof: surface('tin', { repeat: [44, 2.5], metal: 0.45, side: DS }),
      thatch: surface('thatch', { repeat: [1 / 2, 1 / 2], side: DS }),
      weave: surface('weave', { repeat: [1, 1], side: DS }),
      greenPaint: surface('hullPaint', { repeat: [1 / 3, 1 / 3], color: 0x5f7a52, metal: 0.2 }),
      whitePaint: surface('hullPaint', { repeat: [1 / 3, 1 / 3], metal: 0.15 }),
      hull: surface('hullPaint', { repeat: [1 / 3, 1 / 3], metal: 0.2, side: DS }),
      navy: surface('navy', { repeat: [1 / 4, 1 / 4], metal: 0.3, side: DS }),
      mastPaint: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.3 }),
      cable: new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.5, metalness: 0.6 }),
      glassDark: new THREE.MeshStandardMaterial({ color: 0x0d1012, roughness: 0.15, metalness: 0.4 }),
      copra: new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.95 }),
      sack: new THREE.MeshStandardMaterial({ color: 0x9a8662, roughness: 0.98 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x1c1b1a, roughness: 0.9 }),
      bark: new THREE.MeshStandardMaterial({ color: 0x4a3c30, roughness: 0.95 }),
      fish: new THREE.MeshStandardMaterial({ color: 0x9aa3a6, roughness: 0.4, metalness: 0.3 }),
    };
    return this.M;
  }

  build() {
    this.mats();
    this.estate();
    this.radioRidge();
    this.stiltVillage();
    this.mangroveRoots();
    this.trawler();
    this.motu();
    this.catalina();
  }

  // place a finished group on the world (merged), with collision
  put(group, x, z, rot, opts = {}) {
    bake(group);
    return this.S.place(group, x, z, rot, opts);
  }

  // ================================================================== Old Copra Estate
  estate() {
    const S = this.S, G = this.G, I = G.interact, M = this.M;
    const p = poi('copra_estate');
    const hx = 562, hz = 338, rot = 0.5 + Math.PI / 2; // the house faces down the palm rows
    const house = this.bungalow();
    this.put(house, hx, hz, rot, { y: heightAt(hx, hz) });
    S.campCenters.push({ x: p.x, z: p.z, r: 45 });
    const at = (lx, lz) => S.local(hx, hz, rot, lx, lz);
    const fy = heightAt(hx, hz) + 0.9;
    // inside: the ledger on the table, a crate of stores, the gang's note in the back room
    { const [x, z] = at(-2.6, -1.2); I.addNote(V(x, fy + 0.78, z), ...NOTES.estate); }
    { const [x, z] = at(3.6, -2.6); I.addCrate(V(x, fy, z), rot, [['medkit', 1], ['canned_food', 2], ['bottled_water', 2]], { label: 'Search the pantry' }); }
    { const [x, z] = at(4.2, 1.6); I.addNote(V(x, fy + 0.02, z), ...NOTES.estateRook); }

    // drying sheds, the water tower and the old truck
    for (const [sx, sz, sr] of [[604, 312, 0.5], [608, 326, 0.5]]) this.put(this.dryingShed(), sx, sz, sr);
    { const x = 600, z = 314; I.addCrate(V(x, heightAt(x, z), z), 0.2, [['ammo_rifle', 15], ['bandage', 2]], { label: 'Search the copra bags' }); }
    this.put(this.waterTower(), 592, 356, 0.3);
    this.put(this.truck(), 578, 352, 2.2, { sink: 0.12 });
    // copra sacks and drums by the sheds
    for (let i = 0; i < 9; i++) {
      const x = 596 + this.rand() * 6, z = 304 + this.rand() * 5;
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 7), M.sack);
      s.scale.set(1.25, 0.62, 0.85);
      S.place(s, x, z, this.rand() * 6, { collide: false, y: heightAt(x, z) + 0.2 });
    }
    S.barrel(586, 326, 0x5c3b24); S.barrel(587.2, 326.6, 0x3e4d3a); S.barrel(612, 334, 0x5c3b24);
    // fallen coconuts under the rows
    for (let i = 0; i < 6; i++) { const x = 610 + this.rand() * 60, z = 352 + this.rand() * 50; I.spawnPickup('coconut', 1, V(x, heightAt(x, z) + 0.12, z)); }
    // three of the Red Tide use the house as a storm shelter
    S.smuggler(hx + 6, hz + 9, { camp: 'estate', weapon: 'rifle', patrolRadius: 16 });
    S.smuggler(602, 320, { camp: 'estate', weapon: 'pistol', patrolRadius: 10 });
    S.smuggler(620, 372, { camp: 'estate', weapon: 'rifle', patrolRadius: 34 });
  }

  // Manager's bungalow: raised on piers, a veranda along the front, pyramid roof in rusted tin.
  bungalow() {
    const M = this.M, g = new THREE.Group();
    const W = 12, D = 9, F = 0.9, H = 3.0, T = 0.15, VER = 2.6;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) box(g, 0.45, F + 0.4, 0.45, M.concrete, -W / 2 + 0.4 + i * (W - 0.8) / 3, (F - 0.4) / 2, -D / 2 + 0.4 + j * (D + VER - 0.8) / 3);
    box(g, W, 0.2, D + VER, M.timber, 0, F - 0.1, VER / 2);                        // floor + veranda deck
    // outer walls with doors and windows
    wall(g, M.boards, -W / 2, W / 2, -D / 2 + T / 2, F, H, T, [{ c: -3, w: 1.4, h: 1.3, sill: 0.9 }, { c: 2.5, w: 1.4, h: 1.3, sill: 0.9 }]);
    wall(g, M.boards, -W / 2, W / 2, D / 2 - T / 2, F, H, T, [{ c: -3.6, w: 1.4, h: 1.4, sill: 0.8 }, { c: 0, w: 1.2, h: 2.2, sill: 0 }, { c: 3.6, w: 1.4, h: 1.4, sill: 0.8 }]);
    wallZ(g, M.boards, -D / 2, D / 2, -W / 2 + T / 2, F, H, T, [{ c: 0, w: 1.4, h: 1.3, sill: 0.9 }]);
    wallZ(g, M.boards, -D / 2, D / 2, W / 2 - T / 2, F, H, T, [{ c: -1.5, w: 1.4, h: 1.3, sill: 0.9 }]);
    // inside: a partition with a doorway, the table, a bed frame, a cabinet
    wallZ(g, M.boards, -D / 2, D / 2 - 0.1, 1.2, F, H, 0.1, [{ c: 1.8, w: 1.0, h: 2.1, sill: 0 }]);
    box(g, 1.8, 0.06, 1.0, M.timberDark, -2.6, F + 0.76, -1.2); for (const [x, z] of [[-3.4, -1.6], [-1.8, -1.6], [-3.4, -0.8], [-1.8, -0.8]]) box(g, 0.07, 0.74, 0.07, M.timberDark, x, F + 0.37, z);
    box(g, 2.0, 0.35, 1.0, M.rust, 4.0, F + 0.35, 2.6);
    box(g, 1.2, 1.9, 0.5, M.timberDark, -5.4, F + 0.95, 3.9);
    // veranda: posts, rail and steps
    for (let i = 0; i < 7; i++) { const x = -W / 2 + 0.2 + i * (W - 0.4) / 6; box(g, 0.16, H, 0.16, M.timberDark, x, F + H / 2, D / 2 + VER - 0.2); }
    for (const [a, b] of [[-W / 2 + 0.2, -0.9], [0.9, W / 2 - 0.2]]) { box(g, b - a, 0.08, 0.08, M.timberDark, (a + b) / 2, F + 0.9, D / 2 + VER - 0.2); box(g, b - a, 0.06, 0.06, M.timberDark, (a + b) / 2, F + 0.45, D / 2 + VER - 0.2); }
    for (let k = 0; k < 3; k++) box(g, 1.8, 0.3 * (k + 1), 0.34, M.concrete, 0, 0.15 * (k + 1), D / 2 + VER + 0.85 - k * 0.32);
    // shutters hanging off their hinges
    for (const [x, z, r] of [[-4.4, D / 2 + 0.12, 0.6], [4.4, D / 2 + 0.1, -0.3], [-3.0, -D / 2 - 0.12, 2.6]]) box(g, 0.7, 1.3, 0.04, M.greenPaint, x, F + 1.5, z, r, 0, 0.12);
    // roof: tin pyramid with a ceiling, over the veranda too
    const roof = new THREE.Mesh(hipRoof(W, D + VER, 2.6, 0.6), M.tinRoof);
    roof.position.set(0, F + H + 1.3, VER / 2);
    g.add(roof);
    // a fallen-in corner: sheets on the floor and the sky showing through a gap is suggested by a dark patch
    for (let i = 0; i < 3; i++) box(g, 2.2, 0.02, 0.8, M.tin, 4.2 - i * 0.6, F + 0.05 + i * 0.03, -2.8 + i * 0.5, 0.3 * i, 0.05, 0.08);
    return g;
  }

  dryingShed() {
    const M = this.M, g = new THREE.Group();
    const L = 14, Wd = 5.4, H = 2.6;
    for (let i = 0; i <= 4; i++) for (const s of [-1, 1]) cyl(g, 0.1, 0.12, H + 0.5, M.timberDark, -L / 2 + i * L / 4, (H + 0.5) / 2, s * Wd / 2, 7);
    // roof: two sloping tin slabs
    for (const s of [-1, 1]) box(g, L + 0.8, 0.05, Wd / 2 + 0.8, M.tin, 0, H + 0.9, s * (Wd / 4 + 0.3), 0, s * 0.32, 0);
    box(g, L + 0.8, 0.12, 0.2, M.rust, 0, H + 1.33, 0);
    // two slatted racks heaped with copra
    const chunk = new THREE.DodecahedronGeometry(0.12, 0);
    for (const s of [-1, 1]) {
      box(g, L - 0.6, 0.08, 1.7, M.timber, 0, 0.92, s * 1.25);
      for (const x of [-L / 2 + 0.6, 0, L / 2 - 0.6]) for (const t of [-0.75, 0.75]) box(g, 0.08, 0.9, 0.08, M.timberDark, x, 0.45, s * 1.25 + t);
      const mats = [];
      for (let i = 0; i < 130; i++) mats.push(new THREE.Matrix4().compose(V((this.rand() - 0.5) * (L - 1), 1.0 + this.rand() * 0.08, s * 1.25 + (this.rand() - 0.5) * 1.5), _q.setFromAxisAngle(V(this.rand(), this.rand(), this.rand()).normalize(), this.rand() * 6).clone(), V(1 + this.rand(), 0.5 + this.rand() * 0.3, 1 + this.rand() * 0.6)));
      instanced(g, chunk, M.copra, mats);
    }
    return g;
  }

  waterTower() {
    const M = this.M, g = new THREE.Group();
    const Hl = 9, r0 = 2.1, r1 = 1.5;
    const legs = [];
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2;
      const A = V(Math.cos(a) * r0, -0.3, Math.sin(a) * r0), B = V(Math.cos(a) * r1, Hl, Math.sin(a) * r1);
      strut(g, A, B, 0.11, M.rust, 8); legs.push([A, B]);
    }
    for (let i = 0; i < 4; i++) {
      const [A0, B0] = legs[i], [A1, B1] = legs[(i + 1) % 4];
      for (const [t0, t1] of [[0.1, 0.5], [0.5, 0.9]]) {
        strut(g, A0.clone().lerp(B0, t0), A1.clone().lerp(B1, t1), 0.04, M.rust, 5);
        strut(g, A1.clone().lerp(B1, t0), A0.clone().lerp(B0, t1), 0.04, M.rust, 5);
      }
    }
    box(g, 3.6, 0.14, 3.6, M.timberDark, 0, Hl, 0);
    cyl(g, 1.9, 1.9, 3.2, M.rust, 0, Hl + 1.7, 0, 20);
    const cone = new THREE.Mesh(cylGeo(0.15, 2.05, 0.7, 20), M.rust); cone.position.y = Hl + 3.65; g.add(cone);
    // ladder up one leg
    const [A, B] = legs[0];
    for (const off of [-0.22, 0.22]) strut(g, A.clone().add(V(-off * 0.7, 0, off * 0.7)), B.clone().add(V(-off * 0.7, 0, off * 0.7)), 0.025, M.rust, 4);
    for (let i = 1; i < 26; i++) { const t = i / 26; const c = A.clone().lerp(B, t); strut(g, c.clone().add(V(-0.16, 0, 0.16)), c.clone().add(V(0.16, 0, -0.16)), 0.018, M.rust, 4).userData.noCollide = true; }
    // a leak streak down the tank
    return g;
  }

  // 1950s flatbed truck, rusted out and sunk on flat tyres
  truck() {
    const M = this.M, g = new THREE.Group();
    box(g, 5.8, 0.25, 1.1, M.rust, 0, 0.75, 0);                                  // chassis
    box(g, 1.7, 1.45, 2.0, M.greenPaint, 1.1, 1.72, 0);                           // cab
    box(g, 0.05, 0.55, 1.6, M.glassDark, 1.97, 2.05, 0);                          // windscreen hole
    for (const s of [-1, 1]) box(g, 0.9, 0.5, 0.05, M.glassDark, 1.15, 2.05, s * 1.01);
    box(g, 1.5, 0.85, 1.4, M.greenPaint, 2.65, 1.3, 0);                           // bonnet
    box(g, 0.08, 0.7, 1.2, M.rust, 3.42, 1.2, 0);                                  // grille
    for (const s of [-1, 1]) { box(g, 1.4, 0.08, 0.5, M.greenPaint, 2.6, 1.0, s * 0.92, 0, 0, 0.04); }
    box(g, 3.3, 0.14, 2.2, M.timber, -1.5, 1.08, 0);                              // flatbed
    for (const s of [-1, 1]) box(g, 3.3, 0.45, 0.06, M.timberDark, -1.5, 1.38, s * 1.08);
    box(g, 0.06, 0.45, 2.2, M.timberDark, -3.13, 1.38, 0);
    const wheel = cylGeo(0.48, 0.48, 0.32, 14);
    for (const [x, s] of [[2.6, 1], [2.6, -1], [-1.9, 1], [-1.9, -1], [-1.2, 1], [-1.2, -1]]) {
      const w = new THREE.Mesh(wheel, M.rubber); w.position.set(x, 0.42, s * 0.95); w.rotation.x = Math.PI / 2; w.scale.set(1, 1, 0.88); g.add(w);
    }
    // a load of rotten sacks still on the back
    for (let i = 0; i < 4; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.42, 9, 6), M.sack); s.scale.set(1.2, 0.6, 0.85); s.position.set(-0.6 - i * 0.7, 1.38, (i % 2 - 0.5) * 0.9); g.add(s); }
    return g;
  }

  // ================================================================== Radio Ridge
  radioRidge() {
    const S = this.S, G = this.G, I = G.interact, M = this.M;
    const p = poi('radio_ridge');
    const cx = 598, cz = -266, y0 = heightAt(cx, cz);
    S.campCenters.push({ x: cx, z: cz, r: 40 });
    // the mast, its guy wires and the beacon
    const mx = 606, mz = -258;
    const mast = this.mast(44);
    S.place(mast, mx, mz, 0.2, { collide: false, y: heightAt(mx, mz) });
    for (let i = 0; i < 3; i++) { const a = 0.2 + i * 2.094; G.collision.addCircle(mx + Math.cos(a) * 1.6, mz - Math.sin(a) * 1.6, 0.25, y0 - 1, y0 + 44); }
    // radio hut
    const hx = 590, hz = -272, hr = 0.2;
    this.put(this.radioHut(), hx, hz, hr, { y: heightAt(hx, hz) });
    const at = (lx, lz) => S.local(hx, hz, hr, lx, lz);
    { const [x, z] = at(-1.0, -1.6); I.addNote(V(x, heightAt(hx, hz) + 0.97, z), ...NOTES.radio); }
    { const [x, z] = at(1.9, -1.0); I.addCrate(V(x, heightAt(hx, hz) + 0.15, z), hr, [['ammo_rifle', 20], ['medkit', 1], ['bottled_water', 1]], { label: 'Search the radio stores' }); }
    // generator, fuel and a dish
    S.prop('generator', hx + 6, hz + 3, 1.4);
    S.prop('fuel_tank', hx - 7, hz - 6, 0.2);
    S.barrel(hx - 5, hz + 4, 0x6a2a1a); S.barrel(hx - 4.2, hz + 4.8, 0x2e3e52);
    this.loops.push(G.audio.startLoop('generator', { position: V(hx + 6, y0 + 0.5, hz + 3), volume: 0.5 }));
    this.put(this.dish(), 612, -282, -0.6);
    // a watchtower on the cliff edge with a sniper; two guards and the radio operator
    const tx = 636, tz = -276;
    S.prop('watchtower', tx, tz, 0.9);
    S.smuggler(tx, tz, { y: heightAt(tx, tz) + 4.85, role: 'sniper', camp: 'radio', weapon: 'rifle' });
    S.smuggler(cx - 8, cz + 10, { camp: 'radio', weapon: 'rifle', patrolRadius: 18 });
    S.smuggler(cx + 10, cz - 4, { camp: 'radio', weapon: 'pistol', patrolRadius: 12 });
    { const [x, z] = at(0.8, 0.6); S.smuggler(x, z, { y: heightAt(hx, hz) + 0.15, camp: 'radio', weapon: 'pistol', stationary: true, name: 'Radio operator' }); }
  }

  // A guyed lattice mast: three legs on a triangle, zig-zag bracing, red/white aviation bands.
  mast(H) {
    const M = this.M, g = new THREE.Group();
    const geo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
    const mats = [], cols = [];
    const R = (y) => 1.6 - 1.05 * (y / H);
    const leg = (i, y) => { const a = i * 2.094; return V(Math.cos(a) * R(y), y, Math.sin(a) * R(y)); };
    const band = (y) => (Math.floor(y / (H / 7)) % 2 ? 0xeae7e0 : 0xc8452a);
    const SEC = 2.75;
    for (let y = 0; y < H - 0.01; y += SEC) {
      const y1 = Math.min(H, y + SEC);
      for (let i = 0; i < 3; i++) {
        mats.push(strutMatrix(leg(i, y), leg(i, y1), 0.07)); cols.push(band(y + 0.5));
        const j = (i + 1) % 3;
        mats.push(strutMatrix(leg(i, y), leg(j, y1), 0.028)); cols.push(band(y + 0.5));
        mats.push(strutMatrix(leg(j, y), leg(i, y1), 0.028)); cols.push(band(y + 0.5));
        mats.push(strutMatrix(leg(i, y1), leg(j, y1), 0.03)); cols.push(band(y1 - 0.1));
      }
    }
    // antennas at the top
    mats.push(strutMatrix(V(0, H - 0.2, 0), V(0, H + 5, 0), 0.05)); cols.push(0xd8d6d0);
    for (const k of [0, 1]) { const a = k * Math.PI / 2; mats.push(strutMatrix(V(Math.cos(a) * -2.2, H - 1.5, Math.sin(a) * -2.2), V(Math.cos(a) * 2.2, H - 1.5, Math.sin(a) * 2.2), 0.035)); cols.push(0xd8d6d0); }
    const lattice = instanced(g, geo, M.mastPaint, mats, cols);
    lattice.castShadow = true;
    // guy wires from three heights to three anchors
    const wires = [];
    for (let i = 0; i < 3; i++) {
      const a = i * 2.094 + 0.5;
      const anchor = V(Math.cos(a) * 26, -0.4, Math.sin(a) * 26);
      for (const t of [0.35, 0.65, 0.92]) { const y = H * t; wires.push(strutMatrix(V(Math.cos(a) * R(y) * 0.6, y, Math.sin(a) * R(y) * 0.6), anchor, 0.012)); }
      const blk = box(g, 1.1, 0.8, 1.1, M.concrete, anchor.x, 0.1, anchor.z); blk.userData.keep = true;
    }
    instanced(g, geo, M.cable, wires).castShadow = false;
    // drum antennas and a beacon
    const drum = cyl(g, 0.5, 0.5, 0.35, M.whitePaint, R(H * 0.7) + 0.35, H * 0.7, 0, 16, 0, 0, Math.PI / 2); drum.userData.keep = true;
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.25, 0.12) }));
    beacon.position.y = H + 5.2; beacon.userData.keep = true; beacon.userData.noCollide = true;
    g.add(beacon);
    this.beacons.push(beacon);
    box(g, 4, 0.5, 4, M.concrete, 0, 0, 0).userData.keep = true;
    return g;
  }

  radioHut() {
    const M = this.M, g = new THREE.Group();
    const W = 7, D = 5, H = 3.0, T = 0.3;
    box(g, W + 0.4, 0.3, D + 0.4, M.concrete, 0, 0, 0);
    wall(g, M.concrete, -W / 2, W / 2, -D / 2 + T / 2, 0.15, H, T, [{ c: -1.6, w: 1.6, h: 0.9, sill: 1.1 }]);
    wall(g, M.concrete, -W / 2, W / 2, D / 2 - T / 2, 0.15, H, T, [{ c: 1.6, w: 1.1, h: 2.1, sill: 0 }, { c: -1.8, w: 1.4, h: 0.9, sill: 1.1 }]);
    wallZ(g, M.concrete, -D / 2 + T, D / 2 - T, -W / 2 + T / 2, 0.15, H, T, []);
    wallZ(g, M.concrete, -D / 2 + T, D / 2 - T, W / 2 - T / 2, 0.15, H, T, [{ c: 0, w: 1.2, h: 0.9, sill: 1.1 }]);
    box(g, W + 0.9, 0.25, D + 0.9, M.concrete, 0, H + 0.27, 0);
    // the radio bench: desk, a rack of sets with lit dials, a chair
    box(g, 3.2, 0.08, 0.8, M.timberDark, -1.4, 0.92, -1.75);
    box(g, 3.2, 0.78, 0.08, M.timberDark, -1.4, 0.54, -2.1);
    const set = box(g, 1.3, 0.55, 0.45, M.rust, -2.1, 1.24, -1.95); void set;
    box(g, 1.0, 0.75, 0.45, M.rust, -0.6, 1.34, -1.95);
    const dial = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.4, 0.5) });
    for (const [x, y] of [[-2.4, 1.3], [-2.0, 1.3], [-1.7, 1.2], [-0.8, 1.5], [-0.4, 1.5], [-0.6, 1.2]]) { const d = new THREE.Mesh(new THREE.CircleGeometry(0.05, 10), dial); d.position.set(x, y, -1.72); d.userData.keep = true; d.userData.noCollide = true; g.add(d); }
    box(g, 0.5, 0.06, 0.5, M.timberDark, -1.2, 0.5, -1.0); box(g, 0.06, 0.5, 0.5, M.timberDark, -1.2, 0.75, -0.78);
    // cable tray out to the mast
    box(g, 0.25, 0.08, 9, M.rust, 2.8, 2.4, 6.5);
    for (const z of [4.6, 7.6, 10.6]) box(g, 0.08, 2.5, 0.08, M.rust, 2.8, 1.15, z);
    // steel door hanging open, a whip aerial on the roof, a sandbag wall in front of the door
    box(g, 1.05, 2.05, 0.06, M.greenPaint, 1.6 + 0.55 + Math.cos(1.25) * 0.52, 0.15 + 1.03, D / 2 + Math.sin(1.25) * 0.52, -1.25);
    strut(g, V(-W / 2 + 0.5, H + 0.4, -D / 2 + 0.5), V(-W / 2 + 0.6, H + 6.5, -D / 2 + 0.4), 0.025, M.rust, 5);
    const bag = new THREE.SphereGeometry(0.3, 9, 6);
    const bags = [];
    for (let row = 0; row < 3; row++) for (let k = 0; k < 7; k++) {
      const a = -1.1 + (k + (row % 2) * 0.5) * 0.36, r = 2.6;
      bags.push(new THREE.Matrix4().compose(V(1.6 + Math.sin(a) * r, 0.32 + row * 0.27, D / 2 + 0.6 + Math.cos(a) * r * 0.6), _q.setFromAxisAngle(_up, a).clone(), V(1.5, 0.55, 0.9)));
    }
    instanced(g, bag, M.sack, bags).castShadow = true;
    return g;
  }

  dish() {
    const M = this.M, g = new THREE.Group();
    cyl(g, 0.25, 0.32, 2.0, M.whitePaint, 0, 1.0, 0, 10);
    const yoke = new THREE.Group(); yoke.position.y = 2.1; yoke.rotation.x = -0.9; g.add(yoke);
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(2.4, 24, 8, 0, Math.PI * 2, 0, 0.62), M.whitePaint);
    bowl.rotation.x = Math.PI; bowl.position.y = 2.2; bowl.material = M.whitePaint; bowl.userData.keep = true;
    bowl.material = bowl.material.clone(); bowl.material.side = THREE.DoubleSide;
    yoke.add(bowl);
    strut(yoke, V(0, 0.9, 0), V(0, 2.6, 0), 0.03, M.rust, 4);
    for (const a of [0, 2.1, 4.2]) strut(yoke, V(Math.cos(a) * 1.4, 1.0, Math.sin(a) * 1.4), V(0, 2.6, 0), 0.02, M.rust, 4);
    return g;
  }

  // ================================================================== Stilt Village
  stiltVillage() {
    const S = this.S, G = this.G, I = G.interact, M = this.M;
    const c = poi('stilt_village');
    const DY = 3.3;                     // deck height (absolute), above the highest tides
    S.campCenters.push({ x: c.x, z: c.z, r: 40 });
    // the communal platform in the middle
    const plat = new THREE.Group();
    this.deck(plat, 7, 7, DY, (x, z) => heightAt(c.x + x, c.z + z));
    // fish-drying racks and a net on the communal deck
    this.fishRack(plat, -1.5, DY, 0.5);
    this.put(plat, c.x, c.z, 0, { y: 0 });
    const huts = [[-585, 312], [-608, 341], [-623, 315], [-590, 344], [-612, 300]];
    huts.forEach(([x, z], i) => {
      const rot = Math.atan2(c.x - x, c.z - z);             // porch faces the middle
      const hut = this.stiltHut(DY, (lx, lz) => { const [wx, wz] = S.local(x, z, rot, lx, lz); return heightAt(wx, wz); }, i);
      this.put(hut, x, z, rot, { y: 0 });
      // boardwalk from the porch to the communal deck
      const [px, pz] = S.local(x, z, rot, 0, 2.9);
      const f = 3.0 / Math.hypot(px - c.x, pz - c.z);
      this.boardwalk([[px, pz], [c.x + (px - c.x) * f, c.z + (pz - c.z) * f]], DY);
    });
    // walkway east to firm mud, ending in a ramp down
    this.boardwalk([[c.x + 3.5, c.z - 1], [-575, 321], [-562, 316]], DY);
    this.ramp(-562, 316, -550, 312, DY);
    // stores and story
    const [h0x, h0z] = huts[0];
    I.addCrate(V(h0x, DY + 0.1, h0z), 0, [['bandage', 3], ['bottled_water', 1], ['canned_food', 1]], { label: 'Search the hut' });
    I.addNote(V(huts[2][0], DY + 0.12, huts[2][1]), ...NOTES.village);
    I.spawnPickup('spear', 1, V(huts[3][0] + 0.6, DY + 0.15, huts[3][1]), { rotY: 1.2 });
    // canoes pulled up on the mud
    for (const [x, z, r] of [[-578, 334, 0.4], [-572, 302, 2.0], [-630, 342, 1.1]]) this.put(this.canoe(), x, z, r, { collide: false, y: Math.max(heightAt(x, z), -0.1) + 0.1 });
    // two of the gang going through the huts
    S.smuggler(c.x + 2, c.z + 1, { y: DY, camp: 'village', weapon: 'pistol', stationary: true });
    S.smuggler(-560, 322, { camp: 'village', weapon: 'rifle', patrolRadius: 14 });
    // crabs everywhere on the mud
    for (let i = 0; i < 8; i++) { const a = this.rand() * 6.28, d = 20 + this.rand() * 60; const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d; const h = heightAt(x, z); if (h > 0.1) G.ai.spawnAnimal('crab', V(x, h, z)); }
  }

  // a timber deck at absolute height y on poles driven into the mud (gh(x,z) = ground under local x,z)
  deck(g, w, d, y, gh, oz = 0) {
    const M = this.M;
    box(g, w, 0.14, d, M.timber, 0, y - 0.07, oz);
    for (const [px, pz] of [[-w / 2 + 0.3, -d / 2 + 0.3], [w / 2 - 0.3, -d / 2 + 0.3], [-w / 2 + 0.3, d / 2 - 0.3], [w / 2 - 0.3, d / 2 - 0.3], [0, 0], [0, -d / 2 + 0.3], [0, d / 2 - 0.3], [-w / 2 + 0.3, 0], [w / 2 - 0.3, 0]]) {
      const base = gh(px, pz + oz) - 0.8, h = y - base;
      cyl(g, 0.11, 0.13, h, M.timberDark, px, base + h / 2, pz + oz, 7, (this.rand() - 0.5) * 0.04, 0, (this.rand() - 0.5) * 0.04);
    }
  }

  stiltHut(DY, gh, i) {
    const M = this.M, g = new THREE.Group();
    const W = 4.4, D = 3.8, H = 2.3;
    // room from z = -2.8 to 1.0, porch from 1.0 to 3.0 (toward +z)
    const wz = -D / 2 + 1.0;
    this.deck(g, W, D + 2.0, DY, gh, 0.1);
    // woven walls with a door and a window
    wall(g, M.weave, -W / 2, W / 2, wz - D / 2 + 0.05, DY, H, 0.08, [{ c: 1.1, w: 0.9, h: 0.7, sill: 0.9 }]);
    wall(g, M.weave, -W / 2, W / 2, wz + D / 2 - 0.05, DY, H, 0.08, [{ c: -0.4, w: 0.95, h: 1.85, sill: 0 }]);
    wallZ(g, M.weave, wz - D / 2, wz + D / 2, -W / 2 + 0.05, DY, H, 0.08, [{ c: 0, w: 0.8, h: 0.6, sill: 1.0 }]);
    wallZ(g, M.weave, wz - D / 2, wz + D / 2, W / 2 - 0.05, DY, H, 0.08, []);
    // thatched gable roof along X, overhanging the porch
    const roof = new THREE.Group(); roof.position.set(0, DY + H, wz + 0.5); g.add(roof);
    const rise = 1.6, half = D / 2 + 1.2, slope = Math.atan2(rise, half), len = Math.hypot(half, rise);
    for (const s of [-1, 1]) box(roof, W + 0.9, 0.16, len, M.thatch, 0, rise / 2, s * half / 2, 0, s * slope, 0);
    // gable ends (triangles of weave)
    const tri = new THREE.Shape([new THREE.Vector2(-1.4, 0), new THREE.Vector2(2.4, 0), new THREE.Vector2(0, rise - 0.12)]);
    for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.ShapeGeometry(tri), M.weave); m.rotation.y = Math.PI / 2; m.position.set(s * (W / 2 - 0.05), 0, 0); roof.add(m); }
    // porch rail and a hanging net or fish trap
    for (const x of [-W / 2 + 0.1, W / 2 - 0.1]) box(g, 0.08, 0.9, 2.0, M.timberDark, x, DY + 0.45, 2.0);
    if (i % 2 === 0) { const trap = cyl(g, 0.35, 0.25, 0.9, M.weave, W / 2 - 0.6, DY + 0.45, 2.4, 10, Math.PI / 2); trap.userData.noCollide = true; }
    return g;
  }

  boardwalk(pts, y) {
    const M = this.M;
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
      const len = Math.hypot(bx - ax, bz - az), rot = Math.atan2(bx - ax, bz - az);
      const g = new THREE.Group();
      box(g, 1.6, 0.1, len + 0.6, M.timber, 0, y - 0.05, 0);
      const n = Math.max(1, Math.round(len / 2.6));
      for (let i = 0; i <= n; i++) for (const s of [-0.7, 0.7]) {
        const lz = -len / 2 + (i / n) * len;
        const [wx, wz] = this.S.local((ax + bx) / 2, (az + bz) / 2, rot, s, lz);
        const base = heightAt(wx, wz) - 0.7;
        cyl(g, 0.08, 0.1, y - base, M.timberDark, s, base + (y - base) / 2, lz, 6);
      }
      this.put(g, (ax + bx) / 2, (az + bz) / 2, rot, { y: 0 });
    }
  }

  ramp(ax, az, bx, bz, y) {
    const M = this.M, g = new THREE.Group();
    const len = Math.hypot(bx - ax, bz - az), rot = Math.atan2(bx - ax, bz - az);
    const yb = heightAt(bx, bz), slope = Math.atan2(y - yb, len);
    const L = Math.hypot(len, y - yb);
    box(g, 1.5, 0.1, L, M.timber, 0, (y + yb) / 2 - 0.05, 0, 0, slope, 0);
    for (let i = 1; i < 6; i++) box(g, 1.5, 0.05, 0.06, M.timberDark, 0, y - (y - yb) * (i / 6) + 0.02, -len / 2 + len * (i / 6), 0, 0, 0).userData.noCollide = true;
    this.put(g, (ax + bx) / 2, (az + bz) / 2, rot, { y: 0 });
  }

  fishRack(g, x, y, z) {
    const M = this.M;
    for (const s of [-1, 1]) { strut(g, V(x - 1.6, y, z + s * 0.5), V(x - 1.6, y + 1.7, z), 0.04, M.timberDark); strut(g, V(x + 1.6, y, z + s * 0.5), V(x + 1.6, y + 1.7, z), 0.04, M.timberDark); }
    strut(g, V(x - 1.7, y + 1.65, z), V(x + 1.7, y + 1.65, z), 0.035, M.timberDark);
    const fish = new THREE.SphereGeometry(0.1, 8, 5);
    const mats = [];
    for (let i = 0; i < 12; i++) mats.push(new THREE.Matrix4().compose(V(x - 1.4 + i * 0.25, y + 1.38, z), new THREE.Quaternion(), V(0.5, 2.4, 0.18)));
    instanced(g, fish, M.fish, mats);
  }

  canoe() {
    const M = this.M, g = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.timberDark);
    hull.scale.set(0.42, 0.45, 3.2); hull.position.y = 0.45;
    g.add(hull);
    const fl = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), M.timberDark); fl.scale.set(0.12, 0.12, 1.6); fl.position.set(1.9, 0.12, 0); g.add(fl);
    for (const z of [-0.8, 0.8]) strut(g, V(0, 0.48, z), V(1.95, 0.22, z), 0.04, M.timberDark);
    return g;
  }

  // Prop roots under every mangrove: arching stilts from the trunk out into the mud (one instanced mesh).
  mangroveRoots() {
    const trees = mangroveTrees().filter((t) => t.planted);
    if (!trees.length) return;
    // one arching root, built along +X: from the trunk (0, top) curving out and down to the mud
    const curve = new THREE.CubicBezierCurve3(V(0, 1, 0), V(0.25, 1.05, 0), V(0.75, 0.75, 0), V(1, -0.15, 0));
    const geo = new THREE.TubeGeometry(curve, 6, 0.06, 4, false);
    // bucketed in 64 m cells so each bucket is frustum-culled, and hidden past 260 m (update)
    const cells = new Map();
    const rand = mulberry32(99);
    for (const t of trees) {
      const key = Math.floor(t.x / 64) + ',' + Math.floor(t.z / 64);
      let mats = cells.get(key); if (!mats) cells.set(key, mats = []);
      const k = t.s / 0.5, top = 1.25 * k, reach = 2.0 * k;
      for (let i = 0; i < t.roots; i++) {
        const a = t.rot + (i / t.roots) * Math.PI * 2 + (rand() - 0.5) * 0.5;
        const r = reach * (0.7 + rand() * 0.6), hgt = top * (0.75 + rand() * 0.4), thick = 0.8 + rand() * 0.8;
        const ex = t.x + Math.cos(a) * r, ez = t.z - Math.sin(a) * r;
        const base = Math.min(heightAt(ex, ez), Math.max(t.h, 0.1));
        const y0 = Math.max(t.h, 0.1);
        _q.setFromAxisAngle(_up, a);
        const m = new THREE.Matrix4().compose(V(t.x, base, t.z), _q.clone(), V(r, hgt + (y0 - base), thick));
        mats.push(m);
      }
    }
    this.rootMeshes = [];
    this.rootCount = 0;
    for (const mats of cells.values()) {
      const im = new THREE.InstancedMesh(geo, this.M.bark, mats.length);
      mats.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = true; im.receiveShadow = true;
      im.computeBoundingSphere();
      im.matrixAutoUpdate = false;
      this.G.scene.add(im);
      this.rootMeshes.push(im);
      this.rootCount += mats.length;
    }
    // the roots tangle around the trunks: a collision circle per tree
    for (const t of trees) this.G.collision.addCircle(t.x, t.z, 0.9 * t.s / 0.5, t.h - 1, t.h + 2);
  }

  // ================================================================== Kaimana Maru
  trawler() {
    const S = this.S, G = this.G, I = G.interact;
    const p = poi('trawler_wreck');
    const L = 24, B = 3.4, Dp = 3.6;
    const g = new THREE.Group();
    const hull = this.loftHull(L, B, Dp);
    g.add(hull.mesh, hull.deck, hull.transom);
    // wheelhouse forward of midships, open at the back
    const M = this.M, wh = new THREE.Group(); wh.position.set(0, hull.deckY(0.62), L * 0.62 - L / 2); g.add(wh);
    const W = 3.0, Dw = 3.4, H = 2.4;
    wall(wh, M.whitePaint, -W / 2, W / 2, Dw / 2 - 0.05, 0, H, 0.1, [{ c: -0.7, w: 0.8, h: 0.6, sill: 1.2 }, { c: 0.7, w: 0.8, h: 0.6, sill: 1.2 }]);
    wall(wh, M.whitePaint, -W / 2, W / 2, -Dw / 2 + 0.05, 0, H, 0.1, [{ c: 0.6, w: 0.8, h: 1.9, sill: 0 }]);
    wallZ(wh, M.whitePaint, -Dw / 2, Dw / 2, -W / 2 + 0.05, 0, H, 0.1, [{ c: 0.4, w: 0.7, h: 0.55, sill: 1.2 }]);
    wallZ(wh, M.whitePaint, -Dw / 2, Dw / 2, W / 2 - 0.05, 0, H, 0.1, [{ c: 0.4, w: 0.7, h: 0.55, sill: 1.2 }]);
    box(wh, W + 0.4, 0.12, Dw + 0.4, M.rust, 0, H + 0.06, 0);
    box(wh, 1.2, 1.0, 0.5, M.rust, 0, 0.5, Dw / 2 - 0.5);                         // helm console
    // mast and boom, the stern gallows and net drum
    const mz = L * 0.8 - L / 2, my = hull.deckY(0.8);
    strut(g, V(0, my, mz), V(0, my + 8, mz), 0.13, M.rust, 8);
    strut(g, V(-1.3, my + 6, mz), V(1.3, my + 6, mz), 0.06, M.rust, 6);
    strut(g, V(0, my + 1.5, mz), V(0, my + 3.2, mz - 7), 0.08, M.rust, 6);
    const sz = 1.2 - L / 2, sy = hull.deckY(0.05);
    for (const s of [-1, 1]) strut(g, V(s * 1.4, sy, sz), V(s * 1.0, sy + 3.6, sz - 0.3), 0.1, M.rust, 6);
    strut(g, V(-1.1, sy + 3.6, sz - 0.3), V(1.1, sy + 3.6, sz - 0.3), 0.1, M.rust, 6);
    const drum = cyl(g, 0.55, 0.55, 2.0, M.rust, 0, sy + 0.8, sz + 3, 14, 0, 0, Math.PI / 2); void drum;
    // a boarding plank from the low side down into the mud
    box(g, 0.55, 0.08, 5.0, M.timber, -B * 0.98, hull.deckY(0.45) - 1.2, 0.6, Math.PI / 2, -0.5, 0);
    bake(g);
    // name boards on the bows
    for (const s of [-1, 1]) {
      const n = textPlane('KAIMANA MARU', 3.2, 0.5);
      n.position.set(s * (hull.halfBeam(0.86) + 0.04), hull.deckY(0.86) - 0.2, L * 0.86 - L / 2);
      n.rotation.y = s * (Math.PI / 2 - 0.12);
      g.add(n);
    }
    // aground: bow up on the mud, rolled onto her port side
    const x = p.x, z = p.z, rot = Math.atan2(-602 - x, 324 - z) + Math.PI / 2;  // broadside to the village
    g.rotation.order = 'YXZ';
    // keel buried in the silt from stem to stern (the raked bow keel sits 1.4 m above the midships keel)
    g.position.set(x, heightAt(x, z) - 1.7, z);
    g.rotation.set(-0.02, rot, 0.2);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    G.scene.add(g);
    G.collision.addMesh(g, { walkable: true, solid: true });
    // stores in the wheelhouse, the log on the console
    g.updateMatrixWorld(true);
    const whw = wh.getWorldPosition(new THREE.Vector3());
    I.addCrate(V(whw.x, whw.y + 0.02, whw.z), rot, [['ammo_pistol', 24], ['canned_food', 2], ['medkit', 1]], { label: 'Search the wheelhouse locker' });
    const con = new THREE.Vector3(0, 1.02, Dw / 2 - 0.5); wh.localToWorld(con);
    I.addNote(con, ...NOTES.trawler);
    this.S.campCenters.push({ x, z, r: 20 });
  }

  // Lofted steel hull: stations from stern (s=0, transom) to bow (s=1, stem). Returns hull, deck and transom.
  loftHull(L, B, D) {
    const M = this.M;
    const NS = 28, NP = 18;
    const half = (s) => B * (s < 0.7 ? 0.78 + 0.22 * Math.sin(Math.min(1, s / 0.55) * Math.PI / 2) : Math.max(0, Math.cos(Math.min(1, (s - 0.7) / 0.3) * Math.PI / 2)) ** 0.8);
    const sheer = (s) => D + 0.9 * Math.pow(s, 2.2) + 0.3 * (1 - s) ** 3;
    const keel = (s) => 0.0 + 1.4 * Math.pow(Math.max(0, s - 0.75) / 0.25, 2) + 0.5 * Math.pow(Math.max(0, 0.15 - s) / 0.15, 2);
    const vee = (s) => 0.45 + 0.9 * Math.max(0, s - 0.55);                     // section exponent: U midships, V forward
    const pos = [], uv = [], col = [], idx = [];
    for (let i = 0; i <= NS; i++) {
      const s = i / NS, z = s * L - L / 2, b = Math.max(0.02, half(s)), top = sheer(s), bot = keel(s);
      let arc = 0, prev = null;
      for (let j = 0; j <= NP; j++) {
        const phi = (j / NP) * Math.PI;                                           // 0 = starboard rail, pi = port rail
        const c = Math.cos(phi), sn = Math.sin(phi);
        const x = b * Math.sign(c) * Math.pow(Math.abs(c), vee(s));
        const y = top - (top - bot) * Math.pow(sn, 0.5 + 0.4 * (1 - vee(s)));
        if (prev) arc += Math.hypot(x - prev[0], y - prev[1]);
        prev = [x, y];
        pos.push(x, y, z); uv.push(z / 3, arc / 3);
        const below = y < 1.5 ? 1 : 0;                                            // antifouling red below the boot-top
        col.push(below ? 0.55 : 0.2, below ? 0.17 : 0.32, below ? 0.12 : 0.45);
      }
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < NP; j++) {
      const a = i * (NP + 1) + j, b = a + NP + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    const hullMat = M.hull.clone(); hullMat.vertexColors = true; hullMat.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geo, hullMat); mesh.userData.keep = true;
    // transom: fan at s = 0
    const tp = [0, (sheer(0) + keel(0)) / 2, -L / 2];
    const tgeo = new THREE.BufferGeometry(), tpos = [...tp], tidx = [];
    for (let j = 0; j <= NP; j++) tpos.push(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]);
    for (let j = 1; j <= NP; j++) tidx.push(0, j + 1, j);
    tgeo.setAttribute('position', new THREE.Float32BufferAttribute(tpos, 3)); tgeo.setIndex(tidx); tgeo.computeVertexNormals();
    const tuv = []; for (let k = 0; k < tpos.length / 3; k++) tuv.push(tpos[k * 3] / 3, tpos[k * 3 + 1] / 3); tgeo.setAttribute('uv', new THREE.Float32BufferAttribute(tuv, 2));
    const transom = new THREE.Mesh(tgeo, M.rust); transom.material = M.rust.clone(); transom.material.side = THREE.DoubleSide; transom.userData.keep = true;
    // deck: a strip 0.5 m under the rail
    const dpos = [], didx = [], duv = [];
    const deckY = (s) => sheer(s) - 0.55 - 0.15 * Math.pow(s, 2);
    for (let i = 0; i <= NS; i++) {
      const s = Math.min(i / NS, 0.97), z = s * L - L / 2, b = half(s) * 0.93;
      dpos.push(-b, deckY(s), z, b, deckY(s), z); duv.push(-b / 1.2, z / 1.2, b / 1.2, z / 1.2);
    }
    for (let i = 0; i < NS; i++) { const a = i * 2; didx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const dgeo = new THREE.BufferGeometry();
    dgeo.setAttribute('position', new THREE.Float32BufferAttribute(dpos, 3)); dgeo.setAttribute('uv', new THREE.Float32BufferAttribute(duv, 2));
    dgeo.setIndex(didx); dgeo.computeVertexNormals();
    const deck = new THREE.Mesh(dgeo, M.timber); deck.userData.keep = true;
    return { mesh, deck, transom, deckY: (s) => deckY(s), halfBeam: (s, f = 1) => half(s) * f };
  }

  // ================================================================== Motu Iti
  motu() {
    const S = this.S, G = this.G, I = G.interact, M = this.M;
    const mx = MOTU.x, mz = MOTU.z;
    S.campCenters.push({ x: mx, z: mz, r: 30 });
    // the castaway airmen's camp: a lean-to, a fire ring, a signal pole
    const lx = mx - 2, lz = mz + 6, lr = MOTU.rot + Math.PI;
    const lean = new THREE.Group();
    for (const x of [-1.4, 1.4]) { strut(lean, V(x, 0, 1.1), V(x, 1.9, -0.1), 0.06, M.timberDark); strut(lean, V(x, 0, -1.0), V(x, 1.9, -0.1), 0.06, M.timberDark); }
    strut(lean, V(-1.6, 1.9, -0.1), V(1.6, 1.9, -0.1), 0.05, M.timberDark);
    box(lean, 3.4, 0.1, 2.4, M.thatch, 0, 1.0, 0.5, 0, -0.9, 0);
    this.put(lean, lx, lz, lr);
    { const pit = cloneAsset('cc0/stone_fire_pit'); if (pit) S.place(pit, mx + 2, mz + 9, 0.3, { collide: false }); }
    const pole = new THREE.Group(); strut(pole, V(0, -0.3, 0), V(0.3, 6, 0), 0.07, M.timberDark);
    const rag = box(pole, 0.05, 0.6, 0.9, M.sack, 0.3, 5.5, 0.45); rag.userData.noCollide = true;
    this.put(pole, mx + 5, mz - 8, 0);
    this.put(this.canoe(), mx - 9, mz + 14, 0.4, { collide: false, y: heightAt(mx - 9, mz + 14) + 0.05 });
    // an empty ration tin and a bottle on the sand
    I.spawnPickup('bottled_water', 1, V(lx + 0.6, heightAt(lx + 0.6, lz) + 0.1, lz));
  }

  // PBY-5A Catalina flying boat, down in three metres of water beside the motu since 1943.
  catalina() {
    const S = this.S, G = this.G, I = G.interact, M = this.M;
    const x = 838, z = 292;
    const g = new THREE.Group();
    const L = 19.5;
    // hull: lofted boat body, deep V forward of the step, tapering up to the tail
    const NS = 30, NP = 16, pos = [], uv = [], idx = [];
    const width = (s) => 1.5 * Math.pow(Math.sin(Math.min(1, s / 0.2) * Math.PI / 2), 0.7) * (s > 0.55 ? 1 - 0.78 * ((s - 0.55) / 0.45) ** 1.2 : 1);
    const topY = (s) => 3.7 - 0.4 * (1 - Math.min(1, s / 0.15)) ** 2 + 0.6 * Math.max(0, s - 0.7) / 0.3;
    const botY = (s) => (s < 0.5 ? 0.3 * (1 - s / 0.5) ** 3 : 0.15 + 2.6 * ((s - 0.5) / 0.5) ** 1.3);
    for (let i = 0; i <= NS; i++) {
      const s = i / NS, zz = s * L - L / 2, w = Math.max(0.05, width(s)), t = topY(s), b = botY(s);
      const mid = b + (t - b) * 0.55;
      let arc = 0, prev = null;
      for (let j = 0; j <= NP; j++) {
        const a = (j / NP) * Math.PI * 2;                                        // full ring
        const c = Math.cos(a), sn = Math.sin(a);
        let xx = w * Math.sign(c) * Math.pow(Math.abs(c), 0.7), yy;
        if (sn >= 0) yy = mid + (t - mid) * Math.pow(sn, 0.8);                    // rounded top
        else yy = mid + (mid - b) * sn * (1 - 0.35 * Math.abs(c)) - 0.15 * (1 - Math.abs(c)) * (s < 0.5 ? 1 : 0); // V bottom
        if (prev) arc += Math.hypot(xx - prev[0], yy - prev[1]);
        prev = [xx, yy];
        pos.push(xx, yy, zz); uv.push(zz / 4, arc / 4);
      }
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < NP; j++) { const a = i * (NP + 1) + j, b = a + NP + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    hg.setIndex(idx); hg.computeVertexNormals();
    const hull = new THREE.Mesh(hg, M.navy); g.add(hull);
    // pylon and parasol wing (centre section + tapered outer panels)
    const wy = 6.0, wz = -1.2;
    box(g, 0.9, 2.4, 3.6, M.navy, 0, 4.7, wz);
    box(g, 9.5, 0.55, 4.6, M.navy, 0, wy, wz);
    for (const s of [-1, 1]) {
      const panel = new THREE.Mesh(boxMetres(11.4, 0.5, 4.4), M.navy);
      const pg = panel.geometry, p = pg.attributes.position;
      for (let i = 0; i < p.count; i++) { const t = (p.getX(i) + 5.7) / 11.4; p.setZ(i, p.getZ(i) * (1 - 0.45 * t) - 0.25 * t); p.setY(i, p.getY(i) * (1 - 0.4 * t)); }
      pg.computeVertexNormals();
      panel.position.set(s * (4.75 + 5.7), wy + 0.25, wz); panel.scale.x = s; g.add(panel);
      // struts from hull to wing
      strut(g, V(s * 0.9, 3.4, wz + 0.6), V(s * 5.2, wy - 0.25, wz + 0.4), 0.09, M.navy);
      strut(g, V(s * 0.9, 3.4, wz - 0.9), V(s * 5.2, wy - 0.25, wz - 0.9), 0.09, M.navy);
      // engine nacelle and a three-blade prop (the port one bent)
      const nx = s * 3.7;
      cyl(g, 0.75, 0.62, 3.4, M.navy, nx, wy - 0.15, wz - 0.6, 14, Math.PI / 2);
      const spin = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.rust); spin.rotation.x = -Math.PI / 2; spin.position.set(nx, wy - 0.15, wz - 2.3); g.add(spin);
      for (let k = 0; k < 3; k++) {
        const a = k * 2.094 + (s > 0 ? 0.4 : 1.1);
        box(g, 0.24, 2.0, 0.05, M.rust, nx + Math.cos(a) * 1.05, wy - 0.15 + Math.sin(a) * 1.05, wz - 2.45, 0, s < 0 && k === 1 ? 0.6 : 0.1, a - Math.PI / 2);
      }
    }
    // tail: fin and tailplane
    const fin = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(3.4, 0), new THREE.Vector2(3.0, 4.2), new THREE.Vector2(1.6, 4.3)]);
    const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.18, bevelEnabled: false });
    const finM = new THREE.Mesh(fg, M.navy); finM.rotation.y = Math.PI / 2; finM.position.set(-0.09, topY(0.92) - 0.1, L / 2 - 0.4); g.add(finM);
    box(g, 7.4, 0.2, 2.2, M.navy, 0, topY(0.9) + 2.2, L / 2 - 2.0);
    // the starboard wingtip float, still on its strut; the port one torn off and lying in the shallows
    strut(g, V(13.5, wy - 0.2, wz), V(13.5, wy - 2.2, wz), 0.07, M.navy);
    const flt = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), M.navy); flt.scale.set(0.45, 0.4, 1.4); flt.position.set(13.5, wy - 2.5, wz); g.add(flt);
    // waist blister (the flare locker)
    const blister = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 10, 0, Math.PI), M.glassDark); blister.position.set(-1.1, 2.6, 3.2); blister.rotation.y = -Math.PI / 2; g.add(blister);
    bake(g);
    // pose: hull sitting on the sand in ~3 m of water, nose down, rolled so the port wingtip dips into the sea
    const by = heightAt(x, z);
    g.rotation.order = 'YXZ';
    g.position.set(x, by - 0.05, z);
    g.rotation.set(-0.04, 1.9, 0.2);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    G.scene.add(g);
    G.collision.addMesh(g, { walkable: true, solid: true });
    // the lost float
    const lf = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), M.navy); lf.scale.set(0.45, 0.4, 1.4);
    S.place(lf, x + 16, z + 9, 0.8, { y: heightAt(x + 16, z + 9) + 0.2, collide: false });
    lf.rotation.z = 1.2;
    // the flare locker in the waist blister: loot, and the logbook on the wing root
    g.updateMatrixWorld(true);
    const bl = new THREE.Vector3(0, 3.72, 3.6); g.localToWorld(bl);
    I.addCrate(bl, 1.9, [['medkit', 1], ['ammo_pistol', 18], ['bottled_water', 2]], { label: 'Open the flare locker' });
    const lg = new THREE.Vector3(1.6, 6.29, -1.2); g.localToWorld(lg);
    I.addNote(lg, ...NOTES.catalina);
    S.campCenters.push({ x, z, r: 16 });
  }

  update(dt, time) {
    // the mast beacon blinks once every 1.5 s
    const on = (time % 1.5) < 0.18;
    for (const b of this.beacons) b.visible = on;
    // mangrove roots only near the camera (from the air the canopy hides them)
    const cam = this.G.camera?.position;
    if (cam && this.rootMeshes) for (const m of this.rootMeshes) {
      const c = m.boundingSphere.center;
      m.visible = Math.hypot(c.x - cam.x, c.z - cam.z) - m.boundingSphere.radius < 260;
    }
  }
}
