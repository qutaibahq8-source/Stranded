// Physically based sky: Rayleigh + Mie + ozone single scattering with a multiple-scattering term, after
// S. Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique" (EGSR 2020).
// Three small look-up tables are rendered on the GPU:
//   transmittance (256x64)   sun light reaching a point, by altitude and sun zenith angle
//   multi-scatter  (32x32)   isotropic light from all higher scattering orders
//   sky-view      (192x108)  sky radiance around the viewer, sun-relative azimuth x non-linear altitude
// The transmittance is also integrated on the CPU to colour the sun light, and a coarse CPU sky gives
// the fill-light colours. Everything here is in megametres, as in the paper.
import * as THREE from 'three';

const GR = 6.360, AR = 6.460, VIEW_H = GR + 0.0002; // ground radius, top of atmosphere, viewer at 200 m

const COMMON = /* glsl */`
  #define A_PI 3.14159265
  const float groundRadiusMM = 6.360;
  const float atmosphereRadiusMM = 6.460;
  const vec3 rayleighScatteringBase = vec3(5.802, 13.558, 33.1);
  const float mieScatteringBase = 3.996;
  const float mieAbsorptionBase = 4.4;
  const vec3 ozoneAbsorptionBase = vec3(0.650, 1.881, 0.085);
  const vec3 groundAlbedo = vec3(0.12, 0.16, 0.2); // ocean
  uniform float uMieK;
  float safeacos(float x) { return acos(clamp(x, -1.0, 1.0)); }
  void getScatteringValues(vec3 pos, out vec3 rayleighScattering, out float mieScattering, out vec3 extinction) {
    float altitudeKM = (length(pos) - groundRadiusMM) * 1000.0;
    float rayleighDensity = exp(-altitudeKM / 8.0);
    float mieDensity = exp(-altitudeKM / 1.2);
    rayleighScattering = rayleighScatteringBase * rayleighDensity;
    mieScattering = mieScatteringBase * uMieK * mieDensity;
    float mieAbsorption = mieAbsorptionBase * uMieK * mieDensity;
    vec3 ozoneAbsorption = ozoneAbsorptionBase * max(0.0, 1.0 - abs(altitudeKM - 25.0) / 15.0);
    extinction = rayleighScattering + mieScattering + mieAbsorption + ozoneAbsorption;
  }
  float rayIntersectSphere(vec3 ro, vec3 rd, float rad) {
    float b = dot(ro, rd);
    float c = dot(ro, ro) - rad * rad;
    if (c > 0.0 && b > 0.0) return -1.0;
    float discr = b * b - c;
    if (discr < 0.0) return -1.0;
    if (discr > b * b) return (-b + sqrt(discr));
    return -b - sqrt(discr);
  }
  float getMiePhase(float cosTheta) {
    const float g = 0.8;
    const float scale = 3.0 / (8.0 * A_PI);
    float num = (1.0 - g * g) * (1.0 + cosTheta * cosTheta);
    float denom = (2.0 + g * g) * pow((1.0 + g * g - 2.0 * g * cosTheta), 1.5);
    return scale * num / denom;
  }
  float getRayleighPhase(float cosTheta) { return 3.0 / (16.0 * A_PI) * (1.0 + cosTheta * cosTheta); }
  vec2 lutUV(vec3 pos, vec3 sunDir) {
    float height = length(pos);
    vec3 up = pos / height;
    return vec2(clamp(0.5 + 0.5 * dot(sunDir, up), 0.0, 1.0), clamp((height - groundRadiusMM) / (atmosphereRadiusMM - groundRadiusMM), 0.0, 1.0));
  }
`;

const VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const TRANSMITTANCE_FRAG = COMMON + /* glsl */`
  varying vec2 vUv;
  void main() {
    float sunCosTheta = 2.0 * vUv.x - 1.0;
    float height = mix(groundRadiusMM, atmosphereRadiusMM, vUv.y);
    vec3 pos = vec3(0.0, height, 0.0);
    vec3 sunDir = normalize(vec3(0.0, sunCosTheta, -sin(safeacos(sunCosTheta))));
    vec3 T = vec3(1.0);
    if (rayIntersectSphere(pos, sunDir, groundRadiusMM) > 0.0) T = vec3(0.0);
    else {
      float atmoDist = rayIntersectSphere(pos, sunDir, atmosphereRadiusMM);
      float t = 0.0;
      for (int i = 0; i < 40; i++) {
        float newT = ((float(i) + 0.3) / 40.0) * atmoDist;
        float dt = newT - t; t = newT;
        vec3 rs, ext; float ms;
        getScatteringValues(pos + t * sunDir, rs, ms, ext);
        T *= exp(-dt * ext);
      }
    }
    gl_FragColor = vec4(T, 1.0);
  }`;

