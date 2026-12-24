// Aircraft skin: panel lines, rivets, oil-canned sheet metal, chipped leading edges, exhaust soot, salt and scum on
// the floats. All computed per pixel in the aeroplane's own coordinates (metres, +z is the nose), so it needs no
// textures and stays sharp up close. dressPlane(root, wear): wear 0 = freshly washed, 1 = came down in a storm.
import * as THREE from 'three';

const KIND = (n) => (/^wing|^strut|stab|aileron/.test(n) ? 1 : /fin|rudder/.test(n) ? 2 : /^float_[lr]/.test(n) ? 3 : 0);

// position in aeroplane space + which way the panels run, stored once on the shared geometry
export function tagPlane(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || o.geometry.attributes.aPl) return;
    let n = o; while (n.parent && n.parent !== root && !/^(fuselage|wing|part_|float|fin|stab|strut|engine|aileron)/.test(n.name)) n = n.parent;
    const P = o.geometry.attributes.position, a = new Float32Array(P.count * 4), k = KIND(n.name); m.multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m); a.set([v.x, v.y, v.z, k], i * 4); }
    o.geometry.setAttribute('aPl', new THREE.BufferAttribute(a, 4));
  });
}

const PARS = /* glsl */`
varying vec4 vPl; varying vec3 vPn; uniform float uWear;
float pH(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float pN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(pH(i), pH(i + vec2(1, 0)), f.x), mix(pH(i + vec2(0, 1)), pH(i + vec2(1, 1)), f.x), f.y); }
float pF(vec2 p) { return pN(p) * 0.5 + pN(p * 2.1 + 3.7) * 0.3 + pN(p * 4.3 + 9.1) * 0.2; }
float plGroove, plRivet, plTint, plDirt, plChip, plMetal, plHgt;
void planeSkin() {
  vec3 p = vPl.xyz; float k = vPl.w;
  vec2 q, pitch;
  if (k < 0.5) { q = vec2(p.z, atan(p.x, p.y - 2.5) * 0.8); pitch = vec2(0.56, 0.5); }
  else if (k < 1.5) { q = vec2(p.x, p.z - 1.94); pitch = vec2(0.62, 0.52); }
  else if (k < 2.5) { q = vec2(p.y, p.z); pitch = vec2(0.42, 0.6); }
  else { q = vec2(p.z, atan(abs(p.x) - 1.32, p.y - 0.4) * 0.42); pitch = vec2(0.66, 0.4); }
  vec2 fw = max(fwidth(q), vec2(1e-5)); fw = min(fw, vec2(0.2));
  vec2 d = abs(fract(q / pitch + 0.5) - 0.5) * pitch;                                         // distance to the nearest seam, metres
  vec2 g = (1.0 - smoothstep(vec2(0.0014), vec2(0.0014) + fw * 1.2, d)) * clamp(0.0032 / fw, 0.0, 1.0);
  plGroove = max(g.x, g.y);
  float px = max(fw.x, fw.y), rv = 0.0;                                                        // two rows of rivets astride every seam
  if (px < 0.012) {
    vec2 a = vec2(d.x - 0.013, (fract(q.y / 0.034) - 0.5) * 0.034), b = vec2(d.y - 0.013, (fract(q.x / 0.034) - 0.5) * 0.034);
    rv = max(1.0 - smoothstep(0.0034 - px * 0.4, 0.0042 + px, length(a)), 1.0 - smoothstep(0.0034 - px * 0.4, 0.0042 + px, length(b))) * (1.0 - smoothstep(0.004, 0.012, px));
  }
  plRivet = rv;
  vec2 cell = floor(q / pitch + 0.5); plTint = (pH(cell + k * 7.0) - 0.5) * 0.09;
  // slipstream streaks along z, blotches, and grime that collects behind rivet rows and underneath
  float side = k > 0.5 && k < 1.5 ? p.x : p.y * 1.3 + p.x * 0.4, streak = pF(vec2(side * 9.0, p.z * 0.55 + k)), blot = pF(vec2(side, p.z) * 1.9 + 4.0), under = clamp(0.5 - vPn.y * 0.8, 0.0, 1.0);
  plDirt = smoothstep(0.42, 0.85, streak * 0.55 + blot * 0.5 + under * 0.16) * (0.35 + 0.5 * under) + (1.0 - smoothstep(0.0, 0.07, d.x)) * streak * 0.22;
  // paint worn through on whatever meets the air first, round the seams, and in storm scratches
  float fine = pN(vec2(side, p.z) * 46.0) * 0.6 + pN(vec2(side, p.z) * 120.0) * 0.4, edge = smoothstep(0.45, 0.95, vPn.z);
  plChip = smoothstep(0.70, 0.73, fine * 0.72 + edge * 0.24 + (1.0 - smoothstep(0.0, 0.025, min(d.x, d.y))) * 0.10 + blot * 0.10);
  vec2 s1 = vec2(side * 0.86 + p.z * 0.5, p.z * 0.86 - side * 0.5); float scr = smoothstep(0.90, 0.95, pN(vec2(s1.x * 170.0, s1.y * 2.6))) * smoothstep(0.5, 0.75, pF(s1 * 1.7 + 11.0));
  plMetal = clamp(max(plChip, scr * 0.75), 0.0, 1.0) * uWear;
  plHgt = -plGroove * 0.0016 + rv * 0.0011 + (pF(vec2(side, p.z) * 5.0) - 0.5) * 0.010 * uWear * (1.0 - smoothstep(0.01, 0.05, px)) - plMetal * 0.0004;
}
`;
const COLOR = /* glsl */`
#include <color_fragment>
planeSkin();
{
  vec3 p = vPl.xyz; vec3 c = diffuseColor.rgb; float w = uWear;
  c *= 1.0 + plTint; c *= 1.0 - plGroove * 0.62; c *= 1.0 - plRivet * 0.10;
  c = mix(c, vec3(0.115, 0.09, 0.065), clamp(plDirt * (0.18 + 0.62 * w), 0.0, 0.8));
  c = mix(c, vec3(0.36, 0.37, 0.38) * (0.8 + 0.4 * pN(p.xz * 60.0)), plMetal);
  // soot trailing back from the exhaust stub on the starboard belly
  float soot = smoothstep(3.75, 3.2, p.z) * smoothstep(-2.2, 2.2, p.z) * exp(-pow((p.y - 1.9 - (3.4 - p.z) * 0.05) / (0.20 + (3.4 - p.z) * 0.035), 2.0)) * smoothstep(0.02, -0.2, p.x) * step(vPl.w, 0.5);
  soot *= 0.55 + 0.6 * pF(vec2(p.y * 11.0, p.z * 0.9)); c = mix(c, vec3(0.018, 0.016, 0.015), clamp(soot * (0.35 + 0.6 * w), 0.0, 0.9));
  if (vPl.w > 2.5) {          // floats: green-brown scum below the waterline, a crust of salt at its edge
    float l = 0.36 + (pF(vec2(p.z * 1.6, 2.0)) - 0.5) * 0.10 + (pN(vec2(p.z * 24.0, 5.0)) - 0.5) * 0.02, m = smoothstep(l + 0.012, l - 0.05, p.y);
    c = mix(c, vec3(0.13, 0.125, 0.06) * (0.6 + 0.7 * pN(p.zy * 30.0)), m * 0.62 * w); c = mix(c, vec3(0.66, 0.65, 0.6), smoothstep(0.035, 0.0, abs(p.y - l - 0.012)) * 0.55 * w * pN(p.zy * vec2(40.0, 60.0)));
  }
  diffuseColor.rgb = c;
}
`;

