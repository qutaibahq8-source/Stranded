// Realistic skinned humans: the Red Tide smugglers (third person) and the player's first-person arms.
// The GLBs (web/assets/chars) carry baked clips; everything procedural sits on top of them here:
// speed-matched locomotion blending, upper-body aim, two-bone arm IK onto weapon grip points,
// additive hit flinches, recoil, death with ground conform, weapon drop, LOD switching and hit spheres.
//
// Conventions: metres, +Y up, models face +Z. Agent yaw 0 faces +Z, positive yaw turns toward +X.
// Weapons (web/assets/weapons): origin = right-hand grip, barrel/edge along +Z, up +Y, gun's right side -X.
import * as THREE from 'three';
import { cloneSkinned, cloneAsset, hasAsset } from './assets.js';
import { damp, clamp, angleDiff, smoothstep } from './util/noise.js';

export const SMUGGLER_MODELS = ['chars/smuggler_a', 'chars/smuggler_b', 'chars/smuggler_c'];
export const BOSS_MODEL = 'chars/boss';
export const FP_ARMS_MODEL = 'chars/fp_arms';
export const charactersReady = () => SMUGGLER_MODELS.every(hasAsset);

// clothing tints for the grey-normalised shirt / trouser textures (material.color multiplies them)
export const SHIRT_TINTS = [0xb0533f, 0x3f7f78, 0xb89346, 0x6a8aa6, 0xc4775c, 0x9c8b63, 0x5c6442, 0x2b2b2d, 0xd8d2c0];
export const PANTS_TINTS = [0x8c7b58, 0x50553a, 0x242528, 0x3e4654, 0x5a4a36];

// ------------------------------------------------------------------ weapon grips
// Hand frames in weapon space: f = metacarpal direction (wrist -> knuckles), n = palm normal (palm -> held object).
// `at` names the empty the palm closes around (origin = the right-hand grip). `off` nudges the palm centre (weapon space).
export const GRIPS = {
  rifle: { r: { f: [0, -0.62, 0.78], n: [1, 0, 0.05], at: null }, l: { f: [-0.5, 0.05, 0.86], n: [-0.25, 1, 0], at: 'grip_l', off: [0.012, -0.014, -0.17] } },
  pistol: { r: { f: [0, -0.33, 0.94], n: [1, 0, 0], at: null }, l: { f: [0.05, -0.55, 0.83], n: [-1, 0.15, 0], at: 'grip_l', off: [0.03, -0.012, 0.004] } },
  hatchet: { r: { f: [0, -0.15, 1], n: [1, 0, 0], at: null } },
  machete: { r: { f: [0, -0.15, 1], n: [1, 0, 0], at: null } },
};
export const WEAPON_MODELS = { rifle: 'weapons/rifle', pistol: 'weapons/pistol', hatchet: 'weapons/hatchet', machete: 'weapons/machete' };

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3();
const _p = new THREE.Vector3(), _e = new THREE.Vector3(), _u1 = new THREE.Vector3(), _u2 = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _eul = new THREE.Euler();
const UP = new THREE.Vector3(0, 1, 0), _fwd = new THREE.Vector3(), _left = new THREE.Vector3(), _camQ = new THREE.Quaternion();

export function boneMap(root) { const m = {}; root.traverse((o) => { if (o.isBone && !m[o.name]) m[o.name] = o; }); return m; }

function frameQuat(f, n, out = new THREE.Quaternion()) {
  const x = _u1.fromArray(f).normalize();
  const z = _u2.fromArray(n); z.addScaledVector(x, -z.dot(x)).normalize();
  const y = _v.crossVectors(z, x);
  return out.setFromRotationMatrix(_m.makeBasis(x, y, z));
}

// world-space rotation R applied to a bone (parents must be up to date)
function rotateBoneWorld(bone, R) {
  bone.parent.getWorldQuaternion(_qp); bone.getWorldQuaternion(_qb);
  bone.quaternion.copy(_qp.invert().multiply(R).multiply(_qb));
  bone.updateMatrixWorld(true);
}
function setBoneWorldQuat(bone, Q) {
  bone.parent.getWorldQuaternion(_qp);
  bone.quaternion.copy(_qp.invert().multiply(Q));
  bone.updateMatrixWorld(true);
}

// Analytic two-bone IK: elbow bends toward `pole` (world direction), wrist lands on `target`.
function solveTwoBone(upper, mid, end, target, pole) {
  const a = upper.getWorldPosition(_a), b = mid.getWorldPosition(_b), c = end.getWorldPosition(_c);
  const lab = a.distanceTo(b), lbc = b.distanceTo(c);
  const dir = _d.subVectors(target, a); let d = dir.length(); dir.divideScalar(d || 1);
  d = clamp(d, Math.abs(lab - lbc) + 1e-3, lab + lbc - 1e-3);
  const x = (lab * lab - lbc * lbc + d * d) / (2 * d), h = Math.sqrt(Math.max(0, lab * lab - x * x));
  const perp = _p.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0).addScaledVector(dir, -dir.y);
  perp.normalize();
  const elbow = _e.copy(a).addScaledVector(dir, x).addScaledVector(perp, h);
  rotateBoneWorld(upper, _q.setFromUnitVectors(_u1.subVectors(b, a).normalize(), _u2.subVectors(elbow, a).normalize()));
  const b2 = mid.getWorldPosition(_b), c2 = end.getWorldPosition(_c);
  const reach = _t.copy(a).addScaledVector(dir, d);
  rotateBoneWorld(mid, _q.setFromUnitVectors(_u1.subVectors(c2, b2).normalize(), _u2.subVectors(reach, b2).normalize()));
}

