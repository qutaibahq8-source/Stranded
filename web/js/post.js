// Post-processing chain: render -> bloom -> grade (vignette, grain, underwater, damage) -> tonemap/sRGB -> AA.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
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

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    const size = renderer.getSize(new THREE.Vector2());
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
  setCamera(camera) { this.renderPass.camera = camera; }
  setAA(mode) { this.smaa.enabled = mode === 'smaa'; this.fxaa.enabled = mode === 'fxaa'; }
  setBloom(on) { this.bloom.enabled = on; }
  setSize(w, h, pr) {
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.fxaa.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
    this.u.uAspect.value = w / h;
  }
  render(dt) { this.u.uTime.value += dt; this.composer.render(dt); }
}
