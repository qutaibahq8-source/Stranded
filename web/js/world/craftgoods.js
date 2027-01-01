// Hand-made things: tools, loot from animals, metal, medicine, saddles and building kits. Used in the player's hands and on
// the ground. Tools lie along +z with the grip near the origin; the working edge points to -y.
import * as THREE from 'three';
import { photo } from './surfaces.js';
import { ITEMS } from '../data.js';
import { mulberry32 } from '../util/noise.js';
import { pieceModel } from '../building/pieces.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z); let M = null;
function mats() {
  return (M ||= {
    wood: photo('wood', { color: 0x9a7650, scale: .35, normal: 1.3 }), dark: photo('wood', { color: 0x5e452e, scale: .4, normal: 1.5 }), rope: photo('burlap', { color: 0xcdb480, scale: .3 }), hide: photo('canvas', { color: 0x7a5536, scale: .4, rough: .95 }), fur: photo('canvas', { color: 0x5d4230, scale: .7 }),
    stone: photo('concrete', { color: 0x6e6a66, scale: .35, normal: 1.8 }), iron: photo('rust', { color: 0xb3aca6, scale: .5, metal: .85, rough: .62 }), steel: new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 1, roughness: .28 }),
    bone: new THREE.MeshStandardMaterial({ color: 0xded2b4, roughness: .62 }), enamel: new THREE.MeshStandardMaterial({ color: 0xe9dcb8, roughness: .28 }), quill: new THREE.MeshStandardMaterial({ color: 0xe4ddca, roughness: .5 }), vane: new THREE.MeshStandardMaterial({ color: 0x6f5436, roughness: .85, side: THREE.DoubleSide }), vane2: new THREE.MeshStandardMaterial({ color: 0xb4502c, roughness: .85, side: THREE.DoubleSide }),
    meat: new THREE.MeshStandardMaterial({ color: 0x9c2f2c, roughness: .42 }), fat: new THREE.MeshStandardMaterial({ color: 0xe6c9a8, roughness: .5 }), roast: new THREE.MeshStandardMaterial({ color: 0x6b3518, roughness: .55 }), char: new THREE.MeshStandardMaterial({ color: 0x35190c, roughness: .8 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xcfe3dc, transparent: true, opacity: .42, roughness: .08 }), potion: new THREE.MeshStandardMaterial({ color: 0x6a4fa8, roughness: .2, emissive: 0x1c0f3a }), cork: new THREE.MeshStandardMaterial({ color: 0xa8825a, roughness: .95 }),
    rustrock: new THREE.MeshStandardMaterial({ color: 0xa2512a, metalness: .55, roughness: .5 }),
  });
}
const mesh = (g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m; };

