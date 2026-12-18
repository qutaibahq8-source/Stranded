// Analytic island heightfield (no three.js dependency so it can run in Node for previews).
// Ashfall Island: a volcanic high island with a fringing lagoon and a barrier reef.
import { Simplex2, smoothstep, clamp, lerp } from '../util/noise.js';
import { WORLD } from '../data.js';

const N1 = new Simplex2(7);
const N2 = new Simplex2(31);
const N3 = new Simplex2(101);

const TAU = Math.PI * 2;
const gauss = (d, w) => Math.exp(-(d * d) / (w * w));
const angDist = (a, b) => { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };

// ---- special features -------------------------------------------------
export const POOL = { x: -401, z: 72, r: 17, level: 13.0 };           // freshwater pool under Silver Falls
export const FALLS = { x: -385, z: 72, top: 41, bottom: 13.0, width: 9 }; // waterfall sheet (faces west)
export const LAVA = { x: 6, z: -52, r: 16, level: 192.5 };             // lava pool in the caldera
export const AIRSTRIP = { ax: -150, az: -398, bx: 70, bz: -386, halfWidth: 16, h: 41 };
export const REEF_PASS = { angle: 0.05, width: 0.07 };                 // gap in the reef east, near the cove

// Flatten pads (x, z, radius, height, falloff)
const PADS = [
  { x: -320, z: -300, r: 24, h: 36, f: 26 },  // Bunker 7
  { x: 270, z: -432, r: 15, h: 40, f: 22 },   // Lighthouse Point
  { x: 448, z: 60, r: 34, h: 1.7, f: 22 },    // Smugglers' Cove camp (beach flat)
  { x: -228, z: 252, r: 10, h: null, f: 16 }, // rudder site: smooth only
];

function coastRadius(theta) {
  const c = Math.cos(theta), s = Math.sin(theta);
  let R = WORLD.islandRadius
    + 46 * N1.noise(c * 1.2 + 3, s * 1.2 - 7)
    + 18 * N2.noise(c * 3.3 - 1, s * 3.3 + 2)
    + 6 * N3.noise(c * 9.0, s * 9.0);
  R += 44 * gauss(angDist(theta, 1.50), 0.38);   // south: wide crash beach peninsula
  R -= 52 * gauss(angDist(theta, 0.12), 0.13);   // east: Smugglers' Cove bay
  R += 18 * gauss(angDist(theta, -2.40), 0.25);  // NW headland (bunker)
  R += 10 * gauss(angDist(theta, -1.0), 0.22);   // NE headland (lighthouse)
  return R;
}

// Cliffiness of the coast (0 = beach, 1 = sea cliff). North coast is cliffs.
function cliffAt(theta) {
  const north = gauss(angDist(theta, -1.55), 0.85);
  const west = 0.35 * gauss(angDist(theta, 3.0), 0.25);
  return clamp(north + west, 0, 1);
}

// Old lava flows: raised tongues with steep fronts (angle from the peak, half-width, length from the peak, height).
const FLOWS = [
  { a: 2.25, w: 26, len: 330, h: 7 },
  { a: -0.45, w: 20, len: 290, h: 6 },
];

// Radial drainage on the volcano flanks: meandering V/U channels from zero crossings of noise sampled in
// (angle, radius) space and stretched along the radius. Big gullies plus finer rills; side slopes stay
// walkable. The angular seam at +-pi is blended so the pattern wraps.
function volcanoGullies(x, z, dp, aP) {
  if (dp < 55 || dp > 440) return 0;
  let a = aP + 0.12 * N2.noise(x * 0.004, z * 0.004);
  a = ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  const ch = (aa, K, rk, off, wd) => 1 - smoothstep(0.0, wd, Math.abs(N3.noise(aa * K + off, dp * rk + off * 0.37)));
  const both = (K, rk, off, wd) => {
    let v = ch(a, K, rk, off, wd);
    const t = smoothstep(Math.PI - 0.5, Math.PI, a);
    if (t > 0) v = lerp(v, ch(a - TAU, K, rk, off, wd), t);
    return v;
  };
  const big = both(3.4, 0.0022, 3.1, 0.55), rill = both(7.5, 0.0035, 17.3, 0.45);
  const depthBig = 9 * smoothstep(55, 150, dp) * (1 - smoothstep(330, 430, dp));
  const depthRill = 2.2 * smoothstep(70, 160, dp) * (1 - smoothstep(300, 420, dp));
  return big * big * (3 - 2 * big) * depthBig + rill * depthRill;
}

