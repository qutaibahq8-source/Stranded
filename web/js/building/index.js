// Building: the piece in the player's hand snaps to what already stands, costs its item, holds things up, can be knocked
// down by animals and is saved with the game.
import * as THREE from 'three';
import { PIECES, TIERS, pieceModel, S, H } from './pieces.js';
import { Inventory } from '../inventory.js';
import { ITEMS, POIS } from '../data.js';
import { heightAt, waterLevelAt } from '../world/heightfield.js';
import { angleDiff } from '../util/noise.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
const R2 = Math.PI / 2, near = (a, b, e = .35) => Math.abs(a.x - b.x) < e && Math.abs(a.z - b.z) < e && Math.abs(a.y - b.y) < e;

// all copies of one piece in one instanced mesh per material
class Batch {
  constructor(scene, type, tier) { this.scene = scene; this.model = pieceModel(type, tier); this.parts = []; this.items = []; this.cap = 0; this.grow(8); }
  grow(n) { for (const p of this.parts) { this.scene.remove(p); p.dispose(); } this.cap = n; this.parts = this.model.children.filter((o) => o.isMesh).map((o) => { const m = new THREE.InstancedMesh(o.geometry, o.material, n); m.castShadow = m.receiveShadow = true; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.scene.add(m); return m; }); this.refresh(); }
  add(it) { this.items.push(it); if (this.items.length > this.cap) this.grow(this.cap * 2); else this.refresh(); }
  remove(it) { const i = this.items.indexOf(it); if (i >= 0) { this.items.splice(i, 1); this.refresh(); } }
  refresh() { for (const m of this.parts) { this.items.forEach((it, i) => { m.setMatrixAt(i, _m.compose(_v.set(it.x, it.y, it.z), _q.setFromAxisAngle(_up, it.yaw), _one)); const k = (.90 + ((it.x * 7.3 + it.z * 3.1) % 1 + 1) % 1 * .16) * (.55 + .45 * Math.min(1, it.hp / it.max * 1.6)); m.setColorAt(i, _c.setRGB(k, k, k)); }); m.count = this.items.length; m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.boundingSphere = null; m.boundingBox = null; if (m.count) m.computeBoundingSphere(); } }
}

export class Building {
  constructor(G) { this.G = G; this.list = []; this.batches = new Map(); this.ghosts = new Map(); this.ghost = null; this.rot = 0; this.t = 0; this.target = null; }
  batch(type, tier) { const k = type + ':' + tier; if (!this.batches.has(k)) this.batches.set(k, new Batch(this.G.scene, type, tier)); return this.batches.get(k); }

