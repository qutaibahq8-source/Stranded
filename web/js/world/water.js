// Ocean + lagoon water, the freshwater pool, Silver Falls and the caldera lava.
import * as THREE from 'three';
import { makeWaterNormalTexture, makeNoiseTexture } from '../util/textures.js';
import { GRID, POOL, FALLS, LAVA } from './heightfield.js';
import { WORLD } from '../data.js';

const WAVES = [ // dirX, dirZ, wavelength, steepness(Q), amplitude
  [0.83, 0.55, 62, 0.55, 0.42],
  [-0.39, 0.92, 37, 0.5, 0.24],
  [0.97, -0.25, 23, 0.45, 0.13],
  [0.2, 0.98, 13, 0.4, 0.06],
];

const COMMON = /* glsl */`
  uniform sampler2D uHeight; uniform float uHalf;
  uniform float uTime; uniform float uLevel; uniform float uStorm; uniform float uWaveScale;
  uniform vec4 uW0; uniform vec4 uW1; uniform vec4 uW2; uniform vec4 uW3; // dir.xy, wavelength, Q
  uniform vec4 uA;  // amplitudes
  float terrainH(vec2 xz) {
    vec2 uv = (xz + uHalf) / (2.0 * uHalf);
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return -80.0;
    return texture2D(uHeight, uv).r;
  }
  void gerstner(vec4 w, float amp, vec2 p, inout vec3 disp, inout vec3 tangent, inout vec3 binormal) {
    float k = 6.28318 / w.z;
    float c = sqrt(9.81 / k);
    vec2 d = normalize(w.xy);
    float f = k * (dot(d, p) - c * uTime);
    float a = amp;
    float q = w.w / (k * max(a, 0.0001) * 4.0);
    q = min(q, 1.0);
    disp.x += q * a * d.x * cos(f);
    disp.z += q * a * d.y * cos(f);
    disp.y += a * sin(f);
    tangent += vec3(-q * d.x * d.x * k * a * sin(f), d.x * k * a * cos(f), -q * d.x * d.y * k * a * sin(f));
    binormal += vec3(-q * d.x * d.y * k * a * sin(f), d.y * k * a * cos(f), -q * d.y * d.y * k * a * sin(f));
  }
`;

