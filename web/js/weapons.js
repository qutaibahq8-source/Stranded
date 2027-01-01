// First-person viewmodels and everything the player does with the held item.
import * as THREE from 'three';
import { ITEMS } from './data.js';
import { cloneAsset, hasAsset } from './assets.js';
import { FPArms, makeWeapon } from './characters.js';
import { heightAt, waterLevelAt } from './world/heightfield.js';
import { damp, clamp, smoothstep } from './util/noise.js';
import { makeFishMesh } from './world/fish.js';
import { makeTool, makeGoods, makeArrow } from './world/craftgoods.js';

const STATS = {
  fists:   { melee: true, dmg: 9,  range: 2.1, rate: 0.45, nodeDmg: 1, yieldMul: 0.5, stamina: 4 },
  hatchet: { melee: true, dmg: 24, range: 2.5, rate: 0.62, nodeDmg: 3, yieldMul: 1.0, stamina: 6 },
  spear:   { melee: true, dmg: 38, range: 3.3, rate: 0.85, nodeDmg: 1, yieldMul: 0.4, stamina: 7 },
  torch:   { melee: true, dmg: 12, range: 2.2, rate: 0.6, nodeDmg: 0.5, yieldMul: 0.3, stamina: 4 },
  pistol:  { gun: true, dmg: 30, rate: 0.16, spread: 0.014, adsSpread: 0.004, recoil: 0.035, auto: false, reload: 1.5, range: 140, sound: 'gunshot_pistol', noise: 95, zoom: 0.85 },
  rifle:   { gun: true, dmg: 72, rate: 0.95, spread: 0.02, adsSpread: 0.0025, recoil: 0.055, auto: false, reload: 2.6, range: 260, sound: 'gunshot_rifle', noise: 150, zoom: 0.72, boltAction: true, magCap: 5 },
  bow:     { bow: true, dmg: 64, draw: 0.85, zoom: 0.85 },
  rod:     { rod: true },   // fishing.js drives the rod
  club:         { melee: true, dmg: 15, range: 2.5, rate: 0.72, nodeDmg: 0.5, yieldMul: 0.3, stamina: 7, kind: 'club' },   // knocks animals out
  pickaxe:      { melee: true, dmg: 20, range: 2.5, rate: 0.78, nodeDmg: 3, yieldMul: 1.0, stamina: 7 },
  iron_pickaxe: { melee: true, dmg: 30, range: 2.6, rate: 0.72, nodeDmg: 5, yieldMul: 1.0, stamina: 7 },
  iron_axe:     { melee: true, dmg: 44, range: 2.6, rate: 0.66, nodeDmg: 5.5, yieldMul: 1.0, stamina: 7 },
};

// what one blow brings, by tool: [least, most]
const YIELD = {
  wood:  { hatchet: [2, 3], iron_axe: [4, 6], pickaxe: [1, 1], iron_pickaxe: [1, 2], other: [0, 1] },
  stone: { hatchet: [1, 2], iron_axe: [1, 2], pickaxe: [2, 4], iron_pickaxe: [4, 6], other: [0, 0.7] },
  ore:   { pickaxe: [1, 2], iron_pickaxe: [2, 4] },
};
const yieldOf = (what, id) => { const r = YIELD[what][id] || YIELD[what].other; return r ? Math.floor(r[0] + Math.random() * (r[1] - r[0] + 0.999)) : 0; };
const WOODCUT = new Set(['hatchet', 'iron_axe']), DIGGER = new Set(['pickaxe', 'iron_pickaxe']);

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _t = new THREE.Vector3(), _q = new THREE.Quaternion();
const _P = new THREE.Vector3(), _Q = new THREE.Quaternion(), _k = new THREE.Vector3(), _hp = new THREE.Vector3(), _hq = new THREE.Quaternion();
// realistic weapon models (web/assets/weapons) used as viewmodels for these equip ids
const REAL = { rifle: 'weapons/rifle', pistol: 'weapons/pistol', hatchet: 'weapons/hatchet' };
// keyframed hand paths: [[t, pose], ...] -> [poseA, poseB, blend]
function seg(keys, t) {
  for (let i = 0; i < keys.length - 1; i++) if (t <= keys[i + 1][0]) return [keys[i][1], keys[i + 1][1], smoothstep(keys[i][0], keys[i + 1][0], t)];
  const l = keys[keys.length - 1][1]; return [l, l, 0];
}
const ramp = (t, a, b) => smoothstep(a, b, t);

function stdMat(color, rough = 0.7, metal = 0) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); }

function makeArm(side) {
  const g = new THREE.Group();
  const skin = stdMat(0xb98a6a, 0.6), sleeve = stdMat(0x5a5f4a, 0.9);
  const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.042, 0.32, 10), skin);
  fore.rotation.x = Math.PI / 2; fore.position.z = 0.16;
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.054, 0.12, 10), sleeve);
  cuff.rotation.x = Math.PI / 2; cuff.position.z = 0.33;
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.035, 0.09), skin);
  hand.position.set(0, 0, -0.02);
  const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.05), skin);
  fingers.position.set(0, -0.02, -0.06); fingers.rotation.x = 0.9;
  const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.05), skin);
  thumb.position.set(side * -0.04, 0.005, -0.03); thumb.rotation.y = side * 0.5;
  for (const m of [fore, cuff, hand, fingers, thumb]) { m.castShadow = false; g.add(m); }
  return g;
}

