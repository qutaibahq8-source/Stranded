// Smugglers (Red Tide), wild boars and coconut crabs.
import * as THREE from 'three';
import { makeCreature } from './creatures.js';
import { cloneAssetUnique, cloneAsset } from './assets.js';
import { heightAt, waterLevelAt } from './world/heightfield.js';
import { DIFFICULTIES } from './data.js';
import { damp, angleDiff, clamp, mulberry32 } from './util/noise.js';
import { CharacterRig, charactersReady, SMUGGLER_MODELS, BOSS_MODEL, SHIRT_TINTS, PANTS_TINTS } from './characters.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _e = new THREE.Euler(), _q = new THREE.Quaternion();
const _frustum = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere();
const rnd = mulberry32(8080);
const JOINTS = ['hips', 'spine', 'chest', 'neck', 'head', 'upper_arm_l', 'forearm_l', 'hand_l', 'upper_arm_r', 'forearm_r', 'hand_r', 'thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r'];
const SHIRTS = [0x7a2a24, 0x2f3a2a, 0x3b4654, 0x6b5a3e, 0x1f2326, 0x8a6a3a];
const PANTS = [0x3a3a30, 0x2a2e34, 0x4a4234, 0x23262a];

function procHumanoid() {
  const mats = {
    skin: new THREE.MeshStandardMaterial({ color: 0x9a6a4a, roughness: 0.6, name: 'skin' }),
    shirt: new THREE.MeshStandardMaterial({ color: 0x7a2a24, roughness: 0.85, name: 'shirt' }),
    pants: new THREE.MeshStandardMaterial({ color: 0x3a3a30, roughness: 0.9, name: 'pants' }),
    vest: new THREE.MeshStandardMaterial({ color: 0x2f3328, roughness: 0.8, name: 'vest' }),
    boots: new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.7, name: 'boots' }),
    bandana: new THREE.MeshStandardMaterial({ color: 0xa02020, roughness: 0.8, name: 'bandana' }),
  };
  const J = {};
  const mk = (name, parent, x, y, z) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); (parent || root).add(g); J[name] = g; return g; };
  const seg = (parentJ, geo, mat, y, extra = {}) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; Object.assign(m.position, extra.pos || {}); if (extra.rx) m.rotation.x = extra.rx; m.castShadow = true; parentJ.add(m); return m; };
  const root = new THREE.Group();
  const hips = mk('hips', root, 0, 0.98, 0); seg(hips, new THREE.BoxGeometry(0.34, 0.2, 0.2), mats.pants, 0);
  const spine = mk('spine', hips, 0, 0.1, 0); seg(spine, new THREE.BoxGeometry(0.32, 0.22, 0.19), mats.shirt, 0.1);
  const chest = mk('chest', spine, 0, 0.22, 0); seg(chest, new THREE.BoxGeometry(0.4, 0.3, 0.23), mats.shirt, 0.1); seg(chest, new THREE.BoxGeometry(0.42, 0.26, 0.26), mats.vest, 0.06);
  const neck = mk('neck', chest, 0, 0.27, 0); seg(neck, new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), mats.skin, 0.03);
  const head = mk('head', neck, 0, 0.08, 0); seg(head, new THREE.SphereGeometry(0.115, 14, 12), mats.skin, 0.1); seg(head, new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), mats.bandana, 0.12);
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'l' : 'r';
    const ua = mk('upper_arm_' + L, chest, 0.24 * -s * -1 * (s < 0 ? -1 : 1) * (s < 0 ? 1 : 1), 0.2, 0);
    ua.position.x = 0.235 * (s < 0 ? 1 : -1);
    seg(ua, new THREE.CylinderGeometry(0.05, 0.045, 0.3, 8), mats.shirt, -0.15);
    const fa = mk('forearm_' + L, ua, 0, -0.3, 0); seg(fa, new THREE.CylinderGeometry(0.043, 0.036, 0.27, 8), mats.skin, -0.135);
    const hd = mk('hand_' + L, fa, 0, -0.27, 0); seg(hd, new THREE.BoxGeometry(0.07, 0.1, 0.04), mats.skin, -0.05);
    const th = mk('thigh_' + L, hips, 0.1 * (s < 0 ? 1 : -1), -0.06, 0); seg(th, new THREE.CylinderGeometry(0.08, 0.065, 0.45, 8), mats.pants, -0.225);
    const sh = mk('shin_' + L, th, 0, -0.45, 0); seg(sh, new THREE.CylinderGeometry(0.06, 0.05, 0.42, 8), mats.pants, -0.21);
    const ft = mk('foot_' + L, sh, 0, -0.43, 0); seg(ft, new THREE.BoxGeometry(0.1, 0.08, 0.25), mats.boots, -0.02, { pos: { z: 0.05 } });
  }
  return root;
}

function procRifle() {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0x1e1e1e, roughness: 0.5, metalness: 0.5 });
  const w = new THREE.MeshStandardMaterial({ color: 0x5a3d26, roughness: 0.7 });
  const a = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.6), m); a.position.z = 0.15; g.add(a);
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.07, 0.25), w); b.position.z = -0.25; g.add(b);
  const c = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.06), m); c.position.set(0, -0.09, 0.1); g.add(c);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

