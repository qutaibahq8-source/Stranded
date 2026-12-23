// Volumetric cumulus: a cloud slab ray-marched at reduced resolution and accumulated over frames.
// Shapes come from a tileable 3D Perlin-Worley noise (after Schneider, "The Real-Time Volumetric
// Cloudscapes of Horizon Zero Dawn", 2015); lighting uses Beer-Lambert with a powder term, a two-lobe
// phase function and a few octaves of approximate multiple scattering (Wrenninge 2013), and the sky's
// own radiance for ambient. The result (premultiplied colour, transmittance in alpha) is composited over
// sky pixels by the aerial-perspective pass.
import * as THREE from 'three';
import { ATMO_GLSL } from './atmosphere.js';

// ---------------------------------------------------------------- tileable 3D noise (CPU, once)
function makeCloudNoise(N = 64) {
  let seed = 1337;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const grids = {};
  const grid = (F) => {
    if (grids[F]) return grids[F];
    const p = new Float32Array(F * F * F * 3);
    for (let i = 0; i < p.length; i++) p[i] = rnd();
    return (grids[F] = p);
  };
  const worley = (x, y, z, F) => {
    const pts = grid(F);
    const fx = x * F, fy = y * F, fz = z * F;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    let md = 9;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy, cz = iz + dz;
      const k = ((((cz % F) + F) % F) * F * F + (((cy % F) + F) % F) * F + (((cx % F) + F) % F)) * 3;
      const ddx = cx + pts[k] - fx, ddy = cy + pts[k + 1] - fy, ddz = cz + pts[k + 2] - fz;
      const d = ddx * ddx + ddy * ddy + ddz * ddz;
      if (d < md) md = d;
    }
    return 1 - Math.min(1, Math.sqrt(md));
  };
  const hash = (x, y, z, P) => {
    x = ((x % P) + P) % P; y = ((y % P) + P) % P; z = ((z % P) + P) % P;
    let h = (x * 374761393 + y * 668265263 + z * 2147483647) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  };
  const G = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const perlin = (x, y, z, P) => {
    const fx = x * P, fy = y * P, fz = z * P;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    const tx = fx - ix, ty = fy - iy, tz = fz - iz;
    const u = fade(tx), v = fade(ty), w = fade(tz);
    let acc = 0;
    for (let c = 0; c < 8; c++) {
      const ox = c & 1, oy = (c >> 1) & 1, oz = (c >> 2) & 1;
      const g = G[hash(ix + ox, iy + oy, iz + oz, P) % 12];
      const dot = g[0] * (tx - ox) + g[1] * (ty - oy) + g[2] * (tz - oz);
      acc += dot * (ox ? u : 1 - u) * (oy ? v : 1 - v) * (oz ? w : 1 - w);
    }
    return acc;
  };
  const data = new Uint8Array(N * N * N * 4);
  const base = new Float32Array(N * N * N);
  for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / N, y = (j + 0.5) / N, z = (k + 0.5) / N;
    const w4 = worley(x, y, z, 4), w8 = worley(x, y, z, 8), w16 = worley(x, y, z, 16);
    const pf = perlin(x, y, z, 3) * 0.55 + perlin(x, y, z, 6) * 0.28 + perlin(x, y, z, 12) * 0.17;
    const p01 = Math.min(1, Math.max(0, pf * 0.9 + 0.5));
    const wf = w4 * 0.625 + w8 * 0.25 + w16 * 0.125;
    // Perlin-Worley, then eroded by the Worley fbm (Schneider's "base cloud")
    const pw = wf + p01 * (1 - wf);
    const idx = (k * N + j) * N + i;
    base[idx] = (pw - (wf - 1)) / (2 - wf) * 0.5 + p01 * 0.5;
    const o = idx * 4;
    data[o + 1] = w4 * 255; data[o + 2] = w8 * 255; data[o + 3] = w16 * 255;
  }
  // histogram-equalise the base shape so "coverage" in the shader is the fraction of sky that is cloud
  const order = Array.from(base.keys()).sort((a, b) => base[a] - base[b]);
  for (let r = 0; r < order.length; r++) data[order[r] * 4] = Math.round((r / (order.length - 1)) * 255);
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const MARCH_FRAG = ATMO_GLSL + /* glsl */`
  precision highp sampler3D;
  uniform sampler3D uNoise;
  uniform mat4 uProjInv; uniform mat4 uCamWorld; uniform vec3 uCamPos;
  uniform vec3 uLightDir; uniform vec3 uLightCol; uniform vec3 uAmbTop; uniform vec3 uAmbBottom;
  uniform float uCover; uniform float uDensity; uniform float uBase; uniform float uTop; uniform vec3 uWindOff;
  uniform float uFrame; uniform float uSteps; uniform float uFlash; uniform vec3 uFlashAt; uniform float uDark;
  varying vec2 vUv;

  float remap(float v, float l0, float h0, float l1, float h1) { return l1 + (v - l0) * (h1 - l1) / (h0 - l0); }
  float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (12.566 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }

  float coverageAt(vec2 xz) {
    float w = texture(uNoise, vec3(xz / 26000.0 + uWindOff.xz * 0.15, 0.37)).r;
    float w2 = texture(uNoise, vec3(xz / 9000.0 - uWindOff.xz * 0.3, 0.71)).g;
    return clamp(pow(uCover, 1.35) + (w * 0.7 + w2 * 0.3 - 0.5) * 1.1, 0.0, 1.0);
  }
  float density(vec3 p, bool detailed) {
    float h = (p.y - uBase) / (uTop - uBase);
    if (h < 0.0 || h > 1.0) return 0.0;
    float cov = coverageAt(p.xz);
    if (cov < 0.02) return 0.0;
    vec4 n = texture(uNoise, p / 4600.0 + uWindOff);
    // cumulus profile: flat-ish base, rounded top that rises where coverage is high
    float profile = smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(0.2 + 0.65 * cov, 1.0, h));
    float base = n.r * mix(0.6, 1.0, profile) * profile;
    float c = clamp(remap(base, 1.0 - cov, 1.0, 0.0, 1.0), 0.0, 1.0) * mix(0.55, 1.0, cov);
    if (c <= 0.0 || !detailed) return c * uDensity;
    vec4 d = texture(uNoise, p / 900.0 + uWindOff * 2.3 + vec3(0.0, uWindOff.x * 0.5, 0.0));
    float detail = d.g * 0.625 + d.b * 0.25 + d.a * 0.125;
    detail = mix(1.0 - detail, detail, clamp(h * 3.0, 0.0, 1.0)); // wispy bottoms, billowy tops
    c = clamp(remap(c, detail * 0.28, 1.0, 0.0, 1.0), 0.0, 1.0);
    return c * uDensity;
  }
  float lightOD(vec3 p) {
    float od = 0.0, st = 40.0;
    for (int i = 0; i < 5; i++) { p += uLightDir * st; od += density(p, false) * st; st *= 1.9; }
    return od;
  }
  float ign(vec2 px) { return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))); }

  void main() {
    vec4 vp = uProjInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    vec3 dir = normalize(mat3(uCamWorld) * (vp.xyz / vp.w));
    vec3 ro = uCamPos;
    float t0, t1;
    if (ro.y < uBase) { if (dir.y <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; } t0 = (uBase - ro.y) / dir.y; t1 = (uTop - ro.y) / dir.y; }
    else if (ro.y > uTop) { if (dir.y >= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; } t0 = (uTop - ro.y) / dir.y; t1 = (uBase - ro.y) / dir.y; }
    else { t0 = 0.0; t1 = dir.y > 0.0 ? (uTop - ro.y) / dir.y : (dir.y < 0.0 ? (uBase - ro.y) / dir.y : 8000.0); }
    const float MAXD = 42000.0;
    if (t0 > MAXD) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
    t1 = min(t1, t0 + 7000.0);
    int N = int(uSteps);
    float dt = (t1 - t0) / uSteps;
    float t = t0 + dt * fract(ign(gl_FragCoord.xy) + uFrame * 0.618034);
    float mu = dot(dir, uLightDir);
    float phase = mix(hg(mu, 0.78), hg(mu, -0.25), 0.3);
    vec3 L = vec3(0.0); float T = 1.0; float tw = 0.0, tsum = 0.0;
    const float SIGMA = 0.045;
    for (int i = 0; i < 64; i++) {
      if (i >= N || T < 0.015) break;
      vec3 p = ro + dir * t;
      float d = density(p, true);
      if (d > 0.002) {
        float h = clamp((p.y - uBase) / (uTop - uBase), 0.0, 1.0);
        float od = lightOD(p) * SIGMA;
        // approximate multiple scattering: weaker, wider, less attenuated octaves
        float sun = 0.0, a = 1.0, b = 1.0, cph = 1.0;
        for (int o = 0; o < 3; o++) {
          float ph = mix(hg(mu, 0.78 * cph), hg(mu, -0.25 * cph), 0.3);
          sun += a * exp(-od * b) * ph;
          a *= 0.5; b *= 0.35; cph *= 0.5;
        }
        float powder = 1.0 - exp(-od * 2.0 - d * 0.6);
        vec3 amb = mix(uAmbBottom, uAmbTop, h) * (0.55 + 0.45 * h);
        vec3 S = (uLightCol * sun * mix(1.0, powder, 0.55) * 1.4 + amb) * (1.0 - uDark * 0.75);
        // lightning glows from inside the cloud it struck out of, and fades with distance from it
        S += vec3(0.75, 0.8, 1.0) * uFlash * 6.0 * (1.0 - h * 0.5) * mix(0.5, 0.05 + 1.3 * exp(-length(p.xz - uFlashAt.xy) / 900.0), uFlashAt.z) * exp(-t / 14000.0);
        float ext = d * SIGMA;
        float st = exp(-ext * dt);
        L += T * S * (1.0 - st);
        tsum += T * (1.0 - st) * t; tw += T * (1.0 - st);
        T *= st;
      }
      t += dt;
    }
    // distance haze over the clouds, then fade out toward the horizon
    float dist = tw > 0.0 ? tsum / tw : t0;
    float haze = 1.0 - exp(-dist / 26000.0);
    float fadeOut = smoothstep(MAXD, MAXD * 0.6, dist);
    vec3 sky = atmoRadiance(dir);
    L = mix(L, sky * (1.0 - T), haze);
    float a = mix(1.0, T, fadeOut);
    gl_FragColor = vec4(L * fadeOut, a);
  }`;

