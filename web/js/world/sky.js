// Sky, sun/moon, clouds, stars, fog, lighting, day/night cycle and lightning.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { makeNoiseTexture, makeSoftSprite } from '../util/textures.js';
import { clamp, lerp, smoothstep, mulberry32 } from '../util/noise.js';

// Time-of-day palette keyframes: [hour, fogHex, hemiSkyHex, hemiGroundHex, sunHex]
const KEYS = [
  [0.0,  0x0a1322, 0x1b2b46, 0x07090e, 0x9fb4ff],
  [4.8,  0x111a2c, 0x23324e, 0x090b10, 0x9fb4ff],
  [5.7,  0x6a5a6e, 0x5a6c90, 0x2a221c, 0xff9a5a],
  [6.4,  0xe2a885, 0x9db7d8, 0x4a3a2a, 0xffb27a],
  [7.6,  0xa8c6e0, 0xa2c4ea, 0x5a5440, 0xfff0dc],
  [12.0, 0x96bde2, 0x9cc2ee, 0x5f5a44, 0xffffff],
  [16.8, 0xb0c8de, 0xa8c8e8, 0x5c5240, 0xfff2de],
  [18.0, 0xeb9d68, 0x9aa8c8, 0x4a3226, 0xff9a54],
  [18.8, 0x6a4a5e, 0x4e5476, 0x1e1418, 0xff7a40],
  [19.6, 0x16192c, 0x24304a, 0x08090e, 0x9fb4ff],
  [24.0, 0x0a1322, 0x1b2b46, 0x07090e, 0x9fb4ff],
];