const MULTISCATTER_FRAG = COMMON + /* glsl */`
  uniform sampler2D uTLUT;
  varying vec2 vUv;
  void main() {
    float sunCosTheta = 2.0 * vUv.x - 1.0;
    float height = mix(groundRadiusMM, atmosphereRadiusMM, vUv.y);
    vec3 pos = vec3(0.0, height, 0.0);
    vec3 sunDir = normalize(vec3(0.0, sunCosTheta, -sin(safeacos(sunCosTheta))));
    vec3 lumTotal = vec3(0.0), fms = vec3(0.0);
    const int SQ = 8;
    float invSamples = 1.0 / float(SQ * SQ);
    for (int i = 0; i < SQ; i++) for (int j = 0; j < SQ; j++) {
      float theta = 6.2831853 * (float(i) + 0.5) / float(SQ);
      float phi = safeacos(1.0 - 2.0 * (float(j) + 0.5) / float(SQ));
      vec3 rayDir = vec3(sin(phi) * sin(theta), cos(phi), sin(phi) * cos(theta));
      float atmoDist = rayIntersectSphere(pos, rayDir, atmosphereRadiusMM);
      float groundDist = rayIntersectSphere(pos, rayDir, groundRadiusMM);
      float tMax = groundDist > 0.0 ? groundDist : atmoDist;
      float cosTheta = dot(rayDir, sunDir);
      float mieP = getMiePhase(cosTheta), rayP = getRayleighPhase(-cosTheta);
      vec3 lum = vec3(0.0), lumFactor = vec3(0.0), transmittance = vec3(1.0);
      float t = 0.0;
      for (int s = 0; s < 20; s++) {
        float newT = ((float(s) + 0.3) / 20.0) * tMax;
        float dt = newT - t; t = newT;
        vec3 p = pos + t * rayDir;
        vec3 rs, ext; float ms;
        getScatteringValues(p, rs, ms, ext);
        vec3 sampleT = exp(-dt * ext);
        vec3 scatNoPhase = rs + ms;
        lumFactor += transmittance * (scatNoPhase - scatNoPhase * sampleT) / ext;
        vec3 sunT = texture2D(uTLUT, lutUV(p, sunDir)).rgb;
        vec3 inS = (rs * rayP + ms * mieP) * sunT;
        lum += transmittance * (inS - inS * sampleT) / ext;
        transmittance *= sampleT;
      }
      if (groundDist > 0.0) {
        vec3 hitPos = pos + groundDist * rayDir;
        if (dot(pos, sunDir) > 0.0) {
          hitPos = normalize(hitPos) * groundRadiusMM;
          lum += transmittance * groundAlbedo * texture2D(uTLUT, lutUV(hitPos, sunDir)).rgb;
        }
      }
      fms += lumFactor * invSamples;
      lumTotal += lum * invSamples;
    }
    gl_FragColor = vec4(lumTotal / (1.0 - fms), 1.0);
  }`;

