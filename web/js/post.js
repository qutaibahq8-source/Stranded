// Post-processing chain: render -> bloom -> grade (vignette, grain, underwater, damage) -> tonemap/sRGB -> AA
// -> resample to the display (supersample or upscale, then sharpen).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { ATMO_GLSL } from './world/atmosphere.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 1 }, uGrain: { value: 1 },
    uUnderwater: { value: 0 }, uDamage: { value: 0 }, uLowHealth: { value: 0 }, uFlash: { value: 0 },
    uSaturation: { value: 1.14 }, uContrast: { value: 1.08 }, uWarm: { value: 0.0 }, uBlur: { value: 0 }, uAspect: { value: 1.6 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; uniform float uGrain; uniform float uUnderwater;
    uniform float uDamage; uniform float uLowHealth; uniform float uFlash; uniform float uSaturation; uniform float uContrast; uniform float uWarm; uniform float uBlur; uniform float uAspect;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      if (uUnderwater > 0.0) uv += vec2(sin(uv.y * 24.0 + uTime * 2.0), cos(uv.x * 19.0 + uTime * 1.7)) * 0.0025 * uUnderwater;
      vec3 col = texture2D(tDiffuse, uv).rgb;
      // cheap radial blur for disorientation / waking up
      if (uBlur > 0.0) {
        vec3 acc = col; vec2 dir = (uv - 0.5);
        for (int i = 1; i < 8; i++) acc += texture2D(tDiffuse, uv - dir * float(i) * 0.012 * uBlur).rgb;
        col = acc / 8.0;
      }
      // chromatic aberration on damage
      if (uDamage > 0.01) {
        vec2 off = (uv - 0.5) * 0.012 * uDamage;
        col.r = texture2D(tDiffuse, uv + off).r; col.b = texture2D(tDiffuse, uv - off).b;
      }
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, uSaturation * (1.0 - uLowHealth * 0.75));
      // contrast about middle grey: straight above it, a power curve below, so the darkest tones deepen
      // without being cut off at black (this runs on scene light, where a night scene lives near 0.01)
      col = max(col, 0.0);
      col = mix((col - 0.18) * uContrast + 0.18, 0.18 * pow(col / 0.18, vec3(1.0 + (uContrast - 1.0) * 2.5)), step(col, vec3(0.18)));
      col *= mix(vec3(1.0), vec3(1.06, 1.0, 0.92), uWarm);
      // underwater: absorb red, tint teal, darken with depth
      col = mix(col, col * vec3(0.35, 0.8, 0.88), uUnderwater);
      // vignette
      vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
      float v = smoothstep(1.15, 0.35, length(d));
      col *= mix(1.0, v, 0.55 * uVignette + uUnderwater * 0.3);
      // damage + low health red edges
      float edge = smoothstep(0.35, 1.0, length(d));
      col = mix(col, vec3(0.45, 0.0, 0.0), edge * clamp(uDamage * 0.8 + uLowHealth * (0.35 + 0.15 * sin(uTime * 6.0)), 0.0, 0.85));
      col += vec3(uFlash);
      // film grain
      float g = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime * 13.0)) - 0.5;
      col *= 1.0 + g * 0.11 * uGrain;   // relative to the light: even grain in day and night
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

// Renders the scene into a fixed target that keeps its depth texture for the passes that need it.
class ScenePass extends Pass {
  constructor(scene, camera, target) { super(); this.scene = scene; this.camera = camera; this.target = target; this.needsSwap = false; }
  render(renderer) {
    if (this.water) this.water.refrFresh = false;   // set again if the water copies the opaque depth this frame
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
  }
}

