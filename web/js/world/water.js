// Ocean + lagoon water, the freshwater pool, Silver Falls and the caldera lava.
import * as THREE from 'three';
import { makeWaterNormalTexture, makeNoiseTexture } from '../util/textures.js';
import { GRID, POOL, FALLS, LAVA } from './heightfield.js';
import { ATMO_GLSL } from './atmosphere.js';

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
  // metres outside the barrier reef crest (negative in the lagoon); the reef follows the coast
  float reefD(vec2 xz) {
    vec2 uv = (xz + uHalf) / (2.0 * uHalf);
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 400.0;
    return texture2D(uHeight, uv).g;
  }
  // 0..1: sheltered brackish water among the mangroves (no surf, stained by tannin and silt)
  float calmW(vec2 xz) {
    vec2 uv = (xz + uHalf) / (2.0 * uHalf);
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
    return texture2D(uHeight, uv).b;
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

export function makeWaterMaterial(heightTex, { level = 0, waves = 1, fresh = false, atmo = {} } = {}) {
  const uniforms = {
    ...atmo,
    uHeight: { value: heightTex }, uHalf: { value: GRID.half },
    uTime: { value: 0 }, uLevel: { value: level }, uStorm: { value: 0 }, uWaveScale: { value: waves },
    uW0: { value: new THREE.Vector4(WAVES[0][0], WAVES[0][1], WAVES[0][2], WAVES[0][3]) },
    uW1: { value: new THREE.Vector4(WAVES[1][0], WAVES[1][1], WAVES[1][2], WAVES[1][3]) },
    uW2: { value: new THREE.Vector4(WAVES[2][0], WAVES[2][1], WAVES[2][2], WAVES[2][3]) },
    uW3: { value: new THREE.Vector4(WAVES[3][0], WAVES[3][1], WAVES[3][2], WAVES[3][3]) },
    uA: { value: new THREE.Vector4(WAVES[0][4], WAVES[1][4], WAVES[2][4], WAVES[3][4]) },
    uNormal: { value: (() => { const t = makeWaterNormalTexture(256, fresh ? 9 : 5); t.anisotropy = 8; return t; })() },
    uFoam: { value: makeNoiseTexture(128, 21) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunE: { value: new THREE.Color(1, 1, 1) },
    uSkyE: { value: new THREE.Color(0.5, 0.6, 0.8) },
    uSunFactor: { value: 1 },
    uRefr: { value: null }, uRefrDepth: { value: null }, uRefrOn: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
    uClouds: { value: null }, uCloudsOn: { value: 0 },
    uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uViewProj: { value: new THREE.Matrix4() },
    uFresh: { value: fresh ? 1 : 0 },
    uRain: { value: 0 },
    uImpact: { value: new THREE.Vector3(0, 0, 0) }, // x, z, radius of churned water under a waterfall
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true, // drawn after all opaque geometry, which it refracts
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
    fragmentShader: COMMON + ATMO_GLSL + /* glsl */`
      uniform sampler2D uNormal; uniform sampler2D uFoam;
      uniform sampler2D uRefr; uniform sampler2D uRefrDepth; uniform float uRefrOn; uniform vec2 uRes;
      uniform sampler2D uClouds; uniform float uCloudsOn;
      uniform mat4 uProjInv; uniform mat4 uCamWorld; uniform mat4 uViewProj;
      uniform vec3 uSunDir; uniform vec3 uSunE; uniform vec3 uSkyE; uniform float uSunFactor;
      uniform float uFresh; uniform float uRain; uniform vec3 uImpact;
      varying vec3 vWPos; varying vec3 vNrm; varying float vDepth; varying float vCrest;

      vec3 scenePos(vec2 uv, out float z) {
        z = texture2D(uRefrDepth, uv).r;
        vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
        return (uCamWorld * vec4(v.xyz / v.w, 1.0)).xyz;
      }
      float ggx(float nh, float a) { float a2 = a * a; float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }

      void main() {
        float hDepth = uLevel - terrainH(vWPos.xz);
        vec3 V = normalize(cameraPosition - vWPos);
        float dist = length(cameraPosition - vWPos);
        // ripple normals (two scrolling layers + a slow large layer), flattened with distance
        vec2 uv = vWPos.xz;
        vec3 n1 = texture2D(uNormal, uv * 0.045 + vec2(uTime * 0.012, uTime * 0.007)).xzy * 2.0 - 1.0;
        vec3 n2 = texture2D(uNormal, uv * 0.11 - vec2(uTime * 0.018, -uTime * 0.011)).xzy * 2.0 - 1.0;
        vec3 n3 = texture2D(uNormal, uv * 0.012 + vec2(-uTime * 0.004, uTime * 0.006)).xzy * 2.0 - 1.0;
        float graze = clamp(abs(V.y) * 4.0, 0.0, 1.0);
        float rippleK = mix(0.5, 0.14, smoothstep(30.0, 500.0, dist)) * mix(0.45, 1.0, graze) * (1.0 + uStorm + uRain * 0.6);
        vec3 N = normalize(vNrm + vec3(n1.x + n2.x * 0.6 + n3.x * 0.8, 0.0, n1.z + n2.z * 0.6 + n3.z * 0.8) * rippleK);
        bool under = !gl_FrontFacing;
        if (under) N = -N;

        // ---- inherent optical properties (1/m): absorption a, backscatter bb, total scatter b.
        // Clear tropical ocean outside the reef; the lagoon carries fine coral sediment (milkier, greener).
        float rD = reefD(vWPos.xz);
        float lagoon = (1.0 - smoothstep(-25.0, 25.0, rD)) * (1.0 - uFresh);
        vec3 a = mix(vec3(0.46, 0.068, 0.028), vec3(0.47, 0.085, 0.06), lagoon);
        vec3 bb = mix(vec3(0.0022, 0.0030, 0.0042), vec3(0.008, 0.010, 0.011), lagoon);
        float b = mix(0.05, 0.16, lagoon);
        a = mix(a, vec3(0.38, 0.11, 0.12), uFresh); bb = mix(bb, vec3(0.006, 0.007, 0.006), uFresh); b = mix(b, 0.3, uFresh);
        float calm = calmW(vWPos.xz) * (1.0 - uFresh);
        // mangrove creeks: tannin absorbs the blue, suspended silt scatters a khaki brown
        a = mix(a, vec3(0.6, 0.55, 0.9), calm); bb = mix(bb, vec3(0.03, 0.026, 0.016), calm); b = mix(b, 0.9, calm);
        bb *= 1.0 + uStorm * 4.0; b *= 1.0 + uStorm * 3.0;
        vec3 Kd = a + bb;

        // light reaching just below the surface
        float sunUp = max(uSunDir.y, 0.0);
        float muS = sqrt(1.0 - (1.0 - sunUp * sunUp) / 1.77); // refracted sun cosine
        vec3 Ed = uSunE * sunUp * uSunFactor + uSkyE;

        // ---- what lies under the surface (screen-space refraction)
        vec2 suv = gl_FragCoord.xy / uRes;
        float zW = gl_FragCoord.z;
        vec3 floorC = vec3(0.0); float thick = 1e4; float floorD = 1e4;
        if (uRefrOn > 0.5 && !under) {
          vec3 nv = (viewMatrix * vec4(N.x, 0.0, N.z, 0.0)).xyz;
          vec2 ruv = clamp(suv + nv.xy * 0.045 / (1.0 + dist * 0.03), vec2(0.001), vec2(0.999));
          float z; vec3 P = scenePos(ruv, z);
          if (z < zW) { ruv = suv; P = scenePos(ruv, z); }   // refracted onto something in front: don't
          floorC = texture2D(uRefr, ruv).rgb;
          if (z < 0.99999) { thick = max(length(P - vWPos), 0.0); floorD = max(uLevel - P.y, 0.0); }
        }
        // floor light: attenuated on the way down (sun path) and on the way up to the eye
        vec3 Tview = exp(-(a + b) * thick);
        vec3 Tdown = exp(-Kd * floorD / max(muS, 0.25));
        vec3 Lfloor = floorC * Tdown * Tview;
        // water-leaving radiance from the column (Gordon 1988 approximation of remote-sensing reflectance)
        vec3 rrs = 0.089 * bb / (a + bb) + 0.125 * (bb / (a + bb)) * (bb / (a + bb));
        vec3 Lcol = Ed * rrs * (1.0 - exp(-2.0 * Kd * thick));
        // sunlight scattered forward through thin wave crests
        float sss = pow(max(dot(V, -uSunDir), 0.0), 4.0) * clamp(vCrest, 0.0, 1.0) * (1.0 - uFresh);
        Lcol += uSunE * uSunFactor * vec3(0.02, 0.09, 0.08) * sss;
        vec3 Lunder = Lfloor + Lcol;

        // ---- surface reflection: sky (+ clouds, reprojected from the cloud buffer) and the sun
        vec3 R = reflect(-V, N);
        if (R.y < 0.01) R = normalize(vec3(R.x, 0.01, R.z));
        vec3 sky = atmoRadiance(R);
        if (uCloudsOn > 0.5) {
          vec4 cp = uViewProj * vec4(R, 0.0);
          if (cp.w > 0.0) {
            vec2 cuv = cp.xy / cp.w * 0.5 + 0.5;
            float inside = smoothstep(0.0, 0.08, cuv.x) * smoothstep(1.0, 0.92, cuv.x) * smoothstep(0.0, 0.08, cuv.y) * smoothstep(1.0, 0.92, cuv.y);
            vec4 cl = texture2D(uClouds, clamp(cuv, 0.0, 1.0));
            sky = mix(sky, sky * cl.a + cl.rgb, inside);
          }
        }
        float rough = mix(0.035, 0.16, smoothstep(40.0, 900.0, dist)) + uStorm * 0.18 + uRain * 0.05;
        float NdV = max(dot(N, V), 0.0);
        float F = 0.02 + (max(1.0 - rough * 2.5, 0.02) - 0.02) * pow(1.0 - NdV, 5.0);
        vec3 H = normalize(V + uSunDir);
        float spec = ggx(max(dot(N, H), 0.0), rough + 0.02) * F / max(4.0 * NdV, 0.15);
        spec = min(spec, 60.0) * step(0.0, uSunDir.y + 0.02);
        vec3 col = mix(Lunder, sky, F) + uSunE * uSunFactor * spec * (1.0 - uStorm * 0.85);

        // ---- foam: shoreline wash, reef surf, storm whitecaps (lit like a rough white surface)
        float fn = texture2D(uFoam, uv * 0.08 + vec2(uTime * 0.01)).r * 0.6 + texture2D(uFoam, uv * 0.31 - vec2(uTime * 0.02)).g * 0.4;
        // wash from the sea bed's own depth; whatever else is near the surface (rocks, posts, a fish) only
        // gets a thin contact line where it breaks through, or it would be painted white from end to end
        float shore = (1.0 - smoothstep(0.0, 0.5, hDepth)) * (0.5 + 0.5 * sin(hDepth * 14.0 - uTime * 1.6 + fn * 4.0)) * (1.0 - 0.92 * calm);
        shore = max(shore, (1.0 - smoothstep(0.0, 0.05, floorD)) * 0.5 * (1.0 - calm));
        float reef = (1.0 - smoothstep(0.2, 1.6, hDepth)) * (1.0 - smoothstep(18.0, 40.0, abs(rD)));
        reef *= 0.45 + 0.55 * sin(rD * 0.21 - uTime * 1.3 + fn * 3.0);
        float caps = uStorm * smoothstep(0.62, 1.0, vCrest + fn * 0.3) * (1.0 - smoothstep(140.0, 460.0, dist));
        float foam = clamp(max(max(shore, reef * (1.0 - uFresh)), caps) * smoothstep(0.35, 0.7, fn + 0.25), 0.0, 1.0);
        if (uImpact.z > 0.0) {
          float di = length(vWPos.xz - uImpact.xy) / uImpact.z;
          float ring = sin(di * 9.0 - uTime * 3.0 + fn * 5.0) * 0.5 + 0.5;
          foam = max(foam, (1.0 - smoothstep(0.25, 1.0, di)) * mix(0.55, 1.0, ring) * smoothstep(0.25, 0.65, fn + 0.3 - di * 0.25));
        }
        vec3 foamC = vec3(0.8) * (uSunE * sunUp * uSunFactor * 0.9 + uSkyE) / 3.14159;
        col = mix(col, foamC, foam * 0.85);

        if (under) {
          // looking up: Snell's window onto the world above, total internal reflection outside it
          float c = max(dot(N, V), 0.0);
          float win = smoothstep(0.6, 0.72, c);
          vec3 deepC = Ed * vec3(0.0004, 0.006, 0.009);
          col = mix(deepC, atmoRadiance(normalize(vec3(-V.x, abs(V.y) + 0.3, -V.z))) * 0.8, win);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  mat.blending = THREE.NoBlending;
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
  constructor(scene, heightTex, sky) {
    this.scene = scene;
    const atmo = sky ? sky.uniforms : {};
    this.ocean = new THREE.Mesh(makeOceanGeometry(), makeWaterMaterial(heightTex, { level: 0, waves: 1, atmo }));
    this.ocean.renderOrder = 2;
    this.ocean.frustumCulled = false;
    scene.add(this.ocean);

    // freshwater pool at the foot of the falls
    const poolGeo = new THREE.CircleGeometry(POOL.r + 4, 48);
    poolGeo.rotateX(-Math.PI / 2);
    this.pool = new THREE.Mesh(poolGeo, makeWaterMaterial(heightTex, { level: POOL.level, waves: 0, fresh: true, atmo }));
    this.pool.position.set(POOL.x, POOL.level, POOL.z);
    this.pool.renderOrder = 2;
    scene.add(this.pool);

    this.mats = [this.ocean.material, this.pool.material];
    // water is drawn first among the transparent objects: after the sky dome layers, before particles/rain
    this.ocean.renderOrder = -4; this.pool.renderOrder = -4;
    this.storm = 0;
    this.makeFalls();
    this.makeLava();
  }

  // Silver Falls: a curtain that leaves the lip with a little forward speed and follows a ballistic arc.
  // The texture is parameterised by time of flight, so streaks accelerate as they fall; the sheet starts
  // glassy at the lip and aerates into white water. Spray mist rises where it lands.
  makeFalls() {
    const h = FALLS.top - FALLS.bottom + 1.5, g = 9.81, v0 = 1.7;
    const geo = new THREE.PlaneGeometry(FALLS.width, h, 18, 56);
    const p = geo.attributes.position;
    const flight = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), x = p.getX(i);
      const fallen = h / 2 - y;                       // metres below the lip
      const tf = Math.sqrt((2 * fallen) / g);         // seconds since leaving the lip
      flight[i] = tf;
      const spread = 1 + 0.28 * (fallen / h);
      p.setX(i, x * spread);
      p.setZ(i, 0.6 + v0 * tf + Math.sin(x * 0.9) * 0.22 * (fallen / h));
    }
    geo.setAttribute('flight', new THREE.BufferAttribute(flight, 1));
    geo.computeVertexNormals();
    this.fallsUniforms = {
      uTime: { value: 0 }, uNoise: { value: makeNoiseTexture(128, 33) },
      uSunDir: this.mats[1].uniforms.uSunDir, uSunE: this.mats[1].uniforms.uSunE, uSkyE: this.mats[1].uniforms.uSkyE,
      uTotal: { value: Math.sqrt((2 * h) / g) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.fallsUniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `attribute float flight; uniform float uTime; varying vec2 vUv; varying float vT; varying vec3 vN; varying vec3 vW;
        void main(){
          vUv = uv; vT = flight;
          vec3 p = position;
          p.z += sin(uTime * 2.3 + p.x * 1.7 + flight * 3.0) * 0.08 * flight;
          vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz;
          vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `uniform float uTime; uniform sampler2D uNoise; uniform vec3 uSunDir; uniform vec3 uSunE; uniform vec3 uSkyE; uniform float uTotal;
        varying vec2 vUv; varying float vT; varying vec3 vN; varying vec3 vW;
        void main(){
          float k = vT / uTotal;                                  // 0 at the lip, 1 at the pool
          float adv = vT - uTime;                                 // constant along a falling parcel
          float s1 = texture2D(uNoise, vec2(vUv.x * 1.6, adv * 0.55)).r;
          float s2 = texture2D(uNoise, vec2(vUv.x * 4.2 + 0.31, adv * 1.3)).g;
          float s3 = texture2D(uNoise, vec2(vUv.x * 9.0 + 0.7, adv * 2.6)).b;
          float streak = s1 * 0.5 + s2 * 0.35 + s3 * 0.25;
          float aer = smoothstep(0.05, 0.75, k);                  // aeration grows with the fall
          float white = clamp(smoothstep(0.42 - aer * 0.25, 0.75, streak) * (0.35 + 0.65 * aer) + aer * 0.35, 0.0, 1.0);
          // edges fray more the further the water has fallen
          float ex = min(vUv.x, 1.0 - vUv.x);
          float fray = 0.04 + 0.16 * k + (s2 - 0.5) * 0.12 * (0.3 + k);
          float edge = smoothstep(fray - 0.03, fray + 0.05, ex);
          vec3 V = normalize(cameraPosition - vW);
          vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
          float sunUp = max(uSunDir.y, 0.0);
          // white water: a bright, rough, slightly translucent surface; glassy water: dark, sky-tinted
          vec3 Ed = uSunE * (max(dot(N, uSunDir), 0.0) * 0.6 + 0.25) * sunUp + uSkyE;
          vec3 foamC = vec3(0.86, 0.9, 0.9) * Ed / 3.14159;
          vec3 back = uSunE * sunUp * pow(max(dot(-V, uSunDir), 0.0), 6.0) * 0.12;
          vec3 glass = vec3(0.10, 0.16, 0.15) * uSkyE * 0.5;
          vec3 col = mix(glass, foamC, white) + back * white;
          float a = mix(0.55, 0.92, white) * edge * smoothstep(0.0, 0.03, 1.0 - vUv.y + 0.02);
          a *= smoothstep(1.02, 0.93, k) * 0.6 + 0.4;            // thins into the spray at the bottom
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });
    this.falls = new THREE.Mesh(geo, mat);
    this.falls.position.set(FALLS.x + 0.4, FALLS.bottom + h / 2 - 0.9, FALLS.z);
    this.falls.rotation.y = -Math.PI / 2; // face west (-X)
    this.falls.renderOrder = 3;
    this.scene.add(this.falls);

    // where the curtain lands (world), for the pool's churn foam and the mist
    const landX = FALLS.x + 0.4 - (0.6 + v0 * Math.sqrt((2 * h) / g));
    this.mats[1].uniforms.uImpact.value.set(landX, FALLS.z, 9);

    // spray mist: soft sprites that billow out from the impact, rise and fade
    const N = 140, seed = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { seed[i * 4] = Math.random(); seed[i * 4 + 1] = Math.random(); seed[i * 4 + 2] = Math.random(); seed[i * 4 + 3] = Math.random(); }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    mg.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    mg.boundingSphere = new THREE.Sphere(new THREE.Vector3(landX, FALLS.bottom + 4, FALLS.z), 25);
    this.mistUniforms = { uTime: this.fallsUniforms.uTime, uSunE: this.fallsUniforms.uSunE, uSkyE: this.fallsUniforms.uSkyE, uSunDir: this.fallsUniforms.uSunDir,
      uOrigin: { value: new THREE.Vector3(landX, FALLS.bottom + 0.3, FALLS.z) }, uPx: { value: 1 } };
    const mm = new THREE.ShaderMaterial({
      uniforms: this.mistUniforms, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 seed; uniform float uTime; uniform vec3 uOrigin; uniform float uPx; varying float vA;
        void main(){
          float life = 3.2 + seed.w * 2.0;
          float t = fract(uTime / life + seed.x);
          float ang = seed.y * 6.2831;
          vec3 dir = vec3(cos(ang) * (0.6 + seed.z), 0.0, sin(ang) * (0.6 + seed.z) * 1.4);
          dir.x -= 0.9;                                   // pushed away from the cliff (west)
          vec3 p = uOrigin + dir * (1.0 - exp(-t * 2.5)) * 7.0 + vec3(0.0, t * t * 6.0 + t * 1.5, 0.0);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          vec4 nearer = projectionMatrix * vec4(mv.xy, min(mv.z + 5.5, -0.6), 1.0); gl_Position.z = nearer.z / nearer.w * gl_Position.w;   // no hard line where a puff meets the rock
          gl_PointSize = (2.5 + t * 7.0) * uPx / max(-mv.z, 0.5);
          vA = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.45, 1.0, t)) * 0.1;
        }`,
      fragmentShader: `uniform vec3 uSunE; uniform vec3 uSkyE; uniform vec3 uSunDir; varying float vA;
        void main(){
          vec2 c = gl_PointCoord - 0.5; float r = dot(c, c) * 4.0;
          float a = vA * exp(-r * 2.5) * step(r, 1.0);
          vec3 col = vec3(0.9) * (uSunE * max(uSunDir.y, 0.0) * 0.7 + uSkyE) / 3.14159;
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mist = new THREE.Points(mg, mm);
    this.mist.renderOrder = 4;
    this.scene.add(this.mist);
  }

  // Lava lake: a crust of cooling plates riding slow convection, split by glowing cracks. Plates are
  // Voronoi cells drifting over a warped flow; the cracks (where the nearest two cells are almost
  // equidistant) are the hot surface showing through. Toward the shore the crust thickens and the
  // cracks narrow and dim. The crust itself is dark basalt lit by the scene (uAmb), so it reads as
  // rock by day and nearly black at night, while the cracks are emissive HDR for bloom.
  makeLava() {
    this.lavaUniforms = {
      uTime: { value: 0 }, uNoise: { value: makeNoiseTexture(256, 44) }, uAmb: { value: new THREE.Color(1, 1, 1) },
      uCenter: { value: new THREE.Vector2(LAVA.x, LAVA.z) }, uR: { value: LAVA.r + 3 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.lavaUniforms,
      vertexShader: `varying vec2 vXZ; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vXZ = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uTime; uniform sampler2D uNoise; uniform vec3 uAmb; uniform vec2 uCenter; uniform float uR; varying vec2 vXZ;
        vec2 hash2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
        // x: distance to the nearest cell centre, y: distance to the cell border (F2 - F1)
        vec2 voronoi(vec2 x, float t) {
          vec2 n = floor(x), f = fract(x);
          float d1 = 8.0, d2 = 8.0;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash2(n + g); o = 0.5 + 0.38 * sin(t + 6.2831 * o);
            vec2 r = g + o - f; float d = dot(r, r);
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
          }
          return vec2(sqrt(d1), sqrt(d2) - sqrt(d1));
        }
        void main() {
          vec2 rel = vXZ - uCenter;
          float r01 = length(rel) / uR;
          // slow convection: the surface creeps outward from the centre and drifts with a warped flow
          vec2 warp = vec2(texture2D(uNoise, vXZ * 0.012 + uTime * 0.002).r, texture2D(uNoise, vXZ * 0.012 - uTime * 0.0017 + 0.37).g) - 0.5;
          vec2 flow = vXZ * 0.19 + warp * 1.4 - normalize(rel + 1e-3) * uTime * 0.018;
          vec2 v = voronoi(flow, uTime * 0.06);
          vec2 v2 = voronoi(flow * 2.3 + 7.1, uTime * 0.09);
          float shore = smoothstep(0.55, 1.0, r01);
          float width = mix(0.15, 0.05, shore);
          float crack = 1.0 - smoothstep(0.0, width, v.y);
          float fine = (1.0 - smoothstep(0.0, width * 0.55, v2.y)) * 0.45;
          float n = texture2D(uNoise, vXZ * 0.05 + vec2(uTime * 0.004, uTime * 0.003)).r;
          float thin = smoothstep(0.58, 0.85, n) * 0.35 * (1.0 - shore);       // plates thin enough to glow through
          float pulse = 0.82 + 0.18 * sin(uTime * 1.3 + n * 11.0 + v.x * 4.0);
          float heat = clamp(max(crack, max(fine * (1.0 - v.y * 3.0), thin)), 0.0, 1.0) * (1.0 - 0.7 * shore) * pulse;
          // ramp from dull red through orange to yellow-white in the widest, hottest cracks
          vec3 glow = mix(vec3(0.55, 0.05, 0.01), vec3(2.6, 0.55, 0.06), smoothstep(0.0, 0.6, heat));
          glow = mix(glow, vec3(5.5, 2.4, 0.6), smoothstep(0.7, 1.0, heat) * (1.0 - shore));
          // basalt crust: dark, slightly rough-toned, warmed where it borders a crack
          float g2 = texture2D(uNoise, vXZ * 0.31).g;
          vec3 crust = vec3(0.05, 0.043, 0.04) * (0.6 + 0.8 * g2) * uAmb;
          crust += vec3(0.25, 0.04, 0.01) * smoothstep(0.35, 0.0, v.y) * (1.0 - shore);
          gl_FragColor = vec4(crust * (1.0 - heat) + glow * heat, 1.0);
        }`,
    });
    const geo = new THREE.CircleGeometry(LAVA.r + 3, 48);
    geo.rotateX(-Math.PI / 2);
    this.lava = new THREE.Mesh(geo, mat);
    this.lava.position.set(LAVA.x, LAVA.level, LAVA.z);
    this.scene.add(this.lava);
    // the lake lights the crater walls; inverse-square falloff keeps the glow strong low down and
    // fading up the walls instead of tinting the whole funnel
    this.lavaLight = new THREE.PointLight(0xff4d14, 260, 0, 2);
    this.lavaLight.position.set(LAVA.x, LAVA.level + 7, LAVA.z);
    this.scene.add(this.lavaLight);
  }

  // Screen-space refraction: just before the first water mesh draws, the colour and depth rendered so far
  // (all opaque geometry and the sky) are blitted into a side target that the water shader samples.
  enableRefraction(renderer, clouds) {
    this.renderer = renderer; this.cloudsRef = clouds;
    this.refrRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4), generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.refrFrame = -1; this.refrOK = false;
    const grab = (r) => {
      const frame = r.info.render.frame;
      if (frame === this.refrFrame) return;
      this.refrFrame = frame;
      const src = r.getRenderTarget();
      const ok = !!src && !src.isWebGLCubeRenderTarget && src.width === this.refrRT.width && src.height === this.refrRT.height && !!src.depthTexture;
      this.refrOK = ok;
      if (!ok) return;
      const gl = r.getContext(), P = r.properties;
      const sFb = P.get(src).__webglFramebuffer, dFb = P.get(this.refrRT).__webglFramebuffer;
      if (!sFb || !dFb) { this.refrOK = false; return; }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, sFb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dFb);
      gl.blitFramebuffer(0, 0, src.width, src.height, 0, 0, src.width, src.height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sFb);
      this.refrFresh = true;
    };
    for (const m of [this.ocean, this.pool]) {
      m.onBeforeRender = (r) => { grab(r); m.material.uniforms.uRefrOn.value = this.refrOK ? 1 : 0; };
      const u = m.material.uniforms;
      u.uRefr.value = this.refrRT.texture; u.uRefrDepth.value = this.refrRT.depthTexture;
    }
  }

  // match the refraction copy to the target the scene is rendered into (call before rendering)
  syncRefraction(target) {
    if (!this.refrRT || !target) return;
    if (this.refrRT.width !== target.width || this.refrRT.height !== target.height) {
      this.refrRT.setSize(target.width, target.height);
      this.refrRT.depthTexture.image.width = target.width; this.refrRT.depthTexture.image.height = target.height;
    }
    if (!this.renderer.properties.get(this.refrRT).__webglFramebuffer) {
      const prev = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(this.refrRT); this.renderer.setRenderTarget(prev);
    }
    for (const m of this.mats) m.uniforms.uRes.value.set(target.width, target.height);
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
      const night = sky.sunFactor <= 0.02;
      u.uSunDir.value.copy(night ? sky.moonDir : sky.sunDir);
      // irradiance from the sun (or moon) disc and from the sky dome, in the scene's light units
      u.uSunE.value.copy(sky.sun.color).multiplyScalar(sky.sun.intensity); // the key light becomes the moon at night
      u.uSunFactor.value = 1;
      u.uSkyE.value.copy(sky.ambientColor).multiplyScalar(Math.PI);
      u.uProjInv.value.copy(camera.projectionMatrixInverse);
      u.uCamWorld.value.copy(camera.matrixWorld);
      u.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const cl = this.cloudsRef;
      u.uCloudsOn.value = cl && cl.enabled ? 1 : 0;
      if (cl && cl.enabled) u.uClouds.value = cl.texture;
    }
    this.fallsUniforms.uTime.value = time;
    this.mistUniforms.uPx.value = (this.renderHeight || (this.renderer ? this.renderer.getDrawingBufferSize(_v2).y : 1080)) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    this.lavaUniforms.uTime.value = time;
    this.lavaLight.intensity = 260 * (1 + Math.sin(time * 1.9) * 0.08 + Math.sin(time * 5.3) * 0.04);
  }

  // Wave height at a world point (approximate, used for floating objects and swimming).
  waveHeight(x, z, time, depth = 20) {
    const t = sat((depth - 1.5) / 28.5), amp = mix(0.08, 1.0, t * t * (3 - 2 * t)) * (1 + 3.2 * this.storm) * (this.ocean?.material.uniforms.uWaveScale.value ?? 1);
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
const _v2 = new THREE.Vector2();
const sat = (v) => Math.min(1, Math.max(0, v));
const mix = (a, b, t) => a + (b - a) * t;
