// =====================================================================
//  STRANDED — boot, game state machine and the shared game context (G).
// =====================================================================
import * as THREE from 'three';
import { bus } from './events.js';
import * as DATA from './data.js';
import { ITEMS, POIS, PLANE_PARTS, OBJECTIVES, WORLD, DEFAULT_SETTINGS, QUALITY_PRESETS, DIFFICULTIES } from './data.js';
import { createUI } from './ui/ui.js';
import { AudioEngine } from './audio.js';
import { loadAssets, setMaxAnisotropy, setTextureLimit, getAssetSource } from './assets.js';
import { loadSurfaces, dressModels } from './world/surfaces.js';
import { dressPlane } from './planeskin.js';
import { heightAt, normalAt, waterLevelAt, surfaceAt, regionAt, LAVA, GRID } from './world/heightfield.js';
import { Terrain } from './world/terrain.js';
import { SkySystem } from './world/sky.js';
import { VolumetricClouds } from './world/clouds.js';
import { WaterSystem } from './world/water.js';
import { CC0Scatter } from './world/cc0scatter.js';
import { CollisionWorld } from './world/collision.js';
import { Vegetation } from './world/vegetation.js';
import { GroundCover } from './world/groundcover.js';
import { Weather } from './world/weather.js';
import { Structures } from './world/structures.js';
import { AmbientLife } from './world/life.js';
import { FishSystem } from './world/fish.js';
import { FishingGear } from './fishing.js';
import { FX } from './fx.js';
import { Input } from './input.js';
import { GamepadInput } from './gamepad.js';
import { Post } from './post.js';
import { Player } from './player.js';
import { Inventory } from './inventory.js';
import { Weapons } from './weapons.js';
import { AIManager } from './ai.js';
import { Interact } from './interact.js';
import { Plane, PLANE_HOME } from './plane.js';
import { Cutscene, WAKE } from './cutscene.js';
import { VoiceOver } from './voice.js';
import { placeDrawing } from './story.js';
const _underEd = new THREE.Color();
import { Survival } from './survive.js';
import { FireLights } from './world/firelight.js';
import { clamp, damp } from './util/noise.js';
import { desktopStore, installDesktop } from './desktop.js';

const SETTINGS_KEY = 'stranded.settings.v1';
const SAVE_KEY = 'stranded.save.v1';
const BOOT_KEY = 'stranded.boot';
// The desktop build keeps settings and saves in files (Steam Cloud can sync
// them); the browser keeps them in localStorage.
const deskStore = desktopStore();
const store = {
  get(k) { if (deskStore) return deskStore.get(k); try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } },
  set(k, v) { if (deskStore) return deskStore.set(k, v); try { globalThis.localStorage?.setItem(k, v); return true; } catch { return false; } },
  del(k) { if (deskStore) return deskStore.del(k); try { globalThis.localStorage?.removeItem(k); } catch { /* ignore */ } },
  sget(k) { try { return globalThis.sessionStorage?.getItem(k) ?? null; } catch { return null; } },
  sset(k, v) { try { globalThis.sessionStorage?.setItem(k, v); return true; } catch { return false; } },
  sdel(k) { try { globalThis.sessionStorage?.removeItem(k); } catch { /* ignore */ } },
};
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _n = new THREE.Vector3();

function loadSettings() {
  let s = {};
  try { s = JSON.parse(store.get(SETTINGS_KEY) || '{}') || {}; } catch { s = {}; }
  return { ...DEFAULT_SETTINGS, ...s };
}

// ---------------------------------------------------------------- the shared game context
const G = {
  bus, data: DATA, settings: loadSettings(), state: 'loading', time: 0, hour: WORLD.startHour, day: 1,
  cinematic: false, stats: { smugglersKilled: 0, partsFound: 0, deaths: 0, consumed: 0, campfires: 0, discovered: 0, timePlayed: 0 },
  respawnPoint: null, debugNoDrain: false, worldDirty: false, discovered: new Set(),
};
globalThis.__STRANDED = G; // handy for debugging from the console
installDesktop(G); // achievements, quit/restart (desktop build only)

// ---------------------------------------------------------------- DOM
const canvas = document.getElementById('game');
const uiRoot = document.getElementById('ui-root');
const ui = createUI({ root: uiRoot, bus, settings: G.settings, data: DATA });
G.ui = ui;
document.getElementById('boot')?.remove();
ui.showScreen('loading');
ui.setLoading(0.02, 'Preparing the island');

const audio = new AudioEngine();
G.audio = audio;
function initAudio() {
  try {
    audio.init();
    audio.setVolumes({ master: G.settings.masterVolume, music: G.settings.musicVolume, sfx: G.settings.sfxVolume, ambience: G.settings.ambienceVolume, voice: G.settings.voiceVolume });
    if (G.state === 'title') audio.setMusic('menu');
  } catch (e) { console.warn('[audio]', e); }
}
addEventListener('pointerdown', initAudio, { once: true, capture: true });
addEventListener('keydown', initAudio, { once: true, capture: true });
bus.on('ui:sound', ({ name } = {}) => { if (name) audio.play(name, { volume: 0.7 }); });