// Screen-space ambient occlusion at half resolution (Alchemy AO, McGuire et al. 2011): normals are rebuilt
// from depth, 12 spiral taps per pixel rotated in a 4x4 interleaved pattern that the following depth-aware
// 4x4 blur removes exactly. The result darkens contact areas (trunks, rocks, the wreck, under eaves).
const AO_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// Depth is read with texelFetch, never by uv: a half-resolution pixel's centre lies exactly on the border between
// two full-resolution texels, where the texel picked is down to rounding. Neighbouring reads that rounded
// differently tilted the rebuilt normal for whole rows and drew level black stripes on steep ground.
const AO_FRAG = `
  uniform highp sampler2D tDepth; uniform mat4 uProjInv; uniform vec2 uRes; uniform vec2 uHalf; uniform float uRadius; uniform float uIntensity; uniform float uProjY;
  varying vec2 vUv;
  vec3 viewPos(ivec2 t) {
    t = clamp(t, ivec2(0), ivec2(uRes) - 1);
    float z = texelFetch(tDepth, t, 0).r;
    vec4 v = uProjInv * vec4((vec2(t) + 0.5) / uRes * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
    return v.xyz / v.w;
  }
  void main() {
    ivec2 c = ivec2(floor((floor(gl_FragCoord.xy) + 0.5) * uRes / uHalf + 0.01));
    c = clamp(c, ivec2(0), ivec2(uRes) - 1);
    float z = texelFetch(tDepth, c, 0).r;
    if (z >= 1.0) { gl_FragColor = vec4(1.0, 6e4, 0.0, 1.0); return; }   // stays finite in half float
    vec3 P = viewPos(c);
    vec3 pr = viewPos(c + ivec2(1, 0)), pl = viewPos(c - ivec2(1, 0));
    vec3 pu = viewPos(c + ivec2(0, 1)), pd = viewPos(c - ivec2(0, 1));
    // the flatter side of each axis is the same surface; at the picture's edge only one side exists
    ivec2 last = ivec2(uRes) - 1;
    vec3 dx = c.x == 0 || (c.x < last.x && abs(pr.z - P.z) < abs(P.z - pl.z)) ? pr - P : P - pl;
    vec3 dy = c.y == 0 || (c.y < last.y && abs(pu.z - P.z) < abs(P.z - pd.z)) ? pu - P : P - pd;
    vec3 N = normalize(cross(dx, dy));
    float dist = -P.z;
    float rs = min(uRadius * uProjY * 0.5 / dist, 0.1) * uRes.y;     // radius in full-resolution pixels
    if (rs < 1.5 || dist > 260.0) { gl_FragColor = vec4(1.0, min(dist, 6e4), 0.0, 1.0); return; }
    vec2 ip = mod(floor(gl_FragCoord.xy), 4.0);
    float ang = (ip.x + ip.y * 4.0) / 16.0 * 6.2831 + 0.4;
    float occ = 0.0;
    const int S = 12;
    for (int i = 0; i < S; i++) {
      float f = (float(i) + 0.5) / float(S);
      float a = ang + float(i) * 2.39996;
      ivec2 o = ivec2(floor(vec2(cos(a), sin(a)) * rs * sqrt(f) + 0.5));
      vec3 v = viewPos(c + o) - P;
      float d2 = dot(v, v);
      occ += max(0.0, dot(v, N) - 0.004 * dist) / (d2 + 0.02) * max(0.0, 1.0 - d2 / (uRadius * uRadius * 2.0));
    }
    float ao = max(0.0, 1.0 - 2.0 * uIntensity * uRadius * 0.35 * occ / float(S));
    ao = pow(ao, 1.4);
    ao = mix(ao, 1.0, smoothstep(140.0, 260.0, dist));
    gl_FragColor = vec4(ao, min(dist, 6e4), 0.0, 1.0);
  }`;
const AO_BLUR = `
  uniform sampler2D tAO; uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec2 c = texture2D(tAO, vUv).rg;
    float sum = 0.0, wsum = 0.0;
    for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
      vec2 s = texture2D(tAO, vUv + (vec2(float(x), float(y)) + 0.5) * uTexel).rg;
      float w = exp(-min(abs(s.y - c.y) / max(c.y, 0.5) * 30.0, 60.0));
      sum += s.x * w; wsum += w;
    }
    gl_FragColor = vec4(wsum > 1e-4 ? sum / wsum : c.x, c.y, 0.0, 1.0);
  }`;

