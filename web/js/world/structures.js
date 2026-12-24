// Points of interest: hand-placed camps, ruins and caches, plus the smugglers,
// wildlife, loot and story notes that live in them. Everything sits on the analytic
// heightfield, so positions are authored in world XZ and dropped to the ground here.
import * as THREE from 'three';
import { cloneAsset } from '../assets.js';
import { heightAt, slopeAt, inPool, POOL, FALLS, LAVA, coastRadius } from './heightfield.js';
import { POIS, SMUGGLER_GANG } from '../data.js';
import { mulberry32 } from '../util/noise.js';
import { Outposts } from './outposts.js';
import { Sites } from './sites.js';
import { tent } from './props.js';
import { bake } from './build.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const poi = (id) => POIS.find((p) => p.id === id);
const std = (color, rough = 0.8, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

// ---------------------------------------------------------------- procedural fallbacks
// Used only when the Blender export for a prop is missing, so the game never shows holes.
const PROC = {
  crate() {
    const g = new THREE.Group();
    const wood = std(0x6e5233, 0.85), dark = std(0x4a3722, 0.9);
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 0.7), wood); b.position.y = 0.35; g.add(b);
    for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.08, 0.72), dark); r.position.set(0, 0.35 + s * 0.25, 0); g.add(r); }
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.2), std(0x1d1d1d, 0.9)); lbl.position.set(0, 0.42, 0.352); g.add(lbl);
    return g;
  },
  barrel(color = 0x2f4a6a) {
    const g = new THREE.Group();
    const m = std(color, 0.55, 0.6);
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 18), m); b.position.y = 0.44; g.add(b);
    for (const y of [0.18, 0.7]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.295, 0.018, 6, 20), std(0x3a3a3a, 0.5, 0.8)); r.rotation.x = Math.PI / 2; r.position.y = y; g.add(r); }
    return g;
  },
  jerrycan() {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.46, 0.34), std(0x8a1e16, 0.5, 0.35)); b.position.y = 0.23; g.add(b);
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.015, 6, 12, Math.PI), std(0x6a1810, 0.6)); h.position.set(0, 0.47, 0.05); g.add(h);
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.07, 8), std(0x333333, 0.5, 0.8)); s.position.set(0, 0.48, -0.11); s.rotation.x = -0.6; g.add(s);
    return g;
  },
  workbench() {
    const g = new THREE.Group();
    const wood = std(0x6a5238, 0.85), metal = std(0x50545a, 0.5, 0.7);
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 0.9), wood); top.position.y = 0.92; g.add(top);
    for (const [x, z] of [[-1, -0.38], [1, -0.38], [-1, 0.38], [1, 0.38]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.08), wood); l.position.set(x, 0.45, z); g.add(l); }
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.04, 0.8), wood); shelf.position.y = 0.25; g.add(shelf);
    const vise = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.22), metal); vise.position.set(0.85, 1.03, 0.2); g.add(vise);
    return g;
  },
  generator() {
    const g = new THREE.Group();
    const frame = std(0x2c2c2c, 0.5, 0.7), body = std(0xc8a020, 0.5, 0.3);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 0.6), body); b.position.y = 0.42; g.add(b);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.5), std(0x8a1a12, 0.5, 0.4)); t.position.y = 0.78; g.add(t);
    for (const x of [-0.45, 0.45]) for (const z of [-0.3, 0.3]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.85, 6), frame); p.position.set(x, 0.43, z); g.add(p); }
    return g;
  },
  tent(color = 0x5a6a3a) {
    const g = new THREE.Group();
    const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.95, side: THREE.DoubleSide });
    const shape = new THREE.Shape([new THREE.Vector2(-1.4, 0), new THREE.Vector2(1.4, 0), new THREE.Vector2(0, 1.7)]);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 3.2, bevelEnabled: false }); geo.translate(0, 0, -1.6);
    const roof = new THREE.Mesh(geo, cloth); g.add(roof);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.75, 6), std(0x3a2a1a)); pole.position.set(0, 0.87, 1.62); g.add(pole);
    roof.userData.noCollide = false;
    return g;
  },
  shack() {
    const g = new THREE.Group();
    const wood = std(0x7a6249, 0.9), tin = std(0x8e8f8a, 0.55, 0.7);
    const f = new THREE.Mesh(new THREE.BoxGeometry(6, 0.12, 5), wood); f.position.y = 1.26; g.add(f);
    for (const [x, z, w, d] of [[0, -2.46, 6, 0.1], [-2.96, 0, 0.1, 5], [2.96, 0, 0.1, 5]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 2.4, d), wood); m.position.set(x, 2.5, z); g.add(m); }
    for (const x of [-2.2, 1.2]) { const m = new THREE.Mesh(new THREE.BoxGeometry(2.4 - (x > 0 ? 0.4 : 0), 2.4, 0.1), wood); m.position.set(x + (x > 0 ? 0.4 : 0), 2.5, 2.46); g.add(m); }
    const r = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.06, 6), tin); r.position.y = 3.9; r.rotation.x = 0.06; g.add(r);
    return g;
  },
  watchtower() {
    const g = new THREE.Group();
    const wood = std(0x5a4632, 0.9);
    for (const [x, z] of [[1.2, 1.2], [-1.2, 1.2], [1.2, -1.2], [-1.2, -1.2]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 6.2, 6), wood); l.position.set(x * 0.9, 3.1, z * 0.9); g.add(l); }
    const p = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.1, 2.8), wood); p.position.y = 4.75; g.add(p);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.2, 0.7, 4), std(0x7f807a, 0.6, 0.6)); roof.position.y = 6.6; roof.rotation.y = Math.PI / 4; g.add(roof);
    return g;
  },
};

