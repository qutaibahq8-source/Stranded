// Ambient life. Seabirds work the reef and soar over the cliffs; shorebirds and reef herons feed on the
// beaches and mud and flush when you come close or fire a shot; fruit bats come out at dusk; fireflies
// flash in step in the mangroves at night; fish jump in the shallows. Offshore, the smugglers' patrol
// boat circles outside the reef with its wake and its engine, and a cargo ship crosses the horizon.
// Everything is built from code. Each bird species is one instanced mesh whose wings flap in the
// vertex shader from a per-instance phase, so every bird in the sky costs six draw calls.
import * as THREE from 'three';
import { heightAt, waterLevelAt, regionAt, reefRadius, coastRadius, slopeAt, MOTU, LAVA } from './heightfield.js';
import { mangroveTrees } from './regions.js';
import { cloneAsset } from '../assets.js';
import { mulberry32 } from '../util/noise.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const ground = (x, z) => Math.max(heightAt(x, z), waterLevelAt(x, z));
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _v = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

// ================================================================== birds
// Shapes in metres: +Z forward, +X one wing, +Y up. body: [z, rx, ry, cy] stations nose to tail;
// wing: [x, zLeading, zTrailing] stations root to tip; tail: right half outline from the root.
const SPECIES = {
  // great frigatebird: 2.2 m of narrow, crooked wings and a long forked tail; soars for hours unflapped
  frigate: {
    body: [[0.56, 0, 0.004, 0.0], [0.46, 0.012, 0.014, 0.01], [0.36, 0.034, 0.038, 0.02], [0.2, 0.07, 0.075, 0], [-0.04, 0.075, 0.072, 0], [-0.24, 0.045, 0.04, 0.01], [-0.36, 0.016, 0.014, 0.01]],
    wing: [[0.05, 0.13, -0.14], [0.42, 0.15, -0.2], [0.6, 0.06, -0.16], [0.86, -0.1, -0.22], [1.1, -0.34, -0.36]],
    tail: [[0.05, -0.34], [0.17, -0.88], [0.11, -0.88], [0.0, -0.5]],
    elbow: 0.42, dih: 0.12, bend: -0.32, outerAmp: 0.5,
    top: [0.03, 0.03, 0.034], bot: [0.035, 0.034, 0.038], belly: [0.035, 0.034, 0.038], head: [0.03, 0.03, 0.034], bill: [0.42, 0.42, 0.4], billZ: 0.42,
    wingBot: () => [0.04, 0.04, 0.045],
  },
  // brown booby: 1.45 m, chocolate brown with a clean white belly and white bars under the wings
  booby: {
    body: [[0.42, 0, 0.004, 0], [0.33, 0.02, 0.022, 0.005], [0.22, 0.05, 0.052, 0.01], [0.06, 0.085, 0.085, 0], [-0.14, 0.08, 0.075, 0], [-0.3, 0.035, 0.03, 0.01], [-0.42, 0.012, 0.008, 0.01]],
    wing: [[0.06, 0.12, -0.14], [0.34, 0.13, -0.16], [0.5, 0.1, -0.14], [0.66, 0.02, -0.11], [0.73, -0.1, -0.12]],
    tail: [[0.04, -0.4], [0.09, -0.55], [0.0, -0.6]],
    elbow: 0.34, dih: 0.04, bend: -0.05, outerAmp: 0.6,
    top: [0.055, 0.035, 0.022], bot: [0.055, 0.035, 0.022], belly: [0.75, 0.73, 0.66], bellyZ: [-0.34, 0.16], head: [0.05, 0.032, 0.02], bill: [0.75, 0.68, 0.32], billZ: 0.3,
    wingBot: (x, z) => (x < 0.5 && z < 0.06 && z > -0.06 ? [0.7, 0.68, 0.62] : [0.055, 0.035, 0.022]),
  },
  // white tern and brown noddy (tinted per bird): 0.8 m, slender, buoyant
  tern: {
    body: [[0.21, 0, 0.002, 0], [0.165, 0.008, 0.009, 0.003], [0.12, 0.024, 0.026, 0.005], [0.03, 0.038, 0.038, 0], [-0.08, 0.034, 0.03, 0], [-0.17, 0.012, 0.009, 0.005]],
    wing: [[0.03, 0.06, -0.06], [0.17, 0.07, -0.08], [0.27, 0.04, -0.07], [0.36, -0.03, -0.07], [0.41, -0.1, -0.1]],
    tail: [[0.025, -0.16], [0.07, -0.33], [0.045, -0.33], [0.0, -0.22]],
    elbow: 0.17, dih: 0.08, bend: 0.0, outerAmp: 0.7,
    top: [0.95, 0.95, 0.93], bot: [0.97, 0.97, 0.96], belly: [0.97, 0.97, 0.96], head: [0.95, 0.95, 0.93], bill: [0.05, 0.05, 0.06], billZ: 0.16,
    wingBot: () => [0.97, 0.97, 0.96],
  },
  // Pacific golden plover / wandering tattler (tinted per bird): 0.25 m long, on legs
  plover: {
    body: [[0.14, 0, 0.002, 0.04], [0.11, 0.005, 0.005, 0.04], [0.085, 0.022, 0.022, 0.04], [0.04, 0.04, 0.042, 0.01], [-0.04, 0.042, 0.04, 0], [-0.1, 0.02, 0.016, 0.01], [-0.14, 0.006, 0.004, 0.012]],
    wing: [[0.02, 0.04, -0.05], [0.12, 0.045, -0.06], [0.2, 0.0, -0.05], [0.27, -0.07, -0.08]],
    tail: [[0.02, -0.12], [0.035, -0.16], [0.0, -0.17]],
    elbow: 0.12, dih: 0.05, bend: 0.0, outerAmp: 0.6,
    top: [0.11, 0.085, 0.045], bot: [0.42, 0.39, 0.33], belly: [0.42, 0.39, 0.33], bellyZ: [-0.1, 0.06], head: [0.1, 0.08, 0.045], bill: [0.02, 0.02, 0.02], billZ: 0.1,
    wingBot: () => [0.45, 0.43, 0.39],
    legs: { len: 0.09, hipY: -0.03, hipZ: -0.01, hx: 0.014, w: 0.006, col: [0.15, 0.15, 0.15] },
  },
  // Pacific reef heron (dark slate morph, some white): broad wings, neck tucked, legs trailing in flight
  heron: {
    body: [[0.5, 0, 0.004, 0.06], [0.38, 0.01, 0.012, 0.07], [0.3, 0.035, 0.04, 0.07], [0.2, 0.05, 0.06, 0.03], [0.02, 0.08, 0.09, 0], [-0.18, 0.07, 0.06, 0], [-0.3, 0.025, 0.02, 0.01]],
    wing: [[0.06, 0.16, -0.18], [0.3, 0.17, -0.22], [0.42, 0.14, -0.22], [0.52, 0.06, -0.18], [0.56, -0.04, -0.14]],
    tail: [[0.05, -0.28], [0.06, -0.36], [0.0, -0.37]],
    elbow: 0.3, dih: -0.02, bend: -0.08, outerAmp: 0.4,
    top: [0.045, 0.05, 0.058], bot: [0.05, 0.055, 0.064], belly: [0.05, 0.055, 0.064], head: [0.045, 0.05, 0.058], bill: [0.4, 0.3, 0.12], billZ: 0.36,
    wingBot: () => [0.055, 0.06, 0.07],
    legs: { len: 0.46, hipY: -0.05, hipZ: -0.08, hx: 0.03, w: 0.014, col: [0.42, 0.38, 0.2] },
  },
  // Pacific flying fox: 1.1 m of leathery wing, dark body with a golden mantle
  bat: {
    body: [[0.2, 0, 0.006, 0.01], [0.16, 0.025, 0.028, 0.01], [0.1, 0.045, 0.05, 0], [0.0, 0.06, 0.055, 0], [-0.1, 0.05, 0.045, 0], [-0.17, 0.015, 0.015, 0]],
    wing: [[0.04, 0.12, -0.12], [0.2, 0.13, -0.2], [0.3, 0.1, -0.12], [0.38, 0.08, -0.2], [0.48, 0.04, -0.1], [0.55, 0.01, -0.06]],
    tail: [[0.03, -0.16], [0.0, -0.19]],
    elbow: 0.2, dih: 0.0, bend: -0.1, outerAmp: 0.8,
    top: [0.07, 0.05, 0.04], bot: [0.06, 0.045, 0.035], belly: [0.06, 0.045, 0.035], head: [0.16, 0.09, 0.03], headZ: 0.06, bill: [0.06, 0.045, 0.035], billZ: 0.18,
    wingBot: () => [0.08, 0.06, 0.05],
  },
};

