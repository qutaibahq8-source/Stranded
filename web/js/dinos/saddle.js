// Saddles cut to the animal. Rays from inside the trunk measure the body all the way round, so the blanket, the leather
// pad and the girth straps lie on the back of each species without a hand-made model for every one of them.
import * as THREE from 'three';
import { cloneSkinned } from '../assets.js';
import { photo } from '../world/surfaces.js';

const cache = new Map();
const NZ = 15, NA = 40, TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// radius of the trunk by angle (0 = up, positive = left) and by z, in the pose of the model file
function measure(kind, chest, z0, z1) {
  const m = cloneSkinned('dino/' + kind, false); m.updateMatrixWorld(true);
  const tris = [], v = new THREE.Vector3();
  m.traverse((o) => {
    if (!o.isMesh || !/skin/.test(o.material.name) || /_lod/.test(o.name)) return;
    const n = o.geometry.attributes.position.count, P = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); v.toArray(P, i * 3); }
    const ix = o.geometry.index.array;
    for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, lo = Math.min(P[a + 2], P[b + 2], P[c + 2]), hi = Math.max(P[a + 2], P[b + 2], P[c + 2]); if (hi < z0 - .02 || lo > z1 + .02) continue; tris.push([P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2], lo, hi]); }
  });
  const g = new Float32Array(NZ * NA);
  for (let j = 0; j < NZ; j++) {
    const z = z0 + (z1 - z0) * j / (NZ - 1), near = tris.filter((t) => t[9] <= z && t[10] >= z);
    for (let i = 0; i < NA; i++) {
      const a = i / NA * TAU, dx = Math.sin(a), dy = Math.cos(a); let best = 1e9;
      for (const t of near) {       // ray (0, chest.y, z) + r (dx, dy, 0)
        const e1x = t[3] - t[0], e1y = t[4] - t[1], e1z = t[5] - t[2], e2x = t[6] - t[0], e2y = t[7] - t[1], e2z = t[8] - t[2];
        const px = dy * e2z, py = -dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-9) continue;
        const f = 1 / det, sx = -t[0], sy = chest.y - t[1], sz = z - t[2], u = f * (sx * px + sy * py + sz * pz); if (u < -1e-4 || u > 1.0001) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, w = f * (dx * qx + dy * qy); if (w < -1e-4 || u + w > 1.0001) continue;
        const r = f * (e2x * qx + e2y * qy + e2z * qz); if (r > .04 && r < best) best = r;
      }
      g[j * NA + i] = best;
    }
  }
  // fill the odd miss, then smooth: leather does not follow every fold
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NA; i++) if (g[j * NA + i] > 1e8) { for (let k = 1; k < NA; k++) { const r = g[j * NA + (i + k) % NA]; if (r < 1e8) { g[j * NA + i] = r; break; } } }
  for (let p = 0; p < 3; p++) { const s = g.slice(); for (let j = 0; j < NZ; j++) for (let i = 0; i < NA; i++) { const q = (jj, ii) => s[clamp(jj, 0, NZ - 1) * NA + (ii + NA) % NA]; g[j * NA + i] = Math.max(s[j * NA + i], (q(j, i) * 2 + q(j, i - 1) + q(j, i + 1) + q(j - 1, i) + q(j + 1, i)) / 6); } }
  return (a, z) => { const u = ((a / TAU % 1) + 1) % 1 * NA, w = clamp((z - z0) / (z1 - z0), 0, 1) * (NZ - 1), i = Math.floor(u), j = Math.min(NZ - 2, Math.floor(w)), f = u - i, h = w - j, q = (jj, ii) => g[jj * NA + ii % NA]; return (q(j, i) * (1 - f) + q(j, i + 1) * f) * (1 - h) + (q(j + 1, i) * (1 - f) + q(j + 1, i + 1) * f) * h; };
}