const SKYVIEW_FRAG = COMMON + /* glsl */`
  uniform sampler2D uTLUT; uniform sampler2D uMSLUT; uniform float uSunAlt; uniform float uViewH;
  varying vec2 vUv;
  void main() {
    float azimuthAngle = (vUv.x - 0.5) * 2.0 * A_PI;
    float adjV;
    if (vUv.y < 0.5) { float c = 1.0 - 2.0 * vUv.y; adjV = -c * c; }
    else { float c = vUv.y * 2.0 - 1.0; adjV = c * c; }
    vec3 viewPos = vec3(0.0, uViewH, 0.0);
    float height = uViewH;
    float horizonAngle = safeacos(sqrt(height * height - groundRadiusMM * groundRadiusMM) / height) - 0.5 * A_PI;
    float altitudeAngle = adjV * 0.5 * A_PI - horizonAngle;
    float cosAlt = cos(altitudeAngle);
    vec3 rayDir = vec3(cosAlt * sin(azimuthAngle), sin(altitudeAngle), -cosAlt * cos(azimuthAngle));
    vec3 sunDir = vec3(0.0, sin(uSunAlt), -cos(uSunAlt));
    float atmoDist = rayIntersectSphere(viewPos, rayDir, atmosphereRadiusMM);
    float groundDist = rayIntersectSphere(viewPos, rayDir, groundRadiusMM);
    float tMax = groundDist < 0.0 ? atmoDist : groundDist;
    float cosTheta = dot(rayDir, sunDir);
    float mieP = getMiePhase(cosTheta), rayP = getRayleighPhase(-cosTheta);
    vec3 lum = vec3(0.0), transmittance = vec3(1.0);
    float t = 0.0;
    for (int i = 0; i < 32; i++) {
      float newT = ((float(i) + 0.3) / 32.0) * tMax;
      float dt = newT - t; t = newT;
      vec3 p = viewPos + t * rayDir;
      vec3 rs, ext; float ms;
      getScatteringValues(p, rs, ms, ext);
      vec3 sampleT = exp(-dt * ext);
      vec2 luv = lutUV(p, sunDir);
      vec3 sunT = texture2D(uTLUT, luv).rgb;
      vec3 psiMS = texture2D(uMSLUT, luv).rgb;
      vec3 inS = rs * (rayP * sunT + psiMS) + ms * (mieP * sunT + psiMS);
      lum += transmittance * (inS - inS * sampleT) / ext;
      transmittance *= sampleT;
    }
    gl_FragColor = vec4(lum, 1.0);
  }`;

// Shared sky lookup used by the dome, the aerial-perspective pass, the water and the clouds.
// atmoRadiance(dir): sky radiance without the sun disc, clamped to the horizon below it, with overcast,
// night and lightning folded in. Units match the scene lights (a white surface under full sun ~ 1).
export const ATMO_GLSL = /* glsl */`
  uniform sampler2D uSkyLUT; uniform sampler2D uTLUT;
  uniform vec3 uAtmoSun; uniform float uSunIllum; uniform vec3 uNightSky; uniform vec3 uOvercast; uniform float uGloom; uniform float uAtmoFlash; uniform vec3 uFlashDir;
  vec3 atmoSkyLUT(vec3 rayDir) {
    const float h = ${VIEW_H.toFixed(5)};
    const float horizonAngle = ${Math.acos(Math.sqrt(VIEW_H * VIEW_H - GR * GR) / VIEW_H).toFixed(7)};
    float altitudeAngle = horizonAngle - acos(clamp(rayDir.y, -1.0, 1.0));
    float az = 0.0;
    if (abs(altitudeAngle) < 1.5707) {
      vec3 right = cross(uAtmoSun, vec3(0.0, 1.0, 0.0));
      vec3 forward = cross(vec3(0.0, 1.0, 0.0), right);
      vec3 pd = normalize(vec3(rayDir.x, 0.0, rayDir.z) + 1e-6);
      az = atan(dot(pd, right), dot(pd, forward)) + 3.14159265;
    }
    float v = 0.5 + 0.5 * sign(altitudeAngle) * sqrt(abs(altitudeAngle) * 2.0 / 3.14159265);
    return texture2D(uSkyLUT, vec2(az / 6.2831853, v)).rgb;
  }
  vec3 atmoRadiance(vec3 d) {
    vec3 dd = d;
    if (dd.y < 0.002) dd = normalize(vec3(dd.x, 0.0, dd.z) + vec3(0.0, 0.002, 0.0));
    vec3 c = atmoSkyLUT(dd) * uSunIllum;
    c += uNightSky * (0.55 + 0.45 * sqrt(max(dd.y, 0.0)));
    c = mix(c, uOvercast * (1.0 + 2.0 * max(dd.y, 0.0)) / 3.0, uGloom);
    // lightning lights the haze on its own side of the sky; uFlashDir points at it, and shortens to 0 when it is overhead
    float fk = length(uFlashDir);
    float toward = fk > 0.001 ? max(0.0, dot(dd, uFlashDir) / fk) : 1.0;
    c += vec3(0.75, 0.8, 1.0) * uAtmoFlash * (0.25 + 0.5 * max(dd.y, 0.0)) * mix(1.0, 0.1 + 1.1 * pow(toward, 5.0), fk);
    return c;
  }
  vec3 atmoSunTransmittance(vec3 sunDir) {
    return texture2D(uTLUT, vec2(clamp(0.5 + 0.5 * sunDir.y, 0.0, 1.0), ${((VIEW_H - GR) / (AR - GR)).toFixed(4)})).rgb;
  }
`;

