// Procedural animation for the prehistoric animals.
// The skeletons come from blender/dino_species.py: every joint has a zero rest rotation, +z is forward, +y up and the
// left side is +x, so a leg can be solved in the animal's own side plane. Feet are planted by inverse kinematics: a foot
// that is on the ground travels backwards at exactly the speed the body travels forwards.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
// value along [[t, v], ...], eased between the keys
function K(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], ss(keys[i - 1][0], keys[i][0], t));
  return keys[keys.length - 1][1];
}

// What makes each animal move like itself. Angles are radians, lengths metres (at scale 1).
//  duty: share of a walking stride a foot spends on the ground; lift: how high a foot is raised; follow: how far the
//  body tilts with a slope; bob: up and down of the hips; graze: neck1, neck2, head when the mouth is at the ground
//  (reach: how much the hips dip to get there); lie: half width of the trunk, for lying on one side.
export const MOTION = {
  raptor: { dip: 0.24, stride: 1.12, duty: .58, lift: .22, bob: .030, sway: .10, follow: .45, crouch: .07, neck: .10, tail: .055, graze: [.66, .50, .10], reach: .62, lie: .26, armTuck: .25 },
  rex:    { dip: 0.36, stride: 1.02, duty: .62, lift: .34, bob: .070, sway: .085, follow: .40, crouch: .06, neck: .07, tail: .050, graze: [.62, .42, .10], reach: 1.25, lie: .78, armTuck: .2 },
  dodo:   { dip: 0.55, stride: 1.05, duty: .60, lift: .055, bob: .014, sway: .16, follow: .30, crouch: .03, neck: .16, tail: .03, graze: [.42, .40, .18], reach: .14, lie: .20 },
  trike:  { stride: .95, duty: .66, lift: .20, bob: .030, sway: .055, follow: .90, crouch: .05, neck: .05, tail: .05, graze: [.20, .16, .10], reach: .34, lie: .80 },
  para:   { stride: 1.02, duty: .62, lift: .28, bob: .040, sway: .06, follow: .85, crouch: .05, neck: .07, tail: .045, graze: [.85, .70, .10], reach: .25, lie: .62 },
  bronto: { stride: .92, duty: .70, lift: .38, bob: .060, sway: .035, follow: .85, crouch: .03, neck: .05, tail: .06, graze: [.42, .55, .30], reach: 0, lie: 1.25 },
  ptera:  { dip: 0.12, stride: .95, duty: .62, lift: .10, bob: .020, sway: .07, follow: .5, crouch: .03, neck: .08, tail: .03, graze: [.45, .55, .55], reach: .25, lie: .20, wings: true },
};

const BONES = ['hips', 'chest', 'neck1', 'neck2', 'head', 'jaw', 'crest', 'tail1', 'tail2', 'tail3', 'tail4', 'tail5'];

export class DinoRig {
  // `model`: a skinned clone of web/assets/dino/<name>.glb
  constructor(name, model) {
    this.name = name; this.M = MOTION[name]; this.model = model;
    this.root = new THREE.Group(); this.tilt = new THREE.Group();
    this.root.add(this.tilt); this.tilt.add(model);
    const b = {}; model.traverse((o) => { if (o.isBone) b[o.name] = o; });
    this.b = b;
    model.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const at = (n) => new THREE.Vector3().setFromMatrixPosition(b[n].matrixWorld).applyMatrix4(inv);
    this.rest = {}; for (const n in b) this.rest[n] = at(n);
    this.restLocal = { hips: b.hips.position.clone() };
    const leg = (names, parent, k) => {
      const p = names.map(at), L = { names, parent, bones: names.map((n) => b[n]), p };
      const seg = (i) => { const z = p[i + 1].z - p[i].z, y = p[i + 1].y - p[i].y; return { len: Math.hypot(z, y), a: Math.atan2(z, -y) }; };
      L.s = [seg(0), seg(1), seg(2)];
      L.k = k; L.reach = L.s[0].len + L.s[1].len + L.s[2].len;
      return L;
    };
    this.legs = [];
    for (const s of ['l', 'r']) this.legs.push(leg([`thigh_${s}`, `shin_${s}`, `foot_${s}`, `toes_${s}`], 'hips', 1));
    this.quad = !!b.fingers_l; this.biter = /rex|raptor/.test(name);
    if (this.quad) for (const s of ['l', 'r']) this.legs.push(leg([`arm_${s}`, `fore_${s}`, `hand_${s}`, `fingers_${s}`], 'chest', -1));
    this.legLen = this.rest.thigh_l.y;               // standing hip height sets the stride
    this.headY = this.rest.head.y; this.nose = this.rest.head.z;
    this.phase = Math.random(); this.t = Math.random() * 20;
    this.speed = 0; this.turn = 0; this.lookYaw = 0; this.lookPitch = 0; this.pitch = 0; this.roll = 0;
    this.down = 0; this.fly = 0; this.grazeK = 0; this.air = 0; this.bank = 0; this.alert = 0; this.rest_ = 0;
    this.act = null; this.actT = 0; this.flap = 0; this.flapAmp = 1; this.tailSwing = 0; this.breath = 1;
    this.side = Math.random() < .5 ? 1 : -1;
    this.footDown = [];                                // which feet touched down this frame (for sound and dust)
    this.seat = new THREE.Vector3();
  }

