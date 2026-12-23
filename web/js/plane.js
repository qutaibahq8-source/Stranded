// The seaplane: floating wreck, part installation, refuelling, boarding, and
// the arcade flight model used for the escape.
import * as THREE from 'three';
import { cloneAsset, getAssetSource } from './assets.js';
import { PLANE_PARTS, ITEMS, WORLD, AIRCRAFT_REG } from './data.js';
import { heightAt } from './world/heightfield.js';
import { clamp, damp, lerp } from './util/noise.js';

export const PLANE_HOME = { x: 72, z: 650, heading: Math.PI / 2 - 0.12 }; // facing east along the lagoon
const KEEL = -0.34;           // model origin is at the float keels; this much sits below the waterline
const G_ACC = 9.81;
const V_STALL = 23;           // m/s (~45 kt)
const V_ROTATE = 27;          // m/s (~52 kt)
const THRUST = 8.6;           // m/s² at full throttle
const DRAG = 0.0016;          // per m of v² → ~73 m/s top speed in level flight
const WATER_DRAG = 0.32;      // extra linear drag while on the floats

const PART_NODES = Object.fromEntries(PLANE_PARTS.filter((p) => p.node).map((p) => [p.id, p.node]));
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

function procPlane() {
  // only used if plane.glb failed to load
  const g = new THREE.Group(); g.name = 'plane';
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.45, metalness: 0.2 });
  const navy = new THREE.MeshStandardMaterial({ color: 0x1d2b4a, roughness: 0.5, metalness: 0.2 });
  const add = (name, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.position.set(x, y, z); g.add(m); return m; };
  add('fuselage', new THREE.BoxGeometry(1.6, 1.8, 7.6), white, 0, 2.7, 0);
  add('wing_l', new THREE.BoxGeometry(7.3, 0.18, 1.8), white, 3.6, 3.58, 1.9);
  add('wing_r', new THREE.BoxGeometry(7.3, 0.18, 1.8), white, -3.6, 3.58, 1.9);
  add('stab_h', new THREE.BoxGeometry(5.1, 0.1, 1.3), white, 0, 2.86, -3.7);
  add('fin', new THREE.BoxGeometry(0.15, 1.4, 1.6), navy, 0, 3.6, -3.4);
  add('float_l', new THREE.BoxGeometry(0.8, 0.8, 8), navy, 1.32, 0.4, 0);
  add('float_r', new THREE.BoxGeometry(0.8, 0.8, 8), navy, -1.32, 0.4, 0);
  add('engine', new THREE.CylinderGeometry(0.5, 0.6, 1.0, 12).rotateX(Math.PI / 2), navy, 0, 2.55, 4.3);
  add('part_cowling', new THREE.CylinderGeometry(0.66, 0.7, 1.1, 16).rotateX(Math.PI / 2), navy, 0, 2.55, 4.2);
  add('part_propeller', new THREE.BoxGeometry(2.2, 0.18, 0.08), navy, 0, 2.55, 4.86);
  add('part_rudder', new THREE.BoxGeometry(0.08, 1.7, 0.6), white, 0, 3.5, -4.1);
  add('part_aileron_l', new THREE.BoxGeometry(3.1, 0.1, 0.35), white, 5.29, 3.65, 1.3);
  for (const n of ['part_battery', 'part_fuel_pump', 'part_magneto']) add(n, new THREE.BoxGeometry(0.25, 0.2, 0.2), navy, 0.2, 2.7, 3.8);
  const cam = new THREE.Object3D(); cam.name = 'cockpit_cam'; cam.position.set(0.33, 3.02, 2.4); g.add(cam);
  const ex = new THREE.Object3D(); ex.name = 'exhaust'; ex.position.set(-0.4, 1.8, 3.5); g.add(ex);
  return g;
}

