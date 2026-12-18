// Far-distance impostors for web/assets/veg palms & trees (atlases baked by blender/veg_impostors.py).
// Each impostor is one camera-facing quad (cylindrical billboard about +Y) per instance; the vertex shader picks the
// closest of the N pre-rendered views from the instance's yaw and the camera direction, so the same instance matrices
// used for the GLB meshes can be reused unchanged (position, yaw and uniform scale are read from instanceMatrix;
// tilt is ignored). Lit with the regular MeshStandardMaterial pipeline using the baked frame-space normal atlas.
import * as THREE from 'three';

const QUAD = new THREE.PlaneGeometry(1, 1);

/**
 * Load one impostor set (e.g. 'palm_impostors') from `base` ('assets/veg/'). Resolves null if it is missing.
 * Returns { meta, material(itemName) -> MeshStandardMaterial | null, geometry }.
 */
export async function loadImpostorSet(base, name) {
  let meta;
  try {
    const r = await fetch(base + name + '.json');
    if (!r.ok) return null;
    meta = await r.json();
  } catch { return null; }
  const tl = new THREE.TextureLoader();
  const load = (f, srgb) => new Promise((res) => tl.load(base + f, (t) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    res(t);
  }, undefined, () => res(null)));
  const [albedo, normal] = await Promise.all([load(meta.albedo, true), load(meta.normal, false)]);
  if (!albedo) return null;
  const mats = new Map();
  return {
    meta,
    geometry: QUAD,
    material(item) {
      const it = meta.items[item];
      if (!it) return null;
      if (!mats.has(item)) mats.set(item, impostorMaterial(albedo, normal, meta, it));
      return mats.get(item);
    },
  };
}

export function impostorMaterial(albedo, normal, meta, item) {
  const mat = new THREE.MeshStandardMaterial({
    map: albedo, normalMap: normal || null, alphaTest: 0.5, roughness: 0.85, metalness: 0,
    color: new THREE.Color(1.12, 1.12, 1.1), // the baked albedo has no leaf translucency: lift it to match the meshes
  });
  mat.name = 'veg_impostor';
  const U = {
    uImpViews: { value: meta.frames }, uImpRows: { value: meta.atlas[1] / meta.frame },
    uImpRow: { value: item.row }, uImpSize: { value: item.size }, uImpCenterY: { value: item.centerY },
  };
  mat.userData.impostor = U;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uImpViews, uImpRows, uImpRow, uImpSize, uImpCenterY;
varying float vImpFade;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_INSTANCING
  mat4 impM = modelMatrix * instanceMatrix;
#else
  mat4 impM = modelMatrix;
#endif
  vec3 impPos = impM[3].xyz;
  float impScale = length(impM[1].xyz);
  vec3 impToCam = cameraPosition - impPos;
  vec3 impFwd = normalize(vec3(impToCam.x, 0.0, impToCam.z) + vec3(0.0, 0.0, 1e-5));
  vec3 impRight = vec3(impFwd.z, 0.0, -impFwd.x);
  float impYaw = atan(impM[2].x, impM[2].z);
  float impStep = 6.28318530718 / uImpViews;
  float impA = (atan(impFwd.x, impFwd.z) - impYaw) / impStep;
  float impK = mod(floor(impA + 0.5), uImpViews);
  vec2 impUv = vec2((impK + uv.x) / uImpViews, 1.0 - (uImpRow + 1.0 - uv.y) / uImpRows);
  #ifdef USE_MAP
    vMapUv = impUv;
  #endif
  #ifdef USE_NORMALMAP
    vNormalMapUv = impUv;
  #endif`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
  transformedNormal = normalize(mat3(viewMatrix) * impFwd);`)
      .replace('#include <project_vertex>', `
  vec3 impWorld = impPos + impRight * (position.x * uImpSize * impScale)
                + vec3(0.0, 1.0, 0.0) * ((uImpCenterY + position.y * uImpSize) * impScale);
  vec4 mvPosition = viewMatrix * vec4(impWorld, 1.0);
  gl_Position = projectionMatrix * mvPosition;`);
  };
  mat.customProgramCacheKey = () => 'veg-impostor';
  return mat;
}

/** InstancedMesh of impostors for `item`, using the same instance matrices as the full meshes. */
export function makeImpostorMesh(set, item, matrices) {
  const mat = set?.material(item);
  if (!mat) return null;
  const im = new THREE.InstancedMesh(set.geometry, mat, matrices.length);
  for (let i = 0; i < matrices.length; i++) im.setMatrixAt(i, matrices[i]);
  im.castShadow = false; im.receiveShadow = false;
  // the quad's own bounds are meaningless (vertices are placed in the shader): give the cell-sized sphere
  im.computeBoundingSphere();
  const it = set.meta.items[item];
  im.boundingSphere.radius += it.size * 1.5;
  im.frustumCulled = true;
  return im;
}
