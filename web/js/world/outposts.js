// The places on the new land: the Old Copra Estate, Radio Ridge, the Stilt Village, the wreck of the
// Kaimana Maru and Motu Iti with its wartime flying boat. Everything is built from code (no downloads):
// boxes, lathes and lofted hulls dressed in the painted surfaces from materials.js, then merged per
// material so each building costs a handful of draw calls.
import * as THREE from 'three';
import { heightAt, MOTU } from './heightfield.js';
import { mangroveTrees } from './regions.js';
import { surface, boxMetres } from './materials.js';
import { photo } from './surfaces.js';
import { box, cylGeo, cyl, strut, strutMatrix, wall, wallZ, hipRoof, instanced, bake, textPlane } from './build.js';
import { sandbags, soft, rope, ropeCoil, lobsterPot, buoyBall, netHeap, MAT } from './props.js';

const ball = (parent, r, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), mat); m.position.set(x, y, z); parent.add(m); return m; };
import { mulberry32 } from '../util/noise.js';
import { cloneAsset } from '../assets.js';
import { POIS } from '../data.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const poi = (id) => POIS.find((p) => p.id === id);
const _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);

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
    const C = (r, g, b) => new THREE.Color().setRGB(r, g, b);
    this.M = {
      boards: photo('painted', { color: C(1.35, 1.36, 1.3), wrap: true, vary: 0.14, normal: 1.2, turn: Math.PI / 2 }),
      timber: photo('wood', { color: C(1.2, 1.05, 0.9), wrap: true, vary: 0.34 }),
      timberDark: photo('wood', { color: C(0.72, 0.62, 0.52), wrap: true, vary: 0.26 }),
      deckPlain: photo('deck', { color: C(1.4, 1.35, 1.25), turn: Math.PI / 2 }),
      concrete: photo('concrete', { color: C(1.05, 1.02, 0.95), fade: 1.3 }),
      rust: photo('rust', { metal: 0.35 }),
      tin: photo('tin', { metal: 0.4, side: DS }),
      tinRust: photo('tinrust', { color: C(1.5, 1.45, 1.4), metal: 0.3, side: DS }),
      tinRoof: photo('tin', { color: C(1.05, 0.92, 0.82), metal: 0.35, side: DS, fade: 1.5 }),
      thatch: photo('thatch', { color: C(1.75, 1.45, 1.05), side: DS, normal: 1.3, fade: 1.2 }),
      weave: photo('bamboo', { color: C(1.15, 1.08, 0.95), side: DS, normal: 1.3 }),
      greenPaint: photo('green', { color: C(1.15, 1.15, 1.1), metal: 0.2 }),
      whitePaint: photo('hull', { metal: 0.15 }),
      hull: photo('hull', { metal: 0.2, side: DS }),
      navy: surface('navy', { repeat: [1 / 4, 1 / 4], metal: 0.3, side: DS }),
      hidden: (() => { const m = new THREE.MeshBasicMaterial(); m.visible = false; return m; })(),
      mastPaint: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.3 }),
      cable: new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.5, metalness: 0.6 }),
      glassDark: new THREE.MeshStandardMaterial({ color: 0x0d1012, roughness: 0.15, metalness: 0.4 }),
      copra: new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.95 }),
      sack: photo('burlap', { color: C(1.1, 1.02, 0.88), normal: 1.4 }),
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
      const s = new THREE.Group(); this.sack(s, 0, 0, 0, this.rand() * 0.3);
      S.place(s, x, z, this.rand() * 6, { collide: false, y: heightAt(x, z) });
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
    this.planks(g, W, D + VER, F, 0, VER / 2, 0.05);                                 // floor + veranda deck
    const frame = (c, sill, w, h, z, ry = 0, x = 0) => {                            // casing, sill and a broken sash
      const f = new THREE.Group(); f.position.set(ry ? x : c, F + sill + h / 2, ry ? c : z); f.rotation.y = ry; g.add(f);
      for (const s of [-1, 1]) { box(f, 0.1, h + 0.2, 0.2, M.timber, s * (w / 2 + 0.03), 0, 0); }
      box(f, w + 0.34, 0.1, 0.22, M.timber, 0, h / 2 + 0.05, 0); if (sill > 0) { box(f, w + 0.4, 0.06, 0.3, M.timber, 0, -h / 2 - 0.02, 0); box(f, 0.045, h, 0.05, M.timberDark, 0, 0, 0); box(f, w, 0.045, 0.05, M.timberDark, 0, h * 0.12, 0); }
      f.traverse((o) => { o.userData.noCollide = true; });
    };
    for (const c of [-3, 2.5]) frame(c, 0.9, 1.4, 1.3, -D / 2 + T / 2);
    for (const c of [-3.6, 3.6]) frame(c, 0.8, 1.4, 1.4, D / 2 - T / 2);
    frame(0, 0, 1.2, 2.2, D / 2 - T / 2); frame(0, 0.9, 1.4, 1.3, 0, Math.PI / 2, -W / 2 + T / 2); frame(-1.5, 0.9, 1.4, 1.3, 0, Math.PI / 2, W / 2 - T / 2);
    for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) box(g, 0.2, H, 0.2, M.timber, x, F + H / 2, z).userData.noCollide = true;   // corner boards
    for (let i = 0; i < 17; i++) { const x = -W / 2 - 0.4 + i * (W + 0.8) / 16; for (const z of [D / 2 + VER + 0.5, -D / 2 - 0.5]) box(g, 0.07, 0.1, 0.9, M.timberDark, x, F + H - 0.04, z).userData.noCollide = true; }   // rafter tails
    for (const x of [-W / 2 - 0.5, W / 2 + 0.5]) box(g, 0.05, 0.2, D + VER + 1.1, M.boards, x, F + H - 0.02, VER / 2).userData.noCollide = true;
    for (const z of [D / 2 + VER + 0.52, -D / 2 - 0.52]) box(g, W + 1.1, 0.2, 0.05, M.boards, 0, F + H - 0.02, z).userData.noCollide = true;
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
    for (const [a, b] of [[-W / 2 + 0.2, -0.9], [0.9, W / 2 - 0.2]]) {
      box(g, b - a, 0.07, 0.11, M.timber, (a + b) / 2, F + 0.9, D / 2 + VER - 0.2); box(g, b - a, 0.06, 0.06, M.timberDark, (a + b) / 2, F + 0.14, D / 2 + VER - 0.2);
      for (let x = a + 0.12; x < b; x += 0.155) if (this.rand() > 0.1) box(g, 0.035, 0.74, 0.035, M.boards, x, F + 0.52, D / 2 + VER - 0.2, 0, 0, this.rand() > 0.93 ? 0.16 : 0).userData.noCollide = true;   // balusters, a few gone
    }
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
    for (const s of [-1, 1]) {
      box(g, L + 0.8, 0.05, Wd / 2 + 0.8, M.hidden, 0, H + 0.9, s * (Wd / 4 + 0.3), 0, s * 0.32, 0);
      for (let i = 0; i < 17; i++) box(g, 0.92 + this.rand() * 0.05, 0.02, Wd / 2 + 0.75 + this.rand() * 0.2, i === 5 ? M.tin : M.tinRust, -L / 2 - 0.05 + i * 0.885, H + 0.93 + (i % 2) * 0.012, s * (Wd / 4 + 0.3), (this.rand() - 0.5) * 0.03, s * (0.32 + (this.rand() - 0.5) * 0.02), 0).userData.noCollide = true;
      for (let i = 0; i <= 8; i++) box(g, 0.07, 0.12, Wd / 2 + 0.7, M.timberDark, -L / 2 + i * L / 8, H + 0.8, s * (Wd / 4 + 0.28), 0, s * 0.32, 0).userData.noCollide = true;
      box(g, L + 0.4, 0.14, 0.1, M.timberDark, 0, H + 0.42, s * Wd / 2);
    }
    box(g, L + 0.8, 0.12, 0.2, M.rust, 0, H + 1.33, 0);
    // two slatted racks heaped with copra
    const chunk = new THREE.DodecahedronGeometry(0.12, 0);
    for (const s of [-1, 1]) {
      box(g, L - 0.6, 0.08, 1.7, M.hidden, 0, 0.92, s * 1.25);
      for (let i = 0; i < 9; i++) box(g, L - 0.6, 0.03, 0.12, M.timber, 0, 0.945, s * 1.25 - 0.78 + i * 0.195).userData.noCollide = true;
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

  // a filled copra sack lying on its side, tied at the neck
  sack(g, x, y, z, ry = 0) {
    const geo = new THREE.SphereGeometry(1, 14, 10), P = geo.attributes.position, uv = geo.attributes.uv, k = this.rand() * 6;
    geo.rotateZ(Math.PI / 2);
    for (let i = 0; i < P.count; i++) {
      const u = P.getX(i), se = (t, e) => Math.sign(t) * Math.abs(t) ** e;
      const neck = u > 0.86 ? 1 - (u - 0.86) * 5.2 : 1, X = se(u, 0.7) * 0.5, Y = se(P.getY(i), 0.8) * 0.2 * neck, Z = se(P.getZ(i), 0.75) * 0.3 * neck;
      P.setXYZ(i, X, 0.18 + Y + Math.sin(X * 14 + k) * 0.012 + Math.cos(Z * 17 + k) * 0.01, Z + Math.sin(X * 9 + k) * 0.015); uv.setXY(i, X, Z + Y);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, this.M.sack); m.position.set(x, y, z); m.rotation.y = ry; m.userData.noCollide = true; g.add(m);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.13, 8, 1, true), this.M.sack); ear.rotation.z = Math.PI / 2; ear.position.set(x + Math.cos(ry) * 0.52, y + 0.18, z - Math.sin(ry) * 0.52); ear.rotation.y = ry; ear.userData.noCollide = true; g.add(ear);
  }

  // 1950s flatbed truck, rusted out and sunk on flat tyres. +x is forward.
  truck() {
    const M = this.M, g = new THREE.Group(), DS = THREE.DoubleSide, q = (m) => { m.userData.noCollide = true; return m; };
    const paint = M.greenPaint;
    // hidden collision hull
    box(g, 5.8, 0.5, 1.7, M.hidden, 0, 0.8, 0); box(g, 1.7, 1.5, 1.95, M.hidden, 1.05, 1.75, 0); box(g, 1.6, 0.8, 1.5, M.hidden, 2.7, 1.3, 0); box(g, 3.3, 0.6, 2.2, M.hidden, -1.5, 1.35, 0);
    // chassis rails, axles, springs, tank, drive shaft
    for (const s of [-1, 1]) { q(box(g, 5.9, 0.17, 0.09, M.rust, 0, 0.72, s * 0.42)); for (const x of [2.55, -1.55]) q(box(g, 1.1, 0.05, 0.08, M.rust, x, 0.56, s * 0.6, 0, 0, 0)); }
    for (const x of [2.55, -1.55]) q(cyl(g, 0.07, 0.07, 1.9, M.rust, x, 0.43, 0, 8, Math.PI / 2));
    q(strut(g, V(2.0, 0.68, 0), V(-1.55, 0.45, 0), 0.05, M.rust, 8)); q(cyl(g, 0.24, 0.24, 0.8, M.rust, 0.2, 0.62, 0.72, 16, 0, 0, Math.PI / 2));
    // loft helper: a skin over cross-sections [x, halfWidth, y0, y1, corner radius]
    const loft = (secs, mat) => {
      const N = 22, pos = [], uv = [], idx = [];
      for (const [x, hw, y0, y1, r] of secs) for (let i = 0; i <= N; i++) {      // left sill, over the top, down to the right sill
        const per = [[-hw, y0], [-hw, y1 - r]], arc = 6; for (let k = 1; k <= arc; k++) { const a = Math.PI - k / arc * Math.PI / 2; per.push([-hw + r + Math.cos(a) * r, y1 - r + Math.sin(a) * r]); }
        const full = per.concat(per.slice().reverse().map(([z, y]) => [-z, y])); const L = [0]; for (let k = 1; k < full.length; k++) L.push(L[k - 1] + Math.hypot(full[k][0] - full[k - 1][0], full[k][1] - full[k - 1][1]));
        const d = i / N * L[L.length - 1]; let k = 1; while (k < L.length - 1 && L[k] < d) k++; const t = (d - L[k - 1]) / Math.max(1e-6, L[k] - L[k - 1]);
        pos.push(x, full[k - 1][1] + (full[k][1] - full[k - 1][1]) * t, full[k - 1][0] + (full[k][0] - full[k - 1][0]) * t); uv.push(d, x);
      }
      for (let j = 0; j < secs.length - 1; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + N + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
      g.add(q(new THREE.Mesh(geo, mat)));
    };
    const skin = M.greenSkin ||= photo('green', { color: new THREE.Color().setRGB(1.2, 1.2, 1.12), metal: 0.2, side: DS });
    loft([[1.92, 0.78, 0.92, 1.72, 0.26], [2.4, 0.74, 0.92, 1.7, 0.28], [2.95, 0.66, 0.92, 1.63, 0.3], [3.3, 0.55, 0.92, 1.5, 0.3], [3.42, 0.46, 0.94, 1.38, 0.26]], skin);      // bonnet
    loft([[0.22, 0.94, 2.3, 2.62, 0.2], [0.3, 0.97, 2.28, 2.7, 0.24], [1.1, 0.97, 2.28, 2.74, 0.26], [1.6, 0.95, 2.28, 2.68, 0.24], [1.74, 0.9, 2.28, 2.52, 0.2]], skin);          // roof
    loft([[0.2, 0.96, 0.9, 1.8, 0.03], [1.94, 0.94, 0.9, 1.8, 0.05]], skin);                                                                                          // lower cab
    q(box(g, 0.05, 1.75, 1.86, skin, 0.22, 1.72, 0)); q(box(g, 0.02, 0.42, 1.1, M.glassDark, 0.19, 2.08, 0));                                                          // back wall, window
    for (const s of [-1, 1]) {
      q(strut(g, V(1.98, 1.78, s * 0.86), V(1.68, 2.42, s * 0.84), 0.035, skin, 6)); q(strut(g, V(0.3, 1.78, s * 0.92), V(0.3, 2.42, s * 0.92), 0.05, skin, 6));       // pillars
      for (const x of [0.36, 1.78]) q(box(g, 0.012, 0.86, 0.012, M.cable, x, 1.34, s * 0.965));                                                                        // door seams
      q(box(g, 1.42, 0.012, 0.012, M.cable, 1.07, 0.93, s * 0.965)); q(box(g, 0.15, 0.03, 0.05, M.rust, 0.55, 1.55, s * 0.985));                                         // handle
      q(box(g, 1.65, 0.05, 0.3, M.rust, 1.05, 0.62, s * 0.98));                                                                                                       // running board
      // wings: a flattened arch over each front wheel
      const arch = new THREE.TorusGeometry(0.6, 0.2, 8, 20, Math.PI * 1.02), uv = arch.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.9, uv.getY(i) * 1.25);
      const f = new THREE.Mesh(arch, skin); f.position.set(2.58, 0.46, s * 0.86); f.scale.set(1.06, 1, 1.3); g.add(q(f));
      // headlamps
      q(cyl(g, 0.15, 0.1, 0.2, M.rust, 3.3, 1.18, s * 0.68, 16, 0, 0, -Math.PI / 2)); { const lens = new THREE.Mesh(M.lensGeo ||= new THREE.SphereGeometry(0.235, 18, 8, 0, Math.PI * 2, 0, 0.6), M.lens ||= new THREE.MeshStandardMaterial({ color: 0xb9c0b4, roughness: 0.16, metalness: 0.55, envMapIntensity: 1.3 })); lens.rotation.z = -Math.PI / 2; lens.position.set(3.23, 1.18, s * 0.68); g.add(q(lens));
        const ring = new THREE.Mesh(M.ringGeo ||= new THREE.TorusGeometry(0.138, 0.016, 7, 22), MAT.chrome); ring.rotation.y = Math.PI / 2; ring.position.set(3.42, 1.18, s * 0.68); g.add(q(ring)); }
      q(strut(g, V(1.86, 1.95, s * 0.95), V(1.96, 2.08, s * 1.22), 0.012, M.rust, 5)); q(cyl(g, 0.085, 0.085, 0.02, M.rust, 1.96, 2.12, s * 1.24, 14, 0, 0, Math.PI / 2));   // mirrors
    }
    q(box(g, 0.06, 0.62, 1.12, M.cable, 3.36, 1.16, 0)); q(box(g, 0.1, 0.07, 1.16, skin, 3.4, 1.45, 0)); for (const s of [-1, 1]) q(box(g, 0.1, 0.56, 0.07, skin, 3.4, 1.17, s * 0.54));   // radiator and its surround
    for (let i = 0; i < 9; i++) q(box(g, 0.05, 0.045, 1.0 - Math.abs(i - 4) * 0.03, i % 3 === 1 ? M.rust : MAT.chrome, 3.43, 0.98 + i * 0.05, 0));                         // grille bars
    q(box(g, 0.07, 0.16, 1.96, M.rust, 3.62, 0.72, 0, 0, 0, 0.06)); for (const s of [-1, 1]) q(box(g, 0.35, 0.06, 0.07, M.rust, 3.46, 0.72, s * 0.42));                       // bumper
    q(box(g, 0.02, 0.13, 0.36, M.whitePaint, 3.67, 0.72, 0.3));
    q(soft(g, 0.5, 0.16, 1.5, MAT.cloth(0x4a3626), 0.72, 1.22, 0, 0, 0.06)); q(soft(g, 0.14, 0.6, 1.5, MAT.cloth(0x4a3626), 0.42, 1.55, 0, 0, 0.05, 0, 0.12));               // bench seat
    { const w = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.013, 6, 24), M.cable); w.position.set(1.42, 1.72, -0.42); w.rotation.set(0, Math.PI / 2, 0); w.rotation.z = 0.4; g.add(q(w)); q(strut(g, V(1.42, 1.72, -0.42), V(1.8, 1.45, -0.42), 0.02, M.cable, 6)); }
    // flatbed: cross boards, stake sides, a headboard; two side boards are missing
    for (let i = 0; i < 17; i++) if (i !== 6) q(box(g, 0.182, 0.04, 2.2, M.timber, -3.05 + i * 0.195, 1.12, 0, (this.rand() - 0.5) * 0.02));
    for (const s of [-1, 1]) { q(box(g, 3.35, 0.12, 0.07, M.timberDark, -1.5, 1.05, s * 0.6)); for (let i = 0; i < 5; i++) q(box(g, 0.06, 0.62, 0.05, M.timberDark, -3.0 + i * 0.75, 1.42, s * 1.1)); for (let k = 0; k < 3; k++) if (!(k === 1 && s > 0)) q(box(g, 3.2 - (k === 2 && s < 0 ? 1.3 : 0), 0.13, 0.025, M.timber, -1.5 - (k === 2 && s < 0 ? 0.6 : 0), 1.24 + k * 0.17, s * 1.075, 0, 0, k === 2 ? 0.02 : 0)); }
    for (let k = 0; k < 6; k++) q(box(g, 0.03, 0.12, 2.1, M.timber, 0.12, 1.24 + k * 0.145, 0)); for (const z of [-0.95, 0, 0.95]) q(box(g, 0.06, 1.0, 0.06, M.timberDark, 0.07, 1.6, z));
    // wheels: scanned-looking tyres from a lathe, sunk flat, rusted discs
    const tp = [[0.24, -0.12], [0.38, -0.14], [0.455, -0.115], [0.48, -0.06], [0.47, -0.02], [0.485, 0], [0.47, 0.02], [0.48, 0.06], [0.455, 0.115], [0.38, 0.14], [0.24, 0.12]].map(([r, y]) => new THREE.Vector2(r, y));
    const dp = [[0.0, 0.05], [0.07, 0.05], [0.075, 0.02], [0.13, 0.015], [0.18, -0.03], [0.235, -0.03], [0.25, 0.08]].map(([r, y]) => new THREE.Vector2(r, y));
    const ty = new THREE.LatheGeometry(tp, 26), di = new THREE.LatheGeometry(dp, 20);
    const disc = M.disc ||= photo('rust', { metal: 0.3, side: DS });
    for (const [x, s, w] of [[2.58, 1, 0.86], [2.58, -1, 0.86], [-1.55, 1, 0.92], [-1.55, -1, 0.92], [-1.55, 1, 0.62], [-1.55, -1, 0.62]]) {
      const h = new THREE.Group(); h.position.set(x, 0.43, s * w); h.rotation.set(s * Math.PI / 2, 0, 0); g.add(h);
      const t = new THREE.Mesh(ty, M.rubber); t.scale.set(1.03, 1.12, 0.93); h.add(q(t)); h.add(q(new THREE.Mesh(di, disc)));
      for (let k = 0; k < 5; k++) q(cyl(h, 0.014, 0.014, 0.03, M.rust, Math.cos(k * 1.257) * 0.1, 0.03, Math.sin(k * 1.257) * 0.1, 6));
    }
    // a load of rotten sacks still on the back
    for (let i = 0; i < 6; i++) this.sack(g, -0.75 - (i % 3) * 0.75, 1.14 + Math.floor(i / 5) * 0.3, (i % 2 - 0.5) * 0.85, (this.rand() - 0.5) * 0.5 + Math.PI / 2 * (i === 4 ? 1 : 0));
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
    { const pts = []; for (let k = 0; k <= 8; k++) { const a = -1.15 + k * 0.29; pts.push([1.6 + Math.sin(a) * 2.6, D / 2 + 0.6 + Math.cos(a) * 1.6]); } sandbags(g, pts, 5, () => 0, 4); }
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

  // Loose boards laid across a deck w x d whose top is at y: uneven widths and ends, gaps, the odd one replaced or
  // sprung. The player walks on one plain slab underneath, which is never drawn.
  planks(g, w, d, y, x = 0, z = 0, th = 0.045, mat = this.M.timber) {
    const slab = box(g, w, 0.14, d, this.M.hidden, x, y - 0.07, z); void slab;
    for (const s of [-0.42, 0, 0.42]) box(g, 0.09, 0.11, d, this.M.timberDark, x + s * w, y - th - 0.055, z).userData.noCollide = true;
    for (let v = -d / 2; v < d / 2 - 0.05;) {
      const bw = Math.min(0.14 + this.rand() * 0.08, d / 2 - v), r = this.rand();
      const b = box(g, w + (this.rand() - 0.35) * 0.14, th, bw - 0.012 - this.rand() * 0.012, r < 0.1 ? this.M.timberDark : mat, x + (this.rand() - 0.5) * 0.07, y - th / 2 - this.rand() * 0.008, z + v + bw / 2, (this.rand() - 0.5) * 0.012, r > 0.95 ? 0.05 : 0, (this.rand() - 0.5) * 0.008);
      b.userData.noCollide = true; v += bw;
    }
  }

  // Thatch laid in courses from the eave up, each with a ragged lower edge hanging over the one below.
  thatchSlope(parent, w, rise, half, s, courses = 7) {
    const len = Math.hypot(rise, half), nx = Math.round(w * 9);
    for (let k = 0; k < courses; k++) {
      const pos = [], uv = [], idx = [];
      const top = (k + 1.5) / courses, bot = k / courses - 0.02;
      for (let i = 0; i <= nx; i++) for (const e of [0, 1]) {
        const t = e ? Math.min(1, top) : bot - (this.rand() * 0.16 + (i % 2) * 0.05) / len;
        const lift = (e ? 0.02 : 0.13) + 0.02 * Math.sin(i * 0.9 + k * 2) + (k === 0 && !e ? -0.05 : 0);
        const u = (i / nx - 0.5) * w * (1 + (e ? 0 : (this.rand() - 0.5) * 0.02));
        pos.push(u, rise * t + lift, s * half * (1 - t) + s * lift * 0.4); uv.push(u + k * 0.37, t * len + k * 0.61);
      }
      for (let i = 0; i < nx; i++) { const a = i * 2; if (s > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, this.M.thatch); m.userData.noCollide = true; parent.add(m);
    }
  }

  // a timber deck at absolute height y on poles driven into the mud (gh(x,z) = ground under local x,z)
  deck(g, w, d, y, gh, oz = 0) {
    const M = this.M;
    this.planks(g, w, d, y, 0, oz);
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
    for (const s of [-1, 1]) { box(roof, W + 0.9, 0.12, len, M.thatch, 0, rise / 2 - 0.02, s * half / 2, 0, s * slope, 0); this.thatchSlope(roof, W + 1.1, rise, half + 0.12, s); }
    cyl(roof, 0.16, 0.16, W + 1.2, M.thatch, 0, rise + 0.03, 0, 9, 0, 0, Math.PI / 2).userData.noCollide = true;   // ridge roll, pinned with crossed sticks
    for (let k = -2; k <= 2; k++) for (const s of [-1, 1]) strut(roof, V(k * 1.1, rise + 0.32, s * 0.22), V(k * 1.1, rise - 0.35, -s * 0.55), 0.025, M.timberDark, 5).userData.noCollide = true;
    for (const x of [-W / 2 + 0.05, W / 2 - 0.05]) for (const z of [-D / 2 - 0.5 + 0.05, D / 2 - 0.5 - 0.05]) cyl(roof, 0.06, 0.07, H, M.timberDark, x, -H / 2, z, 7).userData.noCollide = true;
    for (const s of [-1, 1]) for (const h of [0.06, H - 0.05]) cyl(roof, 0.035, 0.035, W, M.timberDark, 0, h - H, s * (D / 2) - 0.5, 6, 0, 0, Math.PI / 2).userData.noCollide = true;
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
      this.planks(g, 1.6, len + 0.6, y, 0, 0, 0.07);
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
    const M = this.M, r = this.rand, q = (m) => { m.traverse((o) => { o.userData.noCollide = true; }); return m; };
    const wire = (a, b, sag = 0, rad = 0.012) => q(rope(g, a, b, sag, rad, M.cable));
    const at = (st) => st * L - L / 2, dy = (st) => hull.deckY(st), DS = THREE.DoubleSide;
    const scanAt = (name, parent, x, y, z, rx, ry, rz, k = 1) => { const o = cloneAsset('cc0/' + name); if (!o) return; o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.setScalar(k); o.traverse((c) => { c.userData.noCollide = true; if (c.isMesh) c.userData.keep = true; }); parent.add(o); };

    // --- hull fittings: cap rail, stanchions, rubbing strakes, freeing ports, portholes, tyres over the side
    for (const sd of [-1, 1]) {
      let prev = null, prevS = null, prevT = null;
      for (let i = 0; i <= 30; i++) {
        const st = Math.min(0.985, i / 30), y = hull.sheer(st), P = hull.side(st, y - 0.01, sd), A = V(P.x, y + 0.03, P.z), S1 = hull.side(st, y - 0.62, sd), S2 = hull.side(st, y - 1.5, sd);
        if (prev) { q(strut(g, prev, A, 0.055, M.rust, 7)); q(strut(g, prevS, S1, 0.06, M.rust, 6)); if (st < 0.8) q(strut(g, prevT, S2, 0.045, M.rust, 6)); }
        prev = A; prevS = S1; prevT = S2;
        if (i % 2 && st < 0.93) { const dk = dy(st); q(strut(g, V(P.x * 0.975, y, P.z), V(P.x * 0.91, dk, P.z), 0.028, M.rust, 5)); }                    // bulwark stanchions
        if (i % 4 === 2 && st < 0.8) { const F = hull.side(st, dy(st) + 0.08, sd), nrm = hull.out(st, dy(st) + 0.08, sd); const m = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.13), M.scupper ||= new THREE.MeshStandardMaterial({ color: 0x0b0a09, roughness: 1, side: DS })); m.position.copy(F).addScaledVector(nrm, 0.012); m.lookAt(m.position.clone().add(nrm)); g.add(q(m)); }
      }
      for (const st of [0.7, 0.755, 0.81]) {                                                                                                               // portholes to the fo'c'sle
        const y = hull.sheer(st) - 1.08, F = hull.side(st, y, sd), nrm = hull.out(st, y, sd), h = new THREE.Group(); h.position.copy(F).addScaledVector(nrm, 0.015); h.lookAt(h.position.clone().add(nrm)); g.add(h);
        h.add(q(new THREE.Mesh(M.portRing ||= new THREE.TorusGeometry(0.17, 0.032, 7, 20), M.rust))); h.add(q(new THREE.Mesh(M.portGlass ||= new THREE.CircleGeometry(0.165, 18), M.glassDark)));
        for (let k = 0; k < 6; k++) q(cyl(h, 0.012, 0.012, 0.03, M.rust, Math.cos(k * 1.047) * 0.205, Math.sin(k * 1.047) * 0.205, 0.006, 5, Math.PI / 2));
      }
      for (const st of [0.16, 0.34, 0.5, 0.63]) {
        const y = hull.sheer(st), F = hull.side(st, y - 0.95, sd), nrm = hull.out(st, y - 0.95, sd), ry = Math.atan2(nrm.x, nrm.z), R0 = hull.side(st, y, sd);
        wire(V(R0.x, y, R0.z), V(F.x + nrm.x * 0.12, y - 0.68, F.z), 0, 0.014); if (r() < 0.8) { const t = q(new THREE.Mesh(M.tyreGeo ||= new THREE.TorusGeometry(0.27, 0.11, 9, 20), M.rubber)); t.position.set(F.x + nrm.x * 0.14, y - 0.98, F.z + nrm.z * 0.14); t.rotation.set(0, ry, (r() - 0.5) * 0.2, 'YXZ'); g.add(t); }
      }
      // anchor hanging from its hawse pipe
      { const st = 0.9, y = hull.sheer(st) - 0.75, F = hull.side(st, y, sd), nrm = hull.out(st, y, sd), h = new THREE.Group(); h.position.copy(F).addScaledVector(nrm, 0.08); h.lookAt(h.position.clone().add(nrm)); g.add(h);
        q(cyl(h, 0.13, 0.15, 0.14, M.rust, 0, 0, 0, 14, Math.PI / 2)); if (sd > 0) { q(strut(h, V(0, 0.05, 0.06), V(0.02, -1.0, 0.12), 0.045, M.rust, 7)); q(strut(h, V(-0.36, -0.72, 0.16), V(0.02, -1.0, 0.12), 0.05, M.rust, 6)); q(strut(h, V(0.4, -0.72, 0.16), V(0.02, -1.0, 0.12), 0.05, M.rust, 6)); for (const k of [-1, 1]) q(box(h, 0.16, 0.24, 0.04, M.rust, k * 0.38 + 0.02, -0.68, 0.17, 0, 0, k * 0.5)); } }
    }

    // --- wheelhouse forward of midships, open at the back
    const wh = new THREE.Group(); wh.position.set(0, dy(0.62), at(0.62)); g.add(wh);
    const W = 3.0, Dw = 3.4, H = 2.4, front = [-0.98, 0, 0.98];
    wall(wh, M.whitePaint, -W / 2, W / 2, Dw / 2 - 0.05, 0, H, 0.1, front.map((c) => ({ c, w: 0.74, h: 0.68, sill: 1.25 })));
    wall(wh, M.whitePaint, -W / 2, W / 2, -Dw / 2 + 0.05, 0, H, 0.1, [{ c: 0.6, w: 0.8, h: 1.9, sill: 0 }]);
    wallZ(wh, M.whitePaint, -Dw / 2, Dw / 2, -W / 2 + 0.05, 0, H, 0.1, [{ c: 0.75, w: 0.8, h: 0.62, sill: 1.25 }]);
    wallZ(wh, M.whitePaint, -Dw / 2, Dw / 2, W / 2 - 0.05, 0, H, 0.1, [{ c: 0.75, w: 0.8, h: 0.62, sill: 1.25 }]);
    const pane = M.pane ||= new THREE.MeshStandardMaterial({ color: 0x9fb4b0, roughness: 0.18, metalness: 0, transparent: true, opacity: 0.32, side: DS, depthWrite: false });
    const frame = (x, y, z, w, h, ry, glass) => { const f = new THREE.Group(); f.position.set(x, y, z); f.rotation.y = ry; wh.add(f); for (const k of [-1, 1]) { q(box(f, w + 0.12, 0.06, 0.05, M.rust, 0, k * (h / 2 + 0.02), 0)); q(box(f, 0.06, h + 0.1, 0.05, M.rust, k * (w / 2 + 0.02), 0, 0)); }
      if (glass === 1) { const m = q(new THREE.Mesh(new THREE.PlaneGeometry(w, h), pane)); m.position.z = -0.04; m.userData.keep = true; f.add(m); }
      else if (glass === 2) { const sh = new THREE.Shape(); sh.moveTo(-w / 2, -h / 2); sh.lineTo(w / 2, -h / 2); sh.lineTo(w / 2, h * 0.1); sh.lineTo(w * 0.2, -h * 0.22); sh.lineTo(w * 0.05, h * 0.12); sh.lineTo(-w * 0.16, -h * 0.1); sh.lineTo(-w * 0.3, h / 2); sh.lineTo(-w / 2, h / 2); const m = q(new THREE.Mesh(new THREE.ShapeGeometry(sh), pane)); m.position.z = -0.04; m.userData.keep = true; f.add(m); } };
    front.forEach((c, i) => frame(c, 1.59, Dw / 2 + 0.02, 0.74, 0.68, 0, i === 1 ? 2 : i === 0 ? 1 : 0));
    frame(W / 2 + 0.02, 1.56, 0.75, 0.8, 0.62, Math.PI / 2, 1); frame(-W / 2 - 0.02, 1.56, 0.75, 0.8, 0.62, -Math.PI / 2, 2);
    // roof with a brow over the windows, coaming, grab rails; corner posts and a belt of half-round
    box(wh, W + 0.5, 0.09, Dw + 0.7, M.rust, 0, H + 0.045, 0.1); q(box(wh, W + 0.56, 0.16, 0.05, M.whitePaint, 0, H + 0.02, Dw / 2 + 0.46, 0, -0.25)); for (const k of [-1, 1]) q(box(wh, 0.05, 0.14, Dw + 0.7, M.whitePaint, k * (W / 2 + 0.26), H + 0.03, 0.1));
    for (const kx of [-1, 1]) { for (const kz of [-1, 1]) q(strut(wh, V(kx * W / 2, 0, kz * Dw / 2), V(kx * W / 2, H, kz * Dw / 2), 0.045, M.rust, 7)); q(strut(wh, V(kx * (W / 2 + 0.02), 1.02, -Dw / 2), V(kx * (W / 2 + 0.02), 1.02, Dw / 2), 0.03, M.rust, 6)); q(strut(wh, V(kx * (W / 2 + 0.09), 1.12, -1.3), V(kx * (W / 2 + 0.09), 1.12, 0.15), 0.018, M.rust, 6)); q(strut(wh, V(kx * 1.55, H + 0.36, -1.5), V(kx * 1.55, H + 0.36, 1.7), 0.02, M.rust, 6)); for (const z of [-1.5, -0.4, 0.7, 1.7]) q(strut(wh, V(kx * 1.55, H + 0.08, z), V(kx * 1.55, H + 0.36, z), 0.016, M.rust, 5)); }
    q(strut(wh, V(-1.55, H + 0.36, -1.5), V(1.55, H + 0.36, -1.5), 0.02, M.rust, 6));
    // steel door swung back on its hinges, porthole and dogs
    { const d = new THREE.Group(); d.position.set(0.2, 0.06, -Dw / 2 - 0.02); d.rotation.y = 0.35; wh.add(d); q(box(d, 0.76, 1.8, 0.04, M.whitePaint, -0.4, 0.92, 0)); for (const k of [0.3, 0.95, 1.6]) q(box(d, 0.12, 0.05, 0.07, M.rust, -0.04, k, -0.02)); const pr = q(new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 7, 18), M.rust)); pr.position.set(-0.4, 1.42, -0.03); d.add(pr); const pg = q(new THREE.Mesh(new THREE.CircleGeometry(0.15, 16), M.glassDark)); pg.position.set(-0.4, 1.42, -0.026); pg.rotation.y = Math.PI; d.add(pg); }
    // roof gear: lamp boards, searchlight, radar on its post, whip aerials, a canister life raft, horn
    for (const [k, c] of [[1, 0x7a1512], [-1, 0x0f5a2a]]) { q(box(wh, 0.04, 0.24, 0.6, M.rust, k * 1.72, H + 0.24, 1.15)); q(cyl(wh, 0.06, 0.06, 0.14, new THREE.MeshStandardMaterial({ color: c, roughness: 0.25 }), k * 1.79, H + 0.24, 1.2, 12)); }
    q(cyl(wh, 0.02, 0.03, 0.3, M.rust, 0.85, H + 0.22, 1.4, 8)); q(cyl(wh, 0.15, 0.11, 0.24, M.rust, 0.85, H + 0.46, 1.44, 16, Math.PI / 2 - 0.2)); q(cyl(wh, 0.135, 0.135, 0.02, M.glassDark, 0.85, H + 0.48, 1.565, 16, Math.PI / 2 - 0.2));
    q(strut(wh, V(-0.5, H, -0.6), V(-0.5, H + 1.5, -0.6), 0.06, M.whitePaint, 8)); q(box(wh, 0.3, 0.22, 0.34, M.whitePaint, -0.5, H + 1.6, -0.6)); q(box(wh, 1.35, 0.09, 0.14, M.whitePaint, -0.5, H + 1.78, -0.6, 0.6, 0, 0.05)); for (const k of [-1, 1]) q(strut(wh, V(-0.5 + k * 0.5, H + 0.05, -1.1), V(-0.5, H + 1.1, -0.6), 0.02, M.rust, 5));
    q(strut(wh, V(1.3, H, -1.2), V(1.42, H + 3.4, -1.55), 0.012, M.cable, 5)); q(strut(wh, V(-1.35, H, -1.3), V(-1.9, H + 2.5, -1.2), 0.01, M.cable, 5));
    q(cyl(wh, 0.27, 0.27, 1.05, M.whitePaint, 0.75, H + 0.36, -0.7, 18, 0, 0, Math.PI / 2)); for (const k of [-0.3, 0, 0.3]) q(cyl(wh, 0.28, 0.28, 0.035, M.rust, 0.75 + k, H + 0.36, -0.7, 18, 0, 0, Math.PI / 2));
    scanAt('lifebuoy', wh, W / 2 + 0.1, 0.62, -0.75, 0, Math.PI / 2, 0.15);
    // inside: helm console with a wheel, gauges and compass; a chart shelf, a bunk with its mattress slid off
    box(wh, 1.5, 0.98, 0.46, M.rust, 0, 0.49, Dw / 2 - 0.36); q(box(wh, 1.54, 0.05, 0.5, M.timberDark, 0, 1.0, Dw / 2 - 0.37));
    { const w = new THREE.Group(); w.position.set(-0.32, 1.02, Dw / 2 - 0.72); w.rotation.x = -0.25; wh.add(w); const t = q(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.022, 7, 26), M.timber)); w.add(t); for (let k = 0; k < 8; k++) { const an = k * Math.PI / 4 + 0.2; q(strut(w, V(0, 0, 0), V(Math.cos(an) * 0.42, Math.sin(an) * 0.42, 0), 0.013, M.timber, 6)); } q(cyl(w, 0.05, 0.05, 0.1, M.rust, 0, 0, 0, 12, Math.PI / 2)); }
    for (let k = 0; k < 4; k++) { q(cyl(wh, 0.062, 0.062, 0.05, M.rust, 0.14 + k * 0.16, 1.1, Dw / 2 - 0.25, 14, Math.PI / 2 - 0.5)); q(cyl(wh, 0.05, 0.05, 0.055, M.glassDark, 0.14 + k * 0.16, 1.102, Dw / 2 - 0.253, 14, Math.PI / 2 - 0.5)); }
    q(cyl(wh, 0.09, 0.11, 0.16, MAT.chrome, -0.7, 1.1, Dw / 2 - 0.36, 14)); q(strut(wh, V(0.6, 1.0, Dw / 2 - 0.5), V(0.62, 1.28, Dw / 2 - 0.62), 0.012, MAT.chrome, 6)); q(ball(wh, 0.035, 0.62, 1.3, Dw / 2 - 0.62, M.rubber));
    box(wh, 0.66, 0.42, 1.7, M.timberDark, -1.08, 0.21, -0.65); q(soft(wh, 0.62, 0.12, 1.55, MAT.cloth(0x6b6a58), -1.0, 0.47, -0.7, 0.07, 0.05, 0, 0.12)); q(box(wh, 0.24, 0.03, 1.1, M.timber, 1.32, 1.28, -0.35)); for (let k = 0; k < 4; k++) q(box(wh, 0.16, 0.2 + r() * 0.07, 0.035 + r() * 0.03, MAT.cloth([0x4a2a22, 0x2c3a4a, 0x5a5030, 0x33402f][k]), 1.33, 1.41, -0.75 + k * 0.08, 0, k === 3 ? 0.35 : 0));

    // --- engine casing aft of the wheelhouse: funnel, skylight, two cowl ventilators
    const cz = -1.75, cy = dy(0.427); box(g, 1.75, 1.15, 2.9, M.whitePaint, 0, cy + 0.5, cz); box(g, 1.95, 0.07, 3.1, M.rust, 0, cy + 1.1, cz);
    for (const k of [-1, 1]) { q(box(g, 0.03, 0.42, 0.7, M.rust, k * 0.89, cy + 0.6, cz + 0.6)); for (let j = 0; j < 5; j++) q(box(g, 0.05, 0.03, 0.64, M.rust, k * 0.91, cy + 0.45 + j * 0.08, cz + 0.6, 0, 0, k * 0.5)); q(box(g, 0.62, 0.05, 1.0, M.timberDark, k * 0.3, cy + 1.32, cz + 0.85, 0, 0, -k * 0.5)); }
    { const f = new THREE.Group(); f.position.set(0, cy + 1.12, cz - 0.75); f.rotation.x = -0.12; g.add(f); const fu = new THREE.Mesh(cylGeo(0.42, 0.46, 1.9, 22, true), M.navyPipe ||= photo('hull', { color: new THREE.Color().setRGB(0.24, 0.32, 0.42), metal: 0.15, side: DS })); fu.position.y = 0.95; f.add(fu); q(cyl(f, 0.435, 0.44, 0.34, M.whitePaint, 0, 1.35, 0, 22)); const ri = q(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.035, 7, 24), M.rust)); ri.rotation.x = Math.PI / 2; ri.position.y = 1.9; f.add(ri); q(cyl(f, 0.09, 0.09, 0.5, M.rust, 0.12, 2.0, 0.05, 12)); q(cyl(f, 0.06, 0.06, 0.42, M.rust, -0.14, 1.95, -0.06, 10)); q(cyl(f, 0.38, 0.38, 0.02, M.scupper, 0, 1.6, 0, 18)); }
    for (const k of [-1, 1]) { const v = new THREE.Group(); v.position.set(k * 0.62, cy + 1.12, cz + 0.02); v.rotation.y = k * 0.4; g.add(v); q(cyl(v, 0.12, 0.13, 0.6, M.whitePaint, 0, 0.3, 0, 14)); const e = q(new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 10, 0, Math.PI * 2, 0, 1.75), M.ventMat ||= photo('hull', { metal: 0.15, side: DS }))); e.position.set(0, 0.7, 0.02); e.rotation.x = -Math.PI / 2 - 0.25; e.scale.y = 0.95; v.add(e); }

    // --- working deck: fish hold with its boards askew, trawl winch, net drum still wound, stern gallows
    const hy = dy(0.24), hz = at(0.24); for (const k of [-1, 1]) { box(g, 0.09, 0.5, 2.0, M.rust, k * 1.0, hy + 0.22, hz); box(g, 2.0, 0.5, 0.09, M.rust, 0, hy + 0.22, hz + k * 0.96); } q(box(g, 1.9, 0.02, 1.85, M.scupper, 0, hy + 0.06, hz));
    for (let k = 0; k < 7; k++) if (k !== 2 && k !== 3) q(box(g, 2.1, 0.06, 0.25, M.timber, (r() - 0.5) * 0.12, hy + 0.5, hz - 0.8 + k * 0.265, (r() - 0.5) * 0.08)); q(box(g, 2.05, 0.06, 0.25, M.timber, 0.75, hy + 0.36, hz - 0.2, 0.7, 0, -0.3));
    { const wx = new THREE.Group(); wx.position.set(0, dy(0.33), at(0.335)); g.add(wx); for (const k of [-1.05, 0, 1.05]) box(wx, 0.1, 0.8, 0.6, M.rust, k, 0.36, 0); q(cyl(wx, 0.06, 0.06, 2.5, M.rust, 0, 0.5, 0, 10, 0, 0, Math.PI / 2)); for (const k of [-0.52, 0.52]) { q(cyl(wx, 0.24, 0.24, 0.78, M.cable, k, 0.5, 0, 18, 0, 0, Math.PI / 2)); for (const e of [-0.41, 0.41]) q(cyl(wx, 0.38, 0.38, 0.04, M.rust, k + e, 0.5, 0, 20, 0, 0, Math.PI / 2)); } for (const k of [-1.25, 1.25]) { q(cyl(wx, 0.13, 0.17, 0.22, M.rust, k, 0.5, 0, 14, 0, 0, Math.PI / 2)); } }
    const sz = 1.2 - L / 2, sy = dy(0.05), gx = 1.75, gy = sy + 3.7;
    cyl(g, 0.5, 0.5, 2.2, M.netWind ||= new THREE.MeshStandardMaterial({ color: 0x27524a, roughness: 1, map: null }), 0, sy + 0.85, sz + 2.6, 18, 0, 0, Math.PI / 2); for (const k of [-1.14, 1.14]) { q(cyl(g, 0.78, 0.78, 0.05, M.rust, k, sy + 0.85, sz + 2.6, 24, 0, 0, Math.PI / 2)); for (const e of [-0.42, 0.42]) q(strut(g, V(k * 1.08, sy, sz + 2.6 + e), V(k * 1.08, sy + 0.9, sz + 2.6), 0.05, M.rust, 6)); }
    for (let k = 0; k < 26; k++) { const t = q(new THREE.Mesh(M.windGeo ||= new THREE.TorusGeometry(0.515, 0.022, 5, 22), k % 3 ? M.netWind : MAT.rope)); t.position.set(-1.05 + k * 0.084, sy + 0.85, sz + 2.6); t.rotation.set(0, Math.PI / 2 + (r() - 0.5) * 0.16, (r() - 0.5) * 0.12); g.add(t); }
    for (const k of [-1, 1]) { strut(g, V(k * gx, sy, sz), V(k * 1.45, gy, sz - 0.35), 0.1, M.rust, 8); q(strut(g, V(k * gx, sy, sz + 1.35), V(k * 1.5, gy - 0.7, sz - 0.28), 0.06, M.rust, 7)); q(strut(g, V(k * 1.45, gy - 0.65, sz - 0.3), V(k * 0.8, gy, sz - 0.35), 0.045, M.rust, 6)); wire(V(k * 1.0, gy - 0.05, sz - 0.35), V(k * 1.0, gy - 0.5, sz - 0.35), 0, 0.02); q(cyl(g, 0.15, 0.15, 0.08, M.rust, k * 1.0, gy - 0.62, sz - 0.35, 16, 0, 0, Math.PI / 2)); wire(V(k * 1.0, gy - 0.72, sz - 0.3), V(k * 0.52, dy(0.33) + 0.75, at(0.335)), 0.35, 0.013); }
    strut(g, V(-1.45, gy, sz - 0.35), V(1.45, gy, sz - 0.35), 0.1, M.rust, 8); q(cyl(g, 0.1, 0.1, 2.6, M.rust, 0, hull.sheer(0) + 0.08, at(0) + 0.05, 14, 0, 0, Math.PI / 2));

    // --- mast: crosstrees, ladder, shrouds with ratlines, forestay, lamps, a derrick boom swung out on its topping lift
    const mz = at(0.8), my = dy(0.8), top = my + 8.2; strut(g, V(0, my, mz), V(0, top, mz), 0.13, M.rust, 10); q(strut(g, V(0, top, mz), V(0.05, top + 1.4, mz), 0.035, M.rust, 7)); q(strut(g, V(-1.15, my + 6.3, mz), V(1.15, my + 6.3, mz), 0.06, M.rust, 6));
    for (let k = 0; k < 18; k++) q(strut(g, V(-0.17, my + 0.6 + k * 0.32, mz - 0.17), V(0.17, my + 0.6 + k * 0.32, mz - 0.17), 0.012, M.rust, 5)); for (const k of [-1, 1]) q(strut(g, V(k * 0.17, my + 0.4, mz - 0.17), V(k * 0.17, my + 6.2, mz - 0.17), 0.016, M.rust, 5));
    for (const k of [-1, 1]) { const f1 = hull.side(0.77, hull.sheer(0.77), k), f2 = hull.side(0.71, hull.sheer(0.71), k), t = V(k * 0.1, my + 7.2, mz); const a1 = V(f1.x, hull.sheer(0.77), f1.z), a2 = V(f2.x, hull.sheer(0.71), f2.z); wire(a1, t); if (k > 0) { wire(a2, t); for (let j = 1; j < 14; j++) { const u = j * 0.055; wire(a1.clone().lerp(t, u), a2.clone().lerp(t, u), 0.02, 0.007); } } else wire(a2, V(a2.x - 0.5, a2.y - 1.4, a2.z - 0.3), 0, 0.012); }   // the port after-shroud has parted
    wire(V(0, top, mz), V(0, hull.sheer(0.975) + 0.1, at(0.975))); wire(V(0, top, mz), V(-0.5, wh.position.y + H + 1.7, wh.position.z - 0.6), 0.25, 0.008);
    strut(g, V(0, my + 1.5, mz - 0.1), V(2.9, my + 4.6, mz - 3.6), 0.08, M.rust, 8); wire(V(0, my + 7.6, mz), V(2.9, my + 4.6, mz - 3.6)); wire(V(2.9, my + 4.55, mz - 3.6), V(2.9, my + 2.4, mz - 3.6), 0, 0.012); q(cyl(g, 0.1, 0.1, 0.07, M.rust, 2.9, my + 2.3, mz - 3.6, 12, 0, 0, Math.PI / 2)); { const h = q(new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 6, 14, 4.4), M.rust)); h.position.set(2.9, my + 2.06, mz - 3.6); h.rotation.z = 2.4; g.add(h); }
    for (const y of [5.4, 7.0]) { q(cyl(g, 0.09, 0.09, 0.16, M.rust, 0, my + y, mz + 0.2, 12)); q(cyl(g, 0.075, 0.075, 0.1, MAT.white, 0, my + y - 0.02, mz + 0.24, 12)); }
    // --- foredeck: windlass, chain to both hawse pipes, bollards, forepeak hatch
    const fy = dy(0.87), fz = at(0.87); for (const k of [-0.36, 0.36]) q(box(g, 0.07, 0.5, 0.42, M.rust, k, fy + 0.24, fz)); q(cyl(g, 0.15, 0.15, 0.62, M.rust, 0, fy + 0.36, fz, 14, 0, 0, Math.PI / 2)); for (const k of [-0.5, 0.5]) q(cyl(g, 0.13, 0.16, 0.2, M.rust, k, fy + 0.36, fz, 12, 0, 0, Math.PI / 2));
    for (const k of [-1, 1]) { const e = hull.side(0.9, hull.sheer(0.9) - 0.6, k), A = V(k * 0.16, fy + 0.5, fz + 0.05), B1 = V(e.x * 0.92, e.y + 0.05, e.z); for (let j = 0; j < 12; j++) { const l = q(new THREE.Mesh(M.linkGeo ||= new THREE.TorusGeometry(0.045, 0.013, 5, 9), M.rust)); l.position.lerpVectors(A, B1, j / 11); l.position.y -= Math.sin(j / 11 * Math.PI) * 0.2; l.rotation.set(0, j % 2 ? 0 : Math.PI / 2, 0.4 * k); l.scale.x = 1.5; g.add(l); } for (const st of [0.1, 0.66, 0.83]) for (const o of [-0.14, 0.14]) { q(cyl(g, 0.07, 0.08, 0.36, M.rust, k * hull.halfBeam(st) * 0.78, dy(st) + 0.18, at(st) + o, 12)); q(cyl(g, 0.095, 0.095, 0.04, M.rust, k * hull.halfBeam(st) * 0.78, dy(st) + 0.37, at(st) + o, 12)); } }
    q(box(g, 0.8, 0.22, 0.8, M.rust, 0, dy(0.76) + 0.1, at(0.75))); q(box(g, 0.86, 0.05, 0.86, M.whitePaint, 0.05, dy(0.76) + 0.24, at(0.75), 0.06, 0, 0.05));
    // --- left lying about: nets, floats, pots, coils, drums, fish boxes
    { const n1 = q(netHeap(2.3, 1.5, 0.5, 5)); n1.position.set(-1.7, dy(0.12), at(0.135)); n1.rotation.y = 0.6; g.add(n1); const n2 = q(netHeap(1.7, 1.2, 0.36, 9)); n2.position.set(1.9, dy(0.45), at(0.47)); n2.rotation.y = 1.3; g.add(n2); }
    for (let k = 0; k < 11; k++) { const st = k < 7 ? 0.13 : 0.46, sx = k < 7 ? -1.7 : 1.9; q(buoyBall(g, sx + (r() - 0.5) * 1.9, dy(st) + 0.16 + r() * 0.2, at(st) + (r() - 0.5) * 1.4, 0.1 + r() * 0.05, k)); }
    for (const [x, st, ry] of [[1.9, 0.15, 0.3], [2.0, 0.185, 0.1], [-2.2, 0.36, 1.2]]) { const h = new THREE.Group(); h.position.set(x, dy(st), at(st)); g.add(h); lobsterPot(h, 0, 0, 0, ry, false); q(h); }
    ropeCoil(g, -1.4, dy(0.7) + 0.02, at(0.7), 0.3, 6); ropeCoil(g, 1.1, dy(0.79) + 0.02, at(0.79), 0.26, 7); scanAt('Barrel_01', g, 2.1, dy(0.38), at(0.385), 0, 0.5, 0); scanAt('Barrel_01', g, -2.0, dy(0.54) + 0.3, at(0.545), 0, 0.3, Math.PI / 2); scanAt('old_tyre', g, 1.6, dy(0.29) + 0.02, at(0.29), 0, 0.4, 0);
    for (let k = 0; k < 4; k++) { const bx = new THREE.Group(); bx.position.set(2.15 - (k === 3 ? 0.9 : 0), dy(0.24) + (k % 3) * 0.24, at(0.235) + (k === 3 ? 0.4 : 0)); bx.rotation.y = (r() - 0.5) * 0.3 + Math.PI / 2; g.add(bx); q(box(bx, 0.78, 0.03, 0.46, M.crateBlue ||= photo('planks', { color: new THREE.Color().setRGB(0.55, 0.8, 1.0), wrap: true }), 0, 0.02, 0)); for (const e of [-1, 1]) { q(box(bx, 0.78, 0.2, 0.025, M.crateBlue, 0, 0.12, e * 0.23)); q(box(bx, 0.025, 0.2, 0.46, M.crateBlue, e * 0.38, 0.12, 0)); } }
    // a boarding plank from the low side down into the mud
    { const pl = new THREE.Group(); pl.position.set(-B * 0.98, dy(0.45) - 1.2, 0.6); pl.rotation.set(-0.5, Math.PI / 2, 0, 'YXZ'); g.add(pl); box(pl, 0.55, 0.06, 5.0, M.timber, 0, 0, 0); for (let k = 0; k < 9; k++) q(box(pl, 0.5, 0.03, 0.05, M.timberDark, 0, 0.045, -2.1 + k * 0.52)); }
    bake(g);
    // name on the bows and the stern, painted round the curve of the plates
    for (const sd of [-1, 1]) {
      const n = textPlane('KAIMANA MARU', 3.4, 0.46), K = 16, pos = [], uv = [], idx = [];
      for (let i = 0; i <= K; i++) for (let j = 0; j < 2; j++) { const st = 0.775 + 0.14 * i / K, y = hull.sheer(st) - 0.2 - (1 - j) * 0.36, P = hull.side(st, y, sd).addScaledVector(hull.out(st, y, sd), 0.02); pos.push(P.x, P.y, P.z); uv.push(sd > 0 ? 1 - i / K : i / K, j); }
      for (let i = 0; i < K; i++) { const c = i * 2; if (sd > 0) idx.push(c, c + 1, c + 2, c + 1, c + 3, c + 2); else idx.push(c, c + 2, c + 1, c + 1, c + 2, c + 3); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); n.geometry = geo; n.material.side = DS; g.add(n);
    }
    { const n = textPlane('KAIMANA MARU  ·  PAPEETE', 2.9, 0.34); n.position.set(0, hull.sheer(0) - 0.75, -L / 2 - 0.02); n.rotation.y = Math.PI; g.add(n); }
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
    const NS = 44, NP = 34, smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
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
        pos.push(x, y, z); uv.push(z, arc);
        const f = smooth(1.62, 1.42, y), weed = Math.exp(-(((y - 1.45) / 0.16) ** 2)) * (0.6 + 0.4 * Math.sin(z * 5.1) * Math.sin(z * 2.3)), mix = (a, b, t) => a + (b - a) * t;     // antifouling red below the boot-top, weed along it
        col.push(mix(mix(0.3, 0.62, f), 0.13, weed), mix(mix(0.47, 0.2, f), 0.15, weed), mix(mix(0.62, 0.14, f), 0.06, weed));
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
    const tuv = []; for (let k = 0; k < tpos.length / 3; k++) tuv.push(tpos[k * 3], tpos[k * 3 + 1]); tgeo.setAttribute('uv', new THREE.Float32BufferAttribute(tuv, 2));
    const transom = new THREE.Mesh(tgeo, M.rust); transom.material = M.rust.clone(); transom.material.side = THREE.DoubleSide; transom.userData.keep = true;
    // deck: a strip 0.5 m under the rail
    const dpos = [], didx = [], duv = [];
    const deckY = (s) => sheer(s) - 0.55 - 0.15 * Math.pow(s, 2);
    for (let i = 0; i <= NS; i++) {
      const s = Math.min(i / NS, 0.97), z = s * L - L / 2, b = half(s) * 0.93;
      dpos.push(-b, deckY(s), z, b, deckY(s), z); duv.push(-b, z, b, z);
    }
    for (let i = 0; i < NS; i++) { const a = i * 2; didx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const dgeo = new THREE.BufferGeometry();
    dgeo.setAttribute('position', new THREE.Float32BufferAttribute(dpos, 3)); dgeo.setAttribute('uv', new THREE.Float32BufferAttribute(duv, 2));
    dgeo.setIndex(didx); dgeo.computeVertexNormals();
    const deck = new THREE.Mesh(dgeo, M.deckPlain); deck.userData.keep = true;
    // the plating at station s and height y on side sd, and its outward normal
    const side = (s, y, sd) => { const t = sheer(s), k = keel(s), e = 0.5 + 0.4 * (1 - vee(s)), sn = Math.min(1, Math.max(0, (t - y) / (t - k))) ** (1 / e); return new THREE.Vector3(sd * Math.max(0.02, half(s)) * Math.max(0, 1 - sn * sn) ** (vee(s) / 2), y, s * L - L / 2); };
    const out = (s, y, sd) => { const a = side(Math.min(0.99, s + 0.01), y, sd).sub(side(s - 0.01, y, sd)), b = side(s, y + 0.02, sd).sub(side(s, y - 0.05, sd)), n = a.cross(b).normalize(); return n.x * sd < 0 ? n.negate() : n; };
    return { mesh, deck, transom, sheer, side, out, deckY: (s) => deckY(s), halfBeam: (s, f = 1) => half(s) * f };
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
