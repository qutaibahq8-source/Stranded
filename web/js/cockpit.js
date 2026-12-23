// Working instrument faces for the seaplane's panel: twelve dials drawn once into an atlas, with live needles.
import * as THREE from 'three';

const S = 256, COLS = 4, ROWS = 3, R = 0.0395;
// place on the panel (x, y in the plane's own coordinates; +x is the pilot's left)
const DIALS = [
  { id: 'airspeed', x: 0.36, y: 2.8, name: 'AIRSPEED', unit: 'KNOTS', n: 9, from: 0, step: 20, major: 1, arc: [30, 160, '#4d9c55'], arc2: [160, 175, '#c9a227'] },
  { id: 'attitude', x: 0.24, y: 2.8, kind: 'horizon' },
  { id: 'altitude', x: 0.36, y: 2.67, name: 'ALT', unit: '100 FEET', n: 10, from: 0, step: 1, full: true },
  { id: 'heading', x: 0.24, y: 2.67, kind: 'compass' },
  { id: 'rpm', x: 0.06, y: 2.76, name: 'RPM', unit: 'X 100', n: 8, from: 0, step: 5, major: 1 },
  { id: 'manifold', x: -0.06, y: 2.76, name: 'MANIFOLD', unit: 'IN HG', n: 6, from: 10, step: 5 },
  { id: 'climb', x: -0.24, y: 2.8, name: 'CLIMB', unit: 'X1000 FT/MIN', kind: 'climb' },
  { id: 'clock', x: -0.36, y: 2.8, kind: 'clock' },
  { id: 'oilT', x: -0.48, y: 2.8, name: 'OIL TEMP', unit: '°C', n: 6, from: 0, step: 20 },
  { id: 'oilP', x: -0.24, y: 2.67, name: 'OIL', unit: 'PSI', n: 6, from: 0, step: 25 },
  { id: 'fuelL', x: -0.36, y: 2.67, name: 'FUEL L', unit: 'GAL', n: 5, from: 0, step: 10 },
  { id: 'fuelR', x: -0.48, y: 2.67, name: 'FUEL R', unit: 'GAL', n: 5, from: 0, step: 10 },
];
const A0 = -2.35, A1 = 2.35;   // needle sweep, radians clockwise from the top