// ---------------------------------------------------------------- renderer
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
} catch (e) {
  ui.setLoading(0, 'WebGL is not available in this browser');
  throw e;
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping; // filmic highlight roll-off without ACES's hue skews
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
G.renderer = renderer;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(G.settings.fov, innerWidth / innerHeight, 0.08, G.settings.viewDistance);
scene.add(camera);
G.scene = scene; G.camera = camera;

const input = new Input(canvas);
const gamepad = new GamepadInput({ input, ui, G });
G.gamepad = gamepad;
G.input = input;
let post = null;

// The canvas matches the display; the scene renders at the render scale (lowered by dynamic
// resolution when it is on) and the post chain's resample pass maps one onto the other.
function resize() {
  const w = innerWidth, h = innerHeight;
  const top = G.settings.renderScale || 1;
  if (drs.top !== top) { drs.top = top; drs.scale = top; }   // a new choice in Settings starts from the top again
  const scale = G.settings.dynamicRes ? Math.min(drs.scale, top) : top;
  const r = DATA.renderRatios(w, h, scale, renderer.capabilities.maxTextureSize);
  renderer.setPixelRatio(r.out);
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  post?.setSize(w, h, r.pr, r.out);
  G.fx?.setViewport(h * r.pr, camera.fov);
  if (G.water) G.water.renderHeight = r.h;
  G.render = { ...r, scale };
}

// Dynamic resolution. Once a second, compare how long frames take with the budget for the target
// frame rate (the frame-rate limit, or 60 when it follows the display). The GPU's own time is used
// when the browser exposes a GPU timer; otherwise the time between frames. Over budget steps the
// scale down; well under steps it back up, never past the render scale chosen in Settings. The
// scale only drops while the GPU is the bottleneck: when the CPU is, fewer pixels would not help.
const drs = { scale: 1, top: 0, n: 0, frame: 0, cpu: 0, gpu: 0, gpuN: 0, t: 0 };
function updateDynamicRes(frameMs, cpuMs) {
  const S = G.settings;
  if (!S.dynamicRes || (G.state !== 'playing' && G.state !== 'flight')) { drs.n = drs.frame = drs.cpu = drs.t = 0; return; }
  drs.n++; drs.frame += frameMs; drs.cpu += cpuMs; drs.t += frameMs;
  if (drs.t < 1000) return;
  const frame = drs.frame / drs.n, cpu = drs.cpu / drs.n, gpu = drs.gpuN ? drs.gpu / drs.gpuN : 0;
  drs.n = drs.frame = drs.cpu = drs.t = drs.gpu = drs.gpuN = 0;
  const budget = 1000 / (S.maxFps > 0 ? S.maxFps : 60);
  const top = clamp(S.renderScale || 1, DATA.RENDER_SCALE_MIN, DATA.RENDER_SCALE_MAX);
  const cur = Math.min(drs.scale, top);
  const load = gpu || frame;          // what more or fewer pixels would change
  let next = cur;
  // GPU-bound when the GPU's time is at least the CPU's, or (no timer) frames take well over the CPU time
  const gpuBound = gpu ? gpu > cpu * 0.9 : cpu < frame * 0.75;
  if (load > budget * 1.06 && gpuBound) next = cur - (load > budget * 1.4 ? 0.15 : 0.05);
  else if (load < budget * (gpu ? 0.72 : 0.8)) next = cur + 0.05;
  next = Math.round(clamp(next, DATA.RENDER_SCALE_MIN, top) * 20) / 20;
  if (next !== cur) { drs.scale = next; resize(); }
}

// GPU time per frame from EXT_disjoint_timer_query_webgl2, where the browser offers it (Chromium
// on desktop does, so the Electron build always has it). Results arrive a few frames late.
const gpuTimer = { ext: undefined, queue: [], ms: 0, active: null };
function gpuBegin() {
  const gl = renderer.getContext();
  if (gpuTimer.ext === undefined) gpuTimer.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') || false;
  const ext = gpuTimer.ext;
  if (!ext || gpuTimer.active) return;
  const q = gl.createQuery();
  gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
  gpuTimer.active = q;
}
function gpuEnd() {
  const gl = renderer.getContext(), ext = gpuTimer.ext;
  if (!ext || !gpuTimer.active) return;
  gl.endQuery(ext.TIME_ELAPSED_EXT);
  gpuTimer.queue.push(gpuTimer.active); gpuTimer.active = null;
  const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
  while (gpuTimer.queue.length) {
    const q = gpuTimer.queue[0];
    if (!disjoint && !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
    gpuTimer.queue.shift();
    if (!disjoint) {
      const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
      gpuTimer.ms = gpuTimer.ms ? gpuTimer.ms * 0.9 + ms * 0.1 : ms;
      drs.gpu += ms; drs.gpuN++;
    }
    gl.deleteQuery(q);
  }
  if (gpuTimer.queue.length > 8) gpuTimer.queue.splice(0, gpuTimer.queue.length - 8).forEach((q) => gl.deleteQuery(q));
}
addEventListener('resize', resize);

// ---------------------------------------------------------------- helpers on G
G.terrainNormal = (x, z) => { const n = normalAt(x, z); return _n.set(n.x, n.y, n.z); };

G.giveItem = (id, count = 1, silent = false) => {
  const left = G.inventory.add(id, count);
  const got = count - left;
  if (got > 0) {
    G.ui.notify(`+${got} ${ITEMS[id]?.name ?? id}`, 'item', id);
    audio.play('pickup', { volume: 0.6 });
    if (ITEMS[id]?.part) { G.stats.partsFound += got; checkObjectives(); }
  }
  if (left > 0 && !silent) G.ui.notify('Inventory full', 'warn');
  return left;
};

// Shared hitscan against smugglers/animals, structures, trees and terrain.
G.combatRay = (origin, dir, maxDist, opts = {}) => {
  const res = { t: maxDist, point: null, normal: null, kind: null, agent: null, part: null };
  const aiHit = opts.ignoreAI ? null : G.ai.raycast(origin, dir, maxDist);
  let tw = G.collision.raycast(origin, dir, maxDist, { terrain: true, walls: true, circles: true });
  // water surface
  let twat = -1;
  if (dir.y < -1e-4) {
    const lvl = waterLevelAt(origin.x, origin.z);
    const t = (lvl - origin.y) / dir.y;
    if (t > 0 && t < maxDist) {
      const x = origin.x + dir.x * t, z = origin.z + dir.z * t;
      if (heightAt(x, z) < waterLevelAt(x, z)) twat = t;
    }
  }
  if (twat >= 0 && (tw < 0 || twat < tw)) tw = twat;
  if (aiHit && (tw < 0 || aiHit.t < tw)) { Object.assign(res, { t: aiHit.t, point: aiHit.point, agent: aiHit.agent, part: aiHit.part, kind: 'flesh' }); return res; }
  if (tw >= 0) {
    res.t = tw;
    res.point = new THREE.Vector3(origin.x + dir.x * tw, origin.y + dir.y * tw, origin.z + dir.z * tw);
    const th = heightAt(res.point.x, res.point.z);
    if (tw === twat) { res.kind = 'water'; res.normal = new THREE.Vector3(0, 1, 0); }
    else if (Math.abs(res.point.y - th) < 0.35) {
      const s = surfaceAt(res.point.x, res.point.z);
      res.kind = s === 'sand' ? 'sand' : s === 'rock' ? 'stone' : 'dirt';
      res.normal = G.terrainNormal(res.point.x, res.point.z).clone();
    } else { res.kind = 'wood'; res.normal = dir.clone().negate(); }
    return res;
  }
  res.point = new THREE.Vector3(origin.x + dir.x * maxDist, origin.y + dir.y * maxDist, origin.z + dir.z * maxDist);
  return res;
};

G.save = () => {
  if (G.state !== 'playing' && G.state !== 'paused') return false;
  const P = G.player, at = G.survival.savePos();
  const data = {
    v: 1, savedAt: Date.now(), difficulty: G.settings.difficulty,
    time: G.time, hour: G.hour, day: G.day,
    player: { x: at.x, y: at.y, z: at.z, yaw: P.yaw, health: P.health, food: P.food, water: P.water, stamina: P.stamina },
    inventory: G.inventory.serialize(), plane: G.plane.serialize(), stats: G.stats,
    respawn: G.respawnPoint ? [G.respawnPoint.x, G.respawnPoint.y, G.respawnPoint.z] : null,
    discovered: [...G.discovered], taken: G.interact.serializeTaken(),
    dead: G.ai.agents.map((a, i) => (!a.alive && a.kind === 'smuggler' ? i : -1)).filter((i) => i >= 0),
    campfires: G.interact.campfires.filter((c) => c.playerBuilt).map((c) => [c.pos.x, c.pos.y, c.pos.z]),
    objectives: [...objState.announced],
    fishing: G.fishing?.serialize(), voice: G.voice?.serialize(), ...G.survival.save(),
  };
  hotSave = data;
  const ok = store.set(SAVE_KEY, JSON.stringify(data));
  ui.setHasSave(true);
  return ok || !!globalThis.claude?.hot;
};
let hotSave = null; // save carried across host reloads when localStorage is unavailable
function readSave() {
  try { const s = JSON.parse(store.get(SAVE_KEY) || 'null'); if (s && s.v === 1) return s; } catch { /* fall through */ }
  return hotSave && hotSave.v === 1 ? hotSave : null;
}

// How far the camera sees. The volcano is always in view, whatever the setting, and the higher the eye the further
// off the horizon: with a fixed limit the sea ended in a line well short of the sky from the air or the summit.
function fitHorizon() {
  const aloft = G.state === 'intro' || G.state === 'ending' || G.state === 'flight';
  const far = aloft ? 9000 : clamp(camera.position.y * 45, Math.max(1500, G.settings.viewDistance), 9000);
  if (Math.abs(far - camera.far) > (far === 9000 ? 1 : 150) || camera.far > 9000) { camera.far = far; camera.updateProjectionMatrix(); }
}

// ---------------------------------------------------------------- settings
function applySettings(s, first = false) {
  G.settings = { ...DEFAULT_SETTINGS, ...s };
  const S = G.settings;
  resize();
  fitHorizon();
  if (G.state === 'playing') camera.fov = S.fov;
  camera.updateProjectionMatrix();
  renderer.toneMappingExposure = clamp(S.brightness, 0.6, 1.6);
  if (G.sky) { G.sky.setShadowQuality(!!S.shadows, S.shadowRes || 2048); G.sky.setShadowExtent(S.shadowRes >= 4096 ? 140 : S.shadowRes >= 2048 ? 110 : 80); }
  G.clouds?.setQuality(S.clouds || 'high');
  if (post) {
    post.setSharpen(S.sharpening ?? 0.5);
    post.setBloom(!!S.bloom);
    post.setAA(S.antialias || 'none');
    post.setAO(S.ao !== false);
    post.u.uGrain.value = S.filmGrain ? 1 : 0;
    post.u.uVignette.value = S.vignette ? 1 : 0;
  }
  G.veg?.applySettings(S);
  G.cover?.applySettings(S);
  G.cc0?.applySettings(S);
  G.water?.setQuality(S.water);
  audio.setVolumes({ master: S.masterVolume, music: S.musicVolume, sfx: S.sfxVolume, ambience: S.ambienceVolume, voice: S.voiceVolume });
  if (!first) store.set(SETTINGS_KEY, JSON.stringify(S));
}
bus.on('ui:settingsChanged', ({ settings } = {}) => { if (settings) applySettings(settings); });
bus.on('ui:resetSettings', () => { applySettings({ ...DEFAULT_SETTINGS, difficulty: G.settings.difficulty }); ui.setSettings(G.settings); });

// ---------------------------------------------------------------- boot
async function boot() {
  const prog = (a, b) => (p, label) => ui.setLoading(a + (b - a) * clamp(p || 0, 0, 1), label);
  setMaxAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  setTextureLimit(G.settings.quality);
  await loadAssets((p, label) => prog(0.03, 0.38)(p, `Loading ${label}`));
  await loadSurfaces((p) => prog(0.38, 0.4)(p, 'Loading timber, tin and canvas'), Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  dressModels();
  { const src = getAssetSource('plane'); if (src) dressPlane(src, 1); }   // every copy of the aeroplane and its loose parts shares this skin

  const terrain = new Terrain(scene);
  await terrain.build(prog(0.4, 0.6));
  G.terrain = terrain;
  G.heightAt = heightAt; // used by tools and automated tests

  ui.setLoading(0.52, 'Painting the sky');
  await tick0();
  const sky = new SkySystem(scene, renderer);
  G.sky = sky;
  const water = new WaterSystem(scene, terrain.heightTexture, sky);
  G.water = water;
  const collision = new CollisionWorld();
  G.collision = collision;
  const veg = new Vegetation(scene, collision, G.settings);
  G.veg = veg;
  await veg.build(prog(0.62, 0.72));
  veg.setGrassTextures(terrain.heightTexture, terrain.grassTexture);
  G.cover = new GroundCover(scene, terrain);
  // photo-scanned cliffs, boulders, driftwood and deadwood (Poly Haven, CC0)
  G.cc0 = new CC0Scatter(scene, collision);
  await G.cc0.build((p) => prog(0.72, 0.8)(p, 'Placing rocks'));
  // Trees, plants and rocks are placed through instance matrices; the meshes themselves never move.
  // Freezing their object matrices stops three.js recomputing ~1,850 world matrices every frame.
  for (const root of [veg.group, G.cc0.group]) root?.traverse((o) => { o.updateMatrix(); o.matrixAutoUpdate = false; });

  ui.setLoading(0.8, 'Gathering the Red Tide');
  await tick0();
  G.weather = new Weather(scene, sky, audio);
  G.fx = new FX(scene); G.fires = new FireLights(scene);
  post = new Post(renderer, scene, camera);
  post.setSky(sky);
  G.clouds = new VolumetricClouds(renderer, sky);
  post.setClouds(G.clouds); scene.add(G.clouds.layer);
  G.water.enableRefraction(renderer, G.clouds); post.setWater(G.water);
  G.post = post;
  G.inventory = new Inventory(bus);
  G.player = new Player(G);
  G.weapons = new Weapons(G);
  G.ai = new AIManager(G);
  G.interact = new Interact(G);
  G.plane = new Plane(G);
  G.plane.build();
  G.structures = new Structures(G);
  G.structures.build();
  G.life = new AmbientLife(G);
  G.life.build();
  G.fish = new FishSystem(G);
  G.fish.build();
  G.fishing = new FishingGear(G);
  G.cutscene = new Cutscene(G);
  G.voice = new VoiceOver(G);
  placeDrawing(G);
  ui.setLoading(0.9, 'Waking the animals');
  await tick0();
  G.survival = new Survival(G, { open: openPanel, close: () => { ui.closeOverlays(); closedOverlay(); }, craft: () => openOverlay('inventory') });

  applySettings(G.settings, true);
  ui.setSettings(G.settings);
  resize();

  // warm up shaders from the title camera
  ui.setLoading(0.92, 'Compiling shaders');
  await tick0();
  setTitleCamera(0);
  updateWorld(0.016);
  try { renderer.compile(scene, camera); } catch (e) { console.warn('[compile]', e); }
  post.render(0.016);
  ui.setLoading(1, 'Ready');
  await tick0();

  ui.setHasSave(!!readSave());
  requestAnimationFrame(frame);
  G.voice.load(); // the recordings arrive while the title is up

  // a reload requested by New Game / Continue skips the title
  const bootReq = store.sget(BOOT_KEY);
  store.sdel(BOOT_KEY);
  if (bootReq?.startsWith('new:')) { newGame(bootReq.slice(4)); return; }
  if (bootReq === 'continue' && readSave()) { continueGame(); return; }
  goTitle();
}
const tick0 = () => new Promise((r) => setTimeout(r, 0));

// ---------------------------------------------------------------- states
function setState(s) { G.state = s; }

function goTitle() {
  setState('title');
  G.cinematic = true;
  G.hour = 17.35;
  G.weather.locked = false;
  G.weather.setTarget({ cloudCover: 0.4, storm: 0, rain: 0, overcast: 0.05, wind: 0.6 }, true);
  G.weapons.vm.visible = false;
  input.wantLock = false; input.releaseLock();
  ui.flightHUD(null);
  ui.letterbox(false, 0);
  ui.showScreen('title');
  ui.fade(0, 1.2);
  audio.setMusic('menu');
  audio.setAmbience({ ocean: 0.7, wind: 0.4, jungle: 0.2, rain: 0, storm: 0, underwater: 0, cave: 0, night: 0 });
}

function resetForNewGame(difficulty) {
  G.settings.difficulty = DIFFICULTIES[difficulty] ? difficulty : 'castaway';
  store.set(SETTINGS_KEY, JSON.stringify(G.settings));
  ui.setSettings(G.settings);
  G.time = 0; G.day = 1; G.hour = WORLD.startHour;
  G.stats = { smugglersKilled: 0, partsFound: 0, deaths: 0, consumed: 0, campfires: 0, discovered: 0, timePlayed: 0 };
  G.discovered = new Set();
  G.respawnPoint = null;
  G.inventory.load([]);
  G.plane.load({ installed: [], fuel: 0, searched: false });
  G.plane.placeWreck();
  const P = G.player;
  G.survival.reset();
  Object.assign(P, { health: 100, stamina: 100, food: 82, water: 70, oxygen: 100, dead: false });
  objState.announced = new Set();
  objState.last = '';
  G.fishing?.reset();
  G.voice?.reset(); G.refreshDrawing?.();
}

// Restarting after a session in this page reloads, so the island is fresh.
function needsReload(req) {
  if (!G.worldDirty) return false;
  if (!store.sset(BOOT_KEY, req)) return false;
  ui.fade(1, 0.4).then(() => location.reload());
  return true;
}

async function newGame(difficulty) {
  if (needsReload('new:' + difficulty)) return;
  G.worldDirty = true;
  store.del(SAVE_KEY);
  hotSave = null;
  ui.setHasSave(false);
  resetForNewGame(difficulty);
  setState('intro');
  input.wantLock = false;
  await ui.fade(1, 0.6);
  await G.voice.ready(6); // the opening is cut to its lines
  await G.cutscene.playIntro();
  startPlaying(true);
}

function continueGame() {
  const s = readSave();
  if (!s) { ui.notify('No saved game found', 'warn'); return; }
  if (needsReload('continue')) return;
  G.worldDirty = true;
  resetForNewGame(s.difficulty);
  G.time = s.time || 0; G.hour = s.hour ?? WORLD.startHour; G.day = s.day || 1;
  G.stats = { ...G.stats, ...(s.stats || {}) };
  G.discovered = new Set(s.discovered || []);
  G.inventory.load(s.inventory || []);
  G.plane.load(s.plane);
  G.interact.applyTaken(s.taken || []);
  for (const i of s.dead || []) { const a = G.ai.agents[i]; if (a && a.kind === 'smuggler') { a.alive = false; a.state = 'dead'; a.lootDropped = true; G.scene.remove(a.root); a.removed = true; } }
  G.ai.agents = G.ai.agents.filter((a) => !a.removed);
  for (const c of s.campfires || []) G.interact.addCampfire(new THREE.Vector3(c[0], c[1], c[2]), true);
  G.fishing?.load(s.fishing);
  G.survival.load(s);
  // a save from before the voices: don't narrate what has already happened
  G.voice.reset(s.voice || VoiceOver.guess(s)); G.refreshDrawing();
  G.stats = { ...G.stats, ...(s.stats || {}) };
  G.respawnPoint = s.respawn ? new THREE.Vector3(...s.respawn) : null;
  const P = G.player, p = s.player || {};
  P.spawn(p.x ?? WAKE.x, p.z ?? WAKE.z, p.yaw ?? 0, p.y);
  Object.assign(P, { health: p.health ?? 100, food: p.food ?? 80, water: p.water ?? 80, stamina: p.stamina ?? 100 });
  objState.announced = new Set(s.objectives || []);
  G.weather.setTarget({ cloudCover: 0.35, storm: 0, rain: 0, overcast: 0.1, wind: 0.6 }, true);
  ui.letterbox(false, 0);
  startPlaying(false);
  ui.fade(1, 0).then(() => ui.fade(0, 1.2));
  ui.notify('Game loaded', 'info');
}

function startPlaying(fresh) {
  setState('playing');
  G.cinematic = false;
  G.weapons.vm.visible = true;
  camera.fov = G.settings.fov; camera.updateProjectionMatrix();
  ui.showScreen('game');
  input.wantLock = true;
  input.requestLock();
  audio.setMusic('explore');
  checkObjectives(true);
  G.voice.onStart(fresh);
  if (fresh) {
    setTimeout(() => G.state === 'playing' && ui.notify('New objective: Find the plane', 'objective'), 900);
    setTimeout(() => G.state === 'playing' && ui.notify(gamepad.mode === 'gamepad' ? 'Left stick to move, right stick to look. X to interact, Y for inventory.' : 'Click to look around. WASD to move, E to interact, Tab for inventory.', 'info'), 4200);
  }
}

function pause() {
  if (G.state !== 'playing') return;
  setState('paused');
  input.wantLock = false; input.releaseLock();
  ui.closeOverlays();
  ui.showScreen('pause');
  audio.duck(0.6, 0.2);
  G.voice.hold();
}
function resume() {
  if (G.state !== 'paused') return;
  setState('playing');
  G.voice.release();
  ui.showScreen('game');
  input.wantLock = true;
  input.requestLock();
}

bus.on('ui:newGame', ({ difficulty } = {}) => { initAudio(); newGame(difficulty || 'castaway'); });
bus.on('ui:continue', () => { initAudio(); continueGame(); });
bus.on('ui:resume', resume);
bus.on('ui:saveGame', () => { const ok = G.save(); ui.notify(ok ? 'Game saved' : 'Could not save (storage unavailable)', ok ? 'info' : 'warn'); });
bus.on('ui:quitToTitle', () => {
  G.worldDirty = true;
  if (G.state === 'flight' || G.state === 'ending') G.plane.stopEngine();
  G.voice.silence();
  ui.fade(1, 0.5).then(() => { goTitle(); ui.fade(0, 1); });
});
bus.on('ui:skipCutscene', () => G.cutscene.skip());
bus.on('ui:respawn', respawn);
bus.on('ui:endingDone', () => { store.del(SAVE_KEY); hotSave = null; ui.setHasSave(false); G.worldDirty = true; goTitle(); });

input.onLockChange = (locked) => {
  if (!locked && G.state === 'playing' && !ui.isOverlayOpen() && !overlayOpenedByGame) pause();
};

// ---------------------------------------------------------------- inventory / map / crafting
let overlayOpenedByGame = false;
function invModel() { return G.inventory.model(G.survival.craftContext(), G.weapons.slot); }
function openPanel(kind, model, opts) {
  if (G.state !== 'playing') return;
  overlayOpenedByGame = true;
  input.wantLock = false; input.releaseLock();
  ui.openPanel(kind, model, opts);
  audio.play('ui_open', { volume: 0.6 });
  setTimeout(() => { overlayOpenedByGame = false; }, 300);
}
function openOverlay(kind) {
  overlayOpenedByGame = true;
  input.wantLock = false; input.releaseLock();
  if (kind === 'inventory') ui.openInventory(invModel());
  else ui.openMap(mapModel());
  audio.play('ui_open', { volume: 0.6 });
  setTimeout(() => { overlayOpenedByGame = false; }, 300);
}
function closedOverlay() {
  if (G.state !== 'playing') return;
  input.wantLock = true;
  input.requestLock();
}
bus.on('ui:overlayClosed', closedOverlay);
bus.on('inv:changed', () => { if (ui.isOverlayOpen() && !ui.panel) ui.refreshInventory(invModel()); });
bus.on('ui:moveSlot', ({ from, to } = {}) => { G.inventory.move(from, to); ui.refreshInventory(invModel()); });
bus.on('ui:selectHotbar', ({ slot } = {}) => { if (slot >= 0) G.weapons.equip(slot); });
bus.on('ui:useSlot', ({ slot } = {}) => useSlot(slot));
bus.on('ui:dropSlot', ({ slot } = {}) => {
  const st = G.inventory.slots[slot];
  if (!st) return;
  if (ITEMS[st.id]?.key) { ui.notify('You might need that', 'warn'); return; }
  const taken = G.inventory.removeAt(slot, st.count);
  if (!taken) return;
  const P = G.player, f = P.forward(_v);
  const x = P.pos.x + f.x * 1.2, z = P.pos.z + f.z * 1.2;
  G.interact.spawnPickup(taken.id, taken.count, new THREE.Vector3(x, Math.max(heightAt(x, z), G.collision.groundAt(x, z, P.pos.y + 0.5)), z));
  audio.play('pickup', { pitch: 0.6, volume: 0.5 });
});
bus.on('ui:craft', ({ recipeId, times } = {}) => G.survival.craft(recipeId, times));
function useSlot(slot) {
  const st = G.inventory.slots[slot];
  if (!st) return;
  const def = ITEMS[st.id];
  if (G.player.mount && !def.consumable) { ui.notify('Get down first', 'info'); return; }
  if (def.equip || def.placeable || def.build || st.id === 'flask') { G.weapons.equip(slot); if (ui.isOverlayOpen()) { ui.closeOverlays(); closedOverlay(); } return; }
  if (def.consumable) {
    const P = G.player;
    if ((def.consumable.health || 0) > 0 && !def.consumable.food && !def.consumable.water && P.health >= P.max.health) { ui.notify('You are not hurt', 'info'); return; }
    G.inventory.removeAt(slot, 1);
    P.consume(def.consumable);
    G.stats.consumed = (G.stats.consumed || 0) + 1;
    audio.play(st.id === 'bandage' || st.id === 'medkit' ? 'bandage' : def.consumable.water && !def.consumable.food ? 'drink' : 'eat');
    if (st.id === 'coconut') G.inventory.add('fiber', 1);
    return;
  }
  ui.notify(def.desc || def.name, 'info', st.id);
}

function mapModel() {
  const P = G.player;
  const doneParts = new Set([...G.plane.installed, ...PLANE_PARTS.filter((p) => G.inventory.count(p.id) > 0).map((p) => p.id)]);
  const objectivePois = new Set();
  if (G.plane.searched) for (const p of PLANE_PARTS) {
    if (p.id === 'fuel_can') { if (G.plane.fuel + G.inventory.count('fuel_can') < 3) objectivePois.add(p.poi); }
    else if (!doneParts.has(p.id)) objectivePois.add(p.poi);
  }
  return {
    image: G.terrain.mapCanvas, worldSize: GRID.half * 2,
    pois: POIS.map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z, discovered: G.discovered.has(p.id) || objectivePois.has(p.id), objective: objectivePois.has(p.id), done: G.plane.searched && !objectivePois.has(p.id) && PLANE_PARTS.some((q) => q.poi === p.id) })),
    player: { x: P.pos.x, z: P.pos.z, heading: P.heading() },
    plane: { x: G.plane.pos.x, z: G.plane.pos.z }, own: G.survival.map(),
  };
}

