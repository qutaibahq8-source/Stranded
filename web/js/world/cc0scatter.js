// Scanned CC0 rocks, cliffs and deadwood (web/assets/cc0, metadata in cc0/INDEX.json) placed procedurally:
//   1. cliff / rock-face scans over steep terrain (slope > ~45 deg): north sea cliffs, Silver Falls gorge, crater walls
//   2. talus boulders at the foot of those cliffs, boulders on slopes and hills
//   3. rock clusters on beaches and in the shallows, driftwood on beaches, stumps / roots / logs in the jungle
// Rendering: one InstancedMesh per asset x LOD x material. A few times per second the instances are re-sorted by
// camera distance into the LOD0 mesh (near, casts shadows), the LOD1 mesh (LOD1 geometry with the LOD0 material) and,
// for cliffs, a ~6% LOD2 mesh beyond 360 m: 2-3 draw calls per asset. Instances outside the view frustum are skipped. Materials are tinted toward the terrain's basalt/rock.
// Usage (main.js):  const rocks = new CC0Scatter(scene, collision); await rocks.build(onProgress); rocks.update(camera) per frame.
import * as THREE from 'three';
import { getAssetSource, hasAsset, fetchBytes } from '../assets.js';
import { heightAt, normalAt, POOL, FALLS, LAVA, AIRSTRIP, LAND_EXTENT, coastRadius, regionAt } from './heightfield.js';
import { CLEARINGS } from './regions.js';
import { mulberry32, Simplex2, smoothstep, clamp } from '../util/noise.js';
import { POIS } from '../data.js';

const SLOPE45 = 1 - Math.SQRT1_2; // slopeAt() value of a 45 deg slope (0.293)
// target mean albedo (sRGB 0..1) for rock scans: matches the terrain's basalt/rock splat layers
const ROCK_TARGET = [0.36, 0.315, 0.28];
const CLIFF_MAX = 820;      // cliff pieces at density 1 (the radio ridge headland added ~25% more cliff coast)
const CLIFF_TIER_H = 14;    // walls taller than this get stacked tiers of scans
const LOD_NEAR = { cliff: 75, rock: 50, small: 30, deadwood: 40 }; // lod1 keeps ~22% of the triangles and reads the same beyond these
const LOD_MID = { cliff: 360 };   // cliffs switch to their ~6% lod2 beyond this
const LOD_FAR = { cliff: 1300, rock: 700, small: 140, deadwood: 350 };

// cliff kit: asset -> where it may go
const CLIFFS = [
  { name: 'coastal_cliff_01', shore: 1, inland: 0, long: true },
  { name: 'coastal_cliff_02', shore: 1, inland: 0.4, long: true },
  { name: 'namaqualand_cliff_02', shore: 0.7, inland: 1 },
  { name: 'mountainside', shore: 0.5, inland: 1.2 },
  { name: 'namaqualand_cliff_01', shore: 0.5, inland: 1 },
  { name: 'rock_face_01', shore: 0.6, inland: 1 },
  { name: 'rock_face_02', shore: 0.4, inland: 0.8 },
];
const BOULDERS = ['boulder_01', 'namaqualand_boulder_02', 'namaqualand_boulder_03', 'namaqualand_boulder_04', 'namaqualand_boulder_06',
  'rock_moss_set_01_a', 'rock_moss_set_01_b', 'rock_moss_set_01_c', 'rock_moss_set_01_d', 'rock_moss_set_01_e', 'rock_moss_set_01_f',
  'rock_moss_set_02_a', 'rock_moss_set_02_b', 'rock_moss_set_02_c', 'rock_moss_set_02_d', 'rock_moss_set_02_e', 'rock_moss_set_02_f', 'rock_moss_set_02_g'];
const SHORE_ROCKS = ['coast_rocks_05', 'rock_moss_set_02_a', 'rock_moss_set_02_b', 'rock_moss_set_02_c', 'rock_moss_set_02_f',
  'rock_moss_set_02_g', 'namaqualand_boulder_06', 'namaqualand_boulder_03'];
const PEBBLES = ['rock_07', 'rock_09', 'namaqualand_rocks_01_c', 'namaqualand_rocks_01_d'];
const DRIFTWOOD = ['dead_tree_trunk', 'dry_branches_medium_01_a', 'dry_branches_medium_01_b', 'dry_branches_medium_01_c'];
const JUNGLE_WOOD = ['tree_stump_01', 'tree_stump_02', 'dead_tree_trunk_02', 'root_cluster_01', 'dead_tree_trunk', 'bark_debris_01_a', 'bark_debris_01_c'];

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _e = new THREE.Euler(), _up = new THREE.Vector3(0, 1, 0), _n = new THREE.Vector3(), _c = new THREE.Color();
const _dir = new THREE.Vector3(), _pm = new THREE.Matrix4(), _fr = new THREE.Frustum();