function birdGeometry(sp) {
  const P = [], N = [], C = [], S = [];
  const tri = (a, b, c, want, col, seg, smoothN = null) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    if (nx * want[0] + ny * want[1] + nz * want[2] < 0) { const t = b; b = c; c = t; nx = -nx; ny = -ny; nz = -nz; }
    for (const p of [a, b, c]) {
      P.push(p[0], p[1], p[2]); C.push(col[0], col[1], col[2]); S.push(seg);
      if (smoothN) { const n = smoothN(p); N.push(n[0], n[1], n[2]); } else N.push(nx / l, ny / l, nz / l);
    }
  };
  // body: lofted ellipses, six around
  const R = 8, rings = sp.body.map(([z, rx, ry, cy]) => {
    const r = [];
    for (let k = 0; k < R; k++) { const a = (k / R) * TAU; const p = [Math.cos(a) * rx, cy + Math.sin(a) * ry, z]; p.n = [Math.cos(a) * ry, Math.sin(a) * rx, 0]; r.push(p); }
    return r;
  });
  // smooth normals: the ellipse normal at each ring vertex, tilted by the taper of the body there
  rings.forEach((ring, i) => {
    const a = sp.body[Math.max(0, i - 1)], b = sp.body[Math.min(sp.body.length - 1, i + 1)];
    const dz = a[0] - b[0] || 1, slope = ((a[1] + a[2]) - (b[1] + b[2])) / 2 / dz;
    for (const p of ring) { const l = Math.hypot(p.n[0], p.n[1]) || 1; const x = p.n[0] / l, y = p.n[1] / l, k = Math.hypot(1, slope); p.n = [x / k, y / k, -slope / k]; }
  });
  const bodyN = (p) => p.n || [0, 1, 0];
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i], B = rings[i + 1], st = sp.body[i];
    for (let k = 0; k < R; k++) {
      const k2 = (k + 1) % R, cz = (A[k][2] + B[k][2]) / 2, cyl = (A[k][1] + A[k2][1] + B[k][1] + B[k2][1]) / 4 - st[3];
      const want = [(A[k][0] + A[k2][0]) / 2, cyl, 0];
      let col = cyl > -0.25 * st[2] ? sp.top : sp.bot;
      if (sp.bellyZ && cyl < 0.1 * st[2] && cz > sp.bellyZ[0] && cz < sp.bellyZ[1]) col = sp.belly;
      if (cz > (sp.headZ ?? sp.billZ - 0.12)) col = sp.head;
      if (cz > sp.billZ) col = sp.bill;
      tri(A[k], B[k], B[k2], want, col, 0, bodyN);
      tri(A[k], B[k2], A[k2], want, col, 0, bodyN);
    }
  }
  // wings: separate top and bottom skins so each side can be coloured and lit properly
  const e = 0.003;
  for (const sx of [1, -1]) {
    for (let i = 0; i < sp.wing.length - 1; i++) {
      const [x0, l0, t0] = sp.wing[i], [x1, l1, t1] = sp.wing[i + 1];
      for (const sy of [1, -1]) {
        const L0 = [sx * x0, sy * e, l0], T0 = [sx * x0, sy * e, t0], L1 = [sx * x1, sy * e, l1], T1 = [sx * x1, sy * e, t1];
        const xm = (x0 + x1) / 2, zm = (l0 + t0 + l1 + t1) / 4;
        const col = sy > 0 ? sp.top : sp.wingBot(xm, zm);
        tri(L0, T0, L1, [0, sy, 0], col, 1);
        tri(T0, T1, L1, [0, sy, 0], col, 1);
      }
    }
  }
  // tail
  const tl = sp.tail, root = [0, sp.body[sp.body.length - 2][3], tl[0][1] + 0.02];
  for (const sx of [1, -1]) for (const sy of [1, -1]) {
    for (let i = 0; i < tl.length - 1; i++) {
      const a = [sx * tl[i][0], root[1] + sy * e, tl[i][1]], b = [sx * tl[i + 1][0], root[1] + sy * e, tl[i + 1][1]];
      tri([0, root[1] + sy * e, root[2]], a, b, [0, sy, 0], sy > 0 ? sp.top : sp.bot, 0);
    }
  }
  // legs: crossed quads hanging from the hip (the shader swings them back in flight)
  if (sp.legs) {
    const { len, hipY, hipZ, hx, w, col } = sp.legs;
    for (const sx of [1, -1]) {
      const x = sx * hx;
      for (const [ax, az] of [[w, 0], [0, w]]) {
        const a = [x - ax, hipY, hipZ - az], b = [x + ax, hipY, hipZ + az], c = [x + ax, hipY - len, hipZ + az], d = [x - ax, hipY - len, hipZ - az];
        for (const sgn of [1, -1]) {
          const want = ax ? [0, 0, sgn] : [sgn, 0, 0];
          tri(a, b, c, want, col, 2); tri(a, c, d, want, col, 2);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aSeg', new THREE.Float32BufferAttribute(S, 1));
  g.computeBoundingSphere();
  return g;
}

const BIRD_GLSL = /* glsl */`
attribute float aSeg;
attribute vec3 aAnim;          // flap phase, flap amplitude, fold (0 spread .. 1 tucked)
uniform vec4 uWing;            // wing root, elbow, dihedral, outer bend
uniform float uOuterAmp;
uniform vec2 uHip;             // hip (y, z) the legs swing from
uniform float uFoldX;          // half-width of the body where the folded wing lies
vec3 birdPose(vec3 p, inout vec3 n) {
  float fold = aAnim.z;
  if (aSeg > 1.5) {
    float a = (1.0 - fold) * 1.45, c = cos(a), s = sin(a);
    vec2 d = p.yz - uHip;
    p.yz = uHip + vec2(d.x * c - d.y * s, d.x * s + d.y * c);
    n.yz = vec2(n.y * c - n.z * s, n.y * s + n.z * c);
    return p;
  }
  if (aSeg < 0.5) return p;
  float sg = p.x < 0.0 ? -1.0 : 1.0, sp = abs(p.x);
  float r = max(sp - uWing.x, 0.0), s1 = max(uWing.y - uWing.x, 0.001);
  float t1 = uWing.z + aAnim.y * sin(aAnim.x);
  float t2 = t1 + uWing.w + aAnim.y * uOuterAmp * sin(aAnim.x - 0.8);
  float r1 = min(r, s1), r2 = max(r - s1, 0.0);
  vec3 q = vec3(uWing.x + r1 * cos(t1) + r2 * cos(t2), p.y + r1 * sin(t1) + r2 * sin(t2), p.z);
  float tn = r > s1 ? t2 : t1;
  vec2 nn = vec2(n.x * sg, n.y);
  nn = vec2(nn.x * cos(tn) - nn.y * sin(tn), nn.x * sin(tn) + nn.y * cos(tn));
  // folded: the wing lies flat against the flank, tip back along the tail
  vec3 f = vec3(uFoldX + r * 0.03, p.y - p.z * 0.35 + 0.01, p.z * 0.25 - r * 0.8);
  vec3 nf = normalize(vec3(n.y, 0.3, 0.0));
  q = mix(q, f, fold);
  q.x *= sg;
  vec3 nm = normalize(mix(vec3(nn.x, nn.y, n.z), nf, fold) + vec3(0.0, 1e-4, 0.0));
  n = vec3(nm.x * sg, nm.y, nm.z);
  return q;
}
`;

function birdMaterial(sp, geo) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
  const hip = sp.legs ? new THREE.Vector2(sp.legs.hipY, sp.legs.hipZ) : new THREE.Vector2();
  const root = sp.wing[0][0];
  const u = {
    uWing: { value: new THREE.Vector4(root, sp.elbow, sp.dih, sp.bend) },
    uOuterAmp: { value: sp.outerAmp },
    uHip: { value: hip },
    uFoldX: { value: Math.max(...sp.body.map((b) => b[1])) * 1.02 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + BIRD_GLSL)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(normal);\nvec3 _bird = birdPose(vec3(position), objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = _bird;');
  };
  m.customProgramCacheKey = () => 'stranded-bird';
  return m;
}

// Steer a flying bird toward b.tgt at b.speed: limited turn rate, banking into turns.
function fly(b, dt, turn = 1.2, climb = 0.5) {
  const dx = b.tgt.x - b.pos.x, dz = b.tgt.z - b.pos.z, dy = b.tgt.y - b.pos.y;
  const d = angDiff(b.yaw, Math.atan2(dx, dz));
  const rate = clamp(d * 1.6, -turn, turn);
  b.yaw += rate * dt;
  b.roll = lerp(b.roll, clamp(-rate * 0.5, -0.9, 0.9), Math.min(1, dt * 3));
  const hd = Math.hypot(dx, dz) || 1;
  b.pitch = lerp(b.pitch, clamp(Math.atan2(dy, hd), -climb, climb), Math.min(1, dt * 2));
  const cp = Math.cos(b.pitch);
  b.pos.x += Math.sin(b.yaw) * cp * b.speed * dt;
  b.pos.z += Math.cos(b.yaw) * cp * b.speed * dt;
  b.pos.y += Math.sin(b.pitch) * b.speed * dt;
  return Math.hypot(dx, dz);
}

// ================================================================== fireflies
const FLY_VS = /* glsl */`
attribute float aPhase;
attribute float aSync;
uniform float uTime, uOn, uScale;
varying float vA;
void main() {
  vec3 p = position;
  p += vec3(sin(uTime * 0.7 + aPhase * 37.0), sin(uTime * 0.9 + aPhase * 53.0) * 0.6, cos(uTime * 0.6 + aPhase * 29.0)) * mix(0.35, 0.06, aSync);
  // trees full of males flash together about 1.8 times a second; a few wanderers glow out of step
  float fs = fract(uTime * 1.8 + aPhase * 0.06);
  float sync = smoothstep(0.0, 0.03, fs) * (1.0 - smoothstep(0.08, 0.36, fs));
  float fw = fract(uTime * 0.4 + aPhase);
  float wand = smoothstep(0.0, 0.15, fw) * (1.0 - smoothstep(0.25, 0.5, fw));
  float pulse = mix(wand, sync, aSync);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uScale * 0.07 / max(0.5, -mv.z), 1.5, 7.0);
  vA = pulse * uOn;
}`;
const FLY_FS = /* glsl */`
varying float vA;
void main() {
  if (vA < 0.01) discard;
  vec2 c = gl_PointCoord - 0.5;
  float f = exp(-dot(c, c) * 14.0);
  gl_FragColor = vec4(vec3(0.7, 1.0, 0.25) * 3.5 * vA * f, 1.0);
}`;

// ================================================================== navigation lights (one draw call per vessel)
const NAV_VS = /* glsl */`
attribute vec3 aCol;
uniform float uOn, uPx;
varying vec3 vC;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPx * clamp(140.0 / max(1.0, -mv.z), 0.6, 2.2);
  vC = aCol * uOn;
}`;
const NAV_FS = /* glsl */`
varying vec3 vC;
void main() {
  // a hot core with a soft halo that reaches zero before the sprite's edge
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float f = exp(-r * r * 40.0) + 0.18 * pow(max(0.0, 1.0 - r), 3.0);
  if (f < 0.004 || max(vC.r, max(vC.g, vC.b)) < 0.001) discard;
  gl_FragColor = vec4(vC * f, 1.0);
}`;
export function navLights(defs) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(defs.flatMap((d) => d.p), 3));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(defs.flatMap((d) => d.c), 3));
  const m = new THREE.ShaderMaterial({
    vertexShader: NAV_VS, fragmentShader: NAV_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uOn: { value: 0 }, uPx: { value: 10 } },
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

// ================================================================== wakes
let _foamTex = null;
// Foam streaked along the direction of travel: tileable value noise, fine across the wake and long along it
function foamTexture() {
  if (_foamTex) return _foamTex;
  const S = 128, d = new Uint8Array(S * S * 4), rnd = mulberry32(77);
  const layer = (fu, fv) => {
    const a = new Float32Array(fu * fv);
    for (let i = 0; i < a.length; i++) a[i] = rnd();
    return (u, v) => {
      const x = u * fu, y = v * fv, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
      const sm = (t) => t * t * (3 - 2 * t), at = (ii, jj) => a[((jj % fv) + fv) % fv * fu + (((ii % fu) + fu) % fu)];
      return lerp(lerp(at(i, j), at(i + 1, j), sm(fx)), lerp(at(i, j + 1), at(i + 1, j + 1), sm(fx)), sm(fy));
    };
  };
  const L1 = layer(12, 3), L2 = layer(24, 6), L3 = layer(48, 12), L4 = layer(96, 32);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const n = L1(u, v) * 0.4 + L2(u, v) * 0.3 + L3(u, v) * 0.2 + L4(u, v) * 0.1;
    const f = Math.round(255 * (0.18 + 0.82 * smooth(0.36, 0.66, n)));
    const i = (y * S + x) * 4; d[i] = d[i + 1] = d[i + 2] = f; d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return (_foamTex = t);
}

// A trail of foam behind a moving hull: the churned centre stripe plus the two arms of the Kelvin wake
// spreading at 19.5 degrees. Points are dropped at the stern and age out; every vertex rides the swell.
// Each stripe is three vertices across, clear at the edges, so the foam has no hard border.
const ACROSS = 3;
class Wake {
  constructor(G, parent, { n = 72, every = 0.25, width = 1.2, grow = 0.45, arms = true, life = 18, alpha = 0.85 } = {}) {
    this.G = G; this.n = n; this.every = every; this.width = width; this.grow = grow; this.arms = arms; this.life = life; this.alpha = alpha;
    this.pts = []; this.acc = 0; this.dist = 0;
    const strips = arms ? 3 : 1, verts = strips * n * ACROSS;
    this.strips = strips;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(verts * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.uv = new THREE.BufferAttribute(new Float32Array(verts * 2), 2).setUsage(THREE.DynamicDrawUsage);
    const nrm = new Float32Array(verts * 3);
    for (let i = 0; i < verts; i++) nrm[i * 3 + 1] = 1;   // foam lies flat on the water (lit as such)
    g.setAttribute('position', this.pos); g.setAttribute('color', this.col); g.setAttribute('uv', this.uv);
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    const idx = [];
    for (let s = 0; s < strips; s++) for (let i = 0; i < n - 1; i++) for (let c = 0; c < ACROSS - 1; c++) {
      const a = (s * n + i) * ACROSS + c, b = a + ACROSS;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    this.geo = g;
    const tex = foamTexture().clone(); tex.needsUpdate = true;
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xf6f9fa, vertexColors: true, transparent: true, depthWrite: false, alphaMap: tex, roughness: 0.6,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    parent.add(this.mesh);
  }
  // x, z of the stern; dx, dz unit heading; speed m/s. The newest point follows the stern exactly so
  // the wake never detaches; a new one is dropped every `every` seconds.
  track(dt, time, x, z, dx, dz, speed) {
    this.acc += dt;
    const last = this.pts[0];
    if (!last || this.acc >= this.every) {
      if (last) this.dist += Math.hypot(x - last.x, z - last.z);
      this.acc = 0;
      this.pts.unshift({ x, z, dx, dz, t: time, v: this.dist, sp: speed });
      if (this.pts.length > this.n) this.pts.pop();
    } else { last.x = x; last.z = z; last.dx = dx; last.dz = dz; last.sp = speed; }
  }
  update(time, cam) {
    const pts = this.pts, n = pts.length, W = this.G.water;
    if (n < 2) { this.mesh.visible = false; return; }
    const far = Math.hypot(pts[0].x - cam.x, pts[0].z - cam.z);
    this.mesh.visible = far < 1600;
    if (!this.mesh.visible) return;
    const P = this.pos.array, C = this.col.array, U = this.uv.array;
    const put = (vi, x, z, a, u, v) => {
      const y = (W ? W.waveHeight(x, z, time, 40) : 0) + 0.07;
      P[vi * 3] = x; P[vi * 3 + 1] = y; P[vi * 3 + 2] = z;
      C[vi * 4] = 1; C[vi * 4 + 1] = 1; C[vi * 4 + 2] = 1; C[vi * 4 + 3] = a;
      U[vi * 2] = u; U[vi * 2 + 1] = v;
    };
    const armLife = this.life * 0.5;
    for (let s = 0; s < this.strips; s++) {
      for (let i = 0; i < this.n; i++) {
        const p = pts[Math.min(i, n - 1)], age = time - p.t, live = i < n;
        const px = -p.dz, pz = p.dx;   // perpendicular
        let off = 0, hw, a;
        if (s === 0) {
          // prop wash: dense right behind the stern, spreading and thinning as it ages
          const k = live ? clamp(1 - age / this.life, 0, 1) : 0;
          hw = this.width * (0.6 + this.grow * Math.min(age, 14));
          a = this.alpha * k ** 1.6 * Math.min(1, 0.5 + age * 3) * (0.35 + 0.65 * clamp(p.sp / 5, 0, 1));
        } else {
          const side = s === 1 ? 1 : -1, k = live ? clamp(1 - age / armLife, 0, 1) : 0;
          off = side * (this.width * 0.7 + p.sp * 0.354 * age);
          hw = 0.3 + 0.09 * age;
          a = this.alpha * 0.45 * k ** 2 * Math.min(1, age * 1.2) * clamp((p.sp - 2) / 6, 0, 1);
        }
        const cx = p.x + px * off, cz = p.z + pz * off, vi = (s * this.n + i) * ACROSS;
        const v = p.v / (this.width * 14), u0 = s * 0.31;
        put(vi, cx - px * hw, cz - pz * hw, 0, u0, v);
        put(vi + 1, cx, cz, a, u0 + 0.12 + hw * 0.02, v);
        put(vi + 2, cx + px * hw, cz + pz * hw, 0, u0 + 0.24 + hw * 0.04, v);
      }
    }
    this.pos.needsUpdate = true; this.col.needsUpdate = true; this.uv.needsUpdate = true;
    this.geo.setDrawRange(0, this.strips * (this.n - 1) * (ACROSS - 1) * 6);
  }
}

// ================================================================== the life module
export class AmbientLife {
  constructor(G) {
    this.G = G;
    this.rand = mulberry32(4242);
    this.root = new THREE.Group();
    this.root.name = 'ambient-life';
    this.birds = [];
    this.meshes = {};
    this.callGap = 0;
    this.time = 0;
  }

  build() {
    const G = this.G;
    G.scene.add(this.root);
    this.spots = this.findSpots();
    this.buildBirds();
    this.buildFireflies();
    this.buildFish();
    this.boat = new PatrolBoat(G, this.root);
    this.ship = new CargoShip(G, this.root);
    G.bus?.on('weapon:fired', () => { const p = G.player?.pos; if (p) this.scare(p, 90); });
  }

  // ---------------------------------------------------------------- where things live
  findSpots() {
    const beach = [], mud = [], flats = [];
    for (let i = 0; i < 720; i++) {
      const th = -Math.PI + (i / 720) * TAU, c = coastRadius(th);
      for (let r = c - 90; r < c + 70; r += 1.5) {
        const x = Math.cos(th) * r, z = Math.sin(th) * r;
        if (heightAt(x, z) >= 0.12) continue;
        const bx = x - Math.cos(th) * 3, bz = z - Math.sin(th) * 3, bh = heightAt(bx, bz);
        if (bh > 0.1 && bh < 1.0 && slopeAt(bx, bz) < 0.08 && regionAt(bx, bz).mangroves < 0.25) beach.push({ x: bx, z: bz });
        break;
      }
    }
    // around the motu
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * TAU, ca = Math.cos(MOTU.rot), sa = Math.sin(MOTU.rot);
      const ex = Math.cos(a) * MOTU.rx, ez = Math.sin(a) * MOTU.rz;
      const dx = ex * ca - ez * sa, dz = ex * sa + ez * ca, l = Math.hypot(dx, dz);
      for (let r = 0.3; r < 2; r += 0.03) {
        const x = MOTU.x + (dx / l) * l * r, z = MOTU.z + (dz / l) * l * r;
        if (heightAt(x, z) >= 0.12) continue;
        const bx = x - (dx / l) * 2.5, bz = z - (dz / l) * 2.5, bh = heightAt(bx, bz);
        if (bh > 0.08 && bh < 1.0) beach.push({ x: bx, z: bz });
        break;
      }
    }
    // reef-heron ground: mud at the mangrove front and the shallow reef flats
    for (const t of mangroveTrees()) {
      if (mud.length > 260) break;
      if (t.h > 0.3 || t.h < -0.5) continue;
      const a = t.seed * TAU, x = t.x + Math.cos(a) * 4, z = t.z + Math.sin(a) * 4, h = heightAt(x, z);
      if (h > -0.4 && h < 0.2) mud.push({ x, z });
    }
    const rnd = mulberry32(99);
    for (let i = 0; i < 4000 && flats.length < 120; i++) {
      const th = rnd() * TAU, c = coastRadius(th), rf = reefRadius(th), r = lerp(c, rf, rnd());
      const x = Math.cos(th) * r, z = Math.sin(th) * r, h = heightAt(x, z);
      if (h > -0.4 && h < -0.05 && slopeAt(x, z) < 0.05) flats.push({ x, z });
    }
    return { beach, mud, flats };
  }

  // ---------------------------------------------------------------- birds
  buildBirds() {
    const r = this.rand, spots = this.spots;
    const add = (kind, props) => {
      const b = { kind, pos: new THREE.Vector3(), tgt: new THREE.Vector3(), yaw: r() * TAU, pitch: 0, roll: 0, speed: 8,
        phase: r() * TAU, freq: 3, amp: 0.6, fold: 0, state: 'fly', t: r() * 5, call: 3 + r() * 20, scale: 1, seed: r(), tint: null, ...props };
      this.birds.push(b);
      return b;
    };
    // frigatebirds soaring over the ridge cliffs, the volcano, the motu and the outer lagoon
    const thermals = [
      { x: 610, z: -250, y: 150, n: 4 }, { x: LAVA.x + 40, z: LAVA.z + 30, y: 330, n: 3 },
      { x: MOTU.x - 40, z: MOTU.z, y: 95, n: 4 }, { x: 120, z: 690, y: 110, n: 3 }, { x: -560, z: -420, y: 130, n: 2 },
    ];
    for (const th of thermals) for (let i = 0; i < th.n; i++) {
      add('frigate', { state: 'soar', home: th, cx: th.x + (r() - 0.5) * 80, cz: th.z + (r() - 0.5) * 80, R: 35 + r() * 45, ang: r() * TAU,
        dir: r() < 0.5 ? 1 : -1, alt: th.y + (r() - 0.5) * 50, speed: 9 + r() * 3, amp: 0, freq: 1.6 });
    }
    // boobies along the reef edge (fishing, plunge-diving) and terns/noddies over the reef and lagoon
    const colonies = [];
    for (let k = 0; k < 10; k++) {
      const th = -Math.PI + (k + 0.4) * TAU / 10, rr = reefRadius(th) + 25;
      colonies.push({ x: Math.cos(th) * rr, z: Math.sin(th) * rr, th, R: 170, boobies: 3, terns: 5 });
    }
    colonies.push({ x: MOTU.x, z: MOTU.z, th: Math.atan2(MOTU.z, MOTU.x), R: 160, boobies: 5, terns: 14 });
    colonies.push({ x: 30, z: 640, th: Math.atan2(640, 30), R: 120, boobies: 1, terns: 7 });     // off the crash beach
    colonies.push({ x: 500, z: 90, th: 0.18, R: 110, boobies: 1, terns: 5 });                  // the smugglers' cove
    for (const c of colonies) {
      for (let i = 0; i < c.boobies; i++) {
        const b = add('booby', { home: c, speed: 11 + r() * 3, freq: 3.6, amp: 0.55, state: 'cruise' });
        this.newTarget(b, true);
      }
      for (let i = 0; i < c.terns; i++) {
        const noddy = r() < 0.45;
        const b = add('tern', { home: c, speed: 8 + r() * 3, freq: 4.2 + r(), amp: 0.75, state: 'fly', tint: noddy ? [0.2, 0.15, 0.12] : null });
        this.newTarget(b, true);
      }
    }
    // shorebird flocks on the beaches, reef herons on the mud and the flats
    const pick = (list, minSep, taken) => {
      for (let tries = 0; tries < 200; tries++) {
        const s = list[Math.floor(r() * list.length)];
        if (s && taken.every((t) => Math.hypot(t.x - s.x, t.z - s.z) > minSep)) { taken.push(s); return s; }
      }
      return null;
    };
    const taken = [];
    // always a flock near where you wake up
    const wakeSpot = spots.beach.reduce((a, s) => (Math.hypot(s.x - 60, s.z - 560) < Math.hypot(a.x - 60, a.z - 560) ? s : a), spots.beach[0]);
    const sites = [wakeSpot]; taken.push(wakeSpot);
    for (let i = 0; i < 10; i++) { const s = pick(spots.beach, 140, taken); if (s) sites.push(s); }
    this.flocks = [];
    for (const s of sites) {
      const flock = { home: s, birds: [], state: 'ground', t: 0 };
      const n = 3 + Math.floor(r() * 4), tattler = r() < 0.35;
      for (let i = 0; i < n; i++) {
        const b = add('plover', { flock, state: 'ground', fold: 1, amp: 0, speed: 12 + r() * 2, freq: 9 + r() * 2,
          tint: tattler ? [0.9, 1.05, 1.35].map((c) => c * (0.85 + r() * 0.1)) : [0.9 + r() * 0.2, 0.9 + r() * 0.15, 0.9] });
        b.pos.set(s.x + (r() - 0.5) * 6, 0, s.z + (r() - 0.5) * 6);
        b.pos.y = heightAt(b.pos.x, b.pos.z) + 0.11;
        flock.birds.push(b);
      }
      this.flocks.push(flock);
    }
    const hTaken = [];
    for (let i = 0; i < 9; i++) {
      const list = i < 5 ? spots.mud : spots.flats;
      const s = pick(list.length ? list : spots.beach, 120, hTaken);
      if (!s) continue;
      const white = r() < 0.25;
      const b = add('heron', { state: 'ground', fold: 1, amp: 0, speed: 7.5, freq: 2.3, home: s, tint: white ? [15, 14.5, 13] : null });
      b.pos.set(s.x, 0, s.z); b.pos.y = heightAt(s.x, s.z) + 0.5;
    }
    // fruit bats: a commuting band that keeps company with the player at dusk and through the night
    for (let i = 0; i < 14; i++) add('bat', { state: 'off', speed: 7 + r() * 2.5, freq: 2.6 + r() * 0.6, amp: 0.9, alt: 25 + r() * 45 });

    // one instanced mesh per species
    const counts = {};
    for (const b of this.birds) { b.idx = counts[b.kind] = (counts[b.kind] || 0); counts[b.kind]++; }
    for (const [kind, n] of Object.entries(counts)) {
      const sp = SPECIES[kind], geo = birdGeometry(sp);
      geo.setAttribute('aAnim', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const mesh = new THREE.InstancedMesh(geo, birdMaterial(sp, geo), n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.name = 'birds-' + kind;
      for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, ZERO); mesh.setColorAt(i, new THREE.Color(1, 1, 1)); }
      this.meshes[kind] = mesh;
      this.root.add(mesh);
    }
    for (const b of this.birds) if (b.tint) this.meshes[b.kind].setColorAt(b.idx, new THREE.Color(...b.tint));
    for (const m of Object.values(this.meshes)) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  newTarget(b, place = false) {
    const r = this.rand, c = b.home;
    if (b.kind === 'booby' || b.kind === 'tern') {
      for (let i = 0; i < 12; i++) {
        const a = r() * TAU, d = Math.sqrt(r()) * c.R;
        const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
        if (heightAt(x, z) > -0.5 && b.kind === 'booby') continue;   // boobies fish over water
        const y = Math.max(ground(x, z), 0) + (b.kind === 'booby' ? 7 + r() * 20 : (r() < 0.25 ? 1.2 + r() * 2 : 5 + r() * 30));
        b.tgt.set(x, y, z);
        break;
      }
      if (place) { b.pos.copy(b.tgt); b.pos.x += (r() - 0.5) * 40; b.pos.z += (r() - 0.5) * 40; b.yaw = r() * TAU; }
    }
  }

  // flush everything near a point (a shot, or someone walking up)
  scare(p, radius) {
    for (const f of this.flocks) if (f.state === 'ground' && Math.hypot(f.home.x - p.x, f.home.z - p.z) < radius) this.flush(f, p);
    for (const b of this.birds) if (b.kind === 'heron' && b.state === 'ground' && b.pos.distanceTo(p) < radius) this.flushHeron(b, p);
  }

  flush(f, from) {
    const r = this.rand, A = this.G.audio;
    f.state = 'fly'; f.t = 0;
    // fly off along the shore to another beach, away from whatever scared them
    const away = Math.atan2(f.home.z - from.z, f.home.x - from.x);
    let best = null, bestScore = -1e9;
    for (let i = 0; i < 40; i++) {
      const s = this.spots.beach[Math.floor(r() * this.spots.beach.length)];
      const d = Math.hypot(s.x - f.home.x, s.z - f.home.z);
      if (d < 50 || d > 260 || Math.hypot(s.x - from.x, s.z - from.z) < 60) continue;
      const dir = Math.cos(angDiff(away, Math.atan2(s.z - f.home.z, s.x - f.home.x)));
      const score = dir * 2 - Math.abs(d - 120) / 80;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    f.dest = best || f.home;
    f.circle = r() < 0.6;   // most flocks swing out over the water once before they settle
    const c = new THREE.Vector3(f.home.x, heightAt(f.home.x, f.home.z) + 0.5, f.home.z);
    A?.play('bird_flush', { position: c, volume: 0.9, pitch: 1.4 });
    A?.play('plover_call', { position: c, volume: 0.8, when: 0 });
    for (const b of f.birds) {
      b.state = 'fly'; b.fold = 0; b.amp = 0.85; b.t = r() * 0.3;
      b.yaw = away + (r() - 0.5) * 0.8; b.pitch = 0.6;
      b.off = new THREE.Vector3((r() - 0.5) * 5, (r() - 0.5) * 1.5, (r() - 0.5) * 5);
    }
    f.wp = this.flockPath(f, away);
  }

  flockPath(f, away) {
    const h = f.home, d = f.dest, pts = [];
    pts.push(new THREE.Vector3(h.x + Math.cos(away) * 25, 4, h.z + Math.sin(away) * 25));
    if (f.circle) {
      // out over the water: the side of the beach that is lowest
      const out = Math.atan2(h.z, h.x);
      pts.push(new THREE.Vector3((h.x + d.x) / 2 + Math.cos(out) * 70, 7, (h.z + d.z) / 2 + Math.sin(out) * 70));
    }
    pts.push(new THREE.Vector3(d.x, heightAt(d.x, d.z) + 2.5, d.z));
    pts.push(new THREE.Vector3(d.x, heightAt(d.x, d.z) + 0.11, d.z));
    return pts;
  }

  flushHeron(b, from) {
    const r = this.rand, A = this.G.audio;
    const list = [...this.spots.mud, ...this.spots.flats];
    let dest = null;
    for (let i = 0; i < 40 && !dest; i++) {
      const s = list[Math.floor(r() * list.length)];
      const d = s && Math.hypot(s.x - b.pos.x, s.z - b.pos.z);
      if (s && d > 70 && d < 260 && Math.hypot(s.x - from.x, s.z - from.z) > 80) dest = s;
    }
    if (!dest) return;
    b.state = 'fly'; b.fold = 0; b.amp = 0.9; b.home = dest; b.t = 0;
    b.yaw = Math.atan2(b.pos.x - from.x, b.pos.z - from.z); b.pitch = 0.5;
    b.tgt.set(dest.x, heightAt(dest.x, dest.z) + 9, dest.z);
    A?.play('heron_croak', { position: b.pos, volume: 1 });
    A?.play('bird_flush', { position: b.pos, volume: 0.6, pitch: 0.7 });
  }

  updateBirds(dt, time, cam) {
    const G = this.G, r = this.rand, A = G.audio;
    const sun = G.sky?.sunFactor ?? 1, storm = G.weather?.state.storm ?? 0;
    const daylight = smooth(0.08, 0.3, sun) * (1 - smooth(0.4, 0.8, storm));
    const batTime = (1 - smooth(0.15, 0.45, sun)) * (1 - smooth(0.5, 0.9, storm));
    const density = clamp(G.settings?.vegetation ?? 1, 0.35, 1);
    const P = G.player, playing = G.state === 'playing';
    // flush shorebirds and herons as the player comes close (further if running)
    if (playing && P) {
      const rad = P.sprinting ? 20 : P.crouched ? 6 : 12;
      for (const f of this.flocks) if (f.state === 'ground' && Math.hypot(f.home.x - P.pos.x, f.home.z - P.pos.z) < rad + 3 && Math.abs(P.pos.y - heightAt(f.home.x, f.home.z)) < 8) this.flush(f, P.pos);
      for (const b of this.birds) if (b.kind === 'heron' && b.state === 'ground' && Math.hypot(b.pos.x - P.pos.x, b.pos.z - P.pos.z) < rad * 1.6 + 4) this.flushHeron(b, P.pos);
    }
    for (const f of this.flocks) if (f.state === 'fly') this.updateFlock(f, dt);
    this.callGap -= dt;

    for (const b of this.birds) {
      const mesh = this.meshes[b.kind];
      const dCam = b.pos.distanceTo(cam);
      // seabirds go to roost at night and in storms; the ones nearby finish their business first
      let active = true;
      if (b.kind === 'frigate' || b.kind === 'booby' || b.kind === 'tern') active = b.seed < daylight * density || (b.visible && dCam < 90);
      else if (b.kind === 'bat') active = b.seed < batTime * density;
      else active = b.seed < Math.max(0.5, density);
      if (b.kind === 'bat') this.updateBat(b, dt, cam, active);
      else if (!active) { if (b.visible) { mesh.setMatrixAt(b.idx, ZERO); b.visible = false; } continue; }
      else if (dCam > 1300 && b.kind !== 'frigate') { if (b.visible) { mesh.setMatrixAt(b.idx, ZERO); b.visible = false; } continue; }
      else if (b.kind === 'frigate') this.updateFrigate(b, dt, time);
      else if (b.kind === 'booby') this.updateBooby(b, dt, cam, dCam);
      else if (b.kind === 'tern') this.updateTern(b, dt);
      else if (b.kind === 'heron') this.updateHeron(b, dt, time);
      else if (b.kind === 'plover') this.updatePlover(b, dt, time);
      if (b.state === 'off' || b.state === 'under') { if (b.visible) { mesh.setMatrixAt(b.idx, ZERO); b.visible = false; } continue; }
      // calls from birds near the listener, never more than a few a second
      b.call -= dt;
      if (b.call <= 0) {
        b.call = 4 + r() * (b.kind === 'tern' ? 14 : 30);
        const snd = { tern: 'tern_call', booby: 'booby_call', plover: 'plover_call', bat: 'bat_chitter', heron: null, frigate: null }[b.kind];
        if (snd && dCam < 110 && this.callGap <= 0 && (b.state !== 'ground' || b.kind === 'plover')) {
          A?.play(snd, { position: b.pos, volume: b.kind === 'plover' ? 0.5 : 0.85, pitch: 0.92 + r() * 0.16 });
          this.callGap = 0.35;
        }
      }
      b.phase += dt * TAU * b.freq;
      if (b.phase > 1e4) b.phase -= TAU * 1000;
      _e.set(-b.pitch, b.yaw, b.roll, 'YXZ'); _q.setFromEuler(_e);
      _s.setScalar(b.scale);
      _m.compose(b.pos, _q, _s);
      mesh.setMatrixAt(b.idx, _m);
      const an = mesh.geometry.attributes.aAnim.array;
      an[b.idx * 3] = b.phase; an[b.idx * 3 + 1] = b.amp; an[b.idx * 3 + 2] = b.fold;
      b.visible = true;
    }
    for (const m of Object.values(this.meshes)) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.aAnim.needsUpdate = true; }
  }

  updateFrigate(b, dt, time) {
    // ride a thermal round and round, the circle drifting downwind; a few lazy flaps now and then
    b.ang += (b.dir * b.speed / b.R) * dt;
    const wind = this.G.weather?.state.wind ?? 0.6;
    b.cx += -0.91 * wind * 0.6 * dt; b.cz += -0.4 * wind * 0.6 * dt;
    const h = b.home;
    if (Math.hypot(b.cx - h.x, b.cz - h.z) > 120) { b.cx = lerp(b.cx, h.x, dt * 0.02); b.cz = lerp(b.cz, h.z, dt * 0.02); }
    const x = b.cx + Math.cos(b.ang) * b.R, z = b.cz + Math.sin(b.ang) * b.R;
    const y = b.alt + Math.sin(time * 0.05 + b.seed * 9) * 18;
    const yaw = Math.atan2(x - b.pos.x, z - b.pos.z);
    if (b.pos.lengthSq() > 0) { b.yaw = b.yaw + angDiff(b.yaw, yaw) * Math.min(1, dt * 4); b.pitch = clamp(Math.atan2(y - b.pos.y, Math.max(0.01, Math.hypot(x - b.pos.x, z - b.pos.z))), -0.3, 0.3); }
    else b.yaw = yaw;
    b.pos.set(x, y, z);
    b.roll = b.dir * -0.3;
    b.t -= dt;
    if (b.t < 0) { b.t = 12 + this.rand() * 25; b.flapFor = 1.5 + this.rand() * 1.5; }
    b.flapFor = (b.flapFor || 0) - dt;
    b.amp = lerp(b.amp, b.flapFor > 0 ? 0.35 : 0, Math.min(1, dt * 4));
  }

  updateBooby(b, dt, cam, dCam) {
    const r = this.rand, G = this.G;
    b.t -= dt;
    switch (b.state) {
      case 'cruise': {
        // flap-flap-glide low over the swell, then a plunge when a fish shows
        if (fly(b, dt, 1.1, 0.35) < 10) this.newTarget(b);
        const cycle = (b.t % 3 + 3) % 3;
        b.amp = lerp(b.amp, cycle < 1.4 ? 0.55 : 0, Math.min(1, dt * 5));
        b.fold = lerp(b.fold, 0, Math.min(1, dt * 4));
        if (b.t < -30) b.t = 0;
        const water = ground(b.pos.x, b.pos.z) <= 0.01 && heightAt(b.pos.x, b.pos.z) < -1.5;
        if (water && b.pos.y > 8 && r() < dt / (dCam < 300 ? 25 : 60)) { b.state = 'dive'; b.t = 0; }
        break;
      }
      case 'dive': {
        b.fold = Math.min(1, b.fold + dt * 2.5);
        b.amp = 0;
        b.pitch = lerp(b.pitch, -1.25, Math.min(1, dt * 3));
        b.speed = Math.min(26, b.speed + dt * 18);
        b.pos.x += Math.sin(b.yaw) * Math.cos(b.pitch) * b.speed * dt;
        b.pos.z += Math.cos(b.yaw) * Math.cos(b.pitch) * b.speed * dt;
        b.pos.y += Math.sin(b.pitch) * b.speed * dt;
        const w = G.water ? G.water.waveHeight(b.pos.x, b.pos.z, this.time, 30) : 0;
        if (b.pos.y <= w) {
          b.pos.y = w;
          if (dCam < 400) {
            G.fx?.splash(b.pos, 0.55);
            G.audio?.play('splash_small', { position: b.pos, volume: 0.7, pitch: 0.85 });
          }
          b.state = 'under'; b.t = 1 + r() * 1.5;
        }
        break;
      }
      case 'under':
        if (b.t <= 0) { b.state = 'sit'; b.t = 3 + r() * 6; b.pitch = 0; b.roll = 0; b.speed = 0; }
        break;
      case 'sit': {
        const w = G.water ? G.water.waveHeight(b.pos.x, b.pos.z, this.time, 30) : 0;
        b.pos.y = w + 0.02; b.fold = 1; b.amp = 0;
        b.pitch = 0.08; b.roll = Math.sin(this.time * 1.3 + b.seed * 20) * 0.08;
        if (b.t <= 0) { b.state = 'takeoff'; b.t = 2.5; b.fold = 0; this.newTarget(b); }
        break;
      }
      case 'takeoff': {
        b.amp = 0.95; b.freq = 5;
        b.speed = Math.min(11, b.speed + dt * 6);
        b.pitch = 0.18;
        b.pos.x += Math.sin(b.yaw) * b.speed * dt;
        b.pos.z += Math.cos(b.yaw) * b.speed * dt;
        b.pos.y += b.speed * 0.25 * dt;
        if (b.t <= 0) { b.state = 'cruise'; b.freq = 3.6; b.t = 0; }
        break;
      }
    }
  }

  updateTern(b, dt) {
    // buoyant, wandering flight; noddies dip to the surface to pick up fry
    if (fly(b, dt, 2.2, 0.6) < 6) this.newTarget(b);
    b.amp = 0.7 + Math.sin(this.time * 0.7 + b.seed * 30) * 0.15;
    b.speed = lerp(b.speed, 8 + b.seed * 3 + Math.sin(this.time * 0.9 + b.seed * 13) * 2, dt);
  }

  updateFlock(f, dt) {
    f.t += dt;
    let landed = 0;
    for (const b of f.birds) {
      if (b.state === 'ground') { landed++; continue; }
      b.t -= dt;
      if (b.t > 0) continue;
      const wi = Math.min(b.wpi || 0, f.wp.length - 1), wp = f.wp[wi];
      const gy = wi < f.wp.length - 2 ? Math.max(ground(wp.x + b.off.x, wp.z + b.off.z), 0) + wp.y : wp.y;
      b.tgt.set(wp.x + b.off.x, gy + b.off.y * (wi < f.wp.length - 1 ? 1 : 0), wp.z + b.off.z);
      const last = wi === f.wp.length - 1;
      b.speed = last ? Math.max(2, Math.min(b.speed, b.pos.distanceTo(b.tgt) * 1.5)) : 12;
      const d = fly(b, dt, last ? 4 : 2.5, 0.9);
      b.amp = last ? 0.6 : 0.85;
      if (last && b.pos.distanceTo(b.tgt) < 0.6) {
        b.state = 'ground'; b.fold = 1; b.amp = 0; b.pitch = 0; b.roll = 0; b.wpi = 0;
        b.pos.y = heightAt(b.pos.x, b.pos.z) + 0.11;
      } else if (!last && d < 6) b.wpi = wi + 1;
    }
    if (landed === f.birds.length) { f.state = 'ground'; f.home = f.dest; }
  }

  updatePlover(b, dt, time) {
    if (b.state !== 'ground') return;
    // run a few steps, stop, bob and peck
    b.t -= dt;
    if (b.t <= 0) {
      const r = this.rand;
      b.t = 0.8 + r() * 2.5;
      b.run = r() < 0.55 ? 0.4 + r() * 0.6 : 0;
      b.yaw += (r() - 0.5) * 2.2;
      const h = b.flock.home;
      if (Math.hypot(b.pos.x - h.x, b.pos.z - h.z) > 7) b.yaw = Math.atan2(h.x - b.pos.x, h.z - b.pos.z);
    }
    if (b.run > 0) {
      b.run -= dt;
      const nx = b.pos.x + Math.sin(b.yaw) * 2.2 * dt, nz = b.pos.z + Math.cos(b.yaw) * 2.2 * dt, nh = heightAt(nx, nz);
      if (nh > 0.0 && nh < 1.4) { b.pos.x = nx; b.pos.z = nz; b.pos.y = nh + 0.11; }
      b.pitch = 0;
    } else b.pitch = Math.sin(time * 6 + b.seed * 40) > 0.7 ? -0.5 : 0;   // pecking
  }

  updateHeron(b, dt, time) {
    if (b.state === 'ground') {
      // stand stock still, stalking; every so often a slow step and a stab at the water
      b.t -= dt;
      if (b.t <= 0) { b.t = 3 + this.rand() * 8; b.yaw += (this.rand() - 0.5) * 1.2; }
      b.pitch = b.t < 0.4 ? -0.6 : 0.15;
      b.pos.y = heightAt(b.pos.x, b.pos.z) + 0.5;
      return;
    }
    const d = fly(b, dt, 0.8, 0.35);
    b.amp = 0.85;
    if (d < 40) { b.tgt.y = heightAt(b.tgt.x, b.tgt.z) + 0.5; b.speed = Math.max(2, Math.min(7.5, d * 0.3)); b.amp = 0.7; }
    if (d < 0.8) {
      b.state = 'ground'; b.fold = 1; b.amp = 0; b.pitch = 0.15; b.roll = 0; b.speed = 7.5; b.t = 2;
    }
  }

  updateBat(b, dt, cam, active) {
    const r = this.rand;
    if (b.state === 'off') {
      if (!active) return;
      // join the evening stream: appear far out ahead of or beside the player, beyond easy sight
      const a = r() * TAU, d = 220 + r() * 120;
      const x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d;
      b.pos.set(x, Math.max(ground(x, z), 0) + b.alt, z);
      const across = a + Math.PI + (r() - 0.5) * 1.2;
      b.yaw = Math.atan2(Math.cos(across), Math.sin(across));
      b.state = 'fly'; b.t = 0;
    }
    b.t -= dt;
    if (b.t <= 0) {
      b.t = 3 + r() * 6;
      const a = b.yaw + (r() - 0.5) * 1.0, d = 120;
      const x = b.pos.x + Math.sin(a) * d, z = b.pos.z + Math.cos(a) * d;
      b.tgt.set(x, Math.max(ground(x, z), 0) + b.alt, z);
    }
    fly(b, dt, 0.7, 0.4);
    b.pos.y = Math.max(b.pos.y, Math.max(ground(b.pos.x, b.pos.z), 0) + 12);
    if (b.pos.distanceTo(cam) > 420 || (!active && b.pos.distanceTo(cam) > 150)) b.state = 'off';
  }

  // ---------------------------------------------------------------- fireflies
  buildFireflies() {
    const n = 220, g = new THREE.BufferGeometry();
    this.ffPos = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const ph = new Float32Array(n), sy = new Float32Array(n), r = this.rand;
    for (let i = 0; i < n; i++) { ph[i] = r(); sy[i] = r() < 0.85 ? 1 : 0; }
    g.setAttribute('position', this.ffPos);
    g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    g.setAttribute('aSync', new THREE.BufferAttribute(sy, 1));
    this.ffMat = new THREE.ShaderMaterial({
      vertexShader: FLY_VS, fragmentShader: FLY_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uOn: { value: 0 }, uScale: { value: 800 } },
    });
    this.ff = new THREE.Points(g, this.ffMat);
    this.ff.frustumCulled = false; this.ff.visible = false;
    this.ffN = n; this.ffCenter = null;
    // trees indexed by 32 m cells so the nearest few can be found fast
    this.treeCells = new Map();
    for (const t of mangroveTrees()) {
      const k = Math.floor(t.x / 32) + ',' + Math.floor(t.z / 32);
      (this.treeCells.get(k) || this.treeCells.set(k, []).get(k)).push(t);
    }
    this.root.add(this.ff);
  }

  updateFireflies(dt, time, cam) {
    const G = this.G, night = 1 - smooth(0.04, 0.2, G.sky?.sunFactor ?? 1);
    const rain = G.weather?.state.rain ?? 0;
    const on = night * (1 - smooth(0.3, 0.7, rain));
    if (on < 0.01 || regionAt(cam.x, cam.z).mangroves < 0.2) { this.ff.visible = false; return; }
    if (!this.ffCenter || Math.hypot(cam.x - this.ffCenter.x, cam.z - this.ffCenter.z) > 25) this.placeFireflies(cam);
    this.ff.visible = this.ffCount > 0;
    const fov = (G.camera?.fov ?? 60) * Math.PI / 180;
    this.ffMat.uniforms.uTime.value = time;
    this.ffMat.uniforms.uOn.value = on;
    this.ffMat.uniforms.uScale.value = (G.render?.h || innerHeight) / (2 * Math.tan(fov / 2));
  }

  placeFireflies(cam) {
    this.ffCenter = { x: cam.x, z: cam.z };
    const near = [], ci = Math.floor(cam.x / 32), cj = Math.floor(cam.z / 32);
    for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) for (const t of this.treeCells.get(i + ',' + j) || []) {
      const d = Math.hypot(t.x - cam.x, t.z - cam.z);
      if (d < 70) near.push([d + t.seed * 25, t]);
    }
    near.sort((a, b) => a[0] - b[0]);
    const trees = near.slice(0, 14).map((n) => n[1]).filter((t) => t.seed < 0.7);
    const P = this.ffPos.array, r = mulberry32(Math.floor(cam.x) * 7 + Math.floor(cam.z));
    let k = 0;
    for (const t of trees) {
      const per = Math.floor(this.ffN / Math.max(1, trees.length)), base = Math.max(0, t.h) + 1.4;
      for (let i = 0; i < per && k < this.ffN; i++, k++) {
        const a = r() * TAU, d = Math.sqrt(r()) * 2.6 * (t.s / 0.5);
        P[k * 3] = t.x + Math.cos(a) * d; P[k * 3 + 1] = base + r() * 3.2 * (t.s / 0.5); P[k * 3 + 2] = t.z + Math.sin(a) * d;
      }
    }
    this.ffCount = k;
    this.ff.geometry.setDrawRange(0, k);
    this.ffPos.needsUpdate = true;
  }

  // ---------------------------------------------------------------- fish
  buildFish() {
    const body = new THREE.SphereGeometry(0.5, 8, 6);
    body.scale(0.075, 0.09, 0.36);
    const tail = new THREE.BufferGeometry();
    tail.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.16, 0, 0.07, -0.26, 0, -0.07, -0.26, 0, 0, -0.16, 0, -0.07, -0.26, 0, 0.07, -0.26], 3));
    tail.computeVertexNormals();
    const geo = mergeSimple([body.toNonIndexed(), tail]);
    const mat = new THREE.MeshStandardMaterial({ color: 0xaab6bf, metalness: 0.75, roughness: 0.28 });
    this.fish = new THREE.InstancedMesh(geo, mat, 8);
    this.fish.frustumCulled = false;
    this.fish.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 8; i++) this.fish.setMatrixAt(i, ZERO);
    this.root.add(this.fish);
    this.jumps = [];
    this.nextJump = 3;
  }

  updateFish(dt, time, cam) {
    const G = this.G, r = this.rand;
    const W = G.water;
    this.nextJump -= dt;
    if (this.nextJump <= 0 && !(G.player?.underwater) && (G.state === 'playing' || G.state === 'title')) {
      const sun = G.sky?.sunFactor ?? 1, dusk = 1 - Math.abs(sun - 0.35) * 2;
      this.nextJump = (2 + r() * 6) / (1 + Math.max(0, dusk));
      const fwd = G.camera ? G.camera.getWorldDirection(_v) : _v.set(0, 0, 1);
      for (let tries = 0; tries < 10; tries++) {
        const a = Math.atan2(fwd.z, fwd.x) + (r() - 0.5) * 1.6, d = 10 + r() * 40;
        const x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d;
        const lvl = waterLevelAt(x, z), depth = lvl - heightAt(x, z);
        if (depth < 0.6) continue;
        const kind = r() < 0.3 ? 'needle' : 'mullet', h = r() * TAU;
        const n = kind === 'needle' ? 4 + Math.floor(r() * 4) : 1 + Math.floor(r() * 2.2);
        this.jumps.push({ kind, x, z, lvl, dx: Math.sin(h), dz: Math.cos(h), left: n, t: 0,
          dur: kind === 'needle' ? 0.22 : 0.55 + r() * 0.25, hgt: kind === 'needle' ? 0.12 : 0.45 + r() * 0.6, len: kind === 'needle' ? 2.2 : 1.4 + r() * 1.2, first: true });
        break;
      }
    }
    let slot = 0;
    for (let i = this.jumps.length - 1; i >= 0; i--) {
      const j = this.jumps[i];
      if (j.first) { j.first = false; this.splashAt(j.x, j.lvl, j.z, j.kind === 'needle' ? 0.12 : 0.2, cam); }
      j.t += dt / j.dur;
      if (j.t >= 1) {
        j.x += j.dx * j.len; j.z += j.dz * j.len;
        this.splashAt(j.x, j.lvl, j.z, j.kind === 'needle' ? 0.12 : 0.28, cam);
        j.left--; j.t = 0;
        if (j.left <= 0 || waterLevelAt(j.x, j.z) - heightAt(j.x, j.z) < 0.4) { this.jumps.splice(i, 1); continue; }
        if (j.kind === 'mullet') { j.hgt *= 0.6; j.len *= 0.7; j.dur *= 0.8; }
      }
      if (slot >= 8) continue;
      const u = j.t, x = j.x + j.dx * j.len * u, z = j.z + j.dz * j.len * u;
      const y = j.lvl + 4 * j.hgt * u * (1 - u) - 0.05;
      const slope = (4 * j.hgt * (1 - 2 * u)) / j.len;
      _e.set(-Math.atan(slope), Math.atan2(j.dx, j.dz), j.kind === 'mullet' ? Math.sin(time * 20) * 0.3 : 0, 'YXZ'); _q.setFromEuler(_e);
      _s.setScalar(j.kind === 'needle' ? 0.9 : 1);
      _m.compose(_v.set(x, y, z), _q, _s);
      this.fish.setMatrixAt(slot++, _m);
    }
    for (let i = slot; i < 8; i++) this.fish.setMatrixAt(i, ZERO);
    this.fish.instanceMatrix.needsUpdate = true;
  }

  splashAt(x, y, z, s, cam) {
    _v.set(x, y, z);
    this.G.fx?.splash(_v, s);
    if (_v.distanceTo(cam) < 60) this.G.audio?.play('splash_small', { position: _v.clone(), volume: 0.18 + s, pitch: 1.5 + this.rand() * 0.4 });
  }

  // ---------------------------------------------------------------- frame
  update(dt, time) {
    const G = this.G, cam = G.camera?.position;
    if (!cam) return;
    this.time = time;
    const show = G.state !== 'intro';
    this.root.visible = show;
    if (!show) { this.boat?.mute(); return; }
    this.updateBirds(dt, time, cam);
    this.updateFireflies(dt, time, cam);
    this.updateFish(dt, time, cam);
    this.boat?.update(dt, time, cam);
    this.ship?.update(dt, time, cam);
  }
}

