// Static collision world.
//  - Structures (any mesh) are rasterized into a sparse 0.25 m grid holding walkable floor heights
//    and vertical wall spans. Works for arbitrary Blender geometry: docks, bunkers, stairs.
//  - Trees and rocks are vertical circles in a coarse spatial hash.
//  - Ground height = max(terrain, highest floor below the feet + step).
import * as THREE from 'three';
import { heightAt } from './heightfield.js';

const CELL = 0.25;
const key = (i, j) => (i + 40000) * 80000 + (j + 40000);

export class CollisionWorld {
  constructor() {
    this.cells = new Map(); // key -> { floors: number[], walls: [min,max][] }
    this.circles = new Map(); // coarse key -> [{x,z,r,y0,y1,ref}]
    this.circleCell = 8;
    this.dynamic = []; // movable colliders: { x, z, r, y0, y1 }
    this.boxes = [];   // what the player builds: turned boxes and ramps that can be taken away again
    this.boxHash = new Map();
  }

  // A box turned by yaw about the vertical. ramp: its top rises from y0 at local -z to y1 at +z. solid: blocks walking.
  addBox({ x, z, yaw = 0, hx, hz, y0, y1, ramp = false, solid = true, walkable = true, ref = null, thick = 0.2 }) {
    const b = { x, z, yaw, c: Math.cos(yaw), s: Math.sin(yaw), hx, hz, y0, y1, ramp, solid, walkable, ref, thick, active: true, R: Math.hypot(hx, hz, (y1 - y0) / 2) + 0.05, keys: [] };
    const r = Math.hypot(hx, hz) + 0.6;
    for (let j = Math.floor((z - r) / 4); j <= Math.floor((z + r) / 4); j++) for (let i = Math.floor((x - r) / 4); i <= Math.floor((x + r) / 4); i++) { const k = key(i, j); if (!this.boxHash.has(k)) this.boxHash.set(k, []); this.boxHash.get(k).push(b); b.keys.push(k); }
    this.boxes.push(b);
    return b;
  }
  removeBox(b) {
    for (const k of b.keys) { const l = this.boxHash.get(k), i = l ? l.indexOf(b) : -1; if (i >= 0) l.splice(i, 1); if (l && !l.length) this.boxHash.delete(k); }
    const i = this.boxes.indexOf(b); if (i >= 0) this.boxes.splice(i, 1);
  }
  _boxes(x, z) { return this.boxes.length ? this.boxHash.get(key(Math.floor(x / 4), Math.floor(z / 4))) : null; }
  // height of the top of box b at (x, z), or null beside it
  _top(b, x, z, grow = 0) {
    const dx = x - b.x, dz = z - b.z, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
    if (Math.abs(lx) > b.hx + grow || Math.abs(lz) > b.hz + grow) return null;
    return b.ramp ? b.y0 + (b.y1 - b.y0) * Math.min(1, Math.max(0, (lz + b.hz) / (2 * b.hz))) : b.y1;
  }
  // first box on a ray: { t, box } or null
  rayBoxes(from, dir, maxDist, skip = null) {
    let best = null, bt = maxDist;
    for (const b of this.boxes) {
      if (!b.active || b === skip) continue;
      const my = (b.y0 + b.y1) / 2, px = b.x - from.x, py = my - from.y, pz = b.z - from.z, t = Math.max(0, Math.min(maxDist, px * dir.x + py * dir.y + pz * dir.z));
      if ((px - dir.x * t) ** 2 + (py - dir.y * t) ** 2 + (pz - dir.z * t) ** 2 > b.R * b.R) continue;
      const ox = -px * b.c + pz * b.s, oz = -px * b.s - pz * b.c, dx = dir.x * b.c - dir.z * b.s, dz = dir.x * b.s + dir.z * b.c;
      if (b.ramp) { // walk along it: the sheet of a roof or a flight of stairs
        for (let q = Math.max(0, t - b.R); q < Math.min(bt, t + b.R); q += 0.06) { const lx = ox + dx * q, lz = oz + dz * q; if (Math.abs(lx) > b.hx || Math.abs(lz) > b.hz) continue; const y = from.y + dir.y * q, top = b.y0 + (b.y1 - b.y0) * (lz + b.hz) / (2 * b.hz); if (y <= top && y >= top - b.thick) { bt = q; best = b; break; } }
        continue;
      }
      let lo = 0, hi = bt, ok = true;
      for (const [o, d, a, c] of [[ox, dx, -b.hx, b.hx], [from.y, dir.y, b.y0, b.y1], [oz, dz, -b.hz, b.hz]]) {
        if (Math.abs(d) < 1e-7) { if (o < a || o > c) { ok = false; break; } continue; }
        let t0 = (a - o) / d, t1 = (c - o) / d; if (t0 > t1) { const q = t0; t0 = t1; t1 = q; }
        lo = Math.max(lo, t0); hi = Math.min(hi, t1); if (lo > hi) { ok = false; break; }
      }
      if (ok && lo < bt) { bt = lo; best = b; }
    }
    return best ? { t: bt, box: best } : null;
  }