  play(act) { this.act = act; this.actT = 0; }
  get acting() { return !!this.act; }

  // s: { speed (m/s, along the heading), turn (rad/s), look: [yaw, pitch] | null, graze, down, rest, fly, flap, air, pitch, roll,
  //      bank, alert, ground(i, x, z) -> height of the ground under a foot relative to the root }
  update(dt, s = {}) {
    const M = this.M, b = this.b, L = this.legLen;
    dt = Math.min(dt, .12);
    this.t += dt; const t = this.t;
    this.speed = damp(this.speed, Math.abs(s.speed || 0), 9, dt);
    this.turn = damp(this.turn, s.turn || 0, 7, dt);
    this.down = damp(this.down, s.down || 0, s.down ? 3.2 : 2.2, dt);
    this.rest_ = damp(this.rest_, s.rest || 0, 1.6, dt);
    this.fly = damp(this.fly, s.fly || 0, 5, dt);
    this.grazeK = damp(this.grazeK, s.graze || 0, 2.2, dt);
    this.air = damp(this.air, s.air || 0, 10, dt);
    this.alert = damp(this.alert, s.alert || 0, 4, dt);
    this.bank = damp(this.bank, s.bank || 0, 4, dt);
    const lk = s.look || [0, 0];
    this.lookYaw = damp(this.lookYaw, clamp(lk[0], -1.25, 1.25), 4, dt);
    this.lookPitch = damp(this.lookPitch, clamp(lk[1], -.6, .7), 4, dt);

    // ---- gait
    const v = Math.max(this.speed, Math.abs(this.turn) * L * .35);
    const fr = v * v / (9.81 * L);                                             // Froude number
    const S = Math.max(.35 * L, 2.35 * L * M.stride * Math.pow(Math.max(fr, .015), .27)); // stride length grows with speed (Alexander 1976)
    const run = ss(.45, 1.5, fr), go = ss(.03, .25, v / Math.sqrt(9.81 * L) * 1.6);
    let duty = lerp(M.duty, this.quad ? .42 : .36, run);
    duty = Math.min(duty, L * 1.25 / S);                                      // a leg can only reach so far: beyond that the animal is airborne for longer
    const before = this.phase;
    this.phase = (this.phase + (v > .02 ? v / S : 0) * dt) % 1;
    const ph = this.phase, w = TAU * ph;
    const travel = duty * S;
    // phase of every foot: walking animals place the feet of one side one after the other, runners pair the diagonals
    const off = this.quad ? [0, .5, lerp(.25, .5, run), lerp(.75, 0, run)] : [0, .5];

    // ---- the action being played
    const A = { n1: 0, n2: 0, h: 0, ny: 0, hy: 0, hz: 0, jaw: 0, hipX: 0, chX: 0, hipY: 0, hipZ: 0, yaw: 0, tailX: 0, tailY: 0, arm: 0, fore: 0 };
    if (this.act) { this.actT += dt; const f = ACTIONS[this.act] || ACTIONS.bite; if (this.actT >= f.dur(this)) this.act = null; else f.pose(A, this.actT / f.dur(this), this); }

    // ---- trunk
    const bob = -Math.cos(2 * w + .6) * M.bob * go * (1 + run * 1.1) * (L / this.legLen);
    const breathe = Math.sin(t * lerp(1.7, 4.2, Math.min(1, run + this.alert * .4))) * this.breath;
    const gz = this.grazeK * (1 - run), dn = this.down, rs = this.rest_ * (1 - dn);
    const settle = -L * .50 * rs;                                             // lying down to rest: the hips sink and the legs fold under
    const hipY = bob - M.crouch * L * (run * .8 + .15 * go) - M.reach * gz * .55 + A.hipY * L + settle + breathe * .004 * L;
    const hipX = (run * .06 - .02 * this.alert) + (this.quad ? 0 : gz * M.dip) + A.hipX;
    const sway = Math.sin(w) * M.sway * go;
    b.hips.position.set(this.restLocal.hips.x, this.restLocal.hips.y + hipY * (1 - dn), this.restLocal.hips.z + A.hipZ * L);
    b.hips.rotation.set(hipX * (1 - dn), (this.quad ? sway * .5 : sway * .55) + A.yaw, Math.cos(w) * M.sway * .45 * go);
    b.chest.rotation.set((this.quad ? -hipX * .3 : -hipX * .25) + A.chX + breathe * .008, -sway * (this.quad ? .55 : .75) - A.yaw * .4 + this.turn * .06, -Math.cos(w) * M.sway * .3 * go);
    const br = 1 + .012 * breathe; b.chest.scale.set(br, 1 + .006 * breathe, 1);

    // ---- neck and head: balanced against the trunk, turned towards what the animal watches
    const ly = this.lookYaw * (1 - gz * .7) * (1 - dn), lp = this.lookPitch * (1 - gz) * (1 - dn);
    const nod = Math.sin(2 * w + .4) * M.neck * go * .55, idle = Math.sin(t * .53) * .05 + Math.sin(t * .31 + 2) * .04;
    const chew = gz * Math.max(0, Math.sin(t * 5.2)) * .16, tear = gz * Math.sin(t * 1.3) * .08;
    const back = -b.hips.rotation.x - b.chest.rotation.x + .25 * b.hips.rotation.x;
    b.neck1.rotation.set(back * .4 + gz * M.graze[0] + lp * .30 + nod * .5 + A.n1 - this.alert * .10 + run * .10 + rs * .12, ly * .30 - sway * .25 + A.ny * .5 + tear, 0);
    b.neck2.rotation.set(back * .3 + gz * M.graze[1] + lp * .30 + A.n2 + idle * .4 - this.alert * .06 + run * .08 + rs * .1, ly * .34 + A.ny * .5 + idle * .6 + tear, 0);
    b.head.rotation.set(back * .3 + gz * M.graze[2] + lp * .40 - nod * .8 + A.h + idle * .3 + this.alert * .12 - run * .16, ly * .36 + A.hy + idle * .5, A.hz + idle * .3);
    b.jaw.rotation.x = clamp((this.biter ? .03 + (breathe * .5 + .5) * .035 * (1 + run * 3) : -.045 + (breathe * .5 + .5) * .014 * (1 + run * 5)) + chew + A.jaw, -.05, 1.15);   // plant eaters keep their mouths shut
    if (b.crest) b.crest.rotation.x = 0;

    // ---- tail: a wave that runs from the hips to the tip and swings out of a turn
    for (let i = 1; i <= 5; i++) {
      const T = b['tail' + i], lag = i * .55;
      T.rotation.y = -Math.sin(w - lag) * M.tail * go * (1 + run * .5) * (i === 1 ? .8 : 1) + Math.sin(t * .7 - lag) * .022 - this.turn * .045 + A.tailY * (i / 3) * (1 - dn);
      T.rotation.x = (i < 3 ? -hipX * .6 * (1 - dn) : 0) + run * .015 + Math.sin(2 * w - lag) * .012 * go + A.tailX - rs * (i < 3 ? .10 : -.05) - gz * (this.quad ? 0 : .03);
    }

    // ---- arms of the two-legged hunters
    if (!this.quad && b.arm_l && !M.wings) for (const sd of [1, -1]) {
      const q = sd > 0 ? 'l' : 'r', sw = Math.sin(w + (sd > 0 ? 0 : Math.PI)) * .10 * go;
      b['arm_' + q].rotation.set(M.armTuck * run + sw + A.arm + breathe * .02, 0, sd * .05 * run);
      b['fore_' + q].rotation.set(-M.armTuck * .6 * run + A.fore, 0, 0);
      if (b['hand_' + q]) b['hand_' + q].rotation.set(.12 * run - A.arm * .3, 0, 0);
    }

    // ---- legs
    const gx = M.wings ? this.fly : 0;                                          // legs trail behind a flying animal
    this.footDown.length = 0;
    const hr = b.hips.rotation.x, hp = this.rest.hips, cp = this.rest.chest;
    const rot = (p, o, a, c = Math.cos(a), sn = Math.sin(a)) => [o.z + (p.y - o.y) * sn + (p.z - o.z) * c, o.y + (p.y - o.y) * c - (p.z - o.z) * sn];
    const cr = hr + b.chest.rotation.x;
    const [cz, cy] = rot(cp, hp, hr);
    for (let i = 0; i < this.legs.length; i++) {
      const G = this.legs[i], front = i > 1, p = (ph + off[i]) % 1;
      if (p < (before + off[i]) % 1 && go > .3 && !this.air) this.footDown.push(i);
      // hip or shoulder after the trunk has moved
      let hz, hy; const J = G.p[0];
      if (!front) { [hz, hy] = rot(J, hp, hr); }
      else { const r = rot(J, cp, cr); hz = r[0] + cz - cp.z; hy = r[1] + cy - cp.y; }
      hy += b.hips.position.y - this.restLocal.hips.y; hz += b.hips.position.z - this.restLocal.hips.z;
      // where the foot should be
      const T0 = G.p[3], q = p < duty ? p / duty : (p - duty) / (1 - duty);
      let fz, fy, am, toe;
      const am0 = G.s[2].a, amp = Math.min(1, travel / (L * .9)) * go;
      if (p < duty) { fz = lerp(.5, -.5, q) * travel; fy = 0; am = am0 + lerp(.22, front ? -.35 : -.50, q * q) * amp; toe = q > .75 ? (q - .75) * 1.2 * amp : 0; }
      else { const e = ss(0, 1, q); fz = lerp(-.5, .5, e) * travel; fy = Math.sin(Math.PI * Math.pow(q, .8)) * M.lift * (.55 + run * .9); am = am0 + (K(q, [[0, -.50], [.35, front ? -.85 : -.95], [.85, .30], [1, .22]])) * amp; toe = K(q, [[0, .35], [.4, .75], [.85, -.12], [1, 0]]) * amp; }
      fz = fz * go + (front ? .02 : -.02) * L * run;
      const lean = s.ground ? s.ground(i, T0.x, T0.z + fz) : 0;
      let tz = T0.z + fz, ty = T0.y + fy * go + clamp(lean, -.35 * L, .35 * L);
      // airborne: legs gathered under the body
      if (this.air > .01) { const a = this.air; tz = lerp(tz, T0.z - (front ? -.1 : .28) * L, a); ty = lerp(ty, T0.y + .30 * L, a); am = lerp(am, am0 - .75, a); toe = lerp(toe, .6, a); }
      if (rs > .01) { am = lerp(am, front ? 1.25 : 1.35, rs * .85); tz = lerp(tz, T0.z + (front ? .08 : .20) * L, rs); toe = lerp(toe, 0, rs); }
      // solve the leg
      const [l1, l2, l3] = [G.s[0].len, G.s[1].len, G.s[2].len];
      const az = tz - Math.sin(am) * l3, ay = ty + Math.cos(am) * l3;
      let dz = az - hz, dy = ay - hy; const D0 = Math.hypot(dz, dy), D = clamp(D0, Math.abs(l1 - l2) + .02 * l1, (l1 + l2) * .995);
      const beta = Math.atan2(dz, -dy), gam = Math.acos(clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1));
      const a1 = beta + G.k * gam, kz = Math.sin(a1) * l1, ky = -Math.cos(a1) * l1;
      dz = Math.sin(beta) * D; dy = -Math.cos(beta) * D;
      const a2 = Math.atan2(dz - kz, -(dy - ky));
      const pr = front ? cr : hr, w1 = G.s[0].a - a1, w2 = G.s[1].a - a2, w3 = G.s[2].a - am;
      const B = G.bones, lim = 1 - dn, sd = G.p[0].x > 0 ? 1 : -1;
      const slack = dn * .5, gravity = dn * this.side * .22;                    // lying on its side the legs hang loose
      B[0].rotation.set((w1 - pr) * lim + slack * (front ? -.35 : .35) + gx * 1.25, 0, gravity * (sd === this.side ? .4 : 1.2) + gx * sd * -.05);
      B[1].rotation.x = (w2 - w1) * lim - slack * (front ? -.6 : .5) - gx * .55;
      B[2].rotation.x = (w3 - w2) * lim + slack * .4 + gx * .65;
      B[3].rotation.x = (toe - w3) * lim + dn * .35 + gx * .8;
    }

