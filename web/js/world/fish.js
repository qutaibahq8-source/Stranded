// Fish you can catch. Ten species from the reefs, lagoons, creeks and streams of the central South
// Pacific live where they would: mullet and bonefish on the sand flats, goatfish over the lagoon floor,
// parrotfish, surgeonfish and peacock groupers on the reef, trevally cruising the edge and the drop-off
// (giant trevally in the reef pass), mangrove jacks in the creeks and jungle perch in the pool under the
// falls. Schools are spawned around the player where the water suits them, swim between waypoints that
// keep them in their depth range, and bolt when you come too close, run, splash or fire a shot.
// Each species is one instanced mesh: a lofted body with fins, eyes and a painted skin (scales, stripes,
// bars, spots), and a travelling body wave in the vertex shader that bends more toward the tail.
// The fishing gear (fishing.js) takes fish out of their schools to bite a hook, swim into a trap or be
// shown in your hand.
import * as THREE from 'three';
import { heightAt, waterLevelAt, regionAt, reefRadius, inPool, POOL, REEF_PASS } from './heightfield.js';
import { mulberry32 } from '../util/noise.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _v = new THREE.Vector3();
// a colour at zero alpha, so canvas gradients fade out without going grey
const clear = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},0)`; };

// ================================================================== species
// Shapes are for a fish 1 unit long (snout at z = +0.5, tail tip at z = -0.5). prof: body stations
// [s, top, bottom, half-width], s from the snout (0) to the end of the tail stalk (1). tail: caudal fin
// length (share of the whole fish), half-spread and fork depth (0 square .. 1 deeply forked; < 0 rounded).
// dorsal / anal: [s, height] outlines. pect: [s, height on the flank (-1 belly .. 1 back), length, width].
// eye: [s, height (share of the body above the midline), radius]. k: weight (g) = k × length (cm)³.
// Habitat weights: flats (sand under 1.7 m), lagoon, reef (the crest and its slopes), dropoff (deep water
// outside the reef), mangrove (the creeks), pool (fresh water under the falls).
export const FISH = {
  mullet: {
    name: 'Fringelip mullet', min: 0.3, max: 2.2, k: 0.0115,
    prof: [[0, 0.004, 0.004, 0.004], [0.03, 0.028, 0.026, 0.027], [0.1, 0.058, 0.05, 0.05], [0.25, 0.082, 0.066, 0.058], [0.45, 0.086, 0.068, 0.054], [0.7, 0.062, 0.05, 0.034], [0.88, 0.037, 0.03, 0.018], [1, 0.031, 0.027, 0.012]],
    tail: [0.16, 0.085, 0.42], dorsal: [[0.42, 0], [0.43, 0.052], [0.47, 0.04], [0.51, 0], [0.7, 0], [0.71, 0.045], [0.76, 0.02], [0.79, 0]],
    anal: [[0.68, 0], [0.69, 0.042], [0.76, 0.018], [0.8, 0]], pect: [0.21, 0.25, 0.1, 0.028], pelvic: 0.42, eye: [0.07, 0.4, 0.022],
    metal: 0.55, rough: 0.32, fin: '#8f9a9c', finEdge: '#5a6466',
    hab: { flats: 3, mangrove: 2.4, lagoon: 0.6 }, depth: [0.35, 4], layer: 'surface', school: [5, 12], cruise: 0.45, burst: 3.2, wary: 1.2,
    bite: 0.25, fight: 0.7, trap: 2.5,
    paint(P) {
      P.fillV([[0, '#36433f'], [0.3, '#5d6a67'], [0.45, '#b5bfbf'], [0.7, '#d9dfdc'], [1, '#eef0ec']]);
      for (let i = 0; i < 7; i++) P.band(0.22 + i * 0.055, 0.235 + i * 0.055, '#2c3532', 0.22, 0.15, 1);
      P.scales(9, '#1d2624', 0.14, 0.12, 1, 0, 0.75);
      P.head('#4b5753', 0.35);
    },
  },
  bonefish: {
    name: 'Bonefish', min: 0.8, max: 5.5, k: 0.0105,
    prof: [[0, 0.004, 0.006, 0.004], [0.04, 0.024, 0.03, 0.022], [0.12, 0.054, 0.054, 0.04], [0.3, 0.079, 0.073, 0.05], [0.5, 0.079, 0.068, 0.045], [0.72, 0.054, 0.045, 0.03], [0.9, 0.031, 0.028, 0.016], [1, 0.025, 0.023, 0.011]],
    tail: [0.2, 0.12, 0.68], dorsal: [[0.38, 0], [0.39, 0.095], [0.44, 0.07], [0.52, 0.025], [0.55, 0]],
    anal: [[0.78, 0], [0.79, 0.03], [0.84, 0.012], [0.86, 0]], pect: [0.22, -0.35, 0.085, 0.022], pelvic: 0.5, eye: [0.08, 0.32, 0.024],
    metal: 0.72, rough: 0.24, fin: '#9aa6a8', finEdge: '#4d5759',
    hab: { flats: 2 }, depth: [0.3, 2.6], layer: 'bottom', school: [2, 6], cruise: 0.5, burst: 4.2, wary: 1.7,
    bite: 1.0, fight: 1.55, trap: 0,
    paint(P) {
      P.fillV([[0, '#4d6266'], [0.32, '#7d9195'], [0.45, '#c6cfd2'], [0.75, '#e3e8e8'], [1, '#f2f4f2']]);
      for (let i = 0; i < 8; i++) P.band(0.1 + i * 0.042, 0.112 + i * 0.042, '#2f3d40', 0.35, 0.12, 1);
      P.scales(8, '#22302f', 0.1, 0.1, 1, 0, 0.8);
      P.snout('#262c2d', 0.045);
    },
  },
  goatfish: {
    name: 'Yellowstripe goatfish', min: 0.12, max: 0.75, k: 0.0125,
    prof: [[0, 0.004, 0.004, 0.004], [0.04, 0.034, 0.024, 0.025], [0.12, 0.064, 0.044, 0.04], [0.3, 0.084, 0.054, 0.047], [0.5, 0.079, 0.05, 0.042], [0.72, 0.054, 0.035, 0.028], [0.9, 0.032, 0.025, 0.015], [1, 0.027, 0.022, 0.01]],
    tail: [0.18, 0.1, 0.5], dorsal: [[0.33, 0], [0.34, 0.075], [0.4, 0.04], [0.45, 0], [0.6, 0], [0.61, 0.04], [0.67, 0.02], [0.7, 0]],
    anal: [[0.65, 0], [0.66, 0.035], [0.72, 0.015], [0.74, 0]], pect: [0.21, 0.0, 0.075, 0.022], pelvic: 0.34, eye: [0.075, 0.5, 0.022], barbels: 0.06,
    metal: 0.28, rough: 0.4, fin: '#efe3b4', finEdge: '#e8c255', tailCol: '#f0c23e',
    hab: { flats: 1.5, lagoon: 1.4, reef: 0.6, mangrove: 0.3 }, depth: [0.4, 6], layer: 'bottom', school: [4, 10], cruise: 0.35, burst: 2.6, wary: 0.8,
    bite: 1.2, fight: 0.45, trap: 2,
    paint(P) {
      P.fillV([[0, '#a9a98b'], [0.35, '#d5d3bf'], [0.55, '#f1eee2'], [1, '#f6f4ec']]);
      P.band(0.43, 0.52, '#f2c234', 0.95, 0.05, 1);
      P.spot(0.36, 0.475, 0.035, '#1a1812', 0.9);
      P.scales(8, '#6a6650', 0.1, 0.1, 1, 0, 0.6);
    },
  },
  parrotfish: {
    name: 'Steephead parrotfish', min: 0.5, max: 3.8, k: 0.02,
    prof: [[0, 0.03, 0.006, 0.02], [0.03, 0.072, 0.03, 0.04], [0.1, 0.13, 0.075, 0.06], [0.3, 0.158, 0.12, 0.074], [0.5, 0.15, 0.11, 0.068], [0.72, 0.1, 0.075, 0.045], [0.9, 0.055, 0.045, 0.022], [1, 0.05, 0.04, 0.015]],
    tail: [0.17, 0.135, 0.32, true], dorsal: [[0.18, 0], [0.2, 0.042], [0.5, 0.045], [0.78, 0.05], [0.81, 0]],
    anal: [[0.6, 0], [0.62, 0.042], [0.8, 0.045], [0.82, 0]], pect: [0.27, 0.05, 0.11, 0.045], pelvic: 0.36, eye: [0.1, 0.42, 0.02], beak: '#cfe8de',
    metal: 0.06, rough: 0.42, fin: '#2f8f9a', finEdge: '#e07a5f', tailCol: '#2c8794',
    hab: { reef: 2.6, lagoon: 1, dropoff: 0.4 }, depth: [0.8, 12], layer: 'mid', school: [1, 4], cruise: 0.4, burst: 2.8, wary: 1.0,
    bite: 0.35, fight: 0.85, trap: 0.5,
    paint(P) {
      P.fillV([[0, '#1f6f68'], [0.4, '#2f9483'], [0.7, '#4bae95'], [1, '#7cc4a6']]);
      P.scales(11, '#e8906c', 0.45, 0.18, 1, 0, 1, true);
      P.line([[0.0, 0.62], [0.05, 0.6], [0.12, 0.66]], '#e47e66', 5, 0.85);
      P.line([[0.02, 0.45], [0.08, 0.4], [0.13, 0.42]], '#e47e66', 4, 0.8);
      P.head('#3fa58f', 0.25);
    },
  },
  manini: {
    name: 'Convict surgeonfish', min: 0.1, max: 0.45, k: 0.03,
    prof: [[0, 0.01, 0.008, 0.008], [0.05, 0.08, 0.05, 0.024], [0.15, 0.18, 0.13, 0.038], [0.35, 0.22, 0.19, 0.043], [0.55, 0.2, 0.18, 0.038], [0.75, 0.13, 0.11, 0.027], [0.92, 0.045, 0.04, 0.012], [1, 0.04, 0.035, 0.009]],
    tail: [0.16, 0.11, 0.15], dorsal: [[0.2, 0], [0.24, 0.038], [0.6, 0.042], [0.84, 0.036], [0.87, 0]],
    anal: [[0.45, 0], [0.48, 0.036], [0.84, 0.032], [0.87, 0]], pect: [0.24, 0.0, 0.085, 0.04], pelvic: 0.3, eye: [0.11, 0.42, 0.025],
    metal: 0.15, rough: 0.4, fin: '#e2dcb8', finEdge: '#b9ae78',
    hab: { reef: 2.6, lagoon: 1.2, flats: 0.6 }, depth: [0.5, 10], layer: 'mid', school: [6, 16], cruise: 0.3, burst: 2.2, wary: 1.0,
    bite: 0.5, fight: 0.4, trap: 2,
    paint(P) {
      P.fillV([[0, '#b9bb9c'], [0.4, '#dcddcb'], [1, '#eeeee4']]);
      for (const s of [0.1, 0.27, 0.43, 0.59, 0.75]) P.bar(s, 0.028, '#141516', 0.95, 0.02, 0.98);
      P.bar(0.9, 0.022, '#141516', 0.9, 0.05, 0.32); P.bar(0.9, 0.022, '#141516', 0.9, 0.68, 0.95);
      P.scales(7, '#5e604a', 0.07, 0.1, 1, 0, 1);
    },
  },
  bluefin: {
    name: 'Bluefin trevally', min: 0.8, max: 8.5, k: 0.019,
    prof: [[0, 0.006, 0.008, 0.006], [0.04, 0.05, 0.04, 0.025], [0.12, 0.11, 0.085, 0.045], [0.3, 0.15, 0.12, 0.054], [0.5, 0.13, 0.11, 0.047], [0.72, 0.07, 0.06, 0.03], [0.9, 0.022, 0.02, 0.012], [1, 0.018, 0.016, 0.009]],
    tail: [0.22, 0.16, 0.7], dorsal: [[0.27, 0], [0.28, 0.04], [0.34, 0.02], [0.37, 0], [0.4, 0], [0.41, 0.075], [0.47, 0.04], [0.74, 0.018], [0.76, 0]],
    anal: [[0.5, 0], [0.51, 0.062], [0.56, 0.035], [0.74, 0.016], [0.76, 0]], pect: [0.24, 0.0, 0.16, 0.028], pelvic: 0.3, eye: [0.08, 0.36, 0.026], scutes: true,
    metal: 0.6, rough: 0.27, fin: '#2b78d0', finEdge: '#163f7a',
    hab: { reef: 1.2, lagoon: 0.8, dropoff: 2, flats: 0.35 }, depth: [0.7, 25], layer: 'mid', school: [1, 4], cruise: 0.8, burst: 5, wary: 0.9,
    bite: 1.4, fight: 1.5, trap: 0,
    paint(P) {
      P.fillV([[0, '#3f5f6e'], [0.3, '#6c7c7a'], [0.45, '#b4bfc5'], [0.8, '#dde3e6'], [1, '#eef1f2']]);
      P.head('#76724f', 0.4);
      P.spots(55, 1.6, 3.2, '#16233a', 0.85, 0.05, 0.6, 0.08, 0.5, 11);
      P.scales(8, '#203540', 0.1, 0.15, 1, 0, 0.6);
    },
  },
  grouper: {
    name: 'Peacock grouper', min: 0.4, max: 3.2, k: 0.0165,
    prof: [[0, 0.01, 0.022, 0.012], [0.04, 0.05, 0.062, 0.036], [0.12, 0.1, 0.09, 0.06], [0.3, 0.13, 0.11, 0.07], [0.5, 0.125, 0.1, 0.062], [0.72, 0.09, 0.075, 0.045], [0.9, 0.06, 0.05, 0.025], [1, 0.055, 0.048, 0.018]],
    tail: [0.17, 0.1, -1], dorsal: [[0.25, 0], [0.27, 0.035], [0.55, 0.04], [0.65, 0.06], [0.85, 0.055], [0.88, 0]],
    anal: [[0.65, 0], [0.67, 0.05], [0.78, 0.06], [0.85, 0.03], [0.86, 0]], pect: [0.25, -0.1, 0.12, 0.06], pelvic: 0.32, eye: [0.08, 0.5, 0.022],
    metal: 0.04, rough: 0.55, fin: '#26304a', finEdge: '#f0f0ea', finSpots: '#5ab0ea',
    hab: { reef: 1.6, lagoon: 0.3 }, depth: [1, 20], layer: 'bottom', school: [1, 1], cruise: 0.22, burst: 2.6, wary: 0.6, home: true,
    bite: 1.3, fight: 1.05, trap: 0.4,
    paint(P) {
      P.fillV([[0, '#1c2233'], [0.5, '#2a3249'], [1, '#384058']]);
      for (const s of [0.52, 0.64, 0.76, 0.88]) P.bar(s, 0.035, '#5b6478', 0.35, 0.05, 0.95);
      P.spots(240, 1.5, 2.6, '#58aee8', 0.95, 0, 1, 0, 1, 23, '#0d1220');
    },
  },
  jack: {
    name: 'Mangrove jack', min: 0.4, max: 5.5, k: 0.0175,
    prof: [[0, 0.006, 0.01, 0.006], [0.04, 0.045, 0.045, 0.03], [0.12, 0.1, 0.08, 0.05], [0.3, 0.135, 0.105, 0.06], [0.5, 0.125, 0.1, 0.055], [0.72, 0.08, 0.065, 0.038], [0.9, 0.045, 0.04, 0.02], [1, 0.04, 0.035, 0.014]],
    tail: [0.17, 0.11, 0.2], dorsal: [[0.28, 0], [0.3, 0.05], [0.55, 0.045], [0.62, 0.035], [0.75, 0.055], [0.85, 0.04], [0.87, 0]],
    anal: [[0.66, 0], [0.68, 0.055], [0.8, 0.04], [0.84, 0]], pect: [0.24, -0.05, 0.11, 0.035], pelvic: 0.32, eye: [0.08, 0.45, 0.024],
    metal: 0.2, rough: 0.4, fin: '#b55a32', finEdge: '#5c2a16',
    hab: { mangrove: 2.4 }, depth: [0.45, 4], layer: 'mid', school: [1, 3], cruise: 0.4, burst: 3.6, wary: 1.0,
    bite: 1.35, fight: 1.35, trap: 1,
    paint(P) {
      P.fillV([[0, '#5a2a1a'], [0.35, '#8a4a2c'], [0.6, '#b98068'], [1, '#d9b3a2']]);
      P.scales(9, '#3a1a10', 0.3, 0.1, 1, 0, 0.85);
    },
  },
  perch: {
    name: 'Jungle perch', min: 0.15, max: 1.3, k: 0.017,
    prof: [[0, 0.006, 0.008, 0.006], [0.04, 0.045, 0.04, 0.025], [0.12, 0.095, 0.08, 0.04], [0.3, 0.125, 0.105, 0.045], [0.5, 0.115, 0.095, 0.04], [0.72, 0.075, 0.06, 0.028], [0.9, 0.042, 0.036, 0.016], [1, 0.038, 0.032, 0.012]],
    tail: [0.18, 0.11, 0.45], dorsal: [[0.3, 0], [0.31, 0.065], [0.45, 0.035], [0.5, 0.02], [0.55, 0.05], [0.73, 0.03], [0.75, 0]],
    anal: [[0.6, 0], [0.61, 0.045], [0.76, 0.02], [0.78, 0]], pect: [0.23, -0.05, 0.085, 0.03], pelvic: 0.33, eye: [0.075, 0.42, 0.034], tailSpots: true,
    metal: 0.45, rough: 0.33, fin: '#a7aea2', finEdge: '#5d6357',
    hab: { pool: 1 }, depth: [0.35, 5], layer: 'mid', school: [3, 7], cruise: 0.35, burst: 3, wary: 1.1,
    bite: 1.2, fight: 0.8, trap: 2,
    paint(P) {
      P.fillV([[0, '#5f6650'], [0.35, '#8d9282'], [0.5, '#c4c9c3'], [1, '#e6e8e2']]);
      P.scaleSpots(10, '#3b3a2c', 0.55, 0.12, 0.95, 0.05, 0.7);
    },
  },
  gt: {
    name: 'Giant trevally', min: 8, max: 42, k: 0.019,
    prof: [[0, 0.01, 0.01, 0.008], [0.04, 0.07, 0.045, 0.03], [0.12, 0.135, 0.09, 0.05], [0.3, 0.165, 0.125, 0.06], [0.5, 0.14, 0.115, 0.052], [0.72, 0.075, 0.065, 0.032], [0.9, 0.024, 0.022, 0.013], [1, 0.02, 0.018, 0.01]],
    tail: [0.21, 0.17, 0.72], dorsal: [[0.27, 0], [0.28, 0.035], [0.34, 0.02], [0.37, 0], [0.4, 0], [0.41, 0.08], [0.47, 0.04], [0.74, 0.018], [0.76, 0]],
    anal: [[0.5, 0], [0.51, 0.065], [0.56, 0.035], [0.74, 0.016], [0.76, 0]], pect: [0.24, 0.0, 0.17, 0.03], pelvic: 0.3, eye: [0.075, 0.4, 0.022], scutes: true,
    metal: 0.5, rough: 0.32, fin: '#3c4248', finEdge: '#15181b',
    hab: { dropoff: 0.35, reef: 0.12 }, pass: 2.2, depth: [2, 40], layer: 'mid', school: [1, 2], cruise: 0.9, burst: 5.5, wary: 0.7,
    bite: 0.9, fight: 2.4, trap: 0, rare: true,
    paint(P) {
      P.fillV([[0, '#2f363c'], [0.35, '#59626a'], [0.55, '#a6adb2'], [1, '#d4d8da']]);
      P.spots(14, 1.5, 2.6, '#0f1215', 0.7, 0.05, 0.7, 0.1, 0.45, 7);
      P.scales(9, '#14191c', 0.12, 0.1, 1, 0, 0.7);
    },
  },
};
export const FISH_IDS = Object.keys(FISH);
for (const id of FISH_IDS) FISH[id].id = id;

// weight (kg) -> length (m), and body depth (m) at that length
export function fishLength(id, kg) { return Math.cbrt((kg * 1000) / FISH[id].k) / 100; }
function depthFrac(sp) { let m = 0; for (const p of sp.prof) m = Math.max(m, p[1] + p[2]); return m; }

// What kind of water is at (x, z)? null on land or in water too shallow for fish.
export function habitatAt(x, z) {
  const lvl = waterLevelAt(x, z), floor = heightAt(x, z), depth = lvl - floor;
  if (depth < 0.3) return null;
  if (inPool(x, z)) return { kind: 'pool', depth, lvl, floor, pass: false };
  const r = Math.hypot(x, z), th = Math.atan2(z, x), rr = reefRadius(th);
  const pass = Math.abs(angDiff(th, REEF_PASS.angle)) < REEF_PASS.width * 0.7 && Math.abs(r - rr) < 70;
  let kind;
  if (r > rr + 14) kind = depth > 5 ? 'dropoff' : 'reef';
  else if (Math.abs(r - rr) < 38) kind = 'reef';
  else if (regionAt(x, z).mangroves > 0.5) kind = 'mangrove';
  else if (depth < 1.7) kind = 'flats';
  else kind = 'lagoon';
  return { kind, depth, lvl, floor, pass };
}

// Weighted pick of a species for a habitat. weightFn(sp) scales each (bite rate, trap appetite ...).
export function pickSpecies(hab, rand = Math.random, weightFn = null) {
  if (!hab) return null;
  let tot = 0;
  const w = [];
  for (const id of FISH_IDS) {
    const sp = FISH[id];
    let v = sp.hab[hab.kind] || 0;
    if (hab.pass && sp.pass) v += sp.pass;
    if (v <= 0 || hab.depth < sp.depth[0]) continue;
    if (weightFn) v *= weightFn(sp, id);
    if (v <= 0) continue;
    w.push([id, v]); tot += v;
  }
  let r = rand() * tot;
  for (const [id, v] of w) { if ((r -= v) <= 0) return id; }
  return w.length ? w[w.length - 1][0] : null;
}

// Weights lean small: most fish are average, a few are big.
export function rollWeight(id, rand = Math.random, cap = 1) {
  const sp = FISH[id];
  const hi = sp.min + (sp.max - sp.min) * cap;
  return sp.min * Math.pow(hi / sp.min, Math.pow(rand(), 1.7));
}

// ================================================================== skin
// One 512 × 256 painted texture per species: the body (u along the fish, v from the back round to the
// belly, both sides alike) in the top 176 rows; dorsal, anal, tail, pectoral fins and the eye below.
const TW = 512, TH = 256, BH = 176;
const FIN = { dorsal: [0, 178, 190, 76], anal: [192, 178, 126, 76], caudal: [320, 178, 126, 76], pect: [448, 178, 64, 44], eye: [448, 224, 32, 32], barbel: [482, 226, 28, 28] };

function skinTexture(sp, seed) {
  const cv = document.createElement('canvas');
  cv.width = TW; cv.height = TH;
  const c = cv.getContext('2d');
  const rand = mulberry32(seed);
  const X = (s) => s * TW, Y = (vn) => vn * BH;
  const P = {
    fillV(stops) {
      const g = c.createLinearGradient(0, 0, 0, BH);
      for (const [o, col] of stops) g.addColorStop(o, col);
      c.fillStyle = g; c.fillRect(0, 0, TW, BH);
    },
    band(v0, v1, col, a = 1, s0 = 0, s1 = 1) {
      c.globalAlpha = a; c.fillStyle = col;
      const f = (v1 - v0) * BH * 0.35;
      const g = c.createLinearGradient(0, Y(v0), 0, Y(v1));
      g.addColorStop(0, clear(col)); g.addColorStop(Math.min(0.49, f / ((v1 - v0) * BH)), col);
      g.addColorStop(Math.max(0.51, 1 - f / ((v1 - v0) * BH)), col); g.addColorStop(1, clear(col));
      c.fillStyle = g; c.fillRect(X(s0), Y(v0), X(s1) - X(s0), Y(v1) - Y(v0));
      c.globalAlpha = 1;
    },
    bar(s, w, col, a = 1, v0 = 0, v1 = 1) {
      c.globalAlpha = a; c.fillStyle = col;
      c.beginPath();
      const x0 = X(s - w / 2), x1 = X(s + w / 2), wob = (k) => Math.sin(k * 7 + s * 40) * 2;
      c.moveTo(x0 + wob(0), Y(v0));
      for (let i = 1; i <= 8; i++) c.lineTo(x0 + wob(i), Y(v0 + (v1 - v0) * i / 8));
      for (let i = 8; i >= 0; i--) c.lineTo(x1 + wob(i + 3), Y(v0 + (v1 - v0) * i / 8));
      c.closePath(); c.fill(); c.globalAlpha = 1;
    },
    spot(s, vn, r, col, a = 1) { c.globalAlpha = a; c.fillStyle = col; c.beginPath(); c.ellipse(X(s), Y(vn), r * TW * 0.5, r * BH, 0, 0, TAU); c.fill(); c.globalAlpha = 1; },
    spots(n, r0, r1, col, a, s0, s1, v0, v1, sd, rim = null) {
      const R = mulberry32(seed * 7 + sd);
      for (let i = 0; i < n; i++) {
        const x = X(s0 + (s1 - s0) * R()), y = Y(v0 + (v1 - v0) * R()), r = r0 + (r1 - r0) * R();
        if (rim) { c.globalAlpha = a * 0.8; c.fillStyle = rim; c.beginPath(); c.arc(x, y, r * 1.6, 0, TAU); c.fill(); }
        c.globalAlpha = a; c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
      }
      c.globalAlpha = 1;
    },
    // overlapping scale rows: crescents opening toward the head, or (edge) light scale rims
    scales(cells, col, a, s0, s1, v0, v1, edge = false) {
      const sz = TW / (cells * 8);
      c.strokeStyle = col; c.lineWidth = edge ? 1.6 : 1.1; c.globalAlpha = a;
      for (let y = Y(v0), row = 0; y < Y(v1); y += sz * 0.8, row++) {
        for (let x = X(s0) + (row & 1) * sz * 0.5; x < X(s1); x += sz) {
          c.beginPath(); c.arc(x, y, sz * 0.62, -1.05, 1.05); c.stroke();
        }
      }
      c.globalAlpha = 1;
    },
    scaleSpots(cells, col, a, s0, s1, v0, v1) {
      const sz = TW / (cells * 8);
      c.fillStyle = col;
      for (let y = Y(v0), row = 0; y < Y(v1); y += sz * 0.8, row++) {
        for (let x = X(s0) + (row & 1) * sz * 0.5; x < X(s1); x += sz) {
          c.globalAlpha = a * (0.6 + 0.4 * rand()); c.beginPath(); c.ellipse(x - sz * 0.15, y, sz * 0.26, sz * 0.2, 0, 0, TAU); c.fill();
        }
      }
      c.globalAlpha = 1;
    },
    line(pts, col, w, a = 1) {
      c.globalAlpha = a; c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round';
      c.beginPath(); pts.forEach(([s, v], i) => (i ? c.lineTo(X(s), Y(v)) : c.moveTo(X(s), Y(v)))); c.stroke(); c.globalAlpha = 1;
    },
    head(col, a) { const g = c.createLinearGradient(0, 0, X(0.24), 0); g.addColorStop(0, col); g.addColorStop(1, clear(col)); c.globalAlpha = a; c.fillStyle = g; c.fillRect(0, 0, X(0.24), BH); c.globalAlpha = 1; },
    snout(col, len) { c.fillStyle = col; c.fillRect(0, 0, X(len), BH); },
  };
  sp.paint(P);
  // gill cover, lateral line, mouth and a soft darkening along the dorsal ridge
  c.globalAlpha = 0.35; c.strokeStyle = '#0c0f10'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(X(0.19), Y(0.12)); c.quadraticCurveTo(X(0.235), Y(0.5), X(0.19), Y(0.86)); c.stroke();
  c.globalAlpha = 0.25; c.lineWidth = 1.4; c.beginPath(); c.moveTo(X(0.2), Y(0.3)); c.bezierCurveTo(X(0.45), Y(0.24), X(0.7), Y(0.42), X(1), Y(0.48)); c.stroke();
  if (sp.scutes) { c.globalAlpha = 0.45; c.lineWidth = 5; c.beginPath(); c.moveTo(X(0.74), Y(0.47)); c.lineTo(X(1), Y(0.49)); c.stroke(); }
  c.globalAlpha = 0.7; c.lineWidth = 2; c.beginPath(); c.moveTo(X(0), Y(0.56)); c.lineTo(X(0.035), Y(0.6)); c.stroke();
  if (sp.beak) { c.globalAlpha = 1; c.fillStyle = sp.beak; c.fillRect(0, Y(0.42), X(0.03), Y(0.3)); }
  c.globalAlpha = 1;
  const dg = c.createLinearGradient(0, 0, 0, Y(0.12)); dg.addColorStop(0, 'rgba(0,0,0,0.35)'); dg.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = dg; c.fillRect(0, 0, TW, Y(0.12));
  // fins: membrane colour toward an edge colour, with rays
  for (const k of ['dorsal', 'anal', 'caudal', 'pect']) {
    const [x, y, w, h] = FIN[k];
    const base = k === 'caudal' && sp.tailCol ? sp.tailCol : sp.fin;
    const g = k === 'caudal' ? c.createLinearGradient(x, 0, x + w, 0) : c.createLinearGradient(0, y + h, 0, y);
    g.addColorStop(0, base); g.addColorStop(0.75, base); g.addColorStop(1, sp.finEdge);
    c.fillStyle = g; c.fillRect(x, y, w, h);
    if (sp.finSpots) { const R = mulberry32(seed + k.length); c.fillStyle = sp.finSpots; for (let i = 0; i < w * h / 60; i++) { c.beginPath(); c.arc(x + R() * w, y + R() * h, 1.3, 0, TAU); c.fill(); } }
    c.strokeStyle = 'rgba(0,0,0,0.28)'; c.lineWidth = 1;
    if (k === 'caudal') for (let i = 0; i <= 14; i++) { c.beginPath(); c.moveTo(x, y + h / 2); c.lineTo(x + w, y + (h * i) / 14); c.stroke(); }
    else for (let i = 0; i < w; i += 6) { c.beginPath(); c.moveTo(x + i, y + h); c.lineTo(x + i + 3, y); c.stroke(); }
  }
  if (sp.tailSpots) { const [x, y, w, h] = FIN.caudal; c.fillStyle = '#121212'; c.beginPath(); c.ellipse(x + w * 0.7, y + h * 0.2, w * 0.14, h * 0.1, 0, 0, TAU); c.fill(); c.beginPath(); c.ellipse(x + w * 0.7, y + h * 0.8, w * 0.14, h * 0.1, 0, 0, TAU); c.fill(); }
  // eye: dark pupil in a gold or silver iris with a catch-light
  {
    const [x, y, w] = FIN.eye, cx = x + w / 2, cy = y + w / 2, r = w / 2 - 1;
    const iris = sp.id === 'grouper' ? '#6a4a2a' : sp.id === 'jack' ? '#c06a3a' : sp.id === 'parrotfish' ? '#c08a3a' : '#c9b46a';
    c.fillStyle = '#1a1a14'; c.fillRect(x, y, w, w);
    c.fillStyle = iris; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill();
    c.fillStyle = '#050505'; c.beginPath(); c.arc(cx, cy, r * 0.62, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.arc(cx - r * 0.25, cy - r * 0.25, r * 0.16, 0, TAU); c.fill();
  }
  { const [x, y, w, h] = FIN.barbel; c.fillStyle = '#efe6c0'; c.fillRect(x, y, w, h); }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 4;
  return tex;
}

// ================================================================== shape
function profAt(sp, s) {
  const p = sp.prof;
  let i = 0;
  while (i < p.length - 2 && s > p[i + 1][0]) i++;
  const a = p[i], b = p[i + 1];
  const t = clamp((s - a[0]) / (b[0] - a[0]), 0, 1);
  // Catmull-Rom between the stations for a smooth outline
  const a0 = p[Math.max(0, i - 1)], b1 = p[Math.min(p.length - 1, i + 2)];
  const cr = (k) => {
    const p0 = a0[k], p1 = a[k], p2 = b[k], p3 = b1[k];
    return Math.max(0.002, 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t));
  };
  return [cr(1), cr(2), cr(3)];
}
function outlineAt(list, s) {
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1];
    if (s >= a[0] && s <= b[0]) return lerp(a[1], b[1], (s - a[0]) / Math.max(1e-6, b[0] - a[0]));
  }
  return 0;
}

function fishGeometry(sp) {
  const T = sp.tail[0], BL = 1 - T, z = (s) => 0.5 - s * BL;
  const P = [], N = [], U = [], I = [];
  const NS = 30, NA = 18;
  const uv = (u, v) => U.push(u / TW, v / TH);
  // body: lofted elliptical sections, denser at the snout and the tail stalk
  for (let i = 0; i <= NS; i++) {
    const s = 0.5 - 0.5 * Math.cos((Math.PI * i) / NS);
    const [top, bot, wid] = profAt(sp, s);
    for (let j = 0; j < NA; j++) {
      const ph = (j / NA) * TAU, c = Math.cos(ph), sn = Math.sin(ph);
      const y = c >= 0 ? top * c : bot * c;
      // laterally compressed sections are slightly flat-sided
      const x = wid * Math.sign(sn) * Math.pow(Math.abs(sn), 0.8);
      P.push(x, y, z(s)); N.push(0, 0, 0);
      uv(s * (TW - 1), ((1 - c) / 2) * (BH - 1));
    }
  }
  const nose = P.length / 3; P.push(0, 0, 0.502); N.push(0, 0, 0); uv(0, BH * 0.5);
  const back = P.length / 3; P.push(0, 0, z(1) - 0.002); N.push(0, 0, 0); uv(TW - 1, BH * 0.5);
  for (let i = 0; i < NS; i++) for (let j = 0; j < NA; j++) {
    const a = i * NA + j, b = i * NA + ((j + 1) % NA), c2 = a + NA, d = b + NA;
    I.push(a, c2, b, b, c2, d);
  }
  for (let j = 0; j < NA; j++) { I.push(nose, j, (j + 1) % NA); I.push(back, NS * NA + ((j + 1) % NA), NS * NA + j); }
  // smooth normals for the body
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  body.setIndex(I.slice());
  body.computeVertexNormals();
  const bn = body.attributes.normal.array;
  // the triangle winding above faces inward or outward depending on side; make every normal point out
  for (let k = 0; k < P.length / 3; k++) {
    const px = P[k * 3], py = P[k * 3 + 1];
    let nx = bn[k * 3], ny = bn[k * 3 + 1], nz = bn[k * 3 + 2];
    if (nx * px + ny * py < 0 && k < nose) { nx = -nx; ny = -ny; nz = -nz; }
    if (k === nose) { nx = 0; ny = 0; nz = 1; }
    if (k === back) { nx = 0; ny = 0; nz = -1; }
    N[k * 3] = nx; N[k * 3 + 1] = ny; N[k * 3 + 2] = nz;
  }
  // a flat piece (fins, eyes): vertices with one normal; the material is double-sided
  const flat = (verts, uvs, tris, n) => {
    const o = P.length / 3;
    for (let k = 0; k < verts.length; k++) { P.push(...verts[k]); N.push(...n); U.push(uvs[k][0] / TW, uvs[k][1] / TH); }
    for (const t of tris) I.push(o + t[0], o + t[1], o + t[2]);
  };
  // dorsal and anal fins along the midline
  const finStrip = (list, up, rect) => {
    const s0 = list[0][0], s1 = list[list.length - 1][0], n = 16;
    const verts = [], uvs = [], tris = [];
    const [rx, ry, rw, rh] = rect;
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n, [top, bot] = profAt(sp, s), h = outlineAt(list, s);
      const base = up ? top * 0.96 : -bot * 0.96;
      verts.push([0, base, z(s)], [0, base + (up ? h : -h), z(s)]);
      const u = rx + (rw * i) / n;
      uvs.push([u, ry + rh], [u, ry + rh - rh * clamp(h / 0.07, 0.15, 1)]);
      if (i) { const a = (i - 1) * 2; tris.push([a, a + 2, a + 1], [a + 1, a + 2, a + 3]); }
    }
    flat(verts, uvs, tris, [1, 0, 0]);
  };
  finStrip(sp.dorsal, true, FIN.dorsal);
  finStrip(sp.anal, false, FIN.anal);
  // caudal fin from the tail stalk: forked, lunate (fork with curved lobes), emarginate or rounded
  {
    const [len, spread, fork, lunate] = sp.tail;
    const zp = z(1) + 0.004, [pt, pb] = profAt(sp, 1);
    const n = 14, verts = [], uvs = [], tris = [];
    const [rx, ry, rw, rh] = FIN.caudal;
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = 1 - 2 * t;              // +1 top lobe .. -1 bottom lobe
      let ox, oy;
      if (fork < 0) { const ang = a * 1.1; ox = len * (0.62 + 0.38 * Math.cos(ang)); oy = spread * Math.sin(ang) * 1.05; }
      else {
        const notch = 1 - fork * (1 - Math.abs(a)) ** (lunate ? 0.6 : 1);
        ox = len * notch; oy = spread * a * (lunate ? 1 - 0.15 * (1 - Math.abs(a)) : 1);
        if (Math.abs(a) > 0.92) ox = len * (lunate ? 1.04 : 1);
      }
      verts.push([0, lerp(pt, -pb, t) * 0.9, zp], [0, oy, zp - ox]);
      uvs.push([rx, ry + rh * t], [rx + rw, ry + rh * t]);
      if (i) { const k = (i - 1) * 2; tris.push([k, k + 2, k + 1], [k + 1, k + 2, k + 3]); }
    }
    flat(verts, uvs, tris, [1, 0, 0]);
  }
  // pectoral and pelvic fins, one each side, angled back from the body
  {
    const [ps, ph, pl, pw] = sp.pect, [top, bot, wid] = profAt(sp, ps);
    const yb = ph >= 0 ? top * ph : bot * ph, xb = wid * Math.sqrt(Math.max(0.05, 1 - (yb / (yb >= 0 ? top : bot)) ** 2));
    const [rx, ry, rw, rh] = FIN.pect;
    for (const sg of [1, -1]) {
      const out = 0.42, dn = -0.25;
      const tip = (k) => [sg * (xb + pl * Math.sin(out) * k), yb + dn * pl * k - pw * 0.2 * k, z(ps) - pl * Math.cos(out) * k];
      const v = [[sg * xb, yb + pw / 2, z(ps)], [sg * xb, yb - pw / 2, z(ps)], tip(1), [tip(0.75)[0], tip(0.75)[1] + pw * 0.45, tip(0.75)[2]], [tip(0.75)[0], tip(0.75)[1] - pw * 0.45, tip(0.75)[2]]];
      const t = [[0, 1, 4], [0, 4, 3], [3, 4, 2]];
      flat(v, [[rx, ry], [rx, ry + rh], [rx + rw, ry + rh / 2], [rx + rw * 0.75, ry], [rx + rw * 0.75, ry + rh]], t, [sg * Math.cos(out) * 0.3, 0.95, 0]);
    }
    const [, pbot, pwid] = profAt(sp, sp.pelvic);
    for (const sg of [1, -1]) {
      const b = [sg * pwid * 0.35, -pbot * 0.92, z(sp.pelvic)], l = pl * 0.6;
      flat([b, [b[0], b[1], b[2] - 0.02], [b[0] + sg * l * 0.3, b[1] - l * 0.45, b[2] - l * 0.8]], [[rx, ry], [rx, ry + rh], [rx + rw, ry + rh / 2]], [[0, 1, 2]], [sg, 0, 0]);
    }
  }
  // eyes: discs on the head, facing out and a little forward
  {
    const [es, eh, er] = sp.eye, [top] = profAt(sp, es);
    const ey = top * eh;
    // sit just proud of the head across the whole disc (the head widens behind the eye)
    let ex = 0;
    for (const ds of [-1, 0, 1]) { const [, , w2] = profAt(sp, es + (ds * er) / BL); ex = Math.max(ex, w2 * Math.pow(Math.max(0.02, 1 - eh * eh), 0.4)); }
    ex += 0.0025;
    const [rx, ry, rw] = FIN.eye, cx = rx + rw / 2, cy = ry + rw / 2, rr = rw / 2 - 1;
    for (const sg of [1, -1]) {
      const v = [[sg * ex, ey, z(es)]], uvs = [[cx, cy]], t = [];
      for (let i = 0; i <= 12; i++) {
        const a = (i / 12) * TAU;
        v.push([sg * (ex - 0.004 * (1 - Math.cos(a)) * 0.5), ey + Math.sin(a) * er, z(es) + Math.cos(a) * er]);
        uvs.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
        if (i) t.push([0, i, i + 1]);
      }
      flat(v, uvs, t, [sg * 0.92, 0.2, 0.3]);
    }
  }
  // goatfish chin barbels
  if (sp.barbels) {
    const [, bot] = profAt(sp, 0.03), [bx, by, bw, bh] = FIN.barbel;
    for (const sg of [1, -1]) {
      const r = [sg * 0.006, -bot * 0.9, z(0.03)], l = sp.barbels;
      flat([r, [r[0], r[1], r[2] - 0.01], [r[0] + sg * 0.004, r[1] - l * 0.35, r[2] - l * 0.9]], [[bx, by], [bx + bw, by], [bx + bw / 2, by + bh]], [[0, 1, 2]], [sg, 0, 0]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeBoundingSphere();
  return g;
}

// ================================================================== swimming (vertex shader)
// A wave travels from head to tail with an amplitude that grows toward the tail; aSwim = (phase,
// amplitude, turn bend, -). The normal turns with the local slope of the bent body.
const FISH_GLSL = /* glsl */`
#ifdef USE_INSTANCING
attribute vec4 aSwim;
#else
uniform vec4 uSwim;
#endif
vec3 fishPose(vec3 p, inout vec3 n) {
#ifdef USE_INSTANCING
  vec4 sw = aSwim;
#else
  vec4 sw = uSwim;
#endif
  float w = smoothstep(0.3, -0.5, p.z);
  w = w * (0.25 + 0.75 * w);
  float ph = sw.x + p.z * 5.5;
  float zc = p.z - 0.08;
  float dxdz = sw.y * w * 5.5 * cos(ph) + 2.0 * sw.z * zc;
  p.x += sw.y * w * sin(ph) + sw.z * zc * zc;
  float c = inversesqrt(1.0 + dxdz * dxdz), s = dxdz * c;
  n = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);
  return p;
}
`;
const skins = new Map();
export function fishMaterial(id, opts = {}) {
  const sp = FISH[id];
  if (!skins.has(id)) skins.set(id, skinTexture(sp, 101 + FISH_IDS.indexOf(id) * 17));
  const m = new THREE.MeshStandardMaterial({ map: skins.get(id), roughness: sp.rough, metalness: sp.metal, side: THREE.DoubleSide });
  if (opts.cooked) { m.color.setRGB(0.42, 0.26, 0.13); m.metalness = 0; m.roughness = 0.75; }
  const u = { uSwim: { value: new THREE.Vector4(0, 0, 0, 0) } };
  m.userData.swim = u.uSwim.value;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + FISH_GLSL)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(normal);\nvec3 _fish = fishPose(vec3(position), objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = _fish;');
  };
  m.customProgramCacheKey = () => 'stranded-fish';
  return m;
}
const geos = new Map();
export function fishGeo(id) { if (!geos.has(id)) geos.set(id, fishGeometry(FISH[id])); return geos.get(id); }

// A single fish (in your hand, on the ground, in the trap viewer). Set mesh.userData.swim (x phase,
// y amplitude, z bend) to make it move.
export function makeFishMesh(id, kg, opts = {}) {
  const mesh = new THREE.Mesh(fishGeo(id), fishMaterial(id, opts));
  mesh.scale.setScalar(fishLength(id, kg));
  mesh.userData.swim = mesh.material.userData.swim;
  mesh.castShadow = !!opts.shadow;
  return mesh;
}

// ================================================================== the fish system
const CAP = { mullet: 40, bonefish: 18, goatfish: 36, parrotfish: 16, manini: 48, bluefin: 14, grouper: 8, jack: 12, perch: 20, gt: 4 };
const MAX_SCHOOLS = 13, MAX_FISH = 150;

export class FishSystem {
  constructor(G) {
    this.G = G;
    this.rand = mulberry32(8807);
    this.root = new THREE.Group();
    this.root.name = 'fish';
    G.scene.add(this.root);
    this.fish = [];
    this.schools = [];
    this.meshes = {};
    this.spawnT = 0;
    this.pressure = new Map();   // 40 m cells fished recently -> fewer fish there for a while
    this.pressureT = 0;
  }

  build() {
    for (const id of FISH_IDS) {
      const geo = fishGeo(id).clone();
      const n = CAP[id];
      const swim = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      swim.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aSwim', swim);
      const mesh = new THREE.InstancedMesh(geo, fishMaterial(id), n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = false; mesh.receiveShadow = false;
      mesh.count = 0; mesh.visible = false;
      mesh.name = 'fish-' + id;
      this.root.add(mesh);
      this.meshes[id] = { mesh, swim };
    }
  }

  // ------------------------------------------------------------ population
  spawnSchool(id, x, z, hab, n) {
    const sp = FISH[id], r = this.rand;
    const used = this.fish.filter((f) => f.id === id).length;
    n = Math.min(n, CAP[id] - used, MAX_FISH - this.fish.length);
    if (n <= 0) return null;
    const s = { id, sp, c: new THREE.Vector3(x, 0, z), yaw: r() * TAU, tgt: new THREE.Vector3(x, 0, z), t: 0, flee: 0, fleeDur: 1, fish: [], home: sp.home ? new THREE.Vector3(x, 0, z) : null, radius: 0.5 };
    s.c.y = this.layerY(sp, x, z, 0.1);
    // members share a size class, with some spread
    const base = rollWeight(id, r, sp.rare ? 1 : 0.85);
    const spread = Math.sqrt(n) * (sp.school[1] > 4 ? 0.55 : 0.8);
    for (let i = 0; i < n; i++) {
      const kg = clamp(base * (0.75 + r() * 0.5), sp.min, sp.max);
      const off = n === 1 ? new THREE.Vector3() : new THREE.Vector3((r() - 0.5) * 2 * spread, (r() - 0.5) * 0.3, (r() - 0.5) * 2.4 * spread);
      const f = this.makeFish(id, kg, new THREE.Vector3(x + off.x, s.c.y + off.y, z + off.z));
      f.school = s; f.off = off; f.yaw = s.yaw;
      s.fish.push(f);
      s.radius = Math.max(s.radius, Math.hypot(off.x, off.z) + f.len);
    }
    this.pickTarget(s);
    this.schools.push(s);
    return s;
  }

  makeFish(id, kg, pos) {
    const sp = FISH[id], len = fishLength(id, kg);
    const f = { id, sp, kg, len, h: depthFrac(sp) * len, pos: pos.clone(), vel: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, phase: this.rand() * TAU, amp: 0.04, bend: 0, freq: 1.5, seed: this.rand() * 100, mode: 'school', school: null, off: null };
    this.fish.push(f);
    return f;
  }

  // Height to swim at: near the bottom, mid-water or just under the surface, within the water column.
  layerY(sp, x, z, h) {
    const floor = heightAt(x, z), lvl = waterLevelAt(x, z), depth = lvl - floor;
    let y = sp.layer === 'bottom' ? floor + 0.16 + h * 0.6 : sp.layer === 'surface' ? lvl - 0.22 - h * 0.5 : floor + depth * 0.5;
    if (sp.layer !== 'bottom') y = Math.max(y, lvl - 5.5);
    const lo = floor + h * 0.7 + 0.05, hi = lvl - h * 0.7 - 0.07;
    return hi < lo ? (floor + lvl) / 2 : clamp(y, lo, hi);
  }

  okWater(sp, x, z, slack = 1) {
    const d = waterLevelAt(x, z) - heightAt(x, z);
    if (d < sp.depth[0] * slack || d > sp.depth[1] * 1.5) return false;
    return sp.hab.pool ? inPool(x, z) : !inPool(x, z);
  }

  pickTarget(s, reverse = false) {
    const sp = s.sp, r = this.rand;
    for (let k = 0; k < 9; k++) {
      const base = s.home ? Math.atan2(s.home.x - s.c.x, s.home.z - s.c.z) : s.yaw + (reverse ? Math.PI : 0);
      const a = base + (r() - 0.5) * (k < 4 ? 1.6 : 3.6), d = s.home ? 2 + r() * 4 : 5 + r() * (sp.hab.pool ? 6 : 14);
      const x = s.c.x + Math.sin(a) * d, z = s.c.z + Math.cos(a) * d;
      let ok = true;
      for (let t = 0.25; t <= 1.001 && ok; t += 0.25) ok = this.okWater(sp, lerp(s.c.x, x, t), lerp(s.c.z, z, t), 0.85);
      if (!ok) continue;
      s.tgt.set(x, 0, z);
      s.t = 6 + r() * 10;
      return;
    }
    s.tgt.set(s.c.x - Math.sin(s.yaw) * 4, 0, s.c.z - Math.cos(s.yaw) * 4);
    s.t = 3;
  }

  removeSchool(s) {
    for (const f of s.fish) if (f.school === s) this.dropFish(f);
    const i = this.schools.indexOf(s); if (i >= 0) this.schools.splice(i, 1);
  }
  dropFish(f) { const i = this.fish.indexOf(f); if (i >= 0) this.fish.splice(i, 1); f.mode = 'gone'; }

  pressureAt(x, z) { return this.pressure.get(Math.floor(x / 40) + ',' + Math.floor(z / 40)) || 0; }
  addPressure(x, z, v = 1) { const k = Math.floor(x / 40) + ',' + Math.floor(z / 40); this.pressure.set(k, (this.pressure.get(k) || 0) + v); }

  populate(ref, underwater) {
    const r = this.rand;
    // drop schools that are far behind
    for (const s of [...this.schools]) {
      if (s.fish.some((f) => f.mode !== 'school')) continue;
      if (Math.hypot(s.c.x - ref.x, s.c.z - ref.z) > 115) this.removeSchool(s);
    }
    // the jungle perch in the pool under the falls
    if (Math.hypot(ref.x - POOL.x, ref.z - POOL.z) < 80 && !this.schools.some((s) => s.id === 'perch')) {
      for (let k = 0; k < 10; k++) {
        const a = r() * TAU, d = r() * (POOL.r - 4), x = POOL.x + Math.cos(a) * d, z = POOL.z + Math.sin(a) * d;
        const hab = habitatAt(x, z);
        if (hab?.kind === 'pool') { this.spawnSchool('perch', x, z, hab, 3 + Math.floor(r() * 5)); break; }
      }
    }
    const near = this.schools.filter((s) => Math.hypot(s.c.x - ref.x, s.c.z - ref.z) < 85).length;
    if (near >= MAX_SCHOOLS - 2 || this.schools.length >= MAX_SCHOOLS || this.fish.length >= MAX_FISH - 4) return;
    for (let k = 0; k < 5; k++) {
      const a = r() * TAU, d = underwater ? 16 + r() * 40 : 20 + r() * 55;
      const x = ref.x + Math.cos(a) * d, z = ref.z + Math.sin(a) * d;
      const hab = habitatAt(x, z);
      if (!hab || hab.kind === 'pool') continue;
      const pr = this.pressureAt(x, z);
      if (pr > 0 && r() < pr / (pr + 2)) continue;
      const id = pickSpecies(hab, r);
      if (!id) continue;
      const sp = FISH[id];
      if (!this.okWater(sp, x, z)) continue;
      if (this.schools.some((s) => s.c.distanceToSquared(_v.set(x, s.c.y, z)) < 100)) continue;
      const n = sp.school[0] + Math.floor(r() * (sp.school[1] - sp.school[0] + 1));
      this.spawnSchool(id, x, z, hab, n);
      return;
    }
  }

  // ------------------------------------------------------------ reactions
  // Everything within radius of pos bolts away from it.
  scare(pos, radius, strength = 1) {
    for (const s of this.schools) {
      const d = Math.hypot(s.c.x - pos.x, s.c.z - pos.z) - s.radius;
      if (d < radius) this.flee(s, pos, strength * (1 - Math.max(0, d) / (radius * 1.5)));
    }
  }
  flee(s, from, strength = 1) {
    if (s.flee > 0.6) return;
    const sp = s.sp, r = this.rand;
    const away = Math.atan2(s.c.x - from.x, s.c.z - from.z);
    for (let k = 0; k < 8; k++) {
      const a = away + (r() - 0.5) * (0.8 + k * 0.35), d = 10 + r() * 10;
      const x = s.c.x + Math.sin(a) * d, z = s.c.z + Math.cos(a) * d;
      if (!this.okWater(sp, x, z, 0.8) || !this.okWater(sp, (s.c.x + x) / 2, (s.c.z + z) / 2, 0.8)) continue;
      s.tgt.set(x, 0, z); break;
    }
    s.fleeDur = s.flee = (1.4 + r() * 1.6) * clamp(strength, 0.4, 1.4);
    s.t = s.flee + 3;
    if (s.home) s.home.set(s.tgt.x, 0, s.tgt.z);
  }

  // How close the player can come before this school bolts.
  threat(s, P) {
    const hs = Math.hypot(P.vel.x, P.vel.z);
    let R;
    if (P.underwater) R = 2.4 + hs * 1.1;
    else if (P.swimming) R = 4 + hs * 1.1;
    else R = (P.crouched ? 2.1 : 3.4) + hs * 1.25 + (P.sprinting ? 3 : 0);
    return R * s.sp.wary;
  }

  // ------------------------------------------------------------ for the fishing gear
  fishNear(pos, r, pred = null) {
    const out = [];
    for (const f of this.fish) {
      if (f.mode !== 'school' || f.school.flee > 0) continue;
      const d = f.pos.distanceTo(pos);
      if (d < r && (!pred || pred(f, d))) out.push([f, d]);
    }
    return out;
  }
  // Take a fish out of its school; the caller moves it from now on.
  detach(f) {
    const s = f.school;
    if (s) { s.fish = s.fish.filter((x) => x !== f); if (!s.fish.length) { const i = this.schools.indexOf(s); if (i >= 0) this.schools.splice(i, 1); } }
    f.school = null; f.mode = 'ctl';
    return f;
  }
  spawnLoose(id, kg, pos) { const f = this.makeFish(id, kg, pos); f.mode = 'ctl'; return f; }
  // Let a fish go: it joins a school of its own and bolts from `from`.
  release(f, from) {
    if (f.mode === 'gone') return;
    const s = { id: f.id, sp: f.sp, c: f.pos.clone(), yaw: f.yaw, tgt: f.pos.clone(), t: 0, flee: 0, fleeDur: 1, fish: [f], home: null, radius: f.len };
    f.school = s; f.mode = 'school'; f.off = new THREE.Vector3();
    this.schools.push(s);
    this.flee(s, from || f.pos, 1.2);
  }
  remove(f) { this.detach(f); this.dropFish(f); }
  // Swim a controlled fish toward a point. Returns the distance left.
  steer(f, tx, ty, tz, speed, dt) {
    const dx = tx - f.pos.x, dy = ty - f.pos.y, dz = tz - f.pos.z, d = Math.hypot(dx, dy, dz);
    if (d > 1e-4) {
      const want = Math.atan2(dx, dz), turn = clamp(angDiff(f.yaw, want) * 4, -4, 4);
      f.yaw += turn * dt; f.bend = lerp(f.bend, clamp(turn * 0.05, -0.25, 0.25), Math.min(1, dt * 5));
      const step = Math.min(d, speed * dt), fw = Math.max(0, Math.cos(angDiff(f.yaw, want)));
      f.pos.x += (dx / d) * step * (0.3 + 0.7 * fw); f.pos.z += (dz / d) * step * (0.3 + 0.7 * fw); f.pos.y += (dy / d) * step;
      f.pitch = lerp(f.pitch, clamp(-Math.atan2(dy, Math.hypot(dx, dz)) * 0.7, -0.6, 0.6), Math.min(1, dt * 4));
    }
    this.swimRate(f, speed, dt);
    return d;
  }
  swimRate(f, speed, dt) {
    f.freq = lerp(f.freq, clamp(0.9 + speed / (0.65 * f.len), 0.9, 10), Math.min(1, dt * 3));
    f.amp = lerp(f.amp, 0.035 + 0.06 * clamp(speed / (f.len * 3), 0, 1), Math.min(1, dt * 3));
  }

  // Spear or arrow: the fish nearest along the ray whose body (a capsule) the ray passes within pad of.
  hitTest(o, dir, maxDist, pad = 0.04) {
    let best = null, bestT = maxDist;
    for (const f of this.fish) {
      if (f.mode === 'gone' || f.mode === 'hooked' || f.mode === 'trap') continue;
      const hl = f.len * 0.34, fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
      // closest points between the ray and the fish's axis
      const ax = f.pos.x - fx * hl, ay = f.pos.y, az = f.pos.z - fz * hl, ux = fx * 2 * hl, uz = fz * 2 * hl;
      const wx = o.x - ax, wy = o.y - ay, wz = o.z - az;
      const a = 1, b = dir.x * ux + dir.z * uz, c = ux * ux + uz * uz, d = dir.x * wx + dir.y * wy + dir.z * wz, e = ux * wx + uz * wz;
      const den = a * c - b * b;
      let sc = den > 1e-8 ? (b * e - c * d) / den : 0, tc = den > 1e-8 ? (a * e - b * d) / den : 0;
      tc = clamp(tc, 0, 1); sc = clamp((b * tc - d) / a, 0, maxDist);
      const px = o.x + dir.x * sc - (ax + ux * tc), py = o.y + dir.y * sc - ay, pz = o.z + dir.z * sc - (az + uz * tc);
      const r = f.h * 0.5 + pad;
      if (px * px + py * py + pz * pz < r * r && sc < bestT) { bestT = sc; best = f; }
    }
    return best ? { fish: best, t: bestT } : null;
  }

  // ------------------------------------------------------------ frame
  update(dt, time) {
    const G = this.G, P = G.player;
    const live = (G.state === 'playing' || G.state === 'dead') && P;
    this.root.visible = !!live;
    if (!live) return;
    this.time = time;
    this.spawnT -= dt;
    if (this.spawnT <= 0) { this.spawnT = 0.4; this.populate(P.pos, P.underwater); }
    this.pressureT += dt;
    if (this.pressureT > 30) { this.pressureT = 0; for (const [k, v] of this.pressure) { const n = v * 0.9; if (n < 0.05) this.pressure.delete(k); else this.pressure.set(k, n); } }

    for (const s of this.schools) {
      const sp = s.sp;
      // the player
      if (s.flee <= 0 && G.state === 'playing') {
        const dx = s.c.x - P.pos.x, dz = s.c.z - P.pos.z, dy = s.c.y - (P.pos.y + 0.8);
        if (Math.hypot(dx, dz, dy * 0.6) - s.radius < this.threat(s, P)) this.flee(s, P.pos, 1);
      }
      s.flee = Math.max(0, s.flee - dt);
      s.t -= dt;
      const speed = s.flee > 0 ? lerp(sp.cruise, sp.burst, clamp(s.flee / s.fleeDur, 0, 1) ** 0.6) : sp.cruise * (0.8 + 0.4 * Math.sin(time * 0.3 + s.c.x));
      if (Math.hypot(s.tgt.x - s.c.x, s.tgt.z - s.c.z) < 1.2 || s.t <= 0) this.pickTarget(s);
      const want = Math.atan2(s.tgt.x - s.c.x, s.tgt.z - s.c.z);
      s.yaw += clamp(angDiff(s.yaw, want), -2.2 * dt, 2.2 * dt);
      const nx = s.c.x + Math.sin(s.yaw) * speed * dt, nz = s.c.z + Math.cos(s.yaw) * speed * dt;
      if (this.okWater(sp, nx, nz, 0.75)) { s.c.x = nx; s.c.z = nz; } else { s.yaw += Math.PI * 0.5; this.pickTarget(s, true); }
      s.c.y = lerp(s.c.y, this.layerY(sp, s.c.x, s.c.z, s.fish[0]?.h || 0.1), Math.min(1, dt * 0.8));
      s.speed = speed;
    }

    const cy = Math.cos, sy = Math.sin;
    for (const f of this.fish) {
      if (f.mode === 'school') {
        const s = f.school;
        // slot in the school, turned with its heading, plus a slow wander
        const c = cy(s.yaw), sn = sy(s.yaw), o = f.off;
        const wob = Math.sin(time * 0.4 + f.seed) * 0.35;
        const tx = s.c.x + o.x * c + o.z * sn + wob * c, tz = s.c.z - o.x * sn + o.z * c - wob * sn;
        const ty = s.c.y + o.y + Math.sin(time * 0.7 + f.seed) * 0.05;
        const vmax = (s.speed || 0.3) * 1.5 + 0.25;
        _v.set(tx - f.pos.x, ty - f.pos.y, tz - f.pos.z).multiplyScalar(1.4);
        if (_v.length() > vmax) _v.setLength(vmax);
        f.vel.lerp(_v, 1 - Math.exp(-dt * (s.flee > 0 ? 5 : 2.2)));
        f.pos.addScaledVector(f.vel, dt);
        const hs = Math.hypot(f.vel.x, f.vel.z);
        if (hs > 0.03) {
          const turn = clamp(angDiff(f.yaw, Math.atan2(f.vel.x, f.vel.z)) * 4, -3.5, 3.5);
          f.yaw += turn * dt;
          f.bend = lerp(f.bend, clamp(turn * 0.05, -0.25, 0.25), Math.min(1, dt * 5));
        } else f.bend = lerp(f.bend, 0, Math.min(1, dt * 3));
        f.pitch = lerp(f.pitch, clamp(-Math.atan2(f.vel.y, Math.max(hs, 0.05)) * 0.7, -0.5, 0.5), Math.min(1, dt * 3));
        this.swimRate(f, hs, dt);
        // stay in the water column
        const floor = heightAt(f.pos.x, f.pos.z), lvl = waterLevelAt(f.pos.x, f.pos.z);
        const lo = floor + f.h * 0.6 + 0.04, hi = lvl - f.h * 0.6 - 0.05;
        f.pos.y = hi < lo ? (floor + lvl) / 2 : clamp(f.pos.y, lo, hi);
      } else if (f.mode === 'trap') {
        // pacing up and down inside the basket, along its axis
        const t = f.trap;
        f.ang = (f.ang ?? this.rand() * TAU) + dt * (0.9 + Math.sin(time * 0.6 + f.seed) * 0.5);
        const along = Math.sin(f.ang) * t.len, across = Math.cos(f.ang) * t.r;
        const tx = t.x + Math.sin(t.rot) * along + Math.cos(t.rot) * across, tz = t.z + Math.cos(t.rot) * along - Math.sin(t.rot) * across;
        this.steer(f, tx, t.y + Math.sin(time + f.seed) * 0.03, tz, 0.3, dt);
      }
      f.phase += TAU * f.freq * dt;
      if (f.phase > TAU * 64) f.phase -= TAU * 64;
    }
    this.draw();
  }

  draw() {
    const counts = {};
    for (const id of FISH_IDS) counts[id] = 0;
    for (const f of this.fish) {
      if (f.mode === 'gone' || f.hidden) continue;
      const M = this.meshes[f.id], i = counts[f.id];
      if (i >= CAP[f.id]) continue;
      _e.set(f.pitch, f.yaw, f.roll, 'YXZ'); _q.setFromEuler(_e);
      _m.compose(f.pos, _q, _s.setScalar(f.len));
      M.mesh.setMatrixAt(i, _m);
      M.swim.setXYZW(i, f.phase, f.amp, f.bend, 0);
      counts[f.id] = i + 1;
    }
    for (const id of FISH_IDS) {
      const M = this.meshes[id], n = counts[id];
      M.mesh.count = n; M.mesh.visible = n > 0;
      if (n) { M.mesh.instanceMatrix.needsUpdate = true; M.swim.needsUpdate = true; }
    }
  }

  stats() { const by = {}; for (const f of this.fish) by[f.id] = (by[f.id] || 0) + 1; return { schools: this.schools.length, fish: this.fish.length, by }; }
}