export class CC0Scatter {
  constructor(scene, collision, opts = {}) {
    this.scene = scene;
    this.collision = collision;
    this.group = new THREE.Group();
    this.group.name = 'cc0scatter';
    scene.add(this.group);
    this.kinds = new Map();   // name -> kind
    this.index = {};
    this.seed = opts.seed ?? 4242;
    this.density = opts.density ?? 1;
    this.lodScale = 1;
    this._timer = 0;
    this._lastCam = new THREE.Vector3(1e9, 0, 0);
    this._lastDir = new THREE.Vector3();
    this.stats = {};
  }

  async build(onProgress) {
    if (!hasAsset('cc0/boulder_01')) { console.warn('[cc0] scanned assets missing, skipping'); return; }
    try { this.index = JSON.parse(new TextDecoder().decode(await fetchBytes('cc0/INDEX.json'))).assets || {}; } catch (e) { this.index = {}; }
    const rand = mulberry32(this.seed);
    this.noise = new Simplex2(this.seed + 11);
    this.occ = new Map(); // 4 m occupancy grid used by cliffs + big boulders
    this.cliffUse = {};
    onProgress?.(0.05, 'Raising the cliffs');
    this.placeCliffs(rand);
    await tick();
    onProgress?.(0.45, 'Scattering boulders');
    this.placeBoulders(rand);
    await tick();
    onProgress?.(0.7, 'Washing up driftwood');
    this.placeShore(rand);
    this.placeDeadwood(rand);
    await tick();
    onProgress?.(0.9, 'Settling rocks');
    for (const k of this.kinds.values()) this.finalize(k);
    this.stats.instances = [...this.kinds.values()].reduce((a, k) => a + k.inst.length, 0);
    onProgress?.(1, 'Rocks ready');
  }

  // ------------------------------------------------------------------ kinds
  kind(name) {
    if (this.kinds.has(name)) return this.kinds.get(name);
    const src = getAssetSource('cc0/' + name);
    if (!src) { this.kinds.set(name, null); return null; }
    const info = this.index[name] || {};
    const lodSrc = info.lod1 ? getAssetSource('cc0/' + info.lod1) : null;
    const cat = info.category || 'rock';
    const parts0 = collectParts(src);
    const parts1 = lodSrc ? collectParts(lodSrc) : null;
    const lod2Src = info.lod2 ? getAssetSource('cc0/' + info.lod2) : null;
    const parts2 = lod2Src ? collectParts(lod2Src) : null;
    // shared, tinted materials (LOD1 geometry reuses the LOD0 material: same UV layout, sharper textures)
    const mats = new Map();
    for (const p of parts0) {
      if (mats.has(p.material)) continue;
      const m = p.material.clone();
      if (cat === 'rock' || cat === 'cliff') tintToward(m, info.meanColor, ROCK_TARGET, cat === 'cliff' ? 0.9 : 0.75);
      if (m.map) m.map.anisotropy = Math.max(m.map.anisotropy, 4);
      mats.set(p.material, m);
    }
    for (const p of parts0) p.material = mats.get(p.material);
    for (const pl of [parts1, parts2]) if (pl) for (let i = 0; i < pl.length; i++) {
      const match = parts0.find((p) => p.name === pl[i].name) || parts0[Math.min(i, parts0.length - 1)];
      pl[i].material = match.material;
    }
    const box = new THREE.Box3();
    for (const p of parts0) { p.geometry.computeBoundingBox(); box.union(p.geometry.boundingBox); }
    const size = box.getSize(new THREE.Vector3());
    const small = Math.max(size.x, size.y, size.z) < 0.7;
    const k = { name, cat, small, info, parts0, parts1, box, size, radius: info.radius || size.length() / 2, parts2, inst: [], meshes0: [], meshes1: [], meshes2: [] };
    if (cat === 'cliff') k.frontZ = frontDepth(parts0, box);
    this.kinds.set(name, k);
    return k;
  }

  add(k, x, y, z, quat, sx, sy, sz, tint = 1) {
    const m = new THREE.Matrix4().compose(_p.set(x, y, z), quat, _s.set(sx, sy, sz));
    const r = k.radius * Math.max(sx, sy, sz);
    k.inst.push({ m, x, y: y + k.size.y * sy * 0.5, z, r, tint });
    return k.inst[k.inst.length - 1];
  }

