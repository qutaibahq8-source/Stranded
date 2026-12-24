// Shared material patch for the web/assets/veg/* vegetation (palms, trees, understory, grass).
// - wind animation driven by the assets' vertex colours (COLOR_0):
//     R = sway weight (0 at the base -> 1 at frond/branch tips), G = leaf flutter weight, B = per-frond phase 0..1
// - foliage lighting: leaf translucency (sun shining through from behind) and mip-aware alpha so thin
//   leaflets don't dissolve at distance.
//     A = canopy occlusion (1 = exposed .. ~0.3 deep inside a tree crown); multiplies the albedo
// The COLOR_0 data is NOT a tint: materials get vertexColors = false and read the attribute themselves.
import * as THREE from 'three';

export const vegUniforms = {
  uTime: { value: 0 },
  uWind: { value: 1 },                         // 0 calm .. 1 breezy .. 2.5 storm
  uWindDir: { value: new THREE.Vector2(0.8, 0.6).normalize() },
};

// per-kind motion amplitudes (metres at full weight, before instance scale)
export const WIND_PRESETS = {
  palm: { sway: 0.55, bob: 0.35, flutter: 0.05, trans: 0.7 },
  tree: { sway: 0.25, bob: 0.12, flutter: 0.04, trans: 0.45 },
  banana: { sway: 0.12, bob: 0.1, flutter: 0.05, trans: 0.6 },
  plant: { sway: 0.06, bob: 0.05, flutter: 0.03, trans: 0.5 },
  grass: { sway: 0.1, bob: 0.02, flutter: 0.02, trans: 0.5 },
  rigid: { sway: 0.0, bob: 0.0, flutter: 0.0, trans: 0.0 },
};

const WIND_PARS = /* glsl */`
uniform float uTime; uniform float uWind; uniform vec2 uWindDir;
uniform vec4 uVegAmp; // sway, bob, flutter, (unused)
attribute vec4 color;
varying float vVegAO;
vec3 vegWind(vec3 p, vec3 n, vec3 origin) {
  float sway = color.r, flut = color.g, ph = color.b * 6.2832;
  float tp = dot(origin.xz, vec2(0.071, 0.053));
  float t = uTime;
  float gust = 0.6 + 0.4 * sin(t * 0.23 + tp * 0.7) * sin(t * 0.37 + tp * 1.3);
  float w = uWind * gust;
  // primary sway along the wind, with a steady lean component
  float s1 = 0.55 + 0.45 * (0.6 * sin(t * 0.85 + tp) + 0.4 * sin(t * 1.53 + tp * 1.7));
  vec2 d = uWindDir * (uVegAmp.x * w * s1 * sway);
  // cross-wind wobble
  d += vec2(-uWindDir.y, uWindDir.x) * uVegAmp.x * 0.25 * w * sway * sin(t * 1.1 + tp * 2.3);
  p.xz += d;
  // fronds / branches bob up and down, phase per frond
  float sw2 = sway * sway;
  p.y -= uVegAmp.y * w * sw2 * (0.5 + 0.5 * sin(t * 1.9 + ph + tp));
  p.xz += uWindDir * uVegAmp.y * 0.5 * w * sw2 * sin(t * 2.3 + ph * 1.3 + tp);
  // leaflet flutter along the normal
  p += n * (uVegAmp.z * w * flut * sin(t * 9.0 + ph + dot(p, vec3(2.7, 1.9, 2.3))));
  return p;
}
`;

const WIND_MAIN = /* glsl */`
#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 vegOrigin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
#else
  vec3 vegOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
#endif
transformed = vegWind(transformed, objectNormal, vegOrigin);
vVegAO = color.a;
`;

const FRAG_AO_PARS = /* glsl */`
varying float vVegAO;
`;
const FRAG_AO = /* glsl */`
#include <color_fragment>
diffuseColor.rgb *= vVegAO;
`;
// Foliage cards are thin and often seen edge-on: damp the image-based specular so they don't mirror the sky.
const FOLIAGE_SPEC = /* glsl */`
#include <lights_fragment_maps>
#if defined( RE_IndirectSpecular )
  radiance *= 0.15;
#endif
  irradiance *= 1.3;   // skylight filtering through from the other face
`;

