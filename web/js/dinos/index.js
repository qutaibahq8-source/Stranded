// All the prehistoric animals on the island: where the herds live, which of them are awake and drawn, what a ray or a
// blow hits, riding, saddles, and saving.
import * as THREE from 'three';
import { Dino, isAlive, isPlayer } from './dino.js';
import { SPECIES, KINDS, TAME_NAMES } from './species.js';
import { makeSaddle } from './saddle.js';
import { Rider } from './rider.js';
import { heightAt, waterLevelAt, slopeAt, coastRadius, LAND_EXTENT, LAVA, GRID } from '../world/heightfield.js';
import { POIS, ITEMS } from '../data.js';
import { clamp, damp, angleDiff } from '../util/noise.js';

const rnd = Math.random;
const START = { x: 20, z: 560 };                                     // where the castaway wakes up
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3(), _sph = new THREE.Sphere(), _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _Q = new THREE.Quaternion();
function seeded(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export class Creatures {
  constructor(G) { this.G = G; this.list = []; this.herds = []; this.rider = null; this.enemy = null; this.enemyT = 0; this.look = null; this.lookT = 0; this.spawnT = 90; this.third = true; this.zoom = 1; this.time = 0; }

  // ------------------------------------------------------------------ placing
  env(x, z) {
    const r = Math.hypot(x, z), a = Math.atan2(x, z); let camp = 99;
    for (const p of POIS) camp = Math.min(camp, Math.hypot(x - p.x, z - p.z) / p.radius);
    return { h: heightAt(x, z), slope: slopeAt(x, z), lava: Math.hypot(x - LAVA.x, z - LAVA.z) < 95, coast: coastRadius(a) - r, start: Math.hypot(x - START.x, z - START.z), camp };
  }
  findHome(kind, R, clear = 70, awayFrom = null, near = null) {
    const sp = SPECIES[kind];
    for (let i = 0; i < 900; i++) {
      let x = (R() * 2 - 1) * LAND_EXTENT, z = (R() * 2 - 1) * LAND_EXTENT; if (near) { const a = R() * 6.283, d = near[0] + (near[1] - near[0]) * R(); x = START.x + Math.cos(a) * d; z = START.z + Math.sin(a) * d; }
      if (heightAt(x, z) < .8 || waterLevelAt(x, z) > heightAt(x, z)) continue;
      const E = this.env(x, z); if (near ? E.slope > .2 || E.h < 1.6 : !sp.habitat(E)) continue;
      const need = i < 600 ? clear : clear * .45;
      if (this.herds.some((h) => h.members.length && Math.hypot(h.x - x, h.z - z) < (h.kind === kind ? need * 1.6 : need * .55))) continue;
      if (awayFrom && Math.hypot(awayFrom.x - x, awayFrom.z - z) < 210) continue;
      // room to stand: the ground round about is no cliff either
      let ok = true; for (let k = 0; k < 6 && ok; k++) { const a = k / 6 * 6.283, d = 9 + sp.bodyR || 9; if (slopeAt(x + Math.cos(a) * d, z + Math.sin(a) * d) > .38) ok = false; }
      if (ok) return { x, z };
    }
    return null;
  }
  spawnHerd(kind, R, o = {}) {
    const sp = SPECIES[kind], at = o.at || this.findHome(kind, R, o.near ? 30 : 70, o.awayFrom, o.near); if (!at) return null;
    const herd = { kind, x: at.x, z: at.z, members: [] }, n = o.n || sp.herd[0] + Math.floor(R() * (sp.herd[1] - sp.herd[0] + 1));
    // the further from the wreck, the stronger the animals
    const far = clamp(Math.hypot(at.x - START.x, at.z - START.z) / 900, 0, 1);
    for (let i = 0; i < n; i++) {
      let x = at.x, z = at.z;
      for (let t = 0; i && t < 10; t++) { const a = R() * 6.283, d = sp.body[0][1] * 2.4 + R() * (6 + sp.hp / 90); x = at.x + Math.cos(a) * d; z = at.z + Math.sin(a) * d; if (heightAt(x, z) > waterLevelAt(x, z) + .3 && slopeAt(x, z) < .3) break; x = at.x; z = at.z; }
      const [a, b] = sp.levels, L = Math.round(a + (b - a) * clamp(far * .75 + Math.pow(R(), 1.6) * .5 - .12, 0, 1));
      const d = new Dino(this, kind, new THREE.Vector3(x, heightAt(x, z), z), Math.max(1, L), { yaw: R() * 6.283, size: .92 + R() * .16, sex: R() < .5 ? 'male' : 'female' });
      d.home.set(at.x, 0, at.z); d.herd = herd; herd.members.push(d); this.list.push(d);
    }
    this.herds.push(herd); return herd;
  }
  populate(seed = 20261) {
    const R = seeded(seed);
    // gentle company within sight of the beach, before anything with teeth
    for (const [k, near] of [['dodo', [45, 110]], ['dodo', [70, 150]], ['para', [110, 190]]]) this.spawnHerd(k, R, { near });
    for (const k of ['rex', 'bronto', 'trike', 'para', 'raptor', 'ptera', 'dodo']) for (let i = 0; i < SPECIES[k].groups; i++) this.spawnHerd(k, R); }
  clear() { if (this.rider) this.dismount(true); for (const d of this.list) this.remove(d); this.list = []; this.herds = []; this.enemy = null; this.look = null; }
  remove(d) { this.G.scene.remove(d.root); d.root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.dispose(); if (o.isMesh && o.material && !o.userData.shared) o.material.dispose(); }); d.removed = true; }
  freshName() { const used = new Set(this.list.map((d) => d.name)); const free = TAME_NAMES.filter((n) => !used.has(n)); return free.length ? free[(rnd() * free.length) | 0] : `Friend ${used.size}`; }

  // ------------------------------------------------------------------ looking around
  nearest(d, r, pred) { let best = null, bd = r; for (const o of this.list) { if (o === d || o.removed) continue; const q = o.pos.distanceTo(d.pos) - o.bodyR * .5; if (q < bd && pred(o)) { bd = q; best = o; } } return best; }
  // what a hunter would go for now
  findPrey(d) {
    const G = this.G, P = G.player, sp = d.sp; let best = null, bs = 1e9;
    const see = d.tamed || this.peace ? 0 : d.senses();
    if (see > 0 && d.distP < see && !(P.mount && P.mount.sp.hp > sp.hp * 1.6) && d.sees(P)) { best = P.mount || P; bs = d.distP * .8; }
    if (d.distP > 280 && !d.tamed) return best;
    const R = sp.sight * (d.tamed ? .55 : .7), hungry = d.hunger > .4 || d.tamed;
    for (const o of this.list) {
      if (o === d || !o.alive || o.ko || (d.tamed && o.tamed) || (o.kind === d.kind && !o.tamed && !d.tamed)) continue;
      if (!hungry && !o.tamed) continue;
      if (o.sp.hp > sp.hp * (d.herd && d.herd.members.length > 2 ? 2 : 1.35) || (o.flying && !d.flying)) continue;
      const q = o.pos.distanceTo(d.pos); if (q > R || q > bs) continue;
      if (d.sees(o)) { best = o; bs = q; }
    }
    for (const a of G.ai.agents) {
      if (!a.alive || (a.kind !== 'smuggler' && !hungry) || a.kind === 'crab') continue;
      const q = a.pos.distanceTo(d.pos); if (q > R * .8 || q > bs) continue;
      if (d.sees(a)) { best = a; bs = q; }
    }
    return best;
  }
  // an animal a guard has reason to shoot at
  threat(a, r = 34) { return this.nearest(a, r, (d) => d.alive && !d.ko && (d.target === a || (d.sp.temper === 'hunter' && !d.tamed) || (d.tamed && (d.stance !== 'passive' || d.rider) && d.pos.distanceTo(a.pos) < 20))); }
  provoke(agent, d) { agent.beast = d; if (d.rider) { agent.awareness = 1; agent.alert?.(true); } }
  batter(d) { this.G.building?.batter?.(d); }

  // Nearest animal on a ray. opts.dead: carcasses too.
  raycast(o, dir, maxDist, opts = {}) {
    let best = null, bt = maxDist;
    for (const d of this.list) {
      if ((!d.alive && !opts.dead) || d.removed || d === opts.skip || d === this.rider) continue;
      const R = d.sp.tall * d.size * 1.35 + d.bodyR, x = d.pos.x - o.x, y = d.pos.y + d.hipY - o.y, z = d.pos.z - o.z, t = clamp(x * dir.x + y * dir.y + z * dir.z, 0, maxDist);
      if ((x - dir.x * t) ** 2 + (y - dir.y * t) ** 2 + (z - dir.z * t) ** 2 > R * R) continue;
      const live = d.root.visible;
      for (const [j, r0, part] of live ? d.sp.hits : [['hips', d.sp.body[0][1], 'body']]) {
        const r = r0 * d.size + (opts.fat || 0);
        if (live) d.rig.joint(j, _w); else _w.set(d.pos.x, d.pos.y + d.hipY, d.pos.z);
        const lx = o.x - _w.x, ly = o.y - _w.y, lz = o.z - _w.z, b = lx * dir.x + ly * dir.y + lz * dir.z, c = lx * lx + ly * ly + lz * lz - r * r, q = b * b - c;
        if (q < 0) continue;
        const h = Math.max(0, -b - Math.sqrt(q)); if (-b + Math.sqrt(q) < 0 || h >= bt) continue;
        bt = h; best = { agent: d, dino: d, t: h, part, point: new THREE.Vector3(o.x + dir.x * h, o.y + dir.y * h, o.z + dir.z * h) };
      }
    }
    if (best) best.agent.lastPart = best.part;
    return best;
  }

  // keeps the player (or anything else with a position) out of the animals
  pushOut(pos, r, skip = null) {
    for (const d of this.list) {
      if (d === skip || d.removed || d.flying) continue;
      const dx = pos.x - d.pos.x, dz = pos.z - d.pos.z, R = d.sp.tall * d.size * 1.1 + 1.5; if (dx * dx + dz * dz > R * R) continue;
      if (pos.y > d.pos.y + d.sp.tall * d.size * .8 || pos.y < d.pos.y - 2.5) continue;
      const s = Math.sin(d.yaw), c = Math.cos(d.yaw), flat = !d.alive || d.ko ? .62 : 1;
      for (const [at, cr] of d.sp.body) {
        let x, z; if (typeof at === 'string') { if (!d.root.visible) continue; d.rig.joint(at, _w); x = _w.x; z = _w.z; } else { x = d.pos.x + s * at * d.size; z = d.pos.z + c * at * d.size; }
        const ox = pos.x - x, oz = pos.z - z, q = Math.hypot(ox, oz), m = cr * d.size * flat + r;
        if (q < m && q > 1e-4) { pos.x = x + ox / q * m; pos.z = z + oz / q * m; }
      }
    }
  }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const G = this.G, cam = G.camera, P = G.player; this.time += dt;
    this.peace = G.state !== 'playing'; if (this.peace) for (const d of this.list) { if (d.target === P) d.target = null; if (d.foe === P) d.foe = null; }
    this.enemyT = Math.max(0, this.enemyT - dt); if (this.enemy && !isAlive(this.enemy)) this.enemy = null;
    _fr.setFromProjectionMatrix(_pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const VD = (G.settings.viewDistance || 1600) / 1600;
    for (const d of this.list) {
      // drawn only when it can be seen (or its shadow can)
      const dist = d.pos.distanceTo(cam.position); _sph.center.set(d.pos.x, d.pos.y + d.hipY, d.pos.z); _sph.radius = d.sp.tall * d.size * 1.3 + 1;
      const vis = dist < d.sp.view * clamp(VD, .55, 1.3) && (dist < 26 || _fr.intersectsSphere(_sph));
      if (vis !== d.root.visible) { d.root.visible = vis; d.root.matrixWorldAutoUpdate = vis; if (vis) { d.root.position.copy(d.pos); d.root.rotation.y = d.yaw; d.root.updateMatrixWorld(true); } }
      if (vis) this.setLOD(d, dist);
      // far animals think and move in bigger steps
      if (!vis && d.distP > 200 && !d.rider) { d.lazy = (d.lazy || 0) + dt; if (d.lazy < .35) continue; const t = Math.min(d.lazy, .6); d.lazy = 0; d.update(t); continue; }
      d.update(dt);
    }
    // animals do not stand in one another
    const L = this.list;
    for (let i = 0; i < L.length; i++) { const a = L[i]; if (a.distP > 140 || !a.alive || a.flying) continue; for (let k = i + 1; k < L.length; k++) { const b = L[k]; if (!b.alive || b.flying || b.distP > 150) continue; const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, m = (a.bodyR + b.bodyR) * 1.15, q = dx * dx + dz * dz; if (q > m * m || q < 1e-4) continue; const r = Math.sqrt(q), o = (m - r) * .5 * Math.min(1, dt * 8), wa = b.sp.hp / (a.sp.hp + b.sp.hp); a.pos.x -= dx / r * o * wa * 2; a.pos.z -= dz / r * o * wa * 2; b.pos.x += dx / r * o * (1 - wa) * 2; b.pos.z += dz / r * o * (1 - wa) * 2; } }
    if (L.some((d) => d.removed)) this.list = L.filter((d) => !d.removed);
    this.repopulate(dt);
    this.updateLook(dt);
    if (P.mount && !P.mount.alive) this.dismount(true);
  }
  setLOD(d, dist) {
    const L = d.lods; if (!L) return; const k = dist > d.sp.lod * 2.6 ? 2 : dist > d.sp.lod ? 1 : 0; if (k === d.lod) return; d.lod = k;
    for (let i = 0; i < L.length; i++) for (const m of L[i]) m.visible = i === k;
  }
  // herds that were wiped out come back after a while, somewhere out of sight
  repopulate(dt) {
    this.spawnT -= dt; if (this.spawnT > 0) return; this.spawnT = 75;
    for (const h of this.herds) h.members = h.members.filter((d) => d.alive && !d.tamed && !d.removed);
    this.herds = this.herds.filter((h) => h.members.length);
    const k = KINDS[(rnd() * KINDS.length) | 0], n = this.herds.filter((h) => h.kind === k).length;
    if (n < SPECIES[k].groups) this.spawnHerd(k, rnd, { awayFrom: this.G.player.pos });
  }

  // the animal under the crosshair: its name, level and condition are shown
  updateLook(dt) {
    this.lookT -= dt; if (this.lookT > 0) return; this.lookT = .1;
    const G = this.G, P = G.player; this.look = null;
    if (P.dead || G.state !== 'playing' || P.mount) return;
    const e = P.eyePos(_v), f = P.forward(_f), h = this.raycast(e, f, 48, { dead: true, fat: .12 }); if (!h) return;
    h.dino.lastPart = null;
    const w = G.collision.raycast(e, f, h.t, { step: .8 }); if (w >= 0 && w < h.t - 1) return;
    this.look = h.dino; this.lookD = h.t;
  }
  // what pressing E (or G) would do to the animal in front
  interactable() {
    const d = this.look; if (!d || this.lookD > 2.7 + d.bodyR * .7) return null;
    const G = this.G;
    if (!d.alive) return { dino: d, label: () => `Harvest the ${d.sp.name}`, onUse: () => this.carve(d, null, d.headPos(_v).clone()) };
    if (d.ko) return { dino: d, label: () => (d.tameK > 0 ? `Feed the ${d.sp.name} (${Math.round(d.tameK * 100)}% tamed)` : `Feed the unconscious ${d.sp.name}`), onUse: () => G.openCreature(d) };
    if (!d.tamed) return null;
    if (d.saddled) return { dino: d, label: () => `Ride ${d.name}`, alt: 'Manage', onUse: () => this.mount(d), onAlt: () => G.openCreature(d) };
    return { dino: d, label: () => `${d.name} the ${d.sp.name}`, onUse: () => G.openCreature(d), onAlt: () => G.openCreature(d) };
  }

  // a blow at a carcass with a tool (or bare hands)
  carve(d, tool, point) {
    const G = this.G, got = d.carve(tool);
    if (!got) { G.ui.notify('Nothing left to take', 'info'); return false; }
    const left = G.giveItem(got[0], got[1]);
    if (left) G.interact.spawnPickup(got[0], left, G.player.pos.clone());
    G.audio.play('hit_flesh', { position: point, volume: .7 }); G.fx.impact(point, null, 'flesh');
    G.floaters?.text(point, `+${got[1]} ${ITEMS[got[0]]?.name || got[0]}`, 'good');
    G.bus.emit('harvest', { id: got[0], count: got[1], from: d.kind });
    return true;
  }

  // the player struck something: tamed animals with orders to fight join in
  struck(a) { if (a.alive && !a.tamed && a !== this.rider) { this.enemy = a; this.enemyT = 14; } }
  orderAll(order) {
    const G = this.G, near = this.list.filter((d) => d.tamed && d.alive && d.distP < 90 && !d.rider); if (!near.length) { G.ui.notify('No tamed animals close enough to hear you', 'info'); return; }
    for (const d of near) { d.order = order; if (order === 'stay') d.home.copy(d.pos); d.setState('idle', .3); d.target = null; }
    G.audio.play('whistle', { pitch: order === 'stay' ? .82 : 1.08, volume: .8 });
    G.ui.notify(order === 'stay' ? `Stay! (${near.length})` : `Follow me! (${near.length})`, 'info', 'paw');
  }

  // ------------------------------------------------------------------ saddles and riding
  fitSaddle(d) { if (d.saddle) return; const s = makeSaddle(d); if (s) { d.saddle = s; d.rig.b.chest.add(s.group); } }
  takeSaddle(d) { if (!d.saddle) return; d.saddle.group.removeFromParent(); d.saddle = null; }
  mount(d) {
    const G = this.G, P = G.player; if (P.mount || !d.alive || !d.tamed || !d.sp.ride) return;
    this.fitSaddle(d); this.rider = d; d.rider = true; P.mount = d; d.target = null; d.foe = null; d.setState('idle', 1); d.rig.act = null; d.mountT = 0;
    P.yaw = d.yaw + Math.PI; P.pitch = -.12; P.crouched = false; P.vel.set(0, 0, 0); this.camK = 0; this.camD = 0;
    G.weapons.equip(-1); G.weapons.vm.visible = false;
    this.body ||= new Rider(G); this.body.attach(d);
    G.audio.play('bandage', { volume: .5, pitch: .7 }); d.voice(d.sp.calls[0], 1.1, .7);
    if (!G.stats.ridden) G.ui.notify(d.sp.flies ? 'Space: take off and climb · C: descend · W: fly where you look · Shift: faster · E: get down' : 'W A S D: ride · Shift: run · Left click: attack · V: change view · E: get down', 'info', 'paw');
    G.stats.ridden = (G.stats.ridden || 0) + 1; G.bus.emit('dino:mounted', { dino: d });
  }
  dismount(force = false) {
    const G = this.G, P = G.player, d = this.rider; if (!d) return false;
    const g = Math.max(heightAt(d.pos.x, d.pos.z), waterLevelAt(d.pos.x, d.pos.z));
    if (!force && d.flying && d.pos.y - g > 3.5) { G.ui.notify('Land first: hold C to come down', 'warn'); return false; }
    this.rider = null; d.rider = false; P.mount = null; this.body?.detach(); d.riderLook = null;
    if (d.flying && d.pos.y - g <= 3.5) { d.flying = false; d.airborne = false; d.setGround(); }
    // step down on whichever side there is room
    const r = d.bodyR + .7; let best = null;
    for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI * .75, -Math.PI * .75, Math.PI, 0]) { const x = d.pos.x + Math.sin(d.yaw + a) * r, z = d.pos.z + Math.cos(d.yaw + a) * r, h = G.collision.groundAt(x, z, d.pos.y + 1); if (Math.abs(h - d.pos.y) < 1.6) { best = [x, h, z]; break; } }
    if (best && !(d.flying && force)) P.pos.set(...best); else P.pos.copy(d.pos);
    P.vel.set(0, 0, 0); P.lastAirY = P.pos.y; P.airborneTime = 0; P.eye = 1.65; P.pitch = clamp(P.pitch, -1.2, 1.2);
    d.home.copy(d.pos); d.setState('idle', 2); G.weapons.vm.visible = true;
    if (!force) G.audio.play('land', { volume: .4 });
    return true;
  }

  // the player's input moves the animal; runs from Player.update
  ride(dt, input, active) {
    const G = this.G, P = G.player, d = this.rider, sp = d.sp, R = sp.ride; d.mountT += dt;
    let mx = 0, mz = 0;
    if (active) { if (input.isDown('KeyW')) mz -= 1; if (input.isDown('KeyS')) mz += 1; if (input.isDown('KeyA')) mx -= 1; if (input.isDown('KeyD')) mx += 1; if (!mx && !mz && input.move?.active) { mx = input.move.x; mz = input.move.z; } }
    const push = Math.min(1, Math.hypot(mx, mz)), fast = active && input.isDown('ShiftLeft') && push > .2 && !d.spent, up = active && input.isDown('Space'), dn = active && (input.isDown('KeyC') || input.isDown('ControlLeft'));
    const camYaw = P.yaw + Math.PI, want = camYaw + (push > .1 ? Math.atan2(-mx, -mz) : 0);
    const top = (fast ? (d.flying ? R.sprint : R.run) : d.flying ? R.fly : Math.min(R.run * .62, sp.walk * 3.4)) * d.fast * (d.carry || 1);
    if (d.stamina <= 0 && !d.spent) { d.spent = true; if (d.flying) G.ui.notify(`${d.name} is exhausted and has to land`, 'warn', 'paw'); } if (d.spent && d.stamina > d.maxStamina * .3) d.spent = false;
    if (d.flying) {
      const g = Math.max(heightAt(d.pos.x, d.pos.z), waterLevelAt(d.pos.x, d.pos.z)), alt = d.pos.y - g;
      d.stamina = Math.max(0, d.stamina - (fast ? 7 : push > .1 ? 2.4 : 1.6) * dt);
      if (push > .1) d.turnTo(want, dt, .85); else d.turnRate = damp(d.turnRate, 0, 3, dt);
      const back = mz > .3;
      d.speed = damp(d.speed, push > .1 && !back ? top * clamp(1.2 - Math.abs(angleDiff(d.yaw, want)) * .6, .3, 1) : 0, push > .1 ? 1.1 : .9, dt);
      let vy = push > .1 && !back ? Math.sin(P.pitch + .10) * d.speed : 0; if (up) vy += 5.5; if (dn) vy -= 6.5; if (d.spent) vy = Math.min(vy, -4);
      if (d.pos.y > 330) vy = Math.min(vy, -1.5);
      d.vy = damp(d.vy, clamp(vy, -15, 9), 2.4, dt); d.flapK = clamp(.25 + d.vy * .16 + (d.speed < 5 ? .75 : 0) + (fast ? .45 : 0), .03, 1.2);
      d.pos.x += Math.sin(d.yaw) * d.speed * dt; d.pos.z += Math.cos(d.yaw) * d.speed * dt; d.pos.y += d.vy * dt;
      G.collision.resolve(d.pos, .8, 1.2, .5, d);
      const r = Math.hypot(d.pos.x, d.pos.z), lim = GRID.half + 120; if (r > lim) { d.pos.x *= lim / r; d.pos.z *= lim / r; if (!(this.warnT > 0)) { this.warnT = 8; G.ui.notify(`${d.name} will not fly further out to sea`, 'warn', 'paw'); } } this.warnT = Math.max(0, (this.warnT || 0) - dt);
      const gg = G.collision.groundAt(d.pos.x, d.pos.z, d.pos.y + .6), fl = Math.max(gg, waterLevelAt(d.pos.x, d.pos.z) + .5);
      if (d.pos.y <= fl + .05) { const sea = waterLevelAt(d.pos.x, d.pos.z) > gg + .3; d.pos.y = fl; if (sea) d.vy = Math.max(d.vy, d.spent ? 1 : 0); else if (d.vy <= .1 && d.mountT > 1) { d.flying = false; d.vy = 0; d.speed = Math.min(d.speed, R.run); G.audio.play('land', { volume: .5 }); } }
      void alt;
    } else {
      if (fast && d.speed > sp.walk) d.stamina = Math.max(0, d.stamina - 10 * dt);
      if (push > .1) d.walk(d.pos.x + Math.sin(want) * 10, d.pos.z + Math.cos(want) * 10, top * Math.max(.35, push), dt, true); else d.walk(0, 0, 0, dt, true);
      // steep rock stops even the strong ones
      const ahead = 1.2 + d.bodyR, h0 = d.ground(d.pos.x, d.pos.z, d.pos.y + .5), h1 = d.ground(d.pos.x + Math.sin(d.yaw) * ahead, d.pos.z + Math.cos(d.yaw) * ahead, d.pos.y + .8); if ((h1 - h0) / ahead > 1.15 && d.speed > .5) d.speed *= Math.exp(-9 * dt);
      if (sp.flies && up && d.stamina > 12 && !d.spent) { d.flying = true; d.airborne = false; d.vy = 6; d.mountT = 0; G.audio.play('wing_beat', { position: d.pos }); }
      else if (R.jump && up && !d.airborne && d.stamina > 10) { d.airborne = true; d.vy = R.jump; d.stamina -= 10; G.audio.play('jump', { position: d.pos, pitch: .6 }); }
      if (d.airborne) { d.vy -= 16 * dt; d.pos.y += d.vy * dt; const g = d.ground(d.pos.x, d.pos.z, d.pos.y + .4); if (d.pos.y <= g && d.vy < 0) { const v = -d.vy; d.pos.y = g; d.airborne = false; d.vy = 0; if (v > 15) d.takeDamage((v - 15) * 9, null, null, 'fall'); G.audio.play('dino_step', { position: d.pos, volume: .4 }); } }
      else { const g = d.ground(d.pos.x, d.pos.z, d.pos.y + .3); if (d.prevY != null && d.prevY - g > .7 && d.speed > 2) { d.pos.y = d.prevY; d.airborne = true; d.vy = 0; } }
      d.prevY = d.airborne ? null : d.pos.y;
    }
    // attacks
    if (active && d.cool <= 0 && !d.rig.acting) {
      if (input.mouse.leftPressed || (input.mouse.left && d.mountT > .5)) this.rideAttack(d, sp.attacks[0]);
      else if (input.mouse.rightPressed) { if (sp.attacks.includes('slash')) this.rideAttack(d, 'slash'); else { const c = sp.calls[sp.calls.length - 1]; d.voice(c); d.rig.play('roar'); d.cool = 4; for (const o of this.list) if (!o.tamed && o.alive && !o.ko && o.sp.hp < sp.hp * .6 && o.pos.distanceTo(d.pos) < 38) { o.fear = 6; o.fearPos.copy(d.pos); } } }
    }
    if (d.strikeT <= 0 && this.swing === d && d.cool < 1e9) this.swing = null;
  }
  rideAttack(d, kind) {
    const G = this.G, R = d.sp.reach * d.size + 1.4; let best = null, bs = 1e9;
    const consider = (o, r) => { const dx = o.pos.x - d.pos.x, dz = o.pos.z - d.pos.z, q = Math.hypot(dx, dz) - r; if (q > R || Math.abs(o.pos.y - d.pos.y) > d.sp.tall + 2) return; const a = Math.abs(angleDiff(d.sp.tailHits ? d.yaw + Math.PI : d.yaw, Math.atan2(dx, dz))); if (a > (d.sp.tailHits ? 2.2 : 1.15) && q > .4) return; const s = q + a * 1.5; if (s < bs) { bs = s; best = o; } };
    for (const o of this.list) if (o !== d && o.alive && !o.tamed) consider(o, o.bodyR);
    for (const a of G.ai.agents) if (a.alive) consider(a, .4);
    d.attack(best, kind); d.cool = d.sp.cool * .72;
    if (best) { this.enemy = best; this.enemyT = 20; } else d.freeSwing = true;
  }

  // camera while riding: behind the animal, or from the saddle
  rideCamera(dt) {
    const G = this.G, P = G.player, d = this.rider, cam = G.camera, [D, H] = d.sp.ride.cam, s = d.size;
    d.animateSeat?.(); const seat = d.saddle.seat.getWorldPosition(_v); P.pos.set(seat.x, seat.y - .55, seat.z); P.eye = 1.25;
    this.camK = damp(this.camK, this.third ? 1 : 0, 6, dt); this.body.setVisible(this.camK > .25);
    const f = P.forward(_f), dist = D * s * this.zoom * (d.flying ? 1.25 : 1) * (.55 + .45 * this.camK);
    _w.copy(seat); _w.y += this.third ? H * s * .55 + .5 : .82;
    // smoothed so that the gait does not shake the picture
    this.camP = this.camP && this.camP.distanceTo(_w) < 6 ? this.camP.set(_w.x, damp(this.camP.y, _w.y, 9, dt), _w.z) : _w.clone();
    if (this.camK < .02) { cam.position.copy(this.camP); }
    else {
      const back = _w.copy(f).negate(), c = this.camP; let L = dist * this.camK;
      const hit = G.collision.raycast(c, back, L + .4, { step: .5 }); if (hit >= 0) L = Math.max(.6, hit - .4);
      this.camD = L < this.camD || !this.camD ? L : damp(this.camD, L, 3, dt);
      cam.position.copy(c).addScaledVector(back, this.camD); const g = Math.max(heightAt(cam.position.x, cam.position.z), waterLevelAt(cam.position.x, cam.position.z)) + .35; if (cam.position.y < g) cam.position.y = g;
    }
    const sh = P.shake * P.shake; cam.position.y += (rnd() - .5) * sh * .1;
    cam.rotation.set(P.pitch, P.yaw, 0, 'YXZ');
    const fov = G.settings.fov + clamp((d.speed - 7) * .7, 0, 9); if (Math.abs(cam.fov - fov) > .05) { cam.fov = damp(cam.fov, fov, 4, dt); cam.updateProjectionMatrix(); }
    this.body.update(dt, d);
  }

  // ------------------------------------------------------------------ for the map, the compass and the HUD
  tamed() { return this.list.filter((d) => d.tamed && d.alive); }
  hud() {
    const d = this.rider; if (d) return { ride: { name: d.name, species: d.sp.name, level: d.level, health: d.health / d.maxHealth, stamina: d.stamina / d.maxStamina, points: d.points, flying: d.flying } };
    const o = this.look; if (!o) return null;
    return { tag: { name: o.label, species: o.tamed ? o.sp.name : o.sp.latin, level: o.level, sex: o.sex, health: o.alive ? o.health / o.maxHealth : 0, torpor: o.ko || o.torpor > 1 ? o.torpor / o.maxTorpor : null, tame: o.ko ? o.tameK : null, dead: !o.alive, tamed: o.tamed, temper: o.sp.temper, state: !o.alive ? 'Dead' : o.ko ? 'Unconscious' : o.tamed ? (o.order === 'stay' ? 'Staying' : 'Following') : null, distance: this.lookD } };
  }

  // ------------------------------------------------------------------ saving
  serialize() { return { v: 1, list: this.list.filter((d) => d.alive && !d.removed).map((d) => ({ ...d.save(), h_: this.herds.indexOf(d.herd) })), riding: this.rider ? this.list.filter((d) => d.alive && !d.removed).indexOf(this.rider) : -1 }; }
  reset() { this.clear(); this.populate(); }
  load(s) {
    if (!s || s.v !== 1) { this.reset(); return; }
    this.clear(); const herds = new Map();
    for (const e of s.list) { if (!SPECIES[e.k]) continue; const d = Dino.load(this, e); this.list.push(d); if (!e.t && e.h_ >= 0) { let h = herds.get(e.h_); if (!h) { h = { kind: e.k, x: d.home.x, z: d.home.z, members: [] }; herds.set(e.h_, h); this.herds.push(h); } d.herd = h; h.members.push(d); } }
  }
}
void isPlayer; void _Q;
