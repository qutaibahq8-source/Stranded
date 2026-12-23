// Rain (GPU-animated streaks around the camera), lightning bolts and the weather state machine.
import * as THREE from 'three';
import { mulberry32 } from '../util/noise.js';

export class Weather {
  constructor(scene, sky, audio) {
    this.scene = scene; this.sky = sky; this.audio = audio;
    this.state = { cloudCover: 0.3, storm: 0, rain: 0, overcast: 0, wind: 0.6 };
    this.target = { ...this.state };
    this.locked = false; // cutscenes take control
    this.nextChange = 240;
    this.nextStrike = 4;
    this.rand = mulberry32(31337);

    const N = 9000, BOX = 70, H = 45;
    const pos = new Float32Array(N * 2 * 3), off = new Float32Array(N * 2 * 4);
    for (let i = 0; i < N; i++) {
      const x = (Math.random() - 0.5) * BOX * 2, y = Math.random() * H, z = (Math.random() - 0.5) * BOX * 2, sp = 0.8 + Math.random() * 0.4;
      for (let e = 0; e < 2; e++) { off.set([x, y, z, sp], (i * 2 + e) * 4); pos.set([0, e, 0], (i * 2 + e) * 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('offset', new THREE.BufferAttribute(off, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.rainUniforms = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: BOX }, uH: { value: H }, uWind: { value: new THREE.Vector2(3, 1) }, uAmount: { value: 0 }, uLight: { value: 0.5 } };
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: this.rainUniforms, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 offset; uniform float uTime; uniform vec3 uCam; uniform float uBox; uniform float uH; uniform vec2 uWind; uniform float uAmount;
        varying float vA;
        void main(){
          float speed = 24.0 * offset.w;
          vec3 p = offset.xyz;
          p.y = mod(p.y - uTime * speed, uH);
          p.xz += uWind * (uH - p.y) * 0.04;
          vec3 base = vec3(uCam.x, uCam.y - uH * 0.35, uCam.z);
          p.xz = base.xz + mod(p.xz - base.xz + uBox, uBox * 2.0) - uBox;
          p.y += base.y;
          vec3 dir = normalize(vec3(uWind.x * 0.04 * speed, -speed, uWind.y * 0.04 * speed));
          p += dir * position.y * 0.9;
          vA = step(fract(offset.w * 13.7), uAmount) * (0.25 + 0.4 * position.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `uniform float uLight; varying float vA; void main(){ if (vA <= 0.0) discard; gl_FragColor = vec4(vec3(0.75, 0.8, 0.88) * uLight, vA * 0.55);
        #include <colorspace_fragment>
      }`,
    }));
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 7;
    scene.add(this.rain);

    this.boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 4.4, 6), transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, toneMapped: false });
    this.bolts = [];
  }

  setTarget(t, immediate = false) { Object.assign(this.target, t); if (immediate) Object.assign(this.state, t); }

  // A bolt out of the cloud base: `distance` from a point, at a compass `angle` (both random when left out).
  strike(from, distance = null, angle = null) {
    const r = this.rand, s = this.state;
    const d = distance ?? 300 + r() * 1800;
    const a = angle ?? r() * Math.PI * 2;
    const x = from.x + Math.cos(a) * d, z = from.z + Math.sin(a) * d;
    const eye = this.eye || from;
    const w = Math.max(0.35, Math.hypot(x - eye.x, z - eye.z) * 0.0011);    // never thinner than about a pixel
    const pos = [];
    // each length of the channel is two crossed ribbons, so it has width from every side
    const seg = (p, q, w0, w1) => {
      for (const [ax, az] of [[1, 0], [0, 1]]) {
        const v = [[p, -w0], [p, w0], [q, w1], [p, -w0], [q, w1], [q, -w1]];
        for (const [c, k] of v) pos.push(c.x + ax * k, c.y, c.z + az * k);
      }
    };
    const walk = (p, y1, w0, w1, wander, lean) => {
      const y0 = p.y; let q = p; const nodes = [p];
      while (q.y > y1) {
        const n = { x: q.x + (r() - 0.5) * wander + lean.x, y: Math.max(y1, q.y - (9 + r() * 20)), z: q.z + (r() - 0.5) * wander + lean.z };
        const k = (y) => w0 + (w1 - w0) * (y0 - y) / Math.max(1, y0 - y1);
        seg(q, n, k(q.y), k(n.y)); q = n; nodes.push(n);
      }
      return nodes;
    };
    const top = Math.max(420, 1390 - s.storm * 500 - s.overcast * 300);
    const main = walk({ x, y: top, z }, 0, w * 1.2, w, 30, { x: 0, z: 0 });
    for (let i = 3 + Math.floor(r() * 4); i > 0; i--) {
      const p = main[2 + Math.floor(r() * (main.length * 0.65))], la = r() * Math.PI * 2, l = 6 + r() * 12;
      const b = walk(p, Math.max(8, p.y - 70 - r() * 230), w * 0.6, w * 0.15, 20, { x: Math.cos(la) * l, z: Math.sin(la) * l });
      if (r() < 0.6 && b.length > 4) walk(b[2], Math.max(8, b[2].y - 30 - r() * 90), w * 0.35, w * 0.1, 16, { x: Math.cos(la + 1.4) * l, z: Math.sin(la + 1.4) * l });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const line = new THREE.Mesh(g, this.boltMat);
    line.userData.life = 0.32;
    line.frustumCulled = false; line.castShadow = false;
    this.scene.add(line);
    this.bolts.push(line);
    this.sky.flash(Math.max(0.4, 1.2 - d / 2500), x, z);
    const delay = d / 343;
    setTimeout(() => this.audio?.play(d < 700 ? 'thunder' : 'thunder_far', { volume: Math.max(0.35, 1 - d / 2600) }), delay * 1000);
  }

  update(dt, time, camera) {
    const s = this.state, t = this.target;
    // random weather when not scripted: mostly fair, occasional showers
    if (!this.locked) {
      this.nextChange -= dt;
      if (this.nextChange <= 0) {
        const r = this.rand();
        this.nextChange = 180 + this.rand() * 240;
        if (r < 0.62) Object.assign(t, { cloudCover: 0.2 + this.rand() * 0.25, rain: 0, overcast: 0, storm: 0, wind: 0.5 + this.rand() * 0.4 });
        else if (r < 0.9) Object.assign(t, { cloudCover: 0.55, rain: 0.55 + this.rand() * 0.3, overcast: 0.6, storm: 0, wind: 1.0 });
        else Object.assign(t, { cloudCover: 0.7, rain: 1, overcast: 0.9, storm: 0.35, wind: 1.4 });
      }
    }
    const k = 1 - Math.exp(-dt * (this.locked ? 2.5 : 0.08));
    for (const key of Object.keys(t)) s[key] += (t[key] - s[key]) * k;
    this.sky.setWeather(s);
    // lightning during storms
    if (s.storm > 0.3) {
      this.nextStrike -= dt;
      if (this.nextStrike <= 0) { this.nextStrike = (this.locked ? 2 : 6) + this.rand() * (this.locked ? 5 : 18); this.strike(camera.position); }
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]; b.userData.life -= dt;
      b.material.opacity = Math.max(0, b.userData.life / 0.32) * (Math.random() < 0.3 ? 0.2 : 1);
      if (b.userData.life <= 0) { this.scene.remove(b); b.geometry.dispose(); this.bolts.splice(i, 1); }
    }
    this.eye = (this.eye || new THREE.Vector3()).copy(camera.position);
    const u = this.rainUniforms;
    u.uTime.value = time; u.uCam.value.copy(camera.position); u.uAmount.value = s.rain;
    u.uWind.value.set(3 + s.wind * 4 + s.storm * 10, 1 + s.storm * 4);
    u.uLight.value = (0.25 + this.sky.sunFactor * 0.6) * Math.pow(Math.max(1, this.sky.exposure), -0.42) + (this.sky.flashSeen || 0) * 1.5;   // softer to a night-adapted eye
    this.rain.visible = s.rain > 0.01;
  }
}