// ---------------------------------------------------------------- objectives
const objState = { announced: new Set(), last: '', timer: 0 };
function checkObjectives(force = false) {
  if (!G.plane || !G.player) return;
  const pl = G.plane, inv = G.inventory;
  const found = objState.announced.has('found') || G.player.pos.distanceTo(pl.pos) < 30 || pl.searched;
  if (found) objState.announced.add('found');
  const partList = PLANE_PARTS.filter((p) => p.node);
  const have = (id) => pl.installed.has(id) || inv.count(id) > 0;
  const partsHave = partList.filter((p) => have(p.id)).length;
  const fuelHave = Math.min(3, pl.fuel + inv.count('fuel_can'));
  const list = [];
  list.push({ id: 'find_wreck', label: OBJECTIVES.find_wreck, done: found });
  if (found) list.push({ id: 'search_wreck', label: OBJECTIVES.search_wreck, done: pl.searched });
  if (pl.searched) {
    list.push({ id: 'recover', label: OBJECTIVES.recover, done: partsHave === partList.length, progress: `${partsHave}/${partList.length}`,
      sub: partList.map((p) => ({ label: `${ITEMS[p.id].name} · ${POIS.find((q) => q.id === p.poi)?.name ?? ''}`, done: have(p.id) })) });
    list.push({ id: 'refuel', label: OBJECTIVES.refuel, done: pl.fuel >= 3, progress: `${pl.fuel}/3` + (fuelHave > pl.fuel ? ` (+${fuelHave - pl.fuel})` : '') });
    list.push({ id: 'repair', label: OBJECTIVES.repair, done: pl.allInstalled(), progress: `${pl.installed.size}/${partList.length}` });
    if (pl.ready()) list.push({ id: 'escape', label: OBJECTIVES.escape, done: false });
  }
  const sig = JSON.stringify(list);
  if (sig === objState.last && !force) return;
  objState.last = sig;
  ui.setObjectives(list);
  // announce newly unlocked objectives
  for (const o of list) {
    if (o.done || objState.announced.has('obj:' + o.id)) continue;
    objState.announced.add('obj:' + o.id);
    if (!force && G.state === 'playing') { ui.notify(`New objective: ${o.label}`, 'objective'); audio.play('objective'); }
  }
}
bus.on('pickup', () => checkObjectives());
bus.on('plane:searched', () => { checkObjectives(); setTimeout(() => ui.notify('Seven parts are missing. Open the map (M) to see where to look.', 'info'), 2500); });
bus.on('plane:installed', () => { checkObjectives(); if (G.plane.ready()) ui.notify('She is ready. Board the plane.', 'info'); G.save(); });
bus.on('plane:refueled', () => { checkObjectives(); if (G.plane.ready()) ui.notify('She is ready. Board the plane.', 'info'); G.save(); });
bus.on('inv:changed', () => { objState.timer = 0; });
let lastAlertSnd = -99;
bus.on('ai:alert', () => { if (G.time - lastAlertSnd > 6) { lastAlertSnd = G.time; audio.play('enemy_alert', { volume: 0.5 }); } });