  finalize(k) {
    if (!k || !k.inst.length) return;
    const n = k.inst.length;
    const mk = (parts, lod) => parts.map((p) => {
      const im = new THREE.InstancedMesh(p.geometry, p.material, n);
      im.count = 0;
      im.castShadow = lod <= 1;
      im.receiveShadow = true;
      im.name = `cc0:${k.name}:lod${lod}`;
      im.setColorAt(0, _c.setRGB(1, 1, 1)); // allocate instanceColor
      this.group.add(im);
      return im;
    });
    k.meshes0 = mk(k.parts0, 0);
    k.meshes1 = k.parts1 ? mk(k.parts1, 1) : [];
    k.meshes2 = k.parts2 ? mk(k.parts2, 2) : [];
    this.stats[k.name] = n;
  }

  // Re-sort instances into LOD0 / LOD1 by camera distance (cheap; runs a few times per second).
  // Instances outside a widened view frustum are skipped (except close ones, which may cast shadows into view);
  // the sort re-runs when the camera has moved 4 m, turned ~5 deg, or every 0.25 s.
  update(camera, dt = 0.016) {
    this._timer -= dt;
    const cp = camera.position;
    camera.getWorldDirection(_dir);
    if (this._timer > 0 && cp.distanceToSquared(this._lastCam) < 16 && _dir.dot(this._lastDir) > 0.996) return;
    this._timer = 0.25;
    this._lastCam.copy(cp);
    this._lastDir.copy(_dir);
    camera.updateMatrixWorld();
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _fr.setFromProjectionMatrix(_pm);
    const planes = _fr.planes;
    const ls = this.lodScale;
    for (const k of this.kinds.values()) {
      if (!k || !k.meshes0.length) continue;
      const cat = k.small ? 'small' : k.cat === 'plant' || k.cat === 'prop' ? 'deadwood' : k.cat;
      const near = LOD_NEAR[cat] * ls, far = LOD_FAR[cat] * ls;
      const mid = (LOD_MID[cat] || 1e9) * ls;
      let n0 = 0, n1 = 0, n2 = 0;
      const has1 = k.meshes1.length > 0, has2 = k.meshes2.length > 0;
      for (const it of k.inst) {
        const d = Math.hypot(it.x - cp.x, it.y - cp.y, it.z - cp.z) - it.r;
        if (d > far) continue;
        if (d > 40) { // frustum test with a margin that grows with distance (~9 deg) so turning does not pop
          const m = it.r + d * 0.16;
          let out = false;
          for (let i = 0; i < 6; i++) { const pl = planes[i]; if (pl.normal.x * it.x + pl.normal.y * it.y + pl.normal.z * it.z + pl.constant < -m) { out = true; break; } }
          if (out) continue;
        }
        const lod = d < near || !has1 ? 0 : d < mid || !has2 ? 1 : 2;
        const list = lod === 0 ? k.meshes0 : lod === 1 ? k.meshes1 : k.meshes2;
        const idx = lod === 0 ? n0++ : lod === 1 ? n1++ : n2++;
        _c.setScalar(it.tint);
        for (const im of list) { im.setMatrixAt(idx, it.m); im.setColorAt(idx, _c); }
      }
      for (const [list, cnt] of [[k.meshes0, n0], [k.meshes1, n1], [k.meshes2, n2]]) for (const im of list) {
        im.count = cnt;
        im.visible = cnt > 0;
        if (!cnt) continue;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
      }
    }
  }

  applySettings(s) {
    this.lodScale = s.quality === 'low' ? 0.7 : s.quality === 'ultra' ? 1.4 : 1;
    this._timer = 0;
  }

