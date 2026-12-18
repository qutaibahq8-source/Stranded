// Contact-sheet viewer for web/assets/cc0 (and any GLB folder with an INDEX.json).
// Every asset is rendered into its own grid cell with an auto-framed camera, sun + room environment,
// ACES tone mapping and sRGB output. A translucent disc marks y = 0 (the ground line / pivot).
// URL params: base=/assets/cc0/  f=prefix1,prefix2  cat=rock,cliff  lod=1  cols=8  cell=260  bg=7a8590
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const q = new URLSearchParams(location.search);
const base = q.get('base') || 'assets/cc0/';
const cols = +q.get('cols') || 8;
const cell = +q.get('cell') || 260;
const status = document.getElementById('status');

async function main() {
  const index = await (await fetch(base + 'INDEX.json')).json();
  let names = Object.keys(index.assets);
  if (q.get('f')) { const pf = q.get('f').split(','); names = names.filter((n) => pf.some((p) => n.startsWith(p))); }
  if (q.get('cat')) { const cs = q.get('cat').split(','); names = names.filter((n) => cs.includes(index.assets[n].category)); }
  const order = ['cliff', 'rock', 'deadwood', 'plant', 'prop'];
  names.sort((a, b) => order.indexOf(index.assets[a].category) - order.indexOf(index.assets[b].category) || a.localeCompare(b));
  const lod = q.get('lod') === '1';
  const rows = Math.ceil(names.length / cols);
  const W = cols * cell, H = rows * cell;

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setScissorTest(true);
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x6b5a45, 0.35));
  const bg = new THREE.Color('#' + (q.get('bg') || '7a8590'));
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x7d766c, roughness: 1, transparent: true, opacity: 0.45, depthWrite: false }));
  disc.receiveShadow = true;
  scene.add(disc);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 5000);
  const loader = new GLTFLoader();
  const labels = [];

  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    const info = index.assets[name];
    const file = lod && info.lod1 ? info.lod1 : name;
    status.textContent = `${i + 1}/${names.length} ${file}`;
    let gltf;
    try { gltf = await loader.loadAsync(base + file + '.glb'); } catch (e) { labels.push({ i, name, err: String(e) }); continue; }
    const obj = gltf.scene;
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(obj);
    const box = new THREE.Box3().setFromObject(obj);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const r = Math.max(sphere.radius, 0.01);
    disc.scale.setScalar(Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.6);
    // camera: front (+Z) three-quarter view, slightly above
    const dir = new THREE.Vector3(0.55, 0.42, 1).normalize();
    const dist = r / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2)) * 1.02;
    cam.position.copy(sphere.center).addScaledVector(dir, dist);
    cam.near = dist / 100; cam.far = dist * 10;
    cam.lookAt(sphere.center);
    cam.updateProjectionMatrix();
    sun.position.copy(sphere.center).add(new THREE.Vector3(-0.6, 1.0, 0.7).multiplyScalar(r * 3));
    sun.target.position.copy(sphere.center);
    const sc = sun.shadow.camera;
    sc.left = -r * 1.5; sc.right = r * 1.5; sc.top = r * 1.5; sc.bottom = -r * 1.5; sc.near = r * 0.5; sc.far = r * 6;
    sc.updateProjectionMatrix();
    const cx = (i % cols) * cell, cy = H - (Math.floor(i / cols) + 1) * cell;
    renderer.setViewport(cx, cy, cell, cell);
    renderer.setScissor(cx, cy, cell, cell);
    renderer.setClearColor(bg);
    renderer.render(scene, cam);
    scene.remove(obj);
    obj.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); for (const m of [].concat(o.material)) { for (const k in m) if (m[k]?.isTexture) m[k].dispose(); m.dispose(); } } });
    let tris = 0; gltf.scene.traverse((o) => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
    labels.push({ i, name: file, tris, kb: Math.round((lod ? info.lod1Bytes : info.bytes) / 1024), bbox: info.bbox, cat: info.category, dark: info.dark, alpha: info.alpha });
  }

  // compose labels on a 2D canvas
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const g = out.getContext('2d');
  g.drawImage(renderer.domElement, 0, 0);
  g.font = '12px sans-serif';
  for (const l of labels) {
    const x = (l.i % cols) * cell, y = Math.floor(l.i / cols) * cell;
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(x, y, cell, l.err ? 40 : 32);
    g.fillStyle = '#fff';
    g.fillText(l.name, x + 4, y + 13);
    if (l.err) { g.fillStyle = '#f66'; g.fillText(l.err.slice(0, 40), x + 4, y + 30); continue; }
    g.fillStyle = '#ddd';
    g.fillText(`${l.cat} ${l.tris} tris ${l.kb} KB${l.dark ? ' dark' : ''}${l.alpha ? ' mask' : ''}`, x + 4, y + 27);
    g.fillText(`${l.bbox.map((v) => (v >= 10 ? v.toFixed(0) : v.toFixed(2))).join(' x ')} m`, x + 4, y + cell - 6);
  }
  renderer.domElement.remove();
  document.body.appendChild(out);
  status.remove();
  document.title = 'done';
}
main().catch((e) => { status.textContent = 'ERROR ' + e; document.title = 'error'; console.error(e); });
