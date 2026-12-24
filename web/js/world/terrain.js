// Terrain mesh: chunked LOD heightfield with biome vertex colors, detail noise and lagoon caustics.
import * as THREE from 'three';
import { GRID, buildGrid, getGrid, biomeAt, ctrlAt, wornAt, heightAt, POOL, isFreshWater, reefRadius, regionAt } from './heightfield.js';
import { fetchBitmap } from '../assets.js';
import { makeNoiseTexture } from '../util/textures.js';

const CHUNK = 64; // cells per chunk side

// Photo-scanned ground materials (Poly Haven, CC0) packed by tools/fetch_terrain.py; order = texture-array layer.
export const TERRAIN_LAYERS = ['sand', 'wetsand', 'grass', 'jungle', 'dirt', 'basalt', 'rock', 'ash', 'scoria', 'reef'];
const L_SCALE = [3.4, 4.2, 2.4, 3.2, 3.4, 8.0, 12.0, 4.2, 3.6, 4.5];          // metres per texture tile
const L_TINT = [[1.42, 1.32, 1.12], [1.12, 1.06, 0.98], [0.95, 1.12, 0.72], [0.92, 0.98, 0.84], [1.0, 0.96, 0.9],
  [1.05, 1.04, 1.08], [0.95, 0.94, 0.98], [0.95, 0.92, 0.9], [0.76, 0.74, 0.8], [1.25, 1.2, 1.08]];
