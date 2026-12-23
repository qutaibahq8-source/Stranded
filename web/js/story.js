// The child's drawing that runs through the story: taped to the instrument panel before the crash, lost in the water,
// washed up near where you wake, and back on the panel for the flight home if you picked it up.
import * as THREE from 'three';
import { heightAt } from './world/heightfield.js';
import { mulberry32 } from './util/noise.js';

export const DRAWING_POS = { x: 23.4, z: 565.2 };   // on the sand, a few steps from where you wake
const W = 768, H = 576;
let tex = null;

// single-stroke capitals on a 4 x 6 grid, only the letters the caption needs
const GLYPH = {
  B: [[0, 0, 0, 6], [0, 6, 2.6, 5.6, 2.6, 3.4, 0, 3.1], [0, 3.1, 3.1, 2.7, 3.1, 0.4, 0, 0]],
  A: [[0, 0, 1.7, 6, 3.4, 0], [0.7, 2.2, 2.8, 2.2]], C: [[3.2, 5, 1.8, 6, 0.3, 4.6, 0.2, 1.4, 1.8, 0, 3.2, 0.9]],
  K: [[0, 0, 0, 6], [3, 6, 0.1, 2.8, 3.2, 0]], Y: [[0, 6, 1.7, 3.2, 3.4, 6], [1.7, 3.2, 1.7, 0]],
  F: [[3, 6, 0, 6, 0, 0], [0, 3.2, 2.3, 3.2]], R: [[0, 0, 0, 6, 2.8, 5.5, 2.8, 3.6, 0, 3], [1.2, 3, 3.1, 0]],
  I: [[1.4, 6, 1.4, 0]], D: [[0, 0, 0, 6, 2.6, 5.2, 3.2, 3, 2.6, 0.8, 0, 0]], P: [[0, 0, 0, 6, 2.8, 5.6, 2.8, 3.4, 0, 3]], ' ': [],
};

