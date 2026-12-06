// In-engine cinematics: the storm and crash that open the game, and the escape flight that ends it.
// Everything is driven by game time so the same world systems (sky, weather, water, FX) render it.
import * as THREE from 'three';
import { cloneAssetUnique } from './assets.js';
import { AIRCRAFT_REG, ISLAND_NAME, ISLAND_COORDS, GAME_TITLE } from './data.js';
import { heightAt } from './world/heightfield.js';
import { PLANE_HOME } from './plane.js';
import { damp, clamp, smoothstep } from './util/noise.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const Y_FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

// Storm flight path: in from the open ocean to the south, struck, then a falling spiral into the lagoon.
const PATH = new THREE.CatmullRomCurve3([
  [-320, 270, 2250], [-220, 262, 1750], [-140, 255, 1350], [-70, 240, 1080],
  [60, 200, 960], [210, 150, 860], [275, 100, 730], [220, 60, 625], [130, 24, 618], [PLANE_HOME.x, 0.4, PLANE_HOME.z],
].map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal');
const FLIGHT_T = 31;       // seconds from first frame to impact
const STRIKE_T = 15.2;

export const WAKE = { x: 20, z: 560 };

export class Cutscene {
  constructor(G) {
    this.G = G;
    this.active = null;   // 'intro' | 'ending'
    this.t = 0;
    this.waiters = [];
    this.skipped = false;
    this.debris = [];
  }

  // ------------------------------------------------------------ timing helpers
  wait(sec) {
    if (this.skipped) return Promise.resolve();
    return new Promise((res) => this.waiters.push({ at: this.t + sec, res }));
  }
  // resolves early when the player skips
  race(p) { return this.skipped ? Promise.resolve() : Promise.race([p, this.skipP]); }
  skip() {
    if (!this.active || this.skipped) return;
    this.skipped = true;
    this._skipRes?.();
    for (const w of this.waiters) w.res();
    this.waiters = [];
  }
  sub(speaker, text, sec) { if (!this.skipped) this.G.ui.subtitle(speaker, text, sec); }

  update(dt) {
    if (!this.active) return;
    this.t += dt;
    for (let i = this.waiters.length - 1; i >= 0; i--) if (this.t >= this.waiters[i].at) { this.waiters[i].res(); this.waiters.splice(i, 1); }
    if (this.shot) this.shot(dt);
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vel.y -= 9.8 * dt;
      d.obj.position.addScaledVector(d.vel, dt);
      d.obj.rotation.x += d.spin.x * dt; d.obj.rotation.y += d.spin.y * dt; d.obj.rotation.z += d.spin.z * dt;
      if (d.life <= 0 || d.obj.position.y < -2) { if (d.obj.position.y < 1 && d.life > 0) this.G.fx.splash(d.obj.position, 1.2); d.obj.parent?.remove(d.obj); this.debris.splice(i, 1); }
    }
  }

  // ============================================================ INTRO
  async playIntro() {
    const G = this.G, ui = G.ui;
    this.active = 'intro'; this.t = 0; this.skipped = false; this.waiters = [];
    this.skipP = new Promise((r) => { this._skipRes = r; });
    G.cinematic = true;
    ui.showScreen('none');
    ui.letterbox(true, 0);
    await ui.fade(1, 0);
    // night, violent storm
    G.hour = 23.78;
    G.weather.locked = true;
    G.weather.setTarget({ cloudCover: 1, storm: 1, rain: 1, overcast: 1, wind: 2 }, true);
    G.audio.setMusic('storm');
    G.audio.setAmbience({ storm: 1, rain: 1, wind: 1, ocean: 0.5, jungle: 0, night: 1, underwater: 0, cave: 0 });
    G.plane.root.visible = false;

    // the cinematic aircraft (all parts still attached)
    const plane = cloneAssetUnique('plane') || G.plane.model.clone(true);
    plane.traverse((o) => { o.visible = true; if (o.isMesh) { o.castShadow = true; } });
    plane.rotation.order = 'YXZ';
    G.scene.add(plane);
    this.plane = plane;
    const cockpit = plane.getObjectByName('cockpit_cam');
    // night cockpit: backlit instruments and a dim red panel flood, so the cockpit shot isn't a flat silhouette
    plane.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      if (o.material.name === 'gauge_face') { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0.9, 0.62, 0.36); o.material.emissiveIntensity = 0.09; }
    });
    if (cockpit) {
      const flood = new THREE.PointLight(0xff6a48, 0.55, 2.2, 2);
      flood.position.set(0, -0.35, 0.55);
      cockpit.add(flood);
    }
    const prop = plane.getObjectByName('part_propeller');
    const propRot = prop ? prop.rotation.z : 0;
    const engineLoop = G.audio.startLoop('engine', { position: PATH.points[0], volume: 1, rpm: 0.85, throttle: 0.8 });
    const windLoop = G.audio.startLoop('wind_cockpit', { volume: 0.7 });
    let fire = null, smoke = null, struck = false, shake = 0.15, bankWobble = 0;
    const state = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(), bank: 0, heading: 0, pitch: 0 };

    // plane kinematics along the path; shared by every shot
    const placePlane = (dt) => {
      const u = clamp(this.t / FLIGHT_T, 0, 1);
      PATH.getPointAt(u, state.pos);
      PATH.getTangentAt(u, state.fwd);
      const ahead = PATH.getTangentAt(Math.min(1, u + 0.02), _v2);
      const turn = Math.atan2(state.fwd.x * ahead.z - state.fwd.z * ahead.x, state.fwd.x * ahead.x + state.fwd.z * ahead.z);
      bankWobble += dt;
      const turb = (Math.sin(bankWobble * 2.3) * 0.08 + Math.sin(bankWobble * 5.1) * 0.04) * (struck ? 2.2 : 1);
      state.bank = damp(state.bank, clamp(-turn * 18, -1.1, 1.1) + turb + (struck ? 0.25 * Math.sin(bankWobble * 0.9) : 0), 2.5, dt);
      state.heading = Math.atan2(state.fwd.x, -state.fwd.z);
      state.pitch = Math.asin(clamp(state.fwd.y, -1, 1)) + Math.sin(bankWobble * 3.7) * 0.03;
      plane.position.copy(state.pos);
      plane.rotation.set(-state.pitch, Math.PI - state.heading, state.bank);
      if (prop) prop.rotation.z = propRot + this.t * (struck ? 18 : 42);
      engineLoop.setPosition?.(state.pos);
      plane.updateMatrixWorld(true);
    };
    const cam = G.camera;
    const shakeCam = (amt) => { cam.position.x += (Math.random() - 0.5) * amt; cam.position.y += (Math.random() - 0.5) * amt; cam.rotation.z += (Math.random() - 0.5) * amt * 0.2; };

    // ---- 0. title cards over black
    G.audio.play('thunder_far', { volume: 0.7 });
    await this.race(ui.titleCard(['SOUTH PACIFIC OCEAN', `FLIGHT ${AIRCRAFT_REG} · PAPEETE → RAROTONGA`, '23:47 LOCAL'], 5));
    if (!this.skipped) {
      // ---- A. side shot in the rain
      this.t = 0;
      this.shot = (dt) => {
        placePlane(dt);
        _v.set(Math.cos(state.heading), 0, Math.sin(state.heading)); // right of track
        cam.position.set(state.pos.x + _v.x * 26 - state.fwd.x * (14 - this.t * 1.6), state.pos.y + 3 - this.t * 0.2, state.pos.z + _v.z * 26 - state.fwd.z * (14 - this.t * 1.6));
        cam.lookAt(state.pos.x + state.fwd.x * 4, state.pos.y + 2.4, state.pos.z + state.fwd.z * 4);
        shakeCam(0.12);
      };
      ui.fade(0, 2.5);
      this.wait(1.2).then(() => G.weather.strike(state.pos, 900));
      this.wait(4.6).then(() => G.weather.strike(state.pos, 500));
      await this.wait(7);
    }
    if (!this.skipped) {
      // ---- B. cockpit: the radio call
      this.shot = (dt) => {
        placePlane(dt);
        if (cockpit) cockpit.getWorldPosition(cam.position); else cam.position.copy(state.pos).add(_v.set(0, 3, 0));
        plane.getWorldQuaternion(_q);
        cam.quaternion.copy(_q).multiply(Y_FLIP);
        cam.rotateX(0.1);
        shakeCam(0.025 + shake * 0.05);
      };
      this.sub(AIRCRAFT_REG, 'Faa\'a Control, November Four Seven Two Sierra Romeo, level two thousand. Severe turbulence. Request vectors back to Papeete.', 5);
      this.wait(2.8).then(() => G.weather.strike(state.pos, 650));
      await this.wait(5.4);
      G.audio.play('ui_hover', { pitch: 0.4, volume: 0.4 });
      this.sub('Faa\'a Control', '…Romeo, Faa\'a… unable… [static] …say again your posi—', 3);
      await this.wait(1.6);
    }
    if (!this.skipped) {
      // ---- C. the strike
      this.shot = (dt) => {
        placePlane(dt);
        cam.position.set(state.pos.x - state.fwd.x * 18 + 3, state.pos.y + 4 + (struck ? 1.5 : 0), state.pos.z - state.fwd.z * 18);
        cam.lookAt(state.pos.x + state.fwd.x * 6, state.pos.y + 2.2, state.pos.z + state.fwd.z * 6);
        shakeCam(struck ? 0.5 * Math.max(0, 1.6 - (this.t - STRIKE_T)) + 0.1 : 0.1);
      };
      await this.wait(Math.max(0, STRIKE_T - this.t));
      if (!this.skipped) {
        struck = true; shake = 1;
        G.weather.strike(state.pos, 0);
        G.sky.flash(2);
        G.post.u.uFlash.value = 1;
        G.audio.play('thunder', { volume: 1 });
        G.audio.play('explosion', { position: state.pos, volume: 0.8 });
        G.audio.play('metal_tear', { position: state.pos });
        engineLoop.setParam?.('rpm', 0.4);
        engineLoop.setPitch?.(0.7);
        fire = G.fx.addEmitter('fire', new THREE.Vector3(), { follow: plane, offset: new THREE.Vector3(0, 2.6, 4.2), rate: 1 });
        smoke = G.fx.addEmitter('engineSmoke', new THREE.Vector3(), { follow: plane, offset: new THREE.Vector3(0, 2.9, 3.6), rate: 1 });
        // the rudder and left aileron tear away
        const vel = state.fwd.clone().multiplyScalar(40);
        for (const [name, kick] of [['part_rudder', [2, 6, -4]], ['part_aileron_l', [9, 4, 0]]]) {
          const n = plane.getObjectByName(name);
          if (!n) continue;
          G.scene.attach(n);
          this.debris.push({ obj: n, vel: vel.clone().add(_v.set(...kick)), spin: new THREE.Vector3(Math.random() * 8, Math.random() * 6, Math.random() * 8), life: 9 });
        }
        this.sub(AIRCRAFT_REG, 'We\'re hit— engine fire! I\'ve lost the rudder—', 3);
        G.audio.play('engine_sputter', { position: state.pos });
      }
      await this.wait(3.6);
    }
    if (!this.skipped) {
      // ---- D. the spiral down
      let orbit = 0;
      this.shot = (dt) => {
        placePlane(dt);
        orbit += dt * 0.1;
        const back = 26;
        cam.position.set(state.pos.x - state.fwd.x * back - 10 * Math.cos(orbit), Math.max(state.pos.y + 6, heightAt(cam.position.x, cam.position.z) + 3), state.pos.z - state.fwd.z * back + 10 * Math.sin(orbit));
        cam.lookAt(state.pos.x, state.pos.y + 1.5, state.pos.z);
        shakeCam(0.18);
        if (Math.random() < dt * 0.8) G.audio.play('engine_sputter', { position: state.pos, volume: 0.6 });
      };
      this.sub(AIRCRAFT_REG, 'Mayday, mayday, mayday. November Four Seven Two Sierra Romeo. Engine fire, no rudder, going down west of Tahiti. Squawking seven-seven-hundred. One soul on board.', 7);
      this.wait(3).then(() => G.weather.strike(state.pos, 400));
      await this.wait(Math.max(0, 27 - this.t));
      this.sub(AIRCRAFT_REG, 'Brace, brace, brace—', 2);
      await this.wait(Math.max(0, FLIGHT_T - 2.4 - this.t));
    }
    if (!this.skipped) {
      // ---- E. impact, seen from the beach
      const camP = new THREE.Vector3(-12, heightAt(-12, 572) + 1.7, 572);
      this.shot = (dt) => {
        placePlane(dt);
        cam.position.copy(camP);
        cam.lookAt(state.pos.x, Math.max(1, state.pos.y * 0.6), state.pos.z);
        shakeCam(0.05);
      };
      await this.wait(Math.max(0, FLIGHT_T - this.t));
      if (!this.skipped) {
        G.fx.bigSplash(_v.set(PLANE_HOME.x, 0, PLANE_HOME.z));
        G.fx.explosion(_v.set(PLANE_HOME.x, 1, PLANE_HOME.z), 1.2);
        G.audio.play('splash_big', { volume: 1 });
        G.audio.play('metal_tear', { volume: 0.9 });
        G.post.u.uFlash.value = 0.6;
        await this.wait(0.35);
      }
    }
    // ---- cleanup of the storm
    this.shot = null;
    engineLoop.stop?.(); windLoop.stop?.();
    if (fire) G.fx.removeEmitter(fire);
    if (smoke) G.fx.removeEmitter(smoke);
    for (const d of this.debris) d.obj.parent?.remove(d.obj);
    this.debris = [];
    G.scene.remove(plane); this.plane = null;
    await ui.fade(1, this.skipped ? 0.2 : 0.15);
    G.audio.setMusic('none');
    G.audio.setAmbience({ storm: 0, rain: 0, wind: 0.3, ocean: 0.8, night: 0 });
    // ---- black: hours pass
    if (!this.skipped) {
      G.audio.play('heartbeat', { volume: 0.6 });
      await this.wait(1.5);
      G.audio.play('heartbeat', { volume: 0.5 });
      await this.race(ui.titleCard([ISLAND_NAME.toUpperCase(), ISLAND_COORDS, 'SEVEN HOURS LATER'], 4.5));
    }
    // ---- dawn: waking on the beach
    G.weather.setTarget({ cloudCover: 0.3, storm: 0, rain: 0, overcast: 0.1, wind: 0.6 }, true);
    G.weather.locked = false;
    G.hour = 7.2;
    G.plane.root.visible = true;
    G.plane.placeWreck();
    const P = G.player;
    const toWreck = Math.atan2(-(PLANE_HOME.x - WAKE.x), -(PLANE_HOME.z - WAKE.z));
    P.spawn(WAKE.x, WAKE.z, toWreck + 0.9);
    const ground = heightAt(WAKE.x, WAKE.z);
    if (!this.skipped) {
      this.t = 0;
      G.post.u.uBlur.value = 1;
      G.audio.play('gasp', { volume: 0.8 });
      G.audio.play('wave_crash', { volume: 0.5 });
      this.shot = (dt) => {
        const k = smoothstep(0, 7.5, this.t);
        const rise = smoothstep(3.5, 7.5, this.t);
        cam.position.set(WAKE.x, ground + 0.25 + rise * 1.4, WAKE.z);
        cam.rotation.set(1.25 * (1 - k) + 0.05 * Math.sin(this.t * 0.7) * (1 - rise), toWreck + 0.9 * (1 - rise), 0.35 * (1 - k), 'YXZ');
        G.post.u.uBlur.value = Math.max(0, 1 - this.t / 6);
      };
      ui.fade(0, 3);
      await this.wait(2.2);
      this.sub('You', 'Still alive. The plane… where is the plane?', 4);
      await this.wait(5.6);
    }
    this.shot = null;
    G.post.u.uBlur.value = 0;
    P.yaw = toWreck; P.pitch = -0.05;
    ui.letterbox(false, 0.6);
    if (this.skipped) await ui.fade(0, 0.8);
    G.cinematic = false;
    this.active = null;
    this.skipped = false;
  }

  // ============================================================ ENDING
  async playEnding() {
    const G = this.G, ui = G.ui, pl = G.plane;
    this.active = 'ending'; this.t = 0; this.skipped = false; this.waiters = [];
    this.skipP = new Promise((r) => { this._skipRes = r; });
    G.cinematic = true;
    ui.flightHUD(null);
    ui.letterbox(true, 1.2);
    G.audio.setMusic('victory');
    const start = pl.pos.clone();
    const head = pl.heading;
    let orbit = 0;
    const cam = G.camera;
    this.shot = (dt) => {
      // autopilot: wings level, gentle climb
      pl.throttle = damp(pl.throttle, 0.8, 1, dt);
      pl.bank = damp(pl.bank, 0, 1.2, dt);
      pl.pitch = damp(pl.pitch, 0.09, 1, dt);
      pl.heading = damp(pl.heading, head, 0.5, dt);
      pl.speed = damp(pl.speed, 55, 0.5, dt);
      pl.forwardDir(_v);
      pl.pos.addScaledVector(_v, pl.speed * dt);
      pl.applyTransform(dt);
      pl.engineLoop?.setPosition?.(pl.pos);
      orbit += dt * 0.12;
      const d = 22 + this.t * 2.2;
      cam.position.set(pl.pos.x - Math.sin(head + 0.6 + orbit) * d, pl.pos.y + 4 + this.t * 0.5, pl.pos.z + Math.cos(head + 0.6 + orbit) * d);
      cam.up.set(0, 1, 0);
      cam.lookAt(pl.pos.x, pl.pos.y + 1, pl.pos.z);
    };
    this.sub('Faa\'a Control', `November Four Seven Two Sierra Romeo, Faa'a Control. Radar contact. We had you listed as missing. Say souls on board.`, 6);
    await this.wait(6.5);
    this.sub('You', 'One. Just me. Tell them I\'m coming home.', 4.5);
    await this.wait(5);
    await ui.titleCard([GAME_TITLE], 4.5);
    await this.wait(0.5);
    await ui.fade(1, 2);
    this.shot = null;
    pl.stopEngine();
    void start;
    G.cinematic = false;
    this.active = null;
  }
}