class Agent {
  constructor(G, kind, pos) {
    this.G = G; this.kind = kind;
    this.pos = pos.clone(); this.yaw = rnd() * Math.PI * 2; this.vel = new THREE.Vector3();
    this.alive = true; this.health = 100; this.maxHealth = 100;
    this.root = new THREE.Group(); G.scene.add(this.root);
    this.animT = rnd() * 10; this.speed = 0; this.deathT = 0;
    this.lootDropped = false;
  }
  setGround() { this.pos.y = this.G.collision.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.6); }
  moveToward(tx, tz, speed, dt, avoidWater = true) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.3) { this.speed = damp(this.speed, 0, 6, dt); return true; }
    const targetYaw = Math.atan2(dx, dz);
    this.yaw += angleDiff(this.yaw, targetYaw) * Math.min(1, dt * 6);
    this.speed = damp(this.speed, speed, 5, dt);
    const nx = this.pos.x + Math.sin(this.yaw) * this.speed * dt, nz = this.pos.z + Math.cos(this.yaw) * this.speed * dt;
    if (avoidWater && waterLevelAt(nx, nz) - this.G.collision.groundAt(nx, nz, this.pos.y + 0.6) > 0.7) { this.speed = 0; return true; }
    this.pos.x = nx; this.pos.z = nz;
    this.G.collision.resolve(this.pos, 0.35, 1.7, 0.5);
    this.setGround();
    return false;
  }
  dropLoot(items) {
    if (this.lootDropped) return; this.lootDropped = true;
    for (const [id, n] of items) if (n > 0) this.G.interact.spawnPickup(id, n, new THREE.Vector3(this.pos.x + (rnd() - 0.5) * 1.2, this.pos.y + 0.05, this.pos.z + (rnd() - 0.5) * 1.2));
  }
}

