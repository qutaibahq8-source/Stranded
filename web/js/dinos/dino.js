// One prehistoric animal: its strength, what it is doing, how it moves, fights, sleeps, is tamed and is ridden.
import * as THREE from 'three';
import { DinoRig, ACTIONS } from './rig.js';
import { SPECIES } from './species.js';
import { cloneSkinned } from '../assets.js';
import { Inventory } from '../inventory.js';
import { heightAt, waterLevelAt, slopeAt, surfaceAt, LAVA } from '../world/heightfield.js';
import { DIFFICULTIES, ITEMS } from '../data.js';
import { clamp, damp, angleDiff, smoothstep } from '../util/noise.js';

const rnd = Math.random;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _col = new THREE.Color();
export const isPlayer = (t) => !!t && t.forward !== undefined && t.eyePos !== undefined;
export const isAlive = (t) => !!t && (isPlayer(t) ? !t.dead : t.alive);
const radiusOf = (t) => (t.sp ? t.bodyR : .35);
const WHOLE = { hp: .07, dmg: .04, torpor: .06, stamina: .03 };      // growth per level
export const STAT_POINTS = { hp: { name: 'Health', per: .10 }, dmg: { name: 'Strength', per: .06 }, stamina: { name: 'Stamina', per: .10 }, speed: { name: 'Speed', per: .02 } };

// Up close the baked scales are joined by finer ones between them, pores, creases and dried mud on the feet. Worked out
// in the resting pose, so nothing swims when the animal moves, and only within a few metres of the camera.
const FINE = { rex: [46, 1], bronto: [34, 1], trike: [42, 1], para: [52, 1], raptor: [84, .8], ptera: [90, .5], dodo: [60, 0] };   // scales per metre, strength
const SKIN_GLSL = `
varying vec3 vRest; varying float vNear; uniform vec3 uFine; vec2 dnH; float dnM, dnC;
vec3 dh3(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float dn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(mix(dh3(i).x,dh3(i+vec3(1,0,0)).x,f.x),mix(dh3(i+vec3(0,1,0)).x,dh3(i+vec3(1,1,0)).x,f.x),f.y),mix(mix(dh3(i+vec3(0,0,1)).x,dh3(i+vec3(1,0,1)).x,f.x),mix(dh3(i+vec3(0,1,1)).x,dh3(i+vec3(1,1,1)).x,f.x),f.y),f.z); }
// seam between cells: xyz the way the height rises, w 0 on the seam and up to ~.5 in the middle; id: one value per cell
vec4 seam(vec3 p, out float id){ vec3 i = floor(p - .5), f = p - i, ra = vec3(9.), rb = vec3(9.); float a = 99., b = 99.; id = 0.;
  for (int z = 0; z < 2; z++) for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) { vec3 g = vec3(x, y, z), h = dh3(i + g), r = g + .2 + h * .6 - f; float d = dot(r, r); if (d < a) { b = a; rb = ra; a = d; ra = r; id = h.y; } else if (d < b) { b = d; rb = r; } }
  a = sqrt(a); b = sqrt(b); return vec4(ra / max(a, .001) - rb / b, b - a); }`;