// merge non-indexed geometries with position + normal only
function mergeSimple(list) {
  const P = [], N = [];
  for (const g of list) {
    if (!g.attributes.normal) g.computeVertexNormals();
    P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  return g;
}

// ================================================================== the smugglers' patrol boat
class PatrolBoat {
  constructor(G, parent) {
    this.G = G;
    this.obj = new THREE.Group();
    this.obj.name = 'patrol-boat';
    const hull = cloneAsset('speedboat');
    if (hull) this.obj.add(hull);
    else {   // fallback: a plain dark hull
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.9, 7), new THREE.MeshStandardMaterial({ color: 0x2f353b, roughness: 0.4 }));
      m.position.y = 0.45; this.obj.add(m);
    }
    // two men aboard: one at the wheel, one forward with a rifle
    const cloth = new THREE.MeshStandardMaterial({ color: 0x2a2c26, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0x5a3c2a, roughness: 0.7 });
    const man = (x, z, ry, rifle) => {
      const g = new THREE.Group();
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.8, 3, 8), cloth); torso.position.y = 0.6; torso.scale.z = 0.75;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), skin); head.position.y = 1.3;
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.12, 0.08, 10), cloth); cap.position.y = 1.38;
      g.add(torso, head, cap);
      if (rifle) {
        const gun = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.95), new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.5, metalness: 0.4 }));
        gun.position.set(0.16, 0.95, 0.15); gun.rotation.x = -0.9; g.add(gun);
      }
      g.position.set(x, 0.3, z); g.rotation.y = ry;
      this.obj.add(g);
    };
    man(0, -1.0, 0, false);
    man(0.45, 1.2, 0.5, true);
    // running lights: red to port, green to starboard, white all-round at the stern
    this.lights = navLights([
      { p: [1.0, 1.05, 2.0], c: [3.5, 0.15, 0.1] },
      { p: [-1.0, 1.05, 2.0], c: [0.15, 3.2, 0.6] },
      { p: [0, 2.1, -3.0], c: [3.2, 3.0, 2.6] },
    ]);
    this.lights.material.uniforms.uPx.value = 7;
    this.obj.add(this.lights);
    parent.add(this.obj);
    // route: a loop well outside the reef, in water more than 12 m deep, smoothed
    const N = 720, R = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const th = (i / N) * TAU;
      let r = reefRadius(th) + 170;
      for (let k = 0; k < 40; k++) {
        let ok = true;
        for (const dr of [-30, 0, 30]) {
          const rr = r + dr;
          for (const dt of [-0.02, 0, 0.02]) if (heightAt(Math.cos(th + dt) * rr, Math.sin(th + dt) * rr) > -12) ok = false;
        }
        if (ok) break;
        r += 10;
      }
      R[i] = r;
    }
    for (let pass = 0; pass < 3; pass++) {
      const S = R.slice();
      for (let i = 0; i < N; i++) { let s = 0; for (let k = -12; k <= 12; k++) s += Math.max(S[(i + k + N) % N], S[i] * 0.97); R[i] = s / 25; }
    }
    this.R = R; this.N = N;
    this.th = 1.1;              // starts south-east, heading round past the beach where you wake
    this.speed = 9; this.idle = 0; this.idled = false;
    this.wake = new Wake(G, parent, { width: 1.1, grow: 0.42, life: 16, n: 64, every: 0.25 });
    this.loop = null;
    this.prev = null;
  }

  radius(th) {
    const f = (((th % TAU) + TAU) % TAU) / TAU * this.N, i = Math.floor(f), t = f - i;
    return lerp(this.R[i % this.N], this.R[(i + 1) % this.N], t);
  }

  mute() { if (this.vol !== 0) { this.vol = 0; this.loop?.setVolume(0); } }

  update(dt, time, cam) {
    const G = this.G, W = G.water;
    // slow to idle at the reef pass now and then and look the lagoon over, then open up again
    const atPass = Math.abs(angDiff(this.th, 0.05)) < 0.015;
    if (atPass && !this.idled) { this.idled = true; this.idle = 18 + Math.random() * 12; }
    if (!atPass && Math.abs(angDiff(this.th, 0.05)) > 0.2) this.idled = false;
    this.idle -= dt;
    const want = this.idle > 0 ? 1.2 : 9 + Math.sin(time * 0.031) * 2;
    this.speed = lerp(this.speed, want, Math.min(1, dt * (want > this.speed ? 0.25 : 0.4)));
    const r = this.radius(this.th);
    this.th += (this.speed / r) * dt;
    const x = Math.cos(this.th) * r, z = Math.sin(this.th) * r;
    const r2 = this.radius(this.th + 0.002), x2 = Math.cos(this.th + 0.002) * r2, z2 = Math.sin(this.th + 0.002) * r2;
    const yaw = Math.atan2(x2 - x, z2 - z);
    const sf = clamp(this.speed / 10, 0, 1);
    const wv = (px, pz) => (W ? W.waveHeight(px, pz, time, 40) : 0);
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = fz, rz = -fx;
    const hb = wv(x + fx * 3, z + fz * 3), hs = wv(x - fx * 3, z - fz * 3), hl = wv(x - rx, z - rz), hr = wv(x + rx, z + rz);
    const o = this.obj;
    o.position.set(x, (hb + hs) * 0.5 - 0.12 + sf * 0.08, z);
    o.rotation.set(-(Math.atan2(hb - hs, 6) * 0.8 + sf * 0.075), yaw, Math.atan2(hr - hl, 2.4) * 0.7 + Math.sin(time * 1.7) * 0.01, 'YXZ');
    // wake from the stern, spray at the bow when someone is close enough to see it
    const sx = x - fx * 3.6, sz = z - fz * 3.6;
    this.wake.track(dt, time, sx, sz, fx, fz, this.speed);
    this.wake.update(time, cam);
    const dCam = Math.hypot(x - cam.x, z - cam.z);
    if (dCam < 300 && this.speed > 4 && G.fx && Math.random() < dt * 30 * sf) {
      const side = Math.random() < 0.5 ? 1 : -1;
      G.fx.alpha.emit({ x: x + fx * 1.6 + rx * side * 1.0, y: o.position.y + 0.2, z: z + fz * 1.6 + rz * side * 1.0,
        vx: rx * side * (1.5 + Math.random() * 2) + fx * this.speed * 0.6, vy: 1 + Math.random() * 1.8, vz: rz * side * (1.5 + Math.random() * 2) + fz * this.speed * 0.6,
        life: 0.6 + Math.random() * 0.5, size0: 0.25, size1: 1.0, c0: [0.92, 0.95, 1], alpha: 0.45, gravity: 9.8, drag: 0.8 });
    }
    const night = 1 - smooth(0.05, 0.3, G.sky?.sunFactor ?? 1);
    this.lights.material.uniforms.uOn.value = night;
    // the outboards: positional, throttle follows speed
    const A = G.audio;
    if (A && !this.loop) this.loop = A.startLoop('outboard', { position: o.position, volume: 1, throttle: 0.7 });
    if (this.loop) {
      this.loop.setPosition(o.position);
      const thr = clamp(this.speed / 11, 0.08, 1), vol = dCam < 1100 ? 1 : 0;
      if (Math.abs(thr - (this.thr ?? -1)) > 0.03) { this.thr = thr; this.loop.setParam('throttle', thr); }
      if (vol !== this.vol) { this.vol = vol; this.loop.setVolume(vol); }
    }
  }
}