// ---------------------------------------------------------------- CPU side
function extinctionAt(hMM, mieK, out) {
  const km = (hMM - GR) * 1000;
  const rd = Math.exp(-km / 8), md = Math.exp(-km / 1.2), oz = Math.max(0, 1 - Math.abs(km - 25) / 15);
  const m = (3.996 + 4.4) * mieK * md;
  out[0] = 5.802 * rd + m + 0.65 * oz; out[1] = 13.558 * rd + m + 1.881 * oz; out[2] = 33.1 * rd + m + 0.085 * oz;
  return out;
}
function raySphere(ox, oy, oz, dx, dy, dz, r) {
  const b = ox * dx + oy * dy + oz * dz, c = ox * ox + oy * oy + oz * oz - r * r;
  if (c > 0 && b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  return disc > b * b ? -b + Math.sqrt(disc) : -b - Math.sqrt(disc);
}
const _e = [0, 0, 0];
// Transmittance from altitude h (MM) toward a direction with the given cosine of zenith angle.
export function transmittance(cosZ, mieK = 1, h = VIEW_H, out = [0, 0, 0], steps = 40) {
  const sx = Math.sqrt(Math.max(0, 1 - cosZ * cosZ));
  if (raySphere(0, h, 0, sx, cosZ, 0, GR) > 0) { out[0] = out[1] = out[2] = 0; return out; }
  const dist = raySphere(0, h, 0, sx, cosZ, 0, AR);
  let t = 0, r = 0, g = 0, b = 0;
  for (let i = 0; i < steps; i++) {
    const nt = ((i + 0.3) / steps) * dist, dt = nt - t; t = nt;
    const px = sx * t, py = h + cosZ * t;
    extinctionAt(Math.hypot(px, py), mieK, _e);
    r += _e[0] * dt; g += _e[1] * dt; b += _e[2] * dt;
  }
  out[0] = Math.exp(-r); out[1] = Math.exp(-g); out[2] = Math.exp(-b);
  return out;
}

const RT_OPTS = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false };

export class Atmosphere {
  constructor(renderer) {
    this.renderer = renderer;
    this.mieK = 1.6; // humid tropical air: hazier than the reference atmosphere
    this.tRT = new THREE.WebGLRenderTarget(256, 64, RT_OPTS);
    this.msRT = new THREE.WebGLRenderTarget(32, 32, RT_OPTS);
    this.skyRT = new THREE.WebGLRenderTarget(192, 108, RT_OPTS);
    this.skyRT.texture.wrapS = THREE.RepeatWrapping;
    for (const rt of [this.tRT, this.msRT]) rt.texture.wrapS = rt.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    const mk = (frag, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, depthTest: false, depthWrite: false, uniforms: { uMieK: { value: this.mieK }, ...extra } });
    this.tMat = mk(TRANSMITTANCE_FRAG);
    this.msMat = mk(MULTISCATTER_FRAG, { uTLUT: { value: this.tRT.texture } });
    this.skyMat = mk(SKYVIEW_FRAG, { uTLUT: { value: this.tRT.texture }, uMSLUT: { value: this.msRT.texture }, uSunAlt: { value: 0.5 }, uViewH: { value: VIEW_H } });