// North coast detail: headlands and coves along the cliffs, a varying cliff height, and sea stacks.
function cliffCoastOffset(theta, cliff) {
  if (cliff < 0.05) return 0;
  const c = Math.cos(theta), s = Math.sin(theta);
  return cliff * (13 * N3.noise(c * 6.5 + 1.7, s * 6.5 - 2.1) + 5 * N1.noise(c * 17 + 4, s * 17));
}
const STACKS = [];
function initStacks() {
  // [theta, metres offshore, radius, height]
  for (const [t, off, rad, ht] of [[-1.22, 34, 11, 24], [-1.36, 52, 7, 17], [-1.63, 40, 13, 31], [-1.71, 66, 8, 14], [-1.95, 30, 10, 22], [-2.08, 48, 6, 12], [-2.62, 36, 9, 19]]) {
    const R = coastRadius(t) + cliffCoastOffset(t, cliffAt(t)) + off;
    STACKS.push({ x: Math.cos(t) * R, z: Math.sin(t) * R, r: rad, h: ht });
  }
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az;
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / (abx * abx + abz * abz), 0, 1);
  const dx = px - (ax + abx * t), dz = pz - (az + abz * t);
  return Math.sqrt(dx * dx + dz * dz);
}

// Core height function (meters). Expensive-ish: use the cached grid at runtime.
export function heightAnalytic(x, z) {
  const r = Math.sqrt(x * x + z * z);
  const theta = Math.atan2(z, x);
  const cliff = cliffAt(theta);
  const R = coastRadius(theta) + cliffCoastOffset(theta, cliff);
  const d = r / R;                       // 1 at the coastline

  // ---------- land ----------
  const inland = clamp((1 - d) * R, 0, 2000);      // meters from coast
  const beachW = lerp(38, 4, cliff);
  const beach = Math.min(inland, beachW) * lerp(0.045, 2.2, cliff);
  const hillMask = smoothstep(beachW * 0.6, beachW + 70, inland);
  const hills = hillMask * (20 + 26 * N1.fbm(x * 0.0042, z * 0.0042, 5) + 10 * N2.fbm(x * 0.011 + 9, z * 0.011, 3));
  // cliff height varies along the coast; the variation fades inland so it can't streak toward the centre
  const cliffH = 22 + (13 * N2.noise(Math.cos(theta) * 3.1 - 6, Math.sin(theta) * 3.1 + 1) + 5 * N3.noise(Math.cos(theta) * 11, Math.sin(theta) * 11)) * (1 - smoothstep(60, 200, inland));
  const plateau = cliff * smoothstep(beachW * 0.2, beachW * 1.6, inland) * cliffH;

  // volcano cone: a stratovolcano with lumpy flanks, radial erosion gullies and two old lava tongues
  const px = x - WORLD.peak.x, pz = z - WORLD.peak.z;
  const dp = Math.sqrt(px * px + pz * pz);
  const aP = Math.atan2(pz, px);
  const coneT = 1 - smoothstep(0, 430, dp);
  const lump = 1 + 0.07 * N1.noise(Math.cos(aP) * 1.4 + 5, Math.sin(aP) * 1.4 - 2) + 0.03 * N2.noise(Math.cos(aP) * 4, Math.sin(aP) * 4);
  let cone = WORLD.peak.height * Math.pow(coneT, 1.85) * (1 + (lump - 1) * smoothstep(60, 180, dp));
  cone -= volcanoGullies(x, z, dp, aP) * coneT;
  for (const f of FLOWS) {
    const lat = angDist(aP, f.a) * dp;                                   // metres sideways from the flow axis
    const w = f.w * (1 + 0.35 * N1.noise(dp * 0.015, f.a * 7));
    const along = smoothstep(WORLD.peak.craterRadius + 15, WORLD.peak.craterRadius + 70, dp) * (1 - smoothstep(f.len - 22, f.len, dp + 10 * N2.noise(lat * 0.05, f.a)));
    cone += f.h * Math.exp(-(lat * lat) / (w * w)) * along;
  }
  // crater
  const rim = WORLD.peak.craterRadius;
  const craterDepth = 56;
  cone -= craterDepth * (1 - smoothstep(rim * 0.45, rim * 1.05, dp));
  cone += 6 * gauss(dp - rim, 10); // raised rim lip

  let land = beach + Math.max(hills + plateau, 0) * 1.0 + cone * smoothstep(0, 60, inland + 30);
  // gentle micro relief
  land += 1.2 * N2.noise(x * 0.05, z * 0.05) * hillMask;

  // ---------- sea floor ----------
  const outside = Math.max(0, r - R);
  const lagoon = -0.25 - 3.4 * smoothstep(0, 95, outside) + 0.9 * N2.fbm(x * 0.012, z * 0.012, 3);
  const reefR = WORLD.reefRadius + 14 * N1.noise(Math.cos(theta) * 4, Math.sin(theta) * 4);
  const reefGap = gauss(angDist(theta, REEF_PASS.angle), REEF_PASS.width);
  const reefCrest = -0.35 - 3.2 * reefGap + 0.25 * N3.noise(x * 0.06, z * 0.06);
  const reefW = 22;
  const reefMask = gauss(r - reefR, reefW);
  let sea = lerp(lagoon, Math.max(lagoon, reefCrest), reefMask);
  const beyond = smoothstep(reefR + 10, reefR + 120, r);
  sea = lerp(sea, -55 - 25 * smoothstep(900, 1400, r), beyond);
  // cliffs plunge straight into deeper water
  sea -= cliff * 3.5 * (1 - smoothstep(0, 40, outside)) * (1 - beyond);

  let h = lerp(sea, land, smoothstep(1.015, 0.985, d));
  // fallen blocks and talus at the foot of the cliffs
  if (cliff > 0.2 && outside < 45 && outside > 0) {
    const talus = gauss(outside - 9, 11) * (1.2 + 2.4 * Math.max(0, N1.noise(x * 0.09, z * 0.09))) + 1.6 * Math.max(0, N3.noise(x * 0.23, z * 0.23) - 0.25);
    h += talus * cliff;
  }
  // sea stacks off the north cliffs
  if (!STACKS.length) initStacks();
  for (const st of STACKS) {
    const dx = x - st.x, dz = z - st.z;
    const dd = Math.sqrt(dx * dx + dz * dz);
    if (dd > st.r + 22) continue;
    const ang = Math.atan2(dz, dx);
    const rr = st.r * (1 + 0.22 * N1.noise(Math.cos(ang) * 1.3 + st.x * 0.01, Math.sin(ang) * 1.3) + 0.08 * N2.noise(Math.cos(ang) * 4, Math.sin(ang) * 4 + st.z));
    const top = st.h + 2.5 * N3.noise(x * 0.06, z * 0.06) - 3 * smoothstep(0.3 * rr, rr, dd);
    const body = 1 - smoothstep(rr * 0.86, rr * 1.04, dd);
    const apron = gauss(dd - rr * 1.05, 5) * (0.8 + 1.2 * Math.max(0, N1.noise(x * 0.15, z * 0.15)));
    h = Math.max(h, lerp(h, top, body)) + apron * (1 - body) * 0.9;
  }

  // ---------- authored features ----------
  for (const p of PADS) {
    const dd = Math.hypot(x - p.x, z - p.z);
    const w = 1 - smoothstep(p.r, p.r + p.f, dd);
    if (w <= 0) continue;
    const target = p.h == null ? h : p.h;
    h = lerp(h, target, w);
  }
  // airstrip
  {
    const ds = distToSegment(x, z, AIRSTRIP.ax, AIRSTRIP.az, AIRSTRIP.bx, AIRSTRIP.bz);
    const w = 1 - smoothstep(AIRSTRIP.halfWidth, AIRSTRIP.halfWidth + 28, ds);
    if (w > 0) h = lerp(h, AIRSTRIP.h, w);
  }
  // west plateau and Silver Falls: a basalt step with the pool at its foot
  {
    const dxp = x - (FALLS.x + 46), dzp = z - FALLS.z;
    const plateauD = Math.sqrt(dxp * dxp * 0.55 + dzp * dzp);
    const plat = (1 - smoothstep(48, 70, plateauD)) * smoothstep(FALLS.x - 1, FALLS.x + 3, x);
    if (plat > 0) h = Math.max(h, lerp(h, FALLS.top + 1.5 + 2 * N2.noise(x * 0.04, z * 0.04), plat));
    // the cliff face: sharp edge along x = FALLS.x
    const edge = smoothstep(FALLS.x - 3, FALLS.x + 2, x) * (1 - smoothstep(30, 44, Math.abs(z - FALLS.z)));
    if (edge > 0 && x < FALLS.x + 40) h = Math.max(h, lerp(h, FALLS.top, edge));
    // the plunge pool: raise a rim around it, then carve the bowl
    const dpool = Math.hypot(x - POOL.x, z - POOL.z);
    if (dpool < POOL.r + 16) {
      const tRim = 1 - smoothstep(POOL.r + 2, POOL.r + 15, dpool);
      h = Math.max(h, lerp(h, POOL.level + 0.8, tRim));
      const floor = POOL.level - 3.4 * (1 - smoothstep(0, POOL.r, dpool));
      const tIn = 1 - smoothstep(POOL.r - 4, POOL.r + 1, dpool);
      h = lerp(h, floor, tIn);
    }
    // outflow stream bed toward the west coast
    const sx0 = POOL.x - POOL.r - 2;
    const ds = distToSegment(x, z, sx0, POOL.z, POOL.x - 140, POOL.z - 8);
    const sw = 1 - smoothstep(2.5, 9, ds);
    if (sw > 0 && x < POOL.x - 6) {
      const along = clamp((sx0 - x) / 120, 0, 1);
      const bed = lerp(POOL.level - 0.35, -0.5, Math.pow(along, 0.85));
      h = lerp(h, Math.min(h, bed), sw);
    }
  }
  // lava pool depression inside the crater
  {
    const dl = Math.hypot(x - LAVA.x, z - LAVA.z);
    const w = 1 - smoothstep(LAVA.r * 0.6, LAVA.r + 10, dl);
    if (w > 0) h = lerp(h, Math.min(h, LAVA.level - 1.5), w);
  }
  return h;
}