let atlas = null, needleMat = null, faceMat = null;
function drawAtlas() {
  const c = document.createElement('canvas'); c.width = S * COLS; c.height = S * ROWS;
  const g = c.getContext('2d');
  g.fillStyle = '#0b0c0d'; g.fillRect(0, 0, c.width, c.height);
  DIALS.forEach((d, i) => {
    g.save(); g.translate((i % COLS + 0.5) * S, (Math.floor(i / COLS) + 0.5) * S);
    const T = '#e9e4d2', H = S / 2 - 4;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = T; g.strokeStyle = T;
    const text = (s, x, y, px) => { g.font = `600 ${px}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`; g.fillText(s, x, y); };
    const ticks = (n, a0, a1, r0, r1, w) => { for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; g.lineWidth = w; g.beginPath(); g.moveTo(Math.sin(a) * r0, -Math.cos(a) * r0); g.lineTo(Math.sin(a) * r1, -Math.cos(a) * r1); g.stroke(); } };
    if (d.kind === 'horizon') {
      g.beginPath(); g.arc(0, 0, S / 2, 0, 7); g.clip();
      g.fillStyle = '#3b79b0'; g.fillRect(-S, -S, S * 2, S); g.fillStyle = '#6d4a2b'; g.fillRect(-S, 0, S * 2, S);
      g.fillStyle = T; g.fillRect(-S, -2, S * 2, 4);
      for (const [y, w] of [[-26, 26], [-52, 44], [26, 26], [52, 44]]) g.fillRect(-w / 2, y - 1, w, 2.5);
    } else if (d.kind === 'compass') {
      ticks(72, 0, Math.PI * 2, H - 12, H, 2); ticks(12, 0, Math.PI * 2, H - 20, H, 4);
      ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'].forEach((s, k) => { g.save(); g.rotate(k * Math.PI / 6); text(s, 0, -H + 36, 26); g.restore(); });
    } else if (d.kind === 'clock') {
      ticks(60, 0, Math.PI * 2, H - 8, H, 2); ticks(12, 0, Math.PI * 2, H - 18, H, 5);
      for (let k = 1; k <= 12; k++) text(String(k), Math.sin(k * Math.PI / 6) * (H - 36), -Math.cos(k * Math.PI / 6) * (H - 36), 28);
      text('8 DAYS', 0, 34, 16);
    } else if (d.kind === 'climb') {
      ticks(20, A0 - Math.PI / 2, A1 - Math.PI / 2, H - 10, H, 2); ticks(4, A0 - Math.PI / 2, A1 - Math.PI / 2, H - 20, H, 5);
      ['2', '1', '0', '1', '2'].forEach((s, k) => { const a = A0 - Math.PI / 2 + (A1 - A0) * k / 4; text(s, Math.sin(a) * (H - 38), -Math.cos(a) * (H - 38), 30); });
      text('CLIMB', 22, -16, 17); text(d.unit, 26, 20, 12);
    } else {
      const a0 = d.full ? 0 : A0, a1 = d.full ? Math.PI * 2 : A1, n = d.n, top = d.from + d.step * n;
      const at = (v) => a0 + (a1 - a0) * (v - d.from) / (top - d.from);
      for (const a of [d.arc, d.arc2]) if (a) { g.strokeStyle = a[2]; g.lineWidth = 7; g.beginPath(); g.arc(0, 0, H - 4, at(a[0]) - Math.PI / 2, at(a[1]) - Math.PI / 2); g.stroke(); }
      g.strokeStyle = T;
      ticks(n * 5, a0, a1, H - 11, H, 2); ticks(n, a0, a1, H - 20, H, 5);
      for (let k = 0; k <= n - (d.full ? 1 : 0); k++) { if (n > 7 && !d.full && k % 2) continue; const a = at(d.from + k * d.step); text(String(d.from + k * d.step), Math.sin(a) * (H - 38), -Math.cos(a) * (H - 38), 28); }
      text(d.name, 0, 36, 19); text(d.unit, 0, 56, 13);
    }
    g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Adds faces and needles to a plane model. set({ airspeed kt, altitude ft, heading rad, bank, pitch, rpm 0..40, climb ft/min, hours })
export function fitPanel(model) {
  if (!atlas) {
    atlas = drawAtlas();
    faceMat = new THREE.MeshStandardMaterial({ map: atlas, emissive: 0xffe2b8, emissiveMap: atlas, emissiveIntensity: 0, roughness: 0.45 });
    needleMat = new THREE.MeshStandardMaterial({ color: 0xf2ead2, emissive: 0xffe2b8, emissiveIntensity: 0.1, roughness: 0.5 });
  }
  const face = faceMat.clone(), needle = needleMat.clone();
  const group = new THREE.Group(); group.name = 'panel';
  const D = {};
  const bar = (len, w, back = 0.2) => { const s = new THREE.Shape(); s.moveTo(-w, -len * back); s.lineTo(w, -len * back); s.lineTo(w * 0.35, len); s.lineTo(-w * 0.35, len); return new THREE.ShapeGeometry(s); };
  const long = bar(R * 0.86, R * 0.055), short = bar(R * 0.52, R * 0.09), hub = new THREE.CircleGeometry(R * 0.11, 14);
  DIALS.forEach((d, i) => {
    const g = new THREE.Group(); g.position.set(d.x, d.y, 3.1828); g.rotation.y = Math.PI;
    const disc = new THREE.CircleGeometry(R, 40), uv = disc.attributes.uv, cu = i % COLS, cv = Math.floor(i / COLS);
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (cu + uv.getX(k)) / COLS, 1 - (cv + 1 - uv.getY(k)) / ROWS);
    const f = new THREE.Mesh(disc, face); f.receiveShadow = true; g.add(f);
    const e = D[d.id] = { d, f, hands: [] };
    const hand = (geo) => { const m = new THREE.Mesh(geo, needle); m.position.z = 0.0006 + e.hands.length * 0.0004; g.add(m); e.hands.push(m); };
    if (d.kind === 'horizon') { const w = new THREE.Mesh(new THREE.PlaneGeometry(R * 1.0, R * 0.06), needle); w.position.z = 0.0008; g.add(w); }
    else if (d.kind === 'compass') { const l = new THREE.Mesh(bar(R * 0.4, R * 0.05, 1), needle); l.position.z = 0.0008; g.add(l); }
    else { hand(long); if (d.kind === 'clock' || d.full) hand(short); const h = new THREE.Mesh(hub, needle); h.position.z = 0.0018; g.add(h); }
    group.add(g);
  });
  model.add(group);
  const turn = (id, a, k = 0) => { const h = D[id].hands[k]; if (h) h.rotation.z = -a; };
  const sweep = (id, v) => { const d = D[id].d, u = Math.max(0, Math.min(1, (v - d.from) / (d.step * d.n))); turn(id, A0 + (A1 - A0) * u); };
  const api = {
    group,
    glow(k) { face.emissiveIntensity = 0.32 * k; needle.emissiveIntensity = 0.1 + 0.6 * k; },
    set(s) {
      sweep('airspeed', s.airspeed ?? 0);
      const alt = Math.max(0, s.altitude ?? 0) / 1000; turn('altitude', alt * Math.PI * 2); turn('altitude', alt / 10 * Math.PI * 2, 1);
      D.attitude.f.rotation.z = s.bank ?? 0; D.attitude.f.position.y = -Math.max(-0.35, Math.min(0.35, s.pitch ?? 0)) * R * 0.5;
      D.heading.f.rotation.z = s.heading ?? 0;
      sweep('rpm', s.rpm ?? 0); sweep('manifold', 10 + (s.rpm ?? 0) * 0.62);
      turn('climb', -Math.PI / 2 + (A1 - A0) / 2 * Math.max(-1, Math.min(1, (s.climb ?? 0) / 2000)));
      const h = s.hours ?? 0; turn('clock', (h % 1) * Math.PI * 2); turn('clock', (h % 12) / 12 * Math.PI * 2, 1);
      sweep('oilT', s.oilT ?? 78); sweep('oilP', s.oilP ?? 82); sweep('fuelL', s.fuelL ?? 27); sweep('fuelR', s.fuelR ?? 24);
    },
    dispose() { group.removeFromParent(); face.dispose(); needle.dispose(); group.traverse((o) => o.geometry?.dispose()); },
  };
  api.set({}); api.glow(0);
  return api;
}