// Put the hand at (pos, quat) via IK, sharing half of the wrist twist with the forearm (no candy-wrapper wrists).
function placeHand(H, pos, quat, pole) {
  solveTwoBone(H.upper, H.mid, H.end, pos, pole);
  // twist split: required hand-local rotation vs rest, twist about the forearm axis goes half into the forearm
  H.mid.getWorldQuaternion(_q2);
  const loc = _qi.copy(_q2).invert().multiply(quat); // hand local
  const delta = _q.copy(loc).multiply(_qb.copy(H.restEnd).invert());
  const ax = _w.copy(H.end.position).normalize();
  const dt = delta.x * ax.x + delta.y * ax.y + delta.z * ax.z;
  const tw = _qb.set(ax.x * dt, ax.y * dt, ax.z * dt, delta.w).normalize();
  _qp.identity().slerp(tw, 0.5);
  H.mid.quaternion.multiply(_qp); H.mid.updateMatrixWorld(true);
  setBoneWorldQuat(H.end, quat);
}

// hand calibration: anatomical frame (f, palm normal) relative to the hand bone, measured in the bind pose
function calibrateHands(model, B) {
  let sk = null; model.traverse((o) => { if (!sk && o.isSkinnedMesh) sk = o.skeleton; });
  sk?.pose(); model.updateMatrixWorld(true);
  const out = {};
  for (const s of ['l', 'r']) {
    const H = B['hand_' + s].getWorldPosition(new THREE.Vector3()), M = B['middle_01_' + s].getWorldPosition(new THREE.Vector3());
    const I = B['index_01_' + s].getWorldPosition(new THREE.Vector3()), P = B['pinky_01_' + s].getWorldPosition(new THREE.Vector3());
    const f = M.clone().sub(H).normalize(), side = I.clone().sub(P).normalize();
    const n = new THREE.Vector3().crossVectors(f, side).multiplyScalar(s === 'r' ? -1 : 1);
    const A = frameQuat(f.toArray(), n.toArray());
    const Qb = B['hand_' + s].getWorldQuaternion(new THREE.Quaternion());
    const len = H.distanceTo(M);
    out[s] = {
      O: Qb.clone().invert().multiply(A), Oinv: A.clone().invert().multiply(Qb),
      palm: new THREE.Vector3(len * 0.74, 0, 0.03), len,
      upper: B['upperarm_' + s], mid: B['lowerarm_' + s], end: B['hand_' + s], restEnd: B['hand_' + s].quaternion.clone(),
    };
  }
  return out;
}

// extra finger wrap (radians at the middle joint) for first-person support hands
const WRAP = { rifle: { l: 0.55 } }, WRAP_W = [0.7, 1, 0.75];
// cached per-clip data: finger pose quaternions and additive clips
const fingerCache = new WeakMap(), additiveCache = new WeakMap();
function fingerPose(clip) {
  if (!clip) return null;
  if (fingerCache.has(clip)) return fingerCache.get(clip);
  const pose = {};
  for (const tr of clip.tracks) {
    const m = /^((thumb|index|middle|ring|pinky)_0\d_[lr])\.quaternion$/.exec(tr.name);
    if (m) pose[m[1]] = new THREE.Quaternion().fromArray(tr.values, 0);
  }
  fingerCache.set(clip, pose);
  return pose;
}
function additive(clip) {
  if (!clip) return null;
  if (!additiveCache.has(clip)) { const c = THREE.AnimationUtils.makeClipAdditive(clip.clone()); c.name = clip.name + '_add'; additiveCache.set(clip, c); }
  return additiveCache.get(clip);
}
// one-shot clips were baked loop-closed (last key == first key); drop that final key so a clamped
// clip (death) holds its real end pose instead of snapping back toward standing
const oneShotCache = new WeakMap();
function oneShot(clip) {
  if (!oneShotCache.has(clip)) {
    const c = clip.clone();
    let tEnd = 0;
    for (const t of c.tracks) if (t.times.length > 2) tEnd = Math.max(tEnd, t.times[t.times.length - 2]);
    if (tEnd > 0) { for (const t of c.tracks) t.trim(0, tEnd); c.resetDuration(); }
    oneShotCache.set(clip, c);
  }
  return oneShotCache.get(clip);
}

