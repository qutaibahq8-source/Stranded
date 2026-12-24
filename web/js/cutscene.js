// In-engine cinematics: the flight, the storm and the crash that open the game, and the escape that ends it.
// Everything runs on game time in the live world, so the same sky, weather, water and effects render it. Each scene
// ("beat") is cut to the length of the lines spoken in it (voice.js).
import * as THREE from 'three';
import { cloneAsset, cloneAssetUnique } from './assets.js';
import { dressPlane } from './planeskin.js';
import { AIRCRAFT_REG, ISLAND_NAME, ISLAND_COORDS, GAME_TITLE, WORLD } from './data.js';
import { heightAt } from './world/heightfield.js';
import { navLights } from './world/life.js';
import { CharacterRig, SMUGGLER_MODELS, BOSS_MODEL, SHIRT_TINTS, PANTS_TINTS, charactersReady } from './characters.js';
import { PLANE_HOME } from './plane.js';
import { makeDrawing } from './story.js';
import { fitPanel } from './cockpit.js';
import { damp, clamp, smoothstep, lerp } from './util/noise.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion();
const Y_FLIP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const rnd = (a, b) => a + Math.random() * (b - a);

// Storm flight path: in from the open ocean to the south, struck, then a falling spiral into the lagoon.
const PATH = new THREE.CatmullRomCurve3([
  [-320, 270, 2250], [-220, 262, 1750], [-140, 255, 1350], [-70, 240, 1080],
  [60, 200, 960], [210, 150, 860], [275, 100, 730], [220, 60, 625], [130, 24, 618], [PLANE_HOME.x, 0.4, PLANE_HOME.z],
].map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal');
const FLIGHT_T = 31;       // seconds along the path from first frame to impact
const STRIKE_T = 15.2;     // where on the path the lightning finds the plane
// Hours earlier: level flight into the sunset, far out over open water.
const CALM = { from: V(900, 96, 5200), dir: V(-1, 0, 0.12).normalize(), speed: 58, hour: 17.62 };

export const WAKE = { x: 20, z: 560 };

// Rain running back over the cockpit glass: drops that wander and streak, bright where lightning catches them.
function rainGlass() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uFlash: { value: 0 }, uAmount: { value: 1 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vP; uniform float uTime, uFlash, uAmount;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float drops(vec2 uv, float sc, float sp){
        vec2 g = uv * vec2(sc, sc * 0.22); float col = floor(g.x); g.y -= uTime * sp * (0.5 + h(vec2(col, 3.0))) ;
        vec2 id = vec2(col, floor(g.y)), f = fract(g) - 0.5; float r = h(id);
        f.x += sin(uv.y * 21.0 + r * 6.3) * 0.16;
        float head = smoothstep(0.24, 0.05, length(f * vec2(1.0, 0.3 * sc / 14.0) - vec2((r - 0.5) * 0.4, 0.0)));
        float tail = smoothstep(0.13, 0.0, abs(f.x - (r - 0.5) * 0.4)) * smoothstep(-0.5, 0.35, f.y) * 0.35;
        return (head + tail) * step(r, 0.62);
      }
      void main(){
        vec2 uv = vec2(vP.x, vP.y - vP.z * 0.55);
        float d = (drops(uv, 26.0, 1.1) + drops(uv + 7.7, 44.0, 0.7) * 0.7) * uAmount;
        gl_FragColor = vec4(vec3(0.05, 0.06, 0.08) + uFlash * vec3(0.10, 0.11, 0.14), clamp(d * (0.34 + uFlash * 0.5), 0.0, 0.8) + 0.03);
        #include <colorspace_fragment>
      }`,
  });
}

// The visible cone of a torch beam
function beamMesh(len = 16, r = 1.7) {
  const g = new THREE.CylinderGeometry(0.04, r, len, 24, 1, true); g.translate(0, -len / 2, 0); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uI: { value: 1 } },
    vertexShader: 'varying float vD; varying vec3 vN, vE; void main(){ vD = position.z; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vE = -mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `varying float vD; varying vec3 vN, vE; uniform float uI; void main(){ float f = pow(abs(dot(normalize(vN), normalize(vE))), 1.6); gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * uI * f * pow(1.0 - vD / ${len.toFixed(1)}, 2.0) * 0.5, 1.0);
      #include <colorspace_fragment>
    }`,
  }));
  m.frustumCulled = false; m.renderOrder = 6;
  return m;
}

export class Cutscene {
  constructor(G) {
    this.G = G;
    this.active = null;   // 'intro' | 'ending'
    this.t = 0;
    this.waiters = [];
    this.skipped = false;
    this.debris = [];
    this.underwater = null; // water colour while a shot is under the surface
    this.beatName = '';
    this.only = null;       // test hook: play only these beats
  }

  // ------------------------------------------------------------ timing helpers
  begin(kind) {
    this.active = kind; this.t = 0; this.skipped = false; this.waiters = []; this.idle = null;
    this.skipP = new Promise((r) => { this._skipRes = r; });
  }
  wait(sec) {
    if (this.skipped || !(sec > 0)) return Promise.resolve();
    return new Promise((res) => this.waiters.push({ at: this.t + sec, res }));
  }
  // resolves early when the player skips
  race(p) { return this.skipped ? Promise.resolve() : Promise.race([p, this.skipP]); }
  skip() {
    if (!this.active || this.skipped) return;
    this.skipped = true;
    this.G.voice.silence();
    this._skipRes?.();
    for (const w of this.waiters) w.res();
    this.waiters = [];
  }
  async beat(name, fn) {
    if (this.skipped || (this.only && !this.only.includes(name))) return;
    this.beatName = name;
    await fn();
  }
  // a cut: new framing from the next frame on
  cut(fov, shot) {
    const G = this.G, cam = G.camera;
    this.shotT = 0; this.shot = shot;
    if (fov && cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.up.set(0, 1, 0);
    if (G.clouds) G.clouds.hasHistory = false;
    G.sky.firstExposure = true;   // the eye is already adapted to the new view
  }
  later(sec, fn) { this.wait(sec).then(() => { if (!this.skipped) fn(); }); }
  // speak a line after `delay`; returns when it ends, in seconds from now
  line(id, delay = 0, o) { this.later(delay, () => this.G.voice.line(id, o)); return delay + this.G.voice.seconds(id); }

  update(dt) {
    if (!this.active) { this.idle?.(dt); return; }
    this.t += dt; this.shotT += dt;
    for (let i = this.waiters.length - 1; i >= 0; i--) if (this.t >= this.waiters[i].at) { this.waiters[i].res(); this.waiters.splice(i, 1); }
    if (this.shot) this.shot(dt, this.shotT);
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vel.y -= 9.8 * dt;
      d.obj.position.addScaledVector(d.vel, dt);
      d.obj.rotation.x += d.spin.x * dt; d.obj.rotation.y += d.spin.y * dt; d.obj.rotation.z += d.spin.z * dt;
      if (d.life <= 0 || d.obj.position.y < -2) { if (d.obj.position.y < 1 && d.life > 0) this.G.fx.splash(d.obj.position, 1.2); d.obj.parent?.remove(d.obj); this.debris.splice(i, 1); }
    }
  }
  shake(amt) {
    const cam = this.G.camera, t = this.t * 9;
    // layered slow and fast movement reads as a hand-held camera; pure noise reads as a glitch
    cam.position.x += (Math.sin(t * 1.3) * 0.5 + Math.sin(t * 3.1 + 1) * 0.3 + (Math.random() - 0.5) * 0.4) * amt;
    cam.position.y += (Math.sin(t * 1.7 + 2) * 0.5 + Math.sin(t * 2.7) * 0.3 + (Math.random() - 0.5) * 0.4) * amt;
    cam.rotation.z += (Math.sin(t * 0.9) * 0.6 + (Math.random() - 0.5) * 0.4) * amt * 0.1;
  }

  // ------------------------------------------------------------ the cinematic aircraft (all parts still attached)
  makePlane() {
    const G = this.G;
    const plane = cloneAssetUnique('plane') || G.plane.model.clone(true);
    dressPlane(plane, 0.22);   // before the storm: clean, only lightly used
    const glass = [];
    plane.traverse((o) => {
      o.visible = true;
      if (!o.isMesh) return;
      o.castShadow = true;
      if (o.name === 'cockpit_glass' || o.material?.name === 'cockpit_glass') glass.push(o);
      // night cockpit: backlit instruments and a dim red panel flood, so the cockpit isn't a flat silhouette
      if (o.material && !Array.isArray(o.material) && o.material.name === 'gauge_face') { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0.9, 0.62, 0.36); o.material.emissiveIntensity = 0.09; }
    });
    plane.rotation.order = 'YXZ';
    G.scene.add(plane);
    const cockpit = plane.getObjectByName('cockpit_cam');
    const flood = new THREE.PointLight(0xff6a48, 0.55, 1.15, 1.6);   // reaches the panel but not the nose beyond the glass
    const drawing = makeDrawing(0.17), panel = fitPanel(plane);
    if (cockpit) { flood.position.set(-0.33, -0.2, 0.42); cockpit.add(flood); this.tapeDrawing(drawing, cockpit); }
    // the engine fire's light on the wings and floats
    const blaze = new THREE.PointLight(0xff7a2a, 0, 34, 1.7); blaze.position.set(0, 3.5, 4.9); plane.add(blaze);
    const glow = navLights([{ p: [0, 2.9, 4.9], c: [0.5, 0.17, 0.035] }]); glow.material.uniforms.uPx.value = 60; plane.add(glow);
    // rain on the glass, over the glass itself
    const rain = rainGlass(); rain.visible = false;
    for (const g of glass) { const m = new THREE.Mesh(g.geometry, rain); m.renderOrder = 5; m.castShadow = false; g.add(m); }
    // navigation lights and the strobe
    const nav = navLights([{ p: [7.32, 3.68, 2.45], c: [3.4, 0.14, 0.1] }, { p: [-7.32, 3.68, 2.45], c: [0.14, 3.0, 0.6] }, { p: [0, 4.4, -4.0], c: [3.0, 2.9, 2.6] }]);
    nav.material.uniforms.uPx.value = 9; plane.add(nav);
    const strobe = navLights([{ p: [0, 4.18, -3.4], c: [7, 1.0, 0.5] }]);
    strobe.material.uniforms.uPx.value = 16; plane.add(strobe);
    const prop = plane.getObjectByName('part_propeller');
    return { obj: plane, cockpit, flood, blaze, glow, drawing, panel, rain, nav, strobe, prop, propRot: prop ? prop.rotation.z : 0, propSpin: 42, night: 0 };
  }
  // propped on the coaming against the windscreen, just right of the pilot's eye line
  tapeDrawing(d, cockpit) { d.position.set(-0.43, -0.005, 0.745); d.rotation.set(0.2, Math.PI + 0.42, -0.04); cockpit.add(d); }

  spin(A, dt) {
    A.propA = (A.propA || 0) + dt * A.propSpin;
    if (A.prop) A.prop.rotation.z = A.propRot + A.propA;
    A.rain.uniforms.uTime.value += dt; A.rain.uniforms.uFlash.value = Math.min(1, this.G.sky.lightning || 0);
    A.glow.material.uniforms.uOn.value = A.burning ? rnd(0.55, 1) : 0;
    if (A.burning) A.blaze.intensity = 13 * (0.75 + 0.25 * Math.sin(this.t * 23) + rnd(-0.2, 0.2));
    A.drawing.material.color.setScalar(lerp(1, 0.42, A.night));   // under the red flood paper would glow
    A.nav.material.uniforms.uOn.value = A.night * 0.3;
    A.strobe.material.uniforms.uOn.value = A.night * 0.35 * ((this.t % 1.15) < 0.09 ? 1 : 0);
  }

  // ------------------------------------------------------------ people
  makeRig(i, boss, weapon) {
    if (!charactersReady()) return null;
    const r = new CharacterRig(boss ? BOSS_MODEL : SMUGGLER_MODELS[i % SMUGGLER_MODELS.length], { weapon, scale: boss ? 1.08 : 1, shirt: boss ? null : SHIRT_TINTS[(i * 3 + 1) % SHIRT_TINTS.length], pants: boss ? null : PANTS_TINTS[i % PANTS_TINTS.length] });
    if (!r.ok) return null;
    r.root.visible = false;
    this.G.scene.add(r.root);
    return r;
  }
  pose(r, dt, x, y, z, yaw, o = {}) {
    if (!r) return;
    r.root.visible = true;
    r.root.position.set(x, y, z);
    r.update(dt, { yaw, raise: o.raise || 0, aimYaw: o.aimYaw ?? yaw, aimPitch: o.aimPitch || 0, headYaw: o.headYaw || 0, dist: 5, inView: true });
  }

  // ============================================================ INTRO
  async playIntro() {
    const G = this.G, ui = G.ui, cam = G.camera, W = G.weather;
    this.begin('intro');
    G.cinematic = true;
    ui.showScreen('none');
    ui.letterbox(true, 0);
    await ui.fade(1, 0);
    W.locked = true;
    G.plane.root.visible = false;
    G.audio.setMusic('none');
    G.audio.setAmbience({ storm: 0, rain: 0, wind: 0.2, ocean: 0.35, jungle: 0, night: 0, underwater: 0, cave: 0 });

    G.voice.prepare(['in_route', 'in_friday', 'in_clear', 'in_cell', 'in_call', 'in_ctl', 'in_hit', 'in_mayday', 'in_land', 'in_hold', 'in_brace', 'in_quiet', 'in_rook1', 'in_guard', 'in_rook2', 'in_wake']);
    // everything the scenes need is made up front, under black, so no cut waits for it
    const A = this.makePlane(), plane = A.obj;
    const stage = new THREE.Group(); G.scene.add(stage);
    const lantern = new THREE.PointLight(0xffa050, 0, 26, 1.6), torch = new THREE.PointLight(0x9fc4ff, 0, 22, 1.8);
    const beam = new THREE.SpotLight(0xffe6b8, 0, 60, 0.2, 0.5, 1.4), cone = beamMesh();
    cone.visible = false;
    stage.add(lantern, torch, beam, beam.target, cone);
    const crew = [this.makeRig(0, true, 'rifle'), this.makeRig(0, false, 'pistol'), this.makeRig(1, false, 'rifle'), this.makeRig(2, false, 'pistol')];
    const sheet = makeDrawing(0.34); sheet.visible = false; stage.add(sheet);
    const crab = cloneAsset('crab'); if (crab) { crab.visible = false; stage.add(crab); }
    const skiff = cloneAsset('speedboat'); if (skiff) { skiff.visible = false; stage.add(skiff); }
    const loops = [G.audio.startLoop('engine', { position: PATH.points[0], volume: 1, rpm: 0.8, throttle: 0.7 }), G.audio.startLoop('wind_cockpit', { volume: 0.35 })];
    const [engineLoop, windLoop] = loops;
    let fire = null, smoke = null, struck = false, wobble = 0;
    const S = { pos: V(0, 0, 0), fwd: V(0, 0, -1), bank: 0, heading: 0, pitch: 0 };
    const fly = { t: 0, rate: 1, out: 5200 };   // place on the storm path, how fast the plane moves along it, and how far out to sea it is

    // plane kinematics along the storm path; shared by every shot of it
    const place = (dt) => {
      fly.t += dt * fly.rate;
      const u = clamp(fly.t / FLIGHT_T, 0, 1);
      PATH.getPointAt(u, S.pos); PATH.getTangentAt(u, S.fwd); S.pos.z += fly.out;
      const ahead = PATH.getTangentAt(Math.min(1, u + 0.02), _v2);
      const turn = Math.atan2(S.fwd.x * ahead.z - S.fwd.z * ahead.x, S.fwd.x * ahead.x + S.fwd.z * ahead.z);
      wobble += dt;
      const turb = (Math.sin(wobble * 2.3) * 0.08 + Math.sin(wobble * 5.1) * 0.04) * (struck ? 2.2 : 1);
      S.bank = damp(S.bank, clamp(-turn * 18, -1.1, 1.1) + turb + (struck ? 0.25 * Math.sin(wobble * 0.9) : 0), 2.5, dt);
      S.pos.y += Math.sin(wobble * 1.9) * (struck ? 0.5 : 0.9);
      setPlane(Math.asin(clamp(S.fwd.y, -1, 1)) + Math.sin(wobble * 3.7) * 0.03, dt);
    };
    // and in the evening before it
    let calmT = 0;
    const cruise = (dt) => {
      calmT += dt;
      S.fwd.copy(CALM.dir); S.pos.copy(CALM.from).addScaledVector(CALM.dir, calmT * CALM.speed);
      S.pos.y += Math.sin(calmT * 0.7) * 0.5; S.bank = Math.sin(calmT * 0.53) * 0.035;
      setPlane(0.02 + Math.sin(calmT * 0.7 + 1) * 0.008, dt);
    };
    const setPlane = (pitch, dt) => {
      S.heading = Math.atan2(S.fwd.x, -S.fwd.z); S.pitch = pitch;
      plane.position.copy(S.pos); plane.rotation.set(-pitch, Math.PI - S.heading, S.bank);
      this.spin(A, dt);
      A.panel.set({ airspeed: struck ? 150 : 112, altitude: S.pos.y * (struck ? 3.28 : 7.4), heading: S.heading, bank: S.bank, pitch, rpm: struck ? 9 + Math.sin(this.t * 9) * 3 : 21, climb: S.fwd.y * 11000, hours: G.hour, oilT: struck ? 118 : 78, oilP: struck ? 6 : 82 });
      A.panel.glow(A.night);
      engineLoop.setPosition?.(S.pos);
      plane.updateMatrixWorld(true);
    };
    // camera fixed to the airframe: `at` and `to` in the plane's own coordinates (nose +z, left wing +x)
    const mount = (at, to) => { cam.position.copy(_v.set(...at).applyMatrix4(plane.matrixWorld)); cam.up.set(0, 1, 0).applyQuaternion(plane.quaternion); cam.lookAt(_v.set(...to).applyMatrix4(plane.matrixWorld)); };
    const seat = (pitch = -0.02, yaw = 0) => {
      if (A.cockpit) A.cockpit.getWorldPosition(cam.position); else cam.position.copy(S.pos).add(_v.set(0, 3, 0));
      plane.getWorldQuaternion(_q); cam.quaternion.copy(_q).multiply(Y_FLIP); cam.rotateY(yaw); cam.rotateX(pitch);
    };

    // lightning where the camera is looking, `d` metres off
    const near = (d, off = rnd(-0.38, 0.38)) => { cam.getWorldDirection(_v); W.strike(cam.position, d, Math.atan2(_v.z, _v.x) + off); };

    // ---------------------------------------------------------------- 1. sunset, five hours before
    const sunset = () => {
      G.hour = CALM.hour; A.night = 0.3; A.rain.visible = false; A.propSpin = 42; A.flood.intensity = 0; CALM.from.y = 96;
      W.setTarget({ cloudCover: 0.42, storm: 0, rain: 0, overcast: 0, wind: 0.5 }, true);
    };
    await this.beat('sunset', async () => {
      sunset();
      G.audio.setMusic('menu');
      this.race(ui.titleCard(['South Pacific Ocean', `Flight ${AIRCRAFT_REG} · Papeete to Rarotonga`, '17:38 local'], 5.5, { low: true }));
      // out of the top of the frame, over the swell, into the sun
      const p0 = CALM.from.clone().addScaledVector(CALM.dir, 1.5 * CALM.speed);
      this.cut(38, (dt, t) => {
        cruise(dt);
        cam.position.set(p0.x, 5 + t * 0.6, p0.z + 9);
        const k = smoothstep(0.9, 4.5, t);
        cam.lookAt(p0.x - 100, lerp(40, 17, k) + 5, p0.z - 7 * k);
        this.shake(0.02);
      });
      CALM.from.y = 38;
      ui.fade(0, 1.6);
      const end = this.line('in_route', 1.6);
      await this.wait(4.7);
      // off the quarter, the sun ahead and the sea a long way down
      CALM.from.y = 96;
      this.cut(40, (dt, t) => { cruise(dt); mount([8.8 - t * 0.2, 3.0 + t * 0.05, -6.6 + t * 0.4], [-0.6, 2.6, 3.6]); this.shake(0.012); });
      await this.wait(end - 4.7 + 0.4);
    });
    await this.beat('drawing', async () => {
      if (this.only) { sunset(); ui.fade(0, 0.4); }
      // the drawing on the coaming, the sun coming through it
      this.cut(27, (dt, t) => { cruise(dt); mount([0.2 - t * 0.014, 3.07, 2.5 + t * 0.03], [-0.09, 3.0, 3.13]); this.shake(0.0014); });
      await this.wait(this.line('in_friday', 0.3) + 0.35);
      // up from the panel to the horizon
      this.cut(52, (dt, t) => { cruise(dt); seat(0.02 + 0.03 * smoothstep(0, 3, t), 0.1 * (1 - smoothstep(0, 3, t))); this.shake(0.003); });
      await this.wait(this.line('in_clear', 0.5) + 0.7);
    });

    // ---------------------------------------------------------------- 2. the storm
    const storm = () => {
      G.hour = 23.78; A.night = 1; A.rain.visible = true; A.flood.intensity = 0.3; A.flood.color.setHex(0xff6a48);
      W.setTarget({ cloudCover: 1, storm: 1, rain: 1, overcast: 1, wind: 2 }, true);
      G.audio.setMusic('storm');
      G.audio.setAmbience({ storm: 1, rain: 1, wind: 1, ocean: 0.5, jungle: 0, night: 1, underwater: 0, cave: 0 });
      windLoop.setVolume?.(0.7); engineLoop.setParam?.('throttle', 0.85);
    };
    await this.beat('storm', async () => {
      ui.fade(1, 0); storm();
      G.audio.play('thunder', { volume: 0.9 });
      this.race(ui.titleCard(['23:44 local', '240 nautical miles from anywhere'], 5, { low: true }));
      fly.t = 0.6; fly.rate = 1;
      this.cut(42, (dt, t) => {   // alongside, in the rain
        place(dt);
        _v.set(Math.cos(S.heading), 0, Math.sin(S.heading));
        const back = 13 - t * 2.2;
        cam.position.set(S.pos.x + _v.x * 24 - S.fwd.x * back, S.pos.y + 3.4 - t * 0.35, S.pos.z + _v.z * 24 - S.fwd.z * back);
        cam.lookAt(S.pos.x + S.fwd.x * 3, S.pos.y + 2.4, S.pos.z + S.fwd.z * 3);
        this.shake(0.1);
      });
      ui.fade(0, 0.7);
      this.later(0.5, () => near(700));
      this.later(3.6, () => near(420));
      await this.wait(4.2);
      this.cut(46, (dt, t) => {   // over the wing, the cloud wall ahead
        place(dt); mount([6.4, 5.2 + t * 0.1, -3.4], [0.4, 2.8, 9]); this.shake(0.05);
      });
      this.later(0.9, () => near(900));
      await this.wait(Math.max(3.1, this.line('in_cell', 1.3) + 0.6));
    });
    await this.beat('call', async () => {
      if (this.only) { storm(); fly.t = 7.5; ui.fade(0, 0.4); }
      fly.rate = 0.42;
      this.cut(58, (dt, t) => { place(dt); seat(0.03 - 0.05 * smoothstep(3, 6, t), 0.05 * Math.sin(t * 0.8)); this.shake(0.02); });
      const end = this.line('in_call', 0.4);
      this.later(2.6, () => near(650));
      this.later(6.4, () => near(380));
      await this.wait(end + 0.35);
      // the radio answers in pieces, across the shaking dials
      this.cut(32, (dt, t) => { place(dt); mount([0.3 - t * 0.02, 2.9, 2.5], [0.13 - t * 0.03, 2.79, 3.2]); A.drawing.rotation.z = -0.04 + Math.sin(t * 31) * 0.02 + Math.sin(t * 13) * 0.02; this.shake(0.012); });
      this.later(1.7, () => near(300));
      await this.wait(this.line('in_ctl', 0.25) + 0.2);
    });
    const strike = () => {
      struck = A.burning = true; fly.t = Math.max(fly.t, STRIKE_T);
      W.strike(S.pos, 0);
      G.sky.flash(2); G.post.u.uFlash.value = 1;
      G.audio.play('thunder', { volume: 1 });
      G.audio.play('explosion', { position: S.pos, volume: 0.8 });
      G.audio.play('metal_tear', { position: S.pos });
      engineLoop.setParam?.('rpm', 0.4); engineLoop.setPitch?.(0.7); A.propSpin = 18;
      fire = G.fx.addEmitter('fire', V(0, 0, 0), { follow: plane, offset: V(0, 2.6, 4.2), rate: 1 });
      smoke = G.fx.addEmitter('engineSmoke', V(0, 0, 0), { follow: plane, offset: V(0, 2.9, 3.6), rate: 1 });
      // sparks down the airframe, and the rudder and left aileron tear away
      for (let i = 0; i < 90; i++) { const z = rnd(-4, 5); _v.set(rnd(-0.8, 0.8), rnd(2, 3.8), z).applyMatrix4(plane.matrixWorld); G.fx.add.emit({ x: _v.x, y: _v.y, z: _v.z, vx: S.fwd.x * 40 + rnd(-9, 9), vy: rnd(-3, 9), vz: S.fwd.z * 40 + rnd(-9, 9), life: rnd(0.4, 1.3), size0: 0.1, size1: 0.03, c0: [4, 2.6, 1.1], c1: [1.4, 0.4, 0.05], gravity: 9 }); }
      const vel = S.fwd.clone().multiplyScalar(40);
      for (const [name, kick] of [['part_rudder', [2, 6, -4]], ['part_aileron_l', [9, 4, 0]]]) {
        const n = plane.getObjectByName(name);
        if (!n) continue;
        G.scene.attach(n);
        this.debris.push({ obj: n, vel: vel.clone().add(_v.set(...kick)), spin: V(Math.random() * 8, Math.random() * 6, Math.random() * 8), life: 9 });
      }
    };
    await this.beat('strike', async () => {
      if (this.only) { storm(); ui.fade(0, 0.4); }
      fly.t = STRIKE_T - 1.9; fly.rate = 1;
      this.cut(46, (dt, t) => {
        place(dt);
        cam.position.set(S.pos.x - S.fwd.x * 18 + 3, S.pos.y + 4 + (struck ? 1.5 : 0), S.pos.z - S.fwd.z * 18);
        cam.lookAt(S.pos.x + S.fwd.x * 6, S.pos.y + 2.2, S.pos.z + S.fwd.z * 6);
        this.shake(struck ? 0.5 * Math.max(0, 1.6 - (t - 1.9)) + 0.1 : 0.1);
      });
      await this.wait(1.9);
      if (this.skipped) return;
      strike();
      await this.wait(1.7);
      // inside: the panel light pulses, the horn sounds, the nose is going down
      fly.rate = 0.55; let horn = 0;
      this.cut(62, (dt, t) => {
        place(dt); seat(-0.06, 0.12 * Math.sin(t * 2.3)); cam.rotateZ(0.12 * Math.sin(t * 1.7)); this.shake(0.05);
        A.flood.intensity = 0.1 + 0.42 * Math.max(0, Math.sin(t * 13)); A.flood.color.setHex(0xff2a16);
        if ((horn -= dt) < 0) { horn = 0.48; G.audio.play('stall_horn', { volume: 0.8 }); }
      });
      await this.wait(this.line('in_hit', 0.15) + 0.35);
    });
    await this.beat('mayday', async () => {
      if (this.only) { storm(); ui.fade(0, 0.4); if (!struck) { fly.t = STRIKE_T; place(0); strike(); } }
      fly.t = 17.4; fly.rate = 0.62;
      let orbit = 0;
      this.cut(50, (dt, t) => {
        place(dt); orbit += dt * 0.16;
        const back = 27 - t * 0.7;
        cam.position.set(S.pos.x - S.fwd.x * back - 11 * Math.cos(orbit), S.pos.y + 7 - t * 0.5, S.pos.z - S.fwd.z * back + 11 * Math.sin(orbit));
        cam.position.y = Math.max(cam.position.y, heightAt(cam.position.x, cam.position.z) + 3, 3);
        cam.lookAt(S.pos.x, S.pos.y + 1.5, S.pos.z);
        this.shake(0.16);
        if (Math.random() < dt * 0.9) G.audio.play('engine_sputter', { position: S.pos, volume: 0.6 });
      });
      const end = this.line('in_mayday', 0.2);
      this.later(2.6, () => near(400));
      this.later(6.5, () => near(260));
      await this.wait(end + 0.15);
    });
    await this.beat('land', async () => {
      if (this.only) { storm(); struck = A.burning = true; ui.fade(0, 0.4); }
      // through the windscreen: black sea, then lightning, and a mountain where the chart has nothing
      fly.t = 21.2; fly.rate = 0.3; fly.out = 0;
      this.cut(60, (dt, t) => {
        place(dt); seat(0.02, 0.05 * Math.sin(t * 1.3)); cam.rotateZ(0.08 * Math.sin(t * 1.1)); this.shake(0.035);
        A.flood.intensity = 0.1 + 0.36 * Math.max(0, Math.sin(this.t * 13)); A.flood.color.setHex(0xff2a16);
      });
      this.later(0.7, () => near(800, -0.15));
      const seen = this.line('in_land', 0.95) + 0.5;
      await this.wait(1.35);
      // from behind: a burning plane, and the island standing up out of the sea in front of it
      W.setTarget({ storm: 0.55, rain: 0.6 }, true);   // the rain thins for a moment
      fly.t = 19.6; fly.rate = 0.42;
      const pk = WORLD.peak;
      this.cut(40, (dt, t) => {
        place(dt);
        _v.set(pk.x - S.pos.x, 0, pk.z - S.pos.z).normalize();   // toward the mountain
        const b = 36 - t * 1.6;
        cam.position.set(S.pos.x - _v.x * b - _v.z * 9, S.pos.y + 4 - t * 0.5, S.pos.z - _v.z * b + _v.x * 9);
        cam.lookAt(cam.position.x + _v.x * 100, cam.position.y + 4.5, cam.position.z + _v.z * 100);
        this.shake(0.12);
      });
      // bolts behind the summit cut its shape out of the sky
      for (const [s, k] of [[0.1, 260], [0.7, -330], [1.6, 120], [2.3, -160]]) this.later(s, () => { _v.set(pk.x - S.pos.x, 0, pk.z - S.pos.z).normalize(); W.strike(_v2.set(pk.x + _v.x * 420 - _v.z * k, 0, pk.z + _v.z * 420 + _v.x * k), 1); });
      await this.wait(seen - 1.35);
      // under the wing, over the wave tops
      W.setTarget({ storm: 1, rain: 1 }, true);
      fly.t = 25.0; fly.rate = 0.62;
      this.cut(54, (dt) => {
        place(dt); mount([3.0, 1.3, -4.6], [0.2, 1.7, 7]); this.shake(0.09);
        if (cam.position.y < 1) cam.position.y = 1;
        if (S.pos.y < 45 && Math.random() < dt * 9) G.fx.splash(_v.set(S.pos.x + rnd(-6, 6), 0, S.pos.z + rnd(-6, 6)), 0.8);
      });
      await this.wait(this.line('in_hold', 0.1) + 0.2);
    });
    await this.beat('impact', async () => {
      if (this.only) { storm(); struck = true; ui.fade(0, 0.4); }
      fly.t = Math.max(fly.t, FLIGHT_T - 3.2); fly.rate = 1; fly.out = 0;
      const camP = V(-12, heightAt(-12, 572) + 1.7, 572);
      this.cut(30, (dt) => { place(dt); cam.position.copy(camP); cam.lookAt(S.pos.x, Math.max(1, S.pos.y * 0.85), S.pos.z); this.shake(0.05); });
      this.line('in_brace', 1.3);
      await this.wait(Math.max(0, FLIGHT_T - fly.t));
      if (this.skipped) return;
      G.fx.bigSplash(_v.set(PLANE_HOME.x, 0, PLANE_HOME.z));
      G.fx.explosion(_v.set(PLANE_HOME.x, 1, PLANE_HOME.z), 1.2);
      G.audio.play('splash_big', { volume: 1 }); G.audio.play('metal_tear', { volume: 0.9 });
      G.post.u.uFlash.value = 0.6;
      await this.wait(0.55);
    });
    // ---------------------------------------------------------------- 3. under
    plane.visible = false; A.flood.intensity = 0; A.burning = false; A.blaze.intensity = 0;
    engineLoop.stop?.(); windLoop.stop?.();
    if (fire) G.fx.removeEmitter(fire);
    if (smoke) G.fx.removeEmitter(smoke);
    for (const d of this.debris) d.obj.parent?.remove(d.obj);
    this.debris = [];
    await this.beat('under', async () => {
      if (this.only) { G.hour = 23.8; W.setTarget({ cloudCover: 1, storm: 1, rain: 1, overcast: 1, wind: 2 }, true); }
      const water = this.underwater = V(0.006, 0.035, 0.055);
      G.audio.setMusic('none');
      G.audio.setAmbience({ storm: 0.6, rain: 0.3, wind: 0, ocean: 0.3, underwater: 1, night: 0 });
      G.audio.play('heartbeat', { volume: 0.9 });
      sheet.visible = true; sheet.material.emissive.set(0x9fc4d8); sheet.material.emissiveMap = sheet.material.map; sheet.material.emissiveIntensity = 0.05; sheet.material.needsUpdate = true;
      const c0 = V(72, -2.6, 806); let air = 0;
      this.cut(55, (dt, t) => {
        // sinking on your back, the storm a flicker on the ceiling
        cam.position.set(c0.x + Math.sin(t * 0.5) * 0.3, c0.y - t * 0.55, c0.z);
        cam.rotation.set(1.05 - 0.16 * t, 0.25 * Math.sin(t * 0.4), 0.3 * Math.sin(t * 0.5 + 0.4), 'YXZ');
        const f = Math.min(1, G.sky.lightning || 0);
        water.set(0.005 + f * 0.005, 0.03 + f * 0.05, 0.05 + f * 0.07);
        sheet.material.emissiveIntensity = 0.2 + f * 0.45;
        // the drawing drifts down past your hand
        cam.updateMatrixWorld();
        sheet.position.copy(_v.set(0.3 - t * 0.09, 0.34 - t * 0.15, -1.0 - t * 0.05)).applyMatrix4(cam.matrixWorld);
        sheet.quaternion.copy(cam.quaternion); sheet.rotateX(Math.sin(t * 1.1 + 0.6) * 0.55); sheet.rotateY(-0.35 + Math.sin(t * 0.7) * 0.5); sheet.rotateZ(0.3 + t * 0.16);
        for (air += dt * 26 * Math.max(0.25, 1 - t / 4); air > 1; air--) G.fx.add.emit({ x: cam.position.x + rnd(-1.2, 1.2), y: cam.position.y + rnd(-1.3, 0), z: cam.position.z + rnd(-2.6, -0.8), vx: rnd(-0.2, 0.2), vy: rnd(0.7, 1.7), vz: rnd(-0.2, 0.2), life: rnd(1, 2.4), size0: rnd(0.015, 0.05), size1: rnd(0.03, 0.09), c0: [0.12, 0.26, 0.32], c1: [0.02, 0.06, 0.08] });
      });
      ui.fade(0, 0.05);
      for (const s of [0.5, 1.5, 2.9]) this.later(s, () => near(260));
      this.later(1.3, () => G.audio.play('heartbeat', { volume: 0.7 }));
      this.later(2.7, () => G.audio.play('heartbeat', { volume: 0.5 }));
      const end = this.line('in_quiet', 0.9);
      await this.wait(end - 0.6);
      await this.race(ui.fade(1, 1.1));
      this.shot = null; sheet.visible = false;
    });
    this.underwater = null;

    // ---------------------------------------------------------------- 4. the thieves, in the small hours
    G.plane.root.visible = true; G.plane.placeWreck();
    await this.beat('raid', async () => {
      await ui.fade(1, 0);
      G.hour = 3.1;
      W.setTarget({ cloudCover: 0.35, storm: 0, rain: 0, overcast: 0.15, wind: 0.5 }, true);
      G.audio.setMusic('tension');
      G.audio.setAmbience({ storm: 0, rain: 0, wind: 0.25, ocean: 0.7, night: 1, underwater: 0 });
      // the boat lies across the nose; one man cuts, one keeps watch, Rook looks on
      const bx = PLANE_HOME.x + 8.3, bz = PLANE_HOME.z + 1.0, deck = 0.32;
      if (skiff) { skiff.visible = true; skiff.position.set(bx, 0, bz); skiff.rotation.y = 0.1; }
      const crewAt = (dt, t) => {
        const bob = Math.sin(this.t * 1.1) * 0.05;
        if (skiff) { skiff.position.y = bob; skiff.rotation.z = Math.sin(this.t * 0.9) * 0.02; }
        this.pose(crew[1], dt, bx - 0.62, deck + bob, bz - 0.9, -Math.PI / 2 - 0.1, { raise: 1, aimPitch: 0.16 + Math.sin(t * 1.4) * 0.03, aimYaw: -Math.PI / 2 - 0.06 + Math.sin(t * 0.8) * 0.04 });
        this.pose(crew[0], dt, bx + 0.25, deck + bob, bz + 0.9, -Math.PI / 2 - 0.35, { headYaw: Math.sin(t * 0.5) * 0.2 });
        this.pose(crew[2], dt, bx + 0.45, deck + bob, bz + 2.5, Math.PI + 0.35, { headYaw: 0.2 * Math.sin(t * 0.4) });
        lantern.position.set(bx + 0.75, deck + bob + 1.75, bz + 0.1); lantern.intensity = 3.2 * (1 + Math.sin(this.t * 17) * 0.05);
        // the cutting torch
        const on = Math.sin(t * 2.1) + Math.sin(t * 5.3) * 0.6 > -0.5;
        torch.position.set(bx - 2.1, 2.05 + bob, bz - 0.95); torch.intensity = on ? rnd(5, 11) : 0;
        if (on) {
          for (let i = 0; i < 4; i++) G.fx.add.emit({ x: torch.position.x, y: torch.position.y, z: torch.position.z, vx: rnd(0.2, 2.6), vy: rnd(-0.6, 2.8), vz: rnd(-1.8, 1.8), life: rnd(0.3, 0.9), size0: 0.05, size1: 0.02, c0: [5, 3.4, 1.6], c1: [1.6, 0.5, 0.06], gravity: 7 });
          G.fx.add.emit({ x: torch.position.x, y: torch.position.y, z: torch.position.z, life: 0.05, size0: rnd(0.3, 0.6), size1: 0.2, c0: [3, 4, 6] });
          if ((this.hiss = (this.hiss || 0) - dt) < 0) { this.hiss = 0.22; G.audio.play('cutting_torch', { position: torch.position, volume: 0.6 }); }
        }
      };
      this.cut(36, (dt, t) => {   // low on the lagoon, creeping in
        crewAt(dt, t);
        cam.position.set(bx + 13.5 - t * 0.45, 0.75, bz - 9.5 + t * 0.3); cam.lookAt(bx - 3.2, 1.9, bz - 0.2);
      });
      ui.fade(0, 1.6);
      let end = this.line('in_rook1', 1.2);
      await this.wait(end - 1.9);
      this.cut(38, (dt, t) => {   // Rook, his face in the torch light, and the man who asks
        crewAt(dt, t); torch.intensity *= 0.22; lantern.intensity *= 0.45;
        cam.position.set(bx - 1.75 + t * 0.03, 1.72, bz - 0.15 + t * 0.03); cam.lookAt(bx + 0.42, 1.9, bz + 1.35);
      });
      await this.wait(1.9 + 0.25);
      end = this.line('in_guard', 0);
      await this.wait(end + 0.35);
      for (const r of crew) if (r) r.root.visible = false;
      torch.intensity = 0;
      // you, face down in the sand, seeing it all through salt water
      const g = heightAt(WAKE.x, WAKE.z);
      G.post.u.uBlur.value = 0.6;
      const walk = [[33, 581], [26, 568.5], [23.3, 564.9]];
      this.cut(40, (dt, t) => {
        if (skiff) { skiff.position.y = Math.sin(this.t * 1.1) * 0.05; }
        lantern.position.set(bx + 0.5, 1.1, bz); torch.position.set(bx - 2.1, 2.05, bz - 0.95); torch.intensity = Math.sin(t * 7) > 0 ? rnd(6, 13) : 0;
        const k = clamp(t / 6.4, 0, 1), i = k < 0.62 ? 0 : 1, f = i ? (k - 0.62) / 0.38 : k / 0.62;
        const x = lerp(walk[i][0], walk[i + 1][0], f), z = lerp(walk[i][1], walk[i + 1][1], f), yaw = Math.atan2(WAKE.x - x, WAKE.z - z);
        const y = heightAt(x, z);
        this.pose(crew[3], dt, x, y, z, yaw, { raise: 0.8, aimPitch: -0.28, aimYaw: yaw + Math.sin(t * 1.5) * 0.5 * (1 - smoothstep(3.6, 5, t)) });
        this.pose(crew[0], dt, x + 1.6, heightAt(x + 1.6, z + 2.2), z + 2.2, yaw + 0.15, {});
        // his torch sweeps the sand and stops on you
        const sweep = yaw + Math.sin(t * 1.5) * 0.55 * (1 - smoothstep(3.6, 5, t));
        beam.position.set(x + Math.sin(yaw) * 0.45, y + 1.32, z + Math.cos(yaw) * 0.45);
        beam.target.position.set(x + Math.sin(sweep) * 7, g + 0.1, z + Math.cos(sweep) * 7);
        beam.intensity = 70; cone.material.uniforms.uI.value = 0.13; cone.visible = true; cone.position.copy(beam.position); cone.lookAt(beam.target.position);
        cam.position.set(WAKE.x, g + 0.17, WAKE.z);
        cam.lookAt(lerp(40, x, 0.7), g + 1.0, lerp(600, z, 0.7)); cam.rotateZ(0.42 + Math.sin(t * 0.6) * 0.04);
        G.post.u.uBlur.value = 0.55 - 0.3 * smoothstep(0, 2, t) + 0.5 * smoothstep(4.6, 6, t);
        G.post.u.uFlash.value = 0.55 * smoothstep(4.7, 6.1, t);
      });
      G.audio.play('heartbeat', { volume: 0.7 });
      for (let s = 0.4; s < 6; s += 0.62) this.later(s, () => G.audio.play('footstep_sand', { position: V(28, 0.5, 572), volume: 0.9 }));
      this.later(3, () => G.audio.play('heartbeat', { volume: 0.8 }));
      end = this.line('in_rook2', 0.8);
      await this.wait(Math.max(6.2, end + 0.4));
      await ui.fade(1, 0.12);
      G.audio.play('heartbeat', { volume: 0.6 });
    });
    for (const r of crew) r?.root.parent?.remove(r.root);
    if (skiff) skiff.visible = false;
    cone.visible = false;

    // ---------------------------------------------------------------- 5. morning
    await ui.fade(1, this.skipped ? 0.2 : 0);
    G.post.u.uBlur.value = 0;
    G.audio.setMusic('none');
    G.audio.setAmbience({ storm: 0, rain: 0, wind: 0.3, ocean: 0.8, night: 0, underwater: 0 });
    W.setTarget({ cloudCover: 0.3, storm: 0, rain: 0, overcast: 0.1, wind: 0.6 }, true);
    await this.beat('dawn', async () => {
      G.hour = 6.42;
      await this.race(ui.titleCard([ISLAND_NAME, ISLAND_COORDS, 'Seven hours later'], 4));
      if (this.skipped) return;
      G.audio.setMusic('explore');
      this.cut(52, (dt, t) => {   // in over the reef, past the wreck, and up to the mountain
        const k = smoothstep(0, 9, t);
        cam.position.set(lerp(210, 96, k), lerp(9, 34, k * k), lerp(860, 742, k));
        cam.lookAt(lerp(72, 40, k), lerp(4, 62, k), lerp(640, 200, k));
      });
      ui.fade(0, 1.6);
      await this.wait(2.6);
      this.race(ui.titleCard([GAME_TITLE], 5, { logo: true }));
      await this.wait(5.4);
      await this.race(ui.fade(1, 0.9));
    });
    const P = G.player;
    const toWreck = Math.atan2(-(PLANE_HOME.x - WAKE.x), -(PLANE_HOME.z - WAKE.z));
    G.hour = 7.2;
    P.spawn(WAKE.x, WAKE.z, toWreck + 0.9);
    const ground = heightAt(WAKE.x, WAKE.z);
    await this.beat('wake', async () => {
      G.audio.play('gasp', { volume: 0.8 }); G.audio.play('wave_crash', { volume: 0.5 });
      G.post.u.uBlur.value = 1;
      // a crab minds its own business a hand's width from your face
      const cd = V(-Math.sin(toWreck + 0.35), 0, -Math.cos(toWreck + 0.35)), cs = V(cd.z, 0, -cd.x);
      this.cut(60, (dt, t) => {
        const roll = smoothstep(3.4, 5.0, t), rise = smoothstep(5.2, 8.6, t);
        cam.position.set(WAKE.x, ground + 0.19 + roll * 0.1 + rise * 1.36, WAKE.z);
        const pitch = lerp(lerp(-0.03, 1.15, Math.sin(roll * Math.PI * 0.5) * (1 - rise)), -0.04, rise);
        cam.rotation.set(pitch + 0.03 * Math.sin(t * 0.9) * (1 - rise), toWreck + 0.35 * (1 - rise), 1.2 * (1 - smoothstep(3.4, 5.6, t)), 'YXZ');
        G.post.u.uBlur.value = Math.max(0, 1 - t / 2.6) + 0.5 * roll * (1 - rise);
        if (crab) {
          crab.visible = t < 5; const s = -0.75 + t * 0.3 + Math.sin(t * 5) * 0.015;
          crab.position.copy(_v.set(WAKE.x, 0, WAKE.z)).addScaledVector(cd, 1.05).addScaledVector(cs, -s);
          crab.position.y = heightAt(crab.position.x, crab.position.z) + Math.abs(Math.sin(t * 16)) * 0.006;
          crab.rotation.set(0, toWreck + 0.35, 0);
        }
      });
      ui.fade(0, 1.4).then(() => !this.skipped && ui.fade(0.75, 0.25)).then(() => !this.skipped && ui.fade(0, 0.5));   // a slow blink
      for (const s of [0.5, 1.1, 1.9]) this.later(s, () => G.audio.play('crab_click', { volume: 0.9 }));
      this.later(5.2, () => G.audio.play('gasp', { volume: 0.4, pitch: 0.85 }));
      this.line('in_wake', 5.6);
      await this.wait(9.3);
    });

    // ---- hand over to the player
    this.shot = null;
    G.scene.remove(plane); G.scene.remove(stage);
    for (const r of crew) r?.root.parent?.remove(r.root);
    if (fire) G.fx.removeEmitter(fire);
    if (smoke) G.fx.removeEmitter(smoke);
    for (const l of loops) l.stop?.();
    A.rain.dispose(); A.panel.dispose(); cone.geometry.dispose(); cone.material.dispose();
    G.audio.setMusic('none');
    G.audio.setAmbience({ storm: 0, rain: 0, wind: 0.3, ocean: 0.8, night: 0, underwater: 0 });
    this.underwater = null;
    W.locked = false;
    G.post.u.uBlur.value = 0; G.post.u.uFlash.value = 0;
    G.plane.root.visible = true;
    cam.up.set(0, 1, 0);
    P.yaw = toWreck; P.pitch = -0.05;
    ui.letterbox(false, 0.6);
    if (this.skipped) await ui.fade(0, 0.8); else ui.fade(0, 0.2);
    G.cinematic = false;
    this.active = null;
    this.skipped = false;
  }

  // ============================================================ ENDING
  async playEnding() {
    const G = this.G, ui = G.ui, pl = G.plane, cam = G.camera, W = G.weather;
    this.begin('ending');
    G.cinematic = true;
    ui.flightHUD(null); ui.showScreen('none');
    ui.letterbox(true, 1.2);
    G.audio.setMusic('victory');
    const head = pl.heading;
    const stage = new THREE.Group(); G.scene.add(stage);
    const cockpit = pl.model.getObjectByName('cockpit_cam');
    // the drawing goes back where it belongs, if it was found
    const drawing = G.voice.said.has('drawing') ? makeDrawing(0.17) : null;
    if (drawing && cockpit) this.tapeDrawing(drawing, cockpit);
    const panel = fitPanel(pl.model);
    const rookLives = !!G.ai.boss?.alive;
    const crew = rookLives ? [this.makeRig(0, true, 'rifle'), this.makeRig(1, false, 'rifle'), this.makeRig(2, false, 'rifle')] : [];

    const autopilot = (dt, climb = 0.09) => {   // wings level, gentle climb
      pl.throttle = damp(pl.throttle, 0.8, 1, dt);
      pl.bank = damp(pl.bank, Math.sin(this.t * 0.4) * 0.03, 1.2, dt);
      pl.pitch = damp(pl.pitch, climb, 1, dt);
      pl.speed = damp(pl.speed, 55, 0.5, dt);
      pl.forwardDir(_v);
      pl.pos.addScaledVector(_v, pl.speed * dt);
      pl.applyTransform(dt);
      pl.root.updateMatrixWorld(true);
      panel.set({ airspeed: pl.speed * 1.94, altitude: pl.pos.y * 3.28, heading: pl.heading, bank: pl.bank, pitch: pl.pitch, rpm: 23, climb: 500, hours: G.hour, fuelL: 14, fuelR: 12 });
      pl.engineLoop?.setPosition?.(pl.pos);
    };
    const mount = (at, to) => { const M = pl.model.matrixWorld; cam.position.copy(_v.set(...at).applyMatrix4(M)); pl.model.getWorldQuaternion(_q); cam.up.set(0, 1, 0).applyQuaternion(_q); cam.lookAt(_v.set(...to).applyMatrix4(M)); };

    await this.beat('away', async () => {
      // past the tail to the island falling behind
      this.cut(48, (dt, t) => { autopilot(dt); mount([3.4 - t * 0.1, 4.6 + t * 0.12, 9.5 + t * 0.4], [-0.5, 2.6, -8]); this.shake(0.015); });
      await this.wait(3.6);
    });
    if (rookLives) await this.beat('rook', async () => {
      // Rook, on his own dock, watching his money fly away
      const keep = pl.pos.clone(), y = Math.max(G.collision.groundAt(490, 60, 4), 0.6);
      const sh = [[498.5, 59.3], [487.2, 62.2]]; let next = [0.2, 0.5];
      pl.pos.set(585, 34, 72); pl.heading = 1.68;
      this.cut(44, (dt, t) => {
        autopilot(dt, 0.12);
        const yaw = Math.atan2(pl.pos.x - 490, pl.pos.z - 60);
        this.pose(crew[0], dt, 490, y, 60, yaw - 0.1, { headYaw: 0.05 });
        sh.forEach(([x, z], i) => {
          const g = G.collision.groundAt(x, z, 4), a = Math.atan2(pl.pos.x - x, pl.pos.z - z), d = Math.hypot(pl.pos.x - x, pl.pos.z - z);
          this.pose(crew[i + 1], dt, x, Math.max(g, 0.4), z, a, { raise: 1, aimYaw: a, aimPitch: Math.atan2(pl.pos.y - g, d) });
          if ((next[i] -= dt) < 0 && crew[i + 1]) {
            next[i] = rnd(0.12, 0.2) + (Math.random() < 0.2 ? 0.5 : 0);
            const m = crew[i + 1].muzzleWorld(V(0, 0, 0)), dir = pl.pos.clone().sub(m).normalize();
            G.fx.muzzle(m, dir); G.audio.play('gunshot_rifle', { position: m, volume: 0.7 });
            G.fx.tracer(m, m.clone().addScaledVector(dir.add(_v2.set(rnd(-0.03, 0.03), rnd(-0.03, 0.03), rnd(-0.03, 0.03))), 150));
          }
        });
        // over Rook's shoulder: his back low on the left, the plane small and climbing ahead of him
        cam.position.set(490 - Math.sin(yaw - 0.3) * 3.5, y + 1.5 + t * 0.04, 60 - Math.cos(yaw - 0.3) * 3.5);
        cam.up.set(0, 1, 0);
        cam.lookAt(cam.position.x + Math.sin(yaw) * 20, cam.position.y + 2.4, cam.position.z + Math.cos(yaw) * 20);
        this.shake(0.02);
      });
      await this.wait(this.line('en_rook', 0.7) + 0.6);
      pl.pos.copy(keep); pl.heading = head;
      for (const r of crew) if (r) r.root.visible = false;
    });
    await this.beat('radio', async () => {
      let orbit = 0;
      this.cut(50, (dt, t) => {
        autopilot(dt); orbit += dt * 0.03;
        // ahead of her, looking back: the island goes down behind the wing
        const d = 22 + t * 1.2, a = Math.atan2(pl.pos.x - WORLD.peak.x, pl.pos.z - WORLD.peak.z) - 0.35 + orbit;
        cam.position.set(pl.pos.x + Math.sin(a) * d, pl.pos.y + 3 + t * 0.3, pl.pos.z + Math.cos(a) * d);
        cam.up.set(0, 1, 0); cam.lookAt(pl.pos.x, pl.pos.y + 1, pl.pos.z);
      });
      let end = this.line('en_call', 0.8);
      await this.wait(end + 1.5);
      end = this.line('en_ctl', 0);
      await this.wait(end + 0.3);
      // the answer, with the horizon in front of you
      this.cut(drawing ? 36 : 50, (dt, t) => {
        autopilot(dt, 0.03);
        if (drawing) mount([0.34, 3.08, 2.36 + t * 0.02], [0.0, 2.985, 3.13]); else mount([0.33, 3.02, 2.4], [0.33, 3.02, 9]);
        this.shake(0.003);
      });
      await this.wait(this.line('en_one', 0.8) + 1.2);
      await this.race(ui.fade(1, 0.9));
    });
    // into the sun; the same shot carries on behind the credits
    const sunward = (dt, t) => {
      autopilot(dt, 0.012);
      _v2.copy(G.sky.sunDir);
      const d = 34 + Math.min(60, t * 1.1);
      cam.position.set(pl.pos.x - _v2.x * d, Math.max(4, pl.pos.y + 1.5 - _v2.y * d), pl.pos.z - _v2.z * d + 5 - Math.min(5, t * 0.3));
      cam.up.set(0, 1, 0); cam.lookAt(pl.pos.x, pl.pos.y + 1.4, pl.pos.z);
    };
    const goHome = () => {
      G.hour = 17.68;
      W.locked = true; W.setTarget({ cloudCover: 0.4, storm: 0, rain: 0, overcast: 0, wind: 0.5 }, true);
      pl.pos.set(-2400, 140, 3600); pl.heading = -Math.PI / 2; pl.pitch = 0.01; pl.bank = 0; pl.speed = 55;
      this.cut(32, sunward);
      let clock = 0; this.idle = (dt) => { clock += dt; sunward(dt, 24 + clock); };
    };
    await this.beat('home', async () => {
      goHome();
      ui.fade(0, 1.8);
      let end = this.line('en_chart', 1.4);
      await this.wait(end + 0.9);
      end = this.line('en_late', 0);
      await this.wait(end + 0.9);
      await this.race(ui.titleCard([GAME_TITLE], 4.5, { logo: true }));
      await this.wait(0.3);
      await ui.fade(1, 1.8);
    });
    if (this.skipped) await ui.fade(1, 0.5);
    if (!this.idle) goHome();
    this.shot = null;
    G.scene.remove(stage);
    for (const r of crew) r?.root.parent?.remove(r.root);
    drawing?.removeFromParent(); panel.dispose();
    pl.stopEngine();
    W.locked = false;
    cam.up.set(0, 1, 0);
    G.cinematic = false;
    this.active = null; this.skipped = false;
  }
}