  _cell(i, j, create) {
    const k = key(i, j);
    let c = this.cells.get(k);
    if (!c && create) { c = { floors: [], walls: [] }; this.cells.set(k, c); }
    return c;
  }

  // Rasterize every mesh under `object` (after it is placed in the world).
  addMesh(object, { walkable = true, solid = true, minWall = 0.25 } = {}) {
    object.updateMatrixWorld(true);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    object.traverse((o) => {
      if (!o.isMesh || o.userData.noCollide) return;
      const g = o.geometry;
      const pos = g.attributes.position;
      const idx = g.index;
      const tris = idx ? idx.count / 3 : pos.count / 3;
      const m = o.matrixWorld;
      for (let t = 0; t < tris; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(m);
        b.fromBufferAttribute(pos, i1).applyMatrix4(m);
        c.fromBufferAttribute(pos, i2).applyMatrix4(m);
        e1.subVectors(b, a); e2.subVectors(c, a); n.crossVectors(e1, e2);
        const area = n.length();
        if (area < 1e-6) continue;
        n.divideScalar(area);
        if (Math.abs(n.y) > 0.6) { if (walkable && n.y > 0) this._rasterFloor(a, b, c); else if (walkable && n.y < 0) this._rasterFloor(a, c, b); }
        else if (solid) this._rasterWall(a, b, c, minWall);
      }
    });
  }