// weapon model + its named points (in the weapon's own frame)
export function makeWeapon(kind) {
  const key = WEAPON_MODELS[kind];
  const obj = key ? cloneAsset(key) : null;
  if (!obj) return null;
  obj.updateMatrixWorld(true);
  const pts = {}, parts = {};
  const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
  obj.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; return; }
    if (['bolt', 'bolt_body', 'slide', 'hammer', 'mag'].includes(o.name) && !parts[o.name]) parts[o.name] = o;
    if (!o.children.length && o !== obj) pts[o.name] = o.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
  });
  // GLTFLoader renames the duplicate 'scope' node to scope_1
  const scopes = []; obj.traverse((o) => { if (/^scope(_\d+)?$/.test(o.name)) scopes.push(o); });
  for (const p of Object.values(parts)) p.userData.rest = { p: p.position.clone(), q: p.quaternion.clone() };
  return { obj, kind, pts, parts, scopes, muzzle: obj.getObjectByName('muzzle') };
}

// hand target (bone world position + quaternion) for a weapon at world (P, Q)
const gripQCache = {};
function gripTarget(cal, kind, side, P, Q, pts, outPos, outQ) {
  const g = GRIPS[kind]?.[side];
  if (!g) return false;
  const key = kind + side;
  const Aw = gripQCache[key] || (gripQCache[key] = frameQuat(g.f, g.n));
  const Ad = _q2.copy(Q).multiply(Aw);
  const at = _v.copy(g.at && pts[g.at] ? pts[g.at] : _v.set(0, 0, 0));
  if (g.off) at.add(_w.fromArray(g.off));
  const grip = at.applyQuaternion(Q).add(P);
  outPos.copy(cal.palm).applyQuaternion(Ad).negate().add(grip);
  outQ.copy(Ad).multiply(cal.Oinv);
  return true;
}

