// First-person survivor: movement, swimming, vitals, camera feel.
import * as THREE from 'three';
import { heightAt, waterLevelAt, surfaceAt, LAVA, isFreshWater, GRID } from './world/heightfield.js';
import { clamp, damp, lerp } from './util/noise.js';
import { DIFFICULTIES } from './data.js';

const STAND = 1.65, CROUCH = 1.05, RADIUS = 0.33;
const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3();

export class Player {
  constructor(G) {
    this.G = G;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.eye = STAND; this.onGround = false; this.crouched = false; this.sprinting = false;
    this.swimming = false; this.underwater = false; this.wading = 0;
    this.health = 100; this.stamina = 100; this.food = 100; this.water = 100; this.oxygen = 100; this.heat = 0;
    this.staminaDelay = 0; this.exhausted = false;
    this.bobPhase = 0; this.bobAmt = 0; this.landDip = 0; this.recoil = 0; this.recoilYaw = 0; this.shake = 0;
    this.stepDist = 0; this.distanceWalked = 0;
    this.dead = false; this.lastDamageCause = '';
    this.fovKick = 0; this.aiming = false;
    this.noise = 0; this.visibility = 1;
    this.frozen = false;
    this.lastAirY = 0; this.airborneTime = 0;
    this.camOffset = new THREE.Vector3();
    // set by the levels (progress.js) and by riding (dinos/index.js)
    this.max = { health: 100, stamina: 100, oxygen: 100, food: 100, water: 100 };
    this.carry = 110; this.load = 0; this.power = 1; this.quick = 1; this.mount = null;
  }

