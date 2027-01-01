// What ties levels, animals and bases to the rest of the game: the keys that work them, the panels' buttons, crafting
// stations, sleeping, and their part of the HUD, the map and the save file. main.js calls in here.
import * as THREE from 'three';
import { ITEMS, RECIPES } from './data.js';
import { Progress } from './progress.js';
import { Creatures } from './dinos/index.js';
import { STAT_POINTS } from './dinos/dino.js';
import { Building } from './building/index.js';
import { OreField } from './world/ore.js';
import { heightAt } from './world/heightfield.js';

const KEEP = (id) => ITEMS[id]?.part || ITEMS[id]?.key;      // parts of the aeroplane and story items stay with the player
const LOOSE = (id) => { const d = ITEMS[id]; return !d.equip && !d.consumable && !d.placeable && !d.build && !d.saddle && !KEEP(id) && !/^ammo|arrow/.test(id); };
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class Survival {
  // open(kind, model, opts) and close() show and leave a panel; craft() opens the bag at the recipes
  constructor(G, o) {
    this.G = G; this.o = o; this.panel = null; this.t = 0;
    G.progress = new Progress(G); G.progress.apply(); G.building = new Building(G); G.ore = new OreField(G.scene, G.collision); G.ore.build();
    G.dinos = new Creatures(G); G.floaters = G.ui.floaters; G.dinos.populate(); this.fresh = true;
    G.openCreature = (d) => this.show('creature', d); G.openChest = (p) => this.show('chest', p); G.openCrafting = (type) => { G.ui.setCraftGroup(type === 'forge' ? 'iron' : 'all'); o.craft(); }; G.sleep = () => this.sleep();
    const re = () => this.refresh(); G.bus.on('inv:changed', re); G.bus.on('bag:changed', re); G.bus.on('level:up', re); G.bus.on('ui:overlayClosed', () => { this.panel = null; });
    G.bus.on('ui:panel', (e) => this.act(e)); G.bus.on('ui:openLevels', ({ tab } = {}) => this.show('levels', null, { tab }));
    G.bus.on('player:died', () => { if (G.player.mount) G.dinos.dismount(true); });
    G.bus.on('campfire:built', () => { /* counts as a place to cook, see station() */ });
  }

  // ------------------------------------------------------------------ new game, save, load
  reset() { const G = this.G; G.progress.reset(); G.building.reset(); G.ore.load([]); if (!this.fresh) G.dinos.reset(); this.fresh = false; G.ui.floaters.clear(); }
  load(s) { const G = this.G; G.progress.load(s.progress, s); G.building.load(s.building); G.ore.load(s.ore); if (s.dinos) G.dinos.load(s.dinos); }
  save() { const G = this.G; return { progress: G.progress.serialize(), building: G.building.serialize(), dinos: G.dinos.serialize(), ore: G.ore.serialize() }; }
  // where to put the player when a game saved in the saddle is loaded
  savePos() { const P = this.G.player, d = P.mount; if (!d) return P.pos; const r = d.bodyR + .7, x = d.pos.x + Math.cos(d.yaw) * r, z = d.pos.z - Math.sin(d.yaw) * r; return { x, y: this.G.collision.groundAt(x, z, d.pos.y + 1), z }; }

  // ------------------------------------------------------------------ crafting
  station(type) { const G = this.G, P = G.player.pos; if (type === 'campfire') return G.interact.nearCampfire(P, 4.5) || G.building.near('forge', P, 4.5); return G.building.near(type, P, 4.8); }
  craftContext() { const G = this.G; return { near: (s) => this.station(s), knows: (id) => G.progress.knows(id), carry: G.player.carry }; }
  craft(id, times = 1) {
    const G = this.G, r = RECIPES.find((x) => x.id === id); if (!r) return;
    if (!G.progress.knows(id)) { G.ui.notify('You have not learned this yet (K)', 'warn'); return; }
    if (r.station && !this.station(r.station)) { G.ui.notify(r.station === 'campfire' ? 'Needs a campfire nearby' : `Needs a ${r.station} nearby`, 'warn'); return; }
    let n = 0; while (n < times && G.inventory.consume(r.cost)) { n++; const left = G.inventory.add(r.out.id, r.out.count); if (left > 0) G.interact.spawnPickup(r.out.id, left, G.player.pos.clone()); G.stats.crafted = (G.stats.crafted || 0) + 1; G.bus.emit('crafted', { id, recipe: r }); }
    if (!n) { G.ui.notify('Missing materials', 'warn'); return; }
    G.audio.play('craft'); const c = r.out.count * n; G.ui.notify(`Crafted ${ITEMS[r.out.id].name}${c > 1 ? ' × ' + c : ''}`, 'item', r.out.id);
  }

  // ------------------------------------------------------------------ panels
  show(kind, of, opts) { this.panel = { kind, of }; const m = this.model(); if (m) this.o.open(kind, m, opts); else this.panel = null; }
  refresh() { if (!this.panel || !this.G.ui.panel) return; const m = this.model(); if (m) this.G.ui.refreshPanel(m); else this.o.close(); }
  model() {
    const G = this.G, { kind, of } = this.panel || {}, I = G.inventory, slots = (b) => b.slots.map((s) => (s ? { id: s.id, count: s.count } : null)), mine = () => ({ mine: slots(I), kg: I.weight, carry: G.player.carry });
    if (kind === 'levels') return G.progress.model();
    if (kind === 'chest') { if (!G.building.list.includes(of)) return null; return { ...mine(), chest: slots(of.bag), chestKg: of.bag.weight, used: of.bag.slots.filter(Boolean).length }; }
    if (kind === 'creature') {
      const d = of, F = d.sp.tame.foods; if (!d.alive || d.removed || (!d.ko && !d.tamed)) return null;
      const left = (1 - d.tameK) * d.tameNeed, foods = Object.entries(F).sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ id, have: I.count(id), need: Math.max(1, Math.ceil(left / v)) })), sd = d.sp.ride?.saddle;
      return { ...mine(), pack: slots(d.bag), packKg: d.bag.weight, foods, species: d.sp.name, latin: d.sp.latin, sex: d.sex, level: d.level, ko: d.ko, tamed: d.tamed, name: d.name, health: d.health / d.maxHealth, hp: Math.round(d.health), maxHp: d.maxHealth, stamina: d.stamina / d.maxStamina, maxStamina: d.maxStamina, hunger: d.hunger, torpor: d.torpor / d.maxTorpor, wake: clock(d.torpor / (d.maxTorpor / 150)), tame: d.tameK, eating: d.bag.slots.some((s) => s && F[s.id]), canFeed: foods.some((f) => f.have), sedatives: I.count('sedative'),
        xp: d.xp / d.xpNeed, points: d.points, stats: Object.entries(STAT_POINTS).map(([id, s]) => ({ id, name: s.name, n: d.pts[id] })), order: d.order, stance: d.stance, saddle: sd, saddled: d.saddled, hasSaddle: sd && I.count(sd) > 0 };
    }
    return null;
  }
  act({ act, k, from, i, half }) {
    const G = this.G, I = G.inventory, p = this.panel; if (act === 'close') { this.o.close(); return; } if (!p) return; const d = p.of, other = p.kind === 'chest' ? d.bag : p.kind === 'creature' ? d.bag : null;
    const move = (a, slot, b, h) => { const s = a.slots[slot]; if (!s) return; if (a === I && KEEP(s.id)) { G.ui.notify('You had better keep that with you', 'warn'); return; } if (a.give(slot, b, h)) G.audio.play('pickup', { volume: .4, pitch: a === I ? .8 : 1.1 }); else G.ui.notify('No room', 'warn'); };
    switch (act) {
      case 'move': if (other) { if (from === 'mine') move(I, i, other, half); else move(other, i, I, half); } break;
      case 'storeAll': for (let s = 0; s < I.slots.length; s++) if (I.slots[s] && LOOSE(I.slots[s].id)) I.give(s, other); G.audio.play('pickup', { volume: .5, pitch: .8 }); break;
      case 'takeAll': for (let s = 0; s < other.slots.length; s++) if (other.slots[s]) other.give(s, I); G.audio.play('pickup', { volume: .5 }); break;
      case 'feed': { const f = this.model().foods.find((x) => x.have); if (!f) break; const s = I.slots.findIndex((x) => x?.id === f.id); move(I, s, other); break; }
      case 'sedate': if (d.ko && I.remove('sedative', 1)) { d.torpor = Math.min(d.maxTorpor, d.torpor + d.maxTorpor * .3); G.audio.play('drink', { pitch: .8 }); } break;
      case 'name': if (k) { d.name = k; G.ui.notify(`${d.sp.name}: ${k}`, 'info', 'paw'); } break;
      case 'point': d.spend(k); G.audio.play('craft', { volume: .4, pitch: 1.4 }); break;
      case 'order': d.order = k; if (k === 'stay') d.home.copy(d.pos); G.audio.play('whistle', { volume: .5, pitch: k === 'stay' ? .82 : 1.08 }); break;
      case 'stance': d.stance = k; if (k === 'passive') { d.target = null; d.foe = null; } break;
      case 'saddle': if (!d.saddled && I.remove(d.sp.ride.saddle, 1)) { d.saddled = true; G.dinos.fitSaddle(d); G.audio.play('bandage', { pitch: .7 }); G.ui.notify(`${d.name} can be ridden now`, 'item', d.sp.ride.saddle); } break;
      case 'unsaddle': if (d.saddled) { if (I.add(d.sp.ride.saddle, 1)) { G.ui.notify('No room in your bag', 'warn'); break; } d.saddled = false; G.dinos.takeSaddle(d); G.audio.play('bandage', { pitch: .8 }); } break;
      case 'ride': this.o.close(); if (Math.hypot(d.pos.x - G.player.pos.x, d.pos.z - G.player.pos.z) < 7 + d.bodyR) G.dinos.mount(d); else G.ui.notify(`${d.name} is too far away`, 'info'); return;
      case 'stat': if (G.progress.spend(k)) G.audio.play('craft', { volume: .5, pitch: 1.4 }); break;
      case 'learn': if (G.progress.learn(k)) G.audio.play('objective', { volume: .4, pitch: 1.3 }); break;
    }
    this.refresh();
  }

  // ------------------------------------------------------------------ sleeping through the night
  async sleep() {
    const G = this.G, P = G.player; if (this.sleeping) return; this.sleeping = true; P.frozen = true;
    await G.ui.fade(1, 1.2); if (G.state !== 'playing') { this.sleeping = false; G.ui.fade(0, .4); return; }
    if (G.hour > 12) { G.day++; G.ui.notify(`Day ${G.day}`, 'info'); } G.hour = 6.4;
    P.food = Math.max(5, P.food - 16); P.water = Math.max(5, P.water - 20); P.health = Math.min(P.max.health, P.health + P.max.health * .4); P.stamina = P.max.stamina;
    for (const d of G.dinos.list) if (d.alive) { d.health = Math.min(d.maxHealth, d.health + d.maxHealth * .5); if (d.ko) d.torpor = Math.max(1, d.torpor); }
    G.save(); G.ui.notify('You slept until morning. Game saved.', 'info', 'b_bed'); await G.ui.fade(0, 1.6); this.sleeping = false;
  }

  // ------------------------------------------------------------------ every frame while playing
  // keys; returns true when the game's own E should do nothing this frame
  keys(input, overlay) {
    const G = this.G, P = G.player; if (overlay) return;
    if (input.pressed('KeyK')) this.show('levels', null); if (input.pressed('KeyJ')) G.dinos.orderAll('follow'); if (input.pressed('KeyU')) G.dinos.orderAll('stay');
    if (input.pressed('KeyV') && P.mount) G.dinos.third = !G.dinos.third; if (P.mount && input.mouse.wheel) G.dinos.zoom = THREE.MathUtils.clamp(G.dinos.zoom * (input.mouse.wheel > 0 ? 1.12 : .89), .55, 1.9);
  }
  // what E and G would do now, out of the animals, the base and the things lying about
  target(it, eye, fwd, overlay) {
    const G = this.G, P = G.player; this.pick = this.alt = null; if (overlay || P.dead) return null;
    if (P.mount) return (this.pick = { label: () => `Get down`, onUse: () => G.dinos.dismount(), quiet: true });
    const held = G.weapons.id && ITEMS[G.weapons.id]?.build; let best = null, bd = 1e9; const offer = (x, d) => { if (x && d < bd) { bd = d; best = x; } };
    if (it) offer(it, Math.max(0, eye.distanceTo(it.pos) - (it.radius || 0)) * .9); offer(G.dinos.interactable(), G.dinos.lookD);
    const b = held ? null : G.building.interactable(eye, fwd); if (b && !b.quiet) offer(b, b.t); else if (b && !best) best = b; this.alt = best?.onAlt ? best : null; return (this.pick = best);
  }
  update(dt, overlay) {
    const G = this.G; G.dinos.update(dt); G.building.update(dt); G.progress.update(dt); if (G.player.mount && !G.debugCam) G.dinos.rideCamera(dt);
    this.t -= dt; if (this.t <= 0) { this.t = 1; if (overlay && this.panel?.kind === 'creature') this.refresh(); }
  }
  // in the other states: animals go on with their lives
  idle(dt) { this.G.dinos.update(dt); this.G.building.update(dt); }
  danger() { const P = this.G.player; return this.G.dinos.list.some((d) => d.alive && !d.ko && d.distP < 75 && (d.target === P || (P.mount && d.target === P.mount) || (d.tamed && d.target && d.distP < 40))); }

  hud() {
    const G = this.G, h = G.building.hint(), b = this.pick, a = this.alt; let interact = null, alt = null;
    if (h) interact = { text: h.text, key: h.ok ? 'LMB' : '!' }; else if (b && b.label() && !b.quiet) interact = { text: b.label(), key: 'E' };
    if (h) alt = { key: 'R', text: 'Turn' }; else if (a) alt = { key: 'G', text: a.alt || 'Manage' };
    return { dino: G.dinos.hud(), level: G.progress.hud(), interact, alt };
  }
  markers(add) { const G = this.G; for (const d of G.dinos.list) if (d.tamed && d.alive && !d.rider && d.distP > 14) add('t' + d.name, d.name, d.pos.x, d.pos.z, 'tame'); }
  map() { const G = this.G, bed = G.building.list.filter((p) => p.type === 'bed').map((p) => ({ x: p.x, z: p.z, name: 'Camp', icon: 'bed' })); return [...bed, ...G.dinos.list.filter((d) => d.tamed && d.alive).map((d) => ({ x: d.pos.x, z: d.pos.z, name: d.name, icon: 'paw' }))]; }
}
void heightAt;