class AOPass extends Pass {
  constructor(sceneTarget, camera) {
    super();
    this.source = sceneTarget; this.camera = camera; this.needsSwap = false;
    const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.rtA = new THREE.WebGLRenderTarget(4, 4, o); this.rtB = new THREE.WebGLRenderTarget(4, 4, o);
    this.uniforms = { tDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2(1, 1) }, uHalf: { value: new THREE.Vector2(1, 1) }, uRadius: { value: 1.4 }, uIntensity: { value: 1.0 }, uProjY: { value: 1 } };
    this.blurUniforms = { tAO: { value: this.rtA.texture }, uTexel: { value: new THREE.Vector2(1, 1) } };
    this.quadAO = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: AO_VERT, fragmentShader: AO_FRAG, depthTest: false, depthWrite: false }));
    this.quadBlur = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.blurUniforms, vertexShader: AO_VERT, fragmentShader: AO_BLUR, depthTest: false, depthWrite: false }));
  }
  get texture() { return this.rtB.texture; }
  setSize(w, h) {
    const hw = Math.max(4, Math.round(w / 2)), hh = Math.max(4, Math.round(h / 2));
    this.rtA.setSize(hw, hh); this.rtB.setSize(hw, hh);
    this.blurUniforms.uTexel.value.set(1 / hw, 1 / hh);
  }
  render(renderer) {
    const u = this.uniforms, src = this.source;
    if (this.rtA.width !== Math.max(4, Math.round(src.width / 2))) this.setSize(src.width, src.height);
    u.tDepth.value = src.depthTexture;
    u.uRes.value.set(src.width, src.height); u.uHalf.value.set(this.rtA.width, this.rtA.height);
    u.uProjInv.value.copy(this.camera.projectionMatrixInverse);
    u.uProjY.value = this.camera.projectionMatrix.elements[5];
    renderer.setRenderTarget(this.rtA); this.quadAO.render(renderer);
    renderer.setRenderTarget(this.rtB); this.quadBlur.render(renderer);
  }
}

// Aerial perspective: haze from the depth buffer, coloured by the sky in the same direction, thinning with
// altitude (exponential height fog with an extra low mist layer). Sky pixels are left alone.
const AerialShader = {
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: ATMO_GLSL + `
    uniform sampler2D tColor; uniform sampler2D tDepth;
    uniform mat4 uProjInv; uniform mat4 uCamWorld; uniform vec3 uCamPos;
    uniform float uFogD; uniform float uFogH; uniform float uMistD; uniform float uMistH; uniform float uUnder; uniform float uOn;
    uniform sampler2D tClouds; uniform float uDebug; uniform sampler2D tAO; uniform float uAOOn; uniform sampler2D tOpaqueDepth; uniform float uWaterMask; uniform vec3 uUnderCol;
    varying vec2 vUv;
    float heightOD(float density, float H, float camY, float dy, float dist) {
      float k = 1.0 / H;
      float x = dy * k;
      float fall = abs(x) > 1e-3 ? (1.0 - exp(-x)) / x : 1.0 - 0.5 * x;
      return density * dist * exp(-camY * k) * fall;
    }
    void main() {
      vec4 c = texture2D(tColor, vUv);
      float z = texture2D(tDepth, vUv).x;   // the sky writes no depth, so only it reads exactly 1; the last ridge before the far plane is a hair under
      if (z < 1.0 && uAOOn > 0.5) {
        // no occlusion on the water surface itself: it is in front of the opaque depth the water copied
        float aoV = texture2D(tAO, vUv).r;
        if (uWaterMask > 0.5 && texture2D(tOpaqueDepth, vUv).r > z + 1e-7) aoV = 1.0;
        c.rgb *= aoV;
      }
      if (z < 1.0 && uOn > 0.5) {
        vec4 vp = uProjInv * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
        vp.xyz /= vp.w;
        vec3 off = mat3(uCamWorld) * vp.xyz;
        float dist = length(off);
        vec3 dir = off / max(dist, 1e-4);
        if (uUnder > 0.5) {
          float T = exp(-dist * 0.07);
          c.rgb = c.rgb * T + uUnderCol * (1.0 - T);
        } else {
          float camY = max(uCamPos.y, -20.0);
          float od = heightOD(uFogD, uFogH, camY, off.y, dist) + heightOD(uMistD, uMistH, camY, off.y, dist);
          float T = exp(-od);
          c.rgb = c.rgb * T + atmoRadiance(dir) * (1.0 - T);
        }
      }
      // under water, nothing past the geometry is visible: the open ocean fades to the water's own colour
      if (z >= 1.0 && uUnder > 0.5) c.rgb = uUnderCol;
      if (uDebug > 2.5) c.rgb = vec3(texture2D(tAO, vUv).r);
      else if (uDebug > 1.5) { vec4 cl = texture2D(tClouds, vUv); c.rgb = vec3(1.0 - cl.a, cl.g, 0.0); }
      else if (uDebug > 0.5) c.rgb = z >= 1.0 ? vec3(0.0, 1.0, 0.0) : vec3(z > 0.999 ? 1.0 : 0.0, 0.0, 1.0 - z);
      gl_FragColor = c;
    }`,
};

