// Standalone vegetation viewer for web/assets/veg/*.glb (three r160).
// URL params: items=a,b,c  layout=row|grove|single  cam=x,y,z  look=x,y,z  fov=45  sun=elev,az  t=windTime
//             wind=1  lod=1 (use _lod1)  ground=#hex  spacing=12  exposure=1
//             imp=1 (impostors instead of meshes) imp=2 (mesh + impostor side by side, impostor at +spacing/2)
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { patchVegMaterial, vegDepthMaterial, vegUniforms, dedupeTextures } from '../../web/js/world/vegmaterial.js';
import { loadImpostorSet, makeImpostorMesh } from '../../web/js/world/vegimpostor.js';

const Q = new URLSearchParams(location.search);
const num3 = (s, d) => (s ? s.split(',').map(Number) : d);
const W = innerWidth, H = innerHeight;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = +(Q.get('exposure') || 1.0);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(+(Q.get('fov') || 45), W / H, 0.1, 3000);
const [sunEl, sunAz] = num3(Q.get('sun'), [42, 135]);
const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - sunEl), THREE.MathUtils.degToRad(sunAz));

// sky + environment
const sky = new Sky();
sky.scale.setScalar(2000);
const su = sky.material.uniforms;
su.turbidity.value = 3.5; su.rayleigh.value = 1.4; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.8;
su.sunPosition.value.copy(sunDir);
scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const sky2 = new Sky(); sky2.scale.setScalar(1000);
Object.assign(sky2.material.uniforms.sunPosition.value, sunDir);
for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) sky2.material.uniforms[k].value = su[k].value;
envScene.add(sky2);
const groundCol = new THREE.Color(Q.get('ground') || '#7d7350');
const gdisk = new THREE.Mesh(new THREE.CircleGeometry(900, 32), new THREE.MeshBasicMaterial({ color: groundCol.clone().multiplyScalar(0.5) }));
gdisk.rotation.x = -Math.PI / 2; gdisk.position.y = -1; envScene.add(gdisk);
scene.environment = pmrem.fromScene(envScene, 0.02).texture;
renderer.toneMappingExposure *= 0.9;

const sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
sun.position.copy(sunDir).multiplyScalar(80);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x5a5030, 0.25));

const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: groundCol, roughness: 0.97 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);

const loader = new GLTFLoader();
const cache = new Map();
const KIND = (n) => (n.startsWith('palm') ? 'palm' : n.startsWith('tree') ? 'tree' : n.startsWith('banana') ? 'banana'
  : n.startsWith('grass') ? 'grass' : n.startsWith('coconut') || n.includes('dry') ? 'rigid' : 'plant');
async function load(name) {
  if (cache.has(name)) return cache.get(name);
  const p = new Promise((res, rej) => loader.load(`assets/veg/${name}.glb`, (g) => res(g.scene), undefined, rej));
  cache.set(name, p);
  const root = await p;
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    dedupeTextures(o.material);
    patchVegMaterial(o.material, { kind: KIND(name) });
    o.customDepthMaterial = vegDepthMaterial(o.material);
  });
  return root;
}
async function place(name, x, z, rotY = 0, s = 1) {
  const src = await load(name);
  const o = src.clone(true);
  o.position.set(x, 0, z); o.rotation.y = rotY; o.scale.setScalar(s);
  scene.add(o);
  return o;
}

function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