  spawn(x, z, yaw = 0, y = null) {
    const g = y ?? this.G.collision.groundAt(x, z);
    this.pos.set(x, Math.max(g, heightAt(x, z)), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = 0;
    this.dead = false;
    this.lastAirY = this.pos.y;
  }

  forward(out = new THREE.Vector3()) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }
  eyePos(out = new THREE.Vector3()) { return out.set(this.pos.x, this.pos.y + this.eye, this.pos.z); }
  heading() { return ((-this.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); } // 0 = north, clockwise

  damage(amount, cause = 'Unknown', from = null, attacker = null) {
    if (this.dead || amount <= 0) return;
    if (attacker && this.G.dinos) { this.G.dinos.enemy = attacker; this.G.dinos.enemyT = 16; }   // tamed animals come to help
    if (this.mount && from) { this.mount.takeDamage(amount * 0.6, from, null, 'beast', attacker); amount *= 0.45; }   // the animal takes most of it
    const diff = DIFFICULTIES[this.G.settings.difficulty] || DIFFICULTIES.castaway;
    this.health -= amount;
    this.lastDamageCause = cause;
    this.G.bus.emit('player:hurt', { amount, cause });
    this.shake = Math.min(1, this.shake + amount / 30);
    let dir = null;
    if (from) { _v.subVectors(from, this.pos); dir = Math.atan2(_v.x, -_v.z) - this.heading(); }
    this.G.ui.damage(Math.min(1, amount / 25), dir);
    this.G.post && (this.G.post.u.uDamage.value = Math.min(1, this.G.post.u.uDamage.value + amount / 30));
    if (amount > 4) this.G.audio.play('hurt', { volume: 0.8 });
    if (this.health <= 0) { this.health = 0; this.dead = true; this.G.bus.emit('player:died', { cause }); }
    void diff;
  }

  consume(stats) {
    if (stats.food) this.food = clamp(this.food + stats.food, 0, this.max.food);
    if (stats.water) this.water = clamp(this.water + stats.water, 0, this.max.water);
    if (stats.health) { if (stats.health > 0) this.health = clamp(this.health + stats.health, 0, this.max.health); else this.damage(-stats.health, 'Food poisoning'); }
  }

  // hunger, thirst and healing. effort: 0 at rest, 1 running
  needs(dt, diff, effort) {
    const G = this.G;
    const drain = diff.drain * (G.debugNoDrain ? 0 : 1);
    this.food -= 0.065 * drain * dt * (1 + 0.4 * effort);
    this.water -= 0.105 * drain * dt * (1 + 0.6 * effort) * (1 + this.heat * 2);
    this.food = Math.max(0, this.food); this.water = Math.max(0, this.water);
    if (this.food <= 0) this.damage(0.55 * dt, 'Starved');
    if (this.water <= 0) this.damage(0.8 * dt, 'Died of thirst');
    if (this.food > 55 && this.water > 55 && this.health < this.max.health) this.health = Math.min(this.max.health, this.health + 0.0022 * this.max.health * dt);
  }

  lavaHeat(dt) {
    // lava / caldera heat
    const dl = Math.hypot(this.pos.x - LAVA.x, this.pos.z - LAVA.z);
    this.heat = clamp(1 - (dl - LAVA.r) / 30, 0, 1) * (this.pos.y < LAVA.level + 12 ? 1 : 0.3);
    if (dl < LAVA.r + 1 && this.pos.y < LAVA.level + 1.2) this.damage(60 * dt, 'Burned in the lava');
    else if (this.heat > 0.6) this.damage(3 * (this.heat - 0.6) * dt, 'Heatstroke');
  }

  // on the back of an animal: it does the walking, the rider looks round, gets hungry and is seen
  updateMounted(dt, input, diff) {
    const G = this.G, d = this.mount;
    G.dinos.ride(dt, input, !this.frozen);
    if (!this.mount) return;
    this.pos.set(d.pos.x, d.pos.y + d.hipY, d.pos.z); this.vel.set(Math.sin(d.yaw) * d.speed, 0, Math.cos(d.yaw) * d.speed);
    this.onGround = false; this.swimming = this.underwater = this.sprinting = this.crouched = this.aiming = false; this.wading = 0;
    this.lastAirY = this.pos.y; this.airborneTime = 0;
    this.distanceWalked += d.speed * dt;
    this.stamina = Math.min(this.max.stamina, this.stamina + 20 * dt); this.oxygen = Math.min(this.max.oxygen, this.oxygen + 25 * dt); this.exhausted = false;
    this.needs(dt, diff, 0.2); this.lavaHeat(dt);
    this.visibility = clamp((d.flying ? 0.7 : 1.1 + d.sp.tall * 0.06) * (1 - (1 - G.sky.sunFactor) * 0.5), 0.2, 1.5);
    this.noise = d.flying ? 4 : Math.min(30, 4 + d.speed * 1.6 + (d.sp.step || 0) * 6);
    this.recoil = damp(this.recoil, 0, 9, dt); this.recoilYaw = damp(this.recoilYaw, 0, 9, dt); this.shake = Math.max(0, this.shake - dt * 1.8); this.fovKick = damp(this.fovKick, 0, 4, dt);
  }

  update(dt, input) {
    const G = this.G;
    if (this.dead) return;
    const diff = DIFFICULTIES[G.settings.difficulty] || DIFFICULTIES.castaway;
    // ---------- look ----------
    if (!this.frozen) {
      const m = input.consumeMouse();
      const sens = 0.0022 * G.settings.mouseSensitivity * (this.aiming ? 0.6 : 1);
      const inv = G.settings.invertY ? -1 : 1;
      this.yaw -= m.dx * sens;
      this.pitch -= m.dy * sens * inv;
      // gamepad right stick: a turn rate, slower while aiming down sights
      const lk = input.look;
      if (lk && (lk.x || lk.y)) {
        const rate = 2.9 * (G.settings.gamepadSensitivity ?? 1) * (this.aiming ? 0.45 : 1);
        this.yaw -= lk.x * rate * dt;
        this.pitch -= lk.y * rate * 0.72 * dt * inv;
      }
      this.pitch = clamp(this.pitch, -1.5, 1.5);
    }
    if (this.mount) { this.updateMounted(dt, input, diff); return; }
    // ---------- intent ----------
    let mx = 0, mz = 0;
    if (!this.frozen) {
      if (input.isDown('KeyW')) mz -= 1; if (input.isDown('KeyS')) mz += 1;
      if (input.isDown('KeyA')) mx -= 1; if (input.isDown('KeyD')) mx += 1;
      if (!mx && !mz && input.move?.active) { mx = input.move.x; mz = input.move.z; }
    }
    // analog stick: partial deflection walks slower
    const analog = Math.min(1, Math.hypot(mx, mz));
    const moving = mx !== 0 || mz !== 0;
    if (G.settings.toggleCrouch) { if (input.pressed('KeyC') || input.pressed('ControlLeft')) this.crouched = !this.crouched; }
    else this.crouched = input.isDown('KeyC') || input.isDown('ControlLeft');
    const wantSprint = input.isDown('ShiftLeft') && moving && mz < 0 && !this.crouched && !this.exhausted && !this.aiming && this.load <= 1;

    // ---------- environment ----------
    // follow the rendered swell: same depth-dependent amplitude as the water shader
    const wl0 = waterLevelAt(this.pos.x, this.pos.z);
    const wl = wl0 + (G.water ? G.water.waveHeight(this.pos.x, this.pos.z, G.time, Math.max(0, wl0 - heightAt(this.pos.x, this.pos.z))) : 0);
    const ground = G.collision.groundAt(this.pos.x, this.pos.z, this.pos.y);
    const depth = wl - ground;
    const onStruct = ground > heightAt(this.pos.x, this.pos.z) + 0.05;
    const canSwim = depth > 1.35 && !onStruct;
    const feetInWater = wl - this.pos.y;
    if (!this.swimming && canSwim && feetInWater > 1.25) { this.swimming = true; G.audio.play('splash_small', { position: this.pos }); }
    if (this.swimming && (!canSwim || feetInWater < 1.0) && this.pos.y >= ground - 0.05) this.swimming = false;
    this.wading = !this.swimming && feetInWater > 0.1 ? clamp(feetInWater / 1.2, 0, 1) : 0;

    // ---------- movement ----------
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const len = Math.hypot(mx, mz) || 1;
    const wx = ((mx * cos + mz * sin) / len), wz = ((-mx * sin + mz * cos) / len);
    let speed;
    if (this.swimming) speed = wantSprint ? 3.6 : 2.4;
    else speed = this.crouched ? 2.1 : wantSprint ? 7.0 : 4.3;
    if (this.aiming && !this.swimming) speed *= 0.6;
    speed *= 1 - this.wading * 0.45;
    if (this.health < 25) speed *= 0.85;
    speed *= Math.max(0.3, analog) * this.quick * (this.load > 1 ? 0.55 : this.load > 0.7 ? 1 - (this.load - 0.7) / 0.3 * 0.25 : 1);
    this.sprinting = wantSprint && (this.onGround || this.swimming);

    if (this.swimming) {
      // swim in look direction for vertical when diving
      const targetVX = moving ? wx * speed : 0, targetVZ = moving ? wz * speed : 0;
      this.vel.x = damp(this.vel.x, targetVX, 4, dt); this.vel.z = damp(this.vel.z, targetVZ, 4, dt);
      let vy = 0;
      const surfaceFeet = wl - 1.45;
      if (input.isDown('Space')) vy = 2.2;
      else if (this.crouched) vy = -2.0;
      else if (moving && this.pitch < -0.35 && this.pos.y < surfaceFeet + 0.1) vy = Math.sin(this.pitch) * speed;
      else vy = (surfaceFeet - this.pos.y) * 2.2; // buoyancy to the surface
      this.vel.y = damp(this.vel.y, vy, 5, dt);
      this.pos.addScaledVector(this.vel, dt);
      this.pos.y = Math.min(this.pos.y, surfaceFeet + 0.25);
      if (this.pos.y < ground) this.pos.y = ground;
      this.onGround = false;
    } else {
      const accel = this.onGround ? 14 : 2.5;
      const tvx = moving ? wx * speed : 0, tvz = moving ? wz * speed : 0;
      this.vel.x = damp(this.vel.x, tvx, accel, dt); this.vel.z = damp(this.vel.z, tvz, accel, dt);
      // slide down steep slopes
      const n = G.terrainNormal(this.pos.x, this.pos.z);
      if (this.onGround && !onStruct && n.y < 0.62) { this.vel.x += n.x * 14 * dt; this.vel.z += n.z * 14 * dt; }
      if (this.onGround && input.pressed('Space') && !this.frozen && this.stamina > 8) {
        this.vel.y = 5.4; this.onGround = false; this.stamina -= 8; this.staminaDelay = 0.8; G.audio.play('jump', { volume: 0.5 });
      }
      this.vel.y -= 19.5 * dt;
      if (this.wading > 0) this.vel.y = Math.max(this.vel.y, -6);
      this.pos.addScaledVector(this.vel, dt);
    }
    // collide with structures / trees
    G.collision.resolve(this.pos, RADIUS, this.crouched ? 1.2 : 1.8, 0.5);
    G.dinos?.pushOut(this.pos, RADIUS);
    // ground
    const g2 = G.collision.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.1);
    if (!this.swimming) {
      if (this.pos.y <= g2 + 0.02 || (this.onGround && this.pos.y - g2 < 0.35 && this.vel.y <= 0)) {
        if (!this.onGround) {
          const fall = this.lastAirY - g2;
          if (fall > 5.5 && this.wading < 0.3) this.damage((fall - 5.5) * 9, 'Fell to your death');
          if (this.airborneTime > 0.25) { this.landDip = Math.min(0.35, 0.08 + Math.max(0, -this.vel.y) * 0.025); G.audio.play('land', { volume: 0.5 }); }
        }
        this.pos.y = g2; this.vel.y = Math.max(0, this.vel.y); this.onGround = true; this.lastAirY = g2; this.airborneTime = 0;
      } else {
        this.onGround = false; this.airborneTime += dt; this.lastAirY = Math.max(this.lastAirY, this.pos.y);
      }
    } else { this.lastAirY = this.pos.y; }
    // world bounds (the ocean beyond the reef keeps going, but nobody swims to Tahiti)
    const r = Math.hypot(this.pos.x, this.pos.z), rMax = GRID.half + 80;
    if (r > rMax) { this.pos.x *= rMax / r; this.pos.z *= rMax / r; }

    // ---------- vitals ----------
    const hspeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.sprinting && hspeed > 3) { this.stamina -= (this.swimming ? 13 : 15) * dt; this.staminaDelay = 1.0; }
    else if (this.swimming && moving) { this.stamina -= 3.5 * dt; this.staminaDelay = 0.6; }
    else { this.staminaDelay -= dt; if (this.staminaDelay <= 0) this.stamina += (this.crouched ? 26 : 20) * dt; }
    if (this.stamina <= 0) { this.stamina = 0; this.exhausted = true; }
    if (this.exhausted && this.stamina > 30) this.exhausted = false;
    this.stamina = clamp(this.stamina, 0, this.max.stamina);
    if (this.swimming && this.stamina <= 0) this.damage(4 * dt, 'Drowned');