const L_NSTR = [0.9, 0.7, 0.8, 1.1, 1.1, 1.4, 1.3, 1.0, 0.9, 1.0];          // normal-map strength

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

    onProgress?.(0.8, 'Laying the sand');
    await this.loadLayers(this.layerSize || 1024);
    this.ctrlTexture = this.makeCtrlTexture(grid);
    this.material = this.makeMaterial();
    const chunks = (n - 1) / CHUNK;
    let made = 0;
    for (let cj = 0; cj < chunks; cj++) {
      for (let ci = 0; ci < chunks; ci++) {
        const lod = new THREE.LOD();
        // open-ocean chunks far below the surface only ever need the coarsest level
        let top = -Infinity;
        for (let y = cj * CHUNK; y <= (cj + 1) * CHUNK; y += 4) for (let x = ci * CHUNK; x <= (ci + 1) * CHUNK; x += 4) top = Math.max(top, grid[y * n + x]);
        const deep = top < -24;
        const levels = deep ? [4] : [1, 2, 4];
        const dists = deep ? [0] : [0, 240, 560];
        levels.forEach((step, li) => {
          const geo = this.chunkGeometry(ci * CHUNK, cj * CHUNK, step, grid, nrm, col, rough);
          const mesh = new THREE.Mesh(geo, this.material);
          mesh.receiveShadow = true;
          mesh.castShadow = li === 0 && !deep;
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

  // Decode the packed JPGs into two RGBA texture arrays:
  //   uAlb: rgb albedo (sRGB), a = height;  uMat: rg = normal xy, b = roughness
  async loadLayers(size) {
    const N = TERRAIN_LAYERS.length;
    const alb = new Uint8Array(size * size * 4 * N), mat = new Uint8Array(size * size * 4 * N);
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const read = (bmp) => { ctx.clearRect(0, 0, size, size); ctx.drawImage(bmp, 0, 0, size, size); bmp.close?.(); return ctx.getImageData(0, 0, size, size).data; };
    await Promise.all(TERRAIN_LAYERS.map(async (name, li) => {
      const [a, m, h] = await Promise.all(['a', 'm', 'h'].map((k) => fetchBitmap(`terrain/${name}_${k}.jpg`)));
      const off = li * size * size * 4;
      const da = read(a); alb.set(da, off);
      const dh = read(h); for (let i = 0; i < size * size; i++) alb[off + i * 4 + 3] = dh[i * 4];
      mat.set(read(m), off);
    }));
    const mk = (data, srgb) => {
      const t = new THREE.DataArrayTexture(data, size, size, N);
      t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    this.albArray = mk(alb, true);
    this.matArray = mk(mat, false);
  }

  // control masks at grid resolution: r = dirt, g = jungle floor, b = scoria, a = coral
  makeCtrlTexture(grid) {
    const n = GRID.n;
    const data = new Uint8Array(n * n * 4);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -GRID.half + i * GRID.step, z = -GRID.half + j * GRID.step;
      const c = ctrlAt(x, z, grid[j * n + i]);
      const k = (j * n + i) * 4;
      data[k] = c[0] * 255; data[k + 1] = c[1] * 255; data[k + 2] = c[2] * 255; data[k + 3] = c[3] * 255;
    }
    const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }

  makeMaterial() {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    this.uniforms.uDetail.value = makeNoiseTexture(256, 11);
    Object.assign(this.uniforms, {
      uAlb: { value: this.albArray }, uMat: { value: this.matArray }, uCtrl: { value: this.ctrlTexture },
      uHalf: { value: GRID.half },
      uScale: { value: L_SCALE.map((v) => 1 / v) },
      uTint: { value: L_TINT.map((c) => new THREE.Vector3(...c)) },
      uNStr: { value: L_NSTR.slice() },
      uWet: { value: 0 },
    });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float rough;\nvarying float vRough;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRough = rough;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvWNrm = normal;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          precision highp sampler2DArray;
          varying float vRough; varying vec3 vWPos; varying vec3 vWNrm;
          uniform sampler2D uDetail; uniform float uTime; uniform float uSun; uniform float uWet;
          uniform sampler2DArray uAlb; uniform sampler2DArray uMat; uniform sampler2D uCtrl; uniform float uHalf;
          uniform float uScale[10]; uniform vec3 uTint[10]; uniform float uNStr[10];
          float causticLayer(vec2 p, float t) {
            vec2 i = p; float c = 1.0; float inten = 0.005;
            for (int n = 0; n < 3; n++) {
              float tt = t * (1.0 - (3.5 / float(n + 1)));
              i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
              c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
            }
            c /= 3.0; c = 1.17 - pow(c, 1.4);
            return clamp(pow(abs(c), 8.0), 0.0, 2.0);
          }
          // planar sample with Quilez-style tile breaking (two offset lookups blended by a noise value k)
          void planarNT(float layer, vec2 uv, vec2 gx, vec2 gy, float k, out vec4 a, out vec4 m) {
            float l = k * 8.0; float fi = floor(l); float f = fract(l);
            vec2 oa = sin(vec2(3.0, 7.0) * fi), ob = sin(vec2(3.0, 7.0) * (fi + 1.0));
            vec4 a1 = textureGrad(uAlb, vec3(uv + oa, layer), gx, gy);
            vec4 a2 = textureGrad(uAlb, vec3(uv + ob, layer), gx, gy);
            float b = smoothstep(0.2, 0.8, f - 0.1 * dot(a1.rgb - a2.rgb, vec3(1.0)));
            a = mix(a1, a2, b);
            m = mix(textureGrad(uMat, vec3(uv + oa, layer), gx, gy), textureGrad(uMat, vec3(uv + ob, layer), gx, gy), b);
          }
          // one layer: albedo+height, roughness and a world-space normal offset
          void sampleLayer(int li, vec3 wp, vec3 dWx, vec3 dWy, vec3 Ng, float k, out vec4 alb, out float rgh, out vec3 dn) {
            float sc = uScale[li]; float layer = float(li);
            vec4 a, m;
            if (li == 5 || li == 6) {
              // rock: project from the top and from the two sides, weighted by the surface normal
              vec3 bw = pow(abs(Ng), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
              vec4 at, mt; planarNT(layer, wp.xz * sc, dWx.xz * sc, dWy.xz * sc, k, at, mt);
              vec4 ax = textureGrad(uAlb, vec3(wp.zy * sc, layer), dWx.zy * sc, dWy.zy * sc);
              vec4 mx = textureGrad(uMat, vec3(wp.zy * sc, layer), dWx.zy * sc, dWy.zy * sc);
              vec4 az = textureGrad(uAlb, vec3(wp.xy * sc, layer), dWx.xy * sc, dWy.xy * sc);
              vec4 mz = textureGrad(uMat, vec3(wp.xy * sc, layer), dWx.xy * sc, dWy.xy * sc);
              a = at * bw.y + ax * bw.x + az * bw.z;
              m = mt * bw.y + mx * bw.x + mz * bw.z;
              vec2 tt = mt.xy * 2.0 - 1.0, tx = mx.xy * 2.0 - 1.0, tz = mz.xy * 2.0 - 1.0;
              dn = (vec3(tt.x, 0.0, tt.y) * bw.y + vec3(0.0, tx.y, tx.x) * sign(Ng.x) * bw.x + vec3(tz.x, tz.y, 0.0) * sign(Ng.z) * bw.z);
            } else {
              planarNT(layer, wp.xz * sc, dWx.xz * sc, dWy.xz * sc, k, a, m);
              vec2 t = m.xy * 2.0 - 1.0;
              dn = vec3(t.x, 0.0, t.y);
            }
            alb = vec4(a.rgb * uTint[li], a.a);
            rgh = m.b;
            dn *= uNStr[li];
          }
          vec3 tNormalW; float tRough;`)
        .replace('#include <color_fragment>', `
          {
            vec3 wp = vWPos;
            vec3 dWx = dFdx(wp), dWy = dFdy(wp);
            vec3 Ng = normalize(vWNrm);
            vec3 gN = normalize(cross(dWx, dWy)); gN *= sign(gN.y + 1e-4);
            float h = wp.y;
            // slope from the interpolated normal: the faceted one would switch materials triangle by
            // triangle and leave polygon-shaped patches on steep ground (the caldera walls)
            float slope = 1.0 - mix(Ng.y, min(Ng.y, gN.y), 0.15);
            vec4 ctrl = texture2D(uCtrl, (wp.xz + uHalf) / (2.0 * uHalf));
            float nM = texture2D(uDetail, wp.xz * 0.0035).r;
            float nS = texture2D(uDetail, wp.xz * 0.027).g;
            float kNT = texture2D(uDetail, wp.xz * 0.011).b;

            // ---- material weights from height, slope and the control masks
            float w[10];
            float sandLine = 2.6 + nM * 2.4;
            float land = smoothstep(sandLine - 0.9, sandLine + 0.9, h);
            float under = 1.0 - smoothstep(-0.7, -0.15, h);
            w[0] = (1.0 - land) * (1.0 - under) + under * 0.9;
            w[1] = (1.0 - smoothstep(0.1, 1.05, h + (nS - 0.5) * 0.5)) * smoothstep(-2.2, -0.3, h) * 1.5;
            w[9] = under * ctrl.a * 2.0;
            float veg = land * (1.0 - smoothstep(92.0, 128.0, h + nM * 22.0));
            w[2] = veg * (1.0 - ctrl.g);
            w[3] = veg * ctrl.g;
            w[4] = ctrl.r * 1.8;
            float ash = land * smoothstep(96.0, 140.0, h + nM * 24.0);
            w[7] = ash * (1.0 - ctrl.b);
            w[8] = ctrl.b * 1.6 * land;
            float rockT = smoothstep(0.28, 0.52, slope + (nS - 0.5) * 0.2 + (nM - 0.5) * 0.12) * smoothstep(-0.5, 1.5, h);
            float basaltK = clamp(1.0 - smoothstep(14.0, 40.0, h) + ash + smoothstep(0.55, 0.8, slope) + (nM - 0.5), 0.0, 1.0);
            w[5] = rockT * basaltK * 2.2;
            w[6] = rockT * (1.0 - basaltK) * 2.2;
            for (int i = 0; i < 10; i++) if (i != 5 && i != 6) w[i] *= (1.0 - rockT * 0.92);

            // ---- strongest three layers
            int i0 = 0, i1 = 0, i2 = 0; float s0 = -1.0, s1 = -1.0, s2 = -1.0;
            for (int i = 0; i < 10; i++) {
              float v = w[i];
              if (v > s0) { s2 = s1; i2 = i1; s1 = s0; i1 = i0; s0 = v; i0 = i; }
              else if (v > s1) { s2 = s1; i2 = i1; s1 = v; i1 = i; }
              else if (v > s2) { s2 = v; i2 = i; }
            }
            s1 = max(s1, 0.0); s2 = max(s2, 0.0);
            vec4 A0, A1, A2; float R0, R1, R2; vec3 D0, D1, D2;
            sampleLayer(i0, wp, dWx, dWy, Ng, kNT, A0, R0, D0);
            if (s1 > 0.02) sampleLayer(i1, wp, dWx, dWy, Ng, kNT, A1, R1, D1); else { A1 = A0; R1 = R0; D1 = D0; }
            if (s2 > 0.02) sampleLayer(i2, wp, dWx, dWy, Ng, kNT, A2, R2, D2); else { A2 = A0; R2 = R0; D2 = D0; }
            // height blend: the taller material wins at the boundary (sand settles between stones)
            float tot = s0 + s1 + s2 + 1e-4;
            vec3 sc = vec3(s0, s1, s2) / tot + vec3(A0.a, A1.a, A2.a) * 0.55;
            float mx = max(sc.x, max(sc.y, sc.z));
            vec3 bw = max(sc - (mx - 0.22), 0.0); bw /= (bw.x + bw.y + bw.z + 1e-4);
            vec3 albedo = A0.rgb * bw.x + A1.rgb * bw.y + A2.rgb * bw.z;
            tRough = R0 * bw.x + R1 * bw.y + R2 * bw.z;
            vec3 dn = D0 * bw.x + D1 * bw.y + D2 * bw.z;

            // ---- close to the eye: the same material again at a finer scale, wind ripples and single grains in the sand
            float camD = length(cameraPosition - wp);
            float closeK = 1.0 - smoothstep(5.0, 24.0, camD);
            if (closeK > 0.0 && Ng.y > 0.6) {
              float fl = float(i0), fs = uScale[i0] * 5.7;
              vec2 fuv = wp.xz * fs + vec2(0.37, 0.71);
              vec3 fa = textureGrad(uAlb, vec3(fuv, fl), dWx.xz * fs, dWy.xz * fs).rgb, avg = textureLod(uAlb, vec3(0.5, 0.5, fl), 12.0).rgb;
              float fr = dot(fa, vec3(0.333)) / max(0.02, dot(avg, vec3(0.333)));
              albedo *= mix(1.0, clamp(fr, 0.45, 1.7), 0.55 * closeK);
              vec2 ft = textureGrad(uMat, vec3(fuv, fl), dWx.xz * fs, dWy.xz * fs).xy * 2.0 - 1.0;
              dn += vec3(ft.x, 0.0, ft.y) * 0.55 * closeK * uNStr[i0];
              float sandK = (i0 <= 1 ? bw.x : 0.0) + (i1 <= 1 && i1 != i0 ? bw.y : 0.0) + (i2 <= 1 && i2 != i1 && i2 != i0 ? bw.z : 0.0);
              float dryS = smoothstep(0.7, 1.5, h) * sandK * (1.0 - ctrl.a * step(-0.2, h));
              if (sandK > 0.05) {
                // ripples across the trade wind, in drifts, fading where they would alias
                float warp = texture2D(uDetail, wp.xz * 0.21).r * 5.0 + texture2D(uDetail, wp.xz * 0.05).b * 9.0;
                float ph = dot(wp.xz, vec2(0.86, 0.51)) * 52.0 + warp, lee = sin(ph) + 0.35 * sin(ph * 2.0 + 0.8);
                float drift = smoothstep(0.42, 0.66, texture2D(uDetail, wp.xz * 0.043).g) * (1.0 - smoothstep(3.0, 13.0, camD)) * dryS;
                dn += vec3(0.86, 0.0, 0.51) * cos(ph) * 0.26 * drift;
                albedo *= 1.0 + lee * 0.045 * drift;
                // grains: pale shell grit and dark volcanic specks, only where they are big enough to see
                float gk = (1.0 - smoothstep(1.2, 5.5, camD)) * sandK;
                if (gk > 0.0) {
                  vec2 gp = wp.xz * 230.0, gc = floor(gp), gf = fract(gp) - 0.5; float gh = fract(sin(dot(mod(gc, 1021.0), vec2(12.9898, 78.233))) * 43758.5453), gm = smoothstep(0.5, 0.2, length(gf));
                  float fine = texture2D(uDetail, wp.xz * 5.3).r - 0.5;
                  albedo *= 1.0 + fine * 0.5 * gk;
                  albedo = mix(albedo, gh > 0.5 ? vec3(0.62, 0.53, 0.42) : vec3(0.1, 0.085, 0.075), gm * gk * (gh > 0.97 || gh < 0.05 ? 0.55 : 0.0));
                  dn += vec3(gf.x, 0.0, gf.y) * gm * gk * (gh > 0.9 || gh < 0.1 ? 0.9 : 0.25);
                }
              }
            }

            // mangrove mud (control alpha above the waterline): smooth dark silt, glossy where it holds water,
            // drying paler and cracked toward the high-tide line; the gravel and sand detail is drowned out
            float mudK = ctrl.a * smoothstep(-0.7, -0.15, h);
            float puddle = smoothstep(0.52, 0.7, nS + (nM - 0.5) * 0.3) * (1.0 - smoothstep(0.4, 1.4, h));
            float dryM = smoothstep(1.3, 2.4, h + (nS - 0.5) * 0.6);
            vec3 mudC = mix(vec3(0.06, 0.041, 0.025), vec3(0.13, 0.1, 0.068), dryM) * (0.85 + 0.3 * nS) * (0.9 + 0.2 * kNT);
            albedo = mix(albedo, mudC * mix(1.0, 0.6, puddle), mudK * 0.92);
            tRough = mix(tRough, mix(mix(0.55, 0.85, dryM), 0.08, puddle), mudK);
            dn *= 1.0 - mudK * mix(0.75, 0.3, dryM);

            // large-scale variation and distance tint toward the biome colour (hides tiling far away)
            float dist = length(cameraPosition - wp);
            albedo *= 0.8 + 0.4 * nM;
            float far = smoothstep(140.0, 900.0, dist);
            albedo = mix(albedo, vColor.rgb * 0.95, far * 0.45);
            dn *= 1.0 - far * 0.7;

            // wave-wash wetness just above the waterline
            float wet = (1.0 - smoothstep(0.0, 0.75 + uWet, h)) * step(-0.25, h);
            albedo *= mix(1.0, 0.62, wet);
            tRough = mix(tRough, 0.22, wet);

            // underwater caustics (absorption and in-scatter are applied by the water surface)
            float depth = -h;
            if (depth > 0.02 && h > -25.0) {
              float c = causticLayer(mod(wp.xz * 0.45, 6.2831), uTime * 0.6 + 23.0);
              float c2 = causticLayer(mod(wp.xz * 0.27 + 2.0, 6.2831), uTime * 0.45);
              float kc = smoothstep(0.0, 0.6, depth) * exp(-depth * 0.18) * uSun;
              albedo *= 1.0 + (c * 0.55 + c2 * 0.35) * kc * 1.6;
            }
            diffuseColor.rgb = albedo;
            tNormalW = normalize(Ng + dn * 0.9);
          }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(tRough, 0.05, 1.0);')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNormalW, 0.0)).xyz);');
      this.shader = shader;
    };
    return mat;
  }

  // Height texture (RG16F) over the grid extent, used by water (depth color/foam) and grass:
  // r = terrain height, g = metres outside the barrier reef crest (negative inside the lagoon).
  makeHeightTexture(grid) {
    const S = 768;
    // r = height, g = metres outside the reef crest, b = sheltered brackish water (the mangroves: no surf, tea-coloured)
    const data = new Uint16Array(S * S * 4), one = THREE.DataUtils.toHalfFloat(1);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -GRID.half + (i + 0.5) / S * GRID.half * 2, z = -GRID.half + (j + 0.5) / S * GRID.half * 2;
      const k = (j * S + i) * 4;
      data[k] = THREE.DataUtils.toHalfFloat(heightAt(x, z));
      data[k + 1] = THREE.DataUtils.toHalfFloat(Math.max(-400, Math.min(400, Math.hypot(x, z) - reefRadius(Math.atan2(z, x)))));
      data[k + 2] = THREE.DataUtils.toHalfFloat(regionAt(x, z).mangroves);
      data[k + 3] = one;
    }
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  // Where grass may grow (R8 0..255).
  makeGrassMask(grid) {
    const S = 768;
    const data = new Uint8Array(S * S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = -GRID.half + (i + 0.5) / S * GRID.half * 2, z = -GRID.half + (j + 0.5) / S * GRID.half * 2;
      const h = heightAt(x, z);
      const e = 2;
      const sl = Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
      let w = smooth(3.6, 6, h) * (1 - smooth(95, 125, h)) * (1 - smooth(0.45, 0.8, sl));
      if (Math.hypot(x - POOL.x, z - POOL.z) < POOL.r + 2) w = 0;
      if (w > 0) w *= 1 - wornAt(x, z);
      data[j * S + i] = Math.round(w * 255);
    }
    const tex = new THREE.DataTexture(data, S, S, THREE.RedFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  // Top-down chart image for the map screen (hillshaded, water by depth).
  makeMapCanvas(grid) {
    const S = 896;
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