    // uniforms shared (by reference) with every material that includes ATMO_GLSL
    this.uniforms = {
      uSkyLUT: { value: this.skyRT.texture }, uTLUT: { value: this.tRT.texture },
      uAtmoSun: { value: new THREE.Vector3(0, 1, 0) }, uSunIllum: { value: 4 },
      uNightSky: { value: new THREE.Vector3(0.0008, 0.0014, 0.0032) }, uOvercast: { value: new THREE.Vector3(0.3, 0.32, 0.35) },
      uGloom: { value: 0 }, uAtmoFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector3() },
    };
    this.bakeStatic();
    this.lastSunAlt = -10;
  }

  draw(mat, rt) {
    const r = this.renderer;
    const prevRT = r.getRenderTarget(), prevXR = r.xr.enabled, prevAuto = r.autoClear;
    r.xr.enabled = false; r.autoClear = false;
    this.quad.material = mat;
    r.setRenderTarget(rt);
    r.render(this.quadScene, this.quadCam);
    r.setRenderTarget(prevRT);
    r.xr.enabled = prevXR; r.autoClear = prevAuto;
  }

  bakeStatic() {
    for (const m of [this.tMat, this.msMat, this.skyMat]) m.uniforms.uMieK.value = this.mieK;
    this.draw(this.tMat, this.tRT);
    this.draw(this.msMat, this.msRT);
    this.bakedMie = this.mieK;
  }

  setMie(k) {
    this.mieK = k;
    if (Math.abs(k - this.bakedMie) > 0.12) { this.bakeStatic(); this.lastSunAlt = -10; }
  }

  // Re-render the sky-view table when the sun has moved enough to notice.
  update(sunDir, force = false) {
    const alt = Math.asin(THREE.MathUtils.clamp(sunDir.y, -1, 1));
    this.uniforms.uAtmoSun.value.copy(sunDir);
    if (!force && Math.abs(alt - this.lastSunAlt) < 0.0025) return false;
    this.lastSunAlt = alt;
    this.skyMat.uniforms.uSunAlt.value = alt;
    this.draw(this.skyMat, this.skyRT);
    return true;
  }

  // CPU estimate of single-scattered sky radiance (per unit sun illuminance) in a direction; used for fill-light colours.
  skyRadianceCPU(dir, sunDir, out = new THREE.Color()) {
    const steps = 12, mieK = this.mieK;
    const h = VIEW_H;
    const dist0 = raySphere(0, h, 0, dir.x, dir.y, dir.z, AR);
    const g = raySphere(0, h, 0, dir.x, dir.y, dir.z, GR);
    const tMax = g > 0 ? g : dist0;
    const ct = dir.x * sunDir.x + dir.y * sunDir.y + dir.z * sunDir.z;
    const gg = 0.8;
    const mieP = (3 / (8 * Math.PI)) * ((1 - gg * gg) * (1 + ct * ct)) / ((2 + gg * gg) * Math.pow(1 + gg * gg - 2 * gg * ct, 1.5));
    const rayP = (3 / (16 * Math.PI)) * (1 + ct * ct);
    let t = 0, Tr = 1, Tg = 1, Tb = 1, Lr = 0, Lg = 0, Lb = 0;
    const st = [0, 0, 0];
    for (let i = 0; i < steps; i++) {
      const nt = ((i + 0.3) / steps) * tMax, dt = nt - t; t = nt;
      const px = dir.x * t, py = h + dir.y * t, pz = dir.z * t;
      const r = Math.hypot(px, py, pz);
      const km = (r - GR) * 1000;
      const rd = Math.exp(-km / 8), md = Math.exp(-km / 1.2);
      extinctionAt(r, mieK, _e);
      // sun transmittance at the sample: zenith angle relative to the local up
      const cz = (px * sunDir.x + py * sunDir.y + pz * sunDir.z) / r;
      transmittance(cz, mieK, r, st, 10);
      const ms = 3.996 * mieK * md * mieP;
      const ir = (5.802 * rd * rayP + ms) * st[0], ig = (13.558 * rd * rayP + ms) * st[1], ib = (33.1 * rd * rayP + ms) * st[2];
      const sr = Math.exp(-_e[0] * dt), sg = Math.exp(-_e[1] * dt), sb = Math.exp(-_e[2] * dt);
      Lr += Tr * ir * (1 - sr) / _e[0]; Lg += Tg * ig * (1 - sg) / _e[1]; Lb += Tb * ib * (1 - sb) / _e[2];
      Tr *= sr; Tg *= sg; Tb *= sb;
    }
    // multiple scattering adds roughly a third in clear air
    return out.setRGB(Lr * 1.35, Lg * 1.35, Lb * 1.35);
  }
}
