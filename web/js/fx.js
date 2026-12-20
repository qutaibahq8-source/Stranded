// Particles, tracers, flashes and debris. All pooled; nothing allocates per frame.
import * as THREE from 'three';
import { makeSoftSprite, makeSmokeSprite } from './util/textures.js';
import { heightAt } from './world/heightfield.js';

class ParticlePool {
  constructor(scene, max, texture, blending, renderOrder, lit = false) {
    this.max = max;
    this.count = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.size0 = new Float32Array(max); this.size1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 3); this.c1 = new Float32Array(max * 3);
    this.a0 = new Float32Array(max); this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    this.rot = new Float32Array(max); this.spin = new Float32Array(max);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.aRot = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('pcolor', this.aCol); g.setAttribute('psize', this.aSize); g.setAttribute('prot', this.aRot);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: texture }, uScale: { value: 600 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 },
        uLight: { value: new THREE.Color(1, 1, 1) }, uGlowPos: { value: new THREE.Vector3() }, uGlowCol: { value: new THREE.Color(0, 0, 0) }, uGlowR: { value: 1 } },
      transparent: true, depthWrite: false, blending,
      // Smoke, steam, dust and spray (the lit pool) take the light falling on them: sun and sky from
      // uLight, plus one local glow (the caldera lava) that fades with distance. Flames and sparks
      // (the additive pool) are their own light.
      vertexShader: `attribute vec4 pcolor; attribute float psize; attribute float prot; uniform float uScale;
        uniform vec3 uLight; uniform vec3 uGlowPos; uniform vec3 uGlowCol; uniform float uGlowR;
        varying vec4 vCol; varying float vRot; varying float vFogDepth;
        void main(){ vCol = pcolor; vRot = prot; vec4 mv = modelViewMatrix * vec4(position, 1.0); vFogDepth = -mv.z;
          ${lit ? 'vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz; float g = max(0.0, 1.0 - distance(wp, uGlowPos) / uGlowR); vCol.rgb *= uLight + uGlowCol * g * g;' : ''}
          gl_PointSize = psize * uScale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D uMap; uniform vec3 fogColor; uniform float fogDensity; varying vec4 vCol; varying float vRot; varying float vFogDepth;
        void main(){ vec2 c = gl_PointCoord - 0.5; float s = sin(vRot), co = cos(vRot); c = mat2(co, -s, s, co) * c;
          vec4 t = texture2D(uMap, c + 0.5); vec4 col = vec4(vCol.rgb * t.rgb, vCol.a * t.a); if (col.a < 0.004) discard;
          float f = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth); col.rgb = mix(col.rgb, fogColor, f * ${blending === THREE.AdditiveBlending ? '0.0' : '1.0'}); col.a *= ${blending === THREE.AdditiveBlending ? '(1.0 - f)' : '1.0'};
          gl_FragColor = col;
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = renderOrder;
    scene.add(this.points);
  }
  emit(o) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.p[i * 3] = o.x; this.p[i * 3 + 1] = o.y; this.p[i * 3 + 2] = o.z;
    this.v[i * 3] = o.vx || 0; this.v[i * 3 + 1] = o.vy || 0; this.v[i * 3 + 2] = o.vz || 0;
    this.life[i] = this.maxLife[i] = o.life || 1;
    this.size0[i] = o.size0 ?? 0.5; this.size1[i] = o.size1 ?? this.size0[i];
    const c0 = o.c0 || [1, 1, 1], c1 = o.c1 || c0;
    this.c0[i * 3] = c0[0]; this.c0[i * 3 + 1] = c0[1]; this.c0[i * 3 + 2] = c0[2];
    this.c1[i * 3] = c1[0]; this.c1[i * 3 + 1] = c1[1]; this.c1[i * 3 + 2] = c1[2];
    this.a0[i] = o.alpha ?? 1; this.grav[i] = o.gravity ?? 0; this.drag[i] = o.drag ?? 0;
    this.rot[i] = Math.random() * 6.28; this.spin[i] = o.spin ?? (Math.random() - 0.5) * 2;
  }
  update(dt, fog) {
    const P = this.aPos.array, C = this.aCol.array, S = this.aSize.array, R = this.aRot.array;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (C[i * 4 + 3] !== 0) { C[i * 4 + 3] = 0; S[i] = 0; } continue; }
      this.life[i] -= dt;
      const t = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.v[i * 3] *= dr; this.v[i * 3 + 1] = this.v[i * 3 + 1] * dr - this.grav[i] * dt; this.v[i * 3 + 2] *= dr;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      this.rot[i] += this.spin[i] * dt;
      P[i * 3] = this.p[i * 3]; P[i * 3 + 1] = this.p[i * 3 + 1]; P[i * 3 + 2] = this.p[i * 3 + 2];
      C[i * 4] = this.c0[i * 3] + (this.c1[i * 3] - this.c0[i * 3]) * t;
      C[i * 4 + 1] = this.c0[i * 3 + 1] + (this.c1[i * 3 + 1] - this.c0[i * 3 + 1]) * t;
      C[i * 4 + 2] = this.c0[i * 3 + 2] + (this.c1[i * 3 + 2] - this.c0[i * 3 + 2]) * t;
      const fade = Math.min(1, t * 8) * (1 - t * t);
      C[i * 4 + 3] = this.a0[i] * fade;
      S[i] = this.size0[i] + (this.size1[i] - this.size0[i]) * t;
      R[i] = this.rot[i];
    }
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aRot.needsUpdate = true;
    if (fog) { this.mat.uniforms.fogColor.value.copy(fog.color); this.mat.uniforms.fogDensity.value = fog.density; }
  }
  setScale(h) { this.mat.uniforms.uScale.value = h; }
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    const soft = makeSoftSprite(64, 0.0);
    const smoke = makeSmokeSprite(128, 3);
    this.add = new ParticlePool(scene, 2500, soft, THREE.AdditiveBlending, 6);
    this.alpha = new ParticlePool(scene, 3000, smoke, THREE.NormalBlending, 5, true);
    // tracers
    this.tracerMax = 48;
    const tg = new THREE.BufferGeometry();
    this.tracerPos = new THREE.BufferAttribute(new Float32Array(this.tracerMax * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.tracerCol = new THREE.BufferAttribute(new Float32Array(this.tracerMax * 6), 3).setUsage(THREE.DynamicDrawUsage);
    tg.setAttribute('position', this.tracerPos); tg.setAttribute('color', this.tracerCol);
    tg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.tracers = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tracers.frustumCulled = false;
    scene.add(this.tracers);
    this.tracerData = Array.from({ length: this.tracerMax }, () => ({ life: 0, a: new THREE.Vector3(), b: new THREE.Vector3() }));
    this.tracerCursor = 0;
    // flash lights pool
    this.lights = [];
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffb060, 0, 18, 2); l.userData.life = 0; scene.add(l); this.lights.push(l); }
    this.lightCursor = 0;
    // debris
    this.debris = [];
    const dmat = new THREE.MeshStandardMaterial({ color: 0x9aa1a6, metalness: 0.8, roughness: 0.45 });
    const dgeo = new THREE.BoxGeometry(0.25, 0.02, 0.18);
    for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(dgeo, dmat); m.visible = false; m.castShadow = true; scene.add(m); this.debris.push({ mesh: m, v: new THREE.Vector3(), w: new THREE.Vector3(), life: 0 }); }
    this.debrisCursor = 0;
    this.emitters = []; // continuous emitters (campfires, vents, engine smoke)
  }

  setViewport(h, fov) { const s = h / (2 * Math.tan((fov * Math.PI) / 360)); this.add.setScale(s); this.alpha.setScale(s); }

  flashLight(pos, color = 0xffb060, intensity = 40, life = 0.06, distance = 18) {
    const l = this.lights[this.lightCursor]; this.lightCursor = (this.lightCursor + 1) % this.lights.length;
    l.position.copy(pos); l.color.setHex(color); l.intensity = intensity; l.distance = distance; l.userData.life = life; l.userData.max = life; l.userData.i0 = intensity;
  }

  muzzle(pos, dir, big = true) {
    for (let i = 0; i < (big ? 7 : 4); i++) {
      const s = Math.random() * 0.6;
      this.add.emit({ x: pos.x + dir.x * s * 0.4, y: pos.y + dir.y * s * 0.4, z: pos.z + dir.z * s * 0.4, vx: dir.x * 6 + (Math.random() - 0.5), vy: dir.y * 6 + (Math.random() - 0.5), vz: dir.z * 6 + (Math.random() - 0.5), life: 0.05 + Math.random() * 0.04, size0: big ? 0.35 : 0.22, size1: 0.05, c0: [3.5, 2.2, 0.9], c1: [1.5, 0.4, 0.1] });
    }
    for (let i = 0; i < 3; i++) this.alpha.emit({ x: pos.x, y: pos.y, z: pos.z, vx: dir.x * 1.5 + (Math.random() - 0.5) * 0.5, vy: 0.4 + Math.random() * 0.3, vz: dir.z * 1.5 + (Math.random() - 0.5) * 0.5, life: 0.8 + Math.random() * 0.5, size0: 0.15, size1: 0.7, c0: [0.7, 0.7, 0.7], alpha: 0.25, drag: 1.5 });
    this.flashLight(pos, 0xffa040, big ? 60 : 35, 0.06, 16);
  }

  tracer(a, b, color = [2.2, 1.6, 0.7]) {
    const t = this.tracerData[this.tracerCursor]; this.tracerCursor = (this.tracerCursor + 1) % this.tracerMax;
    t.a.copy(a); t.b.copy(b); t.life = 0.07; t.color = color;
  }

  impact(pos, normal, kind = 'dirt') {
    const n = normal || { x: 0, y: 1, z: 0 };
    if (kind === 'flesh') {
      for (let i = 0; i < 10; i++) this.alpha.emit({ x: pos.x, y: pos.y, z: pos.z, vx: (Math.random() - 0.5) * 2 + n.x, vy: Math.random() * 1.5, vz: (Math.random() - 0.5) * 2 + n.z, life: 0.5 + Math.random() * 0.4, size0: 0.08, size1: 0.35, c0: [0.45, 0.02, 0.02], c1: [0.25, 0.01, 0.01], alpha: 0.85, gravity: 6, drag: 2 });
      return;
    }
    if (kind === 'water') { this.splash(pos, 0.5); return; }
    const col = kind === 'metal' ? [0.8, 0.8, 0.8] : kind === 'wood' ? [0.55, 0.42, 0.3] : kind === 'sand' ? [0.85, 0.78, 0.6] : [0.5, 0.45, 0.4];
    for (let i = 0; i < 8; i++) this.alpha.emit({ x: pos.x, y: pos.y, z: pos.z, vx: n.x * 2 + (Math.random() - 0.5) * 2, vy: n.y * 2 + Math.random() * 1.5, vz: n.z * 2 + (Math.random() - 0.5) * 2, life: 0.5 + Math.random() * 0.6, size0: 0.08, size1: 0.5, c0: col, alpha: 0.6, gravity: 3, drag: 2.5 });
    if (kind === 'metal' || kind === 'stone') for (let i = 0; i < 6; i++) this.add.emit({ x: pos.x, y: pos.y, z: pos.z, vx: n.x * 4 + (Math.random() - 0.5) * 5, vy: n.y * 3 + Math.random() * 3, vz: n.z * 4 + (Math.random() - 0.5) * 5, life: 0.25 + Math.random() * 0.2, size0: 0.05, size1: 0.02, c0: [3, 2, 1], c1: [1, 0.3, 0.05], gravity: 9 });
  }

  splash(pos, scale = 1) {
    const n = Math.round(14 * scale) + 4;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (0.5 + Math.random() * 2.5) * scale;
      this.alpha.emit({ x: pos.x, y: pos.y + 0.05, z: pos.z, vx: Math.cos(a) * sp, vy: (2 + Math.random() * 4) * Math.sqrt(scale), vz: Math.sin(a) * sp, life: 0.7 + Math.random() * 0.6, size0: 0.15 * scale + 0.1, size1: 0.6 * scale + 0.3, c0: [0.9, 0.95, 1.0], alpha: 0.75, gravity: 9.8, drag: 0.5 });
    }
    for (let i = 0; i < 6 * scale; i++) this.alpha.emit({ x: pos.x + (Math.random() - 0.5) * scale, y: pos.y + 0.1, z: pos.z + (Math.random() - 0.5) * scale, vx: (Math.random() - 0.5), vy: 0.2, vz: (Math.random() - 0.5), life: 1.5, size0: 0.6 * scale, size1: 2.2 * scale, c0: [0.95, 0.97, 1], alpha: 0.35, drag: 1 });
  }

  bigSplash(pos) { this.splash(pos, 4.5); this.flashLight(pos, 0xffffff, 0, 0.01); }

  explosion(pos, scale = 1) {
    for (let i = 0; i < 40 * scale; i++) {
      const a = Math.random() * Math.PI * 2, e = Math.random() * 1.2, sp = 3 + Math.random() * 10 * scale;
      this.add.emit({ x: pos.x, y: pos.y, z: pos.z, vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp, vz: Math.sin(a) * Math.cos(e) * sp, life: 0.4 + Math.random() * 0.6, size0: 1.5 * scale, size1: 3 * scale, c0: [4, 2, 0.6], c1: [1.2, 0.2, 0.05], drag: 2.5 });
    }
    for (let i = 0; i < 30 * scale; i++) this.alpha.emit({ x: pos.x, y: pos.y, z: pos.z, vx: (Math.random() - 0.5) * 6, vy: 2 + Math.random() * 5, vz: (Math.random() - 0.5) * 6, life: 2.5 + Math.random() * 2, size0: 2 * scale, size1: 7 * scale, c0: [0.25, 0.22, 0.2], c1: [0.1, 0.1, 0.1], alpha: 0.7, drag: 1.2 });
    this.flashLight(pos, 0xff8030, 400 * scale, 0.35, 60);
  }

  spawnDebris(pos, count = 6, speed = 6) {
    for (let i = 0; i < count; i++) {
      const d = this.debris[this.debrisCursor]; this.debrisCursor = (this.debrisCursor + 1) % this.debris.length;
      d.mesh.position.copy(pos); d.mesh.visible = true; d.life = 6 + Math.random() * 4;
      d.v.set((Math.random() - 0.5) * speed, Math.random() * speed, (Math.random() - 0.5) * speed);
      d.w.set(Math.random() * 10, Math.random() * 10, Math.random() * 10);
      d.mesh.scale.setScalar(0.6 + Math.random() * 1.6);
    }
  }

  // Continuous emitters: kind = 'campfire' | 'torch' | 'steam' | 'smoke' | 'mist' | 'engineSmoke' | 'fire'
  addEmitter(kind, pos, opts = {}) { const e = { kind, pos: pos.clone ? pos.clone() : new THREE.Vector3(pos.x, pos.y, pos.z), acc: 0, active: true, rate: opts.rate ?? 1, follow: opts.follow || null, offset: opts.offset || null, far: !!opts.far, radius: opts.radius ?? 1 }; this.emitters.push(e); return e; }
  // light on the lit particles: sun + sky (linear RGB, scene units) and one local glow
  setLighting(light, glowPos, glowCol, glowR) {
    const u = this.alpha.mat.uniforms;
    u.uLight.value.copy(light);
    if (glowPos) { u.uGlowPos.value.copy(glowPos); u.uGlowCol.value.copy(glowCol); u.uGlowR.value = glowR; }
  }
  removeEmitter(e) { const i = this.emitters.indexOf(e); if (i >= 0) this.emitters.splice(i, 1); }

  runEmitter(e, dt, camPos) {
    if (!e.active) return;
    if (e.follow) { e.pos.copy(e.offset || new THREE.Vector3()); e.follow.localToWorld(e.pos); }
    if (camPos && !e.far && e.pos.distanceToSquared(camPos) > 400 * 400) return;
    const P = e.pos;
    e.acc += dt * e.rate;
    const r = Math.random;
    switch (e.kind) {
      case 'campfire':
        while (e.acc > 0.02) { e.acc -= 0.02;
          this.add.emit({ x: P.x + (r() - 0.5) * 0.5, y: P.y + 0.1, z: P.z + (r() - 0.5) * 0.5, vx: (r() - 0.5) * 0.3, vy: 1.2 + r() * 1.2, vz: (r() - 0.5) * 0.3, life: 0.35 + r() * 0.35, size0: 0.45, size1: 0.1, c0: [3.2, 1.4, 0.35], c1: [1.2, 0.2, 0.02] });
          if (r() < 0.25) this.alpha.emit({ x: P.x, y: P.y + 0.8, z: P.z, vx: (r() - 0.5) * 0.4, vy: 1 + r() * 0.5, vz: (r() - 0.5) * 0.4, life: 3 + r() * 2, size0: 0.3, size1: 2.2, c0: [0.35, 0.33, 0.32], alpha: 0.3, drag: 0.3 });
          if (r() < 0.06) this.add.emit({ x: P.x, y: P.y + 0.3, z: P.z, vx: (r() - 0.5) * 1, vy: 2 + r() * 2, vz: (r() - 0.5) * 1, life: 1.2, size0: 0.04, size1: 0.02, c0: [3, 1.5, 0.4], c1: [1, 0.2, 0] });
        } break;
      case 'torch':
        while (e.acc > 0.03) { e.acc -= 0.03;
          this.add.emit({ x: P.x + (r() - 0.5) * 0.08, y: P.y, z: P.z + (r() - 0.5) * 0.08, vx: (r() - 0.5) * 0.15, vy: 0.7 + r() * 0.6, vz: (r() - 0.5) * 0.15, life: 0.25 + r() * 0.2, size0: 0.16, size1: 0.04, c0: [3, 1.3, 0.3], c1: [1, 0.2, 0] });
        } break;
      case 'steam':
        while (e.acc > 0.12) { e.acc -= 0.12;
          this.alpha.emit({ x: P.x + (r() - 0.5) * 1.5, y: P.y, z: P.z + (r() - 0.5) * 1.5, vx: (r() - 0.5) * 0.5, vy: 1.5 + r() * 1.5, vz: (r() - 0.5) * 0.5, life: 4 + r() * 3, size0: 1, size1: 6, c0: [0.85, 0.85, 0.82], alpha: 0.22, drag: 0.2 });
        } break;
      case 'plume': {
        // the caldera's gas column: wide, slow and tall, leaning with the wind
        const R = e.radius, wx = this.wind?.x || 0, wz = this.wind?.z || 0;
        // buoyant gas rises fast inside the crater and slows as it cools; it clears the ~110 m walls
        // and spreads downwind as a broad, thinning plume
        while (e.acc > 0.3) { e.acc -= 0.3;
          const a = r() * 6.283, d = Math.sqrt(r()) * R;
          this.alpha.emit({ x: P.x + Math.cos(a) * d, y: P.y + r() * 3, z: P.z + Math.sin(a) * d, vx: wx * 0.5 + (r() - 0.5) * 0.8, vy: 9 + r() * 4, vz: wz * 0.5 + (r() - 0.5) * 0.8, life: 34 + r() * 14, size0: 7 + r() * 4, size1: 48 + r() * 20, c0: [0.82, 0.81, 0.78], c1: [0.74, 0.74, 0.75], alpha: 0.15, drag: 0.055, spin: (r() - 0.5) * 0.12 });
        } break;
      }
      case 'mist':
        while (e.acc > 0.08) { e.acc -= 0.08;
          this.alpha.emit({ x: P.x + (r() - 0.5) * 6, y: P.y + r() * 1.5, z: P.z + (r() - 0.5) * 6, vx: -0.8 - r(), vy: 0.6 + r() * 0.8, vz: (r() - 0.5) * 0.8, life: 3 + r() * 2, size0: 1.5, size1: 5, c0: [0.92, 0.95, 0.97], alpha: 0.18, drag: 0.4 });
        } break;
      case 'engineSmoke': case 'smoke':
        while (e.acc > 0.05) { e.acc -= 0.05;
          this.alpha.emit({ x: P.x + (r() - 0.5) * 0.4, y: P.y, z: P.z + (r() - 0.5) * 0.4, vx: (r() - 0.5) * 0.6, vy: 1.2 + r(), vz: (r() - 0.5) * 0.6, life: 4 + r() * 3, size0: 0.6, size1: 5, c0: [0.12, 0.11, 0.1], c1: [0.3, 0.3, 0.3], alpha: 0.55, drag: 0.3 });
        } break;
      case 'fire':
        while (e.acc > 0.015) { e.acc -= 0.015;
          this.add.emit({ x: P.x + (r() - 0.5) * 1.2, y: P.y, z: P.z + (r() - 0.5) * 1.2, vx: (r() - 0.5), vy: 2 + r() * 2, vz: (r() - 0.5), life: 0.4 + r() * 0.3, size0: 1.0, size1: 0.2, c0: [3.5, 1.4, 0.3], c1: [1, 0.15, 0] });
          if (r() < 0.4) this.alpha.emit({ x: P.x, y: P.y + 1, z: P.z, vx: (r() - 0.5), vy: 2 + r(), vz: (r() - 0.5), life: 3 + r() * 2, size0: 1, size1: 6, c0: [0.08, 0.07, 0.07], c1: [0.25, 0.25, 0.25], alpha: 0.6, drag: 0.3 });
        } break;
    }
  }

  update(dt, camera, fog) {
    for (const e of this.emitters) this.runEmitter(e, dt, camera?.position);
    this.add.update(dt, fog); this.alpha.update(dt, fog);
    // tracers
    const tp = this.tracerPos.array, tc = this.tracerCol.array;
    for (let i = 0; i < this.tracerMax; i++) {
      const t = this.tracerData[i];
      if (t.life > 0) {
        t.life -= dt;
        const k = Math.max(0, t.life / 0.07);
        tp.set([t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z], i * 6);
        const c = t.color;
        tc.set([c[0] * k * 0.3, c[1] * k * 0.3, c[2] * k * 0.3, c[0] * k, c[1] * k, c[2] * k], i * 6);
        // advance the segment along its direction so it reads as a moving round
        const dx = t.b.x - t.a.x, dy = t.b.y - t.a.y, dz = t.b.z - t.a.z;
        t.a.x += dx * 0.5; t.a.y += dy * 0.5; t.a.z += dz * 0.5;
      } else { tc.fill(0, i * 6, i * 6 + 6); }
    }
    this.tracerPos.needsUpdate = this.tracerCol.needsUpdate = true;
    for (const l of this.lights) if (l.userData.life > 0) { l.userData.life -= dt; l.intensity = l.userData.i0 * Math.max(0, l.userData.life / l.userData.max); }
    for (const d of this.debris) {
      if (d.life <= 0) continue;
      d.life -= dt;
      d.v.y -= 9.8 * dt;
      d.mesh.position.addScaledVector(d.v, dt);
      d.mesh.rotation.x += d.w.x * dt; d.mesh.rotation.y += d.w.y * dt; d.mesh.rotation.z += d.w.z * dt;
      const g = Math.max(heightAt(d.mesh.position.x, d.mesh.position.z), -0.2);
      if (d.mesh.position.y < g + 0.02) { d.mesh.position.y = g + 0.02; d.v.multiplyScalar(0.3); d.v.y = Math.abs(d.v.y) * 0.3; d.w.multiplyScalar(0.5); }
      if (d.life <= 0) d.mesh.visible = false;
    }
  }
}