// ---- cached grid -------------------------------------------------------
export const GRID = { half: 800, step: 2.5 };
GRID.n = Math.round((GRID.half * 2) / GRID.step) + 1; // samples per side

let grid = null;
export function buildGrid(onProgress) {
  const n = GRID.n;
  grid = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    const z = -GRID.half + j * GRID.step;
    for (let i = 0; i < n; i++) grid[j * n + i] = heightAnalytic(-GRID.half + i * GRID.step, z);
    if (onProgress && (j & 31) === 0) onProgress(j / n);
  }
  return grid;
}
export function getGrid() { return grid; }

// Bilinear height lookup that matches the rendered mesh closely.
export function heightAt(x, z) {
  if (!grid) return heightAnalytic(x, z);
  const fx = (x + GRID.half) / GRID.step, fz = (z + GRID.half) / GRID.step;
  const n = GRID.n;
  if (fx < 0 || fz < 0 || fx >= n - 1 || fz >= n - 1) return heightAnalytic(x, z);
  const i = Math.floor(fx), j = Math.floor(fz);
  const tx = fx - i, tz = fz - j;
  const a = grid[j * n + i], b = grid[j * n + i + 1], c = grid[(j + 1) * n + i], d = grid[(j + 1) * n + i + 1];
  // match the triangle split used by the mesh (diagonal from (i,j+1) to (i+1,j))
  if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
  return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
}