// ================================================================== the cargo ship on the horizon
class CargoShip {
  constructor(G, parent) {
    this.G = G;
    const o = (this.obj = new THREE.Group());
    o.name = 'cargo-ship';
    const L = 150, B = 24;
    // hull: deck outline extruded downward, a raked bow and a square transom
    const sh = new THREE.Shape();
    sh.moveTo(-B / 2, -L / 2);
    sh.lineTo(B / 2, -L / 2);
    sh.lineTo(B / 2, L / 2 - 32);
    sh.quadraticCurveTo(B / 2, L / 2 - 6, 0, L / 2);
    sh.quadraticCurveTo(-B / 2, L / 2 - 6, -B / 2, L / 2 - 32);
    sh.lineTo(-B / 2, -L / 2);
    const hg = new THREE.ExtrudeGeometry(sh, { depth: 16, bevelEnabled: false, curveSegments: 10 });
    hg.rotateX(Math.PI / 2);          // shape (x, y) -> (x, -depth, y): deck on top at y = 0
    hg.translate(0, 11, 0);
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x1f2a33, roughness: 0.55, metalness: 0.2 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x5b5f5c, roughness: 0.85 });
    const hull = new THREE.Mesh(hg, [deckMat, hullMat]);
    o.add(hull);
    // red boot-top at the waterline
    const boot = new THREE.Mesh(new THREE.BoxGeometry(B + 0.1, 1.2, L - 40), new THREE.MeshStandardMaterial({ color: 0x7a1f19, roughness: 0.7 }));
    boot.position.set(0, -0.1, -18); o.add(boot);
    // accommodation block aft with rows of windows, bridge wings and the funnel
    const win = document.createElement('canvas'); win.width = 64; win.height = 64;
    const cx = win.getContext('2d');
    cx.fillStyle = '#e8e6df'; cx.fillRect(0, 0, 64, 64);
    cx.fillStyle = '#26323a';
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) cx.fillRect(x * 16 + 4, y * 16 + 5, 9, 6);
    const wt = new THREE.CanvasTexture(win); wt.colorSpace = THREE.SRGBColorSpace; wt.wrapS = wt.wrapT = THREE.RepeatWrapping; wt.repeat.set(5, 4);
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, map: wt, roughness: 0.6 });
    const plain = new THREE.MeshStandardMaterial({ color: 0xe6e4dd, roughness: 0.6 });
    const acc = new THREE.Mesh(new THREE.BoxGeometry(20, 15, 13), [white, white, plain, plain, white, white]);
    acc.position.set(0, 11 + 7.5, -L / 2 + 16); o.add(acc);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(B + 2, 3, 6), [white, white, plain, plain, white, white]);
    bridge.position.set(0, 11 + 16.5, -L / 2 + 21); o.add(bridge);
    const funnel = new THREE.Mesh(new THREE.BoxGeometry(5, 9, 6.5), new THREE.MeshStandardMaterial({ color: 0x9a2a20, roughness: 0.6 }));
    funnel.position.set(0, 11 + 19, -L / 2 + 12.5); o.add(funnel);
    const top = new THREE.Mesh(new THREE.BoxGeometry(5.1, 1.5, 6.6), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.7 }));
    top.position.set(0, 11 + 24, -L / 2 + 12.5); o.add(top);
    const mastMat = new THREE.MeshStandardMaterial({ color: 0xd8d6d0, roughness: 0.6 });
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 10, 6), mastMat); mast.position.set(0, 11 + 23, -L / 2 + 21); o.add(mast);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 12, 6), mastMat); fore.position.set(0, 11 + 6, L / 2 - 14); o.add(fore);
    // containers: twenty-foot boxes stacked in bays, one instanced mesh
    const rnd = mulberry32(3131), cols = [0x1d4f91, 0xb5261e, 0xd86a1c, 0x2f6b3a, 0x8a8d8f, 0xe2e0d8, 0x6a3d2a, 0xcfa12a, 0x0f6f7a];
    const boxes = [];
    for (let bay = 0; bay < 15; bay++) {
      const z = -L / 2 + 30 + bay * 6.4;
      if (z > L / 2 - 28) break;
      const rows = z > L / 2 - 40 ? 6 : 8;
      for (let row = 0; row < rows; row++) {
        const tiers = 1 + Math.floor(rnd() * 4.2);
        for (let t = 0; t < tiers; t++) boxes.push([(row - (rows - 1) / 2) * 2.5, 11 + 1.3 + t * 2.6, z, cols[Math.floor(rnd() * cols.length)]]);
      }
    }
    const cg = new THREE.BoxGeometry(2.44, 2.59, 6.06);
    const cm = new THREE.InstancedMesh(cg, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0.15 }), boxes.length);
    const c = new THREE.Color();
    boxes.forEach(([x, y, z, col], i) => { cm.setMatrixAt(i, _m.makeTranslation(x, y, z)); cm.setColorAt(i, c.setHex(col).multiplyScalar(0.8 + rnd() * 0.3)); });
    o.add(cm);
    // masthead, sidelights, stern light and deck lighting for the night
    this.lights = navLights([
      { p: [0, 11 + 28.5, -L / 2 + 21], c: [3, 2.9, 2.6] }, { p: [0, 11 + 12.5, L / 2 - 14], c: [3, 2.9, 2.6] },
      { p: [B / 2 + 1, 11 + 17, -L / 2 + 21], c: [3.5, 0.15, 0.1] }, { p: [-(B / 2 + 1), 11 + 17, -L / 2 + 21], c: [0.15, 3.2, 0.6] },
      { p: [0, 11 + 2, -L / 2], c: [3, 2.9, 2.6] },
      { p: [-8, 11 + 12, -L / 2 + 10], c: [2.6, 1.6, 0.6] }, { p: [8, 11 + 12, -L / 2 + 10], c: [2.6, 1.6, 0.6] },
    ]);
    this.lights.material.uniforms.uPx.value = 10;
    o.add(this.lights);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; } });
    parent.add(o);
    // course: due east, far out past the south side of the island
    this.z = 1900; this.x = -1400; this.speed = 6.5;
    o.rotation.y = Math.PI / 2;
    this.wake = new Wake(G, parent, { width: 11, grow: 0.06, life: 50, n: 50, every: 1.2, alpha: 0.5 });
    this.horn = false;
  }

  update(dt, time, cam) {
    const G = this.G, W = G.water;
    this.x += this.speed * dt;
    if (this.x > 3400) { this.x = -3400; this.wake.pts.length = 0; this.horn = false; }
    const o = this.obj;
    const roll = W ? W.waveHeight(this.x, this.z - 8, time, 60) - W.waveHeight(this.x, this.z + 8, time, 60) : 0;
    o.position.set(this.x, -0.6 + (W ? W.waveHeight(this.x, this.z, time, 60) * 0.25 : 0), this.z);
    o.rotation.set(0, Math.PI / 2, roll * 0.02, 'YXZ');
    this.wake.track(dt, time, this.x - 75, this.z, 1, 0, this.speed);
    // she is a kilometre out and slow: her wake only needs refreshing every third frame
    this.frame = (this.frame || 0) + 1;
    if (this.frame % 3 === 0) this.wake.update(time, cam);
    this.lights.material.uniforms.uOn.value = 1 - smooth(0.05, 0.3, G.sky?.sunFactor ?? 1);
    // a long blast on the horn as she passes the island
    if (!this.horn && this.x > -200 && G.state === 'playing') {
      this.horn = true;
      if (Math.random() < 0.7) G.audio?.play('ship_horn', { position: new THREE.Vector3(this.x, 30, this.z), volume: 1 });
    }
  }
}