  // ------------------------------------------------------------------ pieces
  add(id, x, y, z, yaw, o = {}) {
    const def = ITEMS[id], P = PIECES[def.build], tier = def.tier || 'wood', it = { id, type: def.build, tier, x, y, z, yaw, max: Math.round(P.hp * TIERS[tier].hp), boxes: [], open: false, hitT: 99 };
    it.hp = o.hp ?? it.max; this.list.push(it); this.collide(it);
    if (it.type === 'door') { it.mesh = pieceModel('door', tier).clone(); it.pivot = new THREE.Group(); it.pivot.add(it.mesh); this.G.scene.add(it.pivot); it.open = !!o.open; it.a = it.open ? 1 : 0; this.poseDoor(it); }
    else this.batch(it.type, tier).add(it);
    if (it.type === 'chest') { it.bag = new Inventory(this.G.bus, 30, 'bag:changed'); if (o.bag) it.bag.load(o.bag); }
    if (it.type === 'forge') { it.light = this.G.fires.add(new THREE.Vector3(x + Math.sin(yaw) * .9, y + .7, z + Math.cos(yaw) * .9), { color: 0xff7a2a, power: 9, range: 8, flicker: .8 }); it.smoke = this.G.fx.addEmitter('smoke', new THREE.Vector3(x, y + 1.9, z), { rate: .35 }); it.loop = this.G.audio.startLoop('campfire', { position: new THREE.Vector3(x, y + .5, z), volume: .4 }); }
    this.touched(it);
    return it;
  }
  touched(it) { if (it.type === 'foundation') this.floors = true; if (it.type === 'roof' || PIECES[it.type].kind === 'edge') this.gables = true; }
  // closes the open triangle under a roof wherever a wall stands below its side
  closeGables() {
    const B = this.batch('gable', 'wood'); B.items = [];
    for (const r of this.list) { if (r.type !== 'roof') continue; for (const s of [-1, 1]) { const x = r.x + Math.cos(r.yaw) * 1.5 * s, z = r.z - Math.sin(r.yaw) * 1.5 * s; if (this.list.some((q) => PIECES[q.type].kind === 'edge' && q.type !== 'railing' && Math.abs(q.y + H - r.y) < .35 && Math.hypot(q.x - x, q.z - z) < .4)) B.items.push({ x, y: r.y, z, yaw: r.yaw, hp: r.hp, max: r.max }); } }
    if (B.items.length > B.cap) B.grow(B.items.length + 8); else B.refresh();
  }
  collide(it) {
    const C = this.G.collision; for (const b of it.boxes) C.removeBox(b); it.boxes = [];
    const c = Math.cos(it.yaw), s = Math.sin(it.yaw);
    if (it.type === 'door') { const a = it.yaw + (it.open ? -1.75 : 0), ca = Math.cos(a), sa = Math.sin(a); it.boxes.push(C.addBox({ x: it.x + ca * .56, z: it.z - sa * .56, yaw: a, hx: .56, hz: .05, y0: it.y, y1: it.y + 2.15, walkable: false, ref: it })); return; }
    for (const b of PIECES[it.type].boxes) { const lx = b.x || 0, lz = b.z || 0; it.boxes.push(C.addBox({ ...b, x: it.x + lx * c + lz * s, z: it.z - lx * s + lz * c, yaw: it.yaw, y0: it.y + b.y0, y1: it.y + b.y1, ref: it })); }
  }
  poseDoor(it) { it.pivot.position.set(it.x, it.y, it.z); it.pivot.rotation.y = it.yaw - it.a * 1.75; }
  toggleDoor(it) { it.open = !it.open; this.collide(it); this.G.audio.play('metal_creak', { position: _v.set(it.x, it.y + 1, it.z), pitch: it.open ? 1.5 : 1.25, volume: .5 }); }
  remove(it, o = {}) {
    const i = this.list.indexOf(it); if (i < 0) return; this.list.splice(i, 1); this.touched(it); for (const b of it.boxes) this.G.collision.removeBox(b);
    if (it.pivot) this.G.scene.remove(it.pivot); else this.batch(it.type, it.tier).remove(it);
    if (it.light) { this.G.fires.remove(it.light); this.G.fx.removeEmitter(it.smoke); it.loop?.stop(.3); }
    if (it.bag) for (const s of it.bag.slots) if (s) this.G.interact.spawnPickup(s.id, s.count, _v.set(it.x + (Math.random() - .5), this.G.collision.groundAt(it.x, it.z, it.y + .5), it.z + (Math.random() - .5)).clone());
    if (o.broken) { const p = _w.set(it.x, it.y + 1, it.z).clone(); this.G.fx.impact(p, null, it.tier === 'stone' ? 'stone' : 'wood'); this.G.fx.spawnDebris?.(p, 5, 3); this.G.audio.play(it.tier === 'stone' ? 'hit_stone' : 'hit_wood', { position: p, pitch: .55, volume: 1 }); }
    if (!o.quiet) this.settle();
  }
  // whatever has lost its support comes down
  settle() {
    const ok = new Set(this.list.filter((p) => p.type === 'foundation' || PIECES[p.type].kind === 'free')); const level = new Map(); for (const p of ok) level.set(p, 0);
    for (let pass = 0, more = true; more && pass < 60; pass++) { more = false; for (const p of this.list) { if (ok.has(p)) continue; if (this.supported(p, ok, level)) { ok.add(p); more = true; } } }
    const fall = this.list.filter((p) => !ok.has(p)); for (const p of fall) this.remove(p, { broken: true, quiet: true });
    if (fall.length) this.G.ui.notify(`${fall.length === 1 ? 'A piece' : fall.length + ' pieces'} lost support and fell`, 'warn');
  }
  supported(p, ok, level) {
    const K = PIECES[p.type].kind;
    if (K === 'edge') return [...ok].some((q) => (PIECES[q.type].kind === 'cell' && this.edges(q).some((e) => near(e, p))) || (PIECES[q.type].kind === 'edge' && q.type !== 'railing' && near({ x: q.x, y: q.y + H, z: q.z }, p)));
    if (K === 'door') return [...ok].some((q) => q.type === 'doorway' && near(this.hinge(q), p, .5));
    if (K === 'cell2') return [...ok].some((q) => PIECES[q.type].kind === 'cell' && near(q, p, .5)) || Math.abs(heightAt(p.x, p.z) - p.y) < 1.2;
    // ceilings and roofs: on a wall, or carried by a neighbour no more than two away from one
    for (const q of ok) if (PIECES[q.type].kind === 'edge' && q.type !== 'railing' && Math.abs(q.y + H - p.y) < .35 && Math.hypot(q.x - p.x, q.z - p.z) < 1.75) { level?.set(p, 0); return true; }
    for (const q of ok) if ((q.type === p.type || q.type === 'ceiling') && Math.abs(q.y - p.y) < .3 && Math.hypot(q.x - p.x, q.z - p.z) < 3.2 && (level?.get(q) ?? 0) < 2) { level?.set(p, (level.get(q) ?? 0) + 1); return true; }
    return false;
  }
  edges(c) { const out = []; for (let k = 0; k < 4; k++) { const a = c.yaw + k * R2; out.push({ x: c.x + Math.sin(a) * S / 2, y: c.y, z: c.z + Math.cos(a) * S / 2, yaw: a }); } return out; }
  hinge(w) { return { x: w.x - Math.cos(w.yaw) * .56, y: w.y, z: w.z + Math.sin(w.yaw) * .56, yaw: w.yaw }; }

