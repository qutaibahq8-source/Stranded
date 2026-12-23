// Fishing: the rod (cast a float, wait for a bite, strike, play the fish on the line and land it),
// fish taken with the spear or an arrow, woven fish traps that fill slowly in the shallows, the catch
// log and the catch itself (raw fish, a look at what you caught, the log and achievements).
// The fish are the real ones swimming in world/fish.js: a fish near the float is taken out of its
// school to come and bite. If none is close, one of a species that lives there comes in from outside
// view, so a float in the right water always draws something in the end.
import * as THREE from 'three';
import { FISH, FISH_IDS, habitatAt, pickSpecies, rollWeight, makeFishMesh, fishLength } from './world/fish.js';
import { heightAt, waterLevelAt, inPool } from './world/heightfield.js';
import { clamp, damp, angleDiff } from './util/noise.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const LINE_MAX = 45;               // metres of line on the spool
const STRIKE_WIN = { survivor: 1.2, castaway: 0.85, hardcore: 0.65 };
const TRAP_CAP = 3, TRAP_ROLL = 95, TRAP_FISH_LEN = 0.35;
const ROD_N = 14, ROD_LEN = 2.25;          // short joints, so the blank bends in a curve
const ROD_BEND = (() => { const w = Array.from({ length: ROD_N }, (_, i) => Math.pow((i + 0.5) / ROD_N, 1.5)), s = w.reduce((a, b) => a + b, 0); return w.map((v) => v / s); })(); // stiff butt, soft tip
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _tip = new THREE.Vector3(), _c = new THREE.Color();

export function fmtWeight(kg) { return kg < 1 ? `${Math.round(kg * 1000)} g` : `${kg.toFixed(kg < 10 ? 2 : 1)} kg`; }
function depthAt(x, z) { return waterLevelAt(x, z) - heightAt(x, z); }
function stdMat(color, rough = 0.7, metal = 0) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); }
function meshOf(geos, mat) { const m = new THREE.Mesh(mergeGeometries(geos.map((g) => g.index ? g.toNonIndexed() : g)), mat); m.castShadow = true; m.receiveShadow = true; return m; }

export class FishingGear {
  constructor(G) {
    this.G = G;
    this.state = 'idle';     // idle charge flying float approach nibble take fight retrieve
    this.charge = 0; this.castT = 1; this.castPow = 0;
    this.bob = new THREE.Vector3(); this.bobVel = new THREE.Vector3(); this.dip = 0; this.dipV = 0;
    this.baited = false;
    this.fish = null;        // the fish coming to the hook or on the line
    this.F = null;           // the fight
    this.T = 0;              // line tension 0..1 (over 1 breaks it)
    this.bend = 0; this.side = 0;
    this.biteT = 0; this.timer = 0;
    this.log = {};           // species -> { n, best }
    this.traps = [];
    this.trophy = null;
    this.hud = null;
    this.reelLoop = null; this.reelSpin = 0;
    this.rodObj = null;
    this.buildFloat();
    // gunfire empties the water around you for a while
    G.bus.on('weapon:fired', () => { if (G.player) G.fish?.scare(G.player.pos, 35, 1.3); });
  }