export function normalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
  const e = 1.0;
  const hx = heightAt(x + e, z) - heightAt(x - e, z);
  const hz = heightAt(x, z + e) - heightAt(x, z - e);
  const nx = -hx, ny = 2 * e, nz = -hz;
  const l = Math.hypot(nx, ny, nz);
  out.x = nx / l; out.y = ny / l; out.z = nz / l;
  return out;
}

export function slopeAt(x, z) { return 1 - normalAt(x, z).y; } // 0 flat .. 1 vertical

export function inPool(x, z) { return Math.hypot(x - POOL.x, z - POOL.z) < POOL.r + 1.5; }

// Water surface height at x,z (sea level, or pool level inside the falls pool).
export function waterLevelAt(x, z) { return inPool(x, z) ? POOL.level : 0; }

export function isFreshWater(x, z) {
  if (inPool(x, z)) return true;
  // the stream below the pool
  const ds = distToSegment(x, z, POOL.x - POOL.r - 2, POOL.z, POOL.x - 120, POOL.z - 7);
  return ds < 4 && heightAt(x, z) > 0.2;
}

export function surfaceAt(x, z) {
  const h = heightAt(x, z);
  if (h < waterLevelAt(x, z) - 0.05) return 'water';
  const s = slopeAt(x, z);
  if (s > 0.45 || h > 150) return 'rock';
  if (h < 3.2) return 'sand';
  return 'grass';
}