const FRAG_PARS = /* glsl */`
uniform float uVegTrans;
void vegTranslucency(IncidentLight L, vec3 n, vec3 v, vec3 albedo, inout ReflectedLight r) {
  float back = clamp(dot(-n, L.direction), 0.0, 1.0);
  float fwd = pow(clamp(dot(v, -L.direction), 0.0, 1.0), 4.0);
  r.directDiffuse += L.color * albedo * (back * 0.8 + fwd * 0.6) * uVegTrans;
}
`;

// Keep thin alpha-tested leaves from vanishing in lower mips (rescale alpha by mip level).
const ALPHA_MIP = /* glsl */`
#if defined( USE_MAP ) && defined( USE_ALPHATEST )
  {
    vec2 tsz = vec2(textureSize(map, 0));
    vec2 dx = dFdx(vMapUv * tsz), dy = dFdy(vMapUv * tsz);
    float mipL = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
    diffuseColor.a *= 1.0 + mipL * 0.28;
  }
#endif
#include <alphatest_fragment>
`;

const RE = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin.split(RE)
  .join(RE + '\n\t\tvegTranslucency( directLight, geometryNormal, geometryViewDir, material.diffuseColor, reflectedLight );');

/**
 * Patch a (GLTF) MeshStandardMaterial for vegetation. Safe to call twice.
 * opts: { kind: 'palm'|'tree'|'banana'|'plant'|'grass'|'rigid', foliage: bool (alpha cards / translucency) }
 */
export function patchVegMaterial(mat, opts = {}) {
  if (!mat || mat.userData.vegPatched) return mat;
  const preset = WIND_PRESETS[opts.kind] || WIND_PRESETS.plant;
  const foliage = opts.foliage ?? (mat.alphaTest > 0 || !!mat.userData.foliage);
  mat.userData.vegPatched = true;
  mat.vertexColors = false;
  if (foliage) {
    mat.side = THREE.DoubleSide;
    mat.shadowSide = THREE.DoubleSide;
    if (mat.alphaTest === 0 && mat.map) mat.alphaTest = 0.5;
    mat.transparent = false;
  }
  const amp = new THREE.Vector4(preset.sway, preset.bob, preset.flutter, 0);
  const trans = { value: foliage ? preset.trans : 0 };
  mat.userData.vegAmp = amp;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    prev?.call(mat, shader, r);
    Object.assign(shader.uniforms, vegUniforms);
    shader.uniforms.uVegAmp = { value: amp };
    shader.uniforms.uVegTrans = trans;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + WIND_PARS)
      .replace('#include <begin_vertex>', WIND_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_AO_PARS)
      .replace('#include <color_fragment>', FRAG_AO);
    if (foliage) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
        .replace('#include <alphatest_fragment>', ALPHA_MIP)
        // a leaf's wax is thin and rough: without this, blades edge-on to the sun flash pure white
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularF90 = 0.18; material.roughness = max(material.roughness, 0.58);')
        .replace('#include <lights_fragment_begin>', LIGHTS_BEGIN)
        .replace('#include <lights_fragment_maps>', FOLIAGE_SPEC);
    }
  };
  const key = `veg-${opts.kind || 'plant'}-${foliage}`;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => key + (prevKey ? prevKey() : '');
  mat.needsUpdate = true;
  return mat;
}

/** Depth material for shadow casting that follows the wind and respects alpha cut-outs. */
export function vegDepthMaterial(mat) {
  if (mat.userData.vegDepth) return mat.userData.vegDepth;
  const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: mat.map || null,
    alphaTest: mat.alphaTest || 0, side: mat.alphaTest > 0 ? THREE.DoubleSide : THREE.FrontSide });
  const amp = mat.userData.vegAmp || new THREE.Vector4();
  dm.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, vegUniforms);
    shader.uniforms.uVegAmp = { value: amp };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + WIND_PARS)
      .replace('#include <begin_vertex>', '#include <beginnormal_vertex>\n' + WIND_MAIN);
  };
  dm.customProgramCacheKey = () => 'vegdepth-' + (mat.alphaTest > 0);
  mat.userData.vegDepth = dm;
  return dm;
}

/** Share identical textures across separately loaded GLBs (each GLTFLoader parse makes its own copies). */
const texCache = new Map();
export function dedupeTextures(mat) {
  for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
    const t = mat[k];
    if (!t || !t.name) continue;
    const key = k + ':' + t.name;
    const have = texCache.get(key);
    if (have && have !== t) { mat[k] = have; t.dispose(); } else if (!have) texCache.set(key, t);
  }
  return mat;
}
