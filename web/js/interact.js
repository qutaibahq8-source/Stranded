// World interactables: item pickups, loot crates, story notes, campfires.
import * as THREE from 'three';
import { ITEMS } from './data.js';
import { cloneAsset } from './assets.js';
import { makePickup, makeNotePage, makeFire } from './world/pickups.js';
import { heightAt } from './world/heightfield.js';
import { makeSoftSprite } from './util/textures.js';
import { makeWeapon, WEAPON_MODELS } from './characters.js';
import { makeFishMesh } from './world/fish.js';
import { makeGoods } from './world/craftgoods.js';

const _c = new THREE.Vector3();
let glintTex = null;

function pickupMesh(G, id) {
  // plane parts reuse the real node from plane.glb
  const def = ITEMS[id];
  if (def?.part && id !== 'fuel_can') { const m = G.plane?.partModel(id); if (m) return m; }
  // real scanned weapons lie on their side on the ground
  if (WEAPON_MODELS[id]) {
    const w = makeWeapon(id);
    if (w) {
      const g = new THREE.Group();
      w.obj.rotation.set(0, 0, Math.PI / 2);
      g.add(w.obj);
      const box = new THREE.Box3().setFromObject(w.obj);
      w.obj.position.set(-(box.min.x + box.max.x) / 2, -box.min.y + 0.01, -(box.min.z + box.max.z) / 2);
      return g;
    }
  }
  const real = makePickup(id) || makeGoods(id);
  if (real) return real;
  const assetFor = { fuel_can: 'jerrycan', rifle: 'rifle', pistol: 'pistol', hatchet: 'hatchet', spear: 'spear', bow: 'bow', torch: 'torch', toolbox: null };
  const a = assetFor[id] ? cloneAsset(assetFor[id]) : null;
  if (a) return a;
  const g = new THREE.Group();
  const mat = (c, r = 0.7, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const add = (geo, m, y = 0) => { const mesh = new THREE.Mesh(geo, m); mesh.position.y = y; mesh.castShadow = true; g.add(mesh); return mesh; };
  switch (id) {
    case 'wood': for (let i = 0; i < 3; i++) { const s = add(new THREE.CylinderGeometry(0.06, 0.07, 0.9, 6), mat(0x6b4f33)); s.rotation.z = Math.PI / 2; s.rotation.y = i * 0.5; s.position.y = 0.06 + i * 0.05; } break;
    case 'stone': add(new THREE.DodecahedronGeometry(0.14, 0), mat(0x77726a, 0.95), 0.1); break;
    case 'fiber': add(new THREE.TorusGeometry(0.12, 0.04, 6, 12), mat(0x8a9a4a), 0.04).rotation.x = Math.PI / 2; break;
    case 'scrap': add(new THREE.BoxGeometry(0.5, 0.02, 0.35), mat(0xb8bec4, 0.4, 0.9), 0.03).rotation.set(0.1, 0.4, 0.15); break;
    case 'coconut': add(new THREE.SphereGeometry(0.11, 10, 8), mat(0x5a3d22, 0.9), 0.1); break;
    case 'toolbox': add(new THREE.BoxGeometry(0.5, 0.22, 0.22), mat(0xb02a1e, 0.45, 0.6), 0.11); add(new THREE.BoxGeometry(0.3, 0.04, 0.04), mat(0x222222), 0.25); break;
    case 'flare_gun': add(new THREE.BoxGeometry(0.06, 0.12, 0.22), mat(0xff6a1a, 0.5), 0.06); break;
    case 'ammo_rifle': case 'ammo_pistol': add(new THREE.BoxGeometry(0.18, 0.1, 0.12), mat(0x4a5a3a, 0.8), 0.05); break;
    case 'medkit': add(new THREE.BoxGeometry(0.3, 0.12, 0.2), mat(0xc0282a, 0.5), 0.06); add(new THREE.BoxGeometry(0.1, 0.13, 0.04), mat(0xffffff), 0.06); break;
    case 'canned_food': add(new THREE.CylinderGeometry(0.05, 0.05, 0.11, 12), mat(0xc0c0c0, 0.3, 0.9), 0.055); break;
    case 'bottled_water': add(new THREE.CylinderGeometry(0.04, 0.04, 0.24, 10), new THREE.MeshStandardMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.65, roughness: 0.1 }), 0.12); break;
    case 'raw_meat': case 'cooked_meat': add(new THREE.SphereGeometry(0.1, 8, 6), mat(id === 'raw_meat' ? 0xa83a3a : 0x6a3a1e, 0.6), 0.06).scale.set(1.4, 0.6, 1); break;
    case 'raw_fish': case 'cooked_fish': for (let i = 0; i < 2; i++) { const f = makeFishMesh(i ? 'goatfish' : 'mullet', i ? 0.35 : 0.6, { cooked: id === 'cooked_fish', shadow: true }); f.rotation.set(0, i * 0.7, Math.PI / 2); f.position.set(i * 0.06 - 0.03, 0.03 + i * 0.05, i * 0.05); g.add(f); } break;
    case 'bait': for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.06, 0.02, 0.03), mat(0xb3545b, 0.45), 0.012 + i * 0.008).rotation.y = i * 1.3; break;
    case 'fishing_rod': { const r = G.fishing?.makeRod(); if (r) { r.rotation.set(0, 0.4, Math.PI / 2 - 0.02); r.position.y = 0.04; g.add(r); } break; }
    case 'fish_trap': { const t = G.fishing?.makeTrapMesh(); if (t) { t.scale.setScalar(0.8); t.remove(t.userData.rag); g.add(t); } break; }
    case 'hide': add(new THREE.BoxGeometry(0.6, 0.03, 0.45), mat(0x5a4030, 0.95), 0.02); break;
    default: add(new THREE.BoxGeometry(0.25, 0.15, 0.25), mat(0x8a8a8a, 0.5, 0.5), 0.08);
  }
  return g;
}