// ---------------------------------------------------------------- death & respawn
bus.on('player:died', ({ cause } = {}) => {
  if (G.state !== 'playing') return;
  setState('dead');
  G.stats.deaths++;
  G.weapons.vm.visible = false;
  input.wantLock = false; input.releaseLock();
  ui.closeOverlays();
  audio.play('death', { volume: 0.9 });
  audio.setMusic('none');
  setTimeout(() => { if (G.state === 'dead') ui.showDeath(cause); }, 1800);
});
function respawn() {
  if (G.state !== 'dead') return;
  const P = G.player;
  const rp = G.respawnPoint;
  const x = rp ? rp.x + 1.5 : WAKE.x, z = rp ? rp.z + 1.0 : WAKE.z;
  P.spawn(x, z, P.yaw);
  Object.assign(P, { health: P.max.health * 0.65, stamina: P.max.stamina, oxygen: P.max.oxygen, food: Math.max(P.food, 45), water: Math.max(P.water, 45), dead: false, swimming: false });
  // smugglers stand down
  for (const a of G.ai.agents) if (a.kind === 'smuggler' && a.alive) { a.state = 'patrol'; a.awareness = 0; }
  G.post.u.uDamage.value = 0;
  ui.fade(1, 0).then(() => ui.fade(0, 1.2));
  startPlaying(false);
  G.voice.onRespawn();
}