function fallbackItem(id) {
  const g = new THREE.Group();
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; g.add(m); return m; };
  switch (id) {
    case 'hatchet': add(new THREE.CylinderGeometry(0.016, 0.02, 0.42), stdMat(0x6b4f33), 0, 0, 0.1, Math.PI / 2); add(new THREE.BoxGeometry(0.03, 0.1, 0.12), stdMat(0x555555, 0.8), 0, 0.03, 0.3); break;
    case 'spear': add(new THREE.CylinderGeometry(0.014, 0.016, 1.8), stdMat(0x7a5a3a), 0, 0, 0.4, Math.PI / 2); add(new THREE.ConeGeometry(0.03, 0.16, 6), stdMat(0x444444, 0.6), 0, 0, 1.36, Math.PI / 2); break;
    case 'pistol': add(new THREE.BoxGeometry(0.03, 0.11, 0.06), stdMat(0x222222, 0.5, 0.4), 0, -0.05, 0); add(new THREE.BoxGeometry(0.03, 0.04, 0.19), stdMat(0x1a1a1a, 0.4, 0.6), 0, 0.02, 0.06); break;
    case 'rifle': add(new THREE.BoxGeometry(0.05, 0.08, 0.55), stdMat(0x1f1f1f, 0.5, 0.5), 0, 0.02, 0.18); add(new THREE.CylinderGeometry(0.012, 0.012, 0.35), stdMat(0x111111, 0.4, 0.8), 0, 0.04, 0.6, Math.PI / 2); add(new THREE.BoxGeometry(0.04, 0.17, 0.06), stdMat(0x2a2a2a), 0, -0.08, 0.12); add(new THREE.BoxGeometry(0.045, 0.07, 0.25), stdMat(0x5a3d26, 0.7), 0, 0, -0.18); break;
    case 'bow': { const c = add(new THREE.TorusGeometry(0.55, 0.012, 6, 24, Math.PI * 0.8), stdMat(0x6b4a2a)); c.rotation.z = Math.PI / 2 + Math.PI * 0.1; c.position.z = -0.35; break; }
    case 'torch': add(new THREE.CylinderGeometry(0.02, 0.025, 0.55), stdMat(0x5a3f28), 0, 0, 0.15, Math.PI / 2); add(new THREE.CylinderGeometry(0.04, 0.035, 0.1), stdMat(0x3a2a20), 0, 0, 0.42, Math.PI / 2); break;
    case 'coconut': add(new THREE.SphereGeometry(0.08, 12, 10), stdMat(0x6a4a2a, 0.9)); break;
    case 'raw_meat': case 'cooked_meat': add(new THREE.SphereGeometry(0.07, 10, 8), stdMat(id === 'raw_meat' ? 0xa83a3a : 0x6a3a1e, 0.6)).scale.set(1.3, 0.7, 1); break;
    case 'berries': for (let i = 0; i < 6; i++) add(new THREE.SphereGeometry(0.015, 8, 6), stdMat(0x8a1030, 0.4), (i % 3) * 0.03 - 0.03, Math.floor(i / 3) * 0.025, 0); break;
    case 'bandage': add(new THREE.CylinderGeometry(0.04, 0.04, 0.07, 12), stdMat(0xe8e2d2, 0.9), 0, 0, 0, Math.PI / 2); break;
    case 'medkit': add(new THREE.BoxGeometry(0.16, 0.1, 0.06), stdMat(0xb02a2a, 0.6)); add(new THREE.BoxGeometry(0.06, 0.02, 0.062), stdMat(0xffffff), 0, 0, 0); break;
    case 'flask': add(new THREE.CylinderGeometry(0.05, 0.06, 0.18, 10), stdMat(0x6a4a30, 0.8)); break;
    case 'bottled_water': add(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 10), new THREE.MeshStandardMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.6, roughness: 0.1 })); break;
    case 'raw_fish': case 'cooked_fish': { const f = makeFishMesh('mullet', 0.45, { cooked: id === 'cooked_fish' }); f.rotation.set(0, Math.PI / 2, 0.3); g.add(f); break; }
    case 'bait': for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.03, 0.02, 0.03), stdMat(0xb8545a, 0.5), (i % 2) * 0.035 - 0.017, 0, Math.floor(i / 2) * 0.035).rotation.set(i, i * 2, 0); break;
    case 'canned_food': add(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 12), stdMat(0xaaaaaa, 0.3, 0.9)); break;
    case 'campfire': for (let i = 0; i < 4; i++) { const s = add(new THREE.CylinderGeometry(0.02, 0.02, 0.35), stdMat(0x6b4f33)); s.rotation.z = Math.PI / 2; s.position.y = i * 0.03; s.rotation.y = i * 0.6; } break;
    default: add(new THREE.BoxGeometry(0.12, 0.08, 0.12), stdMat(0x888888, 0.5, 0.5));
  }
  return g;
}