export function skinMaterial(m, wear) {
  m.userData.planeWear = wear;
  const u = { value: wear }; m.userData.planeSkin = true; Object.defineProperty(m, 'wear', { value: u, configurable: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uWear = u;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aPl; varying vec4 vPl; varying vec3 vPn;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vPl = aPl; vPn = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS).replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(mix(roughnessFactor + plDirt * 0.34 * uWear + (pN(vPl.xz * 7.0) - 0.5) * 0.12, 0.42, plMetal), 0.08, 1.0);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = mix(metalnessFactor, 0.85, plMetal);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1) * (gl_FrontFacing ? 1.0 : -1.0);
        vec2 dh = clamp(vec2(dFdx(plHgt), dFdy(plHgt)), -0.01, 0.01); vec3 gr = sign(det) * (dh.x * r1 + dh.y * r2); normal = normalize(abs(det) * normal - gr); }`);
  };
  m.customProgramCacheKey = () => 'plane-skin';
  return m;
}

export function dressPlane(root, wear = 1) {
  tagPlane(root);
  const done = new Map();
  root.traverse((o) => {
    if (!o.isMesh || !/^paint_/.test(o.material?.name || '') || !o.geometry.attributes.aPl) return;
    let m = done.get(o.material); if (!m) done.set(o.material, m = skinMaterial(o.material.clone(), wear)); o.material = m;
  });
}