  // ------------------------------------------------------------------ helpers
  excluded(x, z, pad = 0, forCliff = false) {
    for (const p of POIS) {
      let r;
      switch (p.id) {
        case 'waterfall': r = 0; break;                          // the gorge is exactly where cliffs belong
        case 'caldera': r = forCliff ? 0 : 30; break;
        case 'crash_lagoon': r = forCliff ? 30 : 34; break;
        default: r = p.radius * (forCliff ? 0.55 : 0.75);
      }
      if (r > 0 && (x - p.x) ** 2 + (z - p.z) ** 2 < (r + pad) ** 2) return true;
    }
    if (Math.hypot(x - LAVA.x, z - LAVA.z) < LAVA.r + 10 + pad) return true;
    for (const c of CLEARINGS) if ((x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + pad) ** 2) return true;
    if (Math.hypot(x - POOL.x, z - POOL.z) < POOL.r - 1 - (forCliff ? 0 : -3) + pad * 0.3) return true;
    // the waterfall sheet itself
    if (Math.abs(z - FALLS.z) < FALLS.width * 0.5 + 3 + pad * 0.5 && x > FALLS.x - 8 && x < FALLS.x + 10) return true;
    const abx = AIRSTRIP.bx - AIRSTRIP.ax, abz = AIRSTRIP.bz - AIRSTRIP.az;
    const t = clamp(((x - AIRSTRIP.ax) * abx + (z - AIRSTRIP.az) * abz) / (abx * abx + abz * abz), 0, 1);
    if (Math.hypot(x - (AIRSTRIP.ax + abx * t), z - (AIRSTRIP.az + abz * t)) < AIRSTRIP.halfWidth + 8 + pad) return true;
    return false;
  }

