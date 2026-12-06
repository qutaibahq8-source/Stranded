// Headless check of the floatplane flight model: full throttle, rotate past 50 kt, climb out. Run: node tools/flightsim.mjs
import * as THREE from 'three';
import { buildGrid } from '../web/js/world/heightfield.js';
import { Plane } from '../web/js/plane.js';
buildGrid();
const noop = () => {};
const loop = { setPosition: noop, setParam: noop, setPitch: noop, setVolume: noop, stop: noop };
const G = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), time: 0, settings: { invertY: false, mouseSensitivity: 1, fov: 75 },
  audio: { play: noop, startLoop: () => loop }, fx: { addEmitter: () => ({}), removeEmitter: noop, splash: noop, explosion: noop, spawnDebris: noop, bigSplash: noop },
  collision: { dynamic: [] }, interact: { register: (o) => o }, bus: { emit: (e) => console.log('EVENT', e) }, water: null };
const p = new Plane(G); p.build(); p.load({ installed: ['part_cowling','part_rudder','part_battery','part_fuel_pump','part_magneto','part_aileron','part_propeller'], fuel: 3, searched: true });
p.startFlight();
const keys = new Set();
const input = { isDown: (k) => keys.has(k), consumeMouse: () => ({ dx: 0, dy: 0 }) };
const dt = 1 / 60; let t = 0, tookOff = null;
keys.add('KeyW');
for (let i = 0; i < 60 * 70; i++) {
  t += dt; G.time = t;
  if (t > 3 && p.speed > 26 && !p.airborne) keys.add('ArrowDown');
  if (p.airborne && p.pos.y > 30 && p.pitch > 0.12) keys.delete('ArrowDown');
  if (p.airborne) { if (p.pitch < 0.1) keys.add('ArrowDown'); else keys.delete('ArrowDown'); }
  if (p.mode !== 'flight') { console.log('mode', p.mode, 't', t.toFixed(1)); break; }
  p.updateFlight(dt, input);
  if (p.airborne && tookOff === null) tookOff = t;
  if (Math.round(t * 60) % 300 === 0) console.log(`t=${t.toFixed(0)} spd=${p.speed.toFixed(1)}m/s (${(p.speed*1.944).toFixed(0)}kt) air=${p.airborne} y=${p.pos.y.toFixed(1)} pitch=${p.pitch.toFixed(2)} x=${p.pos.x.toFixed(0)} z=${p.pos.z.toFixed(0)} r=${Math.hypot(p.pos.x,p.pos.z).toFixed(0)} thr=${p.throttle.toFixed(2)} warn=${p.warning}`);
}
console.log('took off at', tookOff?.toFixed(1), 's');