export function drawingTexture() {
  if (tex) return tex;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), r = mulberry32(1906);
  g.fillStyle = '#efe6cf'; g.fillRect(0, 0, W, H);
  // wax crayon: many thin broken passes along the same shaky line
  const crayon = (pts, col, w = 9, closed = false) => {
    g.strokeStyle = col; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let k = 0; k < 7; k++) {
      g.globalAlpha = 0.3; g.lineWidth = w * (0.25 + r() * 0.35);
      const ox = (r() - 0.5) * w * 0.8, oy = (r() - 0.5) * w * 0.8;
      g.setLineDash([14 + r() * 30, 1 + r() * 4]);
      g.beginPath();
      for (let i = 0; i < pts.length; i += 2) { const x = pts[i] + ox + (r() - 0.5) * 2.4, y = pts[i + 1] + oy + (r() - 0.5) * 2.4; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      if (closed) g.closePath();
      g.stroke();
    }
    g.setLineDash([]); g.globalAlpha = 1;
  };
  const scribble = (x0, y0, x1, y1, col, step = 9, w = 8) => { const p = []; let s = 0; for (let x = x0; x <= x1; x += step) { p.push(x, s ? y1 - r() * 8 : y0 + r() * 8); s ^= 1; } crayon(p, col, w); };
  const ring = (x, y, rx, ry, col, w) => { const p = []; for (let i = 0; i <= 22; i++) { const a = (i / 22) * Math.PI * 2; p.push(x + Math.cos(a) * rx, y + Math.sin(a) * ry); } crayon(p, col, w); };
  // sea, island, sun
  scribble(10, 430, 758, 486, '#2f7fb8', 10, 9); scribble(10, 455, 758, 496, '#4aa3cf', 13, 8);
  ring(672, 92, 42, 42, '#f0a91e', 11); scribble(640, 68, 706, 118, '#f7c23c', 7, 8);
  for (let i = 0; i < 9; i++) { const a = i * 0.7; crayon([672 + Math.cos(a) * 58, 92 + Math.sin(a) * 58, 672 + Math.cos(a) * 82, 92 + Math.sin(a) * 82], '#f0a91e', 7); }
  crayon([40, 440, 92, 392, 160, 388, 214, 440], '#d9a24a', 12); crayon([120, 392, 128, 330, 142, 282], '#7a4a24', 11);
  for (const [x, y] of [[92, 262], [104, 300], [188, 262], [196, 306], [148, 240]]) crayon([142, 282, (142 + x) / 2, (282 + y) / 2 - 16, x, y], '#2f8f45', 9);
  // the seaplane, white and coral like the real one, with two people in it
  crayon([300, 252, 330, 206, 520, 204, 596, 236, 520, 270, 320, 276], '#d8543a', 11, true); scribble(330, 232, 560, 262, '#ee7a5c', 8, 8);
  crayon([286, 176, 566, 170], '#d8543a', 16); crayon([330, 178, 344, 210], '#555', 7); crayon([470, 174, 476, 206], '#555', 7);
  crayon([300, 252, 280, 196, 320, 214], '#d8543a', 10); crayon([600, 190, 604, 284], '#333', 8);
  crayon([330, 318, 560, 318, 582, 304], '#5b6b7a', 14); crayon([380, 278, 372, 314], '#555', 7); crayon([500, 274, 508, 314], '#555', 7);
  for (const [x, s] of [[430, 1], [494, 0.78]]) { ring(x, 226, 15 * s, 16 * s, '#6b3f22', 6); crayon([x - 5 * s, 229, x, 234, x + 6 * s, 228], '#a02c22', 4); }
  // a heart, and the caption
  crayon([246, 120, 228, 96, 206, 104, 210, 130, 246, 162, 282, 130, 286, 104, 264, 96, 246, 120], '#cf2f3f', 10);
  let x = 128; const y0 = 560, s = 9.2;
  for (const ch of 'BACK BY FRIDAY') { for (const st of GLYPH[ch]) crayon(st.map((v, i) => (i % 2 ? y0 - v * s : x + v * s) + (r() - 0.5) * 3), '#3b3f9c', 8); x += ch === ' ' ? 22 : ch === 'I' ? 33 : 41; }
  // tape marks, a fold, and water stains
  g.globalAlpha = 0.45; g.fillStyle = '#dccf9e'; for (const [tx, ty, a] of [[8, 8, -0.7], [W - 8, 8, 0.7]]) { g.save(); g.translate(tx, ty); g.rotate(a); g.fillRect(-58, -18, 116, 36); g.restore(); }
  g.globalAlpha = 0.16; g.fillStyle = '#6d5a36'; g.fillRect(W / 2 - 1, 0, 2, H); g.globalAlpha = 0.09; g.fillRect(W / 2 + 1, 0, 9, H);
  g.globalAlpha = 1;
  tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

// a sheet with a slight curl
export function makeDrawing(width = 0.2) {
  const g = new THREE.PlaneGeometry(width, width * H / W, 10, 8), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / width, v = p.getY(i) / width; p.setZ(i, width * (0.16 * u * u + 0.1 * Math.max(0, -v) * v * -1 + 0.05 * u * v)); }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: drawingTexture(), roughness: 0.92, side: THREE.DoubleSide }));
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// Lying on the beach until it is picked up. Having it is one of the pilot's spoken lines, so the voice log remembers it.
export function placeDrawing(G) {
  const y = heightAt(DRAWING_POS.x, DRAWING_POS.z);
  const mesh = makeDrawing(0.34);
  mesh.rotation.set(-Math.PI / 2 + 0.05, 0, 0.7); mesh.position.set(DRAWING_POS.x, y + 0.025, DRAWING_POS.z);
  G.scene.add(mesh);
  const found = () => !!G.voice?.said.has('drawing');
  const it = {
    type: 'story', uid: 'story:drawing', mesh, pos: mesh.position, radius: 0.6, enabled: () => !found(), label: () => 'Pick up the drawing',
    onUse: () => {
      G.voice.start('drawing', { prio: 5 }); G.voice.said.add('drawing');
      G.audio.play('pickup', { pitch: 1.3, volume: 0.6 }); G.ui.notify('You keep the drawing', 'info');
      G.bus.emit('story:drawing', {}); G.refreshDrawing();
    },
  };
  // its own id, outside the numbered items that saves refer to
  G.interact.items.push(it);
  G.refreshDrawing = () => { mesh.visible = !found(); };   // back on the sand for a new game
  return it;
}
