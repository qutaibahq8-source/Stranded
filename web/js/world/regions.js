// Planting plans for the new land: the plantation's palm rows and the mangrove stands.
// Deterministic and shared, so the vegetation (canopies) and the prop roots agree on every tree.
import { heightAt, slopeAt, regionAt, coastRadius, inPool } from './heightfield.js';
import { mulberry32 } from '../util/noise.js';
import { POIS } from '../data.js';

// Clearings where nothing is planted (buildings, yards, boardwalks). Kept here, not in the place builders,
// because the vegetation is planted before the buildings go up.
export const CLEARINGS = [
  { x: 566, z: 336, r: 30 },   // copra estate: the manager's house and yard
  { x: 604, z: 318, r: 15 },   // copra estate: drying sheds
  { x: 592, z: 356, r: 9 },    // copra estate: water tower
  { x: -600, z: 324, r: 30 },  // stilt village
  { x: -716, z: 372, r: 24 },  // trawler wreck
];
const cleared = (x, z, pad = 0) => CLEARINGS.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + pad) ** 2);

// The copra estate: a rotated block of coconut palms on a triangular grid. Palms were planted ~9 m apart
// in the 1920s; a cyclone and seventy years of neglect left gaps, leaners and self-sown seedlings.
export const ESTATE = { x: 610, z: 372, rot: 0.5, halfL: 175, halfW: 120, spacing: 10.5 };
let _rows = null;
export function plantationPalms() {
  if (_rows) return _rows;
  const rand = mulberry32(1931);
  const out = [];
  const c = Math.cos(ESTATE.rot), s = Math.sin(ESTATE.rot);
  const dz = ESTATE.spacing * 0.866;
  for (let v = -ESTATE.halfW, row = 0; v <= ESTATE.halfW; v += dz, row++) {
    for (let u = -ESTATE.halfL + (row & 1) * ESTATE.spacing * 0.5; u <= ESTATE.halfL; u += ESTATE.spacing) {
      const x = ESTATE.x + u * c - v * s + (rand() - 0.5) * 1.4;
      const z = ESTATE.z + u * s + v * c + (rand() - 0.5) * 1.4;
      const gap = rand();
      if (gap < 0.13) continue;                                  // lost to the cyclone
      if (regionAt(x, z).plantation < 0.55) continue;
      const h = heightAt(x, z);
      if (h < 2.4 || h > 22 || slopeAt(x, z) > 0.14) continue;
      if (Math.hypot(x, z) > coastRadius(Math.atan2(z, x)) - 22) continue;
      if (cleared(x, z, 3)) continue;
      out.push({ x, z, h, s: 0.86 + rand() * 0.2, rot: rand() * Math.PI * 2, lean: gap < 0.2 ? 0.12 + rand() * 0.1 : rand() * 0.04, leanDir: rand() * Math.PI * 2 });
    }
  }
  _rows = out;
  return out;
}

// Mangroves: a stand of trees on prop roots over the mud, thinning toward the creeks and the open flats.
let _mang = null;
export function mangroveTrees() {
  if (_mang) return _mang;
  const rand = mulberry32(4471);
  const out = [];
  const grid = new Map();
  const key = (x, z) => Math.floor(x / 8) + ',' + Math.floor(z / 8);
  const near = (x, z, d) => {
    const ci = Math.floor(x / 8), cj = Math.floor(z / 8);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const t of grid.get(i + ',' + j) || []) if ((t.x - x) ** 2 + (t.z - z) ** 2 < d * d) return true;
    return false;
  };
  const poi = POIS.filter((p) => p.region === 'mangroves');
  for (let tries = 0; tries < 40000 && out.length < 1150; tries++) {
    const a = 2.64 + (rand() - 0.5) * 0.62, r = 520 + rand() * 300;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const reg = regionAt(x, z).mangroves;
    if (reg < 0.45) continue;
    const h = heightAt(x, z);
    if (h < -0.55 || h > 2.2 || inPool(x, z)) continue;
    // denser on the higher mud, sparse seaward
    if (rand() > (0.3 + 0.7 * Math.min(1, (h + 0.6) / 1.2)) * reg) continue;
    if (cleared(x, z, 2) || poi.some((p) => Math.hypot(x - p.x, z - p.z) < p.radius * 0.35)) continue;
    if (near(x, z, 4.6)) continue;
    const t = { x, z, h, s: 0.42 + rand() * 0.22, rot: rand() * Math.PI * 2, roots: 7 + Math.floor(rand() * 6), seed: rand() };
    out.push(t);
    (grid.get(key(x, z)) || grid.set(key(x, z), []).get(key(x, z))).push(t);
  }
  _mang = out;
  return out;
}
