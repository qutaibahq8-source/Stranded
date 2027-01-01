// Ironstone: scanned boulders on the high ground with veins of rust and bare metal. Only a pickaxe gets the ore out.
import * as THREE from 'three';
import { getAssetSource, hasAsset } from '../assets.js';
import { heightAt, normalAt, waterLevelAt, slopeAt, LAVA, POOL, LAND_EXTENT } from './heightfield.js';
import { CLEARINGS } from './regions.js';
import { POIS } from '../data.js';
import { mulberry32 } from '../util/noise.js';

const MODELS = ['namaqualand_boulder_03', 'namaqualand_boulder_04', 'boulder_01'], COUNT = 52, RESPAWN = 1100;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _n = new THREE.Vector3(), _sp = new THREE.Sphere();

function veins(mat) {
  const m = mat.clone(); m.name = 'ironstone'; m.color.setRGB(.62, .52, .46); m.metalness = 0;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOre;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOre = position;\n#ifdef USE_INSTANCING\nvOre += instanceMatrix[3].xyz * .37;\n#endif');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vOre; float oreK, oreG;
float oh(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float on(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(mix(oh(i),oh(i+vec3(1,0,0)),f.x),mix(oh(i+vec3(0,1,0)),oh(i+vec3(1,1,0)),f.x),f.y),mix(mix(oh(i+vec3(0,0,1)),oh(i+vec3(1,0,1)),f.x),mix(oh(i+vec3(0,1,1)),oh(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{ vec3 p = vOre * 1.7; float w = on(p * 1.3) * 1.5 + on(p * 3.1) * .6; float band = abs(fract(dot(p, vec3(.55,.9,.35)) * .8 + w) - .5) * 2.; float patchy = smoothstep(.34, .62, on(p * .9 + 7.));
oreK = smoothstep(.74, .97, band + on(p * 9.) * .16) * patchy; oreG = oreK * smoothstep(.55, .8, on(p * 21.)); float stain = smoothstep(.3, .9, band) * patchy * .7;
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.45,.66,.36), stain); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.34,.13,.05) * (.7 + .8 * on(p * 14.)), oreK * .9); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.60,.57,.55), oreG); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .34, oreG);').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, .95, oreG);');
  };
  m.customProgramCacheKey = () => 'ironstone'; return m;
}
const parts = (name) => { const src = getAssetSource('cc0/' + name), out = []; if (!src) return out; src.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(src.matrixWorld).invert(); src.traverse((o) => { if (o.isMesh) { const g = o.geometry.clone(); g.applyMatrix4(_m.multiplyMatrices(inv, o.matrixWorld)); out.push({ g, mat: o.material }); } }); return out; };