const _c1 = new THREE.Color(), _c2 = new THREE.Color();
function sampleKeys(hour, idx, out) {
  for (let i = 0; i < KEYS.length - 1; i++) {
    const a = KEYS[i], b = KEYS[i + 1];
    if (hour >= a[0] && hour <= b[0]) {
      const t = (hour - a[0]) / (b[0] - a[0]);
      _c1.setHex(a[idx]); _c2.setHex(b[idx]);
      return out.copy(_c1).lerp(_c2, t);
    }
  }
  return out.setHex(KEYS[0][idx]);
}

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
    this.horizonColor = new THREE.Color();
    this.zenithColor = new THREE.Color();
    this.fogColor = new THREE.Color();
    this.sunColor = new THREE.Color();

    // --- sky dome
    this.sky = new Sky();
    this.sky.scale.setScalar(9000);
    this.sky.material.depthWrite = false;
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    scene.add(this.sky);
    // the stock Sky shader is tuned for exposure ~0.5; scale it so the horizon and the sun halo don't burn out at our exposure
    // and melt the dome into the fog colour at and below the horizon, so sea and sky meet without a band
    this.sky.material.uniforms.uSkyGain = { value: 0.6 };
    this.sky.material.uniforms.uFogCol = { value: new THREE.Color() };
    this.sky.material.fragmentShader = this.sky.material.fragmentShader
      .replace('void main() {', 'uniform float uSkyGain; uniform vec3 uFogCol;\nvoid main() {')
      .replace('gl_FragColor = vec4( retColor, 1.0 );', 'retColor = mix(retColor * uSkyGain, uFogCol, 1.0 - smoothstep(-0.03, 0.06, direction.y));\n\t\t\tgl_FragColor = vec4( retColor, 1.0 );');
    const u = this.sky.material.uniforms;
    u.turbidity.value = 4.5; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.0035; u.mieDirectionalG.value = 0.88;

    // env-map scene (separate sky instance sharing uniforms)
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(50);
    this.envSky.material.uniforms = this.sky.material.uniforms;
    this.envScene.add(this.envSky);
    this.envAmbient = new THREE.Mesh(new THREE.SphereGeometry(40, 16, 8), new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: 0x000000, transparent: true, opacity: 0 }));
    this.envScene.add(this.envAmbient);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.lastEnvSun = new THREE.Vector3(0, -1, 0);
    this.lastEnvStorm = -1;

    // --- clouds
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
      uFogColor: { value: new THREE.Color() },
      uWind: { value: new THREE.Vector2(6, 2) },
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
      fragmentShader: /* glsl */`
        uniform sampler2D uNoise; uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunColor;
        uniform vec3 uCloudLit; uniform vec3 uCloudShade; uniform float uCover; uniform float uDark; uniform float uFlash;
        uniform vec3 uFogColor; uniform vec2 uWind;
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
          float horizon = smoothstep(0.0, 0.18, d.y);
          dens *= horizon;
          if (dens < 0.003) discard;
          // light: sample density toward the sun for self-shadowing
          float toward = fbm((p + uSunDir.xz * 0.35) * 0.11);
          float shadow = smoothstep(cov - 0.1, cov + 0.5, toward);
          float silver = pow(max(dot(d, uSunDir), 0.0), 8.0) * (1.0 - dens) * 1.6;
          vec3 col = mix(uCloudLit, uCloudShade, clamp(shadow * 0.9 + dens * 0.35, 0.0, 1.0));
          col += uSunColor * silver;
          col = mix(col, col * 0.25, uDark);
          col += vec3(0.75, 0.8, 1.0) * uFlash * (0.4 + dens);
          // fade into horizon haze
          col = mix(uFogColor, col, smoothstep(0.0, 0.35, d.y));
          gl_FragColor = vec4(col, clamp(dens * 1.15, 0.0, 1.0));
          #include <colorspace_fragment>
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
    const moonTex = makeMoonTexture();
    this.moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, transparent: true, depthWrite: false, fog: false, opacity: 0 }));
    this.moon.scale.setScalar(150);
    this.moon.renderOrder = -8;
    scene.add(this.moon);
    // sun glow sprite (helps bloom read the sun disc)
    this.sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeSoftSprite(128, 0.08), color: 0xfff1d0, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    this.sunGlow.scale.setScalar(260);
    this.sunGlow.renderOrder = -7;
    scene.add(this.sunGlow);

    // --- lights
    this.sun = new THREE.DirectionalLight(0xffffff, 3.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.setShadowExtent(95);
    scene.add(this.sun);
    scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xa2c6ee, 0x5f5a44, 0.9);
    scene.add(this.hemi);
    this.flashLight = new THREE.DirectionalLight(0xcfd8ff, 0);
    this.flashLight.position.set(200, 600, -100);
    scene.add(this.flashLight);

    scene.fog = new THREE.FogExp2(0xaecde8, 0.0004);
    this.baseFogDensity = 0.00042;
    this.envTimer = 0;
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
  flash(intensity = 1) { this.lightning = Math.max(this.lightning, intensity); }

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

    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(this.sunDir).multiplyScalar(1000);
    u.turbidity.value = lerp(4.5, 18, W.storm) + W.overcast * 6;
    u.uSkyGain.value = lerp(0.6, 0.9, Math.max(W.storm, W.overcast));
    u.rayleigh.value = lerp(1.6, 0.4, Math.max(W.storm, W.overcast * 0.7)) * lerp(1, 2.2, 1 - smoothstep(0.0, 0.3, this.sunDir.y));
    u.mieCoefficient.value = lerp(0.0035, 0.02, W.storm);

    // --- palette
    sampleKeys(hour, 1, this.fogColor);
    sampleKeys(hour, 2, this.hemi.color);
    sampleKeys(hour, 3, this.hemi.groundColor);
    sampleKeys(hour, 4, this.sunColor);
    const stormGrey = _c1.setRGB(0.15, 0.17, 0.2).multiplyScalar(0.2 + 0.8 * sunUp);
    const gloom = Math.max(W.storm, W.overcast * 0.6);
    this.fogColor.lerp(stormGrey, gloom);
    this.hemi.color.lerp(stormGrey, gloom * 0.7);
    this.horizonColor.copy(this.fogColor);
    this.zenithColor.copy(this.hemi.color).multiplyScalar(0.75);

    // --- lights
    const sunI = 3.1 * sunUp * (1 - 0.82 * gloom);
    const moonI = 0.32 * moonUp * (1 - 0.7 * gloom);
    const useMoon = sunUp < 0.05;
    const lightDir = useMoon ? this.moonDir : this.sunDir;
    this.sun.color.copy(useMoon ? _c2.setHex(0x9fb4ff) : this.sunColor);
    this.sun.intensity = useMoon ? moonI : sunI;
    this.hemi.intensity = lerp(0.16, 1.05, sunUp) * (1 - 0.35 * gloom) + 0.08;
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
    this.flashLight.intensity = fl * 6;
    this.hemi.intensity += fl * 2.5;

    // --- fog
    const fogD = this.baseFogDensity * (1 + 3 * W.storm + 1.5 * W.rain + 1.2 * W.overcast) * (sunUp < 0.2 ? 1.25 : 1);
    this.scene.fog.density = fogD;
    this.scene.fog.color.copy(this.fogColor).lerp(_c2.setRGB(0.7, 0.75, 0.85), fl * 0.5);
    this.sky.material.uniforms.uFogCol.value.copy(this.scene.fog.color);

    // --- clouds
    const cu = this.cloudUniforms;
    cu.uTime.value = time;
    cu.uCover.value = clamp(W.cloudCover + W.storm * 0.6 + W.overcast * 0.5, 0, 0.98);
    cu.uSunColor.value.copy(this.sunColor).multiplyScalar(sunUp);
    cu.uCloudLit.value.copy(this.sunColor).multiplyScalar(0.25 + 0.85 * sunUp).lerp(this.hemi.color, 0.25);
    if (useMoon) cu.uCloudLit.value.setRGB(0.12, 0.14, 0.2);
    cu.uCloudShade.value.copy(this.hemi.color).multiplyScalar(0.55 + 0.2 * sunUp);
    cu.uDark.value = Math.max(W.storm * 0.75, W.overcast * 0.35);
    cu.uFlash.value = fl;
    cu.uFogColor.value.copy(this.scene.fog.color);
    cu.uSunDir.value = this.sunDir;

    // --- stars / moon / sun glow
    this.starMat.opacity = (1 - smoothstep(-0.12, 0.05, this.sunDir.y)) * (1 - cu.uCover.value * 0.9);
    this.moon.material.opacity = moonUp * (1 - gloom * 0.9);
    const cam = focus || { x: 0, y: 0, z: 0 };
    this.moon.position.set(cam.x + this.moonDir.x * 3000, cam.y + this.moonDir.y * 3000, cam.z + this.moonDir.z * 3000);
    this.sunGlow.position.set(cam.x + this.sunDir.x * 3000, cam.y + this.sunDir.y * 3000, cam.z + this.sunDir.z * 3000);
    this.sunGlow.material.opacity = sunUp * (1 - gloom) * 0.3;
    this.stars.position.set(cam.x, 0, cam.z);
    this.sky.position.set(cam.x, cam.y, cam.z);
    this.clouds.position.set(cam.x, cam.y, cam.z);

    // --- environment map (re-baked when the sun moves noticeably)
    this.envTimer -= dt;
    if (this.envTimer <= 0 && (this.lastEnvSun.angleTo(this.sunDir) > 0.035 || Math.abs(this.lastEnvStorm - gloom) > 0.08 || !this.envRT)) {
      this.envTimer = 0.5;
      this.lastEnvSun.copy(this.sunDir); this.lastEnvStorm = gloom;
      // keep some fill on the plane and characters in a night storm even though the fog itself is near black
      this.envAmbient.material.color.copy(this.fogColor).multiplyScalar(1 + 1.6 * gloom * (1 - sunUp));
      this.envAmbient.material.opacity = gloom * 0.8 + (1 - sunUp) * 0.6;
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
      if (this.envRT) this.envRT.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
    }
    this.scene.environmentIntensity = lerp(0.12, 1.0, sunUp) * (1 - 0.5 * gloom);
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