// Temporal accumulation: clouds are far enough to reproject by view rotation alone.
const RESOLVE_FRAG = /* glsl */`
  uniform sampler2D tCur; uniform sampler2D tHist; uniform mat4 uProjInv; uniform mat4 uCamWorld; uniform mat4 uPrevVP; uniform float uBlend; uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    // 3x3 neighbourhood: tent-filtered estimate plus a colour box for clamping the history
    vec4 c = texture2D(tCur, vUv);
    vec4 sum = c * 4.0, lo = c, hi = c;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      if (i == 0 && j == 0) continue;
      vec4 s = texture2D(tCur, vUv + vec2(float(i), float(j)) * uTexel);
      float w = (i == 0 || j == 0) ? 2.0 : 1.0;
      sum += s * w; lo = min(lo, s); hi = max(hi, s);
    }
    vec4 smooth4 = sum / 16.0;
    vec4 vp = uProjInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
    vec3 dir = normalize(mat3(uCamWorld) * (vp.xyz / vp.w));
    vec4 clip = uPrevVP * vec4(dir, 0.0);
    vec2 puv = clip.xy / clip.w * 0.5 + 0.5;
    float ok = (clip.w > 0.0 && all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0)))) ? 1.0 : 0.0;
    // the allowance is relative to the light, so a lightning flash does not linger in the dark
    vec4 pad = (hi - lo) * 0.25 + vec4(hi.rgb * 0.04 + 1e-4, 0.01);
    vec4 hist = clamp(texture2D(tHist, puv), lo - pad, hi + pad);
    float b = ok * uBlend;
    // with little or no history, lean on the spatial filter instead of the raw noisy march
    vec4 cur = mix(smooth4, c, b);
    gl_FragColor = mix(cur, hist, b);
  }`;

