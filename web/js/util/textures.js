// Procedural tileable textures generated at load time (no image files needed).
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

// Periodic value noise on a lattice of `period` cells -> tiles seamlessly.
function periodicValueNoise(size, period, rand) {
  const lat = new Float32Array(period * period);
  for (let i = 0; i < lat.length; i++) lat[i] = rand();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * period, fy = (y / size) * period;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const x0 = ix % period, y0 = iy % period, x1 = (ix + 1) % period, y1 = (iy + 1) % period;
    const a = lat[y0 * period + x0], b = lat[y0 * period + x1], c = lat[y1 * period + x0], d = lat[y1 * period + x1];
    out[y * size + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  }
  return out;
}

function fbmTile(size, base, octaves, rand) {
  const acc = new Float32Array(size * size);
  let amp = 1, norm = 0, period = base;
  for (let o = 0; o < octaves; o++) {
    const n = periodicValueNoise(size, period, rand);
    for (let i = 0; i < acc.length; i++) acc[i] += n[i] * amp;
    norm += amp; amp *= 0.5; period *= 2;
    if (period > size) break;
  }
  for (let i = 0; i < acc.length; i++) acc[i] /= norm;
  return acc;
}

// RGB = three independent tileable fbm fields (0..1), with mipmaps.
export function makeNoiseTexture(size = 256, seed = 1) {
  const rand = mulberry32(seed);
  const r = fbmTile(size, 4, 6, rand), g = fbmTile(size, 8, 5, rand), b = fbmTile(size, 16, 4, rand);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = stretch(r[i]) * 255; data[i * 4 + 1] = stretch(g[i]) * 255; data[i * 4 + 2] = stretch(b[i]) * 255; data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
const stretch = (v) => Math.min(1, Math.max(0, (v - 0.5) * 1.8 + 0.5));

// Tileable normal map for water ripples, from a sum of periodic waves + noise.
export function makeWaterNormalTexture(size = 256, seed = 5) {
  const rand = mulberry32(seed);
  const h = new Float32Array(size * size);
  const waves = [];
  for (let k = 0; k < 24; k++) {
    const ang = rand() * Math.PI * 2;
    const freq = 1 + Math.floor(rand() * 9); // integer cycles per tile -> seamless
    const kx = Math.round(Math.cos(ang) * freq), ky = Math.round(Math.sin(ang) * freq);
    if (kx === 0 && ky === 0) continue;
    waves.push({ kx, ky, amp: 1 / Math.hypot(kx, ky), ph: rand() * Math.PI * 2 });
  }
  const n = fbmTile(size, 16, 4, rand);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let v = 0;
    for (const w of waves) v += w.amp * Math.sin(((x * w.kx + y * w.ky) / size) * Math.PI * 2 + w.ph);
    h[y * size + x] = v * 0.5 + n[y * size + x] * 1.2;
  }
  const data = new Uint8Array(size * size * 4);
  const s = 3.0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const l = h[y * size + ((x - 1 + size) % size)], r = h[y * size + ((x + 1) % size)];
    const d = h[((y - 1 + size) % size) * size + x], u = h[((y + 1) % size) * size + x];
    let nx = (l - r) * s, ny = (d - u) * s, nz = 1;
    const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
    const k = (y * size + x) * 4;
    data[k] = (nx * 0.5 + 0.5) * 255; data[k + 1] = (ny * 0.5 + 0.5) * 255; data[k + 2] = (nz * 0.5 + 0.5) * 255; data[k + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// Soft round sprite for particles.
export function makeSoftSprite(size = 64, hard = 0.0) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, size * 0.5 * hard, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Puffy smoke sprite with noise.
export function makeSmokeSprite(size = 128, seed = 3) {
  const rand = mulberry32(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const r = size * (0.12 + rand() * 0.2);
    const x = size / 2 + (rand() - 0.5) * size * 0.4, y = size / 2 + (rand() - 0.5) * size * 0.4;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(255,255,255,${0.18 + rand() * 0.12})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