    if (M.wings) this.wings(dt, s, w, go, dn);

    // ---- the whole body: slope, banking, lying on one side
    this.pitch = damp(this.pitch, (s.pitch || 0), 6, dt); this.roll = damp(this.roll, s.roll || 0, 6, dt);
    const lie = dn * 1.42 * this.side, hh = this.rest.hips.y;
    this.tilt.rotation.set(this.pitch * (1 - dn), 0, this.roll * (1 - dn) + this.bank - lie);
    this.tilt.position.set(-Math.sin(lie) * hh, dn * M.lie * .92 + breathe * .006 * dn, 0);
    if (dn > .01) {                                                             // neck, tail and jaw go limp and come to rest on the ground
      const g = this.side * dn, R = this.rest, d = Math.atan2(M.lie * .55, R.head.z - R.chest.z) * .55;
      b.neck1.rotation.y += g * d; b.neck2.rotation.y += g * d * .6; b.head.rotation.y -= g * d * .4; b.neck1.rotation.x += dn * .12; b.jaw.rotation.x = Math.max(b.jaw.rotation.x, dn * .16);
      for (let i = 1; i <= 5; i++) b['tail' + i].rotation.y += -g * .05;
    }
  }

  // The pteranodon: wings folded on the ground (it walks on its hands), spread and beating in the air.
  wings(dt, s, w, go, dn) {
    const b = this.b, f = this.fly, g = (1 - f) * (1 - dn * .7);
    this.flapAmp = damp(this.flapAmp, s.flap ?? 1, 3, dt);
    this.flap += dt * lerp(5.0, 8.2, clamp(this.flapAmp, 0, 1)) * (f > .05 ? 1 : 0);
    const F = this.flap, a = this.flapAmp;
    const up = Math.sin(F) * .62 * a, lag1 = Math.sin(F - .7) * .34 * a, lag2 = Math.sin(F - 1.4) * .30 * a;
    for (const sd of [1, -1]) {
      const q = sd > 0 ? 'l' : 'r', walk = Math.sin(w + (sd > 0 ? .5 : -.5) * Math.PI) * go;
      // folded: upper arm down and back, forearm to the ground, wing finger laid back along the body
      const Z = sd * (f * (up + .10) + g * -1.02), X = g * (.20 - walk * .35), Y = sd * (g * -.10);
      b['arm_' + q].rotation.set(X, Y, Z);
      b['fore_' + q].rotation.set(g * (-.10 + Math.max(0, walk) * .25), sd * g * .35, sd * (f * lag1 - g * .42));
      b['wing_' + q].rotation.set(0, sd * g * 1.08, sd * (f * lag1 * .8 + g * .25));
      b['tip_' + q].rotation.set(0, sd * g * .15, sd * f * lag2);
    }
    const lift = f * Math.sin(F + 2.6) * .10 * a;
    b.hips.position.y += lift;
    b.neck1.rotation.x -= f * .10; b.head.rotation.x += f * .18 - lift * .8;
  }

  // world position of a joint
  joint(name, out) { return out.setFromMatrixPosition(this.b[name].matrixWorld); }
}