// ---------------------------------------------------------------- flight & ending
bus.on('plane:board', () => {
  if (G.state !== 'playing') return;
  setState('flight');
  G.cinematic = true;
  G.weapons.equip(-1);
  G.save();
  ui.closeOverlays();
  ui.notify('Hold W for full throttle · past 50 kt raise the nose (↓ or move the mouse up) · A / D bank · Q / E rudder', 'info');
  G.plane.startFlight();
  audio.setMusic('tension');
});
bus.on('plane:crashed', () => {
  if (G.state !== 'flight') return;
  setTimeout(async () => {
    ui.flightHUD(null);
    await ui.fade(1, 0.8);
    G.plane.startFlight();
    ui.fade(0, 1);
    ui.notify('Try again: full throttle, raise the nose gently past 50 knots, and climb before the reef.', 'warn');
  }, 1600);
});
bus.on('plane:escaped', async () => {
  if (G.state !== 'flight') return;
  setState('ending');
  G.stats.timePlayed = G.time;
  G.stats.days = G.day;
  G.stats.distanceWalked = G.player.distanceWalked;
  await G.cutscene.playEnding();
  input.wantLock = false; input.releaseLock();
  ui.showEnding({ ...G.stats, days: G.day, timePlayed: G.time, distanceWalked: G.player.distanceWalked });
  ui.fade(0, 1.5);
});