export function closeSkin(m, kind) {
  const [f, k] = FINE[kind] || [50, 1];
  m.onBeforeCompile = (s) => {
    s.uniforms.uFine = { value: new THREE.Vector3(f, k, 0) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying float vNear;').replace('#include <project_vertex>', '#include <project_vertex>\nvRest = position; vNear = 1. - smoothstep(5., 15., -mvPosition.z);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + SKIN_GLSL)
      .replace('#include <map_fragment>', `#include <map_fragment>
dnH = vec2(0.); dnC = 0.; dnM = smoothstep(.42, .05, vRest.y + (dn(vRest * 9.) - .5) * .30) * (.35 + .65 * dn(vRest * 23.));
vec3 rx = dFdx(vRest), ry = dFdy(vRest); float px = max(length(rx), length(ry)) * uFine.x, nk = vNear * uFine.y * (1. - smoothstep(.22, .55, px));
if (nk > .01) { vec3 q = vRest * uFine.x + (dn(vRest * 11.) - .5) * 1.4; float id; vec4 e = seam(q, id); float c = smoothstep(0., .30, e.w), t = clamp(e.w / .30, 0., 1.), sl = 6. * t * (1. - t) / .30 * .0011 * 46.;
  dnC = (c - .7) * nk; dnH = vec2(dot(e.xyz, rx), dot(e.xyz, ry)) * sl * nk;
  float pore = smoothstep(.70, .84, dn(vRest * uFine.x * 3.1)) * (1. - smoothstep(.06, .16, px)); diffuseColor.rgb *= 1. + (mix(.80, 1.04, c) * (.90 + .2 * id) * (1. - pore * .16) - 1.) * nk; }
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.155, .105, .066) * (.75 + .5 * dn(vRest * 40.)), dnM * .72);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(mix(roughnessFactor, .97, dnM * .8) - dnC * .12, .3, 1.);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (dnH != vec2(0.)) { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); normal = normalize(abs(det) * normal - sign(det) * (dnH.x * r1 + dnH.y * r2)); }`);
  };
  m.customProgramCacheKey = () => 'dino-skin';
}

export class Dino {
  constructor(M, kind, pos, level = 1, o = {}) {
    const G = M.G, sp = SPECIES[kind];
    this.M = M; this.G = G; this.kind = kind; this.sp = sp;
    this.pos = pos.clone(); this.home = pos.clone(); this.yaw = o.yaw ?? rnd() * Math.PI * 2; this.vel = new THREE.Vector3();
    this.size = o.size ?? .93 + rnd() * .14;
    this.sex = o.sex ?? (rnd() < .5 ? 'male' : 'female');
    this.rig = new DinoRig(kind, cloneSkinned('dino/' + kind, true));
    this.root = this.rig.root; this.root.scale.setScalar(this.size); this.root.visible = false;
    this.meshes = [];
    // every animal is a slightly different shade
    this.shade = o.shade ?? [(rnd() - .5) * .035, .82 + rnd() * .36, .80 + rnd() * .30];
    // one skeleton for all its meshes (the clone comes with one each), and the lighter meshes for a distance
    let bones = null; const byName = {}; this.lods = [[], [], []];
    this.root.traverse((m) => {
      if (!m.isMesh) return; m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
      if (m.isSkinnedMesh) { if (bones) m.skeleton = bones; else bones = m.skeleton; }
      const k = +(/_lod([12])(_\d+)?$/.exec(m.name)?.[1] || /_lod([12])$/.exec(m.parent?.name || '')?.[1] || 0), n = m.material.name; this.lods[k].push(m);
      if (k) { m.visible = false; if (byName[n]) { m.material.dispose(); m.material = byName[n]; } return; }
      byName[n] = m.material; this.meshes.push(m);
      if (!/eye|hard/i.test(n || '')) { const h = {}; m.material.color.getHSL(h); _col.setHSL((h.h + this.shade[0] + 1) % 1, clamp(.25 * this.shade[1], 0, 1), .5); m.material.color.setRGB(1, 1, 1).lerp(_col.multiplyScalar(2), .35).multiplyScalar(this.shade[2]); closeSkin(m.material, kind); }
    });
    if (!this.lods[1].length) this.lods = null; this.lod = 0;
    G.scene.add(this.root);
    this.bodyR = Math.max(...sp.body.map((b) => b[1])) * this.size;
    this.hipY = this.rig.rest.hips.y * this.size;
    this.alive = true; this.tamed = false; this.ko = false; this.rider = false;
    this.pts = { hp: 0, dmg: 0, stamina: 0, speed: 0 }; this.points = 0; this.xp = 0; this.eff = 1; this.tameK = 0; this.eatT = 0;
    this.setLevel(level); this.health = this.maxHealth; this.torpor = 0; this.stamina = this.maxStamina;
    this.hunger = rnd() * .5; this.state = 'idle'; this.stateT = rnd() * 5; this.thinkT = rnd() * .4; this.cool = 0; this.target = null; this.foe = null; this.angry = 0; this.fear = 0; this.fearPos = new THREE.Vector3();
    this.goal = pos.clone(); this.speed = 0; this.turnRate = 0; this.callT = 3 + rnd() * sp.callEvery; this.stuckT = 0; this.dodge = 0; this.steerT = 0; this.steer = 0;
    this.strikeT = 0; this.strikeTarget = null; this.vy = 0; this.airborne = false; this.flying = false; this.flyT = 0; this.alt = 0; this.orbit = rnd() * 6.28; this.skip = 0; this.distP = 999; this.hurtT = 99; this.away = 0;
    this.order = 'follow'; this.stance = 'defend'; this.saddled = false; this.name = null; this.bag = null;
    this.setGround();
  }

  // ------------------------------------------------------------------ strength
  setLevel(L) {
    const sp = this.sp, n = L - 1, p = this.pts, f = this.maxHealth ? this.health / this.maxHealth : 1;
    this.level = L;
    this.maxHealth = Math.round(sp.hp * (1 + WHOLE.hp * n) * (1 + STAT_POINTS.hp.per * p.hp));
    this.maxTorpor = Math.round(sp.torpor * (1 + WHOLE.torpor * n));
    this.maxStamina = Math.round(sp.stamina * (1 + WHOLE.stamina * n) * (1 + STAT_POINTS.stamina.per * p.stamina));
    this.power = sp.dmg * (1 + WHOLE.dmg * n) * (1 + STAT_POINTS.dmg.per * p.dmg);
    this.fast = 1 + STAT_POINTS.speed.per * p.speed;
    this.health = this.maxHealth * f;
  }
  get label() { return this.tamed ? this.name : this.sp.name; }
  get xpNeed() { return Math.round(30 * Math.pow(this.level, 1.25)); }
  gainXP(n) {
    if (!this.tamed || !this.alive) return;
    this.xp += n;
    while (this.xp >= this.xpNeed && this.level < 80) { this.xp -= this.xpNeed; this.points++; this.setLevel(this.level + 1); this.health = Math.min(this.maxHealth, this.health + this.maxHealth * .1); this.G.ui.notify(`${this.name} grew to level ${this.level}`, 'info', 'paw'); this.G.audio.play('level_up', { volume: .5 }); }
  }
  spend(stat) { if (this.points > 0 && this.pts[stat] != null) { this.points--; this.pts[stat]++; this.setLevel(this.level); } }

  // ------------------------------------------------------------------ ground
  ground(x, z, y) { return this.distP < 90 ? this.G.collision.groundAt(x, z, y, .7 + this.hipY * .12) : heightAt(x, z); }
  setGround() {
    const g = this.ground(this.pos.x, this.pos.z, this.pos.y), wl = waterLevelAt(this.pos.x, this.pos.z), deep = wl - g;
    this.swim = deep > this.sp.wade * this.size * 1.15;
    this.pos.y = this.swim ? wl - this.sp.wade * this.size * 1.05 : g;
  }
  canStand(x, z, dry = true) {
    const g = this.ground(x, z, this.pos.y + .6), dy = Math.abs(g - this.pos.y), d = Math.hypot(x - this.pos.x, z - this.pos.z) || 1;
    if (dry && waterLevelAt(x, z) - g > this.sp.wade * this.size * .8) return false;
    if (Math.hypot(x - LAVA.x, z - LAVA.z) < LAVA.r + 4) return false;
    return dy / d < (this.sp.hp > 800 ? .75 : 1.05);
  }

  // ------------------------------------------------------------------ being hurt
  takeDamage(amount, from, point, kind = 'hit', by = null) {
    if (!this.alive) return 0;
    const G = this.G; by ||= kind === 'beast' ? null : G.player;
    if (this.tamed && by === G.player && kind !== 'fall') amount *= .15;                     // a slip of the hand
    if (this.lastPart === 'plate' && kind !== 'beast') amount *= .3;                          // the horned face turns blades and bullets
    this.lastPart = null; if (kind === 'club') amount *= .35;                                   // a club stuns more than it wounds
    this.health -= amount; this.hurtT = 0;
    if (kind === 'tranq') this.addTorpor(46, by); else if (kind === 'club') this.addTorpor(26, by);
    if (this.ko) this.eff = Math.max(.1, this.eff - amount / this.maxHealth * 1.6);
    if (by === G.player && amount > .5) G.floaters?.hit(point || this.headPos(_a), amount, kind === 'tranq' || kind === 'club');
    if (this.health <= 0) { this.die(by); return amount; }
    if (this.ko) return amount;
    if (amount > this.maxHealth * .03 && !this.rig.acting) this.rig.play('flinch');
    if (rnd() < .5 || amount > this.maxHealth * .1) this.voice(this.kind === 'dodo' ? 'dodo_squawk' : this.kind === 'raptor' ? 'raptor_snarl' : this.sp.calls[0], 1.12);
    if (by && by !== this && !this.tamed) {
      for (const d of [this, ...(this.herd?.members || [])]) {
        if (!d.alive || d.ko || d.tamed || d.pos.distanceTo(this.pos) > 55) continue;
        if (this.sp.temper === 'skittish' || (this.sp.temper === 'docile' && d === this)) { d.fear = 7 + rnd() * 4; d.fearPos.copy(by.pos); }
        else if (this.sp.temper !== 'docile') {
          // it keeps after the one it is on unless the new one is clearly nearer: many guns must not make it run to and fro
          const T = d.target, on = T && T !== by && (T.health > 0 || T.alive) && !T.ko && T.pos.distanceTo(d.pos) < Math.max(9, by.pos.distanceTo(d.pos) * 1.35);
          d.angry = 24; if (on) continue; d.foe = by; d.target = by; d.thinkT = 0;
        }
      }
    } else if (by && this.tamed && by !== G.player && this.stance !== 'passive') { this.foe = by; this.angry = 14; }
    return amount;
  }
  addTorpor(n, by) {
    if (!this.alive || this.tamed) return;
    this.torpor = Math.min(this.maxTorpor, this.torpor + n);
    if (!this.ko && this.torpor >= this.maxTorpor) {
      this.ko = true; this.target = null; this.foe = null; this.state = 'ko'; this.flying = false; this.eff = clamp(.55 + .45 * this.health / this.maxHealth, .4, 1); this.bag ||= new Inventory(this.G.bus, this.sp.slots, 'bag:changed');
      this.eatT = this.sp.tame.every; this.rig.act = null; this.voice(this.sp.calls[0], .8);
      this.G.bus.emit('dino:knockedOut', { dino: this, by });
      if (by === this.G.player) this.G.ui.notify(`${this.sp.name} is unconscious. Give it ${this.favourite()} to tame it.`, 'info', 'paw');
    }
  }
  favourite() { const f = this.sp.tame.foods; return Object.keys(f).sort((a, b) => f[b] - f[a]).slice(0, 2).map((i) => (ITEMS[i]?.name || i).toLowerCase()).join(' or '); }
  get tameNeed() { return Math.round(this.sp.tame.need * (1 + .05 * (this.level - 1))); }

  die(by) {
    const G = this.G;
    this.alive = false; this.health = 0; this.state = 'dead'; this.corpseT = 0; this.ko = false; this.flying = false; this.target = null; this.rig.act = null; this.deadSpeed = this.speed;
    this.meat = {}; for (const [k, n] of Object.entries(this.sp.loot)) this.meat[k] = k === 'rex_tooth' ? 1 : Math.max(1, Math.round(n * this.size * (.85 + rnd() * .3) * (1 + this.level * .012)));
    this.voice(this.sp.calls[this.sp.calls.length - 1], .78);
    if (this.rider) this.M.dismount(true);
    if (this.bag) for (const s of this.bag.slots) if (s) this.meat[s.id] = (this.meat[s.id] || 0) + s.count;
    if (this.tamed) { G.ui.notify(`${this.name} has died`, 'warn', 'skull'); G.stats.tamesLost = (G.stats.tamesLost || 0) + 1; }
    G.bus.emit('dino:killed', { dino: this, by, xp: Math.round(this.sp.xp * (1 + .06 * (this.level - 1))) });
  }

  // one blow of a tool at a carcass: returns [id, count] or null when it is stripped
  carve(tool) {
    const ids = Object.keys(this.meat || {}).filter((k) => this.meat[k] > 0);
    if (!ids.length) return null;
    const w = (k) => (k === 'rex_tooth' ? .15 : k === 'prime_meat' ? .5 : (tool === 'hatchet' || tool === 'machete') && k === 'hide' ? 2.2 : tool === 'pickaxe' && /meat/.test(k) ? 2.2 : 1) * Math.sqrt(this.meat[k]);
    let r = rnd() * ids.reduce((s, k) => s + w(k), 0), id = ids[0];
    for (const k of ids) { r -= w(k); if (r <= 0) { id = k; break; } }
    const n = Math.min(this.meat[id], Math.max(1, Math.round((tool ? 1.6 : .8) * (this.sp.hp > 800 ? 2 : 1) * (.7 + rnd() * .8))));
    this.meat[id] -= n;
    if (Object.values(this.meat).every((v) => v <= 0)) this.corpseT = Math.max(this.corpseT, 285);
    return [id, n];
  }

  // ------------------------------------------------------------------ voice
  voice(name, pitch = 1, volume = 1) { if (this.distP < 420) this.G.audio.play(name, { position: this.headPos(_c), pitch: pitch * (1.1 - (this.size - 1) * 1.6) * (.96 + rnd() * .08), volume }); }
  headPos(out) { return this.root.visible ? this.rig.joint('head', out) : out.set(this.pos.x + Math.sin(this.yaw) * this.rig.rest.head.z * this.size, this.pos.y + this.rig.rest.head.y * this.size, this.pos.z + Math.cos(this.yaw) * this.rig.rest.head.z * this.size); }

  // ------------------------------------------------------------------ per frame
  update(dt) {
    const P = this.G.player, sp = this.sp;
    this.distP = this.pos.distanceTo(P.pos);
    this.cool = Math.max(0, this.cool - dt); this.hurtT += dt; this.angry = Math.max(0, this.angry - dt); this.fear = Math.max(0, this.fear - dt); this.stateT -= dt;
    if (!this.alive) { this.updateCorpse(dt); this.animate(dt); return; }
    if (this.strikeT > 0) { this.strikeT -= dt; if (this.strikeT <= 0) this.land(); }
    if (this.ko) this.updateKO(dt);
    else if (this.rider) { /* moved by the manager with the player's input */ }
    else {
      this.thinkT -= dt;
      if (this.thinkT <= 0) { this.thinkT = .22 + rnd() * .16; this.think(); }
      this.act(dt);
      this.callT -= dt;
      if (this.callT <= 0) { this.callT = sp.callEvery * (.6 + rnd() * .9); if (this.state !== 'rest' && this.distP < 400 && !this.rig.acting) { const c = sp.calls[(rnd() * sp.calls.length) | 0]; this.voice(c); if (/roar|horn|bellow|moan|call|screech/.test(c) && this.speed < 2 && !this.flying) this.rig.play('roar'); } }
    }
    this.vitals(dt);
    this.animate(dt);
  }

  vitals(dt) {
    this.hunger = Math.min(1, this.hunger + dt / (this.sp.diet === 'meat' ? 260 : 420));
    this.torpor = this.ko ? this.torpor : Math.max(0, this.torpor - this.maxTorpor / 45 * dt);
    if (!this.rider || this.speed < this.sp.walk * 2) this.stamina = Math.min(this.maxStamina, this.stamina + this.maxStamina / 14 * dt);
    if (this.hurtT > 9 && this.health < this.maxHealth && !this.ko) this.health = Math.min(this.maxHealth, this.health + this.maxHealth * (this.state === 'rest' ? .012 : .005) * dt);
    if (this.tamed && this.bag && (this.hunger > .55 || (this.health < this.maxHealth * .8 && this.hurtT > 4))) {
      this.eatT -= dt;
      if (this.eatT <= 0) { this.eatT = 6; const id = this.bag.slots.find((s) => s && this.sp.tame.foods[s.id])?.id; if (id) { this.bag.remove(id, 1); this.hunger = Math.max(0, this.hunger - .12); this.health = Math.min(this.maxHealth, this.health + this.maxHealth * .05 + 6); if (this.distP < 20) this.G.audio.play('eat', { position: this.pos, pitch: .75 }); } }
    }
  }

  // ------------------------------------------------------------------ unconscious: eats what it is given until it trusts you
  updateKO(dt) {
    this.speed = 0; this.setGround();
    this.torpor -= this.maxTorpor / 150 * dt;
    this.eatT -= dt;
    if (this.eatT <= 0) {
      const F = this.sp.tame.foods, s = this.bag.slots.filter((x) => x && F[x.id]).sort((a, b) => F[b.id] - F[a.id])[0];
      if (s) {
        this.eatT = this.sp.tame.every; const id = s.id; this.bag.remove(id, 1); this.tameK = Math.min(1, this.tameK + F[id] / this.tameNeed);
        if (this.distP < 25) { this.G.audio.play('eat', { position: this.pos, pitch: .7 }); this.G.floaters?.text(this.headPos(_a), `${Math.round(this.tameK * 100)}% tamed`, 'good'); }
        if (this.tameK >= 1) { this.tame(); return; }
      } else this.eatT = .5;
    }
    if (this.torpor <= 0) { this.torpor = 0; this.ko = false; this.tameK = 0; this.state = 'idle'; this.stateT = 1; if (this.distP < 90) this.G.ui.notify(`The ${this.sp.name} is awake`, 'warn', 'paw'); if (this.sp.temper === 'hunter' || this.sp.temper === 'defensive') { this.foe = this.G.player; this.angry = 20; } else { this.fear = 9; this.fearPos.copy(this.G.player.pos); } }
  }
  tame(silent = false) {
    const G = this.G;
    this.ko = false; this.torpor = 0; this.tamed = true; this.bag ||= new Inventory(G.bus, this.sp.slots, 'bag:changed'); this.tameK = 1; this.foe = null; this.target = null; this.angry = 0; this.state = 'idle'; this.stateT = 2; this.hunger = .2;
    if (this.herd) { const i = this.herd.members.indexOf(this); if (i >= 0) this.herd.members.splice(i, 1); this.herd = null; }
    if (silent) return;
    const bonus = Math.round(this.level * .5 * this.eff); this.setLevel(this.level + bonus); this.health = Math.max(this.health, this.maxHealth * .5);
    this.name = this.M.freshName(); this.order = 'follow'; this.stance = 'defend';
    this.voice(this.sp.calls[0], 1.1);
    G.audio.play('objective', { volume: .6 });
    G.ui.notify(`${this.name} the ${this.sp.name} is yours`, 'discovery');
    if (bonus) G.ui.notify(`+${bonus} levels for a gentle taming`, 'info', 'paw');
    G.stats.tamed = (G.stats.tamed || 0) + 1;
    G.bus.emit('dino:tamed', { dino: this, xp: Math.round(this.sp.xp * 2.5 * (1 + .05 * this.level)) });
  }

  updateCorpse(dt) {
    this.corpseT += dt; this.speed = this.deadSpeed = (this.deadSpeed || 0) * Math.exp(-4 * dt);
    if (this.airborne || this.pos.y > heightAt(this.pos.x, this.pos.z) + .3) { this.vy -= 12 * dt; this.pos.y += this.vy * dt; const g = this.ground(this.pos.x, this.pos.z, this.pos.y + .3); if (this.pos.y <= Math.max(g, waterLevelAt(this.pos.x, this.pos.z) - .5)) { this.pos.y = Math.max(g, waterLevelAt(this.pos.x, this.pos.z) - .5); this.airborne = false; this.vy = 0; if (this.distP < 80) this.G.audio.play('dino_step', { position: this.pos, volume: .5 }); } }
    else { this.pos.x += Math.sin(this.yaw) * this.speed * dt; this.pos.z += Math.cos(this.yaw) * this.speed * dt; this.pos.y = Math.max(this.ground(this.pos.x, this.pos.z, this.pos.y), waterLevelAt(this.pos.x, this.pos.z) - .6); }
    if (this.corpseT > 290) this.pos.y -= (this.corpseT - 290) * .3;                         // sinks away at the end
    if (this.corpseT > 297) this.removed = true;
  }

  // ------------------------------------------------------------------ deciding
  // how far away this animal notices the player just now
  senses() {
    const G = this.G, P = G.player, sp = this.sp;
    if (P.dead || G.cinematic || (G.state !== 'playing')) return 0;
    const night = 1 - G.sky.sunFactor, ang = Math.abs(angleDiff(this.yaw, Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z)));
    return sp.sight * (P.crouched ? .5 : P.sprinting ? 1.2 : 1) * (ang > 1.9 ? .5 : 1) * (1 - night * .25) * (G.weapons?.torchLit && sp.hp < 600 ? .55 : 1);
  }
  sees(t) {
    this.headPos(_a); _b.copy(t.pos); _b.y += t.sp ? t.hipY : 1.2; const d = _a.distanceTo(_b); _b.sub(_a).normalize();
    return this.G.collision.raycast(_a, _b, Math.max(.1, d - 1), { step: .9 }) < 0;
  }
  think() {
    if (this.tamed) return this.thinkTame();
    const sp = this.sp, M = this.M, P = this.G.player;
    if (this.target && (!isAlive(this.target) || this.target.ko || this.pos.distanceTo(this.target.pos) > sp.sight * 2.4 + 12)) this.target = null;
    if (this.fear > 0) { if (this.state !== 'flee') { this.setState('flee', 8); } return; }
    if (this.foe && this.angry > 0 && isAlive(this.foe) && sp.temper !== 'skittish' && sp.temper !== 'docile') this.target = this.foe;
    else if (this.angry <= 0) { this.foe = null; if (sp.temper === 'defensive') this.target = null; }
    // what frightens it
    if (sp.temper === 'skittish') {
      const near = this.senses();
      if (near && this.distP < near * .62 && this.hurtT > 2) { this.fear = 5 + rnd() * 3; this.fearPos.copy(P.pos); if (rnd() < .5) this.voice(sp.calls[0], 1.1); }
      const beast = M.nearest(this, 26, (d) => d.alive && !d.ko && d.sp.temper === 'hunter' && !d.tamed && (d.target === this || this.pos.distanceTo(d.pos) < 16));
      if (beast) { this.fear = 7; this.fearPos.copy(beast.pos); }
      if (this.fear > 0) { for (const d of this.herd?.members || []) if (d.pos.distanceTo(this.pos) < 30 && d.fear <= 0) { d.fear = this.fear * .8 + .5; d.fearPos.copy(this.fearPos); } return; }
    }
    // a warning before it comes to blows
    if (sp.temper === 'defensive' && !this.target && this.distP < 7 + this.bodyR && this.senses() > 0 && !this.rig.acting && rnd() < .12) { this.voice(sp.calls[0]); this.rig.play('roar'); this.faceP = 2; }
    if (sp.temper === 'hunter' && !this.target && this.state !== 'feed') {
      const t = M.findPrey(this);
      if (t) { this.target = t; this.setState('hunt', 60); const big = this.kind === 'rex'; if (this.distP < 160) { this.voice(big ? 'rex_roar' : 'raptor_call'); this.rig.play('roar'); this.pauseT = big ? 2.1 : .7; } for (const d of this.herd?.members || []) if (d !== this && !d.target && !d.ko && d.pos.distanceTo(this.pos) < 60) { d.target = t; d.setState('hunt', 60); d.pauseT = .4 + rnd() * .8; } }
      else if (this.hunger > .6) { const c = M.nearest(this, 50, (d) => !d.alive && d.corpseT < 280 && d.meat && (d.meat.raw_meat || 0) > 0); if (c) { this.corpse = c; this.setState('feed', 40); } }
    }
    if (this.target) { if (this.state !== 'hunt') this.setState('hunt', 60); return; }
    if (this.state === 'hunt' || this.state === 'flee') this.setState('idle', 1 + rnd() * 2);
    if (sp.flies && this.flying && this.state !== 'fly' && this.state !== 'land') this.setState('fly', 10);
    if (this.stateT > 0) return;
    // ordinary life
    const night = this.G.hour < 5 || this.G.hour > 20.5, lead = this.herd && this.herd.members[0] !== this && this.herd.members[0]?.alive ? this.herd.members[0] : null, r = rnd();
    if (this.state === 'feed') { this.corpse = null; this.hunger = 0; this.setState('idle', 4); return; }
    if (sp.flies && !this.flying && r < (night ? .05 : .38)) { this.takeOff(); return; }
    if (this.flying) { this.setState('land', 30); this.pickLanding(); return; }
    if ((night && r < .62 && sp.temper !== 'hunter') || (r < .10 && this.hurtT > 30)) { this.setState('rest', 25 + rnd() * 40); return; }
    if (r < .48 && sp.diet === 'plants') { this.setState('graze', 7 + rnd() * 12); this.hunger = Math.max(0, this.hunger - .2); return; }
    if (r < .62) { this.setState('idle', 3 + rnd() * 6); if (this.kind === 'para' && rnd() < .35) this.rig.play('rear'); return; }
    // walk somewhere within the home range, the herd around its leader
    for (let i = 0; i < 8; i++) {
      const a = rnd() * 6.283, c = lead ? lead.goal : this.home, R = lead ? 4 + this.bodyR * 3 + rnd() * 9 : sp.roam * (.25 + rnd() * .75), x = c.x + Math.cos(a) * R, z = c.z + Math.sin(a) * R, h = heightAt(x, z);
      if (h < waterLevelAt(x, z) + .3 || slopeAt(x, z) > .34) continue;
      this.goal.set(x, h, z); this.setState('wander', 24); return;
    }
    this.setState('idle', 3);
  }
  setState(s, t) { this.state = s; this.stateT = t; this.stuckT = 0; }

  thinkTame() {
    const P = this.G.player, M = this.M, d = this.distP;
    if (this.target && (!isAlive(this.target) || this.target.ko || this.target.tamed || this.pos.distanceTo(this.target.pos) > 75)) this.target = null;
    if (!this.target && this.stance !== 'passive') {
      if (this.foe && this.angry > 0 && isAlive(this.foe) && this.foe !== P) this.target = this.foe;
      else if (M.enemy && isAlive(M.enemy) && M.enemyT > 0 && this.pos.distanceTo(M.enemy.pos) < 60 && M.enemy !== this && !M.enemy.tamed) this.target = M.enemy;
      else if (this.stance === 'hunt') this.target = M.findPrey(this);
    }
    if (this.target) { this.setState('hunt', 60); return; }
    if (this.state === 'hunt') this.setState('idle', 1);
    if (this.order === 'stay') { if (this.pos.distanceTo(this.home) > 4 + this.bodyR) { this.goal.copy(this.home); this.setState('wander', 10); } else if (this.stateT <= 0) { const r = rnd(); this.setState(r < .4 && this.sp.diet === 'plants' ? 'graze' : r > .82 ? 'rest' : 'idle', 8 + rnd() * 14); } return; }
    // following: keeps a little distance, runs to catch up
    const keep = 3.2 + this.bodyR * 2.2, want = d > keep * (this.state === 'follow' ? 1 : 1.6);
    if (want) { this.setState('follow', 2); }
    else if (this.state === 'follow' || this.stateT <= 0) { const r = rnd(); this.setState(r < .3 && this.sp.diet === 'plants' ? 'graze' : 'idle', 5 + rnd() * 9); }
    if (this.sp.flies && this.flying && d < 14) this.pickLanding(P.pos);
  }

  // ------------------------------------------------------------------ doing
  act(dt) {
    const sp = this.sp, P = this.G.player, run = sp.run * this.fast;
    this.pauseT = Math.max(0, (this.pauseT || 0) - dt); this.faceP = Math.max(0, (this.faceP || 0) - dt);
    if (this.flying) return this.actFly(dt);
    let go = 0, tx = 0, tz = 0;
    switch (this.state) {
      case 'flee': {
        if (sp.flies) { this.takeOff(); return; }
        if (this.fear <= 0) { this.setState('idle', 2); break; }
        const a = Math.atan2(this.pos.x - this.fearPos.x, this.pos.z - this.fearPos.z), hx = this.home.x - this.pos.x, hz = this.home.z - this.pos.z, hd = Math.hypot(hx, hz) || 1, w = clamp(hd / 160, 0, .9);
        tx = this.pos.x + (Math.sin(a) * (1 - w) + hx / hd * w) * 20; tz = this.pos.z + (Math.cos(a) * (1 - w) + hz / hd * w) * 20; go = run; break;
      }
      case 'hunt': {
        const t = this.target; if (!t) break;
        const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z, d = Math.hypot(dx, dz), R = sp.reach * this.size + radiusOf(t), face = Math.abs(angleDiff(this.yaw, Math.atan2(dx, dz)));
        const side = sp.tailHits, ready = side ? d < R : d < R && face < .75;
        if (this.pauseT > 0) { this.turnTo(Math.atan2(dx, dz), dt); break; }
        if (ready && this.cool <= 0 && !this.rig.acting) this.attack(t);
        if (d > R * (side ? .8 : .72)) {
          // a pack spreads out round its prey
          let ox = 0, oz = 0; const n = this.herd?.members.length || 1;
          if (n > 1 && d > R * 1.6 && !this.tamed) { const k = this.herd.members.indexOf(this) - (n - 1) / 2, s = Math.min(6, d * .35) * k; ox = -dz / d * s; oz = dx / d * s; }
          tx = t.pos.x + ox; tz = t.pos.z + oz; go = this.strikeT > 0 ? run * .35 : d > R * 1.8 ? run : run * .6;
        } else if (!side) this.turnTo(Math.atan2(dx, dz), dt);
        break;
      }
      case 'feed': { const c = this.corpse; if (!c || c.removed) { this.setState('idle', 2); break; } const d = Math.hypot(c.pos.x - this.pos.x, c.pos.z - this.pos.z), R = c.bodyR + this.rig.nose * this.size * .8; if (d > R) { tx = c.pos.x; tz = c.pos.z; go = sp.walk * 1.6; } else { this.turnTo(Math.atan2(c.pos.x - this.pos.x, c.pos.z - this.pos.z), dt); this.eating = .3; if (rnd() < dt * .7 && c.meat?.raw_meat > 0) { c.meat.raw_meat--; this.hunger = Math.max(0, this.hunger - .09); if (this.distP < 40) this.G.audio.play('eat', { position: this.pos, pitch: .6 }); if (this.hunger <= 0) this.stateT = 0; } } break; }
      case 'wander': { const d = Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z); if (d < 1.5 + this.bodyR) this.setState('idle', 2 + rnd() * 5); else { tx = this.goal.x; tz = this.goal.z; go = sp.walk * (this.tamed ? 1.6 : 1); } break; }
      case 'follow': { const keep = 3.2 + this.bodyR * 2.2; if (this.distP > keep) { tx = P.pos.x; tz = P.pos.z; go = this.distP > keep * 2.2 || P.sprinting ? run : Math.max(sp.walk * 1.5, Math.min(run, 4.4)); if (sp.flies && this.distP > 16) { this.takeOff(); return; } } this.catchUp(dt); break; }
      default: if (this.faceP > 0) this.turnTo(Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z), dt);
    }
    this.eating = Math.max(0, (this.eating || 0) - dt);
    this.walk(tx, tz, go, dt);
  }
  turnTo(yaw, dt, k = 1) { const d = angleDiff(this.yaw, yaw), m = this.sp.turn * k * dt; const s = clamp(d, -m, m); this.yaw += s; this.turnRate = damp(this.turnRate, s / Math.max(dt, .001), 8, dt); return Math.abs(d); }

  // walk or run towards a point, steering round water, cliffs and whatever it bumps into
  walk(tx, tz, speed, dt, free = false) {
    const sp = this.sp;
    if (!speed) { this.speed = damp(this.speed, 0, sp.accel, dt); if (this.speed < .03) this.speed = 0; this.turnRate = damp(this.turnRate, 0, 6, dt); }
    else {
      let want = Math.atan2(tx - this.pos.x, tz - this.pos.z);
      if (!free) {
        this.steerT -= dt;
        if (this.steerT <= 0) {
          this.steerT = .18 + rnd() * .1; const L = 1.5 + this.bodyR * 1.8 + this.speed * .45; this.steer = 0;
          const base = want + this.dodge;
          for (const o of [0, .45, -.45, .9, -.9, 1.4, -1.4, 2.1, -2.1]) { if (this.canStand(this.pos.x + Math.sin(base + o) * L, this.pos.z + Math.cos(base + o) * L) || o === -2.1) { this.steer = o + this.dodge; break; } }
        }
        want += this.steer;
      }
      const off = this.turnTo(want, dt), k = clamp(1.15 - off * .55, .25, 1) * (this.swim ? .55 : 1);
      this.speed = damp(this.speed, speed * k, sp.accel * .6, dt);
    }
    if (this.speed > .01) {
      const ox = this.pos.x, oz = this.pos.z, step = this.speed * dt;
      this.pos.x += Math.sin(this.yaw) * step; this.pos.z += Math.cos(this.yaw) * step;
      if (this.distP < 130) this.G.collision.resolve(this.pos, Math.min(.95, this.bodyR * .8), Math.min(3, this.hipY * 1.25), Math.max(.5, this.hipY * .35), this);
      const moved = Math.hypot(this.pos.x - ox, this.pos.z - oz);
      // pinned against something: try another way round
      if (!free && speed && moved < step * .35) { this.stuckT += dt; if (this.stuckT > .55) { this.stuckT = 0; this.dodge = (rnd() < .5 ? 1 : -1) * (.8 + rnd() * .9); this.steerT = 0; this.blocked = (this.blocked || 0) + 1; setTimeout(() => { this.dodge = 0; }, 900); if (this.blocked > 7 && this.state === 'wander') { this.setState('idle', 2); this.blocked = 0; } if (this.target && this.blocked > 2) this.M.batter(this); } }
      else if (moved > step * .8) this.blocked = 0;
    }
    if (!this.airborne) this.setGround();
  }
  catchUp(dt) {     // a companion left far behind and out of sight finds its own way round
    this.away = this.distP > 95 && !this.root.visible ? this.away + dt : 0;
    if (this.away < 7) return;
    const P = this.G.player, a = P.yaw + (rnd() - .5) * 1.4, r = 26 + this.bodyR * 3, x = P.pos.x + Math.sin(a) * r, z = P.pos.z + Math.cos(a) * r, h = heightAt(x, z);
    if (h > waterLevelAt(x, z) - .4 && slopeAt(x, z) < .35) { this.pos.set(x, h, z); this.away = 0; }
  }

  // ------------------------------------------------------------------ flying (wild and following)
  takeOff() { if (this.flying) return; this.flying = true; this.vy = 4.5; this.alt = 18 + rnd() * 24; this.setState('fly', 20 + rnd() * 40); if (this.distP < 90) this.G.audio.play('wing_beat', { position: this.pos }); }
  pickLanding(near = null) {
    const c = near || this.home;
    for (let i = 0; i < 12; i++) { const a = rnd() * 6.283, r = near ? 3 + rnd() * 5 : rnd() * this.sp.roam, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, h = heightAt(x, z); if (h > waterLevelAt(x, z) + .3 && slopeAt(x, z) < .3) { this.goal.set(x, h, z); this.setState('land', 40); return true; } }
    this.setState('fly', 8); return false;
  }
  actFly(dt) {
    const P = this.G.player, g = Math.max(heightAt(this.pos.x, this.pos.z), waterLevelAt(this.pos.x, this.pos.z)), sp = this.sp, air = sp.air * this.fast;
    let tx, ty, tz, v = air;
    if (this.state === 'hunt' && this.target) { tx = this.target.pos.x; tz = this.target.pos.z; ty = this.target.pos.y + 1.1; const d = Math.hypot(tx - this.pos.x, tz - this.pos.z, ty - this.pos.y); if (d < sp.reach + radiusOf(this.target) + .8 && this.cool <= 0) { this.attack(this.target); this.orbit += 2.5; } if (this.cool > .2) { ty += 7; tx += Math.cos(this.orbit) * 14; tz += Math.sin(this.orbit) * 14; } }
    else if (this.state === 'land') { tx = this.goal.x; tz = this.goal.z; const d = Math.hypot(tx - this.pos.x, tz - this.pos.z); ty = this.goal.y + clamp(d * .28 - 1, 0, 30); v = clamp(d * .5, 2.4, air); if (d < 1.6 || (this.pos.y < g + .25 && d < 8)) { this.flying = false; this.vy = 0; this.speed = Math.min(this.speed, 2); this.setState('idle', 4 + rnd() * 6); this.setGround(); return; } }
    else if (this.tamed && this.order === 'follow') { this.orbit += dt * .35; const r = 9; tx = P.pos.x + Math.cos(this.orbit) * r; tz = P.pos.z + Math.sin(this.orbit) * r; ty = P.pos.y + 9; v = Math.min(air * 1.25, 4 + this.distP * .5); }
    else { this.orbit += dt * .22; const r = 42 + Math.sin(this.orbit * .7) * 18; tx = this.home.x + Math.cos(this.orbit) * r; tz = this.home.z + Math.sin(this.orbit) * r; ty = Math.max(g, heightAt(tx, tz)) + this.alt; }
    this.flyTo(tx, ty, tz, v, dt, g);
  }
  flyTo(tx, ty, tz, v, dt, g) {
    const d = Math.hypot(tx - this.pos.x, tz - this.pos.z);
    if (d > .5) this.turnTo(Math.atan2(tx - this.pos.x, tz - this.pos.z), dt, .7);
    this.speed = damp(this.speed, v, 1.6, dt);
    this.vy = damp(this.vy, clamp((ty - this.pos.y) * .8, -7, 5.5), 1.8, dt);
    this.pos.x += Math.sin(this.yaw) * this.speed * dt; this.pos.z += Math.cos(this.yaw) * this.speed * dt; this.pos.y = Math.max(this.pos.y + this.vy * dt, g + (this.state === 'land' ? 0 : 1.2));
  }

  // ------------------------------------------------------------------ fighting
  attack(t, which = null) {
    const k = which || this.sp.attacks[(rnd() * this.sp.attacks.length) | 0], A = ACTIONS[k];
    if (k === 'tail' && t) { const s = angleDiff(this.yaw, Math.atan2(t.pos.x - this.pos.x, t.pos.z - this.pos.z)); this.rig.side = s > 0 ? 1 : -1; }
    this.rig.play(k); this.strikeKind = k; this.strikeTarget = t; this.strikeT = A.dur(this.rig) * A.hit; this.cool = this.sp.cool * (.85 + rnd() * .35) + A.dur(this.rig) * .5;
    if (this.kind === 'raptor' && rnd() < .4) this.voice('raptor_snarl'); else if (this.kind === 'rex' && rnd() < .5) this.voice('rex_growl', 1.2);
  }
  // the moment the blow lands
  land() {
    const G = this.G, t = this.strikeTarget; this.strikeTarget = null;
    if (this.distP < 60 && this.strikeKind === 'bite') G.audio.play('jaw_snap', { position: this.headPos(_a), pitch: this.kind === 'rex' ? .6 : this.kind === 'dodo' ? 1.5 : 1 });
    if (!isAlive(t)) return;
    const d = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z), R = this.sp.reach * this.size + radiusOf(t) + .5;
    if (d > R || Math.abs(t.pos.y - this.pos.y) > this.sp.tall + 2) return;
    this.hurt(t, this.power * (.85 + rnd() * .3));
  }
  hurt(t, dmg) {
    const G = this.G, P = G.player;
    if (t === P) {
      const diff = DIFFICULTIES[G.settings.difficulty] || DIFFICULTIES.castaway;
      P.damage(dmg * diff.enemyDamage, `Killed by a ${this.sp.name}`, this.pos, this);
      const push = this.sp.hp > 380 ? 7 : 2; _b.subVectors(P.pos, this.pos).setY(0).normalize(); P.vel.addScaledVector(_b, push); if (push > 5) P.vel.y += 3.2;
      G.audio.play('hit_flesh', { position: P.pos });
    } else {
      _b.copy(t.pos); _b.y += t.sp ? t.hipY * .9 : 1.1;
      if (t.sp) { t.takeDamage(dmg, this.pos, _b.clone(), 'beast', this); if (this.tamed && !t.alive) this.gainXP(t.sp.xp * (1 + .05 * t.level)); }
      else { t.takeDamage(dmg, this.pos, _b.clone(), 'beast', this); if (t.kind === 'smuggler') this.M.provoke(t, this); if (this.tamed && !t.alive) this.gainXP(14); if (!t.alive && this.rider) G.bus.emit('dino:riderKill', { agent: t }); }
      if (this.distP < 90) { G.fx.impact(_b, null, 'flesh'); G.audio.play('hit_flesh', { position: _b }); }
      if (!this.tamed && this.sp.diet === 'meat' && t.sp && !t.alive) { this.corpse = t; this.hunger = 1; this.setState('feed', 45); this.target = null; }
    }
  }

  // ------------------------------------------------------------------ animation
  animate(dt) {
    const V = this.root.visible, sp = this.sp;
    this.root.position.copy(this.pos); this.root.rotation.y = this.yaw;
    this.skip += dt;
    if (!V) return;
    // far animals move their joints less often
    const every = this.distP > 220 ? .12 : this.distP > 110 ? .05 : 0;
    if (this.skip < every) return;
    dt = this.skip; this.skip = 0;
    const G = this.G, s = this.size, near = this.distP < 90, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), L = Math.max(.5, Math.abs(this.rig.rest.chest.z - this.rig.rest.hips.z) + .4) * s;
    const S = this.anim ||= {};
    S.speed = this.flying || this.airborne ? 0 : this.speed / s; S.turn = this.turnRate; S.fly = this.flying ? 1 : 0; S.air = this.airborne && !this.flying ? 1 : 0;
    S.down = this.ko || !this.alive ? 1 : 0; S.rest = this.state === 'rest' && !this.rider && this.speed < .1 ? 1 : 0;
    S.graze = (this.state === 'graze' && this.speed < .3 && !this.rider) || this.eating > 0 ? 1 : 0; S.alert = this.state === 'hunt' || this.angry > 0 ? 1 : 0;
    this.rig.breath = this.alive ? 1 : 0;
    if (this.flying) { S.pitch = clamp(-this.vy * .055, -.5, .6); S.bank = clamp(-this.turnRate * .55, -.8, .8); S.roll = 0; S.flap = this.rider ? this.flapK ?? 1 : this.vy > .6 ? 1 : this.vy < -1.5 ? .05 : .38 + .3 * Math.sin(this.rig.t * .8); S.ground = null; if (this.distP < 50 && Math.sin(this.rig.flap) > .96 && S.flap > .5 && (this.beatT = (this.beatT || 0) - dt) < 0) { this.beatT = .5; G.audio.play('wing_beat', { position: this.pos, volume: .5 * S.flap }); } }
    else {
      const gf = this.ground(this.pos.x + sy * L, this.pos.z + cy * L, this.pos.y + .5), gb = this.ground(this.pos.x - sy * L, this.pos.z - cy * L, this.pos.y + .5), M = this.rig.M;
      const p = this.swim || this.airborne ? 0 : clamp(-Math.atan2(gf - gb, 2 * L) * (S.down ? 1 : M.follow), -.55, .55); S.pitch = p; S.bank = S.rest ? 0 : clamp(-this.turnRate * this.speed * .012, -.16, .16);
      if (this.rig.quad) { const w = this.bodyR, gl = this.ground(this.pos.x + cy * w, this.pos.z - sy * w, this.pos.y + .5), gr = this.ground(this.pos.x - cy * w, this.pos.z + sy * w, this.pos.y + .5); S.roll = clamp(Math.atan2(gl - gr, 2 * w) * .5, -.3, .3); } else S.roll = 0;
      const sp_ = Math.sin(p);
      S.ground = near && !this.swim && !this.airborne && !S.down ? (this.footG ||= (i, x, z) => { const Y = this.yaw, sn = Math.sin(Y), cs = Math.cos(Y), k = this.size; return (this.ground(this.pos.x + (x * cs + z * sn) * k, this.pos.z + (-x * sn + z * cs) * k, this.pos.y + .5) - (this.pos.y - z * k * this._sp)) / k; }) : null; this._sp = sp_;
    }
    // heads follow what they are interested in
    const t = this.target || (this.fear <= 0 && this.distP < (this.tamed ? 14 : 30) && !G.cinematic && !this.rider && this.state !== 'graze' ? G.player : null);
    if (this.rider) S.look = [clamp(angleDiff(this.yaw, G.player.yaw + Math.PI), -1, 1) * .8, -G.player.pitch * .4];
    else if (t && S.down === 0) { this.headPos(_a); const ty = t.pos.y + (t.sp ? t.hipY : 1.4); S.look = [angleDiff(this.yaw, Math.atan2(t.pos.x - this.pos.x, t.pos.z - this.pos.z)), Math.atan2(_a.y - ty, Math.hypot(t.pos.x - _a.x, t.pos.z - _a.z))]; if (Math.abs(S.look[0]) > 2) S.look = null; } else S.look = null;
    this.rig.update(dt, S);
    for (const i of this.rig.footDown) this.footfall(i);
  }
  footfall(i) {
    const G = this.G, sp = this.sp, d = this.distP; if (d > 110) return;
    const J = this.rig.joint(this.rig.legs[i].names[3], _a);
    if (sp.step > 0) { G.audio.play('dino_step', { position: J, volume: sp.step * (.35 + Math.min(.65, this.speed / sp.run)), pitch: 1.5 - sp.step * .5 }); if (!this.rider) { const k = sp.step * .42 * (1 - d / 48) * (.4 + Math.min(.6, this.speed / sp.run)); if (k > 0) G.player.shake = Math.max(G.player.shake, k); } if (d < 60 && sp.step > .3) G.fx.impact(J, null, surfaceAt(J.x, J.z) === 'sand' ? 'sand' : 'dirt'); }
    else if (d < 22) { const s = surfaceAt(J.x, J.z); G.audio.play(s === 'water' ? 'footstep_water' : s === 'sand' ? 'footstep_sand' : s === 'rock' ? 'footstep_rock' : 'footstep_grass', { position: J, volume: .35 * Math.min(1, this.bodyR * 2), pitch: .8 }); }
  }

  // ------------------------------------------------------------------ saving
  save() {
    const r = (v) => Math.round(v * 100) / 100;
    return { k: this.kind, p: [r(this.pos.x), r(this.pos.y), r(this.pos.z), r(this.yaw)], h: [r(this.home.x), r(this.home.z)], l: this.level, hp: r(this.health / this.maxHealth), sz: r(this.size), sx: this.sex, sh: this.shade.map(r), t: this.tamed ? 1 : 0, n: this.name, o: this.order, st: this.stance, sd: this.saddled ? 1 : 0, pt: this.pts, pp: this.points, xp: Math.round(this.xp), hg: r(this.hunger), tq: r(this.torpor), tk: r(this.tameK), ef: r(this.eff), b: this.bag?.serialize() };
  }
  static load(M, s) {
    const d = new Dino(M, s.k, new THREE.Vector3(s.p[0], s.p[1], s.p[2]), s.l, { yaw: s.p[3], size: s.sz, sex: s.sx, shade: s.sh });
    d.pts = { ...d.pts, ...s.pt }; d.points = s.pp || 0; d.xp = s.xp || 0; d.setLevel(s.l); d.health = d.maxHealth * (s.hp ?? 1); d.hunger = s.hg || 0; d.eff = s.ef ?? 1;
    if (s.h) d.home.set(s.h[0], 0, s.h[1]);
    if (s.b) { d.bag = new Inventory(M.G.bus, d.sp.slots, 'bag:changed'); d.bag.load(s.b); }
    if (s.t) { d.tame(true); d.name = s.n; d.order = s.o || 'stay'; d.stance = s.st || 'defend'; if (s.sd) { d.saddled = true; M.fitSaddle(d); } }
    else if (s.tq > 0) { d.bag ||= new Inventory(M.G.bus, d.sp.slots, 'bag:changed'); d.ko = true; d.state = 'ko'; d.torpor = s.tq; d.tameK = s.tk || 0; }
    return d;
  }
}
void smoothstep;