// ================================================================== third-person character
export class CharacterRig {
  constructor(modelKey, opts = {}) {
    this.root = new THREE.Group(); this.root.name = 'char';
    const model = cloneSkinned(modelKey, true);
    this.ok = !!model;
    if (!model) return;
    this.model = model; this.root.add(model);
    this.scale = opts.scale || 1; model.scale.setScalar(this.scale);
    const rnd = opts.rnd || Math.random;
    this.lod0 = []; this.lod1 = []; this.mats = {};
    model.traverse((o) => {
      if (o.userData.locomotion) this.loco = o.userData.locomotion;
      if (!o.isMesh) return;
      o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true;
      (o.name.endsWith('_lod1') ? this.lod1 : this.lod0).push(o);
      const role = o.material.name;
      (this.mats[role] ||= new Set()).add(o.material);
    });
    this.lodLevel = -1; this.setLod(0);
    // tint
    const tint = (role, hex) => { for (const m of this.mats[role] || []) m.color.setHex(hex); };
    if (opts.shirt != null) tint('shirt', opts.shirt);
    if (opts.pants != null) tint('pants', opts.pants);
    for (const m of this.mats.body || []) m.color.offsetHSL(0, 0, (rnd() - 0.5) * 0.06);
    this.B = boneMap(model);
    this.cal = calibrateHands(model, this.B);
    this.headFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.B.head.getWorldQuaternion(new THREE.Quaternion()).invert());
    // animation
    const clips = model.userData.animations || [];
    const C = (n) => clips.find((c) => c.name === n);
    this.mixer = new THREE.AnimationMixer(model);
    const act = (n, loop = true) => { let c = C(n); if (!c) return null; if (!loop) c = oneShot(c); const a = this.mixer.clipAction(c); if (!loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } return a; };
    this.A = { idle: act('idle'), walk: act('walk'), run: act('run'), sprint: act('sprint'), aim: act('pistol_aim'), death: act('death', false) };
    for (const k of ['idle', 'walk', 'run', 'sprint', 'aim']) { const a = this.A[k]; if (a) { a.play(); a.setEffectiveWeight(k === 'idle' ? 1 : 0); } }
    for (const k of ['walk', 'run', 'sprint']) if (this.A[k]) this.A[k].timeScale = 0; // driven by the shared gait phase
    if (this.A.idle) { this.A.idle.setDuration(this.A.idle.getClip().duration * (0.9 + rnd() * 0.25)); this.A.idle.time = rnd() * this.A.idle.getClip().duration; }
    this.hitActs = {};
    for (const n of ['hit_chest', 'hit_head']) { const c = additive(C(n)); if (c) { const a = this.mixer.clipAction(c); a.blendMode = THREE.AdditiveAnimationBlendMode; a.setLoop(THREE.LoopOnce, 1); this.hitActs[n] = a; } }
    this.grip = fingerPose(C('pistol_aim'));
    this.loco ||= { walk: { speed: 1.6, phase: 0.18, duration: 1.03 }, run: { speed: 4.1, phase: 0.28, duration: 0.7 }, sprint: { speed: 8.2, phase: 0.85, duration: 0.67 } };
    this.phase = rnd(); this.w = { idle: 1, walk: 0, run: 0, sprint: 0, aim: 0 };
    // state
    this.last = null; this.vel = new THREE.Vector3(); this.speed = 0; this.legYaw = 0; this.back = 0;
    this.raise = 0; this.aimYaw = 0; this.aimPitch = 0; this.look = 0; this.kick = 0; this.flinch = 0; this.flinchDir = 1;
    this.dead = false; this.deathT = 0; this.skipT = 0; this.updated = false;
    // weapon
    this.weaponKind = opts.weapon || 'rifle';
    this.weapon = makeWeapon(this.weaponKind);
    if (this.weapon) this.root.add(this.weapon.obj);
    this.gunP = new THREE.Vector3(); this.gunQ = new THREE.Quaternion();
    this.spheres = [];
    this.mixer.update(0);
  }

  setLod(level) {
    if (level === this.lodLevel) return;
    this.lodLevel = level;
    for (const m of this.lod0) m.visible = level === 0;
    for (const m of this.lod1) m.visible = level === 1;
    if (!this.lod1.length) for (const m of this.lod0) m.visible = true;
  }

  // ---- locomotion: idle / walk / run / sprint weights from the measured ground speed, phase-locked so feet do not slide
  locomotion(dt, facingYaw, elapsed = dt) {
    const L = this.loco;
    const p = this.root.getWorldPosition(_c);
    if (!this.last) this.last = p.clone();
    if (elapsed > 0) { _v.subVectors(p, this.last).divideScalar(elapsed); _v.y = 0; if (_v.lengthSq() > 400) _v.set(0, 0, 0); this.vel.lerp(_v, 1 - Math.exp(-10 * dt)); }
    this.last.copy(p);
    const s = Math.hypot(this.vel.x, this.vel.z);
    this.speed = s;
    // move direction relative to facing: legs turn toward it (±80°), backwards = reversed walk
    let rel = s > 0.3 ? angleDiff(facingYaw, Math.atan2(this.vel.x, this.vel.z)) : 0;
    let back = 0;
    if (Math.abs(rel) > 1.9) { back = 1; rel = angleDiff(0, rel + Math.PI); }
    this.back = damp(this.back, back, 8, dt);
    this.legYaw = damp(this.legYaw, clamp(rel, -1.4, 1.4) * smoothstep(0.3, 0.8, s), 8, dt);
    const wMove = smoothstep(0.12, 0.7, s);
    const wRun = smoothstep(L.walk.speed + 0.25, L.run.speed - 0.4, s) * (1 - this.back);
    const wSprint = smoothstep(L.run.speed + 0.4, L.run.speed + 2.4, s) * (1 - this.back);
    const tw = { walk: wMove * (1 - wRun), run: wMove * wRun * (1 - wSprint), sprint: wMove * wRun * wSprint };
    // cycles per second that keep each clip's planted foot at the true ground speed
    const sp = Math.max(s, 0.6);
    const rate = (k) => sp / L[k].speed / L[k].duration;
    const tot = tw.walk + tw.run + tw.sprint || 1;
    const cps = (tw.walk * rate('walk') + tw.run * rate('run') + tw.sprint * rate('sprint')) / tot;
    this.phase = (this.phase + cps * dt * (this.back > 0.5 ? -1 : 1) + 10) % 1;
    const aimStill = this.raise * (1 - wMove);
    for (const k of ['walk', 'run', 'sprint']) {
      const a = this.A[k]; if (!a) continue;
      this.w[k] = damp(this.w[k], tw[k], 10, dt);
      a.setEffectiveWeight(this.w[k]);
      a.time = ((this.phase + L[k].phase) % 1) * L[k].duration;
    }
    this.w.aim = damp(this.w.aim, this.A.aim ? aimStill : 0, 6, dt);
    this.w.idle = Math.max(0, 1 - this.w.walk - this.w.run - this.w.sprint - this.w.aim);
    this.A.idle?.setEffectiveWeight(this.w.idle);
    this.A.aim?.setEffectiveWeight(this.w.aim);
  }

  // ---- per frame. o = { yaw, raise (0 carry .. 1 aimed), aimYaw, aimPitch, headYaw, dist, inView }
  update(dt, o) {
    if (!this.ok) return;
    this.root.rotation.set(0, o.yaw, 0);
    this.root.updateWorldMatrix(true, false);
    this.setLod(o.dist > 24 ? 1 : o.dist < 20 ? 0 : this.lodLevel);
    // cull: skip the mixer and IK when off-screen or far away (time accumulates and is caught up later)
    this.skipT += dt;
    const far = o.dist > 120;
    if (!o.inView || (far && this.skipT < 0.25)) { this.updated = false; return; }
    const elapsed = this.skipT; dt = Math.min(elapsed, 0.25); this.skipT = 0; this.updated = true;
    this.raise = damp(this.raise, o.raise, o.raise > this.raise ? 7 : 3, dt);
    this.aimYaw = this.aimYaw + angleDiff(this.aimYaw, o.aimYaw) * (1 - Math.exp(-12 * dt));
    this.aimPitch = damp(this.aimPitch, o.aimPitch, 10, dt);
    this.kick = damp(this.kick, 0, 14, dt); this.flinch = damp(this.flinch, 0, 6, dt);
    this.locomotion(dt, o.yaw, elapsed);
    this.blade = damp(this.blade || 0, (this.weaponKind === 'rifle' ? -0.55 : -0.15) * smoothstep(0.2, 0.9, this.raise), 6, dt);
    this.model.rotation.y = this.legYaw + this.blade;
    this.mixer.update(dt);
    this.root.updateMatrixWorld(true);
    if (far && this.placed) return;
    this.placed = true;
    this.upperBody(dt, o);
  }

  upperBody(dt, o) {
    const B = this.B, r = this.raise, sc = this.scale, kind = this.weaponKind;
    // fingers wrapped round the weapon
    if (this.grip && this.weapon) for (const [n, q] of Object.entries(this.grip)) B[n]?.quaternion.copy(q);
    const modelYaw = o.yaw + this.legYaw + (this.blade || 0);
    const mf = _fwd.set(Math.sin(modelYaw), 0, Math.cos(modelYaw)), ml = _left.set(mf.z, 0, -mf.x);
    // 1) torso lean: the clips lean a lot (pistol ready stance); hold a natural lean instead
    const lean = 0.07 + 0.06 * r + 0.14 * this.w.run + 0.2 * this.w.sprint + this.flinch * 0.2 * this.flinchDir;
    const pel = B.pelvis.getWorldPosition(_t), nk = B.neck_01.getWorldPosition(_v).sub(pel);
    const corr = clamp(lean - Math.atan2(nk.dot(mf), nk.y), -0.8, 0.8);
    for (const [n, w] of [['spine_01', 0.3], ['spine_02', 0.35], ['spine_03', 0.35]]) rotateBoneWorld(B[n], _q.setFromAxisAngle(ml, corr * w));
    // 2) the spine turns the chest toward the aim (keeping most of a bladed rifle stance)
    const relaxed = r <= 0.05;
    const aimW = smoothstep(0, 0.6, r);
    // measure where the shoulders actually face (the clips twist the torso) and correct toward the wanted chest yaw
    const chestYaw = relaxed ? modelYaw : this.aimYaw + (this.blade || 0) * 0.7;
    const sl = B.upperarm_l.getWorldPosition(_t).sub(B.upperarm_r.getWorldPosition(_v));
    const curChest = Math.atan2(-sl.z, sl.x); // forward = sl x up
    const moving = this.w.walk + this.w.run + this.w.sprint;
    const yawErr = clamp(angleDiff(curChest, chestYaw), -1.4, 1.4) * (relaxed ? 1 - 0.75 * moving : 1);
    const left = _a.set(Math.cos(this.aimYaw), 0, -Math.sin(this.aimYaw));
    for (const [n, wy, wp] of [['spine_01', 0.25, 0.15], ['spine_02', 0.35, 0.25], ['spine_03', 0.4, 0.3]]) {
      _q.setFromAxisAngle(UP, yawErr * wy);
      _q2.setFromAxisAngle(left, -this.aimPitch * aimW * wp);
      rotateBoneWorld(B[n], _q2.multiply(_q));
    }
    // 3) neck + head turn to an absolute target: the aim, or the look-around when relaxed
    const headYaw = relaxed ? o.yaw + clamp(o.headYaw || 0, -1.2, 1.2) : this.aimYaw + angleDiff(this.aimYaw, o.yaw + (o.headYaw || 0)) * 0;
    const headPitch = relaxed ? -0.12 : this.aimPitch * aimW - 0.1 * (1 - aimW);
    let hf = _v.copy(this.headFwd).applyQuaternion(B.head.getWorldQuaternion(_q));
    const hy = clamp(angleDiff(Math.atan2(hf.x, hf.z), headYaw), -1.4, 1.4);
    rotateBoneWorld(B.neck_01, _q.setFromAxisAngle(UP, hy * 0.45));
    rotateBoneWorld(B.head, _q.setFromAxisAngle(UP, hy * 0.55));
    hf = _v.copy(this.headFwd).applyQuaternion(B.head.getWorldQuaternion(_q));
    const hl = _w.set(hf.z, 0, -hf.x).normalize();
    const hc = clamp(headPitch - Math.asin(clamp(hf.y, -1, 1)), -0.9, 0.9);
    rotateBoneWorld(B.neck_01, _q.setFromAxisAngle(hl, -hc * 0.4));
    rotateBoneWorld(B.head, _q.setFromAxisAngle(hl, -hc * 0.6));
    // shoulder protraction: the support shoulder reaches forward for a rifle forend
    if (kind === 'rifle' && this.weapon) rotateBoneWorld(B.clavicle_l, _q.setFromAxisAngle(UP, -0.35 * (0.4 + 0.6 * aimW)));
    if (!this.weapon) return;
    // weapon transform: low ready blended with the aimed pose
    const W = this.weapon;
    const fwd = _fwd.set(Math.sin(this.aimYaw), 0, Math.cos(this.aimYaw)).clone(), lf = left.clone();
    const aimQ = _qi.setFromEuler(_eul.set(-this.aimPitch, this.aimYaw, 0, 'YXZ'));
    const P1 = _c, Q1 = new THREE.Quaternion(); // aimed
    if (kind === 'rifle') {
      // butt in the right shoulder pocket, barrel along the aim
      B.upperarm_r.getWorldPosition(P1); B.neck_01.getWorldPosition(_t);
      P1.lerp(_t, 0.42).addScaledVector(fwd, 0.03 * sc).y -= 0.02 * sc;
      Q1.copy(aimQ).multiply(_q.setFromAxisAngle(_w.set(0, 0, 1), -0.05));
      P1.sub(_d.copy(W.pts.butt || _d.set(0, 0, -0.24)).applyQuaternion(Q1));
    } else {
      B.neck_01.getWorldPosition(P1);
      P1.addScaledVector(_d.set(0, 0, 1).applyQuaternion(aimQ), 0.5 * sc).y -= 0.14 * sc;
      P1.addScaledVector(lf, -0.04 * sc);
      Q1.copy(aimQ);
    }
    // low ready: rifle across the body muzzle down-left; pistol two-handed at the belly, muzzle down
    const P0 = _e, Q0 = new THREE.Quaternion();
    const by = o.yaw + this.legYaw * 0.5, bf = _d.set(Math.sin(by), 0, Math.cos(by)), bl = _w.set(bf.z, 0, -bf.x);
    B.spine_03.getWorldPosition(P0);
    if (kind === 'rifle') { P0.addScaledVector(bf, 0.2 * sc).addScaledVector(bl, -0.12 * sc).y -= 0.1 * sc; Q0.setFromEuler(_eul.set(0.42, by + 0.55, 0.25, 'YXZ')); }
    else { P0.addScaledVector(bf, 0.3 * sc).addScaledVector(bl, -0.03 * sc).y -= 0.24 * sc; Q0.setFromEuler(_eul.set(0.75, by + 0.12, 0, 'YXZ')); }
    const k = smoothstep(0, 1, r);
    this.gunP.lerpVectors(P0, P1, k); this.gunQ.slerpQuaternions(Q0, Q1, k);
    // recoil: back along the barrel and muzzle up
    if (this.kick > 0.001) {
      this.gunP.addScaledVector(_d.set(0, 0, -1).applyQuaternion(this.gunQ), 0.05 * this.kick);
      this.gunQ.multiply(_q.setFromAxisAngle(_w.set(1, 0, 0), -0.22 * this.kick));
    }
    // place the weapon (child of root, root has unit scale)
    W.obj.position.copy(this.gunP); this.root.worldToLocal(W.obj.position);
    this.root.getWorldQuaternion(_q); W.obj.quaternion.copy(_q.invert().multiply(this.gunQ));
    W.obj.updateMatrixWorld(true);
    // hands onto the grips
    const poleR = new THREE.Vector3(0, -1, 0).addScaledVector(lf, -0.8).addScaledVector(fwd, -0.3).normalize();
    const poleL = new THREE.Vector3(0, -1, 0).addScaledVector(lf, 0.6).addScaledVector(fwd, -0.2).normalize();
    const tp = new THREE.Vector3(), tq = new THREE.Quaternion();
    for (const [s, pole] of [['r', poleR], ['l', poleL]]) if (gripTarget(this.cal[s], kind, s, this.gunP, this.gunQ, W.pts, tp, tq)) placeHand(this.cal[s], tp, tq, pole);
    // cheek weld: tip the head onto the stock when shouldered
    if (kind === 'rifle' && r > 0.5) rotateBoneWorld(B.head, _q.setFromAxisAngle(fwd, 0.22 * smoothstep(0.5, 1, r)));
  }

  fire() { this.kick = 1; }
  hit(part, fromDir) {
    const a = this.hitActs[part === 'head' ? 'hit_head' : 'hit_chest'] || this.hitActs.hit_chest;
    if (a && !this.dead) { a.reset(); a.setEffectiveWeight(0.85); a.play(); }
    this.flinch = 1; this.flinchDir = fromDir ?? 1;
  }

  muzzleWorld(out) {
    const m = this.weapon?.muzzle;
    // an agent that has never been on screen has not posed its weapon yet: use a chest-height estimate
    if (m && this.placed) { m.updateWorldMatrix(true, false); return m.getWorldPosition(out); }
    return this.root.localToWorld(out.set(0, 1.4 * this.scale, 0.7));
  }

  // hit spheres from the live skeleton: [part, x, y, z, r]
  hitSpheres() {
    const B = this.B, s = this.scale, out = this.spheres; out.length = 0;
    if (!B.head) return out;
    const head = B.head.getWorldPosition(new THREE.Vector3()), neck = B.neck_01.getWorldPosition(new THREE.Vector3());
    const up = head.clone().sub(neck).normalize();
    const hc = head.clone().addScaledVector(up, 0.09 * s);
    out.push(['head', hc.x, hc.y, hc.z, 0.13 * s]);
    const c = B.spine_03.getWorldPosition(new THREE.Vector3()).lerp(neck, 0.25);
    out.push(['body', c.x, c.y, c.z, 0.21 * s]);
    for (const [n, r] of [['spine_01', 0.19], ['pelvis', 0.18]]) { const p = B[n].getWorldPosition(new THREE.Vector3()); out.push(['body', p.x, p.y, p.z, r * s]); }
    for (const sd of ['l', 'r']) {
      const th = B['thigh_' + sd].getWorldPosition(new THREE.Vector3()), ca = B['calf_' + sd].getWorldPosition(new THREE.Vector3()), ft = B['foot_' + sd].getWorldPosition(new THREE.Vector3());
      const m1 = th.clone().lerp(ca, 0.5), m2 = ca.clone().lerp(ft, 0.45);
      out.push(['body', m1.x, m1.y, m1.z, 0.1 * s], ['body', m2.x, m2.y, m2.z, 0.075 * s]);
    }
    return out;
  }

  // ---- death: clip falls backward, so turn to face the attacker first; weapon drops; body conforms to the ground
  die(fromPos, scene, groundAt) {
    if (this.dead || !this.ok) return;
    this.dead = true; this.deathT = 0;
    const p = this.root.position;
    this.deathYaw = fromPos ? Math.atan2(fromPos.x - p.x, fromPos.z - p.z) : this.root.rotation.y;
    for (const [k, a] of Object.entries(this.A)) if (a && k !== 'death') a.fadeOut(0.18);
    if (this.A.death) { this.A.death.reset(); this.A.death.setEffectiveWeight(1); this.A.death.fadeIn(0.12); this.A.death.play(); }
    this.groundAt = groundAt;
    // weapon falls out of the hands
    if (this.weapon && scene) {
      const g = this.weapon.obj;
      g.updateWorldMatrix(true, false);
      g.matrixWorld.decompose(g.position, g.quaternion, _v);
      scene.add(g);
      const gy = groundAt ? groundAt(g.position.x, g.position.z, g.position.y) : p.y;
      const yaw = new THREE.Euler().setFromQuaternion(g.quaternion, 'YXZ').y + (Math.random() - 0.5) * 0.8;
      const fwd = new THREE.Vector3(Math.sin(this.deathYaw), 0, Math.cos(this.deathYaw));
      const to = g.position.clone().addScaledVector(fwd, 0.25 + Math.random() * 0.3);
      to.y = (groundAt ? groundAt(to.x, to.z, g.position.y) : gy) + 0.035;
      const side = Math.random() < 0.5 ? 1 : -1;
      this.drop = { obj: g, t: 0, from: g.position.clone(), fromQ: g.quaternion.clone(), to, toQ: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, side * Math.PI / 2, 'YXZ')) };
      this.weapon = null;
    }
  }

  updateDeath(dt, o = {}) {
    if (!this.ok) return;
    this.deathT += dt;
    const t = this.deathT;
    // turn to face the attacker during the first moments of the fall
    const cur = this.root.rotation.y;
    const yaw = t < 0.45 ? cur + angleDiff(cur, this.deathYaw) * (1 - Math.exp(-9 * dt)) : cur;
    this.legYaw = damp(this.legYaw, 0, 8, dt); this.model.rotation.y = this.legYaw;
    // conform to the ground (body lies backward from the feet)
    let pitch = 0, roll = 0;
    if (this.groundAt && t > 0.9) {
      const p = this.root.position, k = smoothstep(0.9, 1.8, t);
      const bx = -Math.sin(yaw), bz = -Math.cos(yaw), lx = Math.cos(yaw), lz = -Math.sin(yaw);
      const L = 1.5 * this.scale;
      const hb = this.groundAt(p.x + bx * L, p.z + bz * L, p.y + 1.2), hl = this.groundAt(p.x + bx * 0.8 + lx * 0.4, p.z + bz * 0.8 + lz * 0.4, p.y + 1.2), hr = this.groundAt(p.x + bx * 0.8 - lx * 0.4, p.z + bz * 0.8 - lz * 0.4, p.y + 1.2);
      // a drop of more than ~0.6 m (tower edge, cliff) is not followed
      const dh = clamp(hb - p.y, -0.6, 0.6);
      pitch = Math.atan2(dh, L) * k; roll = Math.atan2(clamp(hl - hr, -0.4, 0.4), 0.8) * k;
    }
    this.root.rotation.set(pitch, yaw, roll, 'YXZ');
    if (o.inView !== false || t < 3) { this.mixer.update(dt); }
    // weapon drop: quick fall with a little tumble
    const d = this.drop;
    if (d && d.t < 1) {
      d.t = Math.min(1, d.t + dt / 0.42);
      const e = d.t * d.t;
      d.obj.position.lerpVectors(d.from, d.to, e);
      d.obj.quaternion.slerpQuaternions(d.fromQ, d.toQ, Math.min(1, d.t * 1.3));
    }
  }

  // the dropped weapon, re-parented to a pickup's mesh so collecting it removes it
  takeDroppedWeapon() { const d = this.drop; if (!d) return null; d.t = 1; d.obj.position.copy(d.to); d.obj.quaternion.copy(d.toQ); return d.obj; }
  dispose() { this.drop?.obj.parent?.remove(this.drop.obj); }
}