// ---------------------------------------------------------------- per-frame
let last = performance.now(), fpsAcc = 0, fpsN = 0, fps = 60, ambT = 0, hudT = 0, cpuAvg = 0;
let orbitT = 0;

function setTitleCamera(dt) {
  orbitT += dt * 0.018;
  const a = orbitT + 2.4;
  const r = 760;
  camera.position.set(Math.sin(a) * r, 120 + Math.sin(orbitT * 0.7) * 25, Math.cos(a) * r);
  camera.up.set(0, 1, 0);
  camera.lookAt(Math.sin(a) * 120, 70, Math.cos(a) * 120 - 40);
  camera.fov = 55; camera.updateProjectionMatrix();
}

function updateWorld(dt) {
  G.sky.update(dt, G.time, G.hour, camera.position);
  G.weather.update(dt, G.time, camera);
  if (G.clouds) { G.clouds.update(dt, G.time, camera, G.weather.state); G.sky.clouds.visible = !G.clouds.enabled; G.clouds.layer.visible = G.clouds.enabled; }
  G.water.update(dt, G.time, camera, G.sky, G.weather.state);
  G.water.syncRefraction(post.sceneRT);
  G.terrain.update(dt, G.time, G.sky.sunFactor);
  G.veg.update(dt, G.time, camera, G.weather.state.wind);
  G.cover.update(dt, G, camera);
  fitHorizon();
  G.cc0?.update(camera, dt);
  G.ore?.update(dt, camera, (G.settings.viewDistance || 1600) / 1600);
  G.floaters?.update(dt, camera);
  G.fires.update(dt, G.time, camera.position);
  // smoke and steam take the scene's light (a white scatterer under the sun, sky and any lightning)
  // and the caldera's glow; the plume leans with the trade wind, the way the clouds drift
  const sk = G.sky;
  _fxLight.copy(sk.sun.color).multiplyScalar(sk.sun.intensity * 0.5)
    .add(_fxC.copy(sk.hemi.color).lerp(sk.hemi.groundColor, 0.4).multiplyScalar(sk.hemi.intensity))
    .add(_fxC.copy(sk.flashLight.color).multiplyScalar(sk.flashLight.intensity * 0.5))
    .multiplyScalar(FX_LIGHT_K / Math.PI);
  const lavaI = G.water.lavaLight ? G.water.lavaLight.intensity / 260 : 0;
  G.fx.setLighting(_fxLight, _fxGlowPos, _fxC.setRGB(0.5 * lavaI, 0.14 * lavaI, 0.028 * lavaI), 210);
  G.water.lavaUniforms?.uAmb.value.copy(_fxLight);
  const wind = 1 + (G.weather.state.wind || 0.6) * 2 + G.weather.state.storm * 4;
  _fxWind.x = -0.91 * wind; _fxWind.z = -0.4 * wind; G.fx.wind = _fxWind;
  G.fx.update(dt, camera, scene.fog);
  G.structures?.update(dt, G.time);
  G.life?.update(dt, G.time);
  G.fish?.update(dt, G.time);
  G.interact.update(dt, G.time);
}

