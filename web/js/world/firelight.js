// Light from fires. Three lamps are always in the scene and go to the nearest fires, because every lamp added or taken
// away makes the graphics card rebuild the shaders of the whole world, which would stop the game for a moment.
import * as THREE from 'three';

export class FireLights {
  constructor(scene, n = 3) { this.scene = scene; this.src = []; this.t = 0; this.lamps = Array.from({ length: n }, () => { const l = new THREE.PointLight(0xff8a3a, 0, 16, 1.6); scene.add(l); l.userData.s = null; return l; }); }
  add(pos, { color = 0xff8a3a, power = 36, range = 16, flicker = 1 } = {}) { const s = { pos: pos.clone(), color: new THREE.Color(color), power, range, flicker, k: Math.random() * 20 }; this.src.push(s); this.t = 0; return s; }
  remove(s) { const i = this.src.indexOf(s); if (i >= 0) this.src.splice(i, 1); this.t = 0; }
  update(dt, time, cam) {
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.4; const near = this.src.map((s) => ({ s, d: s.pos.distanceToSquared(cam) })).filter((a) => a.d < 140 * 140).sort((a, b) => a.d - b.d).slice(0, this.lamps.length).map((a) => a.s);
      for (const l of this.lamps) if (!near.includes(l.userData.s)) l.userData.s = null;                  // a lamp keeps its fire as long as it can
      for (const s of near) if (!this.lamps.some((l) => l.userData.s === s)) { const l = this.lamps.find((a) => !a.userData.s); if (!l) break; l.userData.s = s; l.position.copy(s.pos); l.color.copy(s.color); l.distance = s.range; l.intensity = 0; }
    }
    for (const l of this.lamps) { const s = l.userData.s; const want = s ? s.power * (1 + s.flicker * (Math.sin(time * 11 + s.k) * 0.13 + Math.sin(time * 23 + s.k * 2) * 0.08)) : 0; l.intensity += (want - l.intensity) * Math.min(1, dt * 14); if (s) l.position.set(s.pos.x + Math.sin(time * 7 + s.k) * 0.03 * s.flicker, s.pos.y + Math.sin(time * 9 + s.k) * 0.03 * s.flicker, s.pos.z); }
  }
}