export class Interact {
  constructor(G) {
    this.G = G;
    this.items = [];
    this.campfires = [];
    this.current = null;
    this.nextUid = 0;           // creation order is deterministic, so uids are stable across sessions
    this.taken = new Set();     // uids of pickups taken / crates looted (saved)
    if (!glintTex) glintTex = makeSoftSprite(64, 0.05);
  }

  register(it) { it.uid = this.nextUid++; this.items.push(it); return it; }
  remove(it) { const i = this.items.indexOf(it); if (i >= 0) this.items.splice(i, 1); if (it.mesh) it.mesh.parent?.remove(it.mesh); if (it.glint) it.glint.parent?.remove(it.glint); }

  spawnPickup(id, count, pos, opts = {}) {
    const G = this.G;
    const mesh = pickupMesh(G, id);
    mesh.position.copy(pos);
    if (opts.rotY != null) mesh.rotation.y = opts.rotY; else mesh.rotation.y = Math.random() * Math.PI * 2;
    if (opts.scale) mesh.scale.setScalar(opts.scale);
    mesh.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    G.scene.add(mesh);
    const def = ITEMS[id];
    const it = {
      type: 'pickup', id, count, mesh, pos: mesh.position, radius: opts.radius ?? (def?.part ? 1.4 : 0.7), key: opts.key || null,
      label: () => `Pick up ${count > 1 ? count + ' × ' : ''}${def?.name ?? id}`,
      onUse: () => this.take(it),
      vy: 0, falling: !!opts.physics,
    };
    if (opts.physics) { mesh.position.y = opts.fromY ?? pos.y + 1; }
    if (def?.part || def?.key || opts.glint) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, color: def?.part ? 0xffc070 : 0xbfe8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      s.scale.setScalar(def?.part ? 1.4 : 0.8);
      s.position.copy(mesh.position).y += 0.5;
      s.renderOrder = 8;
      G.scene.add(s);
      it.glint = s;
    }
    return this.register(it);
  }

  take(it) {
    const G = this.G;
    const left = G.giveItem(it.id, it.count, true);
    if (left === it.count) { G.ui.notify('Inventory full', 'warn'); return; }
    if (left > 0) { it.count = left; return; }
    this.remove(it);
    this.taken.add(it.uid);
    G.bus.emit('pickup', { id: it.id, key: it.key });
  }

  addCrate(pos, rotY, items, opts = {}) {
    const G = this.G;
    const mesh = this.crateMesh(opts.model, pos) || cloneAsset(opts.model || 'crate') || (() => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.7, 0.7), new THREE.MeshStandardMaterial({ color: 0x6b5233, roughness: 0.85 })); m.position.y = 0.35; const g = new THREE.Group(); g.add(m); return g; })();
    mesh.position.copy(pos); mesh.rotation.y = rotY;
    G.scene.add(mesh);
    G.collision.addMesh(mesh);
    const it = {
      type: 'crate', mesh, pos: mesh.position.clone().setY(pos.y + 0.6), radius: 0.9, looted: false, items,
      label: () => (it.looted ? null : opts.label || 'Search crate'),
      onUse: () => {
        if (it.looted) return;
        it.looted = true;
        this.taken.add(it.uid);
        G.audio.play('pickup', { pitch: 0.7 });
        let any = false;
        for (const [id, n] of items) { const left = G.giveItem(id, n, true); if (left < n) any = true; if (left > 0) this.spawnPickup(id, left, pos.clone().add(new THREE.Vector3(0.8, 0, 0))); }
        if (!any) G.ui.notify('Empty', 'info');
        opts.onLoot?.();
      },
    };
    return this.register(it);
  }

  // One of four scanned military / shipping crates, picked by where it stands so it is the same every session.
  crateMesh(model, pos) {
    if (model) return null;
    const k = Math.abs(Math.round(pos.x * 7.3 + pos.z * 3.1)) % 4;
    const [name, s, turn] = [['cc0/wooden_military_crate', 1.12, 0], ['cc0/wooden_crate_02', 1.12, Math.PI / 2], ['cc0/old_military_crate', 1.35, 0], ['cc0/wooden_crate_01', 1.35, 0]][k];
    const m = cloneAsset(name); if (!m) return null;
    m.scale.setScalar(s); m.rotation.y = turn;
    const g = new THREE.Group(); g.add(m);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }

  addNote(pos, title, text, speaker = null) {
    const G = this.G;
    const mesh = makeNotePage(title);
    mesh.rotation.y = Math.random();
    mesh.position.copy(pos).y += 0.01;
    G.scene.add(mesh);
    const it = {
      type: 'note', mesh, pos: mesh.position, radius: 0.6, read: false,
      label: () => `Read: ${title}`,
      onUse: () => { G.ui.notify(title, 'discovery'); G.voice.note(title, speaker, text); G.audio.play('ui_open'); if (!it.read) { it.read = true; G.bus.emit('note:read', { title }); } },
    };
    return this.register(it);
  }

  makeCampfireMesh(ghost = false) {
    const real = ghost ? null : makeFire();
    if (real) return real;
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0x5e5a55, roughness: 0.95 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.9 });
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.13, 0), stone); s.position.set(Math.cos(a) * 0.5, 0.07, Math.sin(a) * 0.5); s.rotation.set(i, i * 2, 0); s.castShadow = !ghost; g.add(s); }
    for (let i = 0; i < 5; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.7, 6), wood); l.rotation.z = 1.1; l.rotation.y = (i / 5) * Math.PI * 2; l.position.y = 0.18; l.castShadow = !ghost; g.add(l); }
    const ember = new THREE.Mesh(new THREE.CircleGeometry(0.3, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.8, 0.2) }));
    ember.rotation.x = -Math.PI / 2; ember.position.y = 0.03; g.add(ember);
    return g;
  }

  addCampfire(pos, playerBuilt = false) {
    const G = this.G;
    const mesh = this.makeCampfireMesh();
    mesh.position.copy(pos);
    G.scene.add(mesh);
    const light = new THREE.PointLight(0xff8a3a, 40, 16, 1.6);
    light.position.set(pos.x, pos.y + 0.8, pos.z);
    G.scene.add(light);
    const emitter = G.fx.addEmitter('campfire', pos.clone());
    const loop = G.audio.startLoop('campfire', { position: pos.clone(), volume: 0.7 });
    const cf = { pos: pos.clone(), light, emitter, loop, mesh, playerBuilt };
    this.campfires.push(cf);
    const cookable = () => (G.inventory.count('prime_meat') ? 'prime_meat' : G.inventory.count('raw_meat') ? 'raw_meat' : G.inventory.count('raw_fish') ? 'raw_fish' : null);
    if (playerBuilt) { G.respawnPoint = pos.clone(); G.stats.campfires = (G.stats.campfires || 0) + 1; G.bus.emit('campfire:built', cf); }
    this.register({
      type: 'campfire', mesh, pos: new THREE.Vector3(pos.x, pos.y + 0.4, pos.z), radius: 0.9,
      label: () => { const c = cookable(); return c === 'prime_meat' ? 'Cook prime meat' : c === 'raw_meat' ? 'Cook raw meat' : c === 'raw_fish' ? 'Cook raw fish' : 'Rest and save'; },
      onUse: () => {
        const c = cookable();
        if (c) { G.inventory.remove(c, 1); G.giveItem(c === 'prime_meat' ? 'cooked_prime' : c === 'raw_meat' ? 'cooked_meat' : 'cooked_fish', 1); G.audio.play('fire_ignite', { pitch: 1.4, volume: 0.6 }); }
        else { G.respawnPoint = pos.clone(); G.save(); G.ui.notify('Game saved. Respawn point set.', 'info', 'campfire'); }
      },
    });
    return cf;
  }

  nearCampfire(pos, r = 4) { return this.campfires.some((c) => c.pos.distanceTo(pos) < r); }

  // Find what the player is looking at.
  pick(eye, dir, maxDist = 3.0) {
    let best = null, bestT = maxDist + 0.6;
    for (const it of this.items) {
      if (it.enabled && !it.enabled()) continue;
      _c.copy(it.pos);
      if (it.type === 'pickup') _c.y += 0.15;
      const lx = _c.x - eye.x, ly = _c.y - eye.y, lz = _c.z - eye.z;
      const t = lx * dir.x + ly * dir.y + lz * dir.z;
      if (t < 0 || t > bestT) continue;
      const px = eye.x + dir.x * t - _c.x, py = eye.y + dir.y * t - _c.y, pz = eye.z + dir.z * t - _c.z;
      const d2 = px * px + py * py + pz * pz;
      const r = it.radius;
      if (d2 > r * r) continue;
      if (Math.sqrt(lx * lx + ly * ly + lz * lz) > (it.reach ?? maxDist) + r) continue;
      if (!it.label()) continue;
      bestT = t; best = it;
    }
    return best;
  }

  update(dt, time) {
    for (const it of this.items) {
      if (it.falling) {
        it.vy -= 9.8 * dt;
        it.mesh.position.y += it.vy * dt;
        const g = Math.max(heightAt(it.mesh.position.x, it.mesh.position.z), -3);
        if (it.mesh.position.y <= g) { it.mesh.position.y = g; if (Math.abs(it.vy) > 2) { it.vy = -it.vy * 0.3; this.G.audio.play('hit_wood', { position: it.mesh.position, volume: 0.4, pitch: 1.3 }); } else { it.falling = false; } }
      }
      if (it.glint) {
        it.glint.position.set(it.mesh.position.x, it.mesh.position.y + 0.45, it.mesh.position.z);
        it.glint.material.opacity = 0.35 + 0.35 * Math.sin(time * 3 + it.mesh.position.x);
      }
    }
    for (const c of this.campfires) c.light.intensity = 36 + Math.sin(time * 11 + c.pos.x) * 5 + Math.sin(time * 23) * 3;
  }

  serializeTaken() { return [...this.taken]; }
  applyTaken(list) {
    const set = new Set(list || []);
    for (const it of [...this.items]) {
      if (!set.has(it.uid)) continue;
      if (it.type === 'pickup') this.remove(it);
      else if (it.type === 'crate') it.looted = true;
    }
    this.taken = set;
  }
}