class AerialPass extends Pass {
  constructor(sceneTarget, camera) {
    super();
    this.source = sceneTarget; this.camera = camera;
    this.uniforms = {
      tColor: { value: null }, tDepth: { value: null },
      uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() },
      uFogD: { value: 1 / 9000 }, uFogH: { value: 900 }, uMistD: { value: 0 }, uMistH: { value: 40 }, uUnder: { value: 0 }, uUnderCol: { value: new THREE.Vector3(0.004, 0.05, 0.065) }, uOn: { value: 1 },
      tClouds: { value: null }, uDebug: { value: 0 }, tAO: { value: null }, uAOOn: { value: 0 }, tOpaqueDepth: { value: null }, uWaterMask: { value: 0 },
    };
    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: AerialShader.vertexShader, fragmentShader: AerialShader.fragmentShader, depthTest: false, depthWrite: false });
    this.fsQuad = new FullScreenQuad(this.material);
  }
  setSky(sky) {
    // share the atmosphere uniforms by reference, then rebuild the material so they are picked up
    Object.assign(this.uniforms, sky.uniforms);
    this.sky = sky;
  }
  render(renderer, writeBuffer) {
    const u = this.uniforms, cam = this.camera;
    u.tColor.value = this.source.texture; u.tDepth.value = this.source.depthTexture;
    u.uProjInv.value.copy(cam.projectionMatrixInverse); u.uCamWorld.value.copy(cam.matrixWorld);
    u.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);
    const ao = this.ao;
    u.uAOOn.value = ao && ao.enabled ? 1 : 0;
    if (ao && ao.enabled) u.tAO.value = ao.texture;
    const wt = this.water;
    u.uWaterMask.value = wt && wt.refrFresh ? 1 : 0;
    if (wt && wt.refrRT) u.tOpaqueDepth.value = wt.refrRT.depthTexture;
    const cl = this.clouds;
    if (cl && cl.enabled) u.tClouds.value = cl.texture;
    if (this.sky) { const f = this.sky.fog; u.uFogD.value = f.density; u.uFogH.value = f.height; u.uMistD.value = f.mist; u.uMistH.value = f.mistHeight; }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }
}