  // ------------------------------------------------------------------ where the piece in the hand would go
  plan(id) {
    const G = this.G, P = G.player, def = ITEMS[id], type = def.build, K = PIECES[type].kind, eye = P.eyePos(_v), dir = P.forward(_w), C = G.collision;
    let t = C.raycast(eye, dir, 7.5, { circles: false, step: .2 }); if (t < 0) t = K === 'free' ? 4 : 5.5; const L = { x: eye.x + dir.x * t, y: eye.y + dir.y * t, z: eye.z + dir.z * t }, cells = this.list.filter((p) => PIECES[p.type].kind === 'cell' && Math.hypot(p.x - L.x, p.z - L.z) < 9), walls = this.list.filter((p) => PIECES[p.type].kind === 'edge' && p.type !== 'railing' && Math.hypot(p.x - L.x, p.z - L.z) < 9);
    const face = P.yaw + Math.PI; let best = null, bd = 1e9; const offer = (c, mx, my, mz, lim = 2.6) => { const d = Math.hypot(mx - L.x, (my - L.y) * .8, mz - L.z); if (d < bd && d < lim) { bd = d; best = c; } };
    const free = (c, kinds, e = .5) => !this.list.some((p) => kinds.includes(PIECES[p.type].kind) && near(p, c, e));
    if (type === 'foundation') {
      for (const c of cells) if (c.type === 'foundation') for (let k = 0; k < 4; k++) { const a = c.yaw + k * R2, n = { x: c.x + Math.sin(a) * S, y: c.y, z: c.z + Math.cos(a) * S, yaw: c.yaw }; if (free(n, ['cell'])) offer(n, n.x, n.y, n.z, 3.0); }
      if (best) return this.judge(type, best, true);
      const c = { x: L.x, z: L.z, yaw: face + this.rot * Math.PI / 12, y: 0 }; let hi = -1e9; for (const [a, b] of this.grid(c)) hi = Math.max(hi, heightAt(a, b)); c.y = Math.max(hi + .16, waterLevelAt(c.x, c.z) + .5); return this.judge(type, c, false);
    }
    if (K === 'edge') {
      for (const c of cells) for (const e of this.edges(c)) if (free(e, ['edge'])) offer(e, e.x, e.y + (type === 'railing' ? .5 : 1.3), e.z);
      if (type !== 'railing') for (const w of walls) { const e = { x: w.x, y: w.y + H, z: w.z, yaw: w.yaw }; if (free(e, ['edge'])) offer(e, e.x, e.y + .8, e.z); }
      return best ? this.judge(type, { ...best, yaw: best.yaw + (this.rot % 2 ? Math.PI : 0) }, true) : { ...L, yaw: face, ok: false, why: 'Point at the edge of a foundation' };
    }
    if (type === 'ceiling' || K === 'roof') {
      const place = (x, y, z, yaw) => { const c = { x, y, z, yaw }; if (free(c, ['cell', 'roof'])) offer(c, x, y, z, 3.6); };
      for (const w of walls) for (const s of [-1, 1]) place(w.x + Math.sin(w.yaw) * s * 1.5, w.y + H, w.z + Math.cos(w.yaw) * s * 1.5, w.yaw);
      for (const c of [...cells.filter((q) => q.type === 'ceiling'), ...(K === 'roof' ? this.list.filter((q) => q.type === 'roof' && Math.hypot(q.x - L.x, q.z - L.z) < 9) : [])]) for (let k = 0; k < 4; k++) { const a = c.yaw + k * R2; place(c.x + Math.sin(a) * S, c.y, c.z + Math.cos(a) * S, c.yaw); }
      if (!best) return { ...L, yaw: face, ok: false, why: 'Needs a wall to rest on' };
      // a roof rises away from the player until it is turned
      if (K === 'roof') { const base = best.yaw, k = Math.round(angleDiff(base, face) / R2); best = { ...best, yaw: base + (k + this.rot) * R2 }; }
      const r = this.judge(type, best, true); if (r.ok && !this.supported({ ...best, type }, new Set(this.list), null)) return { ...r, ok: false, why: 'Too far from a wall' }; return r;
    }
    if (type === 'door') { for (const w of this.list) if (w.type === 'doorway') { const h = this.hinge(w); if (!this.list.some((p) => p.type === 'door' && near(p, h, .5))) offer(h, w.x, w.y + 1.1, w.z, 2.2); } return best ? { ...best, ok: true } : { ...L, yaw: face, ok: false, why: 'Point at an empty doorway' }; }
    if (type === 'stairs') {
      for (const c of cells) if (free(c, ['cell2'])) offer({ x: c.x, y: c.y, z: c.z, yaw: c.yaw }, c.x, c.y + .6, c.z, 2.4);
      // also from the ground up to a foundation
      for (const c of cells) for (const e of this.edges(c)) { const n = { x: e.x + Math.sin(e.yaw) * 1.5, z: e.z + Math.cos(e.yaw) * 1.5, y: c.y - H, yaw: e.yaw + Math.PI, fix: true }; if (c.y - heightAt(n.x, n.z) > 1.2 && free(n, ['cell2', 'cell'])) offer(n, n.x, heightAt(n.x, n.z) + .3, n.z, 1.8); }
      if (best && !best.fix) { const k = Math.round(angleDiff(best.yaw, face) / R2); best.yaw += (k + this.rot) * R2; }
      return best ? { ...best, ok: true } : { ...L, yaw: face, ok: false, why: 'Point at a floor' };
    }
    // free-standing things
    const y = C.groundAt(L.x, L.z, Math.max(P.pos.y, L.y) + .6), c = { x: L.x, y, z: L.z, yaw: P.yaw + this.rot * Math.PI / 12 }, r = PIECES[type].r; if (y < waterLevelAt(c.x, c.z) + .05) return { ...c, ok: false, why: 'Not in the water' };
    if (Math.abs(y - P.pos.y) > 2.2) return { ...c, ok: false, why: 'Too steep here' };
    for (const p of this.list) if (PIECES[p.type].kind === 'free' && Math.hypot(p.x - c.x, p.z - c.z) < (PIECES[p.type].r + r) * .78 && Math.abs(p.y - y) < 1.5) return { ...c, ok: false, why: 'Something is in the way' };
    { const q = _v.set(c.x, y, c.z), x0 = q.x, z0 = q.z; C.resolve(q, r * .5, 1, .3); if (Math.hypot(q.x - x0, q.z - z0) > .2) return { ...c, ok: false, why: 'Something is in the way' }; }
    return this.camp(c) || { ...c, ok: true };
  }
  grid(c) { const out = []; for (const i of [-1.5, 0, 1.5]) for (const j of [-1.5, 0, 1.5]) out.push([c.x + Math.cos(c.yaw) * i + Math.sin(c.yaw) * j, c.z - Math.sin(c.yaw) * i + Math.cos(c.yaw) * j]); return out; }
  camp(c) {
    if (this.G.plane && Math.hypot(c.x - this.G.plane.pos.x, c.z - this.G.plane.pos.z) < 15) return { ...c, ok: false, why: 'Too close to the plane' };
    for (const p of POIS) if (p.id !== 'crash_lagoon' && Math.hypot(c.x - p.x, c.z - p.z) < p.radius * .6) return { ...c, ok: false, why: `Not at ${p.name}` };
    return null;
  }
  judge(type, c, snapped) {
    if (type === 'foundation') {
      let lo = 1e9, hi = -1e9; for (const [a, b] of this.grid(c)) { const h = heightAt(a, b); lo = Math.min(lo, h); hi = Math.max(hi, h); } const P = this.G.player.pos;
      if (Math.hypot(c.x - P.x, c.z - P.z) > 8.5) return { ...c, ok: false, why: 'Too far away' };
      if (c.y - lo > 2.35) return { ...c, ok: false, why: 'The ground falls away too steeply' };
      if (hi > c.y + .25) return { ...c, ok: false, why: 'The ground is too high here' };
      if (!snapped && this.list.some((p) => PIECES[p.type].kind === 'cell' && Math.abs(p.y - c.y) < 2.6 && Math.hypot(p.x - c.x, p.z - c.z) < 2.9)) return { ...c, ok: false, why: 'Overlaps another foundation' };
      const k = this.treeIn(c); if (k) return { ...c, ok: false, why: 'A tree or a rock is in the way' };
      return this.camp(c) || { ...c, ok: true };
    }
    return { ...c, ok: true };
  }
  treeIn(c) { const C = this.G.collision, cc = C.circleCell, s = Math.sin(c.yaw), k = Math.cos(c.yaw); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const l = C.circles.get((Math.floor(c.x / cc) + i + 40000) * 80000 + (Math.floor(c.z / cc) + j + 40000)); if (l) for (const q of l) { if (!q.active) continue; const dx = q.x - c.x, dz = q.z - c.z, lx = dx * k - dz * s, lz = dx * s + dz * k; if (Math.abs(lx) < 1.5 + q.r * .7 && Math.abs(lz) < 1.5 + q.r * .7 && q.y1 > c.y + .1) return q; } } return null; }

  ghostFor(id) {
    if (this.ghosts.has(id)) return this.ghosts.get(id); const def = ITEMS[id], g = pieceModel(def.build, def.tier || 'wood').clone();
    g.traverse((o) => { if (o.isMesh) { const m = new THREE.MeshStandardMaterial({ color: 0x8dffb0, emissive: 0x2aff7a, emissiveIntensity: .25, transparent: true, opacity: .42, depthWrite: false, side: THREE.DoubleSide, map: o.material.map || null }); o.material = m; o.castShadow = o.receiveShadow = false; o.renderOrder = 5; } }); g.userData.noCollide = true; g.visible = false; this.G.scene.add(g); this.ghosts.set(id, g); return g;
  }
  // runs while a building piece is in the hand
  place(input, slot) {
    const G = this.G, st = G.inventory.slots[slot]; if (!st) return; const id = st.id, g = this.ghostFor(id); if (this.ghost && this.ghost !== g) this.ghost.visible = false; this.ghost = g; this.used = true;
    if (input.pressed('KeyR')) { this.rot = (this.rot + 1) % 24; G.audio.play('ui_hover', { volume: .5 }); }
    const c = this.plan(id); this.planned = c; g.visible = true; g.position.set(c.x, c.y, c.z); g.rotation.y = c.yaw; const col = c.ok ? 0x8dffb0 : 0xff8a7a, em = c.ok ? 0x2aff7a : 0xff2a1a; g.traverse((o) => { if (o.isMesh) { o.material.color.setHex(col); o.material.emissive.setHex(em); } });
    if (!input.mouse.leftPressed) return;
    if (!c.ok) { G.ui.notify(c.why || 'It does not fit here', 'warn'); G.audio.play('empty_click', { volume: .6 }); return; }
    const it = this.add(id, c.x, c.y, c.z, c.yaw); G.inventory.removeAt(slot, 1); const p = _v.set(c.x, c.y + .5, c.z).clone(); G.audio.play(it.tier === 'stone' ? 'hit_stone' : 'hit_wood', { position: p, pitch: .8, volume: 1 }); setTimeout(() => G.audio.play(it.tier === 'stone' ? 'hit_stone' : 'hit_wood', { position: p, pitch: .95, volume: .7 }), 160); G.fx.impact(p, null, it.tier === 'stone' ? 'stone' : 'wood');
    G.stats.built = (G.stats.built || 0) + 1; G.bus.emit('built', { id, type: it.type, piece: it });
    if (it.type === 'bed') { G.respawnPoint = new THREE.Vector3(it.x, it.y, it.z); G.ui.notify('You will wake up here if you die', 'info', 'b_bed'); }
  }
  hint() { const c = this.planned; return c ? { text: c.ok ? 'Place' : c.why, ok: c.ok } : null; }

  // ------------------------------------------------------------------ using, taking down, damage
  rayPiece(eye, dir, max) { const h = this.G.collision.rayBoxes(eye, dir, max); return h && h.box.ref ? { piece: h.box.ref, t: h.t } : null; }
  interactable(eye, dir) {
    const h = this.rayPiece(eye, dir, 3.2); this.target = h?.piece || null; if (!h) return null; const p = h.piece, G = this.G, name = ITEMS[p.id].name, take = () => this.pickUp(p);
    const mk = (label, use) => ({ piece: p, t: h.t, label: () => label, onUse: use, alt: 'Pick up', onAlt: take });
    switch (p.type) {
      case 'door': return mk(p.open ? 'Close the door' : 'Open the door', () => this.toggleDoor(p));
      case 'chest': return mk('Open the chest', () => G.openChest(p));
      case 'bed': return mk(this.canSleep() === true ? 'Sleep until morning' : 'Set as the place to wake up', () => this.sleep(p));
      case 'workbench': case 'forge': return mk(`Use the ${name.toLowerCase()}`, () => G.openCrafting(p.type));
      default: return { piece: p, t: h.t, label: () => '', quiet: true, alt: `Pick up ${name.toLowerCase()}`, onUse: () => {}, onAlt: take };
    }
  }
  pickUp(p) {
    const G = this.G; if (p.hitT < 8) { G.ui.notify('Not while it is under attack', 'warn'); return; } if (p.bag && p.bag.slots.some(Boolean)) { G.ui.notify('Empty the chest first', 'warn'); return; }
    const left = G.giveItem(p.id, 1, true); if (left) { G.ui.notify('Your bag is full', 'warn'); return; } this.remove(p); G.audio.play('hit_wood', { pitch: 1.1, volume: .6 });
  }
  canSleep() { const G = this.G; if (G.hour > 5.5 && G.hour < 18.5) return 'You can only sleep at night'; if (G.ai.anyAlert() || G.dinos?.list.some((d) => d.alive && !d.ko && (d.target === G.player) && d.distP < 80)) return 'Something is hunting you'; return true; }
  sleep(p) { const G = this.G, c = this.canSleep(); G.respawnPoint = new THREE.Vector3(p.x, p.y, p.z); if (c !== true) { G.save(); G.ui.notify(`You will wake up here. ${c}.`, 'info', 'b_bed'); return; } G.sleep(); }
  hit(p, dmg, from) {
    p.hp -= dmg; p.hitT = 0; const k = _v.set(p.x, p.y + 1.2, p.z).clone(); this.G.fx.impact(k, null, p.tier === 'stone' ? 'stone' : 'wood'); this.G.audio.play(p.tier === 'stone' ? 'hit_stone' : 'hit_wood', { position: k, pitch: .7, volume: 1 });
    if (p.hp <= 0) { this.remove(p, { broken: true }); if (Math.hypot(p.x - this.G.player.pos.x, p.z - this.G.player.pos.z) < 120) this.G.ui.notify(`${from ? 'A ' + from.sp.name + ' destroyed' : 'You lost'} a ${ITEMS[p.id].name.toLowerCase()}`, 'warn'); } else if (!p.pivot) this.batch(p.type, p.tier).refresh();
  }
  // an animal that cannot reach what it is after turns on the wall in its way
  batter(d) {
    if (d.cool > 0 || d.rig.acting || !this.list.length) return; const x = d.pos.x + Math.sin(d.yaw) * (d.bodyR + 1), z = d.pos.z + Math.cos(d.yaw) * (d.bodyR + 1); let best = null, bd = 2.4 + d.bodyR;
    for (const p of this.list) { const q = Math.hypot(p.x - x, p.z - z); if (q < bd && p.y < d.pos.y + d.sp.tall && p.y > d.pos.y - 3) { bd = q; best = p; } } if (!best) return;
    d.attack(null); d.batterT = { p: best, t: .35 };
  }
  update(dt) {
    if (this.gables) { this.gables = false; this.closeGables(); }
    if (this.floors) { this.floors = false; this.G.veg.setFloors(this.list.filter((p) => p.type === 'foundation')); }
    this.t += dt; if (!this.used && this.ghost) { this.ghost.visible = false; this.ghost = null; this.planned = null; } this.used = false; const G = this.G;
    for (const p of this.list) { p.hitT += dt; if (p.pivot) { const a = p.open ? 1 : 0; if (Math.abs(p.a - a) > .002) { p.a += (a - p.a) * Math.min(1, dt * 7); this.poseDoor(p); } p.pivot.visible = Math.hypot(p.x - G.player.pos.x, p.z - G.player.pos.z) < 260; } }
    if (!G.dinos) return; this.spT = (this.spT || 0) - dt; const spike = this.spT <= 0; if (spike) this.spT = .45;
    for (const d of G.dinos.list) {
      if (d.batterT) { d.batterT.t -= dt; if (d.batterT.t <= 0) { const p = d.batterT.p; d.batterT = null; if (this.list.includes(p)) this.hit(p, d.power * (p.tier === 'stone' ? (d.sp.hp > 800 ? .8 : .05) : d.sp.hp > 800 ? 1.6 : .8), d); } }
      if (spike && d.alive && !d.ko && !d.flying && !d.tamed && d.distP < 130) for (const p of this.list) if (p.type === 'spikes' && Math.hypot(p.x - d.pos.x, p.z - d.pos.z) < 1.25 + d.bodyR * .7 && Math.abs(p.y - d.pos.y) < 2) { d.takeDamage(11, _v.set(p.x, p.y, p.z), null, 'beast'); p.hp -= 5; if (p.hp <= 0) { this.remove(p, { broken: true }); break; } }
    }
  }
  near(type, pos, r = 4) { return this.list.some((p) => p.type === type && Math.hypot(p.x - pos.x, p.z - pos.z) < r && Math.abs(p.y - pos.y) < 3); }

  serialize() { const r = (v) => Math.round(v * 1000) / 1000; return this.list.map((p) => [p.id, r(p.x), r(p.y), r(p.z), r(p.yaw), Math.round(p.hp), p.bag ? p.bag.serialize() : p.open ? 1 : 0]); }
  reset() { for (const p of [...this.list]) { p.bag = null; this.remove(p, { quiet: true }); } }
  load(l) { this.reset(); for (const [id, x, y, z, yaw, hp, e] of l || []) if (ITEMS[id]?.build) this.add(id, x, y, z, yaw, { hp, bag: Array.isArray(e) ? e : null, open: e === 1 }); }
}