async function main() {
  const lod = Q.get('lod') === '1' ? '_lod1' : '';
  const items = (Q.get('items') || 'palm_tall').split(',').filter(Boolean);
  const layout = Q.get('layout') || 'row';
  let bbox = new THREE.Box3();
  if (layout === 'grove') {
    const r = rng(7);
    const palms = ['palm_tall', 'palm_medium', 'palm_beach_lean', 'palm_tall', 'palm_medium', 'palm_young', 'palm_young'];
    const spots = [[0, 0], [7, -5], [-6, 4], [-12, -9], [13, 6], [4, 7], [-3, -6]];
    for (let i = 0; i < palms.length; i++) await place(palms[i], spots[i][0], spots[i][1], r() * 6.28, 0.9 + r() * 0.2).catch(() => {});
    const under = [['banana_a', 5], ['banana_b', 4], ['alocasia', 8], ['fern', 10], ['tree_tropical_a', 1], ['tree_tropical_b', 1]];
    for (const [n, c] of under) for (let i = 0; i < c; i++) {
      const a = r() * 6.28, d = n.startsWith('tree') ? 22 + r() * 6 : 3 + r() * 13;
      await place(n, Math.cos(a) * d, Math.sin(a) * d - 2, r() * 6.28, 0.8 + r() * 0.4).catch(() => {});
    }
    for (const n of ['grass_clump', 'groundcover_clump']) {
      const src = await load(n).catch(() => null);
      if (!src) continue;
      const cnt = n === 'grass_clump' ? 2600 : 700;
      src.traverse((o) => {
        if (!o.isMesh) return;
        const im = new THREE.InstancedMesh(o.geometry, o.material, cnt);
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
        for (let i = 0; i < cnt; i++) {
          const a = r() * 6.28, d = Math.sqrt(r()) * 24;
          e.set(0, r() * 6.28, 0); q.setFromEuler(e);
          const s = 0.7 + r() * 0.7;
          m.compose(new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d), q, new THREE.Vector3(s, s * (0.8 + r() * 0.5), s));
          im.setMatrixAt(i, m);
        }
        im.castShadow = false; im.receiveShadow = true;
        im.customDepthMaterial = o.customDepthMaterial;
        scene.add(im);
      });
    }
    bbox.setFromCenterAndSize(new THREE.Vector3(0, 6, 0), new THREE.Vector3(40, 14, 40));
  } else {
    const sp = +(Q.get('spacing') || 11);
    const imp = +(Q.get('imp') || 0);
    const sets = {};
    let x = -((items.length - 1) * sp) / 2;
    for (const n of items) {
      const rot = +(Q.get('rot') || 0);
      if (imp !== 1) {
        const o = await place(n + (n.startsWith('palm') || n.startsWith('tree') || n.startsWith('banana') || n === 'alocasia' || n === 'fern' ? lod : ''), x, 0, rot);
        bbox.expandByObject(o);
      }
      if (imp) {
        const sn = n.startsWith('palm') ? 'palm_impostors' : 'tree_impostors';
        sets[sn] ??= await loadImpostorSet('assets/veg/', sn);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x + (imp === 2 ? sp / 2 : 0), 0, 0),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(1, 1, 1));
        const im = makeImpostorMesh(sets[sn], n, [m]);
        if (im) { scene.add(im); bbox.expandByPoint(new THREE.Vector3(x, 15, 0)); bbox.expandByPoint(new THREE.Vector3(x, 0, 0)); }
      }
      x += sp;
    }
  }
  const c = bbox.getCenter(new THREE.Vector3()), size = bbox.getSize(new THREE.Vector3());
  const R = Math.max(size.x, size.y, size.z) * 0.75 + 2;
  sun.target.position.copy(c);
  sun.position.copy(c).addScaledVector(sunDir, 120);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 300 });
  sun.shadow.camera.updateProjectionMatrix();
  const cam = num3(Q.get('cam'), null), look = num3(Q.get('look'), null);
  if (cam) camera.position.set(...cam);
  else camera.position.set(c.x + size.x * 0.1, c.y * 0.6 + 1.6, c.z + Math.max(size.y, size.x) * 1.25 + 6);
  camera.lookAt(look ? new THREE.Vector3(...look) : new THREE.Vector3(c.x, c.y * 0.9, c.z));
  vegUniforms.uTime.value = +(Q.get('t') || 0);
  vegUniforms.uWind.value = +(Q.get('wind') || 1);
  let frames = 0;
  const loop = () => {
    if (Q.get('anim') === '1') vegUniforms.uTime.value = performance.now() / 1000;
    renderer.render(scene, camera);
    if (++frames === 3) window.__ready = true;
    requestAnimationFrame(loop);
  };
  loop();
}
main().catch((e) => { console.error(e); window.__error = String(e); window.__ready = true; });