// Better versions of the first-generation props: scanned drums and generator, tents built from canvas (props.js).
const SCANS = { generator: ['cc0/portable_generator', 1.2] };
let tents = 0, drums = 0;
function mk(name, ...args) {
  if (name === 'tent') { const g = tent(args[0], 20 + tents++); g.updateMatrixWorld(true); return bake(g); }
  const sc = name === 'barrel' ? [['cc0/Barrel_01', 1], ['cc0/barrel_03', 0.95], ['cc0/Barrel_02', 1.05]][drums++ % 3] : SCANS[name];
  if (sc) { const m = cloneAsset(sc[0]); if (m) { m.scale.setScalar(sc[1]); const g = new THREE.Group(); g.add(m); return g; } }
  const a = cloneAsset(name);
  if (a) return a;
  const f = PROC[name];
  return f ? f(...args) : new THREE.Group();
}

// ---------------------------------------------------------------- notes
const NOTES = {
  falls: ['Supply list (stained)', `Rook wants the battery kept dry. Cave behind the falls floods at high water so it stays up here under the tarp. Two men on it at all times.\n\nWater: plenty. Food: beans again. Morale: ask me tomorrow.\n— Teo`, 'Teo'],
  bunker: ['Orders, typed', `All salvage from the seaplane goes through Bunker 7 before the cove. Fuel pump is worth more than the rest of the engine. Do NOT open the crates for a look.\n\nAnyone found drunk on watch swims home.\n— S. Rook`, 'Silas Rook'],
  depot: ['Fuel manifest', `North Strip, week 41.\nAvgas 100LL: 6 cans. 3 set aside for the buyer's plane.\nDiesel: 2 drums for the generator.\n\nThe strip floods if it rains for more than a day. Keep the cans off the ground.`, null],
  lighthouse: ['Keeper\'s journal, 1987', `The mountain breathed again last night. Ash on the gallery glass by morning, and the sea warm as bathwater by the north rocks.\n\nThe supply boat is three weeks late. If anyone reads this, the light still works. It only needs someone to believe in it.`, 'The Keeper'],
  caldera: ['Scrawled note', `Cache is on the west shelf, out of the fumes. Do not go near the vents after noon. Marco went down to the red pool for a look and we never found his boots.\n\nMagneto from the seaplane is in the green crate.`, null],
  cove: ['Rook\'s ledger', `Buyer arrives by boat in four days. Wants the whole engine package: propeller, magneto, pump, battery. He pays double if the pilot never talks to anyone.\n\nFind the pilot.`, 'Silas Rook'],
  rudder: ['Torn cargo tag', `CORAL AIR CHARTERS · PPT → RAR · N472SR\nConsignment: medical supplies, 4 cases. Keep dry.\n\nScribbled on the back in your own handwriting: "Fuel stop Rarotonga. Back by Friday. Promised."`, null],
  beach: ['Message in a bottle', `To whoever lands here next: the smugglers patrol the north and the east. Stay low in the tall grass. Fresh water in the west, under the falls. The mountain is angry. Do not trust the quiet.\n— A castaway, 2019`, null],
};

// ---------------------------------------------------------------- the builder
export class Structures {
  constructor(G) {
    this.G = G;
    this.rand = mulberry32(472);
    this.animated = [];   // { obj, kind, base, phase }
    this.loops = [];
    this.vents = [];
    this.campCenters = [];
  }

  // Drop an object on the ground and register it with the collision world.
  place(obj, x, z, rotY = 0, { y = null, collide = true, walkable = true, solid = true, sink = 0 } = {}) {
    const gy = y ?? heightAt(x, z);
    obj.position.set(x, gy - sink, z);
    obj.rotation.y = rotY;
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.G.scene.add(obj);
    if (collide) this.G.collision.addMesh(obj, { walkable, solid });
    return obj;
  }
  prop(name, x, z, rotY = 0, opts = {}) { return this.place(mk(name, ...(opts.args || [])), x, z, rotY, opts); }
  barrel(x, z, color) {
    const b = this.place(mk('barrel', color), x, z, this.rand() * 6, { collide: false });
    this.G.collision.addCircle(x, z, 0.32, b.position.y, b.position.y + 0.9);
    return b;
  }
  // world position from a local offset around an anchor (x, z, rotY)
  local(ax, az, rot, lx, lz) { const c = Math.cos(rot), s = Math.sin(rot); return [ax + lx * c + lz * s, az - lx * s + lz * c]; }