export class Plane {
  constructor(G) {
    this.G = G;
    this.installed = new Set();
    this.fuel = 0;                 // avgas cans poured in (of 3)
    this.searched = false;
    this.job = null;               // timed install / refuel action
    this.mode = 'wreck';           // 'wreck' | 'flight' | 'crashed' | 'escaped'
    this.root = new THREE.Group();
    this.model = cloneAsset('plane') || procPlane();
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      // the cabin's front wall lies in the same plane as the engine mount behind it: pull it forward so they don't flicker
      if (o.material?.name === 'cabin_liner' || o.material?.name === 'firewall_steel') { o.material.polygonOffset = true; o.material.polygonOffsetFactor = -1; o.material.polygonOffsetUnits = -4; }
    });
    this.root.add(this.model);
    this.nodes = {};
    for (const [id, node] of Object.entries(PART_NODES)) this.nodes[id] = this.model.getObjectByName(node);
    this.prop = this.nodes.part_propeller;
    this.propBaseRot = this.prop ? this.prop.rotation.z : 0;
    this.exhaust = this.model.getObjectByName('exhaust');
    this.navL = this.model.getObjectByName('nav_light_l');
    this.navR = this.model.getObjectByName('nav_light_r');
    this.heading = PLANE_HOME.heading; this.pitch = 0; this.bank = 0;
    this.pos = new THREE.Vector3(PLANE_HOME.x, KEEL, PLANE_HOME.z);
    this.speed = 0; this.vy = 0; this.throttle = 0; this.airborne = false;
    this.engineOn = false; this.engineLoop = null; this.windLoop = null; this.smoke = null;
    this.propAngle = 0;
    this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3();
    this.camYaw = 0; this.camPitch = 0.12;
    this.warning = '';
    this.colliders = [];
    this.exitArmed = false;
  }

  build() {
    const G = this.G;
    G.scene.add(this.root);
    this.refreshNodes();
    // swimming collision against the hull
    for (const off of [-2.5, 0, 2.5]) { const c = { x: 0, z: 0, r: 1.15, y0: -3, y1: 4, off }; G.collision.dynamic.push(c); this.colliders.push(c); }
    for (const s of [-1, 1]) { const c = { x: 0, z: 0, r: 0.6, y0: -3, y1: 1.2, off: 3.6, side: s }; G.collision.dynamic.push(c); this.colliders.push(c); }
    // the wreck as an interactable: cabin door on the left side
    this.interactable = G.interact.register({
      type: 'plane', pos: new THREE.Vector3(), radius: 3.0, reach: 5.5,
      label: () => this.label(),
      onUse: () => this.use(),
      enabled: () => this.mode === 'wreck',
    });
    // smoke curling out of the engine bay until the cowling is back on
    this.wreckSmoke = G.fx.addEmitter('smoke', new THREE.Vector3(), { follow: this.model, offset: new THREE.Vector3(0, 2.9, 4.0), rate: 0.3 });
    this.placeWreck();
  }

  // A clone of one part node, laid flat on the ground with its base at the origin (for pickups).
  partModel(id) {
    const nodeName = PART_NODES[id];
    if (!nodeName) return null;
    const src = getAssetSource('plane') || this.model;
    const node = src.getObjectByName(nodeName);
    if (!node) return null;
    const c = node.clone(true);
    c.position.set(0, 0, 0);
    c.visible = true;
    c.traverse((o) => { o.visible = true; });
    const inner = new THREE.Group(); inner.add(c);
    if (id === 'part_rudder') inner.rotation.z = Math.PI / 2;
    if (id === 'part_propeller') inner.rotation.x = -Math.PI / 2;
    if (['part_battery', 'part_fuel_pump', 'part_magneto'].includes(id)) inner.scale.setScalar(1.35);
    const wrap = new THREE.Group(); wrap.add(inner);
    wrap.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(inner);
    inner.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    return wrap;
  }

  refreshNodes() {
    for (const [id, n] of Object.entries(this.nodes)) if (n) n.visible = this.installed.has(id);
    if (this.wreckSmoke) this.wreckSmoke.active = !this.installed.has('part_cowling') && this.mode === 'wreck';
  }

  placeWreck() {
    this.mode = 'wreck';
    this.pos.set(PLANE_HOME.x, KEEL, PLANE_HOME.z);
    this.heading = PLANE_HOME.heading; this.pitch = 0; this.bank = 0;
    this.speed = 0; this.vy = 0; this.throttle = 0; this.airborne = false;
    this.root.visible = true;
    this.refreshNodes();
  }

  // ----------------------------------------------------------- state queries
  missingParts() { return PLANE_PARTS.filter((p) => p.node && !this.installed.has(p.id)).map((p) => p.id); }
  allInstalled() { return this.missingParts().length === 0; }
  fuelFull() { return this.fuel >= 3; }
  ready() { return this.allInstalled() && this.fuelFull(); }
  installableInInventory() { const inv = this.G.inventory; return this.missingParts().filter((id) => inv.count(id) > 0); }

  label() {
    const G = this.G, inv = G.inventory;
    if (this.job) return null;
    if (!this.searched) return 'Search the wreck';
    const can = this.installableInInventory();
    if (can.length) return inv.count('toolbox') ? `Install ${ITEMS[can[0]].name}` : 'Install part (needs the toolbox)';
    if (inv.count('fuel_can') && !this.fuelFull()) return `Refuel (${this.fuel}/3)`;
    if (this.ready()) return `Board ${AIRCRAFT_REG}`;
    return 'Inspect the plane';
  }

  use() {
    const G = this.G, inv = G.inventory;
    if (this.job) return;
    if (!this.searched) { this.search(); return; }
    const can = this.installableInInventory();
    if (can.length) {
      if (!inv.count('toolbox')) { G.ui.notify('You need the pilot\'s toolbox to install parts', 'warn'); return; }
      this.job = { kind: 'install', id: can[0], t: 0, dur: 2.4, label: `Installing ${ITEMS[can[0]].name}` };
      G.audio.play('repair', { position: this.pos });
      return;
    }
    if (inv.count('fuel_can') && !this.fuelFull()) {
      this.job = { kind: 'refuel', t: 0, dur: 2.6, label: 'Pouring avgas' };
      G.audio.play('splash_small', { position: this.pos, pitch: 1.6, volume: 0.5 });
      return;
    }
    if (this.ready()) { G.bus.emit('plane:board'); return; }
    // inspect: list what is still missing
    const miss = this.missingParts().map((id) => ITEMS[id].name);
    const fuelTxt = this.fuelFull() ? '' : ` Fuel ${this.fuel}/3 cans.`;
    G.voice.start(miss.length ? 'missing' : 'needfuel', { text: miss.length ? `Still missing: ${miss.join(', ')}.${fuelTxt}` : `Every part is back on. She needs fuel.${fuelTxt}`, linger: 3 });
  }

  search() {
    const G = this.G;
    this.searched = true;
    G.audio.play('metal_creak', { position: this.pos, volume: 0.7 });
    G.giveItem('toolbox', 1);
    G.giveItem('flare_gun', 1);
    G.giveItem('bandage', 2);
    G.giveItem('bottled_water', 1);
    G.bus.emit('plane:searched');
  }

  finishJob() {
    const G = this.G, j = this.job;
    this.job = null;
    if (j.kind === 'install') {
      if (!G.inventory.remove(j.id, 1)) return;
      this.installed.add(j.id);
      this.refreshNodes();
      G.audio.play('craft', { position: this.pos });
      G.ui.notify(`${ITEMS[j.id].name} installed (${this.installed.size}/${Object.keys(PART_NODES).length})`, 'item', j.id);
      G.bus.emit('plane:installed', { id: j.id });
    } else if (j.kind === 'refuel') {
      if (!G.inventory.remove('fuel_can', 1)) return;
      this.fuel = Math.min(3, this.fuel + 1);
      G.audio.play('drink', { position: this.pos, pitch: 0.5 });
      G.ui.notify(`Fuel ${this.fuel}/3`, 'item', 'fuel_can');
      G.bus.emit('plane:refueled', { fuel: this.fuel });
    }
  }

  cabinWorld(out) { return this.model.localToWorld(out.set(0.95, 2.4, 1.4)); }

  // ----------------------------------------------------------- flight
  startFlight() {
    const G = this.G;
    this.mode = 'flight';
    this.placeWreck(); this.mode = 'flight';
    this.root.visible = true;
    this.engineOn = false; this.airborne = false; this.throttle = 0; this.speed = 0;
    this.crashT = 0; this.warning = ''; this.exitArmed = false;
    this.camYaw = 0; this.camPitch = 0.12;
    this.camPos.set(this.pos.x - Math.sin(this.heading) * 16, 5, this.pos.z + Math.cos(this.heading) * 16);
    if (this.wreckSmoke) this.wreckSmoke.active = false;
    G.audio.play('engine_sputter', { position: this.pos });
    this.startT = 0;
  }

  stopEngine() {
    this.engineOn = false;
    this.engineLoop?.stop?.(); this.engineLoop = null;
    this.windLoop?.stop?.(); this.windLoop = null;
    if (this.smoke) { this.G.fx.removeEmitter(this.smoke); this.smoke = null; }
  }

  forwardDir(out) {
    const cp = Math.cos(this.pitch);
    return out.set(Math.sin(this.heading) * cp, Math.sin(this.pitch), -Math.cos(this.heading) * cp);
  }

  updateFlight(dt, input) {
    const G = this.G;
    this.startT += dt;
    if (!this.engineOn && this.startT > 1.6) {
      this.engineOn = true;
      G.audio.play('engine_start', { position: this.pos });
      this.engineLoop = G.audio.startLoop('engine', { position: this.pos, volume: 0.9, rpm: 0.3, throttle: 0 });
      this.windLoop = G.audio.startLoop('wind_cockpit', { volume: 0 });
      this.smoke = G.fx.addEmitter('engineSmoke', new THREE.Vector3(), { follow: this.model, offset: new THREE.Vector3(-0.4, 1.8, 3.2), rate: 0.25 });
    }
    // ---- controls
    const m = input.consumeMouse();
    const inv = G.settings.invertY ? -1 : 1;
    const sens = 0.0025 * G.settings.mouseSensitivity;
    if (this.engineOn) {
      if (input.isDown('KeyW') || input.isDown('ShiftLeft')) this.throttle = Math.min(1, this.throttle + dt * 0.45);
      if (input.isDown('KeyS') || input.isDown('ControlLeft')) this.throttle = Math.max(0, this.throttle - dt * 0.6);
    }
    let rollIn = clamp(m.dx * sens * 6, -1, 1);
    let pitchIn = clamp(-m.dy * sens * 6 * inv, -1, 1);
    if (input.isDown('KeyA') || input.isDown('ArrowLeft')) rollIn = -1;
    if (input.isDown('KeyD') || input.isDown('ArrowRight')) rollIn = 1;
    if (input.isDown('ArrowUp')) pitchIn = -1;
    if (input.isDown('ArrowDown')) pitchIn = 1;
    // gamepad left stick: pull back for nose up
    if (input.flight?.active) { rollIn = clamp(rollIn + input.flight.roll, -1, 1); pitchIn = clamp(pitchIn + input.flight.pitch, -1, 1); }
    const yawIn = (input.isDown('KeyE') ? 1 : 0) - (input.isDown('KeyQ') ? 1 : 0);

    // ---- dynamics
    const v = this.speed;
    const thrust = this.engineOn ? THRUST * this.throttle * (1 - v / 95) : 0;
    // the floats carry the weight on the water, so gravity only acts along the path once airborne
    let acc = thrust - DRAG * v * v - (this.airborne ? G_ACC * Math.sin(this.pitch) : 0);
    const waterH = G.water ? G.water.waveHeight(this.pos.x, this.pos.z, G.time, 4) * 0.7 : 0;
    const ground = heightAt(this.pos.x, this.pos.z);
    if (!this.airborne) {
      // hull drag peaks before the floats climb onto the step, then falls away as she planes
      const hump = v < 14 ? 1 : Math.max(0.35, 1 - (v - 14) / 20);
      acc -= WATER_DRAG * v * hump + (v > 0.2 ? 0.4 : 0);
      this.speed = Math.max(0, v + acc * dt);
      // steer with the water rudder / differential
      const steer = (rollIn + yawIn) * clamp(1.2 - v / 40, 0.2, 1);
      this.heading += steer * 0.55 * dt;
      // rotate the nose up once fast enough
      const pitchT = this.speed > V_ROTATE * 0.85 ? clamp(pitchIn, 0, 1) * 0.16 : 0;
      this.pitch = damp(this.pitch, pitchT, 3, dt);
      this.bank = damp(this.bank, -rollIn * 0.03 * Math.min(1, v / 10), 3, dt);
      this.forwardDir(_v);
      this.pos.x += Math.sin(this.heading) * this.speed * dt;
      this.pos.z -= Math.cos(this.heading) * this.speed * dt;
      this.pos.y = KEEL + waterH + (this.speed > 18 ? (this.speed - 18) * 0.02 : 0); // floats plane up on the step
      if (this.speed > V_ROTATE && this.pitch > 0.07) { this.airborne = true; this.vy = 1.5; G.audio.play('splash_big', { position: this.pos, volume: 0.6 }); G.fx.splash(this.pos, 2.5); }
      // beached / reef: shallow water under the floats stops the plane
      if (ground > this.pos.y - 0.1) {
        this.speed *= Math.max(0, 1 - dt * 3);
        if (v > 8 && !this.agroundT) G.audio.play('metal_creak', { position: this.pos, volume: 0.5 });
        this.agroundT = 1.5;
        this.forwardDir(_v);
        this.pos.x -= _v.x * dt * 2; this.pos.z -= _v.z * dt * 2;
      }
      // spray
      if (this.speed > 6 && Math.random() < dt * this.speed * 0.3) G.fx.splash(_v.set(this.pos.x + (Math.random() - 0.5) * 3, 0, this.pos.z + (Math.random() - 0.5) * 3), 0.4 + this.speed * 0.02);
    } else {
      this.speed = Math.max(0, v + acc * dt);
      // pitch & roll
      const ctl = clamp(this.speed / 35, 0.25, 1.2);
      this.pitch += pitchIn * 0.9 * ctl * dt;
      this.bank += rollIn * 1.6 * ctl * dt;
      if (Math.abs(rollIn) < 0.05) this.bank = damp(this.bank, 0, 0.9, dt);
      this.bank = clamp(this.bank, -1.15, 1.15);
      this.pitch = clamp(this.pitch, -0.75, 0.62);
      // coordinated turn + rudder
      this.heading += (G_ACC * Math.tan(this.bank) / Math.max(18, this.speed) + yawIn * 0.25) * dt;
      // stall: the nose drops and the plane mushes
      let sink = 0;
      if (this.speed < V_STALL) { const k = (V_STALL - this.speed) / V_STALL; sink = k * 9; this.pitch = damp(this.pitch, -0.35, 1.2 * k, dt); }
      // banking costs lift
      sink += (1 - Math.cos(this.bank)) * 4;
      this.forwardDir(_v);
      this.vy = damp(this.vy, _v.y * this.speed - sink, 3, dt);
      this.pos.x += _v.x * this.speed * dt;
      this.pos.z += _v.z * this.speed * dt;
      this.pos.y += this.vy * dt;
      // contact with terrain / water
      const wl = waterH;
      if (ground > wl - 0.2 && this.pos.y < ground + 0.6) { this.crash('terrain'); return; }
      if (this.pos.y <= KEEL + wl) {
        if (this.vy < -6 || Math.abs(this.bank) > 0.45 || this.pitch < -0.3) { this.crash('water'); return; }
        this.airborne = false; this.pos.y = KEEL + wl; this.vy = 0; this.pitch = Math.max(0, this.pitch);
        G.audio.play('splash_big', { position: this.pos, volume: 0.7 }); G.fx.splash(this.pos, 3);
      }
    }
    this.pos.y = Math.min(this.pos.y, 900);

    // ---- warnings & exit
    const r = Math.hypot(this.pos.x, this.pos.z);
    this.agroundT = Math.max(0, (this.agroundT || 0) - dt);
    this.warning = '';
    if (!this.airborne && this.agroundT > 0) this.warning = 'AGROUND — TURN AROUND';
    else if (this.airborne && this.speed < V_STALL) this.warning = 'STALL';
    else if (this.airborne) {
      this.forwardDir(_v);
      for (let t = 1; t <= 5; t += 1) {
        const x = this.pos.x + _v.x * this.speed * t, z = this.pos.z + _v.z * this.speed * t, y = this.pos.y + this.vy * t;
        if (heightAt(x, z) > y - 8) { this.warning = 'TERRAIN — PULL UP'; break; }
      }
      if (!this.warning && r > WORLD.exitRadius * 0.8 && this.pos.y < WORLD.exitAltitude) this.warning = `CLIMB ABOVE ${Math.round(WORLD.exitAltitude * 3.281 / 10) * 10} FT`;
    }
    if (r > WORLD.exitRadius && this.pos.y > WORLD.exitAltitude && this.airborne) {
      this.mode = 'escaped';
      G.bus.emit('plane:escaped');
    }

    // ---- audio
    this.engineLoop?.setPosition?.(this.pos);
    this.engineLoop?.setParam?.('rpm', 0.3 + this.throttle * 0.7);
    this.engineLoop?.setParam?.('throttle', this.throttle);
    this.engineLoop?.setPitch?.(0.75 + this.throttle * 0.45 + this.speed / 300);
    this.windLoop?.setVolume?.(clamp(this.speed / 70, 0, 1) * 0.8);
    this.applyTransform(dt);
    this.updateChaseCam(dt, m);
  }

  crash(kind) {
    const G = this.G;
    if (this.mode === 'crashed') return;
    this.mode = 'crashed';
    this.stopEngine();
    G.fx.explosion(this.pos, 2.2);
    G.fx.spawnDebris(this.pos, 14, 10);
    if (kind === 'water') G.fx.bigSplash(this.pos);
    G.audio.play('explosion', { position: this.pos, volume: 1 });
    G.audio.play('metal_tear', { position: this.pos });
    this.root.visible = false;
    G.bus.emit('plane:crashed', { kind });
  }

  applyTransform(dt) {
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, 0, 0);
    this.model.rotation.order = 'YXZ';
    this.model.rotation.set(-this.pitch, Math.PI - this.heading, this.bank);
    // spin the propeller about its hub (+Z)
    if (this.prop && this.prop.visible) {
      const rpm = this.engineOn ? 6 + this.throttle * 40 : this.mode === 'flight' && this.startT > 0.5 ? 3 : 0;
      this.propAngle += rpm * dt;
      this.prop.rotation.z = this.propBaseRot + this.propAngle;
    }
    // hull colliders follow the floats (for swimming around the wreck)
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    for (const col of this.colliders) {
      if (col.side) { const lx = col.side * 1.32; col.x = this.pos.x + c * lx * -1 + s * col.off; col.z = this.pos.z + s * lx * -1 - c * col.off; }
      else { col.x = this.pos.x + s * col.off; col.z = this.pos.z - c * col.off; }
      col.y0 = this.pos.y - 3; col.y1 = this.pos.y + 4;
    }
  }

  updateChaseCam(dt, m) {
    const G = this.G, cam = G.camera;
    this.forwardDir(_v);
    const back = 15 + this.speed * 0.06;
    const desired = _v2.set(this.pos.x - Math.sin(this.heading) * back, this.pos.y + 4.2 + this.pitch * -3, this.pos.z + Math.cos(this.heading) * back);
    const minY = Math.max(heightAt(desired.x, desired.z), 0) + 1.5;
    if (desired.y < minY) desired.y = minY;
    this.camPos.x = damp(this.camPos.x, desired.x, 4, dt);
    this.camPos.y = damp(this.camPos.y, desired.y, 3, dt);
    this.camPos.z = damp(this.camPos.z, desired.z, 4, dt);
    cam.position.copy(this.camPos);
    this.camLook.set(this.pos.x + _v.x * 12, this.pos.y + 1.8 + _v.y * 12, this.pos.z + _v.z * 12);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.camLook);
    cam.rotateZ(-this.bank * 0.25);
    const fov = G.settings.fov + Math.min(14, this.speed * 0.15);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = damp(cam.fov, fov, 3, dt); cam.updateProjectionMatrix(); }
    void m;
  }

  flightState() {
    const ground = Math.max(0, heightAt(this.pos.x, this.pos.z));
    const r = Math.hypot(this.pos.x, this.pos.z);
    return {
      heading: ((this.heading % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2),
      airspeed: this.speed * 1.944, altitude: Math.max(0, this.pos.y - ground) * 3.281,
      vs: this.vy * 196.85, throttle: this.throttle,
      exitDistance: Math.max(0, WORLD.exitRadius - r), warning: this.warning,
    };
  }

  // ----------------------------------------------------------- per-frame (wreck mode)
  update(dt, time) {
    const G = this.G;
    if (this.mode === 'wreck') {
      // ride the swell, listing a little where the left float took on water
      const w = G.water ? G.water.waveHeight(this.pos.x, this.pos.z, time, 3) : 0;
      this.pos.y = KEEL + w * 0.75;
      this.pitch = -0.03 + Math.sin(time * 0.7) * 0.012;
      this.bank = 0.05 + Math.sin(time * 0.9 + 1) * 0.02;
      this.heading = PLANE_HOME.heading + Math.sin(time * 0.13) * 0.03;
      this.applyTransform(dt);
      this.cabinWorld(this.interactable.pos);
      // timed jobs: stay close and keep still-ish
      if (this.job) {
        this.job.t += dt;
        const d = G.player.pos.distanceTo(this.interactable.pos);
        if (d > 7 || G.player.dead) { this.job = null; G.ui.notify('Interrupted', 'warn'); }
        else if (this.job.t >= this.job.dur) this.finishJob();
        else if (Math.random() < dt * 2.2) G.audio.play(this.job.kind === 'install' ? 'repair' : 'splash_small', { position: this.interactable.pos, volume: 0.35, pitch: 0.9 + Math.random() * 0.3 });
      }
    }
    // wingtip nav lights blink once the battery is in
    const lit = this.installed.has('part_battery') && (this.mode === 'flight' || Math.sin(time * 6) > 0.6);
    for (const n of [this.navL, this.navR]) if (n) n.traverse((o) => { if (o.isMesh && o.material?.emissive) { if (!o.userData.navMat) { o.material = o.material.clone(); o.userData.navMat = true; } o.material.emissiveIntensity = lit ? 3 : 0.1; } });
  }

  jobProgress() { return this.job ? { label: this.job.label, value: this.job.t / this.job.dur } : null; }

  serialize() { return { installed: [...this.installed], fuel: this.fuel, searched: this.searched }; }
  load(s) {
    if (!s) return;
    this.installed = new Set((s.installed || []).filter((id) => PART_NODES[id]));
    this.fuel = clamp(s.fuel || 0, 0, 3);
    this.searched = !!s.searched;
    this.refreshNodes();
  }
}
void lerp; void _q; void _e;
