// Renders a top-down hillshaded preview of the island heightfield to PNG (for design iteration).
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { heightAnalytic, biomeAt, POOL, FALLS, LAVA, GRID, MOTU, SANDBAR } from '../web/js/world/heightfield.js';
import { POIS, WORLD } from '../web/js/data.js';

const out = process.argv[2] || 'island.png';
const half = GRID.half, S = +(process.argv[3] || 1120);
const px = new Uint8Array(S * S * 3);
const H = new Float32Array(S * S);
for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
  H[j * S + i] = heightAnalytic(-half + (i + 0.5) * 2 * half / S, -half + (j + 0.5) * 2 * half / S);
}
const cell = 2 * half / S;
for (let j = 1; j < S - 1; j++) for (let i = 1; i < S - 1; i++) {
  const h = H[j * S + i];
  const dx = (H[j * S + i + 1] - H[j * S + i - 1]) / (2 * cell), dz = (H[(j + 1) * S + i] - H[(j - 1) * S + i]) / (2 * cell);
  const slope = 1 - 1 / Math.sqrt(1 + dx * dx + dz * dz);
  const x = -half + (i + 0.5) * cell, z = -half + (j + 0.5) * cell;
  let [r, g, b] = biomeAt(x, z, h, slope);
  const shade = Math.max(0.35, Math.min(1.3, 0.85 + (-dx * 0.7 - dz * 0.7) * 0.9));
  if (h < 0) { const d = Math.min(1, -h / 12); r = 0.25 + 0.45 * (1 - d) * r; g = 0.55 + 0.35 * (1 - d) * g - 0.2 * d; b = 0.65 + 0.2 * (1 - d); }
  else { r *= shade; g *= shade; b *= shade; }
  if (Math.abs(h) < 0.12) { r = g = b = 1; }
  const k = (j * S + i) * 3; px[k] = Math.min(255, r * 255); px[k + 1] = Math.min(255, g * 255); px[k + 2] = Math.min(255, b * 255);
}
const mark = (x, z, col, rad = 4) => { const ci = Math.round((x + half) / cell), cj = Math.round((z + half) / cell);
  for (let dj = -rad; dj <= rad; dj++) for (let di = -rad; di <= rad; di++) { if (di * di + dj * dj > rad * rad) continue; const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= S || j >= S) continue; const k = (j * S + i) * 3; px[k] = col[0]; px[k + 1] = col[1]; px[k + 2] = col[2]; } };
for (const p of POIS) { mark(p.x, p.z, [255, 40, 40]); console.log(p.id.padEnd(16), 'h=', heightAnalytic(p.x, p.z).toFixed(1)); }
mark(MOTU.x, MOTU.z, [255, 0, 255], 3); mark(SANDBAR.ax, SANDBAR.az, [255, 0, 255], 2);
mark(POOL.x, POOL.z, [0, 120, 255], 3); mark(FALLS.x, FALLS.z, [0, 255, 255], 2); mark(LAVA.x, LAVA.z, [255, 140, 0], 3);
console.log('pool center h', heightAnalytic(POOL.x, POOL.z).toFixed(1), 'falls top', heightAnalytic(FALLS.x + 4, FALLS.z).toFixed(1), 'falls base', heightAnalytic(FALLS.x - 4, FALLS.z).toFixed(1));
console.log('lava h', heightAnalytic(LAVA.x, LAVA.z).toFixed(1), 'peak rim', heightAnalytic(WORLD.peak.x + WORLD.peak.craterRadius, WORLD.peak.z).toFixed(1));
console.log('plane spot (70,610)', heightAnalytic(70, 610).toFixed(2), ' beach (40,540)', heightAnalytic(40, 540).toFixed(2), ' dock end (505,60)', heightAnalytic(505, 60).toFixed(2));
// PNG encode
const raw = Buffer.alloc((S * 3 + 1) * S);
for (let j = 0; j < S; j++) { raw[j * (S * 3 + 1)] = 0; Buffer.from(px.buffer, j * S * 3, S * 3).copy(raw, j * (S * 3 + 1) + 1); }
const crc = (buf) => { let c, crc = 0xffffffff; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log('wrote', out);
