// Terrain mesh: chunked LOD heightfield with biome vertex colors, detail noise and lagoon caustics.
import * as THREE from 'three';
import { GRID, buildGrid, getGrid, biomeAt, heightAt, POOL, isFreshWater } from './heightfield.js';
import { makeNoiseTexture } from '../util/textures.js';

const CHUNK = 64; // cells per chunk side

export class Terrain {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    scene.add(this.group);
    this.uniforms = {
      uTime: { value: 0 },
      uSun: { value: 1 },
      uDetail: { value: null },
    };
  }

  async build(onProgress) {
    const n = GRID.n;
    if (!getGrid()) buildGrid((p) => onProgress?.(p * 0.5, 'Raising the island'));
    await tick();
    const grid = getGrid();
    // per-sample normals, colors, roughness
    const nrm = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3);
    const rough = new Float32Array(n * n);
    const s2 = GRID.step * 2;
    for (let j = 0; j < n; j++) {
      const z = -GRID.half + j * GRID.step;
      for (let i = 0; i < n; i++) {
        const x = -GRID.half + i * GRID.step;
        const k = j * n + i;
        const hl = grid[j * n + Math.max(0, i - 1)], hr = grid[j * n + Math.min(n - 1, i + 1)];
        const hd = grid[Math.max(0, j - 1) * n + i], hu = grid[Math.min(n - 1, j + 1) * n + i];
        let nx = hl - hr, ny = s2, nz = hd - hu;
        const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        nrm[k * 3] = nx; nrm[k * 3 + 1] = ny; nrm[k * 3 + 2] = nz;
        const h = grid[k];
        const [r, g, b, ro] = biomeAt(x, z, h, 1 - ny);
        col[k * 3] = srgbToLinear(r); col[k * 3 + 1] = srgbToLinear(g); col[k * 3 + 2] = srgbToLinear(b);
        rough[k] = ro;
      }
      if ((j & 63) === 0) { onProgress?.(0.5 + 0.3 * j / n, 'Painting biomes'); await tick(); }
    }
    this.normals = nrm; this.colors = col;

    this.material = this.makeMaterial();
    const chunks = (n - 1) / CHUNK;
    let made = 0;
    for (let cj = 0; cj < chunks; cj++) {
      for (let ci = 0; ci < chunks; ci++) {
        const lod = new THREE.LOD();
        const levels = [1, 2, 4];
        const dists = [0, 240, 560];
        levels.forEach((step, li) => {
          const geo = this.chunkGeometry(ci * CHUNK, cj * CHUNK, step, grid, nrm, col, rough);
          const mesh = new THREE.Mesh(geo, this.material);
          mesh.receiveShadow = true;
          mesh.castShadow = li === 0;
          mesh.matrixAutoUpdate = false;
          lod.addLevel(mesh, dists[li]);
        });
        // LOD distance is measured from the chunk origin: put the origin at the chunk center
        const cx = -GRID.half + (ci + 0.5) * CHUNK * GRID.step, cz = -GRID.half + (cj + 0.5) * CHUNK * GRID.step;
        lod.position.set(cx, 0, cz);
        lod.children.forEach((m) => { m.position.set(-cx, 0, -cz); m.updateMatrix(); });
        lod.updateMatrix(); lod.matrixAutoUpdate = false;
        this.group.add(lod);
        made++;
      }
      onProgress?.(0.8 + 0.15 * cj / chunks, 'Building terrain');
      await tick();
    }
    this.heightTexture = this.makeHeightTexture(grid);
    this.grassTexture = this.makeGrassMask(grid);
    this.mapCanvas = this.makeMapCanvas(grid, nrm, col);
    onProgress?.(1, 'Terrain ready');
  }

  chunkGeometry(i0, j0, step, grid, nrm, col, rough) {
    const n = GRID.n;
    const cells = CHUNK / step;
    const vSide = cells + 1;
    const skirt = vSide * 4; // border vertices duplicated downward
    const vcount = vSide * vSide + skirt;
    const pos = new Float32Array(vcount * 3), norm = new Float32Array(vcount * 3), color = new Float32Array(vcount * 3), ro = new Float32Array(vcount);
    let v = 0;
    const put = (i, j, drop) => {
      const k = j * n + i;
      pos[v * 3] = -GRID.half + i * GRID.step; pos[v * 3 + 1] = grid[k] - drop; pos[v * 3 + 2] = -GRID.half + j * GRID.step;
      norm[v * 3] = nrm[k * 3]; norm[v * 3 + 1] = nrm[k * 3 + 1]; norm[v * 3 + 2] = nrm[k * 3 + 2];
      color[v * 3] = col[k * 3]; color[v * 3 + 1] = col[k * 3 + 1]; color[v * 3 + 2] = col[k * 3 + 2];
      ro[v] = rough[k];
      return v++;
    };
    for (let y = 0; y < vSide; y++) for (let x = 0; x < vSide; x++) put(i0 + x * step, j0 + y * step, 0);
    const idx = [];
    for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
      const a = y * vSide + x, b = a + 1, c = a + vSide, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    // skirts (hide cracks between LOD levels)
    const drop = 2 + step * 2;
    const edge = (list) => {
      const base = v;
      for (const [x, y] of list) put(i0 + x * step, j0 + y * step, drop);
      for (let e = 0; e < list.length - 1; e++) {
        const t0 = list[e][1] * vSide + list[e][0], t1 = list[e + 1][1] * vSide + list[e + 1][0];
        const b0 = base + e, b1 = base + e + 1;
        idx.push(t0, b0, t1, t1, b0, b1, t0, t1, b0, t1, b1, b0); // double sided
      }
    };
    const top = [], bottom = [], left = [], right = [];
    for (let k = 0; k < vSide; k++) { top.push([k, 0]); bottom.push([k, cells]); left.push([0, k]); right.push([cells, k]); }
    edge(top); edge(bottom); edge(left); edge(right);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm.subarray(0, v * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(color.subarray(0, v * 3), 3));
    geo.setAttribute('rough', new THREE.BufferAttribute(ro.subarray(0, v), 1));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    return geo;
  }

  makeMaterial() {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    this.uniforms.uDetail.value = makeNoiseTexture(256, 11);
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float rough;\nvarying float vRough;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRough = rough;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvWNrm = normal;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying float vRough; varying vec3 vWPos; varying vec3 vWNrm;
          uniform sampler2D uDetail; uniform float uTime; uniform float uSun;
          float causticLayer(vec2 p, float t) {
            vec2 i = p; float c = 1.0; float inten = 0.005;
            for (int n = 0; n < 3; n++) {
              float tt = t * (1.0 - (3.5 / float(n + 1)));
              i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
              c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
            }
            c /= 3.0; c = 1.17 - pow(c, 1.4);
            return clamp(pow(abs(c), 8.0), 0.0, 2.0);
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            vec3 d1 = texture2D(uDetail, vWPos.xz * 0.21).rgb;
            vec3 d2 = texture2D(uDetail, vWPos.xz * 0.031).rgb;
            float steep = 1.0 - clamp(vWNrm.y, 0.0, 1.0);
            vec3 d3 = texture2D(uDetail, vec2(vWPos.x + vWPos.z, vWPos.y) * 0.12).rgb;
            float detail = mix(d1.r * 0.6 + d2.g * 0.4, d3.b, smoothstep(0.25, 0.5, steep));
            // cliffs: paint rock per pixel from the true face slope, so coarse distant triangles that span
            // beach and cliff don't interpolate into sand-coloured teeth
            vec3 gN = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
            float cliff = smoothstep(0.4, 0.6, 1.0 - abs(gN.y)) * smoothstep(0.2, 1.2, vWPos.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.092, 0.086, 0.078) * (0.75 + 0.5 * d3.g), cliff);
            diffuseColor.rgb *= 0.72 + 0.56 * detail;
            // sparkle of grass tufts vs dirt
            float grassy = smoothstep(0.2, 0.0, steep) * step(4.0, vWPos.y) * step(vWPos.y, 110.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.85, 1.08, 0.75), grassy * smoothstep(0.55, 0.75, d1.g));
            // underwater caustics + depth darkening
            float depth = -vWPos.y;
            if (depth > 0.02 && vWPos.y > -25.0) {
              float c = causticLayer(mod(vWPos.xz * 0.45, 6.2831) , uTime * 0.6 + 23.0);
              float c2 = causticLayer(mod(vWPos.xz * 0.27 + 2.0, 6.2831), uTime * 0.45);
              float k = smoothstep(0.0, 0.6, depth) * exp(-depth * 0.18) * uSun;
              diffuseColor.rgb *= 1.0 + (c * 0.55 + c2 * 0.35) * k * 1.6;
              diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.92, 0.95), smoothstep(0.0, 3.0, depth));
            }
          }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRough;');
      this.shader = shader;
    };
    return mat;
  }

  // Height texture (R16F) over the grid extent, used by water (depth color/foam) and grass.
  makeHeightTexture(grid) {
    const S = 512, n = GRID.n;
    const data = new Uint16Array(S * S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -GRID.half + (i + 0.5) / S * GRID.half * 2, z = -GRID.half + (j + 0.5) / S * GRID.half * 2;
      data[j * S + i] = THREE.DataUtils.toHalfFloat(heightAt(x, z));
    }
    const tex = new THREE.DataTexture(data, S, S, THREE.RedFormat, THREE.HalfFloatType);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  // Where grass may grow (R8 0..255).
  makeGrassMask(grid) {
    const S = 512;
    const data = new Uint8Array(S * S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -GRID.half + (i + 0.5) / S * GRID.half * 2, z = -GRID.half + (j + 0.5) / S * GRID.half * 2;
      const h = heightAt(x, z);
      const e = 2;
      const sl = Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
      let w = smooth(3.6, 6, h) * (1 - smooth(95, 125, h)) * (1 - smooth(0.45, 0.8, sl));
      if (Math.hypot(x - POOL.x, z - POOL.z) < POOL.r + 2) w = 0;
      data[j * S + i] = Math.round(w * 255);
    }
    const tex = new THREE.DataTexture(data, S, S, THREE.RedFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  // Top-down chart image for the map screen (hillshaded, water by depth).
  makeMapCanvas(grid) {
    const S = 640;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S);
    const cell = (GRID.half * 2) / S;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -GRID.half + (i + 0.5) * cell, z = -GRID.half + (j + 0.5) * cell;
      const h = heightAt(x, z);
      const dx = (heightAt(x + cell, z) - heightAt(x - cell, z)) / (2 * cell);
      const dz = (heightAt(x, z + cell) - heightAt(x, z - cell)) / (2 * cell);
      const slope = 1 - 1 / Math.sqrt(1 + dx * dx + dz * dz);
      let [r, g, b] = biomeAt(x, z, h, slope);
      const shade = Math.max(0.45, Math.min(1.25, 0.9 + (-dx - dz) * 0.55));
      const wl = Math.hypot(x - POOL.x, z - POOL.z) < POOL.r ? POOL.level : 0;
      if (h < wl) {
        const d = Math.min(1, (wl - h) / 14);
        r = lerp(0.55, 0.06, d); g = lerp(0.86, 0.22, d); b = lerp(0.82, 0.36, d);
      } else {
        r *= shade; g *= shade; b *= shade;
        // contour lines every 20 m
        const cl = Math.abs((h % 20) - 10);
        if (h > 4 && cl > 9.4) { r *= 0.8; g *= 0.8; b *= 0.8; }
      }
      if (Math.abs(h - wl) < 0.25) { r = 0.95; g = 0.93; b = 0.86; }
      const k = (j * S + i) * 4;
      img.data[k] = r * 255; img.data[k + 1] = g * 255; img.data[k + 2] = b * 255; img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  update(dt, time, sunFactor) {
    this.uniforms.uTime.value = time;
    this.uniforms.uSun.value = sunFactor;
  }
}

function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
function lerp(a, b, t) { return a + (b - a) * t; }
const tick = () => new Promise((r) => setTimeout(r, 0));

export { isFreshWater };