// a sheet of cloth or leather on the body: rows along z, half width (radians) given by edge(u), `off` metres off the skin, turned-in rim
function sheet(R, cy, z0, z1, edge, off, { nz = 16, na = 26, ring = false, puff = 0 } = {}) {
  const pos = [], uv = [], ix = [], rim = ring ? 0 : 1, N = na + 1 + rim * 2, M = nz + 1 + 2;
  for (let j = 0; j < M; j++) {
    const jj = clamp(j - 1, 0, nz), u = jj / nz * 2 - 1, z = z0 + (z1 - z0) * jj / nz, E = ring ? Math.PI : edge(u), endz = j === 0 || j === M - 1;
    for (let i = 0; i < N; i++) {
      const ii = clamp(i - rim, 0, na), a = (ii / na * 2 - 1) * E, side = !ring && (i === 0 || i === N - 1), r0 = R(a, z);
      const r = r0 + (endz || side ? -.012 : off + puff * (1 - Math.pow(Math.abs(u), 4)) * (1 - Math.pow(Math.abs(a / E), 4)));
      pos.push(Math.sin(a) * r, cy + Math.cos(a) * r, z); uv.push(a * r0, z);
    }
  }
  for (let j = 0; j < M - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i, b = a + 1, c = a + N, d = c + 1; ix.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
function roll(pts, r0, r1, n = 22) { const c = new THREE.CatmullRomCurve3(pts), g = new THREE.TubeGeometry(c, n, 1, 10), p = g.attributes.position, q = new THREE.Vector3(), o = new THREE.Vector3(); for (let i = 0; i <= n; i++) { const t = i / n; c.getPointAt(t, o); const r = r0 + (r1 - r0) * Math.sin(Math.PI * t); for (let k = 0; k <= 10; k++) { const id = i * 11 + k; q.fromBufferAttribute(p, id).sub(o).multiplyScalar(r * (t < .001 || t > .999 ? .2 : 1)).add(o); p.setXYZ(id, q.x, q.y, q.z); } } const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 1.2, u.getY(i) * .5); g.computeVertexNormals(); return g; }

let mats = null;
function materials() {
  if (mats) return mats;
  const m = (x) => { x.userData.shared = true; return x; };
  mats = {
    cloth: m(photo('burlap', { color: 0x9a4a32, scale: .8, rough: 1, normal: 1.1 })), cloth2: m(photo('burlap', { color: 0xc9a868, scale: .8 })),
    leather: m(photo('canvas', { color: 0x6b4327, scale: 1.1, rough: .82, normal: .55 })), dark: m(photo('canvas', { color: 0x4a2f1b, scale: .7, rough: .86, normal: .5 })),
    canvas: m(photo('canvas', { color: 0x8f8a6a, scale: .8 })), wood: m(photo('wood', { color: 0xb08d66, scale: .6 })), iron: m(new THREE.MeshStandardMaterial({ color: 0x8d8a84, metalness: .9, roughness: .42 })),
  };
  for (const k of ['cloth', 'cloth2', 'leather', 'dark', 'canvas']) mats[k].side = THREE.DoubleSide;
  return mats;
}

// returns { group (add it to the chest joint), seat (where the rider's hips go), half (half width of the back under the thighs) }
export function makeSaddle(d) {
  const kind = d.kind, rest = d.rig.rest, ride = d.sp.ride; if (!ride) return null;
  let T = cache.get(kind);
  if (!T) {
    const c = rest.chest, zs = c.z + ride.seat[1], M = materials();
    const probe = measure(kind, c, zs - .9, zs + .9), r0 = probe(0, zs), big = clamp(probe(Math.PI / 2, zs), .16, 1.6);
    const L = clamp(.30 + big * .42, .36, .95);                                    // half length of the pad
    const arc = (w) => clamp(w / Math.max(.2, (r0 + big) / 2), .5, 1.75), flap = arc(.30 + big * .72), R = probe, cy = c.y, parts = [];
    const add = (g, m) => parts.push([g, m]);
    add(sheet(R, cy, zs - L * 1.18, zs + L * .95, (u) => flap * 1.16 * (1 - .10 * u * u), .014, { nz: 18, na: 30 }), M.cloth);
    add(sheet(R, cy, zs - L * 1.26, zs - L * 1.10, () => flap * 1.17, .018, { nz: 3, na: 30 }), M.cloth2);           // woven border
    add(sheet(R, cy, zs - L * .92, zs + L * .78, (u) => flap * (1.0 - .38 * u * u), .034, { nz: 18, na: 28 }), M.leather);
    // on a broad back the rider sits on a raised, leather-covered bolster with a footboard on either side
    const high = r0 > .45 ? .30 : 0, top0 = cy + R(0, zs);
    if (high) {
      const g = new THREE.BoxGeometry(.36, high + .16, .74, 10, 8, 14), p = g.attributes.position, q = new THREE.Vector3(), H = (high + .16) / 2;
      for (let i = 0; i < p.count; i++) { q.fromBufferAttribute(p, i); const e = Math.pow(Math.pow(Math.abs(q.x / .18), 5) + Math.pow(Math.abs(q.y / H), 5) + Math.pow(Math.abs(q.z / .37), 5), .2), t = (q.y + H) / (2 * H); q.multiplyScalar(1 / Math.max(.6, e)); q.x *= 1.35 - .42 * t; q.y += t * .05 * Math.pow(q.z / .34, 2); p.setXYZ(i, q.x, q.y, q.z); }
      g.computeVertexNormals(); g.translate(0, top0 + high - H + .02, zs); add(g, M.leather);
      for (const z of [-.20, .20]) { const b = new THREE.TorusGeometry(1, .03, 6, 26, Math.PI); b.scale(.205, high + .035, 1); b.scale(1, 1, .9); b.translate(0, top0 + .012, zs + z); add(b, M.dark); }
      for (const s of [-1, 1]) { const x = s * .30, z = zs + .42, a = Math.atan2(x, r0), y = cy + R(a, z) * Math.cos(a) + .065, t = new THREE.BoxGeometry(.17, .030, .34); t.rotateZ(-a * .6); t.rotateX(-.10); t.translate(x, y, z); add(t, M.wood); for (const k of [-.11, .11]) { const c2 = new THREE.BoxGeometry(.045, .07, .05); c2.translate(x, y - .045, z + k); add(c2, M.wood); } }
    } else add(sheet(R, cy, zs - L * .50, zs + L * .48, (u) => Math.min(.62, .24 / r0) * (1 - .25 * u * u), .048, { puff: .035, nz: 12, na: 14 }), M.dark);
    // cantle behind the rider, pommel in front
    const arch = high ? (z, w, h, n = 9) => { const p = []; for (let i = 0; i < n; i++) { const t = i / (n - 1) * 2 - 1; p.push(new THREE.Vector3(t * w * .72, top0 + high + .01 + h * 1.3 * (1 - t * t), z)); } return p; } : (z, w, h, n = 9) => { const p = []; for (let i = 0; i < n; i++) { const t = i / (n - 1) * 2 - 1, a = t * Math.min(1.1, w / r0), r = R(a, z) + .05 + h * (1 - t * t); p.push(new THREE.Vector3(Math.sin(a) * r, cy + Math.cos(a) * r, z)); } return p; };
    add(roll(arch(zs - .31, .27, .075), .028, .050), M.leather); add(roll(arch(zs + .29, .20, .05), .022, .036), M.leather);
    { const g = new THREE.CylinderGeometry(.030, .024, .11, 12); const yp = high ? top0 + high + .02 : cy + R(0, zs + .30); g.translate(0, yp + .13, zs + .31); add(g, M.wood); const k = new THREE.SphereGeometry(.040, 14, 10); k.scale(1, .62, 1); k.translate(0, yp + .19, zs + .31); add(k, M.leather); }
    // girth straps right round the body, with an iron buckle
    for (const z of [zs - L * .55, zs + L * .42]) { add(sheet(R, cy, z - .032, z + .032, null, .018, { ring: true, nz: 2, na: 56 }), M.dark); for (const s of [-1, 1]) { const a = s * (flap + .18), r = R(a, z) + .026, g = new THREE.TorusGeometry(.040, .0075, 6, 4); g.rotateZ(Math.PI / 4); g.rotateX(-Math.PI / 2); g.rotateZ(-a); g.translate(Math.sin(a) * r, cy + Math.cos(a) * r, z); add(g, M.iron); } }
    // stirrups
    if (!high) for (const s of [-1, 1]) {
      const a0 = s * .30 / r0, a1 = s * flap * .98, top = R(a1, zs + .10) + .045, x = Math.sin(a1) * top, y = cy + Math.cos(a1) * top, len = Math.max(.12, .62 - (flap * (r0 + big) / 2));
      const p = []; for (let i = 0; i <= 6; i++) { const a = a0 + (a1 - a0) * i / 6, r = R(a, zs + .10) + .044; p.push(new THREE.Vector3(Math.sin(a) * r, cy + Math.cos(a) * r, zs + .10)); } p.push(new THREE.Vector3(x + s * .015, y - len, zs + .12));
      add(roll(p, .011, .012, 26), M.dark); const g = new THREE.TorusGeometry(.070, .010, 7, 18, Math.PI * 1.25); g.rotateZ(-Math.PI * .125); g.rotateY(Math.PI / 2); g.translate(x + s * .02, y - len - .075, zs + .12); add(g, M.iron); const t = new THREE.BoxGeometry(.11, .020, .13); t.translate(x + s * .02, y - len - .13, zs + .12); add(t, M.wood);
    }
    // bedroll behind the seat; the heavy animals also carry saddlebags
    { const zb = zs - .31 - .13, w = Math.min(.36, big * .9), yb = cy + R(0, zb) + .10 + high * .25, g = new THREE.CylinderGeometry(.085, .085, w * 2, 18, 6); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 - .10 * Math.pow(Math.sin(p.getY(i) * 26), 2); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } g.computeVertexNormals(); g.rotateZ(Math.PI / 2); g.translate(0, yb, zb); add(g, M.canvas); for (const s of [-1, 1]) { const b = new THREE.TorusGeometry(.090, .010, 6, 20); b.rotateY(Math.PI / 2); b.translate(s * w * .55, yb, zb); add(b, M.dark); } }
    if (big > .42) for (const s of [-1, 1]) { const a = s * flap * .86, z = zs - L * .80, r = R(a, z) + .11, g = new THREE.BoxGeometry(.20, .36, .34, 5, 6, 6), p = g.attributes.position, q = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { q.fromBufferAttribute(p, i); const e = Math.pow(Math.pow(Math.abs(q.x / .10), 4) + Math.pow(Math.abs(q.y / .18), 4) + Math.pow(Math.abs(q.z / .17), 4), .25); q.multiplyScalar(1 / Math.max(.55, e) * (.95 - q.y * .35)); p.setXYZ(i, q.x, q.y, q.z); } g.computeVertexNormals(); g.rotateZ(-a * .55); g.translate(Math.sin(a) * r, cy + Math.cos(a) * r, z); add(g, M.canvas); const f = new THREE.BoxGeometry(.17, .022, .27, 4, 1, 4); f.translate(0, .145, 0); f.rotateZ(-a * .55); f.translate(Math.sin(a) * (r + .005), cy + Math.cos(a) * (r + .005), z); add(f, M.leather); }
    for (const [g] of parts) g.translate(-c.x, -c.y, -c.z);
    T = { parts, high, seat: new THREE.Vector3(0, r0 + .085 + high, ride.seat[1]), half: high ? .17 : Math.sin(Math.min(1.35, .34 / r0)) * (R(Math.min(1.35, .34 / r0), zs + .1) + .04) };
    cache.set(kind, T);
  }
  const group = new THREE.Group(); group.name = 'saddle';
  for (const [g, m] of T.parts) { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.userData.shared = true; group.add(o); }
  const seat = new THREE.Object3D(); seat.position.copy(T.seat); group.add(seat);
  return { group, seat, half: T.half, high: T.high };
}