export class Weapons {
  constructor(G) {
    this.G = G;
    this.vm = new THREE.Group();
    this.vm.name = 'viewmodel';
    G.camera.add(this.vm);
    this.armR = makeArm(1); this.armL = makeArm(-1);
    this.vm.add(this.armR, this.armL);
    this.itemHolder = new THREE.Group();
    this.vm.add(this.itemHolder);
    this.itemObj = null;
    this.slot = -1; this.id = null; this.stats = STATS.fists;
    this.cool = 0; this.anim = null; this.animT = 0; this.equipT = 1;
    this.reloading = 0; this.drawing = 0; this.aimT = 0;
    this.sway = new THREE.Vector2(); this.kick = 0;
    this.torchLight = new THREE.PointLight(0xffa050, 0, 22, 1.6);
    this.torchLight.castShadow = false;
    this.vm.add(this.torchLight);
    this.torchEmitter = null; this.torchLit = false;
    this.aimZoom = 1;
    this.arrows = [];
    this.arrowGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.75, 5); this.arrowGeo.rotateX(Math.PI / 2);
    this.arrowMat = stdMat(0x8a6a44);
    this.arrowKind = 'arrow';
    this.ghost = null;
    this.hitmarker = 0;
    this.progress = null;
    this.vm.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
    // first-person forearms + hands cut from the castaway avatar, IK'd onto the weapon grips
    this.fp = hasAsset('chars/fp_arms') ? new FPArms() : null;
    if (this.fp && !this.fp.ok) this.fp = null;
    if (this.fp) { this.vm.add(this.fp.root); this.armR.visible = this.armL.visible = false; }
    this.wpn = null; this.slideKick = 0;
  }

  get stack() { return this.slot >= 0 ? this.G.inventory.slots[this.slot] : null; }

  equip(slot) {
    const G = this.G;
    if (slot === this.slot && slot >= 0) slot = -1; // toggle holster
    this.slot = slot;
    const st = this.stack;
    const id = st ? st.id : null;
    if (id === this.id && this.itemObj) return;
    this.id = id;
    const def = id ? ITEMS[id] : null;
    this.stats = def?.equip ? STATS[def.equip] : STATS.fists;
    if (this.itemObj) { this.itemHolder.remove(this.itemObj); this.itemObj = null; }
    if (this.ghost) { G.scene.remove(this.ghost); this.ghost = null; }
    this.reloading = 0; this.drawing = 0; this.anim = null; this.equipT = 0;
    this.setTorch(false);
    this.wpn = null;
    if (id) {
      const assetName = def.equip && ['rifle', 'pistol', 'hatchet', 'spear', 'bow', 'torch'].includes(def.equip) ? def.equip : null;
      this.wpn = REAL[def.equip] && hasAsset(REAL[def.equip]) ? makeWeapon(def.equip) : null;
      if (this.wpn) for (const sc of this.wpn.scopes) sc.visible = false; // iron sights: the scope would block them
      let obj = this.wpn ? this.wpn.obj : assetName ? cloneAsset(assetName) : null;
      if (!obj && def.equip === 'rod' && G.fishing) obj = G.fishing.makeRod();
      if (!obj && def.placeable === 'fish_trap' && G.fishing) { obj = new THREE.Group(); const t = G.fishing.makeTrapMesh(); t.scale.setScalar(0.28); t.rotation.set(0.3, 0.5, 0); t.position.set(0, -0.08, 0); obj.add(t); }
      if (!obj && !assetName) obj = makeTool(def.build ? 'mallet' : def.equip || '') || (def.build || def.saddle || (!def.equip && !def.placeable) ? makeGoods(def.build ? '' : id) : null);
      if (obj) obj.rotation.y = Math.PI; // models face +Z; the camera looks down -Z
      else { obj = fallbackItem(def.equip || id); obj.rotation.y = Math.PI; }
      obj.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
      this.itemObj = obj;
      this.itemHolder.add(obj);
      if (def.equip === 'torch') this.setTorch(true);
      if (def.placeable) this.makeGhost();
      G.audio.play('swing', { volume: 0.25, pitch: 1.4 });
    }
    G.bus.emit('weapon:equipped', { id });
  }

  setTorch(on) {
    this.torchLit = on;
    this.torchLight.intensity = on ? 30 : 0;
    if (on && !this.torchEmitter) {
      this.torchEmitter = this.G.fx.addEmitter('torch', new THREE.Vector3(), { follow: this.itemHolder, offset: new THREE.Vector3(0, 0, -0.5) });
      this.torchLoop = this.G.audio.startLoop('torch', { volume: 0.4 });
    } else if (!on && this.torchEmitter) {
      this.G.fx.removeEmitter(this.torchEmitter); this.torchEmitter = null;
      this.torchLoop?.stop(0.2); this.torchLoop = null;
    }
  }

  makeGhost() {
    const trap = this.id && ITEMS[this.id]?.placeable === 'fish_trap';
    const g = trap ? this.G.fishing.makeTrapMesh() : this.G.interact.makeCampfireMesh(true);
    g.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.45; o.material.depthWrite = false; } });
    this.ghost = g;
    this.G.scene.add(g);
  }

  ammoInfo() {
    const st = this.stack;
    if (!st) return null;
    const def = ITEMS[st.id];
    if (def.mag) return { mag: st.mag || 0, reserve: this.G.inventory.count(def.ammo) };
    if (def.equip === 'bow') return { mag: this.drawing > 0 ? 1 : 0, reserve: this.G.inventory.count(this.arrowId()), kind: this.arrowId() === 'tranq_arrow' ? 'tranq' : null };
    return null;
  }

  update(dt, input, canAct) {
    const G = this.G, P = G.player;
    // the held stack may have been consumed / moved
    const st = this.stack;
    if (this.slot >= 0 && (!st || st.id !== this.id)) this.equip(st ? this.slot : -1);
    if (this.slot < 0 && this.id) this.equip(-1);
    this.cool = Math.max(0, this.cool - dt);
    this.hitmarker = Math.max(0, this.hitmarker - dt);
    this.equipT = Math.min(1, this.equipT + dt * 3);
    const S = this.stats;
    const def = this.id ? ITEMS[this.id] : null;

    // --- aiming
    const canAim = (S.gun || S.bow) && canAct && !P.swimming;
    const aiming = canAim && input.mouse.right && this.reloading <= 0;
    P.aiming = aiming;
    this.aimT = damp(this.aimT, aiming ? 1 : 0, 14, dt);
    this.aimZoom = S.zoom || 1;

    if (canAct && !P.dead) {
      if (S.gun) this.updateGun(dt, input, st, def);
      else if (S.bow) this.updateBow(dt, input);
      else if (S.rod) { /* the rod is worked by fishing.js */ }
      else if (def?.consumable || def?.uses) { if (input.mouse.leftPressed || input.pressed('KeyF')) this.useConsumable(); }
      else if (def?.placeable) this.updatePlacement(input);
      else if (def?.build) { const n = G.stats.built || 0; G.building.place(input, this.slot); if ((G.stats.built || 0) > n) { this.anim = 'swing'; this.animT = 0.3; } }
      else if (def?.saddle) { if (input.mouse.leftPressed) G.ui.notify('Look at your tamed animal and press G to put the saddle on', 'info', 'saddle'); }
      else this.updateMelee(dt, input);
      if (input.pressed('KeyF') && !(def?.consumable || def?.uses)) this.quickUse();
    }
    if (this.torchLit && st) {
      st.dur = (st.dur ?? ITEMS.torch.durability) - dt;
      this.torchLight.intensity = 26 + Math.sin(G.time * 17) * 3 + Math.sin(G.time * 7.3) * 4;
      if (st.dur <= 0) { G.inventory.removeAt(this.slot, 1); G.ui.notify('Your torch burned out', 'warn'); }
    }
    this.updateArrows(dt);
    this.animate(dt, input);
  }

  // ---------------- melee & gathering ----------------
  updateMelee(dt, input) {
    const G = this.G, S = this.stats;
    if (input.mouse.left && this.cool <= 0 && !this.anim) {
      if (G.player.stamina < 3) return;
      this.anim = 'swing'; this.animT = 0; this.cool = S.rate; this.didHit = false;
      G.player.stamina -= S.stamina; G.player.staminaDelay = 0.6;
      G.audio.play('swing', { volume: 0.6, pitch: 0.9 + Math.random() * 0.2 });
    }
    if (this.anim === 'swing' && !this.didHit && this.animT > 0.42) { this.didHit = true; this.meleeHit(); }
  }

  meleeHit() {
    const G = this.G, S = this.stats, P = G.player;
    const eye = P.eyePos(_o), dir = P.forward(_d);
    // enemies & animals first
    const ai = G.ai.raycast(eye, dir, S.range + 0.4);
    if (ai) {
      const dmg = S.dmg * (ai.part === 'head' ? 1.6 : 1) * (P.sprinting ? 1.2 : 1);
      if (ai.dino?.tamed) return;                                            // no hitting friends
      ai.agent.takeDamage(dmg * P.power, eye, ai.point, S.kind || 'melee');
      G.dinos?.struck(ai.agent);
      G.audio.play(S.kind === 'club' ? 'hit_wood' : 'hit_flesh', { position: ai.point, pitch: S.kind === 'club' ? 0.7 : 1 });
      G.fx.impact(ai.point, null, 'flesh');
      this.hitmarker = 0.2;
      this.wear(1);
      return;
    }
    // spearfishing: a fish on the line of the thrust, or a splash where it breaks the surface
    if (this.id === 'spear' && G.fishing?.spearStrike(eye, dir, S.range + 0.2)) { if (G.fishing.lastSpear) { this.hitmarker = 0.2; this.wear(1); } return; }
    // a carcass: cut off hide and meat
    const body = G.dinos?.raycast(eye, dir, S.range + 0.3, { dead: true, fat: 0.12 });
    if (body && !body.dino.alive) { G.dinos.carve(body.dino, this.id, body.point.clone()); this.wear(1); G.player.shake = Math.max(G.player.shake, 0.1); return; }
    const o = G.ore?.pick(eye, dir, S.range + 0.2), n = G.veg.pick(eye, dir, S.range);
    if (o && (!n || o.distance < n.distance)) { this.mine(o, eye, dir); return; }
    if (n) {
      const node = n.node;
      const point = _t.copy(eye).addScaledVector(dir, n.distance);
      const T = node.type;
      const wood = T === 'palm' || T === 'tree', stone = T === 'rock';
      if (wood || stone) {
        const res = G.veg.harvest(node, S.nodeDmg);
        const got = yieldOf(wood ? 'wood' : 'stone', this.id);
        if (got) { G.giveItem(wood ? 'wood' : 'stone', got); G.bus.emit('harvest', { id: wood ? 'wood' : 'stone', count: got, from: T }); G.floaters?.text(point, `+${got} ${wood ? 'wood' : 'stone'}`, 'good'); }
        if (wood && Math.random() < 0.3) G.giveItem('fiber', 1);
        if (res?.dropCoconut) G.interact.spawnPickup('coconut', 1, new THREE.Vector3(node.x + (Math.random() - 0.5) * 2, heightAt(node.x, node.z) + 0.1, node.z + (Math.random() - 0.5) * 2), { physics: true, fromY: node.y + 10 * node.scale });
        G.audio.play(wood ? 'hit_wood' : 'hit_stone', { position: point });
        G.fx.impact(point, dir.clone().negate(), wood ? 'wood' : 'stone');
        if (res?.depleted) { G.ui.notify(wood ? 'Tree felled' : 'Boulder depleted', 'info'); if (wood) G.audio.play('metal_creak', { position: point, pitch: 0.5, volume: 0.6 }); }
        if (!got && this.id == null) G.ui.notify(wood ? 'Use a hatchet for more wood' : 'Use a hatchet or a pickaxe to break stone', 'info');
        this.wear((wood ? WOODCUT : DIGGER).has(this.id) ? 1 : 2);
        G.player.shake = Math.max(G.player.shake, 0.12);
        return;
      }
    }
    // world hit (terrain / structures)
    const t = G.collision.raycast(eye, dir, S.range, { circles: false });
    if (t > 0) {
      const p = _t.copy(eye).addScaledVector(dir, t);
      G.fx.impact(p, null, p.y < 3 ? 'sand' : 'stone');
      G.audio.play(p.y < 3 ? 'footstep_sand' : 'hit_stone', { position: p, volume: 0.6 });
    }
  }

  // a blow at an ironstone boulder
  mine(o, eye, dir) {
    const G = this.G, p = _t.copy(eye).addScaledVector(dir, o.distance).clone(), dig = DIGGER.has(this.id);
    G.audio.play('hit_stone', { position: p, pitch: dig ? 1.15 : 0.95 });
    G.fx.impact(p, dir.clone().negate(), 'stone'); if (dig) G.fx.impact(p, dir.clone().negate(), 'metal');
    G.player.shake = Math.max(G.player.shake, 0.14); this.wear(dig ? 1 : 2);
    if (!dig) { if (!(this.oreHint > G.time)) { this.oreHint = G.time + 6; G.ui.notify('Ironstone. You need a pickaxe to get the ore out.', 'info', 'pickaxe'); } return; }
    const r = G.ore.harvest(o.node, this.stats.nodeDmg), ore = yieldOf('ore', this.id), rock = Math.random() < 0.6 ? 1 : 0;
    G.giveItem('ore', ore); if (rock) G.giveItem('stone', rock);
    G.floaters?.text(p, `+${ore} iron ore`, 'good'); G.bus.emit('harvest', { id: 'ore', count: ore, from: 'ore' });
    if (r.depleted) { G.ui.notify('The boulder is broken up', 'info', 'ore'); G.audio.play('hit_stone', { position: p, pitch: 0.55 }); for (let i = 0; i < 4; i++) G.fx.impact(p.clone().add(_d.set(Math.random() - 0.5, Math.random() * 0.6 - 0.3, Math.random() - 0.5)), null, 'stone'); }
  }

  wear(n) {
    const st = this.stack;
    if (!st || st.dur == null || this.id === 'torch') return;
    st.dur -= n;
    if (st.dur <= 0) { this.G.inventory.removeAt(this.slot, 1); this.G.ui.notify(`${ITEMS[this.id].name} broke`, 'warn'); this.G.audio.play('hit_wood', { pitch: 0.6 }); }
  }

  // ---------------- guns ----------------
  updateGun(dt, input, st, def) {
    const G = this.G, S = this.stats;
    if (this.reloading > 0) {
      this.reloading -= dt;
      this.progress = { label: 'Reloading', value: 1 - this.reloading / S.reload };
      if (this.reloading <= 0) {
        const need = this.magSize(def) - (st.mag || 0);
        const have = G.inventory.count(def.ammo);
        const k = Math.min(need, have);
        if (k > 0) { G.inventory.remove(def.ammo, k); st.mag = (st.mag || 0) + k; }
        this.progress = null;
      }
      return;
    }
    this.progress = null;
    if (input.pressed('KeyR') && (st.mag || 0) < this.magSize(def) && G.inventory.count(def.ammo) > 0) { this.startReload(); return; }
    const trigger = S.auto ? input.mouse.left : input.mouse.leftPressed;
    if (trigger && this.cool <= 0) {
      if ((st.mag || 0) <= 0) {
        if (G.inventory.count(def.ammo) > 0) this.startReload();
        else if (input.mouse.leftPressed) { G.audio.play('empty_click'); G.ui.notify('Out of ammo', 'warn'); }
        this.cool = 0.25;
        return;
      }
      st.mag--;
      this.cool = S.rate;
      this.fire();
    }
  }

  magSize(def) { return this.stats.magCap ? Math.min(this.stats.magCap, def.mag) : def.mag; }
  startReload() { this.reloading = this.stats.reload; this.G.audio.play('reload'); this.anim = 'reload'; this.animT = 0; }

  fire() {
    const G = this.G, S = this.stats, P = G.player;
    G.bus.emit('weapon:fired', { id: this.id });
    const eye = P.eyePos(_o);
    const dir = P.forward(_d);
    const hs = Math.hypot(P.vel.x, P.vel.z);
    const spread = (this.aimT > 0.5 ? S.adsSpread : S.spread) * (1 + hs * 0.12 + (P.onGround || P.swimming ? 0 : 1.5)) * (P.crouched ? 0.75 : 1);
    dir.x += (Math.random() - 0.5) * spread * 2; dir.y += (Math.random() - 0.5) * spread * 2; dir.z += (Math.random() - 0.5) * spread * 2;
    dir.normalize();
    const muzzle = this.muzzleWorld(new THREE.Vector3());
    G.fx.muzzle(muzzle, dir, this.id === 'rifle');
    G.audio.play(S.sound, { volume: 1 });
    G.ai.noise(P.pos, S.noise, 'gunshot');
    this.kick = 1; this.slideKick = 1;
    if (S.boltAction) { this.anim = 'bolt'; this.animT = 0; setTimeout(() => this.G.audio.play('reload', { volume: 0.35, pitch: 1.5 }), 260); }
    P.recoil += S.recoil * (this.aimT > 0.5 ? 0.6 : 1);
    P.recoilYaw += (Math.random() - 0.5) * S.recoil * 0.5;
    P.pitch += S.recoil * 0.35;
    const hit = G.combatRay(eye, dir, S.range);
    G.fx.tracer(muzzle, hit.point);
    if (hit.agent) {
      const mul = hit.part === 'head' ? 2.6 : 1;
      hit.agent.takeDamage(S.dmg * (hit.dino && hit.part === 'head' ? 2 : mul), eye, hit.point, 'bullet');
      G.dinos?.struck(hit.agent);
      G.fx.impact(hit.point, null, 'flesh');
      this.hitmarker = 0.18;
      G.audio.play('bullet_impact', { position: hit.point, volume: 0.5 });
    } else if (hit.kind) {
      G.fx.impact(hit.point, hit.normal, hit.kind);
      if (hit.kind !== 'water' && Math.random() < 0.25) G.audio.play('ricochet', { position: hit.point, volume: 0.4 });
    }
  }

  muzzleWorld(out) {
    let m = null;
    this.itemObj?.traverse((o) => { if (!m && o.name === 'muzzle') m = o; });
    if (m) return m.getWorldPosition(out);
    return this.itemHolder.localToWorld(out.set(0, 0.03, -0.6));
  }

  // ---------------- bow ----------------
  updateBow(dt, input) {
    const G = this.G, S = this.stats;
    if (input.pressed('KeyR')) {
      const other = this.arrowId() === 'arrow' ? 'tranq_arrow' : 'arrow';
      if (G.inventory.count(other)) { this.arrowKind = other; G.audio.play('ui_hover'); G.ui.notify(`${ITEMS[other].name}s ready`, 'info', other); } else G.ui.notify(other === 'tranq_arrow' ? 'You have no tranquilliser arrows' : 'You have no plain arrows', 'info');
    }
    const arrows = G.inventory.count(this.arrowId());
    if (input.mouse.left && this.cool <= 0 && arrows > 0) {
      if (this.drawing === 0) G.audio.play('metal_creak', { volume: 0.25, pitch: 2.2 });
      this.drawing = Math.min(1, this.drawing + dt / S.draw);
      this.progress = null;
    } else if (this.drawing > 0) {
      if (this.drawing > 0.25) this.shootArrow(this.drawing);
      this.drawing = 0; this.cool = 0.35;
    } else if (input.mouse.leftPressed && arrows <= 0) { G.ui.notify('No arrows. Craft some.', 'warn'); }
  }

  // the chosen arrow, or the other kind when that one has run out
  arrowId() { const I = this.G.inventory, o = this.arrowKind === 'arrow' ? 'tranq_arrow' : 'arrow'; return !I.count(this.arrowKind) && I.count(o) ? o : this.arrowKind; }

  shootArrow(power) {
    const G = this.G, P = G.player;
    const kind = this.arrowId(), tranq = kind === 'tranq_arrow';
    G.inventory.remove(kind, 1);
    const eye = P.eyePos(new THREE.Vector3());
    const dir = P.forward(new THREE.Vector3());
    const mesh = makeArrow(tranq);
    mesh.position.copy(eye).addScaledVector(dir, 0.6);
    G.scene.add(mesh);
    const speed = 18 + power * 42;
    this.arrows.push({ mesh, vel: dir.multiplyScalar(speed), life: 90, stuck: false, dmg: this.stats.dmg * (0.35 + power * 0.65) * (tranq ? 0.14 : 1), kind: tranq ? 'tranq' : 'arrow' });
    G.audio.play('bow_release');
    G.ai.noise(P.pos, 6, 'arrow');
  }

  updateArrows(dt) {
    const G = this.G;
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i];
      a.life -= dt;
      if (a.life <= 0) { G.scene.remove(a.mesh); this.arrows.splice(i, 1); continue; }
      if (a.stuck) { // pull it out again when walking past
        if (a.life < 88 && a.mesh.position.distanceToSquared(G.player.pos) < 2.9 && !G.player.mount && G.giveItem(a.id, 1, true) === 0) { G.audio.play('pickup', { volume: 0.4, pitch: 1.3 }); G.scene.remove(a.mesh); this.arrows.splice(i, 1); }
        continue;
      }
      a.vel.y -= 9.8 * dt;
      const step = a.vel.length() * dt;
      _d.copy(a.vel).normalize();
      const hitAI = G.ai.raycast(a.mesh.position, _d, step + 0.1);
      if (hitAI) {
        hitAI.agent.takeDamage(a.dmg * (hitAI.part === 'head' && a.kind === 'arrow' ? 2.2 : 1), G.player.pos, hitAI.point, a.kind);
        G.dinos?.struck(hitAI.agent);
        G.fx.impact(hitAI.point, null, 'flesh'); G.audio.play('arrow_hit', { position: hitAI.point });
        this.hitmarker = 0.2;
        G.scene.remove(a.mesh); this.arrows.splice(i, 1); continue;
      }
      const wl = waterLevelAt(a.mesh.position.x, a.mesh.position.z);
      if (Math.min(a.mesh.position.y, a.mesh.position.y + a.vel.y * dt) < wl + 0.6 && G.fishing?.arrowHit(a.mesh.position, _d, step + 0.1)) { this.hitmarker = 0.2; G.scene.remove(a.mesh); this.arrows.splice(i, 1); continue; }
      const t = G.collision.raycast(a.mesh.position, _d, step + 0.05, { step: 0.15 });
      if (t >= 0) { a.mesh.position.addScaledVector(_d, t); a.stuck = true; a.id = a.kind === 'tranq' ? 'tranq_arrow' : 'arrow'; G.audio.play('arrow_hit', { position: a.mesh.position, volume: 0.6 }); continue; }
      a.mesh.position.addScaledVector(a.vel, dt);
      if (a.mesh.position.y < wl && a.vel.y < 0 && !a.wet) { a.wet = true; G.fx.splash(a.mesh.position, 0.15); a.vel.multiplyScalar(0.2); G.fish?.scare(a.mesh.position, 3.5, 0.9); }
      a.mesh.quaternion.setFromUnitVectors(_t.set(0, 0, 1), _d);
    }
  }

  // ---------------- consumables ----------------
  useConsumable() {
    const G = this.G, st = this.stack;
    if (!st || this.anim) return;
    const def = ITEMS[st.id];
    if (st.id === 'flask') {
      const w = G.player.freshWaterNearby();
      if (w === 'fresh') { st.uses = def.uses; G.audio.play('splash_small'); G.ui.notify('Flask filled', 'item', 'flask'); G.inventory.changed(); return; }
      if ((st.uses || 0) <= 0) { G.ui.notify('The flask is empty. Fill it at fresh water.', 'warn'); return; }
      st.uses--; G.player.consume(def.consumable); G.audio.play('drink'); this.anim = 'eat'; this.animT = 0; G.inventory.changed(); return;
    }
    if (!def.consumable) return;
    const isDrink = st.id === 'bottled_water';
    const isMed = st.id === 'bandage' || st.id === 'medkit';
    if (isMed && G.player.health >= G.player.max.health) { G.ui.notify('You are not hurt', 'info'); return; }
    G.player.consume(def.consumable);
    G.audio.play(isMed ? 'bandage' : isDrink || st.id === 'coconut' ? 'drink' : 'eat');
    if (st.id === 'raw_meat') G.ui.notify('That was a bad idea', 'warn');
    G.inventory.removeAt(this.slot, 1);
    this.anim = 'eat'; this.animT = 0;
    G.stats.consumed = (G.stats.consumed || 0) + 1;
  }

  // F with a weapon out: drink from fresh water by hand
  quickUse() {
    const G = this.G;
    const w = G.player.freshWaterNearby();
    if (w === 'fresh') { G.player.consume({ water: 22 }); G.audio.play('drink'); G.ui.notify('You drink fresh water', 'info'); this.anim = 'eat'; this.animT = 0; }
    else if (w === 'salt') { G.player.consume({ water: -6 }); G.ui.notify('Salt water makes your thirst worse', 'warn'); }
  }

  // ---------------- placement ----------------
  updatePlacement(input) {
    const G = this.G, P = G.player;
    if (!this.ghost) this.makeGhost();
    if (ITEMS[this.id]?.placeable === 'fish_trap') { G.fishing?.placeTrap(input, this.ghost, this.slot); return; }
    const f = P.forward(_d); f.y = 0; f.normalize();
    const x = P.pos.x + f.x * 2.4, z = P.pos.z + f.z * 2.4;
    const y = G.collision.groundAt(x, z, P.pos.y + 1);
    const ok = y > waterLevelAt(x, z) + 0.05 && Math.abs(y - P.pos.y) < 1.5;
    this.ghost.position.set(x, y, z);
    this.ghost.traverse((o) => { if (o.isMesh) o.material.color?.setHex(ok ? 0xffffff : 0xff5555); });
    if (input.mouse.leftPressed && ok) {
      G.interact.addCampfire(new THREE.Vector3(x, y, z), true);
      G.inventory.removeAt(this.slot, 1);
      G.audio.play('fire_ignite', { position: this.ghost.position });
      G.ui.notify('Campfire lit. Respawn point set.', 'info', 'campfire');
    }
  }

  // ---------------- animation ----------------
  animate(dt, input) {
    const P = this.G.player;
    if (this.anim) {
      const dur = this.anim === 'swing' ? this.stats.rate * 0.95 : this.anim === 'reload' ? this.stats.reload || 1.5 : this.anim === 'bolt' ? this.stats.rate * 0.85 : 0.9;
      this.animT += dt / dur;
      if (this.animT >= 1) { this.anim = null; this.animT = 0; }
    }
    const m = input.mouse;
    this.sway.x = damp(this.sway.x, clamp(-m.dx * 0.0006, -0.04, 0.04), 10, dt);
    this.sway.y = damp(this.sway.y, clamp(m.dy * 0.0006, -0.04, 0.04), 10, dt);
    this.kick = damp(this.kick, 0, 16, dt);
    this.slideKick = damp(this.slideKick, 0, 26, dt);
    const bob = P.bobPhase, ba = P.bobAmt;
    const def = this.id ? ITEMS[this.id] : null;
    const kind = def?.equip || (def?.build ? 'mallet' : def ? 'item' : 'fists');
    const real = !!(this.wpn && this.itemObj === this.wpn.obj);
    const rl = this.anim === 'reload' ? this.animT : -1, bolt = this.anim === 'bolt' ? this.animT : -1;
    // working the bolt / reloading pulls the weapon partly out of the shoulder
    const busy = rl >= 0 ? ramp(rl, 0, 0.12) - ramp(rl, 0.88, 1) : bolt >= 0 ? ramp(bolt, 0, 0.15) - ramp(bolt, 0.75, 1) : 0;
    const a = this.aimT * (1 - (rl >= 0 ? busy : 0.55 * busy));
    const H = this.itemHolder;
    // base pose
    let px = 0.2, py = -0.2, pz = -0.42, rx = 0, ry = 0, rz = 0;
    let rArm = [0.2, -0.24, -0.3, 0, 0, 0], lArm = [-0.25, -0.35, -0.3, 0.2, 0, 0], showL = false, showR = true;
    if (real) {
      // hip pose blended into a true sight picture: rear and front sight on the camera axis
      const sr = this.wpn.pts.sight_rear || _t.set(0, 0.07, 0);
      let hip, hr, relief;
      if (kind === 'rifle') { hip = [0.118, -0.148, -0.17]; hr = [0.025, 0.05, 0.06]; relief = 0.27; }
      else if (kind === 'pistol') { hip = [0.12, -0.14, -0.34]; hr = [0.03, 0.06, 0.03]; relief = 0.43; }
      else { hip = [0.2, -0.28, -0.34]; hr = [-0.55, 0.18, -0.12]; relief = 0; }
      const ads = [sr.x, -sr.y, -relief + sr.z];
      const aa = relief ? a : 0;
      px = hip[0] + (ads[0] - hip[0]) * aa; py = hip[1] + (ads[1] - hip[1]) * aa; pz = hip[2] + (ads[2] - hip[2]) * aa;
      rx = hr[0] * (1 - aa); ry = hr[1] * (1 - aa); rz = hr[2] * (1 - aa);
      showL = kind !== 'hatchet';
    } else switch (kind) {
      case 'rifle': px = 0.17 * (1 - a); py = -0.17 + a * 0.085; pz = -0.38 + a * 0.06; rArm = [px + 0.01, py - 0.06, pz + 0.18, -0.2, 0, 0]; lArm = [px - 0.03, py - 0.04, pz - 0.18, -0.1, 0, 0]; showL = true; break;
      case 'pistol': px = 0.16 * (1 - a); py = -0.16 + a * 0.07; pz = -0.36 + a * 0.02; rArm = [px, py - 0.07, pz + 0.05, -0.15, 0, 0]; lArm = [px - 0.04, py - 0.08, pz + 0.06, -0.1, 0.4, 0]; showL = a > 0.3; break;
      case 'bow': px = -0.05; py = -0.12; pz = -0.45; rz = 0.15; lArm = [px, py - 0.02, pz + 0.05, -0.1, 0, 0]; rArm = [0.05, -0.12, -0.2 + this.drawing * 0.15, 0, 0, 0]; showL = true; break;
      case 'spear': px = 0.22; py = -0.18; pz = -0.2; rx = -0.08; rArm = [0.22, -0.22, -0.1, 0, 0, 0]; lArm = [0.12, -0.22, -0.55, 0, 0, 0]; showL = true; break;
      case 'rod': { const R = this.G.fishing?.rodPose() || { rx: 0, oy: 0, oz: 0 }; px = 0.17; py = -0.235 + R.oy; pz = -0.42 + R.oz; rx = 0.6 + R.rx; ry = -0.12; rArm = [px, py - 0.07, pz + 0.12, 0, 0, 0]; lArm = [px - 0.05, py - 0.04, pz - 0.05, 0, 0, 0]; showL = true; break; }
      case 'club': case 'pickaxe': case 'iron_pickaxe': case 'iron_axe': case 'mallet': case 'hatchet': case 'torch': px = 0.24; py = -0.22; pz = -0.38; rx = 0.55; rz = -0.1; rArm = [0.24, -0.27, -0.33, 0, 0, 0]; break;
      case 'fists': showR = showL = !!this.anim; rArm = [0.2, -0.24, -0.36, 0.1, 0, 0]; lArm = [-0.2, -0.26, -0.4, 0.1, 0, 0]; break; // empty hands stay out of view until used
      default: px = 0.16; py = -0.19; pz = -0.36; rArm = [0.16, -0.24, -0.3, 0, 0, 0];
    }
    // procedural motion
    const idle = Math.sin(this.G.time * 1.4) * 0.004 * (1 - a * 0.6);
    const bx = Math.cos(bob) * 0.012 * ba * (1 - a * 0.85), by = Math.abs(Math.sin(bob)) * 0.014 * ba * (1 - a * 0.85);
    let ox = bx + this.sway.x * (1 - a * 0.6), oy = -by + idle + this.sway.y * (1 - a * 0.6) - (1 - this.equipT) * 0.35, oz = this.kick * (real ? 0.035 + 0.03 * (1 - a) : 0.06);
    let arx = this.kick * (real ? 0.07 : 0.12), ary = 0, arz = 0;
    if (this.anim === 'swing') {
      const t = this.animT;
      const wind = Math.sin(Math.min(1, t / 0.35) * Math.PI * 0.5), strike = t > 0.35 ? Math.sin(Math.min(1, (t - 0.35) / 0.25) * Math.PI * 0.5) : 0, rec = t > 0.65 ? (t - 0.65) / 0.35 : 0;
      if (kind === 'spear') { oz += -0.35 * strike * (1 - rec) + 0.08 * wind * (1 - strike); }
      else if (kind === 'fists') { oz += -0.25 * strike * (1 - rec); ox -= 0.08 * strike * (1 - rec); }
      else { arx += 0.9 * wind * (1 - strike) - 1.5 * strike * (1 - rec); arz += -0.35 * strike * (1 - rec); ox -= 0.12 * strike * (1 - rec); oy += 0.05 * wind * (1 - strike); }
    }
    if (this.anim === 'reload' && !real) { const t = Math.sin(this.animT * Math.PI); oy -= 0.12 * t; arz += 0.6 * t; arx -= 0.3 * t; }
    if (real && kind === 'rifle' && busy > 0) { ox -= 0.035 * busy; oy += (rl >= 0 ? 0.03 : -0.02) * busy; oz -= 0.03 * busy; arz += (rl >= 0 ? 0.42 : 0.18) * busy; arx += (rl >= 0 ? 0.18 : 0.05) * busy; }
    if (real && kind === 'pistol' && rl >= 0) { const e = ramp(rl, 0, 0.12) - ramp(rl, 0.9, 1); ox -= 0.06 * e; oy += 0.02 * e; arz -= 0.35 * e; arx += 0.25 * e; ary -= 0.2 * e; }
    if (this.anim === 'eat') { const t = Math.sin(this.animT * Math.PI); ox -= 0.15 * t; oy += 0.1 * t; oz += 0.15 * t; arx += 0.6 * t; }
    if (P.sprinting && !this.anim) { arx -= 0.25; ary += 0.4; ox += 0.04; oy -= 0.04; }
    H.position.set(px + ox, py + oy, pz + oz);
    H.rotation.set(rx + arx, ry + ary, rz + arz);
    if (real) this.animateParts(kind, rl, bolt);
    if (this.fp) {
      this.armR.visible = this.armL.visible = false;
      this.poseArms(kind, real, rl, bolt, showR, showL, rArm, lArm, ox, oy, oz);
    } else {
      this.armR.visible = showR; this.armL.visible = showL;
      this.armR.position.set(rArm[0] + ox, rArm[1] + oy, rArm[2] + oz);
      this.armR.rotation.set(rArm[3] + arx * 0.8, rArm[4] + ary, rArm[5] + arz * 0.8);
      this.armL.position.set(lArm[0] + ox * (kind === 'fists' ? -1 : 1), lArm[1] + oy, lArm[2] + oz * (kind === 'fists' ? 0.2 : 1));
      this.armL.rotation.set(lArm[3] + arx * 0.5, lArm[4], lArm[5]);
      if (kind === 'fists' && this.anim === 'swing') { this.armR.position.z += -0.2 * Math.sin(this.animT * Math.PI); }
    }
    this.torchLight.position.set(H.position.x, H.position.y + 0.25, H.position.z - 0.2);
    this.vm.visible = !P.dead && !this.G.cinematic && !P.mount;
  }

  // moving parts: rifle bolt (lift + pull), pistol slide blowback / rack and magazine change
  animateParts(kind, rl, bolt) {
    const W = this.wpn, pr = W.parts;
    const rest = (o) => { o.position.copy(o.userData.rest.p); o.quaternion.copy(o.userData.rest.q); };
    if (kind === 'rifle') {
      let lift = 0, pull = 0;
      if (rl >= 0) { lift = ramp(rl, 0.1, 0.17) - ramp(rl, 0.8, 0.86); pull = ramp(rl, 0.17, 0.26) - ramp(rl, 0.72, 0.8); }
      else if (bolt >= 0) { lift = ramp(bolt, 0.16, 0.27) - ramp(bolt, 0.6, 0.72); pull = ramp(bolt, 0.27, 0.42) - ramp(bolt, 0.46, 0.6); }
      this.boltLift = lift; this.boltPull = pull;
      for (const o of [pr.bolt, pr.bolt_body]) {
        if (!o) continue;
        rest(o);
        o.quaternion.multiply(_q.setFromAxisAngle(_t.set(0, 0, 1), -1.25 * lift));
        o.position.z -= 0.085 * pull;
      }
    } else if (kind === 'pistol') {
      let back = this.slideKick * 0.028;
      if (rl >= 0) back = Math.max(back, 0.034 * (ramp(rl, 0.72, 0.8) - ramp(rl, 0.8, 0.83)));
      if (pr.slide) { rest(pr.slide); pr.slide.position.z -= back; }
      if (pr.hammer) { rest(pr.hammer); pr.hammer.rotateX(-0.5 * Math.min(1, this.slideKick * 2)); }
      if (pr.mag) {
        rest(pr.mag);
        let drop = 0, vis = true;
        if (rl >= 0) {
          if (rl < 0.3) { drop = 0.3 * ramp(rl, 0.06, 0.22) ** 2; vis = rl < 0.24; }
          else if (rl < 0.42) vis = false;
          else drop = 0.13 * (1 - ramp(rl, 0.42, 0.62));
        }
        pr.mag.position.y -= drop; pr.mag.visible = vis;
      }
    }
  }

  // knob of the rifle bolt in weapon space, following the bolt's lift and pull
  boltKnob(out) {
    const W = this.wpn, b = W.parts.bolt, k0 = W.pts.bolt_knob;
    if (!b || !k0) return out.set(-0.03, 0.04, 0.16);
    out.copy(k0).sub(b.userData.rest.p).applyQuaternion(b.quaternion).add(b.position);
    return out;
  }

  // first-person arms: hands on the weapon's grip points (or the reload / bolt hand paths)
  poseArms(kind, real, rl, bolt, showR, showL, rArm, lArm, ox, oy, oz) {
    const fp = this.fp, cam = this.G.camera;
    cam.updateMatrixWorld();
    const H = this.itemHolder;
    H.updateMatrixWorld(true);
    if (real) {
      const obj = this.wpn.obj, pts = this.wpn.pts;
      obj.matrixWorld.decompose(_P, _Q, _k);
      const pose = (side, name) => {
        switch (name) {
          case 'grip': if (!fp.fromWeapon(side, kind, _P, _Q, pts)) fp.hands[side].on = false; break;
          case 'knob': fp.fromWeaponFrame(side, _P, _Q, this.boltKnob(_k), [0, 0.25, 1], [0.75, 0.65, 0]); break;
          case 'port': { const dip = rl > 0.3 && rl < 0.7 ? 0.014 * Math.abs(Math.sin((rl - 0.3) * Math.PI * 12.5)) : 0; fp.fromWeaponFrame(side, _P, _Q, _k.set(0.004, 0.118 - dip, 0.2), [-0.55, 0, 0.83], [0, -1, 0.1]); break; }
          case 'well': fp.fromWeaponFrame(side, _P, _Q, _k.set(0.01, -0.105 - (rl < 0.62 ? 0.13 * (1 - ramp(rl, 0.42, 0.62)) : 0), 0.0), [-0.2, 0.1, 1], [0, 1, 0]); break;
          case 'rack': case 'rack2': fp.fromWeaponFrame(side, _P, _Q, _k.set(0.0, 0.085, name === 'rack' ? -0.03 : -0.07), [-1, 0, 0.15], [0, -1, 0]); break;
          case 'off': fp.fromCamera(side, cam, _k.set(-0.1, -0.45, -0.18), [0, 0.6, -1], [0.3, 1, 0]); break;
        }
      };
      const blend = (side, [A, B, u]) => {
        pose(side, A);
        const h = fp.hands[side];
        if (A === B || u <= 0) return;
        const onA = h.on; _hp.copy(h.pos); _hq.copy(h.quat);
        pose(side, B);
        if (onA && h.on) { h.pos.lerpVectors(_hp, h.pos, u); h.quat.slerpQuaternions(_hq, h.quat, u); }
        else if (!h.on && onA && u < 0.5) { h.on = true; h.pos.copy(_hp); h.quat.copy(_hq); }
      };
      if (kind === 'rifle') {
        blend('r', rl >= 0 ? seg([[0, 'grip'], [0.08, 'knob'], [0.88, 'knob'], [0.96, 'grip']], rl) : bolt >= 0 ? seg([[0, 'grip'], [0.15, 'knob'], [0.7, 'knob'], [0.9, 'grip']], bolt) : ['grip', 'grip', 0]);
        blend('l', rl >= 0 ? seg([[0, 'grip'], [0.24, 'grip'], [0.32, 'port'], [0.7, 'port'], [0.8, 'grip']], rl) : ['grip', 'grip', 0]);
      } else if (kind === 'pistol') {
        blend('r', ['grip', 'grip', 0]);
        blend('l', rl >= 0 ? seg([[0, 'grip'], [0.08, 'grip'], [0.26, 'off'], [0.4, 'off'], [0.5, 'well'], [0.63, 'well'], [0.71, 'rack'], [0.79, 'rack2'], [0.9, 'grip']], rl) : ['grip', 'grip', 0]);
      } else {
        blend('r', ['grip', 'grip', 0]);
        fp.hands.l.on = false;
      }
      for (const s of ['r', 'l']) fp.hands[s].curl = 1;
    } else {
      // older props: hands at the classic anchor points, turning with the held item
      H.matrixWorld.decompose(_P, _Q, _k);
      const hp = H.position;
      if (kind === 'rod') {
        // both fists closed round the rod: right on the cork behind the spool, left on the bamboo ahead of it
        fp.fromWeaponFrame('r', _P, _Q, _t.set(0.018, 0, 0.13), [0, -0.7, -0.7], [-1, 0, 0]); fp.hands.r.wrap = 0.35;
        fp.fromWeaponFrame('l', _P, _Q, _t.set(-0.012, 0, -0.11), [0, -0.7, -0.7], [1, 0, 0]); fp.hands.l.wrap = 0.55;
        fp.hands.r.curl = fp.hands.l.curl = 1; fp.solve(cam); return;
      }
      if (showR) fp.fromWeaponFrame('r', _P, _Q, _t.set(rArm[0] + ox - hp.x, rArm[1] + oy - hp.y + 0.03, rArm[2] + oz - hp.z - 0.03), [0, 0.35, -1], [-1, 0, 0]);
      else fp.hands.r.on = false;
      if (showL) fp.fromWeaponFrame('l', _P, _Q, _t.set(lArm[0] + ox - hp.x, lArm[1] + oy - hp.y + 0.03, lArm[2] + oz - hp.z - 0.03), [0, 0.35, -1], [1, 0, 0]);
      else fp.hands.l.on = false;
      fp.hands.r.curl = fp.hands.l.curl = 1;
    }
    fp.solve(cam);
  }
}

export { STATS as WEAPON_STATS };
void _q;