  // Deterministic search for a flat, dry spot near a target.
  findFlat(cx, cz, rMin, rMax, { maxSlope = 0.12, minH = 0.6, maxH = 400 } = {}) {
    let best = null, bestScore = 1e9;
    for (let r = rMin; r <= rMax; r += 1.5) {
      const n = Math.max(6, Math.floor(r * 0.8));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + r * 0.37;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        const h = heightAt(x, z);
        if (h < minH || h > maxH || inPool(x, z)) continue;
        const s = slopeAt(x, z);
        if (s > maxSlope) continue;
        const score = s * 40 + r * 0.05;
        if (score < bestScore) { bestScore = score; best = { x, z, h }; }
      }
      if (best && r > rMin + 6) break;
    }
    return best || { x: cx, z: cz, h: heightAt(cx, cz) };
  }

  smuggler(x, z, opts = {}) {
    const y = opts.y ?? heightAt(x, z);
    const loot = opts.loot || this.lootFor(opts.weapon || 'rifle', opts.role);
    return this.G.ai.spawnSmuggler(V(x, y, z), { ...opts, loot });
  }
  // Extra loot on top of what every smuggler drops (ammo, sometimes the gun, rations).
  lootFor(weapon, role) {
    if (role === 'boss') return [['medkit', 2], ['ammo_rifle', 30], ['bottled_water', 2]];
    if (role === 'sniper') return [['ammo_rifle', 12]];
    return null;
  }

  build() {
    const G = this.G;
    this.crashSite();
    this.rudderSite();
    this.fallsCamp();
    this.bunker();
    this.fuelDepot();
    this.lighthouse();
    this.caldera();
    this.cove();
    // the far reaches: copra estate, radio ridge, stilt village, wrecks, the motu
    this.outposts = new Outposts(this);
    this.outposts.build();
    this.sites = new Sites(this);
    this.sites.build();
    this.scatterLoot();
    this.wildlife();
    void G;
  }

  // -------------------------------------------------------------- crash lagoon
  crashSite() {
    const G = this.G, I = G.interact;
    // the cowling was torn off on impact and lies in the shallows
    I.spawnPickup('part_cowling', 1, V(110, heightAt(110, 615) + 0.15, 615), { rotY: 0.7 });
    // wreckage strewn along the beach
    const debris = [[34, 600, 'scrap', 2], [-5, 585, 'scrap', 1], [88, 590, 'scrap', 2], [60, 605, 'scrap', 1], [130, 575, 'scrap', 1]];
    for (const [x, z, id, n] of debris) I.spawnPickup(id, n, V(x, Math.max(heightAt(x, z), -0.4) + 0.03, z));
    // torn skin panels, seats, luggage and medical cases: sites.js
    // supplies from the cargo hold
    I.addCrate(V(8, heightAt(8, 572), 572), 0.3, [['bottled_water', 2], ['canned_food', 1], ['bandage', 2]], { label: 'Search cargo case' });
    I.addNote(V(-35, heightAt(-35, 548), 548), ...NOTES.beach);
    // a driftwood campfire spot so night one is survivable
    I.spawnPickup('wood', 4, V(-8, heightAt(-8, 556) + 0.05, 556));
    I.spawnPickup('stone', 3, V(-4, heightAt(-4, 553) + 0.05, 553));
    I.spawnPickup('coconut', 2, V(26, heightAt(26, 556) + 0.05, 556));
  }

  // -------------------------------------------------------------- Broken Canopy (rudder)
  rudderSite() {
    const G = this.G, I = G.interact, p = poi('rudder_site');
    const x = p.x + 2, z = p.z + 3;
    I.spawnPickup('part_rudder', 1, V(x, heightAt(x, z) + 0.05, z), { rotY: 1.1 });
    // snapped trunk, branches, skin panels and fabric: sites.js
    I.spawnPickup('scrap', 2, V(p.x - 6, heightAt(p.x - 6, p.z + 4) + 0.03, p.z + 4));
    I.addNote(V(p.x - 3, heightAt(p.x - 3, p.z - 2), p.z - 2), ...NOTES.rudder);
  }

  // -------------------------------------------------------------- Silver Falls camp (battery)
  fallsCamp() {
    const G = this.G, I = G.interact;
    // a tarp camp on dry ground beside the plunge pool, west of the falls
    const s = this.findFlat(POOL.x - POOL.r - 9, POOL.z - 4, 0, 18, { maxSlope: 0.14, minH: 4 });
    const rot = Math.PI / 2; // tent mouths face the pool
    this.fallsSpot = { x: s.x, z: s.z, rot };
    this.campCenters.push({ x: s.x, z: s.z, r: 30 });
    this.prop('tent', s.x, s.z, rot, { args: [0x56603c] });
    const [cx, cz] = this.local(s.x, s.z, rot, 0, 3.2);
    I.addCrate(V(cx, heightAt(cx, cz), cz), rot, [['part_battery', 1], ['ammo_pistol', 8]], {
      label: 'Search tarp-covered crate',
      onLoot: () => G.ui.notify('Aircraft battery recovered', 'item', 'part_battery'),
    });
    const [nx, nz] = this.local(s.x, s.z, rot, -2.2, 2.5);
    I.addNote(V(nx, heightAt(nx, nz), nz), ...NOTES.falls);
    for (let i = 0; i < 3; i++) { const [bx, bz] = this.local(s.x, s.z, rot, 2.4, -1 + i * 0.7); this.barrel(bx, bz, 0x3d5a40); }
    // camp fire ring (lit) — guards sit around it at night
    const [fx, fz] = this.local(s.x, s.z, rot, 0, 7);
    I.addCampfire(V(fx, heightAt(fx, fz), fz), false);
    this.smuggler(fx + 3, fz + 1, { camp: 'falls', weapon: 'pistol', patrolRadius: 10, name: 'Teo' });
    this.smuggler(fx - 4, fz - 5, { camp: 'falls', weapon: 'rifle', patrolRadius: 18 });
    // fresh fruit and fiber growing by the water
    I.spawnPickup('fiber', 4, V(s.x + 6, heightAt(s.x + 6, s.z + 8) + 0.03, s.z + 8));
    // mist where the falls hit the pool
    G.fx.addEmitter('mist', V(FALLS.x - 3, POOL.level + 0.3, FALLS.z), { rate: 1 });
  }

  // -------------------------------------------------------------- Bunker 7 (fuel pump)
  bunker() {
    const G = this.G, I = G.interact, p = poi('bunker');
    const rot = -Math.PI * 0.75; // embrasure faces the sea to the north-west, door faces inland
    const b = this.prop('bunker', p.x, p.z, rot);
    void b;
    this.campCenters.push({ x: p.x, z: p.z, r: 40 });
    // the fuel pump sits just inside the door
    const [ix, iz] = this.local(p.x, p.z, rot, 0.4, -1.4);
    I.spawnPickup('part_fuel_pump', 1, V(ix, heightAt(ix, iz) + 0.08, iz), { rotY: rot, radius: 1.6 });
    const [c1x, c1z] = this.local(p.x, p.z, rot, -2.2, -1.0);
    I.addCrate(V(c1x, heightAt(c1x, c1z), c1z), rot, [['ammo_rifle', 20], ['medkit', 1]], { label: 'Search ammunition crate' });
    const [nx, nz] = this.local(p.x, p.z, rot, 1.8, -0.6);
    I.addNote(V(nx, heightAt(nx, nz) + 0.75, nz), ...NOTES.bunker);
    // outside: sandbagged watchtower, crates, a generator
    const [tx, tz] = this.local(p.x, p.z, rot, 9, -9);
    this.prop('watchtower', tx, tz, rot + Math.PI);
    const [gx, gz] = this.local(p.x, p.z, rot, -5.5, -5);
    this.prop('generator', gx, gz, rot);
    this.loops.push(G.audio.startLoop('generator', { position: V(gx, heightAt(gx, gz) + 0.5, gz), volume: 0.6 }));
    for (let i = 0; i < 3; i++) { const [bx, bz] = this.local(p.x, p.z, rot, -7 - i * 0.7, -3 + (i % 2) * 0.6); this.barrel(bx, bz); }
    const [cx, cz] = this.local(p.x, p.z, rot, 5.5, -4);
    I.addCrate(V(cx, heightAt(cx, cz), cz), rot + 0.4, [['canned_food', 2], ['bottled_water', 1]]);
    // garrison: one in the tower, two on patrol
    this.smuggler(tx, tz, { y: heightAt(tx, tz) + 4.8, camp: 'bunker', role: 'guard', weapon: 'rifle', stationary: true });
    const [g1x, g1z] = this.local(p.x, p.z, rot, -4, -8);
    this.smuggler(g1x, g1z, { camp: 'bunker', weapon: 'rifle', patrolRadius: 16 });
    const [g2x, g2z] = this.local(p.x, p.z, rot, 6, 6);
    this.smuggler(g2x, g2z, { camp: 'bunker', weapon: 'pistol', patrolRadius: 22 });
  }

  // -------------------------------------------------------------- North Strip Depot (fuel)
  fuelDepot() {
    const G = this.G, I = G.interact, p = poi('fuel_depot');
    this.campCenters.push({ x: p.x, z: p.z, r: 55 });
    const rot = 0.06;
    const tx = p.x + 18, tz = p.z - 12;
    this.prop('fuel_tank', tx, tz, rot);
    // three avgas cans by the pump stand, plus decoy drums
    const cans = [[tx - 4.5, tz + 2.2], [tx - 3.8, tz + 2.6], [tx - 5.2, tz + 2.9]];
    cans.forEach(([x, z], i) => I.spawnPickup('fuel_can', 1, V(x, heightAt(x, z), z), { rotY: 0.3 + i, radius: 0.8 }));
    for (let i = 0; i < 6; i++) this.barrel(tx + 5 + (i % 3) * 0.7, tz + 2 + Math.floor(i / 3) * 0.7, i % 2 ? 0x7a2a1a : 0x2f4a6a);
    const gx = tx - 9, gz = tz - 1;
    this.prop('generator', gx, gz, rot);
    this.loops.push(G.audio.startLoop('generator', { position: V(gx, heightAt(gx, gz) + 0.5, gz), volume: 0.7 }));
    this.prop('tent', p.x - 18, p.z - 14, 0.2, { args: [0x6a6450] });
    I.addCrate(V(p.x - 18, heightAt(p.x - 18, p.z - 10.5), p.z - 10.5), 0.2, [['ammo_rifle', 15], ['canned_food', 1], ['bandage', 2]]);
    I.addNote(V(p.x - 16.5, heightAt(p.x - 16.5, p.z - 13) + 0.02, p.z - 13), ...NOTES.depot);
    const wx = p.x - 40, wz = p.z - 16;
    this.prop('watchtower', wx, wz, Math.PI * 0.9);
    // windsock pole at the strip threshold
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 6, 8), std(0xcccccc, 0.5, 0.6));
    pole.position.set(p.x + 60, heightAt(p.x + 60, p.z + 20) + 3, p.z + 20); pole.castShadow = true; G.scene.add(pole);
    const sock = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.6, 10, 1, true), new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.8, side: THREE.DoubleSide }));
    sock.rotation.z = Math.PI / 2; sock.position.set(pole.position.x + 0.8, pole.position.y + 2.7, pole.position.z);
    G.scene.add(sock); this.animated.push({ obj: sock, kind: 'sock', base: pole.position.clone(), phase: 0 });
    // four guards
    this.smuggler(wx, wz, { y: heightAt(wx, wz) + 4.8, camp: 'depot', weapon: 'rifle', stationary: true });
    this.smuggler(tx - 2, tz + 6, { camp: 'depot', weapon: 'rifle', patrolRadius: 14 });
    this.smuggler(p.x - 10, p.z + 8, { camp: 'depot', weapon: 'pistol', patrol: [V(p.x - 70, 0, p.z + 6), V(p.x + 40, 0, p.z + 12), V(p.x + 60, 0, p.z - 2), V(p.x - 30, 0, p.z - 4)].map((v) => v.setY(heightAt(v.x, v.z))) });
    this.smuggler(p.x - 22, p.z - 8, { camp: 'depot', weapon: 'rifle', patrolRadius: 12 });
  }

  // -------------------------------------------------------------- Lighthouse Point (aileron)
  lighthouse() {
    const G = this.G, I = G.interact, p = poi('lighthouse');
    const lx = 270, lz = -432;
    const lh = this.prop('lighthouse', lx, lz, 0.4);
    this.campCenters.push({ x: lx, z: lz, r: 40 });
    // the dead lamp gets a faint red glow so the tower reads at dusk
    const lamp = lh.getObjectByName?.('lamp');
    if (lamp) lamp.traverse((o) => { if (o.isMesh && o.material) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0xff3010); o.material.emissiveIntensity = 0.6; } });
    // the aileron landed in the rocks just below the tower
    const ax = p.x - 9, az = p.z + 12;
    I.spawnPickup('part_aileron', 1, V(ax, heightAt(ax, az) + 0.05, az), { rotY: 0.5 });
    I.addNote(V(lx + 1.2, heightAt(lx + 1.2, lz + 0.4) + 0.62, lz + 0.4), ...NOTES.lighthouse);
    I.addCrate(V(lx + 5, heightAt(lx + 5, lz + 5), lz + 5), 0.8, [['ammo_rifle', 12], ['bottled_water', 1]]);
    // a sniper on the gallery and one spotter below
    const ga = 0.9;
    this.smuggler(lx + Math.cos(ga) * 1.9, lz + Math.sin(ga) * 1.9, { y: heightAt(lx, lz) + 17.8, role: 'sniper', camp: 'lighthouse', weapon: 'rifle' });
    this.smuggler(lx - 6, lz + 8, { camp: 'lighthouse', weapon: 'pistol', patrolRadius: 12 });
  }

  // Sulfur round a fumarole: a lumpy crust draped over the ground, needle-yellow at the throat, bleached and ochre
  // further out, breaking up into flecks at the rim (alpha per vertex, noise per pixel).
  sulfurCrust(x, z, seed) {
    const G = this.G;
    this.sulfurMat ||= (() => {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.93, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      m.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSul;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vSul = position;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          varying vec3 vSul; float sh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
          float sn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sh(i), sh(i + vec2(1, 0)), f.x), mix(sh(i + vec2(0, 1)), sh(i + vec2(1, 1)), f.x), f.y); }`)
          .replace('#include <color_fragment>', `#include <color_fragment>
          { float a = sn(vSul.xz * 3.1), b = sn(vSul.xz * 9.0 + 4.0), c = sn(vSul.xz * 34.0), d = sn(vSul.xz * 110.0);
            float k = a * 0.4 + b * 0.32 + c * 0.2 + d * 0.08; diffuseColor.a = smoothstep(0.0, 0.16, diffuseColor.a - k * 0.95 + 0.06);
            diffuseColor.rgb *= 0.55 + 0.55 * c + 0.35 * d; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.47, 0.38), smoothstep(0.55, 0.8, b) * 0.55); }`);
      };
      return m;
    })();
    // the flattest ground within reach of the vent; on a steep wall there is none, and the crust would only smear
    let best = null; for (let i = 0; i < 60; i++) { const a = i * 2.4, r = Math.sqrt(i) * 1.1, sx = x + Math.cos(a) * r, sz = z + Math.sin(a) * r, k = Math.max(slopeAt(sx, sz), slopeAt(sx + 1.6, sz), slopeAt(sx - 1.6, sz), slopeAt(sx, sz + 1.6), slopeAt(sx, sz - 1.6)) + r * 0.004; if (!best || k < best.k) best = { k, sx, sz }; }
    if (best.k > 0.16) return; x = best.sx; z = best.sz;
    const rnd = mulberry32(seed * 977 + 13), R = 1.7 + rnd() * 1.3, NR = 11, NA = 30, y0 = heightAt(x, z), pos = [], col = [], idx = [], ph = [rnd() * 6, rnd() * 6, rnd() * 6];
    const c0 = [0.42, 0.31, 0.04], c1 = [0.36, 0.3, 0.13], c2 = [0.2, 0.12, 0.05];
    for (let j = 0; j <= NR; j++) for (let i = 0; i <= NA; i++) {
      const a = i / NA * 6.2832, t = j / NR, r = R * t * (1 + 0.2 * Math.sin(a * 2 + ph[0]) + 0.12 * Math.sin(a * 5 + ph[1])), px = Math.cos(a) * r, pz = Math.sin(a) * r;
      const lump = (0.5 + 0.5 * Math.sin(px * 7 + ph[2]) * Math.cos(pz * 6 + ph[0])) * 0.06 * (1 - t) + 0.05 * Math.exp(-(((t - 0.16) / 0.08) ** 2));
      pos.push(px, heightAt(x + px, z + pz) - y0 + 0.02 + lump, pz);
      const m = t < 0.4 ? t / 0.4 : (t - 0.4) / 0.6, A = t < 0.4 ? c0 : c1, B = t < 0.4 ? c1 : c2, thr = t < 0.07 ? 0.2 : 1; col.push(...A.map((v, k) => (v + (B[k] - v) * m) * thr), 1.15 * (1 - t ** 1.7));
    }
    for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + NA + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); geo.setIndex(idx); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.sulfurMat); mesh.position.set(x, y0, z); mesh.receiveShadow = true; mesh.updateMatrix(); mesh.matrixAutoUpdate = false; G.scene.add(mesh);
  }

  // -------------------------------------------------------------- The Caldera (magneto)
  caldera() {
    const G = this.G, I = G.interact;
    // cache on the western shelf, out of the fumes
    const s = this.findFlat(-24, -72, 0, 14, { maxSlope: 0.12, minH: 200 });
    const rot = 0.9;
    this.calderaSpot = { x: s.x, z: s.z, rot };
    this.campCenters.push({ x: s.x, z: s.z, r: 30 });
    this.prop('tent', s.x, s.z, rot, { args: [0x4a5232] });
    const [cx, cz] = this.local(s.x, s.z, rot, 2.6, 2.4);
    I.addCrate(V(cx, heightAt(cx, cz), cz), rot, [['part_magneto', 1], ['medkit', 1]], {
      label: 'Search green crate',
      onLoot: () => G.ui.notify('Magneto recovered', 'item', 'part_magneto'),
    });
    const [nx, nz] = this.local(s.x, s.z, rot, -1.6, 2.8);
    I.addNote(V(nx, heightAt(nx, nz), nz), ...NOTES.caldera);
    for (let i = 0; i < 2; i++) { const [bx, bz] = this.local(s.x, s.z, rot, -2.6, -1 + i * 0.7); this.barrel(bx, bz, 0x3d4a2a); }
    this.smuggler(s.x + 6, s.z + 4, { camp: 'caldera', weapon: 'rifle', patrolRadius: 12 });
    this.smuggler(s.x - 5, s.z + 9, { camp: 'caldera', weapon: 'pistol', patrolRadius: 9 });
    // sulfur vents ring the lava pit
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + 0.4, r = LAVA.r + 6 + (i % 3) * 5;
      const vx = LAVA.x + Math.cos(a) * r, vz = LAVA.z + Math.sin(a) * r;
      const vy = heightAt(vx, vz);
      const e = G.fx.addEmitter('steam', V(vx, vy + 0.2, vz), { rate: 0.6 + (i % 2) * 0.5 });
      this.vents.push({ x: vx, y: vy, z: vz, e });
      this.sulfurCrust(vx, vz, i);
    }
    // the gas column over the lava, visible across the island and lit from below at night
    G.fx.addEmitter('plume', V(LAVA.x, LAVA.level + 1, LAVA.z), { far: true, radius: LAVA.r * 0.55 });
    this.loops.push(G.audio.startLoop('lava', { position: V(LAVA.x, LAVA.level, LAVA.z), volume: 1 }));
  }

  // -------------------------------------------------------------- Smugglers' Cove (propeller, boss)
  cove() {
    const G = this.G, I = G.interact, p = poi('smugglers_cove');
    const cx = 448, cz = 60;
    this.campCenters.push({ x: cx, z: cz, r: 70 });
    // dock out into the cove, boat moored alongside
    this.prop('dock', 482, 60, Math.PI / 2, { y: 0.6 });
    const boat = mk('speedboat');
    boat.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    boat.position.set(501, 0, 63.4); boat.rotation.y = Math.PI / 2 + 0.03; G.scene.add(boat);
    this.animated.push({ obj: boat, kind: 'boat', base: boat.position.clone(), phase: 0, rot: boat.rotation.y });
    const boat2 = mk('speedboat');
    boat2.position.set(509, 0, 56.6); boat2.rotation.y = Math.PI / 2 - 0.05; G.scene.add(boat2);
    this.animated.push({ obj: boat2, kind: 'boat', base: boat2.position.clone(), phase: 2.1, rot: boat2.rotation.y });
    // shacks on stilts
    this.prop('shack', cx - 8, cz - 22, 0.1);
    this.prop('shack', cx - 18, cz + 20, Math.PI - 0.15);
    this.prop('shack', cx + 14, cz + 26, Math.PI + 0.3);
    // the workbench with the propeller
    const wbx = cx + 12, wbz = cz - 6, wrot = -Math.PI / 2 + 0.2;
    this.prop('workbench', wbx, wbz, wrot);
    I.spawnPickup('part_propeller', 1, V(wbx, heightAt(wbx, wbz) + 0.97, wbz), { rotY: wrot, radius: 1.6 });
    // the buyer's crates and fuel
    for (let i = 0; i < 4; i++) {
      const [x, z] = this.local(cx, cz, 0.3, -2 + i * 1.15, -10);
      I.addCrate(V(x, heightAt(x, z), z), 0.3 + (i % 2) * 0.1, i === 1 ? [['ammo_rifle', 24], ['medkit', 1]] : i === 2 ? [['canned_food', 2], ['bottled_water', 2]] : [['ammo_pistol', 12]], { label: 'Search crate' });
    }
    for (let i = 0; i < 5; i++) this.barrel(cx + 20 + (i % 3) * 0.7, cz + 6 + Math.floor(i / 3) * 0.7, i % 2 ? 0x7a2a1a : 0x2f4a6a);
    this.prop('generator', cx - 4, cz - 15, 0.1);
    this.loops.push(G.audio.startLoop('generator', { position: V(cx - 4, 2, cz - 15), volume: 0.7 }));
    I.addNote(V(wbx + 0.5, heightAt(wbx, wbz) + 0.97, wbz - 0.6), ...NOTES.cove);
    I.addCampfire(V(cx - 2, heightAt(cx - 2, cz + 6), cz + 6), false);
    // watchtower over the beach
    const tx = cx - 26, tz = cz - 2;
    this.prop('watchtower', tx, tz, -Math.PI / 2);
    // the Red Tide
    this.smuggler(tx, tz, { y: heightAt(tx, tz) + 4.8, camp: 'cove', weapon: 'rifle', stationary: true });
    this.smuggler(cx - 6, cz + 12, { camp: 'cove', weapon: 'rifle', patrolRadius: 16 });
    this.smuggler(cx + 2, cz - 26, { camp: 'cove', weapon: 'pistol', patrolRadius: 14 });
    this.smuggler(492, 61, { camp: 'cove', weapon: 'rifle', patrol: [V(486, 1.6, 60), V(512, 1.6, 60)] });
    this.smuggler(cx - 30, cz + 30, { camp: 'cove', weapon: 'rifle', patrolRadius: 20 });
    this.smuggler(cx + 22, cz - 20, { camp: 'cove', weapon: 'pistol', patrolRadius: 12 });
    // Silas Rook guards his prize
    const boss = this.smuggler(wbx - 2.5, wbz + 1.5, { role: 'boss', camp: 'cove', weapon: 'rifle', name: 'Silas Rook', patrolRadius: 7 });
    boss.bossName = `Silas Rook · ${SMUGGLER_GANG}`;
    void p;
  }

  // -------------------------------------------------------------- loose loot across the island
  scatterLoot() {
    const I = this.G.interact, r = mulberry32(99);
    const spots = [
      [-140, 470, [['coconut', 2]]], [190, 500, [['coconut', 2], ['fiber', 3]]], [-260, 420, [['wood', 4], ['fiber', 4]]],
      [-180, 120, [['stone', 4]]], [120, 260, [['berries', 3]]], [260, 180, [['fiber', 5]]], [-80, 300, [['wood', 3]]],
      [330, -250, [['stone', 3], ['fiber', 2]]], [-420, -120, [['coconut', 2]]], [150, -250, [['berries', 4]]],
    ];
    for (const [x, z, items] of spots) {
      const h = heightAt(x, z);
      if (h < 0.3) continue;
      for (const [id, n] of items) I.spawnPickup(id, n, V(x + (r() - 0.5) * 3, h + 0.04, z + (r() - 0.5) * 3));
    }
    // a few weathered supply crates off the beaten path
    const crates = [[-300, 330, [['bandage', 2], ['canned_food', 1]]], [220, 320, [['bottled_water', 2]]], [-150, -200, [['arrow', 10], ['fiber', 4]]], [360, -120, [['canned_food', 1], ['ammo_pistol', 10]]]];
    for (const [x, z, items] of crates) {
      const s = this.findFlat(x, z, 0, 20, { maxSlope: 0.15, minH: 1 });
      I.addCrate(V(s.x, s.h, s.z), r() * 6, items, { label: 'Search weathered crate' });
    }
  }

  // -------------------------------------------------------------- boars and crabs
  wildlife() {
    const G = this.G, r = mulberry32(2024);
    const nearCamp = (x, z) => this.campCenters.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 20);
    let boars = 0, tries = 0;
    while (boars < 16 && tries++ < 900) {
      const a = r() * Math.PI * 2, d = 110 + r() * (coastRadius(a) - 150);
      const x = Math.cos(a) * d, z = -60 + Math.sin(a) * d;
      const h = heightAt(x, z);
      if (h < 6 || h > 170 || slopeAt(x, z) > 0.25 || nearCamp(x, z)) continue;
      G.ai.spawnAnimal('boar', V(x, h, z)); boars++;
    }
    let crabs = 0; tries = 0;
    while (crabs < 22 && tries++ < 1600) {
      const a = r() * Math.PI * 2, d = coastRadius(a) - 140 + r() * 200;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const h = heightAt(x, z);
      if (h < 0.25 || h > 2.4 || slopeAt(x, z) > 0.1 || nearCamp(x, z)) continue;
      G.ai.spawnAnimal('crab', V(x, h, z)); crabs++;
    }
    // a couple of crabs right by the wake-up beach
    for (const [x, z] of [[-14, 548], [44, 560], [5, 541]]) G.ai.spawnAnimal('crab', V(x, heightAt(x, z), z));
  }

  update(dt, time) {
    const G = this.G;
    for (const a of this.animated) {
      if (a.kind === 'boat') {
        const w = G.water ? G.water.waveHeight(a.base.x, a.base.z, time, 4) : 0;
        a.obj.position.y = a.base.y + w * 0.8 - 0.05;
        a.obj.rotation.set(Math.sin(time * 0.9 + a.phase) * 0.025, a.rot + Math.sin(time * 0.3 + a.phase) * 0.02, Math.sin(time * 1.1 + a.phase) * 0.04);
      } else if (a.kind === 'cloth') {
        a.obj.rotation.z = 0.15 + Math.sin(time * 1.7 + a.phase) * 0.12 * (0.5 + (G.weather?.state.wind ?? 0.6));
      } else if (a.kind === 'sock') {
        const wind = G.weather?.state.wind ?? 0.6;
        a.obj.rotation.set(0, Math.sin(time * 0.2) * 0.3, Math.PI / 2 - (1 - Math.min(1, wind)) * 0.9 + Math.sin(time * 3) * 0.05);
      }
    }
    this.outposts?.update(dt, time);
    this.sites?.update(dt, G.camera.position);
  }
}