  // footprint rectangle (center, yaw, half-length along local X, half-depth along local Z) on the 4 m occupancy grid
  footprintCells(x, z, yaw, hx, hz) {
    const cells = [];
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let u = -hx; u <= hx + 0.01; u += 3) for (let v = -hz; v <= hz + 0.01; v += 3) {
      const wx = x + u * c + v * s, wz = z - u * s + v * c;
      cells.push(Math.floor(wx / 4) + ',' + Math.floor(wz / 4));
    }
    return [...new Set(cells)];
  }
  // cliffs use 10 m height bands so stacked tiers of a vertical wall do not block each other; the plain 2D cell
  // (value 2) keeps boulders off cliff footprints
  occupied(cells, band) { let n = 0; for (const c of cells) if (this.occ.has(c + ':' + band)) n++; return cells.length ? n / cells.length : 0; }
  mark(cells, b0, b1) { for (const c of cells) { this.occ.set(c, 2); for (let b = b0; b <= b1; b++) this.occ.set(c + ':' + b, 1); } }

  minHeight(x, z, r) {
    let h = heightAt(x, z);
    for (let a = 0; a < 6; a++) h = Math.min(h, heightAt(x + Math.cos(a * 1.047) * r, z + Math.sin(a * 1.047) * r));
    return h;
  }

  // walk along the horizontal direction (dx,dz) while the terrain keeps rising/falling; returns { h, dist }
  walk(x, z, dx, dz, dir, maxD = 60) {
    let h = heightAt(x, z), d = 0;
    for (let s = 2; s <= maxD; s += 2) {
      const hh = heightAt(x + dx * s * dir, z + dz * s * dir);
      const dh = (hh - h) * -dir; // positive while going downhill (dir=+1) / uphill (dir=-1)
      if (dh < 0.45) break;      // flattens out (< ~13 deg)
      h = hh; d = s;
    }
    return { h, dist: d };
  }

  // ------------------------------------------------------------------ 1. cliffs on steep terrain
  placeCliffs(rand) {
    const R = LAND_EXTENT + 30;
    const cands = [];
    const step = 7;
    for (let z = -R; z <= R; z += step) for (let x = -R; x <= R; x += step) {
      const px = x + (rand() - 0.5) * step * 0.8, pz = z + (rand() - 0.5) * step * 0.8;
      const h = heightAt(px, pz);
      if (h < -3 || h > 240) continue;
      const n = normalAt(px, pz);
      const slope = 1 - n.y;
      if (slope < SLOPE45 * 0.92) continue;
      // shoreline and the falls gorge first, inland/volcano walls get what is left of the budget
      const coast = Math.hypot(px, pz) > coastRadius(Math.atan2(pz, px)) - 150 && h < 70;
      const gorge = Math.hypot(px - FALLS.x, pz - FALLS.z) < 110;
      if (!coast && !gorge && rand() > 0.45) continue;
      cands.push({ x: px, z: pz, h, slope, nx: n.x, nz: n.z, w: slope + rand() * 0.15 + (coast ? 0.35 : 0) + (gorge ? 0.5 : 0), inland: !coast && !gorge });
    }
    cands.sort((a, b) => b.w - a.w);
    const kit = CLIFFS.map((c) => ({ ...c, k: this.kind(c.name) })).filter((c) => c.k);
    if (!kit.length) return;
    const maxCliffs = Math.round(CLIFF_MAX * this.density);
    let placed = 0, tiers = 0;
    for (const c of cands) {
      if (placed >= maxCliffs) break;
      const hl = Math.hypot(c.nx, c.nz) || 1;
      const dx = c.nx / hl, dz = c.nz / hl;                   // horizontal downhill direction
      const toe = this.walk(c.x, c.z, dx, dz, 1);
      const top = this.walk(c.x, c.z, dx, dz, -1);
      const hB = Math.max(toe.h, -2.5), hT = top.h;
      const relief = hT - hB;
      if (relief < 4.5) continue;
      const shore = hB < 2.5 ? 1 : 0;
      const nearFalls = Math.hypot(c.x - FALLS.x, c.z - FALLS.z) < 90;
      // face toe / crest positions on the ground (horizontal), the wall is split into tiers when taller than one scan
      const toeX = c.x + dx * toe.dist, toeZ = c.z + dz * toe.dist;
      const topX = c.x - dx * top.dist, topZ = c.z - dz * top.dist;
      let nT = Math.max(1, Math.ceil(relief / (CLIFF_TIER_H * (0.6 + rand() * 0.4))));
      if (c.inland) nT = Math.min(nT, 2);
      let ok = false;
      for (let t = 0; t < nT; t++) {
        const f0 = t / nT, f1 = (t + 1) / nT;
        const tb = hB + relief * f0, tt = hB + relief * f1;
        // face line = where the terrain crosses this tier's lower third (walls are rarely vertical in the heightfield)
        const fp = this.facePoint(c.x, c.z, dx, dz, top.dist, toe.dist, tb + (tt - tb) * 0.35);
        const fx = fp ? fp[0] : toeX + (topX - toeX) * f0, fz = fp ? fp[1] : toeZ + (topZ - toeZ) * f0;
        const r = this.placeCliffPiece(rand, kit, { fx, fz, dx, dz, hB: tb, relief: tt - tb, run: (toe.dist + top.dist) / nT + 0.01,
          shore: shore && t === 0, nearFalls, crest: t === nT - 1, first: t === 0, prio: !c.inland });
        if (r) { ok = true; placed++; if (t > 0) tiers++; }
        else if (t === 0) break; // no foothold for the bottom tier: skip the whole wall here
      }
      if (!ok) continue;
    }
    this.stats.cliffs = placed;
    this.stats.cliffTiers = tiers;
  }

  // one scanned cliff piece whose face toe is at (fx, fz, hB) facing downhill (dx, dz), covering `relief` metres
  placeCliffPiece(rand, kit, { fx, fz, dx, dz, hB, relief, run, shore, nearFalls, crest, first, prio }) {
    const yaw = Math.atan2(dx, dz);                           // local +Z (cliff face) -> downhill
    const tx = dz, tz = -dx;                                  // tangent along the wall
    const sink = first ? 0.8 + relief * 0.06 : 1.5 + relief * 0.1; // upper tiers overlap the one below
    const need = relief + sink + (crest ? 1.2 : 0.6);         // overshoot the crest a little (hides the heightfield sawtooth)
    // pick a scan: context weight x how well its natural height fits (prefer scale ~1-1.5, never tiny pieces on big walls)
    const order = [];
    for (const e of kit) {
      const w0 = (shore ? e.shore : e.inland) * (nearFalls && e.name === 'mountainside' ? 2.5 : 1);
      if (w0 <= 0) continue;
      const syNeed = need / e.k.size.y;
      if (syNeed > 2.4 || syNeed < 0.4) continue;
      const fit = Math.exp(-((Math.log(syNeed / 1.25)) ** 2) / 0.35);
      const variety = 1 / (1 + (this.cliffUse[e.name] || 0) / 50); // keep one scan from taking over
      order.push({ e, syNeed, w: w0 * fit * variety * (0.35 + rand()) });
    }
    order.sort((a, b) => b.w - a.w);
    for (const { e, syNeed } of order) {
      const k = e.k;
      const H = k.size.y, L = k.size.x, D = k.size.z;
      const sy = syNeed * (0.97 + rand() * 0.08);
      const sxz = clamp(sy, 0.75, 1.8) * (0.9 + rand() * 0.2);
      const halfL = L * sxz * 0.5, halfD = D * sxz * 0.5;
      // the band must stay steep along the piece's length (long strips check more points; a point may sit a few m off the line)
      let okEnds = true;
      const ends = e.long ? [-0.9, -0.55, -0.2, 0.2, 0.55, 0.9] : [-0.7, 0.7];
      for (const f of ends) {
        const ex = fx + tx * halfL * f, ez = fz + tz * halfL * f;
        if (!this.steepNear(ex, ez, dx, dz, hB, relief) || this.excluded(ex, ez, 0, true)) { okEnds = false; break; }
      }
      if (!okEnds) continue;
      // body extends back into the slope: the scan's mean front surface (k.frontZ, local) sits ~0.4 m proud of the face line
      const back = k.frontZ * sxz - (0.6 + relief * 0.03);
      const cx = fx - dx * back, cz = fz - dz * back;
      if (this.excluded(cx, cz, Math.min(halfL, 12), true)) continue;
      const cells = this.footprintCells(cx, cz, yaw, halfL * 0.9, halfD * 0.8);
      const band = Math.floor((hB + relief * 0.5) / 10);
      if (this.occupied(cells, band) > (prio ? 0.35 : 0.2)) continue;
      // lean back a little into the slope
      const theta = Math.atan2(relief, run);
      const lean = clamp((Math.PI / 2 - theta) * 0.7, 0, 0.3);
      _e.set(-lean, yaw, (rand() - 0.5) * 0.06, 'YXZ');
      _q.setFromEuler(_e);
      const y = hB - sink;
      this.add(k, cx, y, cz, _q.clone(), sxz, sy, sxz, 0.88 + rand() * 0.22);
      this.mark(cells, Math.floor((y + sink + 1) / 10), Math.floor((y + H * sy - 1) / 10));
      this.cliffUse[e.name] = (this.cliffUse[e.name] || 0) + 1;
      // collision: a row of circles along the face
      if (this.collision) {
        const rr = clamp(halfD * 0.55, 1.2, 4);
        const nC = Math.max(1, Math.round((halfL * 2) / (rr * 1.6)));
        for (let i = 0; i < nC; i++) {
          const u = (i + 0.5) / nC * 2 - 1;
          const px = fx - dx * rr + tx * halfL * u * 0.92, pz = fz - dz * rr + tz * halfL * u * 0.92;
          this.collision.addCircle(px, pz, rr, y, y + H * sy, { type: 'cc0', name: k.name });
        }
      }
      // talus: boulders tumbled at the foot
      if (first) this.talus(rand, fx + dx * 1.5, fz + dz * 1.5, tx, tz, halfL, hB);
      return true;
    }
    return false;
  }

  // point on the downhill line through (x, z) where the terrain first drops to height h (searching from the crest down)
  facePoint(x, z, dx, dz, upDist, downDist, h) {
    for (let s = -upDist; s <= downDist; s += 0.5) {
      const px = x + dx * s, pz = z + dz * s;
      if (heightAt(px, pz) <= h) return [px, pz];
    }
    return null;
  }

  // is there steep ground (the same wall) within a few metres of (x, z) across the slope, in the wall's height band?
  steepNear(x, z, dx, dz, hB, relief) {
    for (const o of [0, 3, -3, 6, -6, 9]) {
      const ex = x + dx * o, ez = z + dz * o;
      const h = heightAt(ex, ez);
      if (h < hB - 3 || h > hB + relief + 3) continue;
      if (1 - normalAt(ex, ez).y >= SLOPE45 * 0.65) return true;
    }
    return false;
  }

  talus(rand, x, z, tx, tz, halfL, hB) {
    const n = 1 + Math.floor(rand() * 3 * this.density);
    for (let i = 0; i < n; i++) {
      const u = (rand() * 2 - 1) * halfL * 0.8;
      const px = x + tx * u + (rand() - 0.5) * 4, pz = z + tz * u + (rand() - 0.5) * 4;
      const h = heightAt(px, pz);
      if (h < -1.5 || this.excluded(px, pz, 2)) continue;
      const name = BOULDERS[Math.floor(rand() * BOULDERS.length)];
      this.placeRock(rand, name, px, pz, 0.6 + rand() * 0.9, { follow: 0.6, sink: 0.12 });
    }
  }

  // generic rock placement (pivot = base centre; embed skirt stays buried)
  placeRock(rand, name, x, z, scale, { follow = 0.5, sink = 0.1, collide = true, squash = true } = {}) {
    const k = this.kind(name);
    if (!k) return null;
    const sxz = scale, sy = scale * (squash ? 0.75 + rand() * 0.4 : 1);
    const rad = Math.max(k.size.x, k.size.z) * 0.5 * sxz;
    const y = this.minHeight(x, z, rad * 0.6) - k.size.y * sy * sink;
    const n = normalAt(x, z);
    _n.set(n.x, n.y, n.z);
    _q2.setFromUnitVectors(_up, _n);
    _q.identity().slerp(_q2, follow);
    _q2.setFromAxisAngle(_up, rand() * Math.PI * 2);
    _q.multiply(_q2);
    const it = this.add(k, x, y, z, _q.clone(), sxz, sy, sxz, 0.82 + rand() * 0.3);
    if (collide && this.collision && rad > 0.45 && !k.small) this.collision.addCircle(x, z, rad * 0.75, y, y + k.size.y * sy, { type: 'cc0', name });
    return it;
  }

  // ------------------------------------------------------------------ 2. boulders on slopes and hills
  placeBoulders(rand) {
    const R = LAND_EXTENT;
    const want = Math.round(420 * 1.3 * this.density);
    let placed = 0, tries = 0;
    while (placed < want && tries < want * 40) {
      tries++;
      const x = (rand() * 2 - 1) * R, z = (rand() * 2 - 1) * R;
      const h = heightAt(x, z);
      if (h < 3 || h > 235) continue;
      const slope = 1 - normalAt(x, z).y;
      if (slope > 0.5) continue;
      // more rocks on steeper ground and up the volcano; clusters via noise
      const nz = this.noise.fbm(x * 0.008, z * 0.008, 3) * 0.5 + 0.5;
      const p = smoothstep(0.04, 0.3, slope) * 0.7 + smoothstep(60, 160, h) * 0.5 + smoothstep(0.55, 0.85, nz) * 0.6;
      if (rand() > p * 0.6) continue;
      if (this.excluded(x, z, 4)) continue;
      const name = BOULDERS[Math.floor(rand() * BOULDERS.length)];
      const k = this.kind(name);
      if (!k) continue;
      const scale = (0.5 + rand() * rand() * 1.4) * (k.size.y > 1.6 ? 0.7 : 1);
      const cell = Math.floor(x / 4) + ',' + Math.floor(z / 4);
      if (this.occ.get(cell) === 2) continue;
      this.placeRock(rand, name, x, z, scale, { follow: 0.7, sink: 0.12 });
      // a few pebbles around big ones
      if (scale * k.size.y > 0.9) for (let i = 0, m = Math.floor(rand() * 4); i < m; i++) {
        const a = rand() * Math.PI * 2, d = k.size.x * scale * (0.6 + rand() * 0.6);
        this.placeRock(rand, PEBBLES[Math.floor(rand() * PEBBLES.length)], x + Math.cos(a) * d, z + Math.sin(a) * d, 1.5 + rand() * 2.5, { follow: 0.9, sink: 0.2, collide: false });
      }
      placed++;
    }
    this.stats.boulders = placed;
  }

  // ------------------------------------------------------------------ 3. beaches & shallows
  placeShore(rand) {
    const want = Math.round(150 * 1.35 * this.density);
    let placed = 0, tries = 0;
    while (placed < want && tries < want * 60) {
      tries++;
      const a = rand() * Math.PI * 2;
      const r = coastRadius(a) - 80 + rand() * 200;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = heightAt(x, z);
      if (h < -1.6 || h > 3.2) continue;
      if (1 - normalAt(x, z).y > 0.3) continue;
      if (regionAt(x, z).mangroves > 0.4) continue; // no surf boulders on the mud flats
      if (this.excluded(x, z, 3)) continue;
      const nz = this.noise.noise(x * 0.02, z * 0.02) * 0.5 + 0.5;
      if (rand() > 0.25 + nz * 0.75) continue;
      // cluster: one bigger rock + pebbles, sometimes a slab
      const big = SHORE_ROCKS[Math.floor(rand() * SHORE_ROCKS.length)];
      const kb = this.kind(big);
      if (!kb) continue;
      const scale = big === 'coast_rocks_05' ? 0.5 + rand() * 0.5 : 0.35 + rand() * 0.6;
      this.placeRock(rand, big, x, z, scale, { follow: 0.85, sink: big === 'coast_rocks_05' ? 0.02 : 0.15 });
      for (let i = 0, m = 2 + Math.floor(rand() * 5); i < m; i++) {
        const aa = rand() * Math.PI * 2, d = 0.6 + rand() * (kb.size.x * scale + 1.5);
        this.placeRock(rand, PEBBLES[Math.floor(rand() * PEBBLES.length)], x + Math.cos(aa) * d, z + Math.sin(aa) * d, 1.2 + rand() * 3.0, { follow: 0.95, sink: 0.25, collide: false });
      }
      placed++;
    }
    // driftwood above the waterline
    let logs = 0; tries = 0;
    const wantLogs = Math.round(90 * 1.35 * this.density);
    while (logs < wantLogs && tries < wantLogs * 60) {
      tries++;
      const a = rand() * Math.PI * 2;
      const r = coastRadius(a) - 60 + rand() * 120;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = heightAt(x, z);
      if (h < 0.5 || h > 3.0 || 1 - normalAt(x, z).y > 0.15 || this.excluded(x, z, 2)) continue;
      const name = DRIFTWOOD[rand() < 0.4 ? 0 : 1 + Math.floor(rand() * 3)];
      this.placeLog(rand, name, x, z, name === 'dead_tree_trunk' ? 0.8 + rand() * 0.6 : 0.9 + rand() * 0.8);
      logs++;
    }
    this.stats.shore = placed; this.stats.driftwood = logs;
  }

  placeLog(rand, name, x, z, scale) {
    const k = this.kind(name);
    if (!k) return;
    const n = normalAt(x, z);
    _n.set(n.x, n.y, n.z);
    _q2.setFromUnitVectors(_up, _n);
    _q.copy(_q2).multiply(_q2.setFromAxisAngle(_up, rand() * Math.PI * 2).clone());
    const y = heightAt(x, z) - k.size.y * scale * 0.18;
    this.add(k, x, y, z, _q.clone(), scale, scale, scale, 0.85 + rand() * 0.25);
    if (this.collision && k.size.x * scale > 2.5) {
      // two circles along the log
      const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(_q);
      for (const f of [-0.3, 0.3]) this.collision.addCircle(x + ax.x * k.size.x * scale * f, z + ax.z * k.size.x * scale * f, Math.max(0.25, k.size.y * scale * 0.4), y, y + k.size.y * scale, { type: 'cc0', name });
    }
  }

  // ------------------------------------------------------------------ 4. jungle deadwood
  placeDeadwood(rand) {
    const R = LAND_EXTENT;
    const want = Math.round(130 * 1.3 * this.density);
    let placed = 0, tries = 0;
    while (placed < want && tries < want * 50) {
      tries++;
      const x = (rand() * 2 - 1) * R, z = (rand() * 2 - 1) * R;
      const h = heightAt(x, z);
      if (h < 6 || h > 120 || 1 - normalAt(x, z).y > 0.3 || this.excluded(x, z, 4)) continue;
      const jungle = this.noise.fbm(x * 0.006, z * 0.006, 3) * 0.5 + 0.5;
      if (rand() > smoothstep(0.35, 0.65, jungle)) continue;
      const name = JUNGLE_WOOD[Math.floor(rand() * JUNGLE_WOOD.length)];
      const k = this.kind(name);
      if (!k) continue;
      if (/stump|root/.test(name)) this.placeRock(rand, name, x, z, 0.7 + rand() * 0.5, { follow: 0.8, sink: 0.05, squash: false });
      else this.placeLog(rand, name, x, z, 0.8 + rand() * 0.5);
      placed++;
    }
    this.stats.deadwood = placed;
  }
}