// Final resample to the display. The scene is drawn at the render scale; this pass maps it onto the
// canvas, which always matches the display.
//   above 1x  supersampling: a 4-tap box filter averages each display pixel's footprint
//   below 1x  upscaling: Catmull-Rom bicubic, clamped to the nearest 2x2 source texels so edges
//             do not ring
// then contrast-adaptive sharpening, the RCAS filter from AMD FidelityFX Super Resolution 1 (MIT
// licence): a 5-tap cross whose negative lobe is limited so it can never push a pixel outside its
// neighbours' range. At native scale with sharpening off the pass is skipped entirely.
const RESAMPLE_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const SCALE_FRAG = `
  uniform sampler2D tDiffuse; uniform vec2 uSrcSize; uniform vec2 uRatio; uniform float uMode;
  varying vec2 vUv;
  vec3 tap(vec2 p) { return texture2D(tDiffuse, p).rgb; }
  void main() {
    vec3 c;
    if (uMode > 1.5) {
      vec2 sp = vUv * uSrcSize, t1 = floor(sp - 0.5) + 0.5, f = sp - t1, inv = 1.0 / uSrcSize;
      vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
      vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
      vec2 w12 = w1 + w2;
      vec2 p0 = (t1 - 1.0) * inv, p3 = (t1 + 2.0) * inv, p12 = (t1 + w2 / w12) * inv;
      c = (tap(vec2(p0.x, p0.y)) * w0.x + tap(vec2(p12.x, p0.y)) * w12.x + tap(vec2(p3.x, p0.y)) * w3.x) * w0.y
        + (tap(vec2(p0.x, p12.y)) * w0.x + tap(vec2(p12.x, p12.y)) * w12.x + tap(vec2(p3.x, p12.y)) * w3.x) * w12.y
        + (tap(vec2(p0.x, p3.y)) * w0.x + tap(vec2(p12.x, p3.y)) * w12.x + tap(vec2(p3.x, p3.y)) * w3.x) * w3.y;
      vec3 a = tap(t1 * inv), b = tap((t1 + vec2(1.0, 0.0)) * inv), d = tap((t1 + vec2(0.0, 1.0)) * inv), e = tap((t1 + 1.0) * inv);
      c = clamp(c, min(min(a, b), min(d, e)), max(max(a, b), max(d, e)));
    } else if (uMode > 0.5) {
      vec2 o = 0.25 * uRatio / uSrcSize;
      c = 0.25 * (tap(vUv + vec2(-o.x, -o.y)) + tap(vUv + vec2(o.x, -o.y)) + tap(vUv + vec2(-o.x, o.y)) + tap(vUv + vec2(o.x, o.y)));
    } else c = tap(vUv);
    gl_FragColor = vec4(c, 1.0);
  }`;
const RCAS_FRAG = `
  uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform float uSharp;
  varying vec2 vUv;
  void main() {
    vec3 e = texture2D(tDiffuse, vUv).rgb;
    vec3 b = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb, h = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
    vec3 d = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb, f = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
    vec3 mn4 = min(min(b, d), min(f, h)), mx4 = max(max(b, d), max(f, h));
    vec3 hitMin = mn4 / max(4.0 * mx4, vec3(1e-4));
    vec3 hitMax = (1.0 - mx4) / min(4.0 * mn4 - 4.0, vec3(-1e-4));
    vec3 lobeRGB = max(-hitMin, hitMax);
    float lobe = max(-0.1875, min(max(lobeRGB.r, max(lobeRGB.g, lobeRGB.b)), 0.0)) * uSharp;
    gl_FragColor = vec4(clamp((lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0), 0.0, 1.0), 1.0);
  }`;