  _rasterFloor(a, b, c) {
    const minX = Math.min(a.x, b.x, c.x), maxX = Math.max(a.x, b.x, c.x);
    const minZ = Math.min(a.z, b.z, c.z), maxZ = Math.max(a.z, b.z, c.z);
    const i0 = Math.floor(minX / CELL), i1 = Math.floor(maxX / CELL), j0 = Math.floor(minZ / CELL), j1 = Math.floor(maxZ / CELL);
    const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(d) < 1e-9) return;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = (i + 0.5) * CELL, pz = (j + 0.5) * CELL;
      const w0 = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / d;
      const w1 = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / d;
      const w2 = 1 - w0 - w1;
      const eps = -0.08;
      if (w0 < eps || w1 < eps || w2 < eps) continue;
      const y = w0 * a.y + w1 * b.y + w2 * c.y;
      const cell = this._cell(i, j, true);
      if (!cell.floors.some((f) => Math.abs(f - y) < 0.05)) cell.floors.push(y);
    }
  }

  _rasterWall(a, b, c, minWall) {
    // sample the triangle surface; mark cells with a vertical span
    // resolution follows the XZ footprint (walls only need XZ coverage + a y span per cell)
    const xz = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
    const len = Math.max(xz(a, b), xz(b, c), xz(c, a));
    const steps = Math.min(400, Math.max(2, Math.ceil(len / (CELL * 0.7))));
    const touched = new Map();
    for (let u = 0; u <= steps; u++) for (let v = 0; v <= steps - u; v++) {
      const s = u / steps, t = v / steps, r = 1 - s - t;
      const x = a.x * r + b.x * s + c.x * t, y = a.y * r + b.y * s + c.y * t, z = a.z * r + b.z * s + c.z * t;
      const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
      const k = key(i, j);
      let span = touched.get(k);
      if (!span) { span = [y, y, i, j]; touched.set(k, span); }
      else { if (y < span[0]) span[0] = y; if (y > span[1]) span[1] = y; }
    }
    for (const [, [y0, y1, i, j]] of touched) {
      if (y1 - y0 < 0.02 && minWall > 0) {
        // thin horizontal-ish slice of a steep triangle: still a wall, give it thickness
      }
      const cell = this._cell(i, j, true);
      let merged = false;
      for (const w of cell.walls) {
        if (y0 <= w[1] + 0.3 && y1 >= w[0] - 0.3) { w[0] = Math.min(w[0], y0); w[1] = Math.max(w[1], y1); merged = true; break; }
      }
      if (!merged) cell.walls.push([y0, y1]);
    }
  }

  addCircle(x, z, r, y0, y1, ref = null) {
    const cc = this.circleCell;
    const c = { x, z, r, y0, y1, ref, active: true };
    const i0 = Math.floor((x - r) / cc), i1 = Math.floor((x + r) / cc), j0 = Math.floor((z - r) / cc), j1 = Math.floor((z + r) / cc);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = key(i, j);
      if (!this.circles.has(k)) this.circles.set(k, []);
      this.circles.get(k).push(c);
    }
    return c;
  }

  // Highest walkable surface under (x,z) that is not above feetY + step.
  groundAt(x, z, feetY = 1e9, step = 0.55) {
    let g = heightAt(x, z);
    const c = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (c) for (const f of c.floors) if (f <= feetY + step && f > g) g = f;
    const bx = this._boxes(x, z);
    if (bx) for (const b of bx) { if (!b.active || !b.walkable) continue; const t = this._top(b, x, z); if (t != null && t <= feetY + step && t > g) g = t; }
    return g;
  }
  // Is there a structure floor directly under the point (for footstep surface sounds)?
  onStructure(x, z, feetY) {
    const bx = this._boxes(x, z);
    if (bx) for (const b of bx) { const t = b.active && b.walkable ? this._top(b, x, z) : null; if (t != null && Math.abs(t - feetY) < 0.3) return true; }
    const c = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!c) return false;
    return c.floors.some((f) => Math.abs(f - feetY) < 0.3);
  }

  // Push a vertical capsule (feet at y, height h, radius r) out of walls and circles. Mutates pos.
  resolve(pos, r, h, step = 0.5) {
    let hit = false;
    const y0 = pos.y + step, y1 = pos.y + h;
    // walls from the voxel grid
    const ci = Math.floor(pos.x / CELL), cj = Math.floor(pos.z / CELL);
    const rc = Math.ceil(r / CELL) + 1;
    for (let pass = 0; pass < 2; pass++) {
      let pushX = 0, pushZ = 0, count = 0;
      for (let j = cj - rc; j <= cj + rc; j++) for (let i = ci - rc; i <= ci + rc; i++) {
        const c = this.cells.get(key(i, j));
        if (!c || !c.walls.length) continue;
        let blocks = false;
        for (const w of c.walls) if (w[1] > y0 && w[0] < y1) { blocks = true; break; }
        if (!blocks) continue;
        // closest point of the cell square to the capsule center
        const minx = i * CELL, maxx = minx + CELL, minz = j * CELL, maxz = minz + CELL;
        const qx = Math.max(minx, Math.min(pos.x, maxx)), qz = Math.max(minz, Math.min(pos.z, maxz));
        let dx = pos.x - qx, dz = pos.z - qz;
        const d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d < 1e-4) { dx = pos.x - (minx + CELL / 2); dz = pos.z - (minz + CELL / 2); const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; pushX += dx * r; pushZ += dz * r; }
        else { pushX += (dx / d) * (r - d); pushZ += (dz / d) * (r - d); }
        count++;
      }
      if (!count) break;
      hit = true;
      const l = Math.hypot(pushX, pushZ);
      const maxPush = r;
      const s = l > maxPush ? maxPush / l : 1;
      pos.x += pushX * s; pos.z += pushZ * s;
    }
    // circles
    const cc = this.circleCell;
    const list = this.circles.get(key(Math.floor(pos.x / cc), Math.floor(pos.z / cc)));
    if (list) for (const c of list) {
      if (!c.active || c.y1 < y0 || c.y0 > y1) continue;
      const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), m = r + c.r;
      if (d < m && d > 1e-5) { pos.x += (dx / d) * (m - d); pos.z += (dz / d) * (m - d); hit = true; }
    }
    for (const c of this.dynamic) {
      if (!c.active || c.y1 < y0 || c.y0 > y1) continue;
      const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), m = r + c.r;
      if (d < m && d > 1e-5) { pos.x += (dx / d) * (m - d); pos.z += (dz / d) * (m - d); hit = true; }
    }
    // built walls: out through the nearest face
    const bx = this._boxes(pos.x, pos.z);
    if (bx) for (const b of bx) {
      if (!b.active || !b.solid || b.ramp || b.y1 < y0 || b.y0 > y1) continue;
      const dx = pos.x - b.x, dz = pos.z - b.z; let lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
      const qx = Math.max(-b.hx, Math.min(b.hx, lx)), qz = Math.max(-b.hz, Math.min(b.hz, lz)), ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
      if (d >= r) continue;
      if (d > 1e-5) { lx = qx + ex / d * r; lz = qz + ez / d * r; }
      else if (b.hx - Math.abs(lx) < b.hz - Math.abs(lz)) lx = Math.sign(lx || 1) * (b.hx + r); else lz = Math.sign(lz || 1) * (b.hz + r);
      pos.x = b.x + lx * b.c + lz * b.s; pos.z = b.z - lx * b.s + lz * b.c; hit = true;
    }
    return hit;
  }

  // Is the segment blocked by terrain, walls or circles? Returns hit distance or -1.
  raycast(from, dir, maxDist, { terrain = true, walls = true, circles = true, step = 0.3 } = {}) {
    const bh = walls && this.boxes.length ? this.rayBoxes(from, dir, maxDist) : null, bt = bh ? bh.t : -1;
    const steps = Math.ceil((bh ? bt : maxDist) / step);
    let px = from.x, py = from.y, pz = from.z;
    for (let s = 1; s <= steps; s++) {
      const t = s * step;
      px = from.x + dir.x * t; py = from.y + dir.y * t; pz = from.z + dir.z * t;
      if (terrain && py < heightAt(px, pz)) return t;
      if (walls) {
        const c = this.cells.get(key(Math.floor(px / CELL), Math.floor(pz / CELL)));
        if (c) {
          for (const w of c.walls) if (py >= w[0] - 0.05 && py <= w[1] + 0.05) return t;
          for (const f of c.floors) if (Math.abs(py - f) < 0.08) return t;
        }
      }
      if (circles && (s & 1) === 0) {
        const cc = this.circleCell;
        const list = this.circles.get(key(Math.floor(px / cc), Math.floor(pz / cc)));
        if (list) for (const c of list) {
          if (!c.active || py < c.y0 || py > c.y1) continue;
          if ((px - c.x) ** 2 + (pz - c.z) ** 2 < c.r * c.r) return t;
        }
      }
    }
    return bt;
  }
}
