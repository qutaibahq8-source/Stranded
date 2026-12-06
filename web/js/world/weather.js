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

    this.boltMat = new THREE.LineBasicMaterial({ color: new THREE.Color(4, 4.4, 6), transparent: true, depthWrite: false, fog: false });
    this.bolts = [];
  }

  setTarget(t, immediate = false) { Object.assign(this.target, t); if (immediate) Object.assign(this.state, t); }

  strike(camPos, distance = null) {
    const r = this.rand;
    const d = distance ?? 300 + r() * 1800;
    const a = r() * Math.PI * 2;
    const x = camPos.x + Math.cos(a) * d, z = camPos.z + Math.sin(a) * d;
    const pts = []; let px = x, pz = z;
    for (let y = 520; y > 0; y -= 18 + r() * 25) { pts.push(new THREE.Vector3(px, y, pz)); px += (r() - 0.5) * 30; pz += (r() - 0.5) * 30; }
    pts.push(new THREE.Vector3(px, 0, pz));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), this.boltMat);
    line.userData.life = 0.25;
    line.frustumCulled = false;
    this.scene.add(line);
    this.bolts.push(line);
    this.sky.flash(Math.max(0.4, 1.2 - d / 2500));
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
      b.material.opacity = Math.max(0, b.userData.life / 0.25) * (Math.random() < 0.3 ? 0.2 : 1);
      if (b.userData.life <= 0) { this.scene.remove(b); b.geometry.dispose(); this.bolts.splice(i, 1); }
    }
    const u = this.rainUniforms;
    u.uTime.value = time; u.uCam.value.copy(camera.position); u.uAmount.value = s.rain;
    u.uWind.value.set(3 + s.wind * 4 + s.storm * 10, 1 + s.storm * 4);
    u.uLight.value = 0.25 + this.sky.sunFactor * 0.6 + this.sky.lightning * 1.5;
    this.rain.visible = s.rain > 0.01;
  }
}