class ResamplePass extends Pass {
  constructor() {
    super();
    this.scaleMat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, uSrcSize: { value: new THREE.Vector2(1, 1) }, uRatio: { value: new THREE.Vector2(1, 1) }, uMode: { value: 0 } }, vertexShader: RESAMPLE_VERT, fragmentShader: SCALE_FRAG, depthTest: false, depthWrite: false });
    this.sharpMat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) }, uSharp: { value: 0.5 } }, vertexShader: RESAMPLE_VERT, fragmentShader: RCAS_FRAG, depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.scaleMat);
    this.tmp = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.outW = 1; this.outH = 1; this.scaled = false; this.amount = 0.5;
  }
  setSize() {}   // sized by configure(): the composer would hand it the render size, not the display size
  configure(scaled, outW, outH, amount) {
    this.scaled = scaled; this.outW = outW; this.outH = outH; this.amount = amount;
    this.enabled = scaled || amount > 0.001;
    const need = scaled && amount > 0.001;
    this.tmp.setSize(need ? outW : 1, need ? outH : 1);
    // amount 0..1 -> RCAS sharpness exp2(-stops), stops 2..0
    this.sharpMat.uniforms.uSharp.value = Math.pow(2, -(1 - amount) * 2);
  }
  render(renderer, writeBuffer, readBuffer) {
    const target = this.renderToScreen ? null : writeBuffer;
    const sharpen = this.amount > 0.001;
    let src = readBuffer.texture, sw = readBuffer.width, sh = readBuffer.height;
    if (this.scaled) {
      const u = this.scaleMat.uniforms;
      u.tDiffuse.value = src; u.uSrcSize.value.set(sw, sh);
      u.uRatio.value.set(sw / this.outW, sh / this.outH);
      u.uMode.value = sh > this.outH ? 1 : 2;
      this.quad.material = this.scaleMat;
      renderer.setRenderTarget(sharpen ? this.tmp : target);
      this.quad.render(renderer);
      if (!sharpen) return;
      src = this.tmp.texture; sw = this.outW; sh = this.outH;
    }
    const s = this.sharpMat.uniforms;
    s.tDiffuse.value = src; s.uTexel.value.set(1 / sw, 1 / sh);
    this.quad.material = this.sharpMat;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }
}

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer);
    const size = renderer.getSize(new THREE.Vector2());
    const pr = renderer.getPixelRatio();
    this.sceneRT = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(size.x * pr, size.y * pr) });
    this.renderPass = new ScenePass(scene, camera, this.sceneRT);
    this.composer.addPass(this.renderPass);
    this.ao = new AOPass(this.sceneRT, camera);
    this.composer.addPass(this.ao);
    this.aerial = new AerialPass(this.sceneRT, camera);
    this.aerial.ao = this.ao;
    this.composer.addPass(this.aerial);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.22, 0.45, 1.3);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    this.smaa = new SMAAPass(size.x, size.y);
    this.composer.addPass(this.smaa);
    this.fxaa = new ShaderPass(FXAAShader);
    this.composer.addPass(this.fxaa);
    this.resample = new ResamplePass();
    this.composer.addPass(this.resample);
    this.resample.configure(false, size.x * pr, size.y * pr, 0);
    this.sharpen = 0;
    this.u = this.grade.uniforms;
    this.setAA('smaa');
  }
  setCamera(camera) { this.renderPass.camera = camera; this.ao.camera = camera; this.aerial.camera = camera; }
  setAO(on) { this.ao.enabled = !!on; }
  setSky(sky) { this.aerial.setSky(sky); }
  setClouds(clouds) {
    this.aerial.clouds = clouds; this.clouds = clouds;
    const s = this.renderer.getSize(new THREE.Vector2()), pr = this.size ? this.size[2] : this.renderer.getPixelRatio();
    clouds.setSize(s.x * pr, s.y * pr);
  }
  setWater(water) { this.aerial.water = water; this.renderPass.water = water; }
  setAA(mode) { this.smaa.enabled = mode === 'smaa'; this.fxaa.enabled = mode === 'fxaa'; }
  setBloom(on) { this.bloom.enabled = on; }
  // pr: render pixel ratio (scene and every effect); outPr: the canvas's pixel ratio. They differ when
  // the render scale is not 1, and the resample pass maps one onto the other.
  setSize(w, h, pr, outPr = pr) {
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.sceneRT.setSize(Math.round(w * pr), Math.round(h * pr));
    this.clouds?.setSize(w * pr, h * pr);
    this.fxaa.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
    this.u.uAspect.value = w / h;
    this.size = [w, h, pr, outPr];
    this.resample.configure(Math.abs(pr - outPr) > 1e-4, Math.round(w * outPr), Math.round(h * outPr), this.sharpen);
  }
  setSharpen(amount) {
    this.sharpen = Math.min(1, Math.max(0, +amount || 0));
    if (this.size) this.setSize(...this.size);
  }
  render(dt) { this.u.uTime.value += dt; this.composer.render(dt); }
}