const FX_LIGHT_K = 1.6;   // brings a white puff at midday to about the brightness it had before it was lit
const _fxLight = new THREE.Color(), _fxC = new THREE.Color(), _fxGlowPos = new THREE.Vector3(LAVA.x, LAVA.level + 6, LAVA.z), _fxWind = { x: 0, z: 0 };

let lastDraw = 0;
function frame(now) {
  requestAnimationFrame(frame);
  // Optional frame-rate cap. A small tolerance keeps a 60 cap on a 60 Hz
  // display from dropping to 30; stepping lastDraw by whole intervals keeps
  // the average on target when frames are not tied to the display (desktop
  // build with VSync off).
  const cap = G.settings.maxFps | 0;
  if (cap > 0) {
    const iv = 1000 / cap;
    if (now - lastDraw < iv - Math.min(1.5, iv * 0.08)) return;
    lastDraw = Math.min(now, Math.max(lastDraw + iv, now - iv));
  } else lastDraw = now;
  const dt = Math.min(G.maxDt || 0.05, Math.max(0.0001, (now - last) / 1000)); // maxDt is raised only by automated tests on slow software renderers
  last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  try { gamepad.poll(dt); } catch (e) { console.error(e); }
  // timing for the FPS readout and dynamic resolution (the GPU queries only while one of them is on)
  const timed = G.settings.showFps || G.settings.dynamicRes;
  const t0 = performance.now();
  if (timed) gpuBegin();
  try { tick(dt); } catch (e) { console.error(e); }
  if (timed) gpuEnd();
  const cpuMs = performance.now() - t0;
  cpuAvg = cpuAvg * 0.9 + cpuMs * 0.1;
  updateDynamicRes(dt * 1000, cpuMs);
  input.endFrame();
}

function tick(dt) {
  const st = G.state;
  if (st === 'paused') { post.render(0); return; }
  G.time += dt;
  if (st === 'playing' || st === 'dead' || st === 'flight') {
    G.hour += dt * 24 / WORLD.dayLengthSec;
    if (G.hour >= 24) { G.hour -= 24; G.day++; ui.notify(`Day ${G.day}`, 'info'); }
  }
  if (st === 'title') setTitleCamera(dt);
  if (st === 'intro' || st === 'ending') G.cutscene.update(dt);
  if (st === 'playing') tickPlaying(dt);
  else if (st === 'dead' || st === 'flight' || st === 'ending') G.survival.idle(dt);
  G.voice.update(dt);
  if (G.debugCam) { const c = G.debugCam; camera.position.set(c.pos[0], c.pos[1], c.pos[2]); camera.up.set(0, 1, 0); camera.lookAt(c.look[0], c.look[1], c.look[2]); camera.fov = c.fov || 60; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); }
  if (st === 'dead') { G.ai.update(dt); G.player.pitch = damp(G.player.pitch, 0.6, 1, dt); camera.position.y = damp(camera.position.y, G.player.pos.y + 0.3, 2, dt); camera.rotation.z = damp(camera.rotation.z, 0.5, 2, dt); }
  if (st === 'flight') {
    G.plane.updateFlight(dt, input);
    G.ai.update(dt);
    ui.flightHUD(G.state === 'flight' ? G.plane.flightState() : null);
  }
  if (st !== 'intro' && st !== 'ending' && st !== 'flight') G.plane.update(dt, G.time);
  updateWorld(dt);
  G.weapons.vm.visible = st === 'playing' && !G.cinematic && !G.player.mount;
  // post grading
  const u = post.u;
  const P = G.player;
  const cutUnder = (st === 'intro' || st === 'ending') && G.cutscene.underwater;
  u.uUnderwater.value = (st === 'playing' && P.underwater) || cutUnder ? 1 : 0;
  post.aerial.uniforms.uUnder.value = u.uUnderwater.value;
  if (u.uUnderwater.value > 0 && G.water?.ocean) {
    // in-scattered light under water follows the light reaching the surface (dark at night)
    const WU = G.water.ocean.material.uniforms;
    const Ed = _underEd.copy(WU.uSunE.value).multiplyScalar(Math.max(WU.uSunDir.value.y, 0) * (WU.uSunFactor?.value ?? 1)).add(WU.uSkyE.value);
    post.aerial.uniforms.uUnderCol.value.set(Ed.r * 0.0022, Ed.g * 0.03, Ed.b * 0.034);
    if (cutUnder) post.aerial.uniforms.uUnderCol.value.copy(cutUnder);
  }
  renderer.toneMappingExposure = clamp(G.settings.brightness, 0.6, 1.6) * G.sky.exposure;
  u.uLowHealth.value = st === 'playing' ? clamp(1 - P.health / 35, 0, 1) : 0;
  u.uDamage.value = Math.max(0, u.uDamage.value - dt * 1.4);
  u.uFlash.value = Math.max(0, u.uFlash.value - dt * 2.5);
  u.uWarm.value = clamp(P.heat || 0, 0, 1) * 0.6;
  if (st === 'dead') u.uBlur.value = Math.min(0.8, u.uBlur.value + dt * 0.4);
  else if (st === 'playing') u.uBlur.value = Math.max(0, u.uBlur.value - dt);
  // audio listener follows the camera
  camera.getWorldDirection(_v);
  audio.setListener(camera.position, _v, camera.up);
  ambT -= dt;
  if (ambT <= 0) { ambT = 0.25; driveAmbience(); }
  post.render(dt);
}

