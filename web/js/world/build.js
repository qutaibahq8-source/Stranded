// Geometry helpers for everything built from code (outposts.js, props.js): boxes, posts, struts, walls and roofs with
// UVs in metres, and bake(), which merges a finished group so each building costs a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boxMetres } from './materials.js';
import { wrapUVs } from './surfaces.js';
import { mulberry32 } from '../util/noise.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();

// ------------------------------------------------------------------ geometry helpers
export function box(parent, w, h, d, mat, x, y, z, ry = 0, rx = 0, rz = 0, uv = 1) {
  const m = new THREE.Mesh(boxMetres(w, h, d, uv), mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz, 'YXZ');
  parent.add(m);
  return m;
}
// cylinder with UVs in metres (u around the circumference, v along the length)
export function cylGeo(r0, r1, h, seg = 10, open = false) {
  const g = new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
  const uv = g.attributes.uv, circ = Math.PI * (r0 + r1);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circ, uv.getY(i) * h);
  return g;
}
export function cyl(parent, r0, r1, h, mat, x, y, z, seg = 10, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(cylGeo(r0, r1, h, seg), mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz, 'YXZ');
  parent.add(m);
  return m;
}
// a round member between two points (legs, braces, booms)
export function strut(parent, a, b, r, mat, seg = 6) {
  _d.subVectors(b, a);
  const len = _d.length();
  const m = new THREE.Mesh(cylGeo(r, r, len, seg), mat);
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(_up, _d.normalize());
  parent.add(m);
  return m;
}
// matrix for a unit cylinder (radius 1, height 1) stretched between two points
export function strutMatrix(a, b, r) {
  _d.subVectors(b, a);
  const len = _d.length();
  _q.setFromUnitVectors(_up, _d.clone().normalize());
  _p.addVectors(a, b).multiplyScalar(0.5);
  return new THREE.Matrix4().compose(_p, _q, _s.set(r, len, r));
}
// A wall along local X from x0 to x1 at depth z, standing on y0, with openings { c, w, h, sill }.
export function wall(parent, mat, x0, x1, z, y0, H, t, openings = []) {
  const ops = openings.slice().sort((a, b) => a.c - b.c);
  let x = x0;
  for (const o of ops) {
    const a = o.c - o.w / 2, b = o.c + o.w / 2;
    if (a > x + 0.01) box(parent, a - x, H, t, mat, (x + a) / 2, y0 + H / 2, z);
    if (o.sill > 0.01) box(parent, o.w, o.sill, t, mat, o.c, y0 + o.sill / 2, z);
    const top = H - o.sill - o.h;
    if (top > 0.01) box(parent, o.w, top, t, mat, o.c, y0 + H - top / 2, z);
    x = b;
  }
  if (x1 > x + 0.01) box(parent, x1 - x, H, t, mat, (x + x1) / 2, y0 + H / 2, z);
}
// the same wall turned to run along local Z (at x)
export function wallZ(parent, mat, z0, z1, x, y0, H, t, openings = []) {
  const g = new THREE.Group();
  g.rotation.y = -Math.PI / 2;
  g.position.x = x;
  wall(g, mat, z0, z1, 0, y0, H, t, openings);
  parent.add(g);
  return g;
}
// Square pyramid ("hip") roof over w x d, apex height h. UVs in metres: u along the eave, v up the slope.
export function hipRoof(w, d, h, overhang = 0) {
  const cone = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true);
  cone.rotateY(Math.PI / 4);
  cone.scale(w + overhang * 2, h, d + overhang * 2);
  const g = cone.toNonIndexed(); g.computeVertexNormals();
  const P = g.attributes.position, N = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < P.count; i++) {
    const nx = N.getX(i), nz = N.getZ(i), l = Math.hypot(nx, nz) || 1, ex = -nz / l, ez = nx / l;
    uv.setXY(i, P.getX(i) * ex + P.getZ(i) * ez, (P.getY(i) + h / 2) / Math.max(0.2, l));
  }
  return g;
}
export function instanced(parent, geo, mat, mats, colors) {
  const im = new THREE.InstancedMesh(geo, mat, mats.length);
  mats.forEach((m, i) => im.setMatrixAt(i, m));
  if (colors) { const c = new THREE.Color(); colors.forEach((v, i) => im.setColorAt(i, c.set(v))); }
  im.userData.noCollide = true;
  im.computeBoundingSphere();
  parent.add(im);
  return im;
}

// Merge the plain meshes of a built group by material (keeps InstancedMeshes and anything marked keep).
export function bake(group) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map();
  const drop = [];
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.keep || o === group) return;
    const key = o.material.uuid + (o.userData.noCollide ? ':n' : '');
    let b = buckets.get(key);
    if (!b) { b = { mat: o.material, noCollide: !!o.userData.noCollide, geos: [] }; buckets.set(key, b); }
    const wrap = o.material.userData.wrap;               // photographed timber: grain along each piece, a shade per piece
    let g = o.geometry.clone();
    if (wrap) { if (o.geometry.attributes.color) g.deleteAttribute('color'); g = wrapUVs(g, { vary: o.material.userData.vary ?? 0.25 }); }
    g.applyMatrix4(_m.multiplyMatrices(inv, o.matrixWorld));
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', ...(wrap || o.material.vertexColors ? ['color'] : [])].includes(n)) g.deleteAttribute(n);
    b.geos.push(g);
    drop.push(o);
  });
  for (const o of drop) o.parent.remove(o);
  for (const b of buckets.values()) {
    const idx = b.geos.filter((g) => g.index), non = b.geos.filter((g) => !g.index);
    for (const list of [idx, non]) {
      if (!list.length) continue;
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (!geo) continue;
      const m = new THREE.Mesh(geo, b.mat);
      m.userData.noCollide = b.noCollide;
      group.add(m);
    }
  }
  return group;
}

// Text painted on a transparent canvas (ship names, signs)
export function textPlane(text, w, h, { color = '#e8e2d0', font = 'bold 64px Georgia, serif', px = 512 } = {}) {
  const c = document.createElement('canvas');
  c.width = px; c.height = Math.round(px * h / w);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color; ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, c.height / 2);
  // weather it: knock pixels out so the paint looks flaked
  const img = ctx.getImageData(0, 0, c.width, c.height), rnd = mulberry32(text.length * 77);
  for (let i = 3; i < img.data.length; i += 4) if (rnd() < 0.22) img.data[i] *= 0.3;
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.userData.noCollide = true; mesh.userData.keep = true;
  return mesh;
}