// ---------------------------------------------------------------------- utils
function collectParts(root) {
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry;
    if (!isIdentity(o.matrixWorld)) g = g.clone().applyMatrix4(o.matrixWorld);
    parts.push({ geometry: g, material: o.material, name: o.material?.name || '' });
  });
  return parts;
}
// mean local z of the front-facing (+Z) surface of a cliff scan: how far its rock face sits from the pivot
function frontDepth(parts, box) {
  let sum = 0, n = 0;
  for (const p of parts) {
    const pos = p.geometry.attributes.position, nor = p.geometry.attributes.normal;
    if (!nor) continue;
    for (let i = 0; i < pos.count; i += 3) if (nor.getZ(i) > 0.5) { sum += pos.getZ(i); n++; }
  }
  return n ? sum / n : box.max.z * 0.5;
}
function isIdentity(m) { const e = m.elements; for (let i = 0; i < 16; i++) if (Math.abs(e[i] - (i % 5 === 0 ? 1 : 0)) > 1e-6) return false; return true; }

// Multiply the material colour so the texture's mean albedo moves toward `target` (both sRGB 0..1).
function tintToward(mat, mean, target, amount) {
  if (!mean || !mat.color) return;
  const lin = (v) => Math.pow(Math.max(v, 0.02), 2.2);
  const f = [0, 1, 2].map((i) => Math.pow(lin(target[i]) / lin(mean[i]), amount));
  mat.color.setRGB(clamp(f[0], 0.15, 1.6), clamp(f[1], 0.15, 1.6), clamp(f[2], 0.15, 1.6));
}

const tick = () => new Promise((r) => setTimeout(r, 0));