function tickPlaying(dt) {
  const P = G.player, W = G.weapons;
  const overlay = ui.isOverlayOpen();
  G.stats.timePlayed = G.time;
  // keys owned by the game while playing
  if (!overlay) {
    if (input.pressed('Escape')) { pause(); return; }
    if (input.pressed('Tab') || input.pressed('KeyI')) openOverlay('inventory');
    else if (input.pressed('KeyM')) openOverlay('map');
    G.survival.keys(input, false);
    if (!P.mount) for (let i = 0; i < 6; i++) if (input.pressed('Digit' + (i + 1))) W.equip(i);
    if (input.pressed('KeyQ')) W.equip(-1);
    if (input.mouse.wheel && !P.mount) {
      let s = W.slot < 0 ? 0 : W.slot;
      for (let k = 0; k < 6; k++) { s = (s + (input.mouse.wheel > 0 ? 1 : 5)) % 6; if (G.inventory.slots[s]) { W.equip(s); break; } }
    }
  }
  P.frozen = overlay;
  if (overlay) input.consumeMouse();
  P.update(dt, input);
  const hands = !overlay && !P.dead && !P.mount;   // free to use what is in them
  W.update(dt, input, hands);
  G.fishing?.update(dt, input, hands);
  G.ai.update(dt);
  G.survival.update(dt, overlay);

  // interaction
  const eye = P.eyePos(_v), fwd = P.forward(_v2);
  const it = G.survival.target(overlay || P.mount ? null : G.interact.pick(eye, fwd, 3.0), eye, fwd, overlay);
  G.lookTarget = it && !it.quiet ? it : null; // gamepad X interacts when something is targeted, otherwise reloads
  if (it && input.pressed('KeyE')) it.onUse();
  else if (G.survival.alt && input.pressed('KeyG')) G.survival.alt.onAlt();

  // discovery of places
  for (const p of POIS) {
    if (G.discovered.has(p.id)) continue;
    if (Math.hypot(P.pos.x - p.x, P.pos.z - p.z) < p.radius * 0.65) {
      G.discovered.add(p.id); G.stats.discovered = G.discovered.size;
      ui.notify(p.name, 'discovery'); audio.play('objective', { volume: 0.5 });
      G.bus.emit('poi:discovered', { id: p.id, count: G.discovered.size, total: POIS.length });
    }
  }
  objState.timer -= dt;
  if (objState.timer <= 0) { objState.timer = 0.5; checkObjectives(); }
  if (ui.isOverlayOpen() && overlayIsMap()) mapRefresh(dt);

  // HUD
  hudT -= dt;
  updateHUD(it);
}
let mapT = 0;
function overlayIsMap() { return uiRoot.dataset.overlay === 'map'; }
function mapRefresh(dt) { mapT -= dt; if (mapT <= 0) { mapT = 0.25; ui.openMap(mapModel()); } }

function updateHUD(it) {
  const P = G.player, W = G.weapons, inv = G.inventory;
  const heading = P.heading();
  const markers = [];
  const addMarker = (id, label, x, z, kind) => {
    const dx = x - P.pos.x, dz = z - P.pos.z;
    markers.push({ id, label, bearing: Math.atan2(dx, -dz), distance: Math.hypot(dx, dz), kind });
  };
  addMarker('plane', 'Plane', G.plane.pos.x, G.plane.pos.z, 'plane');
  if (G.plane.searched) {
    const done = new Set([...G.plane.installed, ...PLANE_PARTS.filter((p) => inv.count(p.id) > 0).map((p) => p.id)]);
    const seen = new Set();
    for (const p of PLANE_PARTS) {
      const need = p.id === 'fuel_can' ? G.plane.fuel + inv.count('fuel_can') < 3 : !done.has(p.id);
      if (!need || seen.has(p.poi)) continue;
      seen.add(p.poi);
      const q = POIS.find((x) => x.id === p.poi);
      if (q) addMarker('obj_' + q.id, q.name, q.x, q.z, 'objective');
    }
  }
  for (const a of G.ai.agents) if (a.alive && a.kind === 'smuggler' && a.state === 'alert' && a.pos.distanceTo(P.pos) < 90) addMarker('e' + G.ai.agents.indexOf(a), '', a.pos.x, a.pos.z, 'enemy');
  G.survival.markers(addMarker);
  const hotbar = inv.slots.slice(0, 6).map((s) => (s ? { id: s.id, count: s.count, durability: inv.durabilityRatio(s) } : null));
  const prog = W.progress || G.plane.jobProgress();
  const boss = G.ai.boss;
  const bossBar = boss && boss.alive && (boss.state === 'alert' || boss.awareness > 0.5) && boss.pos.distanceTo(P.pos) < 80 ? { name: boss.bossName || 'Silas Rook', value: boss.health / boss.maxHealth } : null;
  const aw = G.ai.maxAwareness();
  const stealth = P.crouched ? clamp(Math.max(aw, (P.visibility - 0.1) * 0.55), 0, 1) : aw > 0.05 ? aw : null;
  const hours = G.hour, h = Math.floor(hours), mnt = Math.floor((hours - h) * 60);
  ui.updateHUD({
    health: P.health / P.max.health * 100, stamina: P.stamina / P.max.stamina * 100, food: P.food / P.max.food * 100, water: P.water / P.max.water * 100, oxygen: P.oxygen / P.max.oxygen * 100, underwater: P.underwater, heat: P.heat,
    heading, markers, clock: { day: G.day, hours: h, minutes: mnt },
    ammo: W.ammoInfo(), weaponName: W.id ? ITEMS[W.id]?.name : '', hotbar, activeSlot: W.slot,
    crosshair: W.hitmarker > 0 ? 'hit' : P.aiming ? 'aim' : 'default',
    ...G.survival.hud(),
    progress: prog, fishing: G.fishing?.hud || null, fps: G.settings.showFps ? Math.round(fps) : null, perf: G.settings.showFps ? { cpu: cpuAvg, gpu: gpuTimer.ms, w: G.render?.w, h: G.render?.h, scale: G.render?.scale } : null, stealth, bossBar,
  });
}

// ---------------------------------------------------------------- ambience & music
function driveAmbience() {
  const st = G.state;
  if (st === 'intro' || st === 'ending') return;
  const cam = camera.position;
  const ground = heightAt(cam.x, cam.z);
  const r = Math.hypot(cam.x, cam.z);
  const coast = clamp(1 - (ground - 2) / 70, 0.1, 1) * clamp((r - 300) / 260, 0.25, 1);
  const night = 1 - G.sky.sunFactor;
  const W = G.weather.state;
  const inland = clamp((ground - 6) / 40, 0, 1) * clamp((600 - r) / 200, 0, 1);
  const P = G.player;
  const nearLava = Math.hypot(cam.x - LAVA.x, cam.z - LAVA.z) < 90 ? 1 : 0;
  // under the mangroves: strongest down in the roots, gone once you are well above the canopy
  const mangrove = st === 'flight' ? 0 : clamp((regionAt(cam.x, cam.z).mangroves - 0.35) / 0.4, 0, 1) * clamp(1 - (cam.y - Math.max(ground, 0) - 3) / 30, 0, 1);
  audio.setAmbience({
    ocean: st === 'flight' ? 0.3 : coast, wind: clamp(0.25 + cam.y / 260 + W.wind * 0.2, 0, 1), jungle: inland * (1 - nearLava), mangrove, night,
    rain: W.rain, storm: W.storm, underwater: st === 'playing' && P.underwater ? 1 : 0, cave: 0,
  });
  if (st === 'playing') {
    const alert = G.ai.anyAlert(), aw = G.ai.maxAwareness();
    audio.setMusic(alert || G.survival.danger() ? 'combat' : aw > 0.45 ? 'tension' : 'explore');
  }
}

// ---------------------------------------------------------------- go
function start(data) {
  if (data && data.save && data.save.v === 1) hotSave = data.save;
  boot().catch((e) => {
    console.error(e);
    ui.setLoading(0, 'Something went wrong while building the island: ' + (e?.message || e));
  });
}
try { globalThis.claude?.hot?.snapshot?.(() => ({ save: hotSave })); } catch { /* optional host hook */ }
const hot = globalThis.claude?.hot;
if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});

void QUALITY_PRESETS; void PLANE_HOME;