// ------------------------------------------------------------------ actions
// Each pose is written for a normalised time k in 0..1. `hit` is when a bite, kick or swipe lands.
const big = (r) => r.name === 'rex' || r.name === 'bronto' || r.name === 'trike';
export const ACTIONS = {
  // jaws: draw back, strike, clamp and wrench
  bite: { hit: .46, dur: (r) => ({ rex: 1.15, raptor: .72, dodo: .55, ptera: .7 }[r.name] || .9), pose(A, k, r) {
    const long = r.name === 'dodo' ? 1.5 : 1;
    A.n1 = K(k, [[0, 0], [.26, -.34], [.46, .40 * long], [.62, .30 * long], [1, 0]]); A.n2 = K(k, [[0, 0], [.26, -.26], [.46, .28 * long], [.64, .18], [1, 0]]);
    A.h = K(k, [[0, 0], [.26, .20], [.46, -.32], [.62, .02], [1, 0]]); A.jaw = K(k, [[0, 0], [.14, .30], [.36, .88], [.45, .80], [.50, .02], [1, 0]]);
    A.hy = k > .48 ? Math.sin((k - .48) * 30) * .26 * (1 - ss(.55, .92, k)) : 0; A.hz = A.hy * .4;
    A.hipX = K(k, [[0, 0], [.26, -.08], [.46, .20], [.7, .10], [1, 0]]); A.hipZ = K(k, [[0, 0], [.26, -.08], [.46, .20], [1, 0]]); A.tailX = K(k, [[0, 0], [.46, .05], [1, 0]]);
  } },
  // the raptor's kick: both arms out, one sickle claw forward
  slash: { hit: .5, dur: () => .8, pose(A, k) {
    A.hipX = K(k, [[0, 0], [.3, -.30], [.5, -.10], [1, 0]]); A.arm = K(k, [[0, 0], [.3, -1.0], [.52, .4], [1, 0]]); A.fore = K(k, [[0, 0], [.3, -.5], [.52, .5], [1, 0]]);
    A.hipY = K(k, [[0, 0], [.2, -.06], [.42, .10], [.6, 0], [1, 0]]); A.jaw = K(k, [[0, 0], [.25, .8], [.55, .7], [1, 0]]); A.n1 = K(k, [[0, 0], [.3, -.2], [.55, .25], [1, 0]]); A.tailX = K(k, [[0, 0], [.35, .10], [1, 0]]);
  } },
  // horns: head down, then thrown up
  gore: { hit: .45, dur: () => 1.05, pose(A, k) {
    A.n1 = K(k, [[0, 0], [.28, .34], [.48, -.18], [.7, -.10], [1, 0]]); A.h = K(k, [[0, 0], [.28, .46], [.48, -.42], [.7, -.12], [1, 0]]);
    A.hipZ = K(k, [[0, 0], [.28, -.14], [.46, .20], [1, 0]]); A.chX = K(k, [[0, 0], [.28, .06], [.48, -.05], [1, 0]]); A.hz = Math.sin(k * 14) * .10 * (1 - ss(.6, 1, k)); A.jaw = K(k, [[0, 0], [.5, .25], [1, 0]]);
  } },
  // the long tail as a whip
  tail: { hit: .52, dur: (r) => (r.name === 'bronto' ? 1.9 : 1.1), pose(A, k, r) {
    const sd = r.side; A.tailY = K(k, [[0, 0], [.32, -.36 * sd], [.56, .52 * sd], [.75, .28 * sd], [1, 0]]); A.yaw = K(k, [[0, 0], [.32, .16 * sd], [.56, -.26 * sd], [1, 0]]);
    A.ny = K(k, [[0, 0], [.4, .4 * sd], [1, 0]]); A.tailX = K(k, [[0, 0], [.3, .06], [.56, .02], [1, 0]]);
  } },
  roar: { hit: .4, dur: (r) => ({ rex: 3.0, bronto: 3.2, trike: 2.2, raptor: 1.6, para: 2.2 }[r.name] || 1.2), pose(A, k, r) {
    const on = ss(.10, .28, k) * (1 - ss(.80, 1, k)), sh = Math.sin(k * (big(r) ? 95 : 70)) * .018 * on;
    const up = r.name === 'rex' ? .30 : r.name === 'para' || r.name === 'bronto' ? -.42 : -.22;
    A.n1 = K(k, [[0, 0], [.12, -.18], [.30, up * .6], [.80, up * .5], [1, 0]]); A.n2 = up * .4 * on; A.h = (r.name === 'rex' ? -.30 : -.10) * on + sh; A.jaw = on * (r.biter ? .92 + sh * 3 : .34 + sh * 1.5); A.hy = Math.sin(k * 9) * .10 * on; A.ny = Math.sin(k * 5) * .18 * on;
    A.hipX = (r.name === 'rex' ? .13 : .04) * on; A.hipY = -.05 * on; A.tailX = .05 * on; A.arm = -.35 * on;
  } },
  flinch: { hit: 1, dur: () => .45, pose(A, k, r) { const e = Math.sin(Math.PI * Math.min(1, k * 1.2)) * (big(r) ? .5 : 1); A.n1 = -.18 * e; A.ny = .30 * e * r.side; A.hy = .22 * e * r.side; A.jaw = .45 * e; A.hipX = -.07 * e; } },
  // the parasaurolophus sits up on its hind legs to look round
  rear: { hit: 1, dur: () => 3.4, pose(A, k) { const e = ss(0, .22, k) * (1 - ss(.80, 1, k)); A.hipX = -.62 * e; A.n1 = .18 * e; A.n2 = .12 * e; A.ny = Math.sin(k * 7) * .5 * e; A.tailX = .02 * e; } },
};
