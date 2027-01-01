// The castaway in the saddle, seen in the third-person view: a clothed body posed astride, hands on the reins.
import * as THREE from 'three';
import { cloneSkinned, hasAsset } from '../assets.js';
import { clamp, damp, angleDiff } from '../util/noise.js';

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), X = new THREE.Vector3(1, 0, 0);

export class Rider {
  constructor(G) {
    this.G = G; this.root = new THREE.Group(); this.root.name = 'rider'; this.ok = hasAsset('chars/smuggler_b'); if (!this.ok) return;
    const m = this.model = cloneSkinned('chars/smuggler_b', true); this.root.add(m); this.B = {};
    m.traverse((o) => {
      if (o.isBone) this.B[o.name] = o;
      if (!o.isMesh) return; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; if (/_lod1$|^beard/.test(o.name)) o.visible = false;
      if (o.material.name === 'shirt') o.material.color.setHex(0x8d927a); if (o.material.name === 'pants') o.material.color.setHex(0x7a6a52);
    });
    this.root.visible = false; this.lean = 0; this.head = 0; this.t = 0; this.bounce = 0;
    // loosely closed fists
    for (const s of ['l', 'r']) for (const f of ['index', 'middle', 'ring', 'pinky']) for (let i = 1; i <= 3; i++) { const b = this.B[`${f}_0${i}_${s}`]; if (b) b.rotation.z = (s === 'l' ? -1 : 1) * (i === 1 ? .9 : 1.15); }
  }
  attach(d) {
    if (!this.ok) return; d.saddle.seat.add(this.root); this.root.visible = true; this.d = d; const k = 1 / d.size; this.root.scale.setScalar(k);
    this.root.position.set(0, (-this.B.pelvis.position.y + .075) * k, 0);
    this.spread = clamp(Math.atan2(Math.max(.02, d.saddle.half * d.size - .09), .36), .16, 1.05);
  }
  detach() { this.root.removeFromParent(); this.root.visible = false; this.d = null; }
  setVisible(v) { if (this.ok) this.root.visible = v; }
  point(name, rest, dir) { _q.setFromUnitVectors(rest, dir.normalize()); this.B[name].quaternion.copy(_q); }
  update(dt, d) {
    if (!this.ok || !this.root.visible) return; const B = this.B, P = this.G.player; this.t += dt;
    const sp = d.speed / Math.max(1, d.sp.ride.run), fly = d.flying ? 1 : 0; this.lean = damp(this.lean, fly ? .42 + sp * .15 : sp * .34, 4, dt);
    const w = d.rig.phase * Math.PI * 4, bob = Math.sin(w) * Math.min(1, sp * 1.3) * (1 - fly); this.head = damp(this.head, clamp(angleDiff(d.yaw, P.yaw + Math.PI), -1.1, 1.1), 7, dt);
    const L = this.lean, S = this.spread, br = Math.sin(this.t * 1.9) * .012;
    B.pelvis.rotation.set(L * .30 - .04 + bob * .03, 0, 0); B.pelvis.position.y = (this.py ??= B.pelvis.position.y) + Math.abs(bob) * .025;
    B.spine_01.rotation.set(L * .28 - bob * .03 + br, this.head * .10, -d.turnRate * .04); B.spine_02.rotation.set(L * .22 + br, this.head * .12, -d.turnRate * .05); B.spine_03.rotation.set(L * .10, this.head * .12, 0);
    B.neck_01.rotation.set(-L * .40 - P.pitch * .2, this.head * .28, 0); B.head.rotation.set(-L * .30 - P.pitch * .3, this.head * .36, 0);
    for (const s of [1, -1]) {
      const q = s > 0 ? 'l' : 'r', th = -1.02 - L * .35 - (1 - Math.min(1, S)) * .12;
      if (d.saddle.high) { _e.set(-1.46 - L * .3, s * .38, s * .40, 'ZYX'); B['thigh_' + q].quaternion.setFromEuler(_e); B['calf_' + q].rotation.set(1.10 + bob * .03, 0, -s * .30); B['foot_' + q].rotation.set(.40 + L * .3, 0, -s * .1); }
      else { _e.set(th, s * S * .55, s * S * .95, 'ZYX'); B['thigh_' + q].quaternion.setFromEuler(_e); B['calf_' + q].rotation.set(1.34 + bob * .05, 0, -s * S * .42); B['foot_' + q].rotation.set(-.16 - bob * .04, 0, -s * S * .30); }
      // arms: elbows in, hands together over the pommel
      const r = s > 0 ? X : _X; _v.set(s * .32, -.92, .10 + bob * .03 + L * .25); this.point('upperarm_' + q, r, _v); _q2.copy(_q).invert();
      _v.set(-s * .42, -.46 + bob * .04, .78).applyQuaternion(_q2); this.point('lowerarm_' + q, r, _v); B['hand_' + q].rotation.set(0, 0, s * .18);
    }
  }
}
const _X = new THREE.Vector3(-1, 0, 0);
