// Sky, sun/moon, clouds, stars, lighting, day/night cycle and lightning.
// The sky itself is a physically based atmosphere (atmosphere.js); the same sky radiance colours the
// distance haze (aerial perspective, applied in post.js), the water reflections and the image-based light.
import * as THREE from 'three';
import { Atmosphere, ATMO_GLSL, transmittance } from './atmosphere.js';
import { makeNoiseTexture } from '../util/textures.js';
import { clamp, smoothstep, mulberry32 } from '../util/noise.js';

const SUN_E = 4.2;          // sun illuminance outside the atmosphere, in scene light units
const _v = new THREE.Vector3(), _c1 = new THREE.Color(), _c2 = new THREE.Color();
const _t = [0, 0, 0];

const DOME_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vDir = wp.xyz - cameraPosition;
    gl_Position = projectionMatrix * viewMatrix * wp;
    gl_Position.z = gl_Position.w * 0.999999;
  }`;
const DOME_FRAG = ATMO_GLSL + /* glsl */`
  uniform float uEnvMode; uniform vec3 uGroundCol; uniform float uSunDisc;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    vec3 col = atmoRadiance(d);
    if (uEnvMode > 0.5) {
      // image-based light: the lower hemisphere is the lit ground/sea around the player
      col = mix(col, uGroundCol, smoothstep(0.03, -0.12, d.y));
    } else {
      float ct = dot(d, uAtmoSun);
      vec3 sunL = atmoSunTransmittance(uAtmoSun) * uSunIllum * uSunDisc;
      // disc (0.3 deg radius, slight limb darkening) plus a tight aureole the coarse table can't hold
      float r = sqrt(max(0.0, 2.0 * (1.0 - ct))) / 0.0055;
      float disc = (1.0 - smoothstep(0.92, 1.0, r)) * (0.6 + 0.4 * sqrt(max(0.0, 1.0 - r * r)));
      float halo = exp((ct - 1.0) * 1400.0) * 0.5 + exp((ct - 1.0) * 160.0) * 0.06;
      col += sunL * (disc * 45.0 + halo) * smoothstep(-0.012, 0.004, d.y) * (1.0 - uGloom * 0.97);
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

export class SkySystem {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.hour = 6.4;
    this.weather = { cloudCover: 0.35, storm: 0, rain: 0, overcast: 0 };
    this.lightning = 0;
    this.sunDir = new THREE.Vector3(1, 0.3, -0.2).normalize();
    this.moonDir = new THREE.Vector3();
    this.sunFactor = 1;      // 0 at night, 1 in full day
    this.gloom = 0;
    this.horizonColor = new THREE.Color();
    this.zenithColor = new THREE.Color();
    this.fogColor = new THREE.Color();
    this.sunColor = new THREE.Color();
    this.ambientColor = new THREE.Color();
    this.exposure = 1;       // eye adaptation, applied on top of the brightness setting
    this.targetExposure = 1;
    // distance haze, read by the aerial-perspective pass: sea-level extinction (1/m) and scale height (m), plus a low mist layer
    this.fog = { density: 1 / 9000, height: 900, mist: 0, mistHeight: 40 };

    this.sunE = SUN_E;
    this.atmo = new Atmosphere(renderer);
    this.uniforms = this.atmo.uniforms;
    this.uniforms.uSunIllum.value = SUN_E;

    // --- sky dome (follows the camera)
    const domeUniforms = { ...this.uniforms, uEnvMode: { value: 0 }, uGroundCol: { value: new THREE.Color() }, uSunDisc: { value: 1 } };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
      uniforms: domeUniforms, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true,
    }));
    this.dome.scale.setScalar(9000);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    // env-map scene for image-based lighting (same sky, ground below the horizon, no sun disc)
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(this.dome.geometry, new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uEnvMode: { value: 1 }, uGroundCol: domeUniforms.uGroundCol, uSunDisc: { value: 0 } },
      vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthWrite: false,
    }));
    this.envDome.scale.setScalar(50);
    this.envScene.add(this.envDome);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.lastEnvSun = new THREE.Vector3(0, -1, 0);
    this.lastEnvGloom = -1;
    this.envTimer = 0;

    // --- clouds (2D layer; lit from the atmosphere)
    this.cloudUniforms = {
      uNoise: { value: makeNoiseTexture(256, 77) },
      uTime: { value: 0 },
      uSunDir: { value: this.sunDir },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uCloudLit: { value: new THREE.Color(1, 1, 1) },
      uCloudShade: { value: new THREE.Color(0.5, 0.55, 0.6) },
      uCover: { value: 0.35 },
      uDark: { value: 0 },
      uFlash: { value: 0 },
      uWind: { value: new THREE.Vector2(6, 2) },
      ...this.uniforms,
    };
    const cloudMat = new THREE.ShaderMaterial({
      uniforms: this.cloudUniforms,
      transparent: true, depthWrite: false, side: THREE.BackSide,
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vDir = wp.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * wp;
          gl_Position.z = gl_Position.w * 0.99999;
        }`,
      fragmentShader: ATMO_GLSL + /* glsl */`
        uniform sampler2D uNoise; uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunColor;
        uniform vec3 uCloudLit; uniform vec3 uCloudShade; uniform float uCover; uniform float uDark; uniform float uFlash;
        uniform vec2 uWind;
        varying vec3 vDir;
        float fbm(vec2 p) {
          float a = 0.5, s = 0.0;
          for (int i = 0; i < 5; i++) { s += a * texture2D(uNoise, p).r; p = p * 2.03 + vec2(0.17, 0.31); a *= 0.5; }
          return s;
        }
        void main() {
          vec3 d = normalize(vDir);
          if (d.y < 0.005) discard;
          float t = 1.0 / d.y;
          vec2 p = d.xz * t * 0.9 + uWind * uTime * 0.0008;
          float base = fbm(p * 0.11);
          float detail = texture2D(uNoise, p * 0.9 + uTime * 0.003).g;
          float cov = 1.0 - uCover;
          float dens = smoothstep(cov - 0.08, cov + 0.32, base * 0.85 + detail * 0.25);
          dens *= smoothstep(0.0, 0.18, d.y);
          if (dens < 0.003) discard;
          float toward = fbm((p + uSunDir.xz * 0.35) * 0.11);
          float shadow = smoothstep(cov - 0.1, cov + 0.5, toward);
          float silver = pow(max(dot(d, uSunDir), 0.0), 8.0) * (1.0 - dens) * 1.6;
          vec3 col = mix(uCloudLit, uCloudShade, clamp(shadow * 0.9 + dens * 0.35, 0.0, 1.0));
          col += uSunColor * silver;
          col = mix(col, col * 0.25, uDark);
          col += vec3(0.75, 0.8, 1.0) * uFlash * (0.4 + dens);
          // distant clouds sink into the horizon haze
          col = mix(atmoRadiance(d), col, smoothstep(0.0, 0.3, d.y));
          gl_FragColor = vec4(col, clamp(dens * 1.15, 0.0, 1.0));
        }`,
    });
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), cloudMat);
    this.clouds.renderOrder = -5;
    this.clouds.frustumCulled = false;
    scene.add(this.clouds);

    // --- stars
    const rand = mulberry32(99);
    const sp = [], sc = [];
    for (let i = 0; i < 2600; i++) {
      const th = rand() * Math.PI * 2, y = rand() * 0.98 + 0.02, r = Math.sqrt(1 - y * y);
      sp.push(Math.cos(th) * r * 3800, y * 3800, Math.sin(th) * r * 3800);
      const b = 0.4 + Math.pow(rand(), 3) * 1.2;
      const warm = rand();
      sc.push(b * (0.85 + warm * 0.15), b * 0.9, b * (1.05 - warm * 0.2));
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
    this.starMat = new THREE.PointsMaterial({ size: 2.0, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.stars = new THREE.Points(sg, this.starMat);
    this.stars.renderOrder = -9;
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    // --- moon
    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeMoonTexture(), transparent: true, depthWrite: false, fog: false, opacity: 0 }));
    this.moon.scale.setScalar(150);
    this.moon.renderOrder = -8;
    scene.add(this.moon);

    // --- lights
    this.sun = new THREE.DirectionalLight(0xffffff, 3.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.setShadowExtent(95);
    scene.add(this.sun);
    scene.add(this.sun.target);
    // the sky's image-based light does the ambient; this only keeps a trace of fill where the env map is weak
    this.hemi = new THREE.HemisphereLight(0xa2c6ee, 0x5f5a44, 0.1);
    scene.add(this.hemi);
    this.flashLight = new THREE.DirectionalLight(0xcfd8ff, 0);
    this.flashLight.position.set(200, 600, -100);
    scene.add(this.flashLight);

    scene.fog = null; // haze is applied per pixel from the depth buffer (post.js)
    this.refreshColors(true);
  }

  setShadowExtent(ext) {
    const c = this.sun.shadow.camera;
    c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.near = 1; c.far = 1400;
    c.updateProjectionMatrix();
    this.shadowExtent = ext;
  }
  setShadowQuality(enabled, res) {
    this.sun.castShadow = enabled;
    if (this.sun.shadow.mapSize.x !== res) {
      this.sun.shadow.mapSize.set(res, res);
      this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
    }
  }

  setWeather(w) { Object.assign(this.weather, w); }
  // lightning; at (x, z) it lights that side of the sky, without a place the whole of it
  flash(intensity = 1, x, z) {
    this.lightning = Math.max(this.lightning, intensity);
    this.flashAt = x === undefined ? null : { x, z };
  }

  // CPU-side colours for fill light, clouds and anything that wants a sky tint
  refreshColors() {
    const s = this.sunDir;
    this.atmo.skyRadianceCPU(_v.set(0, 1, 0), s, this.zenithColor).multiplyScalar(SUN_E);
    const h = this.horizonColor.setRGB(0, 0, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      this.atmo.skyRadianceCPU(_v.set(Math.cos(a), 0.06, Math.sin(a)).normalize(), s, _c1);
      h.r += _c1.r / 6; h.g += _c1.g / 6; h.b += _c1.b / 6;
    }
    h.multiplyScalar(SUN_E);
  }

  // hour 0..24
  update(dt, time, hour, focus) {
    this.hour = hour;
    const W = this.weather;
    // --- sun path (southern hemisphere: sun passes to the north)
    const a = ((hour - 6) / 12) * Math.PI;
    this.sunDir.set(Math.cos(a), Math.sin(a) * 0.93, -Math.sin(a) * 0.36 - 0.12).normalize();
    this.moonDir.set(-Math.cos(a) * 0.8, -Math.sin(a) * 0.85 + 0.1, 0.3).normalize();
    const sunUp = smoothstep(-0.08, 0.12, this.sunDir.y);
    const moonUp = smoothstep(-0.05, 0.15, this.moonDir.y) * (1 - sunUp);
    this.sunFactor = sunUp;
    const gloom = Math.max(W.storm, W.overcast * 0.6);
    this.gloom = gloom;

    // --- atmosphere
    this.atmo.setMie(1.6 + W.rain * 1.2 + W.storm * 2.0);
    const changed = this.atmo.update(this.sunDir);
    if (changed) this.refreshColors();
    const U = this.uniforms;
    U.uGloom.value = clamp(gloom * 1.05, 0, 0.97);
    const day = smoothstep(-0.1, 0.25, this.sunDir.y);
    const ovZ = SUN_E * (0.006 + 0.16 * day) * (1 - 0.62 * W.storm) + 0.004 * moonUp;
    U.uOvercast.value.set(ovZ * (0.5 + 0.36 * day), ovZ * (0.7 + 0.22 * day), ovZ);   // as blue as the rest of the sky by night
    const night = 1 + 3.5 * moonUp;
    U.uNightSky.value.set(0.0009 * night, 0.0016 * night, 0.0036 * night);

    // --- sun light: what survives the atmosphere toward the sun
    transmittance(this.sunDir.y, this.atmo.mieK, undefined, _t);
    this.sunColor.setRGB(_t[0], _t[1], _t[2]);
    const sunI = SUN_E * (1 - 0.86 * gloom) * smoothstep(-0.02, 0.03, this.sunDir.y);
    const moonI = 0.22 * moonUp * (1 - 0.7 * gloom);
    const useMoon = sunI < 0.02;
    const lightDir = useMoon ? this.moonDir : this.sunDir;
    if (useMoon) { this.sun.color.setRGB(0.62, 0.72, 1.0); this.sun.intensity = moonI; }
    else { this.sun.color.copy(this.sunColor); this.sun.intensity = sunI; }

    // ambient estimate: overcast and clear skies blended, plus night
    this.ambientColor.copy(this.zenithColor).lerp(this.horizonColor, 0.6);
    _c1.setRGB(U.uOvercast.value.x, U.uOvercast.value.y, U.uOvercast.value.z).multiplyScalar(0.7);
    this.ambientColor.lerp(_c1, U.uGloom.value);
    this.ambientColor.r += U.uNightSky.value.x; this.ambientColor.g += U.uNightSky.value.y; this.ambientColor.b += U.uNightSky.value.z;
    this.hemi.color.copy(this.ambientColor).multiplyScalar(3);
    this.hemi.groundColor.copy(this.ambientColor).multiplyScalar(0.8);
    this.hemi.intensity = 0.3; // stands in for light bounced off the sunlit ground and foliage

    // --- eye adaptation from the light falling on the scene (partial, so dusk and night still read as dark)
    const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const illum = this.sun.intensity * lum(this.sun.color) * Math.max(0.15, Math.abs(lightDir.y)) * 0.75 + Math.PI * lum(this.ambientColor) + 0.004;
    this.targetExposure = clamp(Math.pow(2.6 / illum, 0.72), 0.75, 14);
    this.exposure += (this.targetExposure - this.exposure) * Math.min(1, dt * 1.2);
    if (dt === 0 || this.firstExposure !== false) { this.exposure = this.targetExposure; this.firstExposure = false; }

    if (focus) {
      const ext = this.shadowExtent;
      const texel = (ext * 2) / this.sun.shadow.mapSize.x;
      const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
      this.sun.target.position.set(fx, focus.y, fz);
      this.sun.position.set(fx + lightDir.x * 600, focus.y + Math.max(0.15, lightDir.y) * 600, fz + lightDir.z * 600);
      this.sun.target.updateMatrixWorld();
    }

    // --- lightning
    if (this.lightning > 0) this.lightning = Math.max(0, this.lightning - dt * 3.2);
    const fl = this.lightning > 0 ? this.lightning * (0.6 + 0.4 * Math.sin(time * 90)) : 0;
    // measured against the eye's adaptation: as strong to look at in the dead of night as under a grey noon
    const seen = fl * Math.pow(this.exposure, -0.85);
    this.flashSeen = seen;
    this.flashLight.intensity = seen * 4.5;
    this.hemi.intensity += seen * 1.2;
    U.uAtmoFlash.value = seen;
    if (fl > 0) {
      const at = focus && this.flashAt, dx = at ? at.x - focus.x : 0, dz = at ? at.z - focus.z : 0, d = Math.hypot(dx, dz), k = smoothstep(60, 420, d);
      U.uFlashDir.value.set(dx / Math.max(1, d) * k, 0, dz / Math.max(1, d) * k);
      this.flashLight.position.set(U.uFlashDir.value.x * 700 + 60, 500, U.uFlashDir.value.z * 700 - 30);
    }

    // --- haze: thicker in rain and storms, a little morning mist over the lowlands
    const f = this.fog;
    f.density = (1 / 9000) * (1 + 2.5 * W.rain + 5 * W.storm + 1.2 * W.overcast);
    f.height = 900;
    const dawn = Math.max(0, 1 - Math.abs(hour - 6.6) / 1.6);
    f.mist = (1 / 600) * (dawn * 0.9 + W.rain * 0.6 + W.storm * 1.2);
    f.mistHeight = 35 + 25 * W.storm;
    this.fogColor.copy(this.horizonColor).lerp(_c1.setRGB(U.uOvercast.value.x, U.uOvercast.value.y, U.uOvercast.value.z).multiplyScalar(0.33), U.uGloom.value);

    // --- clouds
    const cu = this.cloudUniforms;
    cu.uTime.value = time;
    cu.uCover.value = clamp(W.cloudCover + W.storm * 0.6 + W.overcast * 0.5, 0, 0.98);
    cu.uSunColor.value.copy(this.sunColor).multiplyScalar(SUN_E * 0.3 * sunUp);
    cu.uCloudLit.value.copy(this.sunColor).multiplyScalar(SUN_E * 0.24 * sunUp).add(_c2.copy(this.ambientColor).multiplyScalar(1.6));
    if (useMoon) cu.uCloudLit.value.copy(this.ambientColor).multiplyScalar(2.4).add(_c2.setRGB(0.01, 0.012, 0.018).multiplyScalar(moonUp));
    cu.uCloudShade.value.copy(this.ambientColor).multiplyScalar(1.1);
    cu.uDark.value = Math.max(W.storm * 0.75, W.overcast * 0.35);
    cu.uFlash.value = fl;
    cu.uSunDir.value = this.sunDir;

    // --- stars / moon
    this.starMat.opacity = (1 - smoothstep(-0.12, 0.05, this.sunDir.y)) * (1 - cu.uCover.value * 0.9) * Math.min(1, 2.5 / this.exposure);
    this.moon.material.opacity = moonUp * (1 - gloom * 0.9) * Math.min(1, 4 / this.exposure);
    const cam = focus || { x: 0, y: 0, z: 0 };
    this.moon.position.set(cam.x + this.moonDir.x * 3000, cam.y + this.moonDir.y * 3000, cam.z + this.moonDir.z * 3000);
    this.stars.position.set(cam.x, 0, cam.z);
    this.dome.position.set(cam.x, cam.y, cam.z);
    this.clouds.position.set(cam.x, cam.y, cam.z);

    // --- image-based light (re-baked when the sun or the weather has moved noticeably)
    this.envTimer -= dt;
    if (this.envTimer <= 0 && (this.lastEnvSun.angleTo(this.sunDir) > 0.03 || Math.abs(this.lastEnvGloom - gloom) > 0.06 || !this.envRT)) {
      this.envTimer = 0.5;
      this.lastEnvSun.copy(this.sunDir); this.lastEnvGloom = gloom;
      // the ground seen by the env map: mostly forest and sea, lit by sun and sky
      const ge = Math.max(0, this.sunDir.y) * this.sun.intensity * (useMoon ? 0 : 1);
      this.dome.material.uniforms.uGroundCol.value.setRGB(
        0.15 * (ge * this.sunColor.r + this.ambientColor.r * Math.PI) / Math.PI,
        0.16 * (ge * this.sunColor.g + this.ambientColor.g * Math.PI) / Math.PI,
        0.11 * (ge * this.sunColor.b + this.ambientColor.b * Math.PI) / Math.PI);
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
      if (this.envRT) this.envRT.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }
  }
}

function makeMoonTexture() {
  const s = 128;
  const c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d');
  const halo = g.createRadialGradient(s / 2, s / 2, s * 0.18, s / 2, s / 2, s / 2);
  halo.addColorStop(0, 'rgba(210,220,255,0.35)'); halo.addColorStop(1, 'rgba(210,220,255,0)');
  g.fillStyle = halo; g.fillRect(0, 0, s, s);
  g.fillStyle = '#e8ecf4'; g.beginPath(); g.arc(s / 2, s / 2, s * 0.17, 0, Math.PI * 2); g.fill();
  const rand = mulberry32(4);
  for (let i = 0; i < 14; i++) {
    g.fillStyle = `rgba(150,158,175,${0.25 + rand() * 0.3})`;
    g.beginPath(); g.arc(s / 2 + (rand() - 0.5) * s * 0.26, s / 2 + (rand() - 0.5) * s * 0.26, 1 + rand() * 4, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