  // ------------------------------------------------------------ models
  // The rod: a cork grip, a tin-can spool with a crank, and four bamboo sections that bend under load.
  // Built along +Z; the viewmodel turns it to face the camera's -Z.
  makeRod() {
    const root = new THREE.Group();
    const cork = stdMat(0xa47e56, 0.85), bamboo = stdMat(0xb89c5e, 0.55), node = stdMat(0x7f6534, 0.6), tin = stdMat(0xb4b8ba, 0.35, 0.85), wrap = stdMat(0x3c2c20, 0.8), line = stdMat(0xd8d6cc, 0.5);
    const cyl = (r0, r1, h, mat, z, seg = 10) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, h, seg), mat); m.rotation.x = Math.PI / 2; m.position.z = z; return m; };
    root.add(cyl(0.019, 0.017, 0.32, cork, -0.12), cyl(0.021, 0.021, 0.03, wrap, -0.29));
    // the spool: a food tin on a bent-wire axle under the grip, wound with line, and a crank
    const spool = new THREE.Group();
    spool.position.set(0, -0.05, 0.03);
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 16), tin); can.rotation.z = Math.PI / 2;
    const wound = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.039, 0.036, 16), line); wound.rotation.z = Math.PI / 2;
    const crank = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.05, 0.008), tin); crank.position.set(0.03, 0.02, 0);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.02, 8), wrap); knob.rotation.z = Math.PI / 2; knob.position.set(0.04, 0.042, 0);
    spool.add(can, wound, crank, knob);
    const axle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.04, 0.004), tin); axle.position.set(0, -0.028, 0.03);
    root.add(spool, axle);
    // bamboo sections, each pivoting on the one before
    const segs = [];
    const len = ROD_LEN / ROD_N, rad = (i) => 0.0115 * Math.pow(1 - i / ROD_N, 0.85) + 0.0022;
    let parent = root, z0 = 0.04;
    for (let i = 0; i < ROD_N; i++) {
      const r = rad(i), r1 = rad(i + 1);
      const g = new THREE.Group(); g.position.z = z0;
      g.add(cyl(r, r1, len + 0.004, bamboo, len / 2, 9));
      if (i % 2 === 0) g.add(cyl(r * 1.16, r * 1.12, 0.012, node, 0.006, 9));   // bamboo knuckle
      // wire guides, bound on under the blank and closer together toward the tip
      if (i === 2 || i === 5 || i === 8 || i === 10 || i === 12 || i === 13) {
        const R = 0.0045 + r1 * 0.55, guide = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0011, 5, 12), tin);
        guide.position.set(0, -r1 - R, len - 0.012);
        g.add(guide, cyl(r1 * 1.18, r1 * 1.18, 0.018, wrap, len - 0.012, 8));
      }
      parent.add(g); segs.push(g);
      parent = g; z0 = len;
    }
    const tip = new THREE.Object3D(); tip.position.z = len;
    parent.add(tip);
    root.userData = { segs, tip, spool };
    this.rodObj = root;
    return root;
  }

  buildFloat() {
    const G = this.G;
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 10), stdMat(0xe2611c, 0.55));
    body.scale.set(1, 0.85, 1);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0305, 0.0305, 0.008, 14), stdMat(0xece6d6, 0.6)); band.position.y = 0.006;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.005, 0.09, 6), stdMat(0xc81d1d, 0.5)); stem.position.y = 0.062;
    const keel = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.002, 0.05, 6), stdMat(0x6a5030, 0.7)); keel.position.y = -0.045;
    g.add(body, band, stem, keel);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    g.scale.setScalar(1.35);   // a fat foam float, easy to see out to the end of a cast
    g.visible = false;
    G.scene.add(g);
    this.float = g;
    // the line: rod tip -> float (sagging), float -> hook
    const N = 26;
    this.lineN = N;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xd6d4ca, transparent: true, opacity: 0.8, depthWrite: false }));
    this.line.frustumCulled = false; this.line.visible = false; this.line.renderOrder = 3;
    G.scene.add(this.line);
  }

  // A woven rattan basket trap with a funnel mouth, staked to the bottom, a red rag on one stake.
  makeTrapMesh() {
    const g = new THREE.Group();
    const L = 0.92, R = 0.22, rattan = [], stakes = [], rag = [];
    const put = (geo, arr, x, y, z, rx = 0, ry = 0, rz = 0) => { geo.rotateX(rx); geo.rotateY(ry); geo.rotateZ(rz); geo.translate(x, y, z); arr.push(geo); };
    for (let i = 0; i < 5; i++) put(new THREE.TorusGeometry(R, 0.012, 5, 22), rattan, 0, R, -L / 2 + 0.06 + i * (L - 0.12) / 4);
    const UP = new THREE.Vector3(0, 1, 0);
    const strut = (a, b, r, arr) => {
      const geo = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 4);
      geo.rotateX(Math.PI / 2);
      geo.applyMatrix4(new THREE.Matrix4().lookAt(b, a, UP));
      geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      arr.push(geo);
    };
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      // long slats, the closed back bent in to a knot, the funnel mouth leaning in to a small opening
      strut(new THREE.Vector3(ca * R, R + sa * R, -L / 2 + 0.03), new THREE.Vector3(ca * R, R + sa * R, L / 2 - 0.03), 0.007, rattan);
      strut(new THREE.Vector3(ca * R, R + sa * R, -L / 2 + 0.03), new THREE.Vector3(ca * 0.03, R + sa * 0.03, -L / 2 - 0.09), 0.006, rattan);
      strut(new THREE.Vector3(ca * R, R + sa * R, L / 2 - 0.03), new THREE.Vector3(ca * 0.07, R + sa * 0.07, L / 2 - 0.28), 0.005, rattan);
    }
    put(new THREE.TorusGeometry(0.07, 0.01, 5, 14), rattan, 0, R, L / 2 - 0.28);
    put(new THREE.TorusGeometry(0.035, 0.014, 5, 10), rattan, 0, R, -L / 2 - 0.09);
    for (const s of [-1, 1]) put(new THREE.CylinderGeometry(0.022, 0.016, 1.5, 6), stakes, R + 0.06, 0.55, s * (L / 2 - 0.12), 0, 0, s * 0.05);
    put(new THREE.PlaneGeometry(0.2, 0.12, 2, 1), rag, R + 0.17, 1.2, L / 2 - 0.12);
    const m1 = meshOf(rattan, stdMat(0x9b7b4b, 0.85)), m2 = meshOf(stakes, stdMat(0x5b4631, 0.9)), m3 = new THREE.Mesh(mergeGeometries(rag), new THREE.MeshStandardMaterial({ color: 0xa3281f, roughness: 0.9, side: THREE.DoubleSide }));
    g.add(m1, m2, m3);
    g.userData.rag = m3;
    return g;
  }

  // ------------------------------------------------------------ frame
  get active() { const W = this.G.weapons; return W && W.id === 'fishing_rod'; }

  update(dt, input, canAct) {
    const G = this.G, P = G.player;
    const placeHud = this.placeHud; this.placeHud = null;
    this.updateTraps(dt);
    this.updateTrophy(dt);
    const ok = this.active && !P.swimming && !P.dead && G.state === 'playing';
    if (!ok) { if (this.state !== 'idle' || this.float.visible) this.cancel(P.swimming ? 'swim' : null); this.hud = placeHud; this.stopReel(); return; }
    const W = G.weapons, rod = this.rodObj;
    if (!rod) { this.hud = null; return; }
    rod.updateWorldMatrix(true, true);
    rod.userData.tip.getWorldPosition(_tip);
    const left = canAct && input.mouse.left, leftPressed = canAct && input.mouse.leftPressed, reelIn = canAct && input.pressed('KeyR');
    this.castT = Math.min(1, this.castT + dt / 0.5);
    this.hud = null;
    W.progress = null;
    let reeling = false;

    switch (this.state) {
      case 'idle':
        if (leftPressed && this.castT >= 0.6) { this.state = 'charge'; this.charge = 0; G.audio.play('swing', { volume: 0.2, pitch: 0.6 }); }
        if (!this.trophy) this.hud = { label: 'Fishing rod', sub: this.baited ? 'Baited hook' : G.inventory.count('bait') ? 'Bait goes on when you cast' : 'Bare hook · cut bait for more bites', prompt: 'cast' };
        break;
      case 'charge':
        this.charge = Math.min(1, this.charge + dt / 1.1);
        W.progress = { label: 'Cast', value: this.charge };
        if (!left) {
          if (this.charge < 0.1) { this.state = 'idle'; break; }
          this.cast(this.charge);
        }
        break;
      case 'flying': this.updateFlight(dt); break;
      case 'float': case 'approach': case 'nibble':
        reeling = this.updateFloat(dt, left, leftPressed, reelIn);
        break;
      case 'take': this.updateTake(dt, left, leftPressed); break;
      case 'fight': reeling = this.updateFight(dt, left, reelIn); break;
      case 'retrieve':
        _v.copy(_tip).sub(this.bob);
        if (_v.length() < 0.5) { this.state = 'idle'; this.float.visible = false; this.line.visible = false; this.stopReel(); break; }
        this.bob.addScaledVector(_v.normalize(), Math.min(_v.length(), 11 * dt));
        { const l = waterLevelAt(this.bob.x, this.bob.z); if (this.bob.y < l) this.bob.y = l; }
        reeling = true;
        break;
    }
    // reel sound and spool
    const lineOut = (this.state === 'fight' && this.F.paying > 0) || this.state === 'flying';
    if (reeling || lineOut) this.reelSpin += dt * (lineOut ? -28 : 16);
    rod.userData.spool.rotation.x = this.reelSpin;
    if (this.state !== 'idle' && this.state !== 'charge') {
      if (!this.reelLoop) this.reelLoop = G.audio.startLoop('reel', { volume: 0.55 });
      this.reelLoop.setParam('speed', reeling ? 1 : 0);
      this.reelLoop.setParam('drag', this.state === 'flying' ? 0.25 : lineOut ? clamp(this.F.paying / 3, 0.3, 1) : 0);
    } else this.stopReel();
    // rod bend: down and toward the line
    const want = this.state === 'fight' ? this.T : this.state === 'take' ? 0.35 : this.state === 'nibble' ? this.dip * 3 : 0;
    this.bend = damp(this.bend, want, 9, dt);
    this.side = 0;
    if (this.float.visible) {
      _v.copy(this.bob); rod.worldToLocal(_v);
      _w.set(0, 0, 2.2); _v.sub(_w).normalize();
      this.side = clamp(_v.x, -1, 1);
    }
    const segs = rod.userData.segs;
    for (let i = 0; i < segs.length; i++) { segs[i].rotation.x = (0.05 + this.bend * 1.25) * ROD_BEND[i]; segs[i].rotation.y = this.side * this.bend * 0.7 * ROD_BEND[i]; }
    rod.updateWorldMatrix(false, true);
    rod.userData.tip.getWorldPosition(_tip);
    this.drawLine();
  }

  stopReel() { if (this.reelLoop) { this.reelLoop.stop(0.15); this.reelLoop = null; } }

  // Hold to wind up, let go to cast: the float flies from the tip and line pays out behind it.
  cast(power) {
    const G = this.G, P = G.player;
    if (!this.baited && G.inventory.count('bait')) { G.inventory.remove('bait', 1); this.baited = true; }
    this.state = 'flying';
    this.castT = 0; this.castPow = power;
    this.bob.copy(_tip);
    const f = P.forward(_v);
    this.bobVel.set(f.x, Math.max(f.y, -0.25) + 0.42, f.z).normalize().multiplyScalar(5 + 15 * power);
    this.float.visible = true; this.line.visible = true;
    G.audio.play('rod_cast', { volume: 0.5 + power * 0.4, pitch: 0.9 + power * 0.25 });
    G.gamepad?.rumble(0.15, 0.1, 60);
  }

  updateFlight(dt) {
    const G = this.G, b = this.bob, v = this.bobVel;
    v.y -= 9.8 * dt;
    v.multiplyScalar(Math.exp(-0.28 * dt));
    if (b.distanceTo(this.G.player.pos) > LINE_MAX - 1) { v.x *= 0.2; v.z *= 0.2; }
    b.addScaledVector(v, dt);
    const lvl = waterLevelAt(b.x, b.z), floor = heightAt(b.x, b.z);
    if (b.y <= Math.max(lvl, floor)) {
      if (lvl - floor > 0.08 && b.y <= lvl + 0.02) {
        b.y = lvl;
        this.state = 'float';
        this.dip = 0.05; this.dipV = 0;
        this.biteT = this.nextBite();
        G.fx.splash(b, 0.08);
        G.audio.play('bobber_plop', { position: b, volume: 0.7 });
        G.fish?.scare(b, 1.4, 0.5);
      } else {
        b.y = floor + 0.03;
        G.audio.play('footstep_sand', { position: b, volume: 0.3, pitch: 1.6 });
        G.ui.notify('Cast into the water', 'info', 'fish_raw');
        this.state = 'retrieve';
      }
    }
  }

  // Mean wait for a bite: shorter with bait and at dawn and dusk, longer where you have fished a lot.
  nextBite() {
    const G = this.G, h = G.hour ?? 12;
    let mean = this.baited ? 10 : 22;
    if ((h > 5.3 && h < 8.2) || (h > 16.8 && h < 19.6)) mean /= 1.5;
    if (G.weather?.state?.rain > 0.3) mean *= 0.85;
    mean *= 1 + (G.fish?.pressureAt(this.bob.x, this.bob.z) || 0) * 0.35;
    return Math.max(3, -Math.log(1 - Math.random()) * mean + 2.5);
  }

  updateFloat(dt, left, leftPressed, reelIn) {
    const G = this.G, P = G.player, b = this.bob;
    let reeling = false;
    if (reelIn) { this.letGo(); this.state = 'retrieve'; return true; }
    // hold to wind the float back in
    if (left && this.state !== 'nibble') {
      _v.set(P.pos.x - b.x, 0, P.pos.z - b.z);
      const d = _v.length();
      if (d < 1.8) { this.letGo(); this.state = 'retrieve'; return true; }
      b.addScaledVector(_v.normalize(), Math.min(d, 1.6 * dt));
      reeling = true;
      if (Math.random() < dt * 3) G.fx.splash(b, 0.025);
      if (depthAt(b.x, b.z) < 0.06) { this.letGo(); this.state = 'retrieve'; return true; }
    }
    // walk off with the line out and the float comes too
    const dd = Math.hypot(b.x - P.pos.x, b.z - P.pos.z);
    if (dd > LINE_MAX - 2) {
      const k = (LINE_MAX - 2) / dd; b.x = P.pos.x + (b.x - P.pos.x) * k; b.z = P.pos.z + (b.z - P.pos.z) * k;
      if (depthAt(b.x, b.z) < 0.06) { this.letGo(); this.state = 'retrieve'; return true; }
    }
    this.floatOnWater(dt);
    const hab = habitatAt(b.x, b.z);
    if (this.state === 'float') {
      if (hab) this.biteT -= dt;
      if (this.biteT <= 0) this.startBite(hab);
      this.hud = { label: hab ? 'Waiting for a bite' : 'Too shallow for fish here', sub: this.baited ? 'Baited hook' : 'Bare hook', line: b.distanceTo(_tip), prompt: 'reel' };
    } else if (this.state === 'approach') {
      const f = this.fish, sp = f.sp;
      const hy = Math.max(heightAt(b.x, b.z) + f.h * 0.7, b.y - 0.35);
      const d = G.fish.steer(f, b.x, hy, b.z, sp.cruise * 1.5 + 0.15, dt);
      this.timer -= dt;
      if (d < f.len * 0.55 + 0.12) { this.state = 'nibble'; this.nibbles = 1 + Math.floor(Math.random() * 3); this.timer = rand(0.5, 1.2); }
      else if (this.timer <= 0) { this.letGo(); this.state = 'float'; this.biteT = this.nextBite(); }
      this.hud = { label: 'Waiting for a bite', sub: this.baited ? 'Baited hook' : 'Bare hook', line: b.distanceTo(_tip), prompt: 'reel' };
    } else if (this.state === 'nibble') {
      const f = this.fish;
      // hang at the hook, nose to it
      const a = G.time * 0.8 + f.seed;
      G.fish.steer(f, b.x + Math.sin(a) * f.len * 0.4, Math.max(heightAt(b.x, b.z) + f.h * 0.7, b.y - 0.32), b.z + Math.cos(a) * f.len * 0.4, 0.25, dt);
      this.timer -= dt;
      if (leftPressed) { this.spook('You struck too early. It got away with the bait.'); return reeling; }
      if (this.timer <= 0) {
        if (this.nibbles-- > 0) {
          this.dipV -= rand(0.25, 0.5);
          G.audio.play('fish_nibble', { position: b, volume: 0.6 });
          G.gamepad?.rumble(0.12, 0, 50);
          this.timer = rand(0.6, 1.5);
        } else {
          // the take: the float goes under and the fish swims off with the bait
          this.state = 'take';
          this.timer = STRIKE_WIN[G.settings.difficulty] ?? 0.85;
          this.takeHeld = left && Math.random() < 0.7;
          G.audio.play('fish_take', { position: b, volume: 0.9 });
          G.gamepad?.rumble(0.35, 0.25, 120);
        }
      }
      this.hud = { label: 'Something is nibbling…', sub: 'Wait for the float to go under', line: b.distanceTo(_tip), prompt: null };
    }
    return reeling;
  }

  // Bob on the waves; nibbles kick it down and it springs back.
  floatOnWater(dt) {
    const G = this.G, b = this.bob;
    const lvl = waterLevelAt(b.x, b.z), depth = lvl - heightAt(b.x, b.z);
    const wave = inPool(b.x, b.z) ? 0 : G.water?.waveHeight(b.x, b.z, G.time, Math.max(depth, 0.5)) || 0;
    // a stiff spring, stepped finely so a long frame can't make it blow up
    const n = Math.min(20, Math.ceil(dt / 0.02));
    for (let i = 0; i < n; i++) { const h = dt / n; this.dipV += (-this.dip * 140 - this.dipV * 9) * h; this.dip += this.dipV * h; }
    this.dip = clamp(this.dip, -0.3, 0.2);
    b.y = lvl + wave + this.dip - 0.012;
  }

  startBite(hab) {
    const G = this.G, FS = G.fish, b = this.bob;
    if (!FS || !hab) { this.biteT = 5; return; }
    let f = null;
    // a real fish nearby, chosen by appetite
    const near = FS.fishNear(b, 12, (x) => x.sp.bite > 0 && x.mode === 'school' && (x.sp.hab[hab.kind] > 0 || (hab.pass && x.sp.pass)));
    if (near.length && Math.random() < 0.8) {
      let tot = 0; for (const [x] of near) tot += x.sp.bite;
      let r = Math.random() * tot;
      for (const [x] of near) { if ((r -= x.sp.bite) <= 0) { f = x; break; } }
      f = f || near[0][0];
      FS.detach(f);
    } else {
      // one swimming in from out of sight
      const baitBoost = { bonefish: 1.4, bluefin: 1.5, gt: 2, jack: 1.3, grouper: 1.3 };
      const id = pickSpecies(hab, Math.random, (sp, sid) => sp.bite * (this.baited ? baitBoost[sid] || 1 : sid === 'gt' ? 0.25 : 1));
      if (!id) { this.biteT = this.nextBite(); return; }
      const sp = FISH[id], kg = rollWeight(id, Math.random, this.baited ? 1 : 0.85), len = fishLength(id, kg);
      let p = null;
      for (let k = 0; k < 10 && !p; k++) {
        const a = Math.random() * TAU, d = rand(3, 5.5), x = b.x + Math.sin(a) * d, z = b.z + Math.cos(a) * d;
        if (depthAt(x, z) >= Math.max(sp.depth[0] * 0.8, 0.3) && inPool(x, z) === inPool(b.x, b.z)) p = new THREE.Vector3(x, 0, z);
      }
      if (!p) p = new THREE.Vector3(b.x, 0, b.z);
      const lvl = waterLevelAt(p.x, p.z), floor = heightAt(p.x, p.z), h = len * 0.25;
      p.y = clamp(lvl - Math.min(1.2, (lvl - floor) * 0.5), floor + h, lvl - h);
      f = FS.spawnLoose(id, kg, p);
      f.yaw = Math.atan2(b.x - p.x, b.z - p.z);
    }
    this.fish = f;
    this.state = 'approach';
    this.timer = 20;
  }

  // The fish lets go (or is let go): it bolts back to the reef.
  letGo(from = null) {
    if (!this.fish) return;
    const f = this.fish; this.fish = null;
    f.hooked = false;
    if (f.mode !== 'gone') { f.mode = 'ctl'; this.G.fish.release(f, from || this.G.player.pos); }
  }
  spook(msg) {
    this.G.ui.notify(msg, 'info', 'fish_raw');
    this.G.audio.play('splash_small', { position: this.bob, volume: 0.4, pitch: 1.3 });
    this.letGo(this.bob);
    this.baited = false;
    this.state = 'float';
    this.dip = 0.02;
    this.biteT = this.nextBite() + 4;
  }

  updateTake(dt, left, leftPressed) {
    const G = this.G, f = this.fish, b = this.bob;
    // the fish swims off with the bait; the float follows it under
    const away = Math.atan2(b.x - G.player.pos.x, b.z - G.player.pos.z) + Math.sin(f.seed) * 0.8;
    G.fish.steer(f, f.pos.x + Math.sin(away) * 2, f.pos.y, f.pos.z + Math.cos(away) * 2, f.sp.cruise * 2.5 + 0.4, dt);
    this.dip = damp(this.dip, -0.16, 10, dt); this.dipV = 0;
    _v.set(f.pos.x - b.x, 0, f.pos.z - b.z);
    if (_v.lengthSq() > 0.16) b.addScaledVector(_v.normalize(), dt * 0.8);
    this.floatOnWater(dt);
    this.timer -= dt;
    this.hud = { label: 'Strike!', sub: '', line: b.distanceTo(_tip), prompt: 'strike', urgent: true };
    if (leftPressed || this.takeHeld) { this.hook(); return; }
    if (this.timer <= 0) {
      G.ui.notify(this.baited ? 'Too slow. It stole the bait.' : 'Too slow. It spat the hook.', 'info', 'fish_raw');
      this.letGo(b);
      this.baited = false;
      this.state = 'float'; this.dip = 0.04;
      this.biteT = this.nextBite() + 3;
    }
  }

  hook() {
    const G = this.G, f = this.fish, P = G.player;
    f.mode = 'hooked'; f.hooked = true;
    this.state = 'fight';
    const d = Math.hypot(f.pos.x - P.pos.x, f.pos.z - P.pos.z);
    this.F = { S: 1, L: d, running: true, runT: rand(0.8, 1.6), runYaw: Math.atan2(f.pos.x - P.pos.x, f.pos.z - P.pos.z) + rand(-0.8, 0.8), snapT: 0, slackT: 0, thrashT: 0, paying: 0, E: 0.6 + 0.35 * f.sp.fight * Math.sqrt(f.kg), time: 0 };
    this.T = 0.5;
    G.audio.play('swing', { volume: 0.7, pitch: 0.7 });
    G.audio.play('fish_take', { position: f.pos, volume: 0.8, pitch: 0.8 });
    G.gamepad?.rumble(0.5, 0.6, 180);
    G.player.shake = Math.max(G.player.shake || 0, 0.08);
  }

  // Playing the fish: runs pull line off the spool against the drag; reeling between runs brings it in.
  // Reel against a running fish and the line parts; leave it slack too long and it throws the hook.
  updateFight(dt, left, reelIn) {
    const G = this.G, P = G.player, f = this.fish, F = this.F, sp = f.sp;
    F.time += dt;
    const reel = left || reelIn;
    // runs and rests
    F.runT -= dt;
    if (F.running && F.runT <= 0) { F.running = false; F.runT = rand(1.2, 3.4) * (1.5 - F.S * 0.6); }
    else if (!F.running && F.runT <= 0) {
      if (F.S > 0.18 && Math.random() < 0.35 + F.S * 0.6) {
        F.running = true; F.runT = rand(0.8, 2.2) * (0.5 + F.S);
        F.runYaw = Math.atan2(f.pos.x - P.pos.x, f.pos.z - P.pos.z) + rand(-1.2, 1.2);
        if (F.S > 0.5) G.gamepad?.rumble(0.3, 0.4, 160);
      } else F.runT = rand(0.8, 2);
    }
    let dx = f.pos.x - P.pos.x, dz = f.pos.z - P.pos.z, d = Math.hypot(dx, dz) || 1e-3;
    const away = Math.atan2(dx, dz);
    let yaw, speed;
    if (F.running) { yaw = F.runYaw; speed = sp.burst * (0.35 + 0.5 * F.S); }
    else { yaw = away + Math.sin(F.time * 0.7 + f.seed) * 1.3; speed = 0.2 + 0.35 * F.S; }
    // swim, turning off from water too shallow
    const nx = f.pos.x + Math.sin(yaw) * speed * dt, nz = f.pos.z + Math.cos(yaw) * speed * dt;
    if (depthAt(nx, nz) > Math.max(0.3, f.h * 1.6) && inPool(nx, nz) === inPool(f.pos.x, f.pos.z)) { f.pos.x = nx; f.pos.z = nz; }
    else if (F.running) F.runYaw += (Math.sin(f.seed) > 0 ? 1 : -1) * 1.4;
    // tension
    const w = f.kg;
    const pull = F.running ? sp.fight * (0.35 + 0.45 * F.S) * (0.6 + 0.4 * Math.min(1, w / 8)) : sp.fight * 0.12 * (0.5 + 0.5 * F.S);
    let Tt = reel ? pull + 0.3 : pull * 0.45;
    if (F.running) Tt += Math.sin(F.time * 13 + f.seed) * 0.04;
    this.T = damp(this.T, Tt, 6, dt);
    // line: reeling shortens it; a running fish takes it off the spool
    const reelSpeed = 1.5 * (1 - 0.7 * clamp(this.T, 0, 1));
    if (reel && !F.running) F.L -= reelSpeed * dt;
    dx = f.pos.x - P.pos.x; dz = f.pos.z - P.pos.z; d = Math.hypot(dx, dz) || 1e-3;
    F.paying = 0;
    if (d > F.L) {
      if (F.running) { F.paying = (d - F.L) / dt; F.L = d; }
      else { const k = F.L / d; f.pos.x = P.pos.x + dx * k; f.pos.z = P.pos.z + dz * k; d = F.L; }
    }
    F.L = Math.max(0.5, F.L);
    // the fish faces away and tires
    const want = F.running ? F.runYaw : away;
    f.yaw += clamp(angleDiff(f.yaw, want) * 4, -5, 5) * dt;
    f.bend = damp(f.bend, clamp(angleDiff(f.yaw, want) * 0.1, -0.25, 0.25), 6, dt);
    G.fish.swimRate(f, F.running ? speed : 0.6 + this.T, dt);
    F.S = clamp(F.S - (F.running ? 0.07 + 0.1 * this.T : 0.025 + 0.13 * this.T) / F.E * dt + (!reel && !F.running ? 0.015 / F.E * dt : 0), 0, 1);
    // depth: deep while strong, at the surface once beaten
    const lvl = waterLevelAt(f.pos.x, f.pos.z), floor = heightAt(f.pos.x, f.pos.z);
    const ty = F.S > 0.35 ? lvl - Math.min(1.6, (lvl - floor) * 0.5) : lvl - f.h * 0.45;
    f.pos.y = clamp(damp(f.pos.y, ty, 1.5, dt), floor + f.h * 0.55, lvl - f.h * 0.3);
    f.roll = 0;
    if (F.S < 0.3 || (F.running && lvl - f.pos.y < f.h * 2)) {
      f.roll = Math.sin(F.time * 15 + f.seed) * 0.55 * (1 - F.S);
      F.thrashT -= dt;
      if (F.thrashT <= 0 && lvl - f.pos.y < f.h * 1.5 + 0.1) {
        F.thrashT = rand(0.35, 0.9);
        _v.set(f.pos.x, lvl, f.pos.z);
        G.fx.splash(_v, 0.06 + Math.min(0.3, f.len * 0.2));
        G.audio.play('fish_thrash', { position: _v, volume: clamp(0.3 + f.len * 0.5, 0.3, 1) });
      }
    }
    // the float rides the line just ahead of the fish
    _v.set(P.pos.x - f.pos.x, 0, P.pos.z - f.pos.z).normalize();
    this.bob.set(f.pos.x + _v.x * 0.7, 0, f.pos.z + _v.z * 0.7);
    this.dip = damp(this.dip, -0.03 - this.T * 0.06, 8, dt); this.dipV = 0;
    this.floatOnWater(dt);
    // break, throw, land
    if (this.T > 1) F.snapT += dt; else F.snapT = Math.max(0, F.snapT - dt * 2);
    if (this.T < 0.08 && !F.running) F.slackT += dt; else F.slackT = Math.max(0, F.slackT - dt * 2);
    const lineLen = F.L + _tip.distanceTo(P.pos);
    if (F.snapT > 0.45 || lineLen > LINE_MAX) return this.snap(lineLen > LINE_MAX ? 'It took all your line. The line parted.' : 'The line snapped.');
    if (F.slackT > 3.5) { G.ui.notify('Slack line. The fish threw the hook.', 'warn', 'fish_raw'); this.endFight(); return false; }
    if (d < 2.3 || (depthAt(f.pos.x, f.pos.z) < 0.25 && d < 10)) { this.land(); return false; }
    this.hud = {
      label: this.T > 0.9 ? 'Too much strain! Stop reeling' : F.slackT > 1.2 ? 'Slack line! Reel in' : F.running ? 'It\u2019s running! Let it take line' : F.S < 0.2 ? 'It\u2019s tiring. Bring it in' : 'Fish on! Reel between runs',
      sub: '', tension: this.T, line: lineLen, stamina: F.S, prompt: F.running || this.T > 0.9 ? null : 'reel', urgent: this.T > 0.9 || F.slackT > 1.2,
    };
    return reel && !F.running;
  }

  snap(msg) {
    const G = this.G;
    G.audio.play('line_snap', { volume: 0.9 });
    G.gamepad?.rumble(0.6, 0.9, 200);
    G.ui.notify(msg, 'warn', 'fish_raw');
    G.weapons.wear(12);
    this.endFight();
    return false;
  }
  endFight() {
    this.letGo(this.G.player.pos);
    this.F = null; this.T = 0;
    this.baited = false;
    this.state = 'idle'; this.castT = 0.3;
    this.float.visible = false; this.line.visible = false;
  }
  land() {
    const G = this.G, f = this.fish;
    this.fish = null; this.F = null; this.T = 0;
    this.state = 'idle'; this.castT = 0;
    this.baited = false;
    this.float.visible = false; this.line.visible = false;
    G.weapons.wear(1);
    this.catchFish(f.id, f.kg, 'rod', f);
  }

  // Let go of everything (put the rod away, swim, die).
  cancel(reason = null) {
    const G = this.G;
    if (this.state === 'fight' && reason === 'swim') G.ui.notify('You let the line go', 'info');
    this.letGo();
    this.F = null; this.T = 0;
    this.state = 'idle'; this.charge = 0;
    this.float.visible = false; this.line.visible = false;
    if (G.weapons?.progress?.label === 'Cast') G.weapons.progress = null;
    this.stopReel();
  }

  // Line from the rod tip, sagging when slack, lying on the water near the float; then down to the hook.
  drawLine() {
    if (!this.float.visible) { this.line.visible = false; return; }
    const G = this.G, b = this.bob, N = this.lineN, pos = this.line.geometry.attributes.position;
    this.float.position.copy(b);
    this.float.rotation.set(Math.sin(G.time * 1.3) * 0.08 + (this.state === 'fight' ? this.T * 0.5 : 0), 0, Math.cos(G.time * 1.1) * 0.08);
    this.line.visible = true;
    const D = _tip.distanceTo(b), lvl = this.state === 'flying' ? -1e9 : b.y;
    const sag = this.state === 'flying' ? 0.02 * D : (0.02 + 0.07 * (1 - clamp(this.T * 1.5, 0, 1))) * D;
    const M = N - 1;
    for (let i = 0; i < M; i++) {
      const t = i / (M - 1);
      let y = _tip.y + (b.y - _tip.y) * t - sag * 4 * t * (1 - t);
      if (y < lvl + 0.003) y = lvl + 0.003;
      pos.setXYZ(i, _tip.x + (b.x - _tip.x) * t, y, _tip.z + (b.z - _tip.z) * t);
    }
    // below the float: to the fish's mouth, or straight down to the hook
    const f = this.fish;
    if (f && (this.state === 'fight' || this.state === 'take')) pos.setXYZ(M, f.pos.x + Math.sin(f.yaw) * f.len * 0.48, f.pos.y, f.pos.z + Math.cos(f.yaw) * f.len * 0.48);
    else if (this.state === 'flying') pos.setXYZ(M, b.x, b.y - 0.1, b.z);
    else { const fl = heightAt(b.x, b.z); pos.setXYZ(M, b.x + 0.02, Math.max(fl + 0.05, b.y - 0.45), b.z); }
    pos.needsUpdate = true;
    const sun = G.sky?.sunFactor ?? 1;
    this.line.material.color.copy(_c.setHex(0xd6d4ca)).multiplyScalar(0.1 + 0.9 * sun);
  }

  // Pose offsets for the viewmodel: wind back while charging, flick forward on the cast.
  rodPose() {
    let rx = 0, oy = 0, oz = 0;
    if (this.state === 'charge') { const c = this.charge; rx = 0.75 * c; oz = 0.05 * c; oy = 0.02 * c; }
    else if (this.castT < 1) {
      const t = this.castT, k = t < 0.25 ? t / 0.25 : 1 - (t - 0.25) / 0.75;
      rx = 0.75 * this.castPow * (t < 0.25 ? 1 - k * 1.9 : 0) - 0.5 * this.castPow * (t < 0.25 ? 0 : k);
      oz = -0.08 * (t < 0.25 ? k : 1 - (t - 0.25) / 0.75) * this.castPow;
    }
    if (this.state === 'fight') { rx += 0.25 * this.T + Math.sin(this.G.time * 23) * 0.006 * this.T; oy -= 0.02 * this.T; }
    if (this.state === 'take') rx += 0.05;
    return { rx, oy, oz };
  }

  // ------------------------------------------------------------ spear and arrows
  // A spear thrust: a fish on the line of the thrust is taken; through the surface it splashes and
  // scares the fish nearby. Returns true when the thrust hit fish or water (nothing else to hit).
  spearStrike(eye, dir, range) {
    const G = this.G, FS = G.fish;
    this.lastSpear = false;
    if (!FS) return false;
    const hit = FS.hitTest(eye, dir, range, 0.07);
    const lvl = waterLevelAt(eye.x + dir.x * 1.5, eye.z + dir.z * 1.5);
    let surf = null;
    if (eye.y > lvl && dir.y < -0.05) {
      const t = (lvl - eye.y) / dir.y;
      if (t < (hit ? hit.t : range)) { surf = _u.copy(eye).addScaledVector(dir, t); if (depthAt(surf.x, surf.z) < 0.03) surf = null; }
    }
    if (surf) { G.fx.splash(surf, 0.14); G.audio.play('splash_small', { position: surf, volume: 0.6, pitch: 1.2 }); }
    if (hit) {
      const f = hit.fish;
      _v.copy(f.pos);
      G.fx.impact(_v, null, 'flesh');
      G.audio.play('hit_flesh', { position: _v, volume: 0.6, pitch: 1.4 });
      G.gamepad?.rumble(0.3, 0.3, 90);
      this.catchFish(f.id, f.kg, 'spear', f);
      FS.scare(_v, 5, 1);
      this.lastSpear = true;
      return true;
    }
    if (surf) { FS.scare(_w.copy(eye).addScaledVector(dir, range), 3.5, 0.9); return true; }
    if (G.player.underwater) { FS.scare(_w.copy(eye).addScaledVector(dir, range), 3, 0.8); }
    return false;
  }

  // An arrow in or near the water: true if it went through a fish (the arrow comes back with it).
  arrowHit(p, dir, dist) {
    const FS = this.G.fish;
    if (!FS) return false;
    const hit = FS.hitTest(p, dir, dist, 0.05); // broadhead + shaft width
    if (!hit) return false;
    const f = hit.fish;
    this.G.audio.play('arrow_hit', { position: f.pos, volume: 0.5, pitch: 1.3 });
    this.catchFish(f.id, f.kg, 'bow', f);
    this.G.giveItem('arrow', 1, true);
    FS.scare(f.pos, 5, 1);
    return true;
  }

  // ------------------------------------------------------------ the catch
  catchFish(id, kg, method, fish = null, quiet = false) {
    const G = this.G, sp = FISH[id];
    kg = Math.round(kg * 1000) / 1000;
    const where = fish ? fish.pos.clone() : G.player.pos.clone();
    if (fish) G.fish.remove(fish);
    const n = kg < 0.5 ? 1 : clamp(Math.round(kg / 1.1), 1, 12);
    const left = G.giveItem('raw_fish', n, true);
    if (left > 0) { G.ui.notify('Inventory full. The fish is on the ground.', 'warn'); G.interact.spawnPickup('raw_fish', left, this.groundNear()); }
    const e = this.log[id] || (this.log[id] = { n: 0, best: 0 });
    const isNew = e.n === 0, isBest = !isNew && kg > e.best;
    e.n++; e.best = Math.max(e.best, kg);
    G.stats.fishCaught = (G.stats.fishCaught || 0) + 1;
    if (kg > (G.stats.biggestFish || 0)) { G.stats.biggestFish = kg; G.stats.biggestFishName = sp.name; }
    G.fish?.addPressure(where.x, where.z, method === 'trap' ? 0.4 : 1);
    const len = fishLength(id, kg), sub = `${fmtWeight(kg)} · ${Math.round(len * 100)} cm`;
    if (!quiet) {
      if (isNew) G.ui.notify(`New species: ${sp.name}|${sub}`, 'catch');
      else if (isBest) G.ui.notify(`Personal best: ${sp.name}|${sub}`, 'catch');
      else G.ui.notify(`${sp.name} · ${fmtWeight(kg)}`, 'item', 'raw_fish');
      G.audio.play('fish_flop', { volume: 0.7 });
      if (method !== 'trap') this.showTrophy(id, kg);
    }
    G.ui.setCatchLog?.(this.logModel());
    const species = Object.keys(this.log).length;
    G.bus.emit('fish:caught', { species: id, weight: kg, method, newSpecies: isNew, speciesCount: species, speciesTotal: FISH_IDS.length, total: G.stats.fishCaught });
    return n;
  }

  groundNear() {
    const P = this.G.player, f = P.forward(_w);
    for (let d = 1; d < 6; d++) {
      const x = P.pos.x - f.x * d * 0.6, z = P.pos.z - f.z * d * 0.6;
      if (depthAt(x, z) < 0.05) return new THREE.Vector3(x, heightAt(x, z), z);
    }
    return new THREE.Vector3(P.pos.x, Math.max(heightAt(P.pos.x, P.pos.z), waterLevelAt(P.pos.x, P.pos.z)), P.pos.z);
  }

  // Hold the fish up to the camera for a moment, still kicking.
  showTrophy(id, kg) {
    const W = this.G.weapons;
    if (this.trophy) { W.vm.remove(this.trophy.mesh); this.trophy = null; }
    const mesh = makeFishMesh(id, kg);
    const len = fishLength(id, kg);
    mesh.position.set(-0.05 - len * 0.22, -0.1, -(0.34 + len * 0.68));   // held up left of the rod
    mesh.rotation.set(0.1, Math.PI / 2 + 0.3, -0.25);
    mesh.frustumCulled = false; mesh.castShadow = false;
    W.vm.add(mesh);
    this.trophy = { mesh, t: 0, len };
  }
  updateTrophy(dt) {
    const T = this.trophy;
    if (!T) return;
    T.t += dt;
    const sw = T.mesh.userData.swim, k = Math.max(0, 1 - T.t / 2.4);
    sw.x += dt * (9 + 6 * k); sw.y = 0.03 + 0.07 * k * (0.6 + 0.4 * Math.sin(T.t * 3)); sw.z = Math.sin(T.t * 7) * 0.12 * k;
    const out = Math.max(0, T.t - 2.1) / 0.4;
    T.mesh.position.y = -0.1 - out * out * 0.5 + (1 - Math.min(1, T.t / 0.25)) * -0.25;
    if (T.t > 2.5 || this.G.player.dead) { this.G.weapons.vm.remove(T.mesh); T.mesh.material.dispose(); this.trophy = null; }
  }

  logModel() {
    return FISH_IDS.map((id) => ({ id, name: FISH[id].name, n: this.log[id]?.n || 0, best: this.log[id]?.best || 0, bestText: this.log[id] ? fmtWeight(this.log[id].best) : '' }));
  }

  // ------------------------------------------------------------ traps
  // Placement: in water 0.3-1.8 m deep, out of the surf, a few metres from other traps.
  placeTrap(input, ghost, slot) {
    const G = this.G, P = G.player;
    const f = P.forward(_v); f.y = 0; f.normalize();
    const x = P.pos.x + f.x * 2.2, z = P.pos.z + f.z * 2.2;
    const d = depthAt(x, z), y = heightAt(x, z);
    const far = this.traps.every((t) => Math.hypot(t.x - x, t.z - z) > 2.5);
    const ok = d >= 0.3 && d <= 1.8 && far;
    ghost.position.set(x, y, z);
    ghost.rotation.y = Math.atan2(f.x, f.z);
    ghost.traverse((o) => { if (o.isMesh) o.material.color?.setHex(ok ? 0xffffff : 0xff5555); });
    this.placeHud = { label: ok ? 'Place fish trap' : d < 0.3 ? 'Needs water 30 cm deep or more' : d > 1.8 ? 'Too deep for a trap' : 'Too close to another trap', sub: 'Small fish swim in and cannot find the way out', prompt: ok ? 'place' : null };
    if (input.mouse.leftPressed && ok) {
      this.addTrap(x, z, ghost.rotation.y, [], TRAP_ROLL * rand(0.5, 1));
      G.inventory.removeAt(slot, 1);
      G.audio.play('trap_check', { position: ghost.position, volume: 0.7 });
      G.fx.splash(_v.set(x, waterLevelAt(x, z), z), 0.15);
      G.ui.notify('Fish trap set. Check it now and then.', 'info', 'fish_trap');
      G.stats.trapsSet = (G.stats.trapsSet || 0) + 1;
    }
  }

  addTrap(x, z, rot, fish = [], t = TRAP_ROLL) {
    const G = this.G;
    const mesh = this.makeTrapMesh();
    const y = heightAt(x, z);
    mesh.position.set(x, y, z); mesh.rotation.y = rot;
    G.scene.add(mesh);
    const trap = { x, z, y, rot, fish: fish.map((a) => [a[0], a[1]]), t, mesh, live: [] };
    const lvl = waterLevelAt(x, z);
    trap.item = G.interact.register({
      type: 'trap', mesh, pos: new THREE.Vector3(x, Math.min(lvl - 0.05, y + 0.6), z), radius: 0.9, reach: 3.4,
      label: () => (trap.fish.length ? `Empty the fish trap (${trap.fish.length} fish)` : 'Pick up the fish trap (empty)'),
      onUse: () => this.useTrap(trap),
    });
    this.traps.push(trap);
    return trap;
  }

  useTrap(trap) {
    const G = this.G;
    G.audio.play('trap_check', { position: trap.mesh.position, volume: 0.8 });
    if (!trap.fish.length) {
      if (G.inventory.add('fish_trap', 1) > 0) { G.ui.notify('Inventory full', 'warn'); return; }
      this.removeTrap(trap);
      G.ui.notify('Picked up the fish trap', 'item', 'fish_trap');
      return;
    }
    const counts = {};
    let raw = 0;
    for (const [id, kg] of trap.fish) { raw += this.catchFish(id, kg, 'trap', null, true); counts[id] = (counts[id] || 0) + 1; }
    for (const f of trap.live) G.fish.remove(f);
    trap.live = [];
    trap.fish = [];
    trap.t = TRAP_ROLL * rand(0.7, 1.3);
    const what = Object.entries(counts).map(([id, n]) => `${n} ${FISH[id].name.toLowerCase()}`).join(', ');
    G.ui.notify(`Trap: ${what}`, 'item', 'fish_trap');
    G.ui.notify(`+${raw} Raw Fish`, 'item', 'raw_fish');
    G.audio.play('fish_flop', { volume: 0.6 });
  }

  removeTrap(trap) {
    for (const f of trap.live) this.G.fish?.remove(f);
    this.G.interact.remove(trap.item);
    this.G.scene.remove(trap.mesh);
    const i = this.traps.indexOf(trap); if (i >= 0) this.traps.splice(i, 1);
  }

  // Every minute and a half or so a trap may take a small fish of the kinds living there; the ones in
  // it swim about inside where you can see them.
  updateTraps(dt) {
    const G = this.G, P = G.player;
    if (G.state !== 'playing' || !P) return;
    for (const trap of this.traps) {
      trap.t -= dt;
      if (trap.t <= 0) {
        trap.t = TRAP_ROLL * rand(0.75, 1.3);
        // fish wander in from the slightly deeper water around it
        const hab = habitatAt(trap.x, trap.z);
        if (hab) hab.depth += 0.5;
        if (hab && trap.fish.length < TRAP_CAP && Math.random() < 0.6) {
          const id = pickSpecies(hab, Math.random, (sp, sid) => (sp.trap || 0) * (fishLength(sid, sp.min) <= TRAP_FISH_LEN ? 1 : 0));
          if (id) {
            const sp = FISH[id], maxKg = Math.min(sp.max, sp.k * TRAP_FISH_LEN ** 3 * 1e3);
            trap.fish.push([id, clamp(rollWeight(id, Math.random, 0.6), sp.min, maxKg)]);
          }
        }
      }
      // the fish inside, shown when you are close
      const near = Math.hypot(P.pos.x - trap.x, P.pos.z - trap.z) < 120 && G.fish;
      if (near && trap.live.length < trap.fish.length) {
        for (let i = trap.live.length; i < trap.fish.length; i++) {
          const [id, kg] = trap.fish[i];
          const f = G.fish.spawnLoose(id, kg, new THREE.Vector3(trap.x, trap.y + 0.22, trap.z));
          f.mode = 'trap';
          f.trap = { x: trap.x, y: trap.y + 0.2, z: trap.z, rot: trap.rot, len: 0.2, r: 0.06 };
          trap.live.push(f);
        }
      } else if (!near && trap.live.length) { for (const f of trap.live) G.fish?.remove(f); trap.live = []; }
    }
  }

  // ------------------------------------------------------------ save
  serialize() {
    return { log: this.log, baited: this.baited, traps: this.traps.map((t) => [+t.x.toFixed(2), +t.z.toFixed(2), +t.rot.toFixed(3), t.fish.map(([id, kg]) => [id, +kg.toFixed(3)]), Math.round(t.t)]) };
  }
  load(s) {
    this.reset();
    if (!s) return;
    for (const [id, e] of Object.entries(s.log || {})) if (FISH[id] && e) this.log[id] = { n: e.n | 0, best: +e.best || 0 };
    this.baited = !!s.baited;
    for (const t of s.traps || []) if (Array.isArray(t)) this.addTrap(+t[0], +t[1], +t[2] || 0, (t[3] || []).filter((a) => FISH[a?.[0]]), t[4] ?? TRAP_ROLL);
    this.G.ui.setCatchLog?.(this.logModel());
  }
  reset() {
    this.cancel();
    for (const t of [...this.traps]) this.removeTrap(t);
    this.log = {};
    this.baited = false;
    if (this.trophy) { this.G.weapons.vm.remove(this.trophy.mesh); this.trophy = null; }
    this.G.ui.setCatchLog?.(this.logModel());
  }
}