class Smuggler extends Agent {
  constructor(G, pos, opts = {}) {
    super(G, 'smuggler', pos);
    this.role = opts.role || 'guard';
    this.camp = opts.camp || null;
    this.weapon = opts.weapon || (this.role === 'sniper' ? 'rifle' : rnd() < 0.3 ? 'pistol' : 'rifle');
    this.name = opts.name || null;
    this.health = this.maxHealth = this.role === 'boss' ? 320 : this.role === 'sniper' ? 80 : 100;
    this.home = pos.clone();
    this.patrol = opts.patrol || this.makePatrol(opts.patrolRadius ?? 14);
    this.wp = 0; this.wait = rnd() * 3;
    this.state = 'patrol'; this.awareness = 0; this.lastKnown = new THREE.Vector3(); this.lostTime = 0; this.losTime = 0;
    this.burst = 0; this.shotCool = 1; this.reaction = 0; this.strafeDir = rnd() < 0.5 ? -1 : 1; this.strafeT = 0;
    this.percT = rnd() * 0.2; this.aimPitch = 0; this.headYaw = 0; this.stationary = this.role === 'sniper' || opts.stationary;
    this.loot = opts.loot || null;
    // realistic skinned character (web/assets/chars) with procedural aim + IK; falls back to the old rig
    if (charactersReady()) {
      const boss = this.role === 'boss';
      const rig = new CharacterRig(boss ? BOSS_MODEL : SMUGGLER_MODELS[Math.floor(rnd() * SMUGGLER_MODELS.length)], {
        weapon: this.weapon, scale: boss ? 1.08 : 1, rnd,
        shirt: boss ? null : SHIRT_TINTS[Math.floor(rnd() * SHIRT_TINTS.length)], pants: boss ? null : PANTS_TINTS[Math.floor(rnd() * PANTS_TINTS.length)],
      });
      if (rig.ok) { this.rig = rig; this.root.add(rig.root); this.body = rig.model; this.J = {}; this.gun = null; this.setGround(); return; }
    }
    const body = cloneAssetUnique('smuggler') || procHumanoid();
    this.body = body;
    this.root.add(body);
    this.J = {};
    body.traverse((o) => { if (JOINTS.includes(o.name) && !this.J[o.name]) this.J[o.name] = o; if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
    this.rest = {};
    for (const k of Object.keys(this.J)) this.rest[k] = this.J[k].quaternion.clone();
    // per-NPC colors
    const shirt = SHIRTS[Math.floor(rnd() * SHIRTS.length)], pants = PANTS[Math.floor(rnd() * PANTS.length)];
    body.traverse((o) => {
      if (!o.isMesh) return;
      const n = (o.material.name || '').toLowerCase();
      if (n.includes('shirt')) o.material.color.setHex(this.role === 'boss' ? 0xe8e2d2 : shirt);
      if (n.includes('pants')) o.material.color.setHex(pants);
      if (n.includes('bandana')) o.material.color.setHex(this.role === 'boss' ? 0x111111 : 0x9a1c1c);
      if (n.includes('skin')) o.material.color.offsetHSL(0, 0, (rnd() - 0.5) * 0.12);
    });
    if (this.role === 'boss') body.scale.setScalar(1.08);
    // weapon on an aim pivot at chest height
    this.aimPivot = new THREE.Group(); this.aimPivot.position.set(0.12, 1.36, 0.08); this.root.add(this.aimPivot);
    const gun = cloneAsset(this.weapon) || procRifle();
    gun.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    gun.position.set(0.02, -0.04, 0.12);
    if (this.weapon === 'pistol') gun.position.set(0.0, 0.0, 0.32);
    this.gun = gun; this.aimPivot.add(gun);
    this.muzzleLocal = new THREE.Vector3(0, 0.03, this.weapon === 'pistol' ? 0.5 : 0.75);
    this.setGround();
  }

  makePatrol(r) {
    const pts = [];
    for (let i = 0; i < 4; i++) {
      for (let tries = 0; tries < 12; tries++) {
        const a = rnd() * Math.PI * 2, d = r * (0.3 + rnd() * 0.7);
        const x = this.home.x + Math.cos(a) * d, z = this.home.z + Math.sin(a) * d;
        if (heightAt(x, z) > 0.3 && Math.abs(heightAt(x, z) - this.home.y) < 6) { pts.push(new THREE.Vector3(x, 0, z)); break; }
      }
    }
    if (!pts.length) pts.push(this.home.clone());
    return pts;
  }

  eye(out) { return out.set(this.pos.x, this.pos.y + 1.62, this.pos.z); }

  takeDamage(amount, fromPos, point, kind, by = null) {
    if (!this.alive) return;
    this.health -= amount;
    if (kind === 'beast') {
      // bitten: turn on the animal. Only a ridden one gives its rider away.
      this.flinch = 0.3; this.G.audio.play('hurt', { position: this.pos, pitch: 0.8, volume: 0.6 }); this.rig?.hit('chest', 1);
      if (fromPos) this.lastHitFrom = fromPos.clone();
      if (by) { this.beast = by; this.beastT = 2; if (by.rider) { this.awareness = 1; this.alert(true); } else if (this.state === 'patrol') this.state = 'suspicious'; }
      if (this.health <= 0) { this.byBeast = !by?.tamed; this.die(kind); }
      return;
    }
    this.G.audio.play('hurt', { position: this.pos, pitch: 0.8, volume: 0.6 });
    if (fromPos) { this.lastKnown.copy(this.G.player.pos); this.lastHitFrom = fromPos.clone(); }
    this.awareness = 1; this.alert(true);
    this.flinch = 0.25;
    if (this.rig) { const head = point && point.y - this.pos.y > 1.48 * this.rig.scale; this.rig.hit(head ? 'head' : 'chest', 1); }
    if (this.health <= 0) this.die(kind);
  }

  alert(shareWithOthers) {
    if (!this.alive) return;
    if (this.state !== 'alert') {
      this.state = 'alert';
      this.reaction = (this.role === 'sniper' ? 1.2 : 0.55) + rnd() * 0.5;
      this.G.audio.play('enemy_alert', { position: this.pos, volume: 0.8 });
      this.G.bus.emit('ai:alert', { agent: this });
    }
    this.lastKnown.copy(this.G.player.pos);
    this.lostTime = 0;
    if (shareWithOthers) for (const o of this.G.ai.agents) if (o !== this && o.kind === 'smuggler' && o.alive && o.state !== 'alert' && o.pos.distanceTo(this.pos) < 50) { o.awareness = 1; o.lastKnown.copy(this.lastKnown); setTimeout(() => o.alert(false), 300 + rnd() * 700); }
  }

  die() {
    this.alive = false; this.state = 'dead'; this.deathT = 0;
    if (!this.byBeast) this.G.stats.smugglersKilled = (this.G.stats.smugglersKilled || 0) + 1;
    this.G.audio.play('death', { position: this.pos, volume: 0.7 });
    this.G.bus.emit('ai:killed', { agent: this });
    if (this.rig) this.rig.die(this.lastHitFrom || this.G.player.pos, this.G.scene, (x, z, y) => this.G.collision.groundAt(x, z, y));
    const items = [[this.weapon === 'pistol' ? 'ammo_pistol' : 'ammo_rifle', 8 + Math.floor(rnd() * 16)]];
    if (!this.G.inventory.count(this.weapon) && rnd() < 0.85) items.push([this.weapon, 1]);
    if (rnd() < 0.3) items.push(['canned_food', 1]);
    if (rnd() < 0.3) items.push(['bottled_water', 1]);
    if (rnd() < 0.22) items.push(['medkit', 1]);
    if (rnd() < 0.15) items.push(['bandage', 2]);
    if (this.loot) for (const l of this.loot) items.push(l);
    setTimeout(() => this.dropLoot(items), 600);
  }

  // the weapon the rig dropped becomes the visual of the weapon pickup (collecting it removes it)
  dropLoot(items) {
    if (this.lootDropped) return;
    const prop = this.rig?.takeDroppedWeapon();
    const wi = prop ? items.findIndex(([id]) => id === this.weapon) : -1;
    if (wi >= 0) {
      const [id, n] = items.splice(wi, 1)[0];
      const it = this.G.interact.spawnPickup(id, n, prop.position.clone(), { rotY: 0 });
      if (it?.mesh) { it.mesh.traverse((o) => { if (o.isMesh) o.visible = false; }); prop.updateMatrixWorld(true); it.mesh.attach(prop); this.rig.drop = null; }
    }
    super.dropLoot(items);
  }

  canSeePlayer() {
    const G = this.G, P = G.player;
    const eye = this.eye(_v);
    _w.set(P.pos.x, P.pos.y + (P.crouched ? 0.9 : 1.3), P.pos.z);
    const d = eye.distanceTo(_w);
    const night = 1 - G.sky.sunFactor;
    const range = (this.role === 'sniper' ? 140 : 75) * (1 - night * 0.55) * (1 - G.weather.state.rain * 0.3) * (G.weapons.torchLit ? 1.6 : 1);
    if (d > range) return 0;
    const dx = _w.x - eye.x, dz = _w.z - eye.z;
    const facing = Math.cos(angleDiff(this.yaw + this.headYaw, Math.atan2(dx, dz)));
    const close = d < 3.5;
    if (!close && facing < (this.state === 'alert' ? -0.2 : 0.45)) return 0;
    _w.sub(eye).normalize();
    if (G.collision.raycast(eye, _w, d - 0.6, { step: 0.5 }) >= 0) return 0;
    if (P.underwater) return 0;
    return clamp(1.35 - d / range, 0.15, 1.35) * P.visibility * (close ? 2 : 1);
  }

  update(dt) {
    const G = this.G, P = G.player;
    this.animT += dt;
    if (!this.alive) { this.updateDeath(dt); return; }
    const distP = this.pos.distanceTo(P.pos);
    const diff = DIFFICULTIES[G.settings.difficulty] || DIFFICULTIES.castaway;

    // --- perception
    this.percT -= dt;
    let seen = this.lastSeen || 0;
    if (this.percT <= 0 && !P.dead && G.state === 'playing') {
      this.percT = 0.15;
      seen = this.canSeePlayer();
      this.lastSeen = seen;
    }
    if (G.state !== 'playing' || P.dead) seen = 0;
    if (seen > 0) {
      this.awareness = Math.min(1.2, this.awareness + dt * seen * (this.state === 'alert' ? 4 : 1.25));
      if (this.awareness > 0.35 && this.state !== 'alert') { this.state = 'suspicious'; this.lastKnown.copy(P.pos); }
      if (this.awareness >= 1) this.alert(true);
      if (this.state === 'alert') { this.lastKnown.copy(P.pos); this.lostTime = 0; this.losTime += dt; }
    } else {
      this.losTime = 0;
      if (this.state !== 'alert') this.awareness = Math.max(0, this.awareness - dt * 0.12);
    }

    // --- a dangerous animal close by matters more than the castaway
    this.beastT = (this.beastT ?? rnd()) - dt;
    if (this.beastT <= 0) {
      this.beastT = 0.9 + rnd() * 0.4;
      const b = distP < 300 ? G.dinos?.threat(this) : null;
      if (b && b !== this.beast) { const e = this.eye(_v); _w.set(b.pos.x, b.pos.y + b.hipY, b.pos.z); const L = e.distanceTo(_w); _w.sub(e).normalize(); if (G.collision.raycast(e, _w, L - 1.5, { step: 0.8 }) < 0) { this.beast = b; this.shotCool = Math.max(this.shotCool, 0.5); this.burst = 0; if (distP < 90) G.audio.play('enemy_alert', { position: this.pos, volume: 0.6 }); } }
      else if (!b && this.beast && this.pos.distanceTo(this.beast.pos) > 45) this.beast = null;
    }
    if (this.beast && (!this.beast.alive || this.beast.ko)) this.beast = null;
    const beast = this.beast && (this.state !== 'alert' || seen <= 0 || this.beast.rider || this.pos.distanceTo(this.beast.pos) < distP * 0.8) ? this.beast : null;

    // --- behaviour
    let tx = this.pos.x, tz = this.pos.z, speed = 0, lookYaw = null;
    if (beast) {
      const bx = beast.pos.x - this.pos.x, bz = beast.pos.z - this.pos.z, bd = Math.hypot(bx, bz) || 1;
      lookYaw = Math.atan2(bx, bz); this.headYaw = damp(this.headYaw, 0, 6, dt);
      if (!this.stationary && bd < 14 + beast.bodyR) { const side = this.strafeDir || (this.strafeDir = rnd() < 0.5 ? -1 : 1); tx = this.pos.x - bx / bd * 5 + bz / bd * side * 2; tz = this.pos.z - bz / bd * 5 - bx / bd * side * 2; speed = 3.4; }
      this.shotCool -= dt;
      if (this.shotCool <= 0 && !(this.flinch > 0.1) && Math.abs(angleDiff(this.yaw, lookYaw)) < 0.7) {
        if (this.burst <= 0) this.burst = this.weapon === 'pistol' ? 3 : 1;
        this.shootBeast(beast, bd); this.burst--; this.shotCool = this.burst > 0 ? 0.3 : this.weapon === 'pistol' ? 0.9 + rnd() * 0.6 : 1.1 + rnd() * 0.6;
      }
    } else if (this.state === 'patrol') {
      if (this.stationary) { this.headYaw = Math.sin(this.animT * 0.4) * 0.9; }
      else {
        const w = this.patrol[this.wp];
        if (this.wait > 0) { this.wait -= dt; this.headYaw = Math.sin(this.animT * 0.8) * 0.7; }
        else { tx = w.x; tz = w.z; speed = 1.5; this.headYaw = damp(this.headYaw, 0, 3, dt); }
        if (Math.hypot(w.x - this.pos.x, w.z - this.pos.z) < 0.8 && this.wait <= 0) { this.wp = (this.wp + 1) % this.patrol.length; this.wait = 2 + rnd() * 4; }
      }
    } else if (this.state === 'suspicious') {
      lookYaw = Math.atan2(this.lastKnown.x - this.pos.x, this.lastKnown.z - this.pos.z);
      if (!this.stationary && this.awareness > 0.55) { tx = this.lastKnown.x; tz = this.lastKnown.z; speed = 1.8; }
      if (this.awareness <= 0.05) this.state = 'patrol';
    } else if (this.state === 'alert') {
      const toYaw = Math.atan2(this.lastKnown.x - this.pos.x, this.lastKnown.z - this.pos.z);
      lookYaw = toYaw;
      if (seen <= 0) {
        this.lostTime += dt;
        if (!this.stationary) { tx = this.lastKnown.x; tz = this.lastKnown.z; speed = 3.6; }
        if (this.lostTime > 14) { this.state = 'search'; this.searchT = 12; this.awareness = 0.5; }
      } else if (!this.stationary) {
        // hold a fighting distance and strafe
        this.strafeT -= dt;
        if (this.strafeT <= 0) { this.strafeT = 1.2 + rnd() * 2; this.strafeDir = rnd() < 0.5 ? -1 : 1; if (rnd() < 0.3) this.strafeDir = 0; }
        const want = this.weapon === 'pistol' ? 12 : 20;
        const radial = distP > want + 8 ? 1 : distP < want - 8 ? -1 : 0;
        const ax = Math.sin(toYaw), az = Math.cos(toYaw);
        tx = this.pos.x + ax * radial * 3 + az * this.strafeDir * 3;
        tz = this.pos.z + az * radial * 3 - ax * this.strafeDir * 3;
        speed = radial || this.strafeDir ? 2.6 : 0;
      }
      // shooting
      this.reaction -= dt;
      this.shotCool -= dt;
      if (seen > 0 && this.reaction <= 0 && this.shotCool <= 0 && Math.abs(angleDiff(this.yaw, toYaw)) < 0.5) {
        // bolt-action rifles fire single aimed shots; pistols fire short strings
        if (this.burst <= 0) this.burst = this.weapon === 'pistol' ? 2 + Math.floor(rnd() * 2) : 1;
        this.shoot(distP, diff);
        this.burst--;
        this.shotCool = this.burst > 0 ? 0.35 : (this.role === 'sniper' ? 2.8 : this.weapon === 'pistol' ? 0.9 + rnd() * 1.1 : 1.2 + rnd() * 0.7);
      }
    } else if (this.state === 'search') {
      this.searchT -= dt;
      if (!this.stationary) { tx = this.lastKnown.x + Math.sin(this.animT * 0.3) * 8; tz = this.lastKnown.z + Math.cos(this.animT * 0.3) * 8; speed = 1.7; }
      this.headYaw = Math.sin(this.animT * 1.2) * 0.9;
      if (this.searchT <= 0) { this.state = 'patrol'; this.awareness = 0; }
    }

    if (speed > 0) this.moveToward(tx, tz, speed, dt);
    else { this.speed = damp(this.speed, 0, 6, dt); this.setGround(); }
    if (lookYaw != null && (speed === 0 || this.state === 'alert' || beast)) this.yaw += angleDiff(this.yaw, lookYaw) * Math.min(1, dt * 5);

    // aim pitch at the target
    if (beast) this.aimPitch = damp(this.aimPitch, Math.atan2(beast.pos.y + beast.hipY - this.pos.y - 1.4, Math.max(1, Math.hypot(beast.pos.x - this.pos.x, beast.pos.z - this.pos.z))), 7, dt);
    else if (this.state === 'alert') {
      const dy = (P.pos.y + 1.2) - (this.pos.y + 1.4);
      this.aimPitch = damp(this.aimPitch, Math.atan2(dy, Math.max(1, distP)), 6, dt);
    } else this.aimPitch = damp(this.aimPitch, -0.35, 3, dt);
    this.flinch = Math.max(0, (this.flinch || 0) - dt);
    this.animate(dt, distP);
  }

  // a shot at an animal
  shootBeast(b, dist) {
    const G = this.G, m = this.rig ? this.rig.muzzleWorld(new THREE.Vector3()) : this.gun.localToWorld(this.muzzleLocal.clone()), at = new THREE.Vector3(b.pos.x, b.pos.y + b.hipY, b.pos.z);
    this.rig?.fire(); const miss = rnd() > clamp(1.1 - dist / 60, 0.25, 0.9) * (b.flying ? 0.5 : 1);
    if (miss) at.add(_w.set((rnd() - 0.5) * 3, (rnd() - 0.3) * 2, (rnd() - 0.5) * 3));
    G.fx.muzzle(m, _v.subVectors(at, m).normalize(), this.weapon !== 'pistol'); G.fx.tracer(m, at);
    const dp = this.pos.distanceTo(G.player.pos); G.audio.play(dp < 70 ? (this.weapon === 'pistol' ? 'gunshot_pistol' : 'gunshot_rifle') : 'gunshot_far', { position: m, volume: 0.8, distance: 60 });
    if (miss) return;
    G.fx.impact(at, null, 'flesh');
    if (b.rider && rnd() < 0.25) G.player.damage((this.weapon === 'pistol' ? 9 : 16) * (DIFFICULTIES[G.settings.difficulty]?.enemyDamage ?? 1), 'Shot by the Red Tide', this.pos);
    b.takeDamage(this.weapon === 'pistol' ? 20 : 46, this.pos, at, 'bullet', this);
  }

  shoot(dist, diff) {
    const G = this.G, P = G.player;
    const muzzle = this.rig ? this.rig.muzzleWorld(new THREE.Vector3()) : this.gun.localToWorld(this.muzzleLocal.clone());
    this.rig?.fire();
    _w.set(P.pos.x, P.pos.y + (P.crouched ? 0.9 : 1.3), P.pos.z);
    const dir = _v.subVectors(_w, muzzle).normalize();
    G.fx.muzzle(muzzle, dir, this.weapon !== 'pistol');
    const near = dist < 70;
    G.audio.play(near ? (this.weapon === 'pistol' ? 'gunshot_pistol' : 'gunshot_rifle') : 'gunshot_far', { position: muzzle, volume: near ? 0.9 : 0.7, distance: 60 });
    const hs = Math.hypot(P.vel.x, P.vel.z);
    const aimTime = clamp(0.5 + this.losTime * 0.3, 0.5, 1.1);
    let p = (this.role === 'sniper' ? 0.75 : 0.42) * diff.enemyAccuracy * clamp(1.25 - dist / (this.role === 'sniper' ? 160 : 55), 0.12, 1) * (1 - Math.min(0.45, hs * 0.06)) * (0.55 + 0.45 * Math.min(1, P.visibility)) * aimTime;
    if (P.crouched) p *= 0.85;
    const hit = rnd() < p;
    if (hit) {
      const dmg = (this.role === 'sniper' ? 32 : this.weapon === 'pistol' ? (this.role === 'boss' ? 11 : 8) : this.role === 'boss' ? 28 : 24) * diff.enemyDamage * (0.8 + rnd() * 0.4);
      P.damage(dmg, this.role === 'sniper' ? 'Picked off by a sniper' : 'Shot by a Red Tide smuggler', this.pos);
      G.fx.tracer(muzzle, _w);
    } else {
      // miss: the round passes near the player
      const miss = _w.clone().add(new THREE.Vector3((rnd() - 0.5) * 3, (rnd() - 0.3) * 2, (rnd() - 0.5) * 3));
      const mdir = miss.clone().sub(muzzle).normalize();
      const hitRes = G.combatRay(muzzle, mdir, dist + 30, { ignoreAI: true });
      G.fx.tracer(muzzle, hitRes.point);
      if (hitRes.kind) G.fx.impact(hitRes.point, hitRes.normal, hitRes.kind);
      if (rnd() < 0.6) setTimeout(() => G.audio.play('bullet_whiz', { position: miss, volume: 0.7 }), dist * 1.2);
    }
  }

  setJoint(name, x, y, z) {
    const j = this.J[name];
    if (!j) return;
    _e.set(x, y, z, 'XYZ'); _q.setFromEuler(_e);
    j.quaternion.copy(this.rest[name]).multiply(_q);
  }

  animate(dt, distP) {
    this.root.visible = distP < this.G.settings.viewDistance * 0.45;
    this.root.position.copy(this.pos);
    if (this.rig) {
      this.root.rotation.set(0, 0, 0);
      if (!this.root.visible) return;
      const st = this.state, aiming = st === 'alert' || st === 'suspicious';
      this.rig.update(dt, {
        yaw: this.yaw, raise: st === 'alert' ? 1 : st === 'suspicious' || st === 'search' ? 0.35 : 0,
        aimYaw: aiming ? Math.atan2(this.lastKnown.x - this.pos.x, this.lastKnown.z - this.pos.z) : this.yaw,
        aimPitch: this.aimPitch, headYaw: this.headYaw, dist: distP, inView: this.G.ai.inView(this),
      });
      return;
    }
    this.root.rotation.set(0, this.yaw, 0);
    if (!this.root.visible || distP > 120 && Math.floor(this.animT * 20) % 3) return;
    const s = this.speed;
    const ph = this.animT * (3.2 + s * 1.6);
    const amp = Math.min(1, s / 3.2);
    const swing = Math.sin(ph) * 0.65 * amp;
    const knee = Math.max(0, Math.sin(ph + 1.2)) * 0.9 * amp;
    const knee2 = Math.max(0, Math.sin(ph + 1.2 + Math.PI)) * 0.9 * amp;
    this.setJoint('thigh_l', -swing, 0, 0); this.setJoint('thigh_r', swing, 0, 0);
    this.setJoint('shin_l', knee, 0, 0); this.setJoint('shin_r', knee2, 0, 0);
    const bob = Math.abs(Math.cos(ph)) * 0.04 * amp;
    if (this.J.hips) this.J.hips.position.y = (this.restHipY ??= this.J.hips.position.y) - bob + 0.01;
    const aiming = this.state === 'alert' || this.state === 'suspicious';
    const fl = this.flinch > 0 ? this.flinch * 1.5 : 0;
    this.setJoint('spine', -this.aimPitch * 0.3 + fl * 0.4, 0, 0);
    this.setJoint('chest', -this.aimPitch * 0.3, aiming ? 0.15 : 0, 0);
    this.setJoint('neck', 0, this.headYaw * 0.6, 0);
    this.setJoint('head', -this.aimPitch * 0.3, this.headYaw * 0.4, 0);
    // arms hold the weapon
    const ap = aiming ? -1.35 - this.aimPitch : -0.55;
    this.setJoint('upper_arm_r', ap, 0, -0.15); this.setJoint('forearm_r', aiming ? -0.35 : -0.9, 0, 0);
    this.setJoint('upper_arm_l', ap - 0.15, 0, 0.55); this.setJoint('forearm_l', aiming ? -0.6 : -1.1, 0, 0);
    this.aimPivot.rotation.set(aiming ? -this.aimPitch : 0.45, aiming ? 0.05 : -0.5, aiming ? 0 : 0.2);
    this.aimPivot.position.y = 1.36 - bob;
  }

  updateDeath(dt) {
    this.deathT += dt;
    if (this.rig) {
      this.root.position.copy(this.pos); this.root.rotation.set(0, 0, 0);
      if (this.deathT > 240) { if (!this.disposed) { this.disposed = true; this.root.visible = false; this.rig.dispose(); } return; }
      const d = this.pos.distanceTo(this.G.player.pos);
      this.root.visible = d < this.G.settings.viewDistance * 0.45;
      if (this.root.visible || this.deathT < 3) this.rig.updateDeath(dt, { inView: this.G.ai.inView(this) });
      return;
    }
    const t = Math.min(1, this.deathT / 0.7);
    const e = t * t;
    this.root.position.set(this.pos.x, this.pos.y + 0.12 * e, this.pos.z);
    this.root.rotation.set(-Math.PI / 2 * e, this.yaw, 0, 'YXZ');
    this.setJoint('upper_arm_l', -0.3 * e, 0, 1.2 * e); this.setJoint('upper_arm_r', -0.3 * e, 0, -1.2 * e);
    this.setJoint('thigh_l', 0.2 * e, 0, 0.15 * e); this.setJoint('shin_l', 0.4 * e, 0, 0);
    if (this.gun && t >= 1 && this.gun.parent === this.aimPivot) { this.aimPivot.remove(this.gun); }
    if (this.deathT > 240) this.root.visible = false;
  }
}

class Animal extends Agent {
  constructor(G, kind, pos) {
    super(G, kind, pos);
    this.health = this.maxHealth = kind === 'boar' ? 70 : 14;
    this.aggressive = kind === 'boar' && rnd() < 0.3;
    this.state = 'wander'; this.target = pos.clone(); this.wait = rnd() * 4; this.hitCool = 0;
    const model = makeCreature(kind) || cloneAsset(kind) || this.procModel(kind);
    this.model = model; this.root.add(model); this.root.rotation.order = 'YXZ';
    this.legs = {};
    model.traverse((o) => { if (/^leg_/.test(o.name)) this.legs[o.name] = o; if (o.isMesh) o.castShadow = true; });
    this.home = pos.clone();
    this.setGround();
  }
  procModel(kind) {
    const g = new THREE.Group();
    if (kind === 'boar') {
      const m = new THREE.MeshStandardMaterial({ color: 0x3a2e26, roughness: 0.95 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.7, 4, 10), m); body.rotation.x = Math.PI / 2; body.position.y = 0.55; body.name = 'body'; g.add(body);
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 8), m); head.rotation.x = Math.PI / 2; head.position.set(0, 0.55, 0.7); head.name = 'head'; g.add(head);
      for (const [n, x, z] of [['leg_fl', 0.16, 0.35], ['leg_fr', -0.16, 0.35], ['leg_bl', 0.16, -0.35], ['leg_br', -0.16, -0.35]]) {
        const p = new THREE.Group(); p.name = n; p.position.set(x, 0.42, z);
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.42, 6), m); l.position.y = -0.21; p.add(l); g.add(p);
      }
    } else {
      const m = new THREE.MeshStandardMaterial({ color: 0x8a3a1e, roughness: 0.6 });
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), m); b.scale.set(1.3, 0.55, 1); b.position.y = 0.12; g.add(b);
      for (let i = 0; i < 6; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.01, 0.22, 4), m); const s = i < 3 ? 1 : -1; l.position.set(s * 0.18, 0.08, (i % 3 - 1) * 0.08); l.rotation.z = s * 1.0; g.add(l); }
      for (const s of [-1, 1]) { const c = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), m); c.position.set(s * 0.12, 0.12, 0.2); g.add(c); }
    }
    return g;
  }
  takeDamage(amount, fromPos, point, kind, by = null) {
    if (!this.alive) return;
    this.health -= amount;
    this.G.audio.play(this.kind === 'boar' ? 'boar_squeal' : 'crab_click', { position: this.pos });
    if (this.health <= 0) {
      this.alive = false; this.deathT = 0; this.byBeast = kind === 'beast' && !by?.tamed; this.G.bus.emit('animal:killed', { agent: this });
      if (this.byBeast) return;                                              // eaten
      const items = this.kind === 'boar' ? [['raw_meat', 2], ['hide', 1 + (rnd() < 0.5 ? 1 : 0)]] : [['raw_meat', 1]];
      setTimeout(() => this.dropLoot(items), 300);
      return;
    }
    if (this.kind === 'boar' && (this.aggressive || rnd() < 0.5)) this.state = 'charge'; else this.state = 'flee';
    this.fleeFrom = fromPos ? fromPos.clone() : this.G.player.pos.clone();
    this.stateT = 6;
  }
  update(dt) {
    const G = this.G, P = G.player;
    this.animT += dt;
    if (!this.alive) {
      this.deathT += dt;
      const e = Math.min(1, this.deathT / 0.5);
      this.root.rotation.set(0, this.yaw, Math.PI / 2 * e);
      this.root.position.set(this.pos.x, this.pos.y + 0.15 * e, this.pos.z);
      if (this.deathT > 120) this.root.visible = false;
      return;
    }
    const dP = this.pos.distanceTo(P.pos);
    this.hitCool -= dt;
    let speed = 0, tx = this.target.x, tz = this.target.z;
    if (this.state === 'wander') {
      if (this.wait > 0) this.wait -= dt;
      else { speed = this.kind === 'boar' ? 1.1 : 0.6; if (Math.hypot(tx - this.pos.x, tz - this.pos.z) < 0.6) { this.wait = 2 + rnd() * 6; const a = rnd() * 6.28, r = rnd() * (this.kind === 'boar' ? 25 : 10); this.target.set(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r); } }
      const scare = this.kind === 'boar' ? (P.sprinting ? 16 : P.crouched ? 5 : 9) : 4;
      if (dP < scare && G.state === 'playing') { if (this.aggressive && dP < 12) this.state = 'charge'; else { this.state = 'flee'; this.fleeFrom = P.pos.clone(); } this.stateT = 6; if (this.kind === 'boar') G.audio.play('boar_grunt', { position: this.pos }); }
    } else if (this.state === 'flee') {
      this.stateT -= dt;
      const ax = this.pos.x - this.fleeFrom.x, az = this.pos.z - this.fleeFrom.z, l = Math.hypot(ax, az) || 1;
      tx = this.pos.x + (ax / l) * 6; tz = this.pos.z + (az / l) * 6; speed = this.kind === 'boar' ? 6.2 : 2.2;
      if (this.stateT <= 0) this.state = 'wander';
    } else if (this.state === 'charge') {
      this.stateT -= dt;
      tx = P.pos.x; tz = P.pos.z; speed = 6.8;
      if (dP < 1.5 && this.hitCool <= 0) { this.hitCool = 1.4; P.damage(14 * (DIFFICULTIES[G.settings.difficulty]?.enemyDamage ?? 1), 'Gored by a wild boar', this.pos); G.audio.play('boar_squeal', { position: this.pos }); P.vel.x += Math.sin(this.yaw) * 6; P.vel.z += Math.cos(this.yaw) * 6; this.state = 'flee'; this.fleeFrom = P.pos.clone(); this.stateT = 2; }
      if (this.stateT <= 0 || dP > 35) this.state = 'wander';
    }
    if (speed > 0) this.moveToward(tx, tz, speed, dt);
    else { this.speed = damp(this.speed, 0, 6, dt); }
    this.root.visible = dP < (this.kind === 'crab' ? 60 : 220);
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.yaw, 0);
    if (this.root.visible && this.kind === 'boar') this.root.rotation.x = -Math.atan2(this.G.collision.groundAt(this.pos.x + Math.sin(this.yaw) * 0.5, this.pos.z + Math.cos(this.yaw) * 0.5, this.pos.y + 0.8) - this.G.collision.groundAt(this.pos.x - Math.sin(this.yaw) * 0.5, this.pos.z - Math.cos(this.yaw) * 0.5, this.pos.y + 0.8), 1);
    const ph = this.animT * (4 + this.speed * 3), a = Math.min(1, this.speed / 2) * 0.7;
    if (this.model.userData.gait) this.model.userData.gait(ph, this.kind === 'crab' ? Math.min(1, this.speed / 0.6) : a, this.animT);
    else if (this.legs.leg_fl) { this.legs.leg_fl.rotation.x = Math.sin(ph) * a; this.legs.leg_br.rotation.x = Math.sin(ph) * a; this.legs.leg_fr.rotation.x = -Math.sin(ph) * a; this.legs.leg_bl.rotation.x = -Math.sin(ph) * a; }
    if (this.kind === 'crab' && !this.model.userData.gait) this.model.position.y = Math.abs(Math.sin(ph * 2)) * 0.02;
    if (this.kind === 'boar' && rnd() < dt * 0.05 && dP < 40) G.audio.play('boar_grunt', { position: this.pos, volume: 0.6 });
  }
}