export function makeWaterMaterial(heightTex, { level = 0, waves = 1, fresh = false } = {}) {
  const uniforms = {
    uHeight: { value: heightTex }, uHalf: { value: GRID.half },
    uTime: { value: 0 }, uLevel: { value: level }, uStorm: { value: 0 }, uWaveScale: { value: waves },
    uW0: { value: new THREE.Vector4(WAVES[0][0], WAVES[0][1], WAVES[0][2], WAVES[0][3]) },
    uW1: { value: new THREE.Vector4(WAVES[1][0], WAVES[1][1], WAVES[1][2], WAVES[1][3]) },
    uW2: { value: new THREE.Vector4(WAVES[2][0], WAVES[2][1], WAVES[2][2], WAVES[2][3]) },
    uW3: { value: new THREE.Vector4(WAVES[3][0], WAVES[3][1], WAVES[3][2], WAVES[3][3]) },
    uA: { value: new THREE.Vector4(WAVES[0][4], WAVES[1][4], WAVES[2][4], WAVES[3][4]) },
    uNormal: { value: makeWaterNormalTexture(256, fresh ? 9 : 5) },
    uFoam: { value: makeNoiseTexture(128, 21) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(1, 1, 1) },
    uSunFactor: { value: 1 },
    uHorizon: { value: new THREE.Color(0.7, 0.8, 0.9) },
    uZenith: { value: new THREE.Color(0.3, 0.5, 0.8) },
    uAmbient: { value: new THREE.Color(0.6, 0.7, 0.8) },
    uFogColor: { value: new THREE.Color() },
    uFogDensity: { value: 0.0004 },
    uReefR: { value: WORLD.reefRadius },
    uFresh: { value: fresh ? 1 : 0 },
    uRain: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    vertexShader: COMMON + /* glsl */`
      varying vec3 vWPos; varying vec3 vNrm; varying float vDepth; varying float vCrest;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float depth = uLevel - terrainH(wp.xz);
        float distCam = length(wp.xz - cameraPosition.xz);
        float amp = uWaveScale * mix(0.08, 1.0, smoothstep(1.5, 30.0, depth)) * (1.0 + 3.2 * uStorm) * (1.0 - smoothstep(320.0, 1100.0, distCam));
        vec3 disp = vec3(0.0); vec3 t = vec3(1.0, 0.0, 0.0); vec3 b = vec3(0.0, 0.0, 1.0);
        gerstner(uW0, uA.x * amp, wp.xz, disp, t, b);
        gerstner(uW1, uA.y * amp, wp.xz, disp, t, b);
        gerstner(uW2, uA.z * amp, wp.xz, disp, t, b);
        gerstner(uW3, uA.w * amp, wp.xz, disp, t, b);
        wp.xyz += disp;
        vCrest = disp.y / max(0.05, (uA.x + uA.y) * amp);
        vNrm = normalize(cross(b, t));
        vWPos = wp.xyz; vDepth = depth;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: COMMON + /* glsl */`
      uniform sampler2D uNormal; uniform sampler2D uFoam;
      uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunFactor;
      uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uAmbient;
      uniform vec3 uFogColor; uniform float uFogDensity; uniform float uReefR; uniform float uFresh; uniform float uRain;
      varying vec3 vWPos; varying vec3 vNrm; varying float vDepth; varying float vCrest;
      void main() {
        float depth = uLevel - terrainH(vWPos.xz);
        vec3 V = normalize(cameraPosition - vWPos);
        float dist = length(cameraPosition - vWPos);
        // ripple normals (two scrolling layers + a slow large layer)
        vec2 uv = vWPos.xz;
        vec3 n1 = texture2D(uNormal, uv * 0.045 + vec2(uTime * 0.012, uTime * 0.007)).xzy * 2.0 - 1.0;
        vec3 n2 = texture2D(uNormal, uv * 0.11 - vec2(uTime * 0.018, -uTime * 0.011)).xzy * 2.0 - 1.0;
        vec3 n3 = texture2D(uNormal, uv * 0.012 + vec2(-uTime * 0.004, uTime * 0.006)).xzy * 2.0 - 1.0;
        float rippleK = mix(0.55, 0.25, smoothstep(30.0, 400.0, dist)) * (1.0 + uStorm + uRain * 0.6);
        vec3 N = normalize(vNrm + vec3(n1.x + n2.x * 0.6 + n3.x * 0.8, 0.0, n1.z + n2.z * 0.6 + n3.z * 0.8) * rippleK);
        bool under = !gl_FrontFacing;
        if (under) N = -N;

        // water body color by depth
        vec3 shallow = mix(vec3(0.33, 0.88, 0.80), vec3(0.42, 0.74, 0.62), uFresh);
        vec3 mid = mix(vec3(0.03, 0.50, 0.60), vec3(0.10, 0.40, 0.38), uFresh);
        vec3 deep = vec3(0.008, 0.10, 0.22);
        vec3 body = mix(shallow, mid, smoothstep(0.4, 4.5, depth));
        body = mix(body, deep, smoothstep(6.0, 45.0, depth));
        body = mix(body, body * vec3(0.55, 0.6, 0.65), uStorm * 0.7);
        float sunDiff = max(dot(vec3(0.0, 1.0, 0.0), uSunDir), 0.0);
        vec3 lit = body * (uAmbient * 0.9 + uSunColor * sunDiff * 0.55 * uSunFactor);
        // subsurface glow through wave crests
        float sss = pow(max(dot(V, -uSunDir), 0.0), 3.0) * clamp(vCrest, 0.0, 1.0);
        lit += vec3(0.1, 0.55, 0.5) * sss * 0.6 * uSunFactor;

        vec3 R = reflect(-V, N);
        vec3 sky = mix(uHorizon, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.45));
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        float spec = pow(max(dot(R, uSunDir), 0.0), 900.0) * 10.0 + pow(max(dot(R, uSunDir), 0.0), 90.0) * 0.35;
        vec3 col = mix(lit, sky, fres * (under ? 0.0 : 1.0)) + uSunColor * spec * uSunFactor * (1.0 - uStorm * 0.85);

        // foam: shoreline wash, reef surf, storm whitecaps
        float fn = texture2D(uFoam, uv * 0.08 + vec2(uTime * 0.01)).r * 0.6 + texture2D(uFoam, uv * 0.31 - vec2(uTime * 0.02)).g * 0.4;
        float shore = (1.0 - smoothstep(0.0, 0.55, depth)) * (0.55 + 0.45 * sin(depth * 14.0 - uTime * 1.6 + fn * 4.0));
        float r = length(vWPos.xz);
        float reef = (1.0 - smoothstep(0.2, 1.6, depth)) * (1.0 - smoothstep(18.0, 40.0, abs(r - uReefR)));
        reef *= 0.45 + 0.55 * sin(r * 0.21 - uTime * 1.3 + fn * 3.0);
        float caps = uStorm * smoothstep(0.62, 1.0, vCrest + fn * 0.3) * (1.0 - smoothstep(140.0, 460.0, dist)); // fade before the mesh gets too coarse to resolve crests
        float foam = clamp(max(max(shore, reef * (1.0 - uFresh)), caps) * smoothstep(0.35, 0.7, fn + 0.25), 0.0, 1.0);
        col = mix(col, vec3(0.92, 0.95, 0.95) * (uAmbient * 0.6 + uSunColor * 0.5 * uSunFactor + 0.08), foam * 0.85);

        // transparency: clear shallows, opaque deep / grazing
        float alpha = mix(0.28, 0.97, smoothstep(0.0, 3.8, depth));
        alpha = max(alpha, fres * 0.9);
        alpha = max(alpha, foam);
        alpha *= smoothstep(-0.02, 0.12, depth);
        if (under) { col = mix(vec3(0.02, 0.22, 0.28), sky * 0.6, pow(max(dot(N, V), 0.0), 2.0)); alpha = 0.92; }

        // fog
        float f = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, f);
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }`,
  });
  return mat;
}

// Polar grid that follows the camera: dense near the viewer, sparse to the horizon.
function makeOceanGeometry() {
  const rings = 96, segs = 160;
  const radii = [0];
  for (let i = 1; i <= rings; i++) radii.push(0.6 * Math.pow(1.1, i) + i * 0.8);
  const pos = [0, 0, 0];
  for (let r = 1; r <= rings; r++) for (let s = 0; s < segs; s++) {
    const a = (s / segs) * Math.PI * 2;
    pos.push(Math.cos(a) * radii[r], 0, Math.sin(a) * radii[r]);
  }
  const idx = [];
  for (let s = 0; s < segs; s++) idx.push(0, 1 + ((s + 1) % segs), 1 + s);
  for (let r = 1; r < rings; r++) for (let s = 0; s < segs; s++) {
    const a = 1 + (r - 1) * segs + s, b = 1 + (r - 1) * segs + ((s + 1) % segs);
    const c = a + segs, d = b + segs;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radii[rings] + 10);
  return g;
}

export class WaterSystem {
  constructor(scene, heightTex) {
    this.scene = scene;
    this.ocean = new THREE.Mesh(makeOceanGeometry(), makeWaterMaterial(heightTex, { level: 0, waves: 1 }));
    this.ocean.renderOrder = 2;
    this.ocean.frustumCulled = false;
    scene.add(this.ocean);

    // freshwater pool at the foot of the falls
    const poolGeo = new THREE.CircleGeometry(POOL.r + 4, 48);
    poolGeo.rotateX(-Math.PI / 2);
    this.pool = new THREE.Mesh(poolGeo, makeWaterMaterial(heightTex, { level: POOL.level, waves: 0, fresh: true }));
    this.pool.position.set(POOL.x, POOL.level, POOL.z);
    this.pool.renderOrder = 2;
    scene.add(this.pool);

    this.mats = [this.ocean.material, this.pool.material];
    this.storm = 0;
    this.makeFalls();
    this.makeLava();
  }

  makeFalls() {
    const h = FALLS.top - FALLS.bottom + 1;
    const geo = new THREE.PlaneGeometry(FALLS.width, h, 8, 24);
    // curve outward at the top lip
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i); const t = (y + h / 2) / h; // 0 bottom .. 1 top
      p.setZ(i, Math.pow(t, 3) * 2.2 + Math.sin(p.getX(i) * 0.9) * 0.25);
    }
    geo.computeVertexNormals();
    this.fallsUniforms = { uTime: { value: 0 }, uNoise: { value: makeNoiseTexture(128, 33) }, uLight: { value: new THREE.Color(1, 1, 1) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.fallsUniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uTime; uniform sampler2D uNoise; uniform vec3 uLight; varying vec2 vUv;
        void main(){
          float s1 = texture2D(uNoise, vec2(vUv.x * 1.3, vUv.y * 0.6 + uTime * 0.9)).r;
          float s2 = texture2D(uNoise, vec2(vUv.x * 3.1 + 0.3, vUv.y * 1.4 + uTime * 1.7)).g;
          float streak = smoothstep(0.35, 0.8, s1 * 0.6 + s2 * 0.5);
          float edge = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
          vec3 col = mix(vec3(0.55, 0.75, 0.78), vec3(1.0), streak) * uLight;
          float a = (0.45 + 0.5 * streak) * edge * smoothstep(1.0, 0.97, vUv.y);
          a = max(a, smoothstep(0.12, 0.0, vUv.y) * edge);
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });
    this.falls = new THREE.Mesh(geo, mat);
    this.falls.position.set(FALLS.x + 1.0, FALLS.bottom + h / 2 - 0.5, FALLS.z);
    this.falls.rotation.y = -Math.PI / 2; // face west (-X)
    this.falls.renderOrder = 3;
    this.scene.add(this.falls);
  }

  makeLava() {
    this.lavaUniforms = { uTime: { value: 0 }, uNoise: { value: makeNoiseTexture(256, 44) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.lavaUniforms,
      vertexShader: `varying vec2 vXZ; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vXZ = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uTime; uniform sampler2D uNoise; varying vec2 vXZ;
        void main(){
          vec2 p = vXZ * 0.06;
          float n = texture2D(uNoise, p + vec2(uTime * 0.004, uTime * 0.003)).r;
          float n2 = texture2D(uNoise, p * 2.7 - vec2(uTime * 0.007, 0.0)).g;
          float crust = smoothstep(0.42, 0.62, n * 0.7 + n2 * 0.4);
          float pulse = 0.85 + 0.15 * sin(uTime * 1.7 + n * 9.0);
          vec3 hot = vec3(4.0, 1.25, 0.18) * pulse;
          vec3 cool = vec3(0.06, 0.03, 0.025);
          vec3 col = mix(hot, cool, crust);
          col += vec3(1.4, 0.35, 0.05) * (1.0 - crust) * smoothstep(0.6, 0.9, n2);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const geo = new THREE.CircleGeometry(LAVA.r + 3, 40);
    geo.rotateX(-Math.PI / 2);
    this.lava = new THREE.Mesh(geo, mat);
    this.lava.position.set(LAVA.x, LAVA.level, LAVA.z);
    this.scene.add(this.lava);
    this.lavaLight = new THREE.PointLight(0xff5a1a, 900, 140, 1.6);
    this.lavaLight.position.set(LAVA.x, LAVA.level + 8, LAVA.z);
    this.scene.add(this.lavaLight);
  }

  setQuality(q) {
    this.ocean.material.uniforms.uWaveScale.value = q === 'low' ? 0.6 : 1;
  }

  update(dt, time, camera, sky, weather) {
    // snap ocean to the camera to keep vertex density where it matters
    const snap = 2;
    this.ocean.position.set(Math.round(camera.position.x / snap) * snap, 0, Math.round(camera.position.z / snap) * snap);
    for (const m of this.mats) {
      const u = m.uniforms;
      u.uTime.value = time;
      u.uStorm.value = weather.storm;
      u.uRain.value = weather.rain;
      u.uSunDir.value.copy(sky.sunFactor > 0.02 ? sky.sunDir : sky.moonDir);
      u.uSunColor.value.copy(sky.sun.color).multiplyScalar(Math.min(1.4, sky.sun.intensity / 2.4 + 0.05));
      u.uSunFactor.value = Math.max(sky.sunFactor, 0.25 * (1 - sky.sunFactor));
      u.uHorizon.value.copy(sky.horizonColor);
      u.uZenith.value.copy(sky.zenithColor);
      u.uAmbient.value.copy(sky.hemi.color).multiplyScalar(Math.min(1.2, sky.hemi.intensity));
      u.uFogColor.value.copy(this.scene.fog.color);
      u.uFogDensity.value = this.scene.fog.density;
    }
    this.fallsUniforms.uTime.value = time;
    this.fallsUniforms.uLight.value.setScalar(0.25 + 0.75 * sky.sunFactor);
    this.lavaUniforms.uTime.value = time;
    this.lavaLight.intensity = 800 + Math.sin(time * 3.1) * 120 + Math.sin(time * 7.3) * 60;
  }

  // Wave height at a world point (approximate, used for floating objects and swimming).
  waveHeight(x, z, time, depth = 20) {
    const amp = mix(0.08, 1.0, sat((depth - 1.5) / 28.5)) * (1 + 3.2 * this.storm);
    let y = 0;
    for (const w of WAVES) {
      const k = (Math.PI * 2) / w[2];
      const c = Math.sqrt(9.81 / k);
      const len = Math.hypot(w[0], w[1]);
      const f = k * ((w[0] / len) * x + (w[1] / len) * z - c * time);
      y += w[4] * amp * Math.sin(f);
    }
    return y;
  }
}
const sat = (v) => Math.min(1, Math.max(0, v));
const mix = (a, b, t) => a + (b - a) * t;