// ================================================================== first-person arms
// Forearms + hands cut from the castaway avatar, IK-driven onto the held weapon's grip points (camera space).
export class FPArms {
  constructor() {
    this.root = new THREE.Group(); this.root.name = 'fp_arms';
    const model = cloneSkinned(FP_ARMS_MODEL, false);
    this.ok = !!model;
    if (!model) return;
    this.model = model; this.root.add(model);
    model.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = true; } });
    // the usual first-person reach cheat: slightly longer arms (scaled before calibration so palm offsets match)
    model.scale.setScalar(1.06); model.updateMatrixWorld(true);
    this.B = boneMap(model);
    this.cal = calibrateHands(model, this.B);
    // eyes at the camera origin, model turned to look down -Z
    model.rotation.y = Math.PI; model.updateMatrixWorld(true);
    const eye = this.B.eye_l && this.B.eye_r ? this.B.eye_l.getWorldPosition(new THREE.Vector3()).add(this.B.eye_r.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5) : this.B.head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.09, -0.08));
    model.position.copy(eye).negate().add(new THREE.Vector3(0, -0.02, -0.05)); // shoulders a little forward so the support hand reaches the forend
    const clips = model.userData.animations || [];
    this.gripPose = fingerPose(clips.find((c) => c.name === 'grip'));
    this.relaxPose = fingerPose(clips.find((c) => c.name === 'relax'));
    this.hands = { r: { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), curl: 1, on: true }, l: { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), curl: 1, on: true } };
  }

  // set a hand from a weapon (world P, Q) grip; returns false when the weapon has no grip for that hand
  fromWeapon(side, kind, P, Q, pts) { const h = this.hands[side]; h.wrap = WRAP[kind]?.[side] || 0; return (h.on = gripTarget(this.cal[side], kind, side, P, Q, pts, h.pos, h.quat)); }
  // set a hand around a weapon-space point with a weapon-space hand frame (f, n)
  fromWeaponFrame(side, P, Q, local, f, n) {
    const h = this.hands[side]; h.on = true; h.wrap = 0;
    const Ad = frameQuat(f, n, _q2).premultiply(Q);
    const grip = _v.copy(local).applyQuaternion(Q).add(P);
    h.pos.copy(this.cal[side].palm).applyQuaternion(Ad).negate().add(grip);
    h.quat.copy(Ad).multiply(this.cal[side].Oinv);
  }
  // set a hand from a camera-space position and hand frame (f, n in camera space)
  fromCamera(side, camera, pos, f, n) {
    const h = this.hands[side]; h.on = true; h.wrap = 0;
    h.pos.copy(pos).applyMatrix4(camera.matrixWorld);
    camera.getWorldQuaternion(_q); frameQuat(f, n, _q2);
    h.quat.copy(_q).multiply(_q2).multiply(this.cal[side].Oinv);
  }

  solve(camera) {
    if (!this.ok) return;
    this.root.updateWorldMatrix(true, true);
    const camQ = camera.getWorldQuaternion(_camQ);
    for (const s of ['r', 'l']) {
      const h = this.hands[s], H = this.cal[s];
      const sgn = s === 'r' ? 1 : -1;
      if (!h.on) { h.pos.set(sgn * 0.3, -0.75, 0.15).applyMatrix4(camera.matrixWorld); camera.getWorldQuaternion(h.quat); h.quat.multiply(_q.setFromEuler(_eul.set(-1.2, 0, 0))).multiply(H.Oinv); }
      const pole = _p.set(sgn * 0.7, -1, 0.35).normalize().applyQuaternion(camQ).clone();
      placeHand(H, h.pos, h.quat, pole);
      const pose = h.curl >= 0.5 ? this.gripPose : this.relaxPose;
      if (pose) for (const [n, q] of Object.entries(pose)) if (n.endsWith('_' + s)) this.B[n]?.quaternion.copy(q);
      if (pose === this.gripPose && h.curl < 1 && this.relaxPose) for (const [n, q] of Object.entries(this.relaxPose)) if (n.endsWith('_' + s)) this.B[n]?.quaternion.slerp(q, 1 - h.curl);
      // extra wrap toward the palm (the clip's support hand is only loosely closed): rotate each finger joint
      // about the anatomical lateral axis (-Y of the hand frame), proximal joint first
      if (h.on && h.wrap > 0 && h.curl >= 0.5) {
        const ax = _p.set(0, -1, 0).applyQuaternion(H.end.getWorldQuaternion(_q).multiply(H.O));
        for (const f of ['index', 'middle', 'ring', 'pinky']) for (let j = 1; j <= 3; j++) { const b = this.B[`${f}_0${j}_${s}`]; if (b) rotateBoneWorld(b, _q2.setFromAxisAngle(ax, h.wrap * WRAP_W[j - 1])); }
      }
    }
  }
}