export class AIManager {
  constructor(G) { this.G = G; this.agents = []; this.boss = null; }
  // camera frustum test for skipping animation work on off-screen characters
  inView(a) { _sph.center.set(a.pos.x, a.pos.y + 0.9, a.pos.z); _sph.radius = 1.9; return _frustum.intersectsSphere(_sph); }
  spawnSmuggler(pos, opts) { const a = new Smuggler(this.G, pos, opts); this.agents.push(a); if (opts?.role === 'boss') this.boss = a; return a; }
  spawnAnimal(kind, pos) { const a = new Animal(this.G, kind, pos); this.agents.push(a); return a; }

  noise(pos, radius, kind) {
    for (const a of this.agents) {
      if (!a.alive || a.kind !== 'smuggler') continue;
      const d = a.pos.distanceTo(pos);
      if (d > radius) continue;
      a.lastKnown.copy(pos);
      if (kind === 'gunshot' && d < radius * 0.55) { a.awareness = 1; a.alert(false); }
      else if (a.state !== 'alert') { a.awareness = Math.max(a.awareness, 0.6); a.state = 'suspicious'; }
    }
  }

  // Ray vs agent hit spheres, prehistoric animals included. Returns { agent, t, point, part } or null.
  raycast(origin, dir, maxDist) {
    let best = this.G.dinos?.raycast(origin, dir, maxDist) || null, bestT = best ? best.t : maxDist;
    for (const a of this.agents) {
      if (!a.alive) continue;
      const dx = a.pos.x - origin.x, dz = a.pos.z - origin.z;
      if (dx * dx + dz * dz > (maxDist + 3) ** 2) continue;
      // smugglers with a skinned rig: spheres follow the head, chest, belly, pelvis and leg bones
      const live = a.rig ? a.rig.hitSpheres() : null;
      const spheres = live || (a.kind === 'smuggler'
        ? [['head', 0, 1.7, 0, 0.15], ['body', 0, 1.35, 0, 0.27], ['body', 0, 1.0, 0, 0.25], ['body', 0, 0.55, 0, 0.24]]
        : a.kind === 'boar' ? [['body', 0, 0.55, 0, 0.45], ['head', Math.sin(a.yaw) * 0.65, 0.55, Math.cos(a.yaw) * 0.65, 0.25]] : [['body', 0, 0.12, 0, 0.28]]);
      const sc = a.role === 'boss' ? 1.08 : 1;
      for (const [part, ox, oy, oz, r] of spheres) {
        const cx = live ? ox : a.pos.x + ox, cy = live ? oy : a.pos.y + oy * sc, cz = live ? oz : a.pos.z + oz;
        const lx = origin.x - cx, ly = origin.y - cy, lz = origin.z - cz;
        const b = lx * dir.x + ly * dir.y + lz * dir.z, c = lx * lx + ly * ly + lz * lz - r * r;
        const disc = b * b - c;
        if (disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t > 0 && t < bestT) { bestT = t; best = { agent: a, t, part, point: new THREE.Vector3(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t) }; }
      }
    }
    return best;
  }

  maxAwareness() { let m = 0; for (const a of this.agents) if (a.alive && a.kind === 'smuggler') m = Math.max(m, a.awareness); return m; }
  anyAlert() { return this.agents.some((a) => a.alive && a.kind === 'smuggler' && a.state === 'alert' && a.pos.distanceTo(this.G.player.pos) < 120); }

  update(dt) {
    const P = this.G.player.pos, cam = this.G.camera;
    if (cam) _frustum.setFromProjectionMatrix(_pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const a of this.agents) {
      const d = a.pos.distanceTo(P);
      if (d > 320 && a.alive) { a._skip = (a._skip || 0) + dt; if (a._skip < 0.5) continue; a.update(a._skip); a._skip = 0; continue; }
      a.update(dt);
    }
  }
}