// Biome color (sRGB 0..1) + roughness for a terrain sample. Used by the mesh and the map.
export function biomeAt(x, z, h, slope) {
  const n = N3.fbm(x * 0.03, z * 0.03, 3) * 0.5 + 0.5;
  const n2 = N2.noise(x * 0.11, z * 0.11) * 0.5 + 0.5;
  let r, g, b, rough = 0.92;
  // jungle floor
  const jr = lerp(0.20, 0.33, n), jg = lerp(0.30, 0.40, n), jb = lerp(0.10, 0.16, n);
  // sand
  const sr = lerp(0.78, 0.86, n2), sg = lerp(0.70, 0.77, n2), sb = lerp(0.53, 0.60, n2);
  // rock
  const rr = lerp(0.30, 0.40, n), rg = lerp(0.29, 0.37, n), rb = lerp(0.28, 0.34, n);
  // sand -> grass by height
  const tSand = 1 - smoothstep(2.4 + n * 1.6, 4.6 + n * 2.0, h);
  r = lerp(jr, sr, tSand); g = lerp(jg, sg, tSand); b = lerp(jb, sb, tSand);
  // wet sand near waterline
  const wet = 1 - smoothstep(0.15, 0.9, h);
  if (wet > 0 && h > -0.4) { r = lerp(r, 0.56, wet); g = lerp(g, 0.49, wet); b = lerp(b, 0.37, wet); rough = lerp(rough, 0.38, wet); }
  // underwater: pale coral sand with darker patches toward the reef
  if (h < -0.4) {
    const coral = smoothstep(0.55, 0.8, N1.noise(x * 0.05, z * 0.05) * 0.5 + 0.5) * smoothstep(-4.5, -0.6, h);
    r = lerp(0.86, 0.55, coral); g = lerp(0.80, 0.42, coral); b = lerp(0.66, 0.40, coral);
  }
  // rock on slopes
  const tRock = smoothstep(0.32, 0.5, slope + (n - 0.5) * 0.12);
  r = lerp(r, rr, tRock); g = lerp(g, rg, tRock); b = lerp(b, rb, tRock);
  // volcanic ash higher up
  const tAsh = smoothstep(105, 160, h + n * 20);
  r = lerp(r, 0.27 + n * 0.08, tAsh); g = lerp(g, 0.24 + n * 0.05, tAsh); b = lerp(b, 0.22 + n * 0.04, tAsh);
  // oxidized red scoria near the crater rim
  const dp = Math.hypot(x - WORLD.peak.x, z - WORLD.peak.z);
  const tScoria = (1 - smoothstep(40, 120, dp)) * smoothstep(150, 200, h) * n2;
  r = lerp(r, 0.42, tScoria); g = lerp(g, 0.22, tScoria); b = lerp(b, 0.15, tScoria);
  // crater floor: black basalt
  const tBasalt = 1 - smoothstep(20, 50, dp);
  r = lerp(r, 0.10, tBasalt); g = lerp(g, 0.09, tBasalt); b = lerp(b, 0.09, tBasalt);
  // packed dirt at camps and the airstrip
  const dirt = dirtAt(x, z);
  if (dirt > 0) { r = lerp(r, 0.43, dirt); g = lerp(g, 0.35, dirt); b = lerp(b, 0.25, dirt); }
  return [r, g, b, rough];
}

// Terrain material control masks (0..1) for the splat shader:
// [dirt (camps, airstrip), jungle floor vs open grass, red scoria near the crater rim, coral patches on the lagoon floor]
export function ctrlAt(x, z, h) {
  const dirt = dirtAt(x, z);
  const n = N3.fbm(x * 0.006, z * 0.006, 3) * 0.5 + 0.5;
  const nf = N2.noise(x * 0.05, z * 0.05) * 0.5 + 0.5;
  // jungle floor fills the lower and middle slopes; open grassy glades break it up, more of them up high
  const jungle = smoothstep(0.38, 0.58, n + nf * 0.12 + (h < 70 ? 0.1 : -0.12) - (h < 9 ? 0.25 : 0));
  const dp = Math.hypot(x - WORLD.peak.x, z - WORLD.peak.z);
  const scoria = (1 - smoothstep(40, 130, dp)) * smoothstep(140, 195, h) * (0.4 + 0.6 * nf) + (1 - smoothstep(18, 40, dp)) * 0.6;
  const coral = smoothstep(0.5, 0.78, N1.noise(x * 0.05, z * 0.05) * 0.5 + 0.5) * smoothstep(-5.5, -0.8, h) * (h < -0.5 ? 1 : 0);
  return [dirt, jungle, Math.min(1, scoria), coral];
}

function dirtAt(x, z) {
  let w = 0;
  const ds = distToSegment(x, z, AIRSTRIP.ax, AIRSTRIP.az, AIRSTRIP.bx, AIRSTRIP.bz);
  w = Math.max(w, 1 - smoothstep(AIRSTRIP.halfWidth - 4, AIRSTRIP.halfWidth + 4, ds));
  for (const p of PADS) {
    if (p.h == null || p.h < 3) continue;
    w = Math.max(w, 0.8 * (1 - smoothstep(p.r * 0.5, p.r + 4, Math.hypot(x - p.x, z - p.z))));
  }
  return w * (0.75 + 0.25 * N1.noise(x * 0.2, z * 0.2));
}