export class OreField {
  constructor(scene, collision) { this.scene = scene; this.collision = collision; this.nodes = []; this.sets = []; this.t = 0; }
  build() {
    const R = mulberry32(771), keep = [...POIS.map((p) => [p.x, p.z, p.radius * .9]), ...CLEARINGS.map((c) => [c.x, c.z, c.r]), [LAVA.x, LAVA.z, LAVA.r + 12], [POOL.x, POOL.z, POOL.r + 8]];
    const models = MODELS.filter((n) => hasAsset('cc0/' + n)); if (!models.length) return;
    const per = models.map(() => []);
    for (let tries = 0; tries < 14000 && this.nodes.length < COUNT; tries++) {
      const x = (R() * 2 - 1) * LAND_EXTENT, z = (R() * 2 - 1) * LAND_EXTENT, h = heightAt(x, z), s = slopeAt(x, z); if (h < 30 || h > 235 || s > .3 || waterLevelAt(x, z) > h) continue;
      if (h < 55 && R() > .25) continue; if (keep.some(([a, b, r]) => (x - a) ** 2 + (z - b) ** 2 < r * r) || this.nodes.some((n) => (n.x - x) ** 2 + (n.z - z) ** 2 < 32 * 32)) continue;
      const scale = .62 + R() * .5, v = (R() * models.length) | 0, n = normalAt(x, z), N = { id: this.nodes.length, type: 'ore', x, y: h, z, scale, r: 1.15 * scale, maxHp: Math.round(16 + scale * 14), alive: true, respawnAt: 0, v, i: per[v].length, k: 1 }; N.hp = N.maxHp;
      _q.setFromUnitVectors(_up, _n.set(n.x, n.y, n.z).lerp(_up, .4).normalize()).multiply(_q2.setFromAxisAngle(_up, R() * 6.28)); N.q = _q.clone(); per[v].push(N);
      N.collider = this.collision.addCircle(x, z, .95 * scale, h - 1, h + 1.35 * scale, N); this.nodes.push(N);
    }
    models.forEach((name, v) => {
      const near = parts(name), far = hasAsset(`cc0/${name}_lod1`) ? parts(`cc0/${name}_lod1`.slice(4)) : near, mat = veins(near[0].mat), mk = (p) => p.map((q) => { const im = new THREE.InstancedMesh(q.g, mat, per[v].length); im.castShadow = im.receiveShadow = true; im.count = 0; im.name = 'ore:' + name; im.frustumCulled = false; this.scene.add(im); return im; });
      const bb = new THREE.Box3(); for (const p of near) { p.g.computeBoundingBox(); bb.union(p.g.boundingBox); } const size = bb.getSize(new THREE.Vector3()); this.sets.push({ list: per[v], near: mk(near), far: mk(far), fit: 2.1 / Math.max(size.x, size.z), low: bb.min.y });
    });
  }
  // ray against the boulders, like Vegetation.pick
  pick(o, d, max) {
    let best = null, bt = max; for (const n of this.nodes) { if (!n.alive) continue; const x = o.x - n.x, z = o.z - n.z; if (x * x + z * z > 36) continue; const y = o.y - (n.y + .62 * n.scale), b = x * d.x + y * d.y + z * d.z, c = x * x + y * y + z * z - n.r * n.r, q = b * b - c; if (q < 0) continue; const t = Math.max(0, -b - Math.sqrt(q)); if (-b + Math.sqrt(q) >= 0 && t < bt) { bt = t; best = n; } }
    return best ? { node: best, distance: bt } : null;
  }
  harvest(n, dmg) { n.hp -= dmg; if (n.hp > 0) return { depleted: false }; n.alive = false; n.collider.active = false; n.respawnAt = this.time + RESPAWN; this.dirty = true; return { depleted: true }; }
  update(dt, camera, view = 1) {
    this.time = (this.time || 0) + dt; this.t -= dt; const c = camera.position;
    for (const n of this.nodes) if (!n.alive && this.time > n.respawnAt && Math.hypot(n.x - c.x, n.z - c.z) > 90) { n.alive = true; n.hp = n.maxHp; n.collider.active = true; this.dirty = true; }
    if (this.t > 0 && !this.dirty) return; this.t = .3; this.dirty = false;
    for (const S of this.sets) { let a = 0, b = 0; for (const n of S.list) { if (!n.alive) continue; const d = Math.hypot(n.x - c.x, n.y - c.y, n.z - c.z); if (d > 620 * view) continue; const s = n.scale * S.fit; _p.set(n.x, n.y - S.low * s - .16 * n.scale, n.z); _m.compose(_p, n.q, _s.setScalar(s)); if (d < 32) { for (const im of S.near) im.setMatrixAt(a, _m); a++; } else { for (const im of S.far) im.setMatrixAt(b, _m); b++; } } for (const [l, k] of [[S.near, a], [S.far, b]]) for (const im of l) { im.count = k; im.visible = k > 0; im.instanceMatrix.needsUpdate = true; } } void _sp;
  }
  serialize() { return this.nodes.filter((n) => !n.alive).map((n) => [n.id, Math.round(n.respawnAt - this.time)]); }
  load(l) { for (const n of this.nodes) { n.alive = true; n.hp = n.maxHp; n.collider.active = true; } for (const [i, t] of l || []) { const n = this.nodes[i]; if (n) { n.alive = false; n.collider.active = false; n.respawnAt = (this.time || 0) + t; } } this.dirty = true; }
}