// A tapered body swept along a curve in the yz plane. at(t) → [y, z, half width (x), half thickness]. sides: 4 sharp, 8+ round.
function sweep(at, n, sides, { facet = false, rough = 0, seed = 1 } = {}) {
  const R = mulberry32(seed), P = [], U = [], I = [], pt = []; for (let i = 0; i <= n; i++) pt.push(at(i / n)); let len = 0;
  for (let i = 0; i <= n; i++) {
    const a = pt[Math.max(0, i - 1)], b = pt[Math.min(n, i + 1)], dy = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dy, dz) || 1, ny = -dz / l, nz = dy / l; if (i) len += Math.hypot(pt[i][0] - pt[i - 1][0], pt[i][1] - pt[i - 1][1]);
    for (let k = 0; k <= sides; k++) { const q = k / sides * Math.PI * 2 + (sides === 4 ? Math.PI / 4 : 0), w = 1 + (k < sides ? (R() - .5) * rough : 0), c = Math.cos(q) * (sides === 4 ? 1.35 : 1) * w, s = Math.sin(q) * (sides === 4 ? 1.35 : 1) * w; P.push(c * pt[i][2], pt[i][0] + ny * s * pt[i][3], pt[i][1] + nz * s * pt[i][3]); U.push(k / sides * 6.28 * (pt[i][2] + pt[i][3]) / 2, len); }
  }
  for (let i = 0; i <= n; i++) { const a = i * (sides + 1) * 3, b = a + sides * 3; P[b] = P[a]; P[b + 1] = P[a + 1]; P[b + 2] = P[a + 2]; }
  for (let i = 0; i < n; i++) for (let k = 0; k < sides; k++) { const a = i * (sides + 1) + k, b = a + sides + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
  let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); if (facet) g = g.toNonIndexed(); g.computeVertexNormals();
  return g;
}
function handle(g, z0, z1, r, mat, seed = 3) { mesh(g, sweep((t) => { const z = z0 + (z1 - z0) * t, k = 1 + .22 * Math.exp(-((t - .02) ** 2) * 400) + .05 * Math.sin(t * 17 + seed); return [Math.sin(t * 3.2 + seed) * .004, z, r * k * (t === 0 || t === 1 ? .55 : 1), r * k * (t === 0 || t === 1 ? .55 : 1.12)]; }, 20, 10, { rough: .05, seed }), mat); }
function wrap(g, mat, z0, z1, r, turns, w = .006) { for (let i = 0; i < turns; i++) { const t = mesh(g, new THREE.TorusGeometry(r, w, 6, 18), mat, 0, 0, z0 + (z1 - z0) * i / Math.max(1, turns - 1)); t.rotation.set(.12 * (i % 2 ? 1 : -1), 0, 0); t.scale.y = 1.12; } }
function cross(g, mat, z, r, h) { for (const s of [-1, 1]) for (const o of [-.012, 0, .012]) { const t = mesh(g, new THREE.TorusGeometry(r, .0052, 6, 20), mat, 0, 0, z); t.rotation.set(s * .78, 0, 0); t.position.z += o; t.scale.set(1, h / r, 1); } }