    this.needs(dt, diff, this.sprinting ? 1 : 0);

    const eyeY = this.pos.y + this.eye;
    this.underwater = eyeY < wl - 0.05;
    if (this.underwater) { this.oxygen -= 3.4 * dt; if (this.oxygen <= 0) { this.oxygen = 0; this.damage(9 * dt, 'Drowned'); } }
    else this.oxygen = Math.min(this.max.oxygen, this.oxygen + 25 * dt);

    this.lavaHeat(dt);

    // ---------- stealth / noise ----------
    const night = 1 - G.sky.sunFactor;
    this.visibility = clamp((this.crouched ? 0.45 : 1) * (1 - night * 0.55) * (hspeed > 0.5 ? 1 : 0.75) * (this.swimming ? 0.6 : 1) * (G.weapons?.torchLit ? 1.6 : 1), 0.1, 1.4);
    this.noise = this.sprinting ? 16 : hspeed > 0.5 ? (this.crouched ? 2.5 : 7) : 0;

    // ---------- footsteps ----------
    if ((this.onGround || this.wading > 0) && hspeed > 0.6) {
      this.stepDist += hspeed * dt;
      this.distanceWalked += hspeed * dt;
      const stride = this.sprinting ? 2.4 : this.crouched ? 1.3 : 1.85;
      if (this.stepDist > stride) {
        this.stepDist = 0;
        let s = this.wading > 0.05 ? 'footstep_water' : onStruct || G.collision.onStructure(this.pos.x, this.pos.z, this.pos.y) ? 'footstep_wood' : surfaceAt(this.pos.x, this.pos.z);
        if (s === 'sand') s = 'footstep_sand'; else if (s === 'grass') s = 'footstep_grass'; else if (s === 'rock') s = 'footstep_rock'; else if (s === 'water') s = 'footstep_water';
        G.audio.play(s, { volume: this.crouched ? 0.25 : this.sprinting ? 0.8 : 0.5, pitch: 0.9 + Math.random() * 0.2 });
      }
    } else if (this.swimming && hspeed > 0.5) {
      this.stepDist += hspeed * dt;
      if (this.stepDist > 2.6) { this.stepDist = 0; if (!this.underwater) G.audio.play('splash_small', { volume: 0.25, pitch: 1.2 }); }
    }

