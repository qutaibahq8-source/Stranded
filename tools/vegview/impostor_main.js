// Impostor baker page: renders web/assets/veg/<item>.glb from N directions around +Y (orthographic) into an albedo atlas
// (sRGB, alpha cut-out, canopy occlusion from COLOR_0.a baked in) and a normal atlas (frame space: x right, y up,
// z toward the viewer, encoded n*0.5+0.5). One row per item, one column per view.
// URL: impostor.html?items=a,b,c&frame=256&views=8      -> window.__result = { albedo, normal, meta } (PNG data URLs)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const Q = new URLSearchParams(location.search);
const items = (Q.get('items') || 'palm_tall').split(',');
const FR = +(Q.get('frame') || 256), VIEWS = +(Q.get('views') || 8), SS = 2;

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(FR * SS, FR * SS);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
document.body.appendChild(renderer.domElement);

const VS = /* glsl */`
attribute vec4 color;
varying vec2 vUv; varying vec3 vN; varying float vAO;
void main() {
  vUv = uv; vAO = color.a;
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FS = /* glsl */`
uniform sampler2D map; uniform float useMap; uniform vec3 tint; uniform float mode; uniform float cutoff;
varying vec2 vUv; varying vec3 vN; varying float vAO;
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec4 t = useMap > 0.5 ? texture2D(map, vUv) : vec4(1.0);
  if (t.a < cutoff) discard;
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  if (n.z < 0.0) n = normalize(vec3(n.xy, 0.15));
  if (mode < 0.5) gl_FragColor = vec4(toSRGB(clamp(t.rgb * tint * vAO, 0.0, 1.0)), 1.0);
  else gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
}`;

function bakeMaterial(src) {
  return new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS, side: THREE.DoubleSide,
    uniforms: {
      map: { value: src.map || null }, useMap: { value: src.map ? 1 : 0 },
      tint: { value: src.color ? src.color.clone() : new THREE.Color(1, 1, 1) },
      mode: { value: 0 }, cutoff: { value: src.alphaTest > 0 ? src.alphaTest : (src.map ? 0.02 : -1) },
    },
  });
}

async function main() {
  const loader = new GLTFLoader();
  const atlasW = FR * VIEWS, atlasH = FR * items.length;
  const mk = () => { const c = document.createElement('canvas'); c.width = atlasW; c.height = atlasH; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; return [c, x]; };
  const [cA, xA] = mk(), [cN, xN] = mk();
  const meta = { frames: VIEWS, frame: FR, atlas: [atlasW, atlasH], items: {} };
  for (let r = 0; r < items.length; r++) {
    const name = items[r];
    const gltf = await loader.loadAsync(`assets/veg/${name}.glb`);
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const mats = [];
    let minY = Infinity, maxY = -Infinity, rad = 0;
    const v = new THREE.Vector3();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const m = bakeMaterial(o.material); mats.push(m); o.material = m;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); rad = Math.max(rad, Math.hypot(v.x, v.z));
      }
    });
    const H = maxY - minY, S = Math.max(H, 2 * rad) * 1.02, cy = minY + H / 2;
    const scene = new THREE.Scene(); scene.add(root);
    const cam = new THREE.OrthographicCamera(-S / 2, S / 2, S / 2, -S / 2, 0.1, 4 * S + 100);
    for (let k = 0; k < VIEWS; k++) {
      const th = (k / VIEWS) * Math.PI * 2;
      cam.position.set(Math.sin(th) * (S + 50), cy, Math.cos(th) * (S + 50));
      cam.lookAt(0, cy, 0);
      for (const [mode, ctx] of [[0, xA], [1, xN]]) {
        for (const m of mats) m.uniforms.mode.value = mode;
        renderer.render(scene, cam);
        ctx.drawImage(renderer.domElement, 0, 0, FR * SS, FR * SS, k * FR, r * FR, FR, FR);
      }
    }
    meta.items[name] = { row: r, size: +S.toFixed(3), centerY: +cy.toFixed(3), minY: +minY.toFixed(3), maxY: +maxY.toFixed(3), radius: +rad.toFixed(3) };
  }
  window.__result = { albedo: cA.toDataURL('image/png'), normal: cN.toDataURL('image/png'), meta };
  window.__ready = true;
}
main().catch((e) => { window.__error = String(e && e.stack || e); window.__ready = true; });