export function makeTool(id) {
  const m = mats(), g = new THREE.Group();
  if (id === 'club') {
    mesh(g, sweep((t) => { const z = -.12 + .64 * t, r = .017 + .030 * Math.pow(t, 2.2) + .012 * Math.exp(-((t - .8) ** 2) * 60), e = t === 0 ? .6 : t === 1 ? .25 : t > .94 ? .8 : 1; return [Math.sin(t * 5) * .006, z, r * e * (1 + .08 * Math.sin(t * 31)), r * e * (1 + .08 * Math.cos(t * 27))]; }, 26, 12, { rough: .10, seed: 8 }), m.dark);
    const R = mulberry32(5); for (let i = 0; i < 9; i++) { const a = i * 2.4, t = .55 + R() * .36, r = .034 + .014 * t; mesh(g, new THREE.SphereGeometry(.009 + R() * .008, 8, 6), m.dark, Math.cos(a) * r, Math.sin(a) * r, -.12 + .64 * t).scale.set(1, 1, 1.5); }
    wrap(g, m.hide, -.09, .03, .0205, 9, .0075); wrap(g, m.rope, .19, .23, .0265, 4, .004);
  } else if (id === 'pickaxe') {
    handle(g, -.14, .44, .0165, m.wood); wrap(g, m.hide, -.10, .0, .0195, 8, .006);
    mesh(g, sweep((t) => { const u = t * 2 - 1, k = Math.pow(1 - Math.abs(u) ** 1.6, .8); return [-u * .215, .385 - .055 * u * u, .008 + .021 * k, .006 + .026 * k]; }, 16, 7, { facet: true, rough: .34, seed: 12 }), m.stone); cross(g, m.rope, .385, .033, .052); wrap(g, m.rope, .335, .352, .021, 3, .005);
  } else if (id === 'iron_pickaxe') {
    handle(g, -.15, .46, .0168, m.wood, 1); wrap(g, m.hide, -.11, .02, .0198, 10, .006); mesh(g, new THREE.BoxGeometry(.046, .062, .05), m.iron, 0, 0, .405);
    mesh(g, sweep((t) => { const u = t * 2 - 1, k = 1 - Math.abs(u) ** 2.2, flat = u < 0 ? 1 + (-u) * .9 : 1; return [-u * .255, .412 - .085 * u * u, (.003 + .0135 * k) * flat, .0035 + .0155 * k]; }, 22, 4, { facet: true, seed: 2 }), m.iron); mesh(g, new THREE.ConeGeometry(.0075, .05, 4), m.steel, 0, -.262, .322, Math.PI - .62);
    wrap(g, m.rope, .36, .374, .0205, 3, .0045);
  } else if (id === 'iron_axe') {
    handle(g, -.15, .44, .0168, m.wood, 2); wrap(g, m.hide, -.11, .02, .0198, 10, .006);
    const s = new THREE.Shape(); s.moveTo(-.030, .030); s.lineTo(.030, .030); s.lineTo(.027, -.045); s.quadraticCurveTo(.040, -.085, .080, -.112); s.quadraticCurveTo(0, -.146, -.072, -.118); s.quadraticCurveTo(-.036, -.085, -.027, -.045); s.closePath();
    const e = new THREE.ExtrudeGeometry(s, { depth: .034, steps: 1, bevelEnabled: false, curveSegments: 10 }); e.translate(0, 0, -.017); const p = e.attributes.position; for (let i = 0; i < p.count; i++) { const k = THREE.MathUtils.clamp((-.03 - p.getY(i)) / .085, 0, 1); p.setZ(i, p.getZ(i) * (1 - .97 * k)); } e.rotateY(-Math.PI / 2); e.computeVertexNormals(); mesh(g, e, m.iron, 0, 0, .385);
    const edge = new THREE.TorusGeometry(.19, .0016, 4, 20, .72); edge.rotateZ(-Math.PI / 2 - .36); edge.rotateY(Math.PI / 2); mesh(g, edge, m.steel, 0, .061, .382); wrap(g, m.rope, .335, .35, .0205, 3, .0045); mesh(g, new THREE.BoxGeometry(.012, .012, .03), m.iron, 0, 0, .435);
  } else if (id === 'mallet') {
    handle(g, -.13, .30, .0155, m.wood, 4); mesh(g, new THREE.CylinderGeometry(.043, .043, .15, 16), m.dark, 0, 0, .29); for (const y of [-.056, .056]) mesh(g, new THREE.CylinderGeometry(.0455, .0455, .016, 16), m.iron, 0, y, .29); wrap(g, m.hide, -.09, -.01, .0185, 7, .0055);
  } else return null;
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; }); return g;
}

function feather(m, g, x, z, ry, mat) { const f = new THREE.Group(); f.position.set(x, .012, z); f.rotation.y = ry; mesh(f, new THREE.CylinderGeometry(.0012, .0026, .3, 5), m.quill, 0, 0, 0, Math.PI / 2); const s = new THREE.PlaneGeometry(.056, .23, 6, 14), p = s.attributes.position; for (let i = 0; i < p.count; i++) { const t = (p.getY(i) + .115) / .23, k = Math.sin(Math.PI * Math.min(1, t * .88 + .12)) ** .6; const x0 = p.getX(i) * k * (p.getX(i) < 0 ? .7 : 1); p.setXYZ(i, x0, Math.abs(x0) * .32 + .016 * t * t, p.getY(i) + .03); } s.computeVertexNormals(); mesh(f, s, mat); g.add(f); }
function bone(m, g, x, y, z, ry, l = .34) { const b = new THREE.Group(); b.position.set(x, y, z); b.rotation.y = ry; mesh(b, sweep((t) => { const u = Math.abs(t * 2 - 1), r = .015 + .013 * u ** 5; return [0, (t - .5) * l, r, r]; }, 16, 10), m.bone); for (const e of [-1, 1]) for (const s of [-1, 1]) mesh(b, new THREE.SphereGeometry(.023, 10, 8), m.bone, s * .017, 0, e * l * .5); g.add(b); }
function steak(m, g, body, rim) { const s = new THREE.Shape(); s.moveTo(-.16, -.02); s.bezierCurveTo(-.17, .10, -.03, .13, .08, .10); s.bezierCurveTo(.19, .07, .19, -.05, .09, -.09); s.bezierCurveTo(0, -.13, -.15, -.12, -.16, -.02); const o = { depth: .035, bevelEnabled: true, bevelSize: .014, bevelThickness: .012, bevelSegments: 3, curveSegments: 16 }; mesh(g, new THREE.ExtrudeGeometry(s, o), body, 0, .05, 0, Math.PI / 2); const r = mesh(g, new THREE.ExtrudeGeometry(s, { ...o, depth: .03 }), rim, 0, .047, 0, Math.PI / 2); r.scale.set(1.07, 1.08, .9); r.position.y = .043; mesh(g, new THREE.TorusGeometry(.024, .011, 8, 16), m.bone, -.07, .063, .0, Math.PI / 2); mesh(g, new THREE.SphereGeometry(.018, 8, 6), rim, .05, .062, .02).scale.set(2.2, .2, .7); }