    // ---------- camera ----------
    // swimming: head clear of the surface, so the camera never sits on the waterline
    const targetEye = this.swimming ? 1.75 : this.crouched ? CROUCH : STAND;
    this.eye = damp(this.eye, targetEye, 10, dt);
    const bobTarget = (this.onGround && hspeed > 0.5 && G.settings.headBob) ? Math.min(1, hspeed / 7) : 0;
    this.bobAmt = damp(this.bobAmt, bobTarget, 8, dt);
    this.bobPhase += dt * (this.sprinting ? 13.5 : 9.5) * (hspeed > 0.5 ? 1 : 0.3);
    this.landDip = damp(this.landDip, 0, 6, dt);
    this.recoil = damp(this.recoil, 0, 9, dt);
    this.recoilYaw = damp(this.recoilYaw, 0, 9, dt);
    this.shake = Math.max(0, this.shake - dt * 1.8);
    this.fovKick = damp(this.fovKick, this.sprinting && hspeed > 5 ? 1 : 0, 4, dt);

    const cam = G.camera;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.06 * this.bobAmt;
    const bobX = Math.cos(this.bobPhase) * 0.035 * this.bobAmt;
    const swimBob = this.swimming && !this.underwater ? Math.sin(G.time * 1.6) * 0.06 : 0;
    const sh = this.shake * this.shake;
    cam.position.set(
      this.pos.x + Math.cos(this.yaw) * bobX + (Math.random() - 0.5) * sh * 0.08,
      this.pos.y + this.eye + bobY - this.landDip + swimBob + (Math.random() - 0.5) * sh * 0.08,
      this.pos.z - Math.sin(this.yaw) * bobX);
    cam.rotation.set(this.pitch + this.recoil, this.yaw + this.recoilYaw, Math.sin(this.bobPhase * 0.5) * 0.006 * this.bobAmt, 'YXZ');
    const baseFov = G.settings.fov;
    const targetFov = baseFov * (this.aiming ? (G.weapons?.aimZoom ?? 0.8) : 1) + this.fovKick * 6;
    if (Math.abs(cam.fov - targetFov) > 0.01) { cam.fov = damp(cam.fov, targetFov, 12, dt); cam.updateProjectionMatrix(); }
  }

  freshWaterNearby() {
    // looking at fresh water within reach?
    const G = this.G;
    const eye = this.eyePos(_v), f = this.forward(_f);
    for (let t = 0.5; t < 3.2; t += 0.25) {
      const x = eye.x + f.x * t, y = eye.y + f.y * t, z = eye.z + f.z * t;
      const wl = waterLevelAt(x, z);
      if (y <= wl + 0.05 && heightAt(x, z) < wl) return isFreshWater(x, z) ? 'fresh' : 'salt';
      if (y < heightAt(x, z)) return null;
    }
    if (this.wading > 0.3 || this.swimming) return isFreshWater(this.pos.x, this.pos.z) ? 'fresh' : 'salt';
    return null;
  }
}

export { RADIUS as PLAYER_RADIUS };
void _r; void lerp;
