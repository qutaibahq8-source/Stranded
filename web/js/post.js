// Post-processing chain: render -> bloom -> grade (vignette, grain, underwater, damage) -> tonemap/sRGB -> AA.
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
    uSaturation: { value: 1.08 }, uContrast: { value: 1.06 }, uWarm: { value: 0.0 }, uBlur: { value: 0 }, uAspect: { value: 1.6 },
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
      col = (col - 0.18) * uContrast + 0.18;
      col *= mix(vec3(1.0), vec3(1.06, 1.0, 0.92), uWarm);
      // underwater: absorb red, tint teal, darken with depth
      col = mix(col, col * vec3(0.25, 0.75, 0.85) + vec3(0.0, 0.04, 0.06), uUnderwater);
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
      col += g * 0.035 * uGrain * (0.4 + lum);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

// Renders the scene into a fixed target that keeps its depth texture for the passes that need it.
class ScenePass extends Pass {
  constructor(scene, camera, target) { super(); this.scene = scene; this.camera = camera; this.target = target; this.needsSwap = false; }
  render(renderer) {
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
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
    uniform sampler2D tClouds; uniform float uCloudsOn; uniform float uDebug;
    varying vec2 vUv;
    float heightOD(float density, float H, float camY, float dy, float dist) {
      float k = 1.0 / H;
      float x = dy * k;
      float fall = abs(x) > 1e-3 ? (1.0 - exp(-x)) / x : 1.0 - 0.5 * x;
      return density * dist * exp(-camY * k) * fall;
    }
    void main() {
      vec4 c = texture2D(tColor, vUv);
      float z = texture2D(tDepth, vUv).x;
      if (z >= 0.9999995 && uCloudsOn > 0.5 && uUnder < 0.5) {
        vec4 cl = texture2D(tClouds, vUv);
        c.rgb = c.rgb * cl.a + cl.rgb;
      }
      if (z < 0.9999995 && uOn > 0.5) {
        vec4 vp = uProjInv * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
        vp.xyz /= vp.w;
        vec3 off = mat3(uCamWorld) * vp.xyz;
        float dist = length(off);
        vec3 dir = off / max(dist, 1e-4);
        if (uUnder > 0.5) {
          float T = exp(-dist * 0.07);
          c.rgb = c.rgb * T + vec3(0.004, 0.05, 0.065) * (1.0 - T);
        } else {
          float camY = max(uCamPos.y, -20.0);
          float od = heightOD(uFogD, uFogH, camY, off.y, dist) + heightOD(uMistD, uMistH, camY, off.y, dist);
          float T = exp(-od);
          c.rgb = c.rgb * T + atmoRadiance(dir) * (1.0 - T);
        }
      }
      if (uDebug > 1.5) { vec4 cl = texture2D(tClouds, vUv); c.rgb = vec3(1.0 - cl.a, cl.g, 0.0); }
      else if (uDebug > 0.5) c.rgb = z >= 0.9999995 ? vec3(0.0, 1.0, 0.0) : vec3(z > 0.999 ? 1.0 : 0.0, 0.0, 1.0 - z);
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
      uFogD: { value: 1 / 9000 }, uFogH: { value: 900 }, uMistD: { value: 0 }, uMistH: { value: 40 }, uUnder: { value: 0 }, uOn: { value: 1 },
      tClouds: { value: null }, uCloudsOn: { value: 0 }, uDebug: { value: 0 },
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
    const cl = this.clouds;
    u.uCloudsOn.value = cl && cl.enabled ? 1 : 0;
    if (cl && cl.enabled) u.tClouds.value = cl.texture;
    if (this.sky) { const f = this.sky.fog; u.uFogD.value = f.density; u.uFogH.value = f.height; u.uMistD.value = f.mist; u.uMistH.value = f.mistHeight; }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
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
    this.aerial = new AerialPass(this.sceneRT, camera);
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
    this.u = this.grade.uniforms;
    this.setAA('smaa');
  }
  setCamera(camera) { this.renderPass.camera = camera; this.aerial.camera = camera; }
  setSky(sky) { this.aerial.setSky(sky); }
  setClouds(clouds) { this.aerial.clouds = clouds; this.clouds = clouds; const s = this.renderer.getSize(new THREE.Vector2()), pr = this.renderer.getPixelRatio(); clouds.setSize(s.x * pr, s.y * pr); }
  setAA(mode) { this.smaa.enabled = mode === 'smaa'; this.fxaa.enabled = mode === 'fxaa'; }
  setBloom(on) { this.bloom.enabled = on; }
  setSize(w, h, pr) {
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.sceneRT.setSize(Math.round(w * pr), Math.round(h * pr));
    this.clouds?.setSize(w * pr, h * pr);
    this.fxaa.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
    this.u.uAspect.value = w / h;
  }
  render(dt) { this.u.uTime.value += dt; this.composer.render(dt); }
}