// What an item looks like lying on the ground, or null when it has no model here.
export function makeGoods(id) {
  const m = mats(), g = new THREE.Group(), def = ITEMS[id]; if (!def) return null;
  const tool = makeTool(def.equip === id ? id : ''); if (tool) { tool.rotation.z = Math.PI / 2; tool.position.y = .035; g.add(tool); return g; }
  if (def.build) { const p = pieceModel(def.build, def.tier || 'wood').clone(), b = new THREE.Box3().setFromObject(p), s = b.getSize(V(0, 0, 0)), k = .62 / Math.max(s.x, s.y, s.z); p.scale.setScalar(k); const c = b.getCenter(V(0, 0, 0)).multiplyScalar(-k); p.position.set(c.x, -b.min.y * k + .01, c.z); g.add(p); return g; }
  if (def.saddle) {
    const k = { raptor: .8, ptera: .75, para: 1, trike: 1.1, rex: 1.2, bronto: 1.3 }[def.saddle] || 1, s = new THREE.CylinderGeometry(.24, .24, .52, 20, 4, true, -Math.PI * .5, Math.PI); s.rotateX(Math.PI / 2); s.rotateZ(Math.PI / 2); m.hide.side = THREE.DoubleSide;
    mesh(g, s, m.hide, 0, .03, 0); mesh(g, new THREE.SphereGeometry(.15, 16, 10), m.fur, 0, .265, 0).scale.set(1, .3, 1.35); mesh(g, new THREE.CapsuleGeometry(.035, .18, 4, 10), m.dark, 0, .32, .2, 0, 0, Math.PI / 2); mesh(g, new THREE.CapsuleGeometry(.04, .22, 4, 10), m.dark, 0, .34, -.2, 0, 0, Math.PI / 2);
    for (const x of [-1, 1]) { mesh(g, new THREE.BoxGeometry(.012, .24, .06), m.fur, x * .25, .12, .02); mesh(g, new THREE.TorusGeometry(.045, .01, 6, 14), m.iron, x * .26, .01 + .04, .02, 0, Math.PI / 2); } for (const z of [-.16, .16]) { const t = mesh(g, new THREE.TorusGeometry(.246, .012, 6, 22, Math.PI), m.rope, 0, .03, z); void t; } g.scale.setScalar(k); return g;
  }
  switch (id) {
    case 'feather': for (let i = 0; i < 5; i++) feather(m, g, (i - 2) * .035, (i % 2) * .05, i * .55 - 1, i % 3 === 1 ? m.vane2 : m.vane); break;
    case 'bone': bone(m, g, 0, .03, 0, .3); bone(m, g, .05, .05, .02, 1.3, .27); bone(m, g, -.06, .03, .06, 2.4, .2); break;
    case 'rex_tooth': mesh(g, sweep((t) => [.03 + Math.sin(t * 1.3) * .03, -.13 + .28 * t, .036 * (1 - t) ** .75 + .0015, .026 * (1 - t) ** .75 + .0015], 20, 12), m.enamel); mesh(g, new THREE.SphereGeometry(.033, 10, 8), m.fat, 0, .03, -.13).scale.set(1.1, .8, .6); break;
    case 'prime_meat': steak(m, g, m.meat, m.fat); break;
    case 'cooked_prime': steak(m, g, m.roast, m.char); break;
    case 'ore': { const R = mulberry32(6); for (let i = 0; i < 4; i++) { const d = new THREE.DodecahedronGeometry(.075 + R() * .03, 1), p = d.attributes.position; for (let j = 0; j < p.count; j++) { const q = 1 + .18 * Math.sin(p.getX(j) * 60 + i) * Math.cos(p.getZ(j) * 50); p.setXYZ(j, p.getX(j) * q, p.getY(j) * q * .8, p.getZ(j) * q); } d.computeVertexNormals(); mesh(g, d, i % 2 ? m.rustrock : m.stone, (i % 2) * .12 - .06, .06 + (i === 3 ? .07 : 0), Math.floor(i / 2) * .11 - .05, i, i * 2); } break; }
    case 'ingot': for (let i = 0; i < 3; i++) { const b = new THREE.BoxGeometry(.24, .055, .09), p = b.attributes.position; for (let j = 0; j < p.count; j++) if (p.getY(j) > 0) p.setXYZ(j, p.getX(j) * .86, p.getY(j), p.getZ(j) * .68); b.computeVertexNormals(); mesh(g, b, m.iron, 0, .03 + (i === 2 ? .056 : 0), i === 2 ? 0 : (i - .5) * .11, 0, (i - 1) * .06); } break;
    case 'sedative': mesh(g, new THREE.LatheGeometry([[0, 0], [.045, 0], [.05, .01], [.05, .09], [.02, .125], [.018, .16], [.024, .165]].map(([x, y]) => new THREE.Vector2(x, y)), 18), m.glass); mesh(g, new THREE.CylinderGeometry(.044, .043, .075, 16), m.potion, 0, .045); mesh(g, new THREE.CylinderGeometry(.017, .015, .03, 10), m.cork, 0, .172); wrap(g, m.rope, 0, 0, .021, 1, .004); g.children[g.children.length - 1].rotation.x = Math.PI / 2; g.children[g.children.length - 1].position.y = .132; break;
    case 'arrow': case 'tranq_arrow': for (let i = 0; i < 4; i++) { const a = makeArrow(id === 'tranq_arrow'); a.position.set((i - 1.5) * .025, .014 + (i % 2) * .014, 0); a.rotation.y = (i - 1.5) * .05; g.add(a); } break;
    default: return null;
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; }); return g;
}
// one arrow along +z
const arrows = {};
export const makeArrow = (tranq = false) => (arrows[tranq ? 1 : 0] ||= buildArrow(tranq)).clone();
function buildArrow(tranq) {
  const m = mats(), a = new THREE.Group(); mesh(a, new THREE.CylinderGeometry(.0045, .0045, .7, 6), m.wood, 0, 0, 0, Math.PI / 2); const t = mesh(a, new THREE.ConeGeometry(.011, .05, 4), m.stone, 0, 0, .37, Math.PI / 2); t.scale.x = .45; wrap(a, m.rope, .335, .345, .0062, 2, .0016);
  for (let i = 0; i < 3; i++) { const f = new THREE.PlaneGeometry(.024, .09); f.translate(.016, 0, 0); f.rotateX(Math.PI / 2); mesh(a, f, i ? m.vane : m.vane2, 0, 0, -.29, 0, 0, i * 2.094); } if (tranq) { mesh(a, new THREE.CapsuleGeometry(.011, .035, 4, 8), m.potion, 0, 0, .315, Math.PI / 2); wrap(a, m.rope, .29, .34, .0118, 2, .0018); } return a;
}