const _rot = new THREE.Matrix4();
const _fwd = new THREE.Vector3();
const RT = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false };

export class VolumetricClouds {
  constructor(renderer, sky) {
    this.renderer = renderer; this.sky = sky;
    this.enabled = true;
    this.scale = 0.25;      // fraction of the screen width/height
    this.steps = 36;
    this.frame = 0;
    this.noise = makeCloudNoise(64);
    this.cur = new THREE.WebGLRenderTarget(4, 4, RT);
    this.hist = [new THREE.WebGLRenderTarget(4, 4, RT), new THREE.WebGLRenderTarget(4, 4, RT)];
    this.ping = 0;
    this.prevVP = new THREE.Matrix4();
    this.hasHistory = false;
    this.prevFwd = new THREE.Vector3(); this.prevFov = 0;
    this.wind = new THREE.Vector3();
    this.uniforms = {
      ...sky.uniforms,
      uNoise: { value: this.noise },
      uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
      uLightDir: { value: new THREE.Vector3(0, 1, 0) }, uLightCol: { value: new THREE.Color() },
      uAmbTop: { value: new THREE.Color() }, uAmbBottom: { value: new THREE.Color() },
      uCover: { value: 0.4 }, uDensity: { value: 1 }, uBase: { value: 1350 }, uTop: { value: 2900 }, uWindOff: { value: this.wind },
      uFrame: { value: 0 }, uSteps: { value: this.steps }, uFlash: { value: 0 }, uFlashAt: { value: new THREE.Vector3() }, uDark: { value: 0 },
    };
    this.marchMat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: MARCH_FRAG, depthTest: false, depthWrite: false });
    this.resolveUniforms = { tCur: { value: this.cur.texture }, tHist: { value: null }, uProjInv: this.uniforms.uProjInv, uCamWorld: this.uniforms.uCamWorld, uPrevVP: { value: this.prevVP }, uBlend: { value: 0.85 }, uTexel: { value: new THREE.Vector2(0.25, 0.25) } };
    this.resolveMat = new THREE.ShaderMaterial({ uniforms: this.resolveUniforms, vertexShader: VERT, fragmentShader: RESOLVE_FRAG, depthTest: false, depthWrite: false });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.marchMat);
    this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad);
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.w = 0; this.h = 0;
    // drawn in the scene right behind everything see-through (rain, smoke, sparks, birds): a full-screen quad at the
    // far plane, so it only lands on sky; colour + sky * transmittance
    this.layer = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { tClouds: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: 'uniform sampler2D tClouds; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tClouds, vUv); }',
      transparent: true, depthWrite: false, depthTest: true, fog: false, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    this.layer.frustumCulled = false; this.layer.renderOrder = -7; this.layer.visible = false;
  }

  get texture() { return this.hist[this.ping].texture; }

  setQuality(q) {
    // q: 'off' | 'low' | 'high' | 'ultra'
    this.enabled = q !== 'off';
    this.scale = q === 'ultra' ? 0.5 : 0.25;
    this.steps = q === 'low' ? 22 : q === 'ultra' ? 48 : 34;
    if (this.fullW) this.setSize(this.fullW, this.fullH);
  }

  setSize(w, h) {
    this.fullW = w; this.fullH = h;
    const cw = Math.max(16, Math.round(w * this.scale)), ch = Math.max(16, Math.round(h * this.scale));
    if (cw === this.w && ch === this.h) return;
    this.w = cw; this.h = ch;
    this.cur.setSize(cw, ch); this.hist[0].setSize(cw, ch); this.hist[1].setSize(cw, ch);
    this.hasHistory = false;
  }

  update(dt, time, camera, weather) {
    if (!this.enabled) return;
    const sky = this.sky, U = this.uniforms;
    const r = this.renderer;
    camera.updateMatrixWorld();
    U.uProjInv.value.copy(camera.projectionMatrixInverse);
    U.uCamWorld.value.copy(camera.matrixWorld);
    U.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    // wind drifts the shapes (noise space); the coverage field moves more slowly
    const ws = 0.0000045 * (1 + (weather.wind || 0.6) * 1.5 + weather.storm * 4);
    this.wind.x += dt * ws * 9; this.wind.z += dt * ws * 4; this.wind.y += dt * ws * 0.6;
    const cover = Math.min(1, (weather.cloudCover ?? 0.35) + weather.storm * 0.7 + weather.overcast * 0.55);
    U.uCover.value = cover;
    U.uDensity.value = 1 + weather.storm * 1.5 + weather.overcast * 0.6;
    U.uBase.value = 1350 - weather.storm * 500 - weather.overcast * 300;
    U.uTop.value = 2900 + weather.storm * 1500;
    U.uDark.value = Math.max(weather.storm * 0.7, weather.overcast * 0.35);
    U.uFlash.value = U.uAtmoFlash.value;
    if (sky.flashAt) U.uFlashAt.value.set(sky.flashAt.x, sky.flashAt.z, 1); else U.uFlashAt.value.z = 0;
    // light above the clouds is not dimmed by the clouds themselves
    const night = sky.sunFactor < 0.02;
    U.uLightDir.value.copy(night ? sky.moonDir : sky.sunDir);
    if (night) U.uLightCol.value.setRGB(0.05, 0.06, 0.08).multiplyScalar(Math.max(0, sky.moonDir.y));
    else U.uLightCol.value.copy(sky.sunColor).multiplyScalar(sky.sunE * Math.min(1, sky.sunFactor * 1.5));
    U.uAmbTop.value.copy(sky.zenithColor).lerp(sky.horizonColor, 0.5).multiplyScalar(1.5);
    const a = sky.ambientColor, lum = a.r * 0.2126 + a.g * 0.7152 + a.b * 0.0722;
    U.uAmbBottom.value.setRGB(lum, lum, lum).lerp(a, 0.35).multiplyScalar(0.75);
    if (night) { U.uAmbTop.value.copy(sky.ambientColor).multiplyScalar(1.2); U.uAmbBottom.value.copy(sky.ambientColor).multiplyScalar(0.5); }
    _fwd.setFromMatrixColumn(camera.matrixWorld, 2).negate();
    if (_fwd.dot(this.prevFwd) < 0.985 || camera.fov !== this.prevFov) this.hasHistory = false;
    this.prevFwd.copy(_fwd); this.prevFov = camera.fov;
    U.uFrame.value = (this.frame++) % 64;
    U.uSteps.value = this.steps;

    const prevRT = r.getRenderTarget(), prevAuto = r.autoClear;
    r.autoClear = false;
    this.quad.material = this.marchMat;
    r.setRenderTarget(this.cur); r.render(this.qScene, this.qCam);
    // resolve into the other history buffer
    const src = this.hist[this.ping], dst = this.hist[1 - this.ping];
    this.resolveUniforms.tHist.value = src.texture;
    this.resolveUniforms.uBlend.value = this.hasHistory ? 0.82 : 0;
    this.resolveUniforms.uTexel.value.set(1 / this.w, 1 / this.h);
    this.quad.material = this.resolveMat;
    r.setRenderTarget(dst); r.render(this.qScene, this.qCam);
    this.ping = 1 - this.ping;
    this.hasHistory = true;
    this.layer.material.uniforms.tClouds.value = this.texture;
    r.setRenderTarget(prevRT); r.autoClear = prevAuto;
    // remember this frame's rotation-only view-projection for the next reprojection
    _rot.extractRotation(camera.matrixWorld).invert();
    this.prevVP.multiplyMatrices(camera.projectionMatrix, _rot);
  }
}
