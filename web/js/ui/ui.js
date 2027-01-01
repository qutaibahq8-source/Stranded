// =====================================================================
//  STRANDED — DOM UI layer. Menus, settings, HUD, inventory, map,
//  cinematic helpers. Never touches Three.js. See ARCHITECTURE.md.
// =====================================================================
import css from './ui.css';
import { icon, itemIcon, itemCategory, CATEGORY_LABEL, PATHS } from './icons.js';
import { createSurvivalUI, HUD_HTML, PANEL_HTML } from './survival.js';
import { RECIPE_GROUPS, STATIONS } from '../data.js';
import { DESK, DESK_BOOT } from '../desktop.js';
import { renderRatios, resolutionLabel, VOICE_CREDIT } from '../data.js';

const VERSION = 'v1.0.0';
const BUILD = 'BUILD 2026.12';
const DEG = 180 / Math.PI;
const COMPASS_FOV = 120;    // degrees visible on the HUD compass tape
const FLIGHT_FOV = 90;      // degrees visible on the flight heading tape
const MAX_NOTES = 6;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (v) => clamp(+v || 0, 0, 1);
const wrap360 = (d) => ((d % 360) + 360) % 360;
const wrap180 = (d) => wrap360(d + 180) - 180;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const card8 = (d) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(wrap360(d) / 45) % 8];
const pad2 = (n) => String(n).padStart(2, '0');

function fmtDist(d) {
  if (!(d >= 0)) return '';
  if (d >= 1000) return (d / 1000).toFixed(1) + ' km';
  if (d >= 100) return Math.round(d / 5) * 5 + ' m';
  return Math.round(d) + ' m';
}
function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

// --------------------------------------------------------- geo helpers
// Island center from ISLAND_COORDS ("17°31′S 150°48′W"); +X east, +Z south.
function parseCoords(str) {
  const m = /(\d+)°(\d+)′([NS])\s+(\d+)°(\d+)′([EW])/.exec(str || '');
  if (!m) return { lat: -17.5167, lon: -150.8 };
  const lat = (+m[1] + m[2] / 60) * (m[3] === 'S' ? -1 : 1);
  const lon = (+m[4] + m[5] / 60) * (m[6] === 'W' ? -1 : 1);
  return { lat, lon };
}
function dms(v, pos, neg) {
  const h = v < 0 ? neg : pos;
  v = Math.abs(v);
  let d = Math.floor(v), mf = (v - d) * 60, m = Math.floor(mf), s = Math.round((mf - m) * 60);
  if (s === 60) { s = 0; m++; }
  if (m === 60) { m = 0; d++; }
  return `${d}°${pad2(m)}′${pad2(s)}″${h}`;
}

// --------------------------------------------------------- settings schema
const PCT = (v) => Math.round(v * 100) + '%';
// what the render scale means on this screen, e.g. "3840 × 2160 · 4K"
function renderSizeLabel(scale) {
  const r = renderRatios(innerWidth, innerHeight, scale);
  return resolutionLabel(r.w, r.h);
}
function settingsSchema(D) {
  const diffOpts = Object.entries(D.DIFFICULTIES || {}).map(([k, v]) => [k, v.name]);
  return {
    graphics: [
      { group: 'Preset' },
      { key: 'quality', label: 'Quality preset', type: 'seg', options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra'], ['cinematic', 'Cinematic'], ['custom', 'Custom']], help: 'Sets every graphics option below to a tested combination. Cinematic is Ultra rendered at 150% and averaged down to your screen, for screenshots and very fast graphics cards. Changing any single option switches the preset to Custom. Low and Medium also load smaller textures, from the next start.' },
      { group: 'Rendering' },
      { key: 'renderScale', label: 'Render scale', type: 'range', min: 0.5, max: 2, step: 0.05, fmt: (v) => `${PCT(v)} · ${renderSizeLabel(v)}`, cost: 3, help: 'The resolution the 3D scene is drawn at, compared with your screen. Below 100% it is drawn smaller and upscaled with sharpening, for higher frame rates. Above 100% it is drawn larger and averaged down (supersampling) for the cleanest image: 200% on a 4K screen draws a full 8K frame. The interface always stays at your screen\'s resolution. The single biggest performance lever.' },
      { key: 'sharpening', label: 'Sharpening', type: 'range', min: 0, max: 1, step: 0.05, fmt: (v) => (v < 0.001 ? 'Off' : PCT(v)), cost: 0, help: 'Contrast-adaptive sharpening (AMD FidelityFX RCAS) applied after scaling. It restores fine detail lost to upscaling and anti-aliasing without halos.' },
      { key: 'dynamicRes', label: 'Dynamic resolution', type: 'toggle', cost: 0, help: (S2) => `Lowers the render scale automatically during heavy moments to hold ${S2.maxFps > 0 ? S2.maxFps : 60} FPS (your frame-rate limit, or 60 when it follows the display), and raises it again, up to the render scale above, when there is headroom.` },
      { key: 'antialias', label: 'Anti-aliasing', type: 'seg', options: [['none', 'Off'], ['fxaa', 'FXAA'], ['smaa', 'SMAA']], cost: 1, help: 'Smooths jagged edges on palm fronds, rigging and the horizon. SMAA is sharper; FXAA is cheaper.' },
      { key: 'shadows', label: 'Shadows', type: 'toggle', cost: 3, help: 'Real-time sun and moon shadows cast by terrain, trees, the plane and buildings.' },
      { key: 'shadowRes', label: 'Shadow resolution', type: 'seg', options: [[1024, '1024'], [2048, '2048'], [4096, '4096']], dependsOn: 'shadows', cost: 2, help: 'Sharper shadow edges at higher resolutions. 4096 is crisp up close but costs video memory.' },
      { key: 'ao', label: 'Ambient occlusion', type: 'toggle', cost: 2, help: 'Soft contact shadows where surfaces meet: tree roots, rocks in the sand, the wreck sitting in the lagoon.' },
      { key: 'clouds', label: 'Clouds', type: 'seg', options: [['off', 'Flat'], ['low', 'Low'], ['high', 'High'], ['ultra', 'Ultra']], cost: 3, help: 'Volumetric cumulus that drift with the wind and light up at sunrise and sunset. Flat uses a painted cloud layer instead.' },
      { key: 'bloom', label: 'Bloom', type: 'toggle', cost: 1, help: 'Glow around bright light: sun glare on the lagoon, campfires, muzzle flashes and the lava pool.' },
      { group: 'World' },
      { key: 'viewDistance', label: 'View distance', type: 'range', min: 600, max: 3200, step: 100, fmt: (v) => v + ' m', cost: 2, help: 'How far plants, people and objects are drawn. The island itself is always in view.' },
      { key: 'vegetation', label: 'Vegetation density', type: 'range', min: 0.2, max: 1, step: 0.05, fmt: PCT, cost: 3, help: 'How many palms, jungle trees, bushes and rocks are placed across the island. Affects how easily you can hide.' },
      { key: 'grass', label: 'Grass', type: 'toggle', cost: 2, help: 'Wind-animated grass on the dunes and the jungle floor.' },
      { key: 'water', label: 'Water quality', type: 'seg', options: [['low', 'Low'], ['high', 'High']], cost: 2, help: 'High adds sky reflections, depth-tinted lagoon color and shoreline foam.' },
      { group: 'Camera' },
      { key: 'filmGrain', label: 'Film grain', type: 'toggle', cost: 0, help: 'Subtle photographic grain over the image.' },
      { key: 'vignette', label: 'Vignette', type: 'toggle', cost: 0, help: 'Darkens the edges of the frame, like an old lens.' },
    ],
    display: [
      { key: 'fov', label: 'Field of view', type: 'range', min: 60, max: 100, step: 1, fmt: (v) => v + '°', help: 'Wider shows more of the island at once. Narrower feels more cinematic and magnifies distant targets.' },
      { key: 'brightness', label: 'Brightness', type: 'range', min: 0.6, max: 1.6, step: 0.05, fmt: (v) => v.toFixed(2) + '×', help: 'Scene exposure. Raise it if moonless nights are too dark on your display.' },
      ...(DESK ? [
        { key: 'deskFullscreen', label: 'Fullscreen', type: 'toggle', desk: 'fullscreen', help: 'Fills the whole screen. F11 or Alt+Enter also switches between fullscreen and a window.' },
        { key: 'deskVsync', label: 'VSync', type: 'toggle', desk: 'vsync', help: 'Waits for your monitor before showing each frame, which stops tearing. Turn it off to let the frame rate go past your monitor\'s refresh rate, up to the frame rate limit below. Takes effect after a restart.' },
      ] : []),
      DESK && DESK_BOOT && DESK_BOOT.vsync === false
        ? { key: 'maxFps', label: 'Frame rate limit', type: 'seg', options: [[0, 'Unlimited'], [30, '30'], [60, '60'], [120, '120'], [144, '144'], [240, '240'], [360, '360']], help: 'Caps how many frames are drawn each second. VSync is off, so "Unlimited" draws as fast as your graphics card can. A cap a little above your monitor\'s refresh rate keeps the card cooler and quieter.' }
        : { key: 'maxFps', label: 'Frame rate limit', type: 'seg', options: [[0, 'Display'], [30, '30'], [60, '60'], [120, '120'], [144, '144'], [240, '240']], help: DESK ? 'Caps how many frames are drawn each second. "Display" matches your monitor\'s refresh rate. To go past it, turn VSync off and restart.' : 'Caps how many frames are drawn each second. "Display" matches your monitor\'s refresh rate. A browser never draws faster than the display; the desktop build can go higher.' },
      { key: 'showFps', label: 'Show FPS', type: 'toggle', help: 'Shows frames per second and frame time in the top-left corner.' },
    ],
    audio: [
      { key: 'masterVolume', label: 'Master volume', type: 'range', min: 0, max: 1, step: 0.01, fmt: PCT, help: 'Overall loudness of everything.' },
      { key: 'musicVolume', label: 'Music', type: 'range', min: 0, max: 1, step: 0.01, fmt: PCT, help: 'The adaptive score. It shifts with exploration, tension and combat.' },
      { key: 'sfxVolume', label: 'Effects', type: 'range', min: 0, max: 1, step: 0.01, fmt: PCT, help: 'Gunfire, footsteps, tools, impacts and interface sounds.' },
      { key: 'ambienceVolume', label: 'Ambience', type: 'range', min: 0, max: 1, step: 0.01, fmt: PCT, help: 'Surf, wind, rain, jungle insects and birds.' },
      { key: 'voiceVolume', label: 'Voices', type: 'range', min: 0, max: 1, step: 0.01, fmt: PCT, help: 'The pilot, the radio, the smugglers and notes read aloud.' },
      { key: 'narrator', label: 'Narration', type: 'seg', options: [['full', 'Full'], ['story', 'Story only'], ['off', 'Off']], help: 'How often your character speaks while you play. Story only keeps the plane, the parts and the people. Cutscenes and notes are always voiced.' },
      { key: 'subtitles', label: 'Subtitles', type: 'toggle', help: 'Shows dialogue and radio chatter at the bottom of the screen.' },
    ],
    controls: [
      { key: 'mouseSensitivity', label: 'Mouse sensitivity', type: 'range', min: 0.2, max: 3, step: 0.05, fmt: (v) => v.toFixed(2) + '×', help: 'How far the camera turns per unit of mouse movement.' },
      { key: 'invertY', label: 'Invert vertical look', type: 'toggle', help: 'Moving the mouse forward looks down instead of up.' },
      { key: 'toggleCrouch', label: 'Crouch mode', type: 'seg', options: [[false, 'Hold'], [true, 'Toggle']], help: 'Hold C to stay crouched, or press once to switch between standing and crouching.' },
      { group: 'Controller' },
      { key: 'gamepadSensitivity', label: 'Stick look speed', type: 'range', min: 0.3, max: 2.5, step: 0.05, fmt: (v) => v.toFixed(2) + '×', help: 'How fast the right stick turns the camera at full tilt. Small movements stay precise at any setting.' },
      { key: 'gamepadRumble', label: 'Vibration', type: 'toggle', help: 'Controller rumble when you fire, take damage or crash.' },
      { keys: true },
    ],
    gameplay: [
      { key: 'difficulty', label: 'Difficulty', type: 'seg', options: diffOpts, help: (S) => (D.DIFFICULTIES?.[S.difficulty]?.desc || 'How hard the island fights back.') + ' You can change it at any time.' },
      { key: 'hudOpacity', label: 'HUD opacity', type: 'range', min: 0.3, max: 1, step: 0.05, fmt: PCT, help: 'Fade the HUD down for a cleaner, more cinematic view.' },
      { key: 'crosshair', label: 'Crosshair', type: 'toggle', help: 'Shows the aiming reticle in the center of the screen.' },
      { key: 'headBob', label: 'Head bob', type: 'toggle', help: 'Natural camera sway while walking and running. Turn off if it makes you uncomfortable.' },
    ],
  };
}
const SETTING_TABS = [['graphics', 'Graphics'], ['display', 'Display'], ['audio', 'Audio'], ['controls', 'Controls'], ['gameplay', 'Gameplay']];

// --------------------------------------------------------- key list
function keyCaps(keys) {
  if (/^\S( \S)+$/.test(keys)) return keys.split(' ').map((k) => (k === '-' ? '<span class="dash">–</span>' : `<kbd>${esc(k)}</kbd>`)).join('');
  return `<kbd>${esc(keys)}</kbd>`;
}
function keyListHTML(controls) {
  return `<div class="keylist">${(controls || []).map(([k, a]) => `<div class="kl-row"><span class="kl-act">${esc(a)}</span><span class="kl-keys">${keyCaps(k)}</span></div>`).join('')}</div>`;
}
// Controller glyphs (Xbox names; face buttons in their usual colours).
const GP_LABEL = { UP: 'D-pad ▲', DOWN: 'D-pad ▼', LEFT: 'D-pad ◀', RIGHT: 'D-pad ▶', MENU: '≡', VIEW: '⧉', FLY: '✈', LS: 'L', RS: 'R' };
function gpCaps(keys) {
  return keys.split(' ').map((k) => `<kbd class="gp gp-${k.toLowerCase()}">${esc(GP_LABEL[k] || k)}</kbd>`).join('');
}
function gamepadListHTML(controls) {
  return `<div class="keylist">${(controls || []).map(([k, a]) => `<div class="kl-row"><span class="kl-act">${esc(a)}</span><span class="kl-keys">${gpCaps(k)}</span></div>`).join('')}</div>`;
}
// Keyboard and controller versions of a prompt; CSS shows the one in use.
function dual(kb, gp) { return `<span class="ik-kb">${kb}</span><span class="ik-gp">${gp}</span>`; }

// =====================================================================
export function createUI({ root, bus, settings, data } = {}) {
  if (!root) throw new Error('createUI: root element required');
  const D = data || {};
  const ITEMS = D.ITEMS || {};
  const POIS = D.POIS || [];
  const ISLAND = D.ISLAND_NAME || 'Ashfall Island';
  const COORDS = D.ISLAND_COORDS || '17°31′S 150°48′W';
  const REG = D.AIRCRAFT_REG || 'N472SR';
  const TITLE = D.GAME_TITLE || 'STRANDED';
  const BASE = parseCoords(COORDS);
  const PRESET_KEYS = Object.keys((D.QUALITY_PRESETS && D.QUALITY_PRESETS.high) || {});
  const SCHEMA = settingsSchema(D);
  const emit = (t, p) => bus && bus.emit(t, p);
  const snd = (name) => emit('ui:sound', { name });

  let S = Object.assign({}, D.DEFAULT_SETTINGS || {}, settings || {});

  const geo = (x, z) => {
    const lat = BASE.lat - z / 111120;
    const lon = BASE.lon + x / (111120 * Math.cos((BASE.lat * Math.PI) / 180));
    return `${dms(lat, 'N', 'S')}  ${dms(lon, 'E', 'W')}`;
  };

  // ------------------------------------------------------- mount
  if (!document.getElementById('sui-css')) {
    const st = document.createElement('style');
    st.id = 'sui-css';
    st.textContent = css.replace(/(-?\d*\.?\d+)u\b/g, 'calc(var(--u) * $1)');
    document.head.appendChild(st);
  }
  root.classList.add('sui');
  root.innerHTML = template();
  const $ = (sel, el = root) => el.querySelector(sel);
  const $$ = (sel, el = root) => Array.from(el.querySelectorAll(sel));

  const screens = $$('.sui-screen');
  const hud = $('.sui-hud');
  const flEl = $('.sui-flight');
  const invEl = $('.sui-inv');
  const mapEl = $('.sui-map');
  const fadeEl = $('.sui-fade');
  const lbEl = $('.sui-letterbox');
  const cardEl = $('.sui-card');
  const subsEl = $('.sui-subs');
  const skipEl = $('.sui-skip');
  const cfEl = $('.sui-confirm');

  // ------------------------------------------------------- state
  let screen = null;
  let returnTo = 'title';
  let hasSave = false;
  let overlay = null;              // 'inventory' | 'map' | null
  let diffOpen = false;
  let diffSel = S.difficulty || 'castaway';
  let letterboxOn = false;
  let skipArmedAt = 0;
  let skipTimer = 0;
  let confirmResolve = null;
  let objectives = [];
  let clockText = { day: 'DAY 1', time: '06:24' };
  let tipTimer = 0, tipIdx = 0;
  let subTimer = 0;
  let setTab = 'graphics';
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };

  // =====================================================================
  //  TEMPLATE
  // =====================================================================
  function template() {
    const vit = (k, ic, label) => `<div class="vt" data-k="${k}"${k === 'oxygen' ? ' hidden' : ''} title="${label}"><span class="vt-ic">${icon(ic)}</span><span class="vt-bar"><i></i></span><span class="vt-val">100</span></div>`;
    const hotbar = Array.from({ length: 6 }, (_, i) => `<div class="hb is-empty" data-hb="${i}"><span class="hb-k">${i + 1}</span><span class="hb-ic"></span><span class="hb-n"></span><span class="hb-d" hidden><i></i></span></div>`).join('');
    const wm = (cls = '') => `<div class="wordmark ${cls}" data-text="${esc(TITLE)}">${esc(TITLE)}</div>`;
    return `
<div class="sui-layer sui-hud" hidden>
  <div class="hud-dmg"><div class="dmg-low"></div><div class="dmg-vig"></div><div class="dmg-dir"></div><div class="dmg-dir"></div><div class="dmg-dir"></div><div class="dmg-dir"></div></div>
  <div class="hud-fps" hidden></div>
  <div class="hud-compass">
    <div class="cmp-window"><div class="cmp-tape"></div><div class="cmp-markers"></div></div>
    <div class="cmp-center"></div>
    <div class="cmp-readout"><span class="cmp-deg">000°</span><span class="cmp-card">N</span></div>
  </div>
  <div class="hud-boss" hidden><div class="boss-name"></div><div class="boss-bar"><i></i></div></div>
  <div class="hud-banner"></div>
  <div class="hud-obj">
    <div class="obj-clock"><span class="obj-day">DAY 1</span><span class="obj-time">06:24</span></div>
    <div class="obj-list"></div>
  </div>
  <div class="hud-cross">
    <i class="ch ch-dot"></i><i class="ch ch-l"></i><i class="ch ch-r"></i><i class="ch ch-t"></i><i class="ch ch-b"></i>
    <i class="hm"></i>
    <svg class="ring" viewBox="0 0 48 48" hidden><circle class="rg-bg" cx="24" cy="24" r="20"/><circle class="rg-fg" cx="24" cy="24" r="20" stroke-dasharray="125.66" stroke-dashoffset="125.66"/></svg>
  </div>
  <div class="hud-prog-lbl" hidden></div>
  <div class="hud-fish" hidden><div class="fs-top"><span class="fs-key"></span><span class="fs-lbl"></span></div><div class="fs-bar" hidden><i></i><em></em></div><div class="fs-meta"><span class="fs-sub"></span><span class="fs-line"></span></div></div>
  <div class="hud-interact" hidden><kbd class="ik-kb">E</kbd>${gpCaps('X').replace('class="gp', 'class="ik-gp gp')}<span></span></div>
  <div class="hud-notes"></div>
  <div class="hud-vitals">
    <div class="hud-stealth" hidden><span class="st-ic">${icon('eye')}</span><span class="st-txt">Hidden</span><span class="st-bar"><i></i></span></div>
    <div class="hud-heat" hidden>${icon('heat')}<span>Heat</span><span class="ht-bar"><i></i></span></div>
    ${vit('oxygen', 'oxygen', 'Oxygen')}${vit('health', 'health', 'Health')}${vit('stamina', 'stamina', 'Stamina')}${vit('food', 'food', 'Food')}${vit('water', 'water', 'Water')}
  </div>
  <div class="hud-hotbar">${hotbar}</div>
  <div class="hud-weapon" hidden><div class="wp-name"></div><div class="wp-ammo"><b></b><span></span></div></div>${HUD_HTML}
</div>

<div class="sui-layer sui-flight" hidden>
  <div class="fl-hdg"><div class="cmp-window"><div class="cmp-tape"></div></div><div class="fl-box">000</div></div>
  <div class="fl-cap l">AIRSPEED · KT</div><div class="fl-cap r">ALTITUDE · FT</div>
  <div class="fl-tape l" data-tape="spd"><div class="ft-line"></div></div>
  <div class="fl-tape r" data-tape="alt"><div class="ft-line"></div></div>
  <div class="fl-read l"><span class="fr-spd">0</span><small>KT</small></div>
  <div class="fl-read r"><span class="fr-alt">0</span><small>FT</small></div>
  <div class="fl-vs">VS <span class="fr-vs">+0</span> FPM</div>
  <svg class="fl-bore" viewBox="0 0 64 20"><path d="M2 6h18l6 8 6-8 6 8 6-8h18"/></svg>
  <div class="fl-thr"><div class="th-bar"><i></i></div><div class="th-lbl">THR<b class="fr-thr">0%</b></div></div>
  <div class="fl-exit"><div class="fx-lbl">Reef boundary</div><div class="fx-val">— km</div></div>
  <div class="fl-warn" hidden></div>
</div>

<div class="sui-letterbox"><i class="lb-top"></i><i class="lb-bot"></i></div>

<div class="sui-overlay sui-inv" hidden>
  <div class="panel inv" role="dialog" aria-label="Inventory">
    <header>
      <h2>Inventory</h2>
      <div class="foot-keys">${dual('<span>Hover + <kbd>1</kbd>–<kbd>6</kbd> Hotbar</span><span>Double-click Use</span><span><kbd>Tab</kbd> Close</span>', `<span>${gpCaps('A')} Select</span><span>${gpCaps('X')} Use</span><span>${gpCaps('B')} Close</span>`)}</div>
    </header>
    <div class="inv-body">
      <section class="inv-left">
        <div class="inv-lbl"><span>Hotbar</span><span class="inv-cap"></span></div>
        <div class="inv-grid hot"></div>
        <div class="inv-lbl"><span>Pack</span><span></span></div>
        <div class="inv-grid pack"></div>
        <div class="inv-detail is-empty"></div>
      </section>
      <section class="inv-right">
        <div class="inv-lbl"><span>Crafting</span><span class="craft-cap"></span></div>
        <div class="craft-tabs"></div>
        <div class="craft-list"></div>
      </section>
    </div>
  </div>
</div>

<div class="sui-overlay sui-map" hidden>
  <canvas class="map-cv"></canvas>
  <div class="map-cart"><div class="mc-t">${esc(ISLAND)}</div><div class="mc-s">Uncharted</div><div class="mc-c">${esc(COORDS)}<br>Survey grid 200 m · Heights in meters<br>Flight ${esc(REG)} · last known position</div></div>
  <div class="map-rose">${roseSVG()}</div>
  <div class="map-scale"><div class="ms-bar"><i></i><i></i><i></i><i></i></div><div class="ms-lbl"><span>0</span><span class="ms-max">500 m</span></div></div>
  <div class="map-legend">
    <div class="lg">${icon('player')}You</div>
    <div class="lg p">${icon('plane')}Plane</div>
    <div class="lg o">${icon('objective')}Objective</div>
    <div class="lg u">${icon('poi')}Unexplored</div>
    <button class="btn small" data-act="map-center">Center on me</button>
  </div>
  <div class="map-hint">${dual('<span>Scroll Zoom</span><span>Drag Pan</span><span><kbd>M</kbd> Close</span>', `<span>${gpCaps('LS')} Pan</span><span>${gpCaps('LT RT')} Zoom</span><span>${gpCaps('B')} Close</span>`)}<span class="mono map-cur"></span></div>
</div>

${PANEL_HTML}

<section class="sui-screen scr-loading" data-screen="loading" hidden>
  ${wm()}
  <div class="ld-meta">${esc(ISLAND.toUpperCase())} · ${esc(COORDS)}</div>
  <div class="ld-bar"><i></i></div>
  <div class="ld-status"><span class="ld-text">Preparing the island</span><b class="ld-pct">0%</b></div>
  <div class="ld-tip"><span class="eyebrow">Survival tip</span><p></p></div>
</section>

<section class="sui-screen scr-title" data-screen="title" hidden>
  <div class="ttl-head">
    ${wm()}
    <div class="ttl-sub"><span class="rule"></span><b>${esc(COORDS)}</b><span>${esc(ISLAND)}</span><span>A survival story</span></div>
  </div>
  <div class="ttl-body">
    <nav class="menu" data-menu="title"></nav>
    <div class="diff" hidden></div>
  </div>
  <div class="ttl-foot">
    <div class="strip"><span>Flight <b>${esc(REG)}</b></span><span>Last contact <b>23:47</b></span><span>Squawk <b>7700</b></span><span>121.5 MHz</span></div>
    <div class="ttl-hint">${dual('<span>↑↓ Select</span><span>Enter Confirm</span>', `<span>${gpCaps('UP')} Select</span><span>${gpCaps('A')} Confirm</span>`)}<span>${VERSION} · ${BUILD}</span>${VOICE_CREDIT.short ? `<span>${esc(VOICE_CREDIT.short)}</span>` : ''}</div>
  </div>
</section>

<section class="sui-screen scr-frame scr-settings" data-screen="settings" hidden>
  <header>
    <div class="scr-title-txt">Settings<small>Changes apply immediately</small></div>
    <nav class="set-tabs" role="tablist">${SETTING_TABS.map(([k, l]) => `<button class="set-tab" role="tab" data-tab="${k}">${l}</button>`).join('')}</nav>
  </header>
  <div class="set-body">
    <div class="set-list"></div>
    <aside class="panel set-help"></aside>
  </div>
  <footer>
    <button class="btn small" data-act="reset">Reset to defaults</button>
    <div class="foot-keys">${dual('', `<span>${gpCaps('LB RB')} Tabs</span>`)}<span>${dual('<kbd>Esc</kbd>', gpCaps('B'))} Back</span><button class="btn" data-act="back">Back</button></div>
  </footer>
</section>

<section class="sui-screen scr-frame" data-screen="controls" hidden>
  <header><div class="scr-title-txt">Controls<small>Keyboard &amp; mouse</small></div></header>
  <div class="ctl-body">${dual(keyListHTML(D.CONTROLS), gamepadListHTML(D.GAMEPAD_CONTROLS))}</div>
  <footer><span></span><div class="foot-keys"><span>${dual('<kbd>Esc</kbd>', gpCaps('B'))} Back</span><button class="btn" data-act="back">Back</button></div></footer>
</section>

<section class="sui-screen scr-frame" data-screen="credits" hidden>
  <header><div class="scr-title-txt">Credits<small>${esc(TITLE)} · ${VERSION}</small></div></header>
  <div class="cred-body">
    <div class="cred-list">${(D.CREDITS || []).map(([r, n]) => `<div><div class="cr-role">${esc(r)}</div><div class="cr-name">${esc(n)}</div></div>`).join('')}</div>
    <p class="cred-note">${esc(ISLAND)}, the Red Tide and Coral Air Charters flight ${esc(REG)} are fictional. Any resemblance to real islands, gangs or aircraft is coincidental.</p>
  </div>
  <footer><span></span><div class="foot-keys"><span>${dual('<kbd>Esc</kbd>', gpCaps('B'))} Back</span><button class="btn" data-act="back">Back</button></div></footer>
</section>

<section class="sui-screen scr-pause" data-screen="pause" hidden>
  <div class="ps-left">
    <div class="ps-title">Paused</div>
    <div class="ps-sub">${esc(ISLAND)} · ${esc(COORDS)}</div>
    <nav class="menu" data-menu="pause">
      <button class="menu-item is-active" data-act="resume">Resume</button>
      <button class="menu-item" data-act="save">Save game</button>
      <button class="menu-item" data-act="settings">Settings</button>
      <button class="menu-item" data-act="controls">Controls</button>
      <button class="menu-item" data-act="quit">Quit to title</button>
      ${DESK ? '<button class="menu-item" data-act="quit-desktop">Quit to desktop</button>' : ''}
    </nav>
    <div class="ps-saved">Game saved</div>
  </div>
  <aside class="panel ps-log">
    <div class="pl-clock"><span class="eyebrow">Field log</span><span class="mono pl-time">DAY 1 · 06:24</span></div>
    <div class="pl-obj"></div>
    <div class="pl-catch" hidden></div>
  </aside>
</section>

<section class="sui-screen scr-death" data-screen="death" hidden>
  <div>
    <div class="dt-title">You died</div>
    <div class="dt-cause"></div>
    <div class="dt-act"><button class="btn primary" data-act="respawn">Respawn</button></div>
  </div>
</section>

<section class="sui-screen scr-ending" data-screen="ending" hidden>
  <div class="end-main">
    <div class="end-title">You escaped</div>
    <div class="end-sub">${esc(ISLAND)} fades into the haze behind you</div>
    <div class="end-stats"></div>
    <div class="end-act"><button class="btn primary" data-act="end-roll">Roll credits</button><button class="btn" data-act="end-done">Return to title</button></div>
  </div>
  <div class="end-roll" hidden>
    <div class="end-roll-inner"></div>
    <div class="end-final" hidden><span class="eyebrow">Thank you for playing</span><button class="btn primary" data-act="end-done">Return to title</button></div>
  </div>
</section>

<div class="sui-fade"></div>
<div class="sui-card"></div>
<div class="sui-subs"></div>
<div class="sui-skip"></div>
<div class="sui-confirm" hidden></div>`;
  }

  function roseSVG() {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4, r = i % 2 ? 26 : 48;
      const l = a - Math.PI / 8, rr = a + Math.PI / 8;
      pts.push(`<path d="M55 55 L${55 + Math.sin(l) * 9} ${55 - Math.cos(l) * 9} L${55 + Math.sin(a) * r} ${55 - Math.cos(a) * r} Z" fill="${i === 0 ? '#f26b1d' : 'currentColor'}" fill-opacity="${i === 0 ? 1 : i % 2 ? 0.35 : 0.75}"/>`);
      pts.push(`<path d="M55 55 L${55 + Math.sin(rr) * 9} ${55 - Math.cos(rr) * 9} L${55 + Math.sin(a) * r} ${55 - Math.cos(a) * r} Z" fill="${i === 0 ? '#f26b1d' : 'currentColor'}" fill-opacity="${i === 0 ? 0.55 : 0.18}"/>`);
    }
    return `<svg viewBox="0 0 110 110" width="100%" height="100%"><circle cx="55" cy="55" r="40" fill="none" stroke="currentColor" stroke-opacity=".35"/><circle cx="55" cy="55" r="44" fill="none" stroke="currentColor" stroke-opacity=".2" stroke-dasharray="1 3"/>${pts.join('')}<text x="55" y="9" text-anchor="middle" font-family="Barlow Condensed, Arial Narrow, sans-serif" font-weight="700" font-size="11" fill="#f26b1d">N</text></svg>`;
  }

  // =====================================================================
  //  SCREENS
  // =====================================================================
  const SUB_SCREENS = ['settings', 'controls', 'credits'];

  function showScreen(name) {
    if (SUB_SCREENS.includes(name) && !SUB_SCREENS.includes(screen)) {
      returnTo = screen === 'pause' || screen === 'game' ? 'pause' : 'title';
    }
    if (name !== 'title' && diffOpen) closeDiff(false);
    if (name !== 'game' && name !== 'none' && overlay) closeOverlays(false);
    const prev = screen;
    screen = name;
    root.dataset.screen = name;
    for (const el of screens) el.hidden = el.dataset.screen !== name;

    const inGame = name === 'game' || name === 'pause' || (returnTo === 'pause' && SUB_SCREENS.includes(name));
    hud.hidden = !inGame;
    if (inGame) measureCompass();

    clearInterval(tipTimer);
    if (name === 'loading') startTips();
    if (name === 'title') { renderTitleMenu(); focusMenu('title'); }
    if (name === 'pause') { renderPauseLog(); $('.ps-saved').classList.remove('is-on'); setActive($('[data-menu="pause"]'), 0); focusMenu('pause'); }
    if (name === 'settings') renderSettings();
    if (name === 'death') later(() => screen === 'death' && $('[data-act="respawn"]').focus({ preventScroll: true }), 50);
    if (name !== 'none') hideSkip();
    if (name === 'game' || name === 'none') blurInside();
    if (prev === 'ending' && name !== 'ending') resetEnding();
  }

  function goBack() {
    snd('ui_back');
    showScreen(returnTo === 'pause' ? 'pause' : 'title');
  }

  function blurInside() {
    const a = document.activeElement;
    if (a && root.contains(a) && a.blur) a.blur();
  }

  // ------------------------------------------------------- loading
  const ldBar = $('.ld-bar i'), ldPct = $('.ld-pct'), ldText = $('.ld-text'), ldTip = $('.ld-tip p');
  function setLoading(progress, text) {
    const p = clamp01(progress);
    ldBar.style.transform = `scaleX(${p})`;
    ldPct.textContent = Math.round(p * 100) + '%';
    if (text != null) ldText.textContent = text;
  }
  function startTips() {
    const tips = D.LOADING_TIPS || [];
    if (!tips.length) return;
    tipIdx = Math.floor(Math.random() * tips.length);
    ldTip.textContent = tips[tipIdx];
    ldTip.style.opacity = 0.85;
    tipTimer = setInterval(() => {
      ldTip.style.opacity = 0;
      later(() => { tipIdx = (tipIdx + 1) % tips.length; ldTip.textContent = tips[tipIdx]; ldTip.style.opacity = 0.85; }, 420);
    }, 5600);
  }

  // ------------------------------------------------------- title & menus
  const titleMenu = $('[data-menu="title"]');
  const diffEl = $('.diff');
  function renderTitleMenu() {
    const items = [];
    if (hasSave) items.push(['continue', 'Continue', 'Resume from your last save']);
    items.push(['new', 'New game', 'Choose a difficulty'], ['settings', 'Settings'], ['controls', 'Controls'], ['credits', 'Credits']);
    if (DESK) items.push(['quit-desktop', 'Quit to desktop']);
    titleMenu.innerHTML = items.map(([a, l, n]) => `<button class="menu-item" data-act="${a}">${esc(l)}${n ? `<span class="mi-note">${esc(n)}</span>` : ''}</button>`).join('');
    setActive(titleMenu, 0);
  }
  function setActive(menu, idx) {
    const items = $$('.menu-item', menu);
    items.forEach((el, i) => el.classList.toggle('is-active', i === idx));
  }
  function focusMenu(name) {
    later(() => {
      const m = $(`[data-menu="${name}"]`);
      const a = m && ($('.menu-item.is-active', m) || $('.menu-item', m));
      if (a && !m.closest('[hidden]')) a.focus({ preventScroll: true });
    }, 30);
  }
  function moveMenu(menu, dir) {
    const items = $$('.menu-item', menu);
    if (!items.length) return;
    let idx = items.findIndex((el) => el.classList.contains('is-active'));
    idx = (idx + dir + items.length) % items.length;
    setActive(menu, idx);
    items[idx].focus({ preventScroll: true });
    snd('ui_hover');
  }
  function setHasSave(v) {
    hasSave = !!v;
    if (screen === 'title' && !diffOpen) renderTitleMenu();
  }

  // difficulty picker
  function openDiff() {
    diffOpen = true;
    diffSel = S.difficulty && D.DIFFICULTIES?.[S.difficulty] ? S.difficulty : 'castaway';
    const entries = Object.entries(D.DIFFICULTIES || {});
    const maxThreat = Math.max(...entries.map(([, d]) => d.enemyDamage * d.enemyAccuracy), 1);
    const maxDrain = Math.max(...entries.map(([, d]) => d.drain), 1);
    diffEl.innerHTML = `
      <span class="eyebrow">New game · Choose how hard the island fights back</span>
      <div class="diff-cards" role="radiogroup" aria-label="Difficulty">
        ${entries.map(([k, d]) => `
          <button class="diff-card" role="radio" data-diff="${k}" aria-checked="false">
            <span class="dc-tick"></span>
            <span class="dc-name">${esc(d.name)}</span>
            <span class="dc-desc">${esc(d.desc)}</span>
            <span class="dc-stats">
              <span>Needs</span><span class="dc-meter"><i style="width:${Math.round((d.drain / maxDrain) * 100)}%"></i></span>
              <span>Enemies</span><span class="dc-meter"><i style="width:${Math.round(((d.enemyDamage * d.enemyAccuracy) / maxThreat) * 100)}%"></i></span>
            </span>
          </button>`).join('')}
      </div>
      <div class="diff-actions"><button class="btn primary" data-act="begin">Begin</button><button class="btn ghost" data-act="diff-back">Back</button><span class="eyebrow" style="margin:0 0 0 8px">← → choose · Enter begin</span></div>`;
    titleMenu.hidden = true;
    diffEl.hidden = false;
    selectDiff(diffSel, false);
    later(() => $(`.diff-card[data-diff="${diffSel}"]`)?.focus({ preventScroll: true }), 30);
  }
  function selectDiff(k, sound = true) {
    if (!D.DIFFICULTIES?.[k]) return;
    diffSel = k;
    $$('.diff-card', diffEl).forEach((c) => {
      const on = c.dataset.diff === k;
      c.classList.toggle('is-sel', on);
      c.setAttribute('aria-checked', on);
    });
    const b = $('[data-act="begin"]', diffEl);
    if (b) b.textContent = `Begin · ${D.DIFFICULTIES[k].name}`;
    if (sound) snd('ui_hover');
  }
  function closeDiff(sound) {
    diffOpen = false;
    diffEl.hidden = true;
    titleMenu.hidden = false;
    if (sound) { snd('ui_back'); focusMenu('title'); }
  }

  // ------------------------------------------------------- pause log
  function renderPauseLog() {
    $('.pl-time').textContent = `${clockText.day} · ${clockText.time}`;
    const box = $('.pl-obj');
    box.innerHTML = objectives.length
      ? objectives.map((o) => objRowHTML(o)).join('')
      : '<div class="obj-row"><span class="or-label" style="color:var(--dim)">No active objectives</span></div>';
    const cb = $('.pl-catch'), caught = catchLog.filter((x) => x.n > 0);
    cb.hidden = !caught.length;
    if (caught.length) {
      cb.innerHTML = `<div class="pc-head"><span class="eyebrow">Catch log</span><span class="mono">${caught.length}/${catchLog.length} species</span></div>`
        + catchLog.map((x) => (x.n ? `<div class="pc-row"><span class="pc-name">${esc(x.name)}</span><span class="pc-n mono">×${x.n}</span><span class="pc-best mono">${esc(x.bestText)}</span></div>` : '<div class="pc-row is-unknown"><span class="pc-name">Not yet caught</span><span class="pc-n mono">–</span><span class="pc-best mono"></span></div>')).join('');
    }
  }
  let catchLog = [];
  function setCatchLog(list) { catchLog = Array.isArray(list) ? list : []; if (screen === 'pause') renderPauseLog(); }

  // ------------------------------------------------------- confirm
  function confirmDialog({ title, text, ok = 'Confirm', cancel = 'Cancel' }) {
    return new Promise((res) => {
      cfEl.innerHTML = `<div class="panel cf-box" role="alertdialog" aria-modal="true"><h3>${esc(title)}</h3><p>${esc(text)}</p><div class="cf-act"><button class="btn ghost" data-cf="0">${esc(cancel)}</button><button class="btn primary" data-cf="1">${esc(ok)}</button></div></div>`;
      cfEl.hidden = false;
      later(() => $('[data-cf="0"]', cfEl)?.focus({ preventScroll: true }), 20);
      confirmResolve = (v) => {
        cfEl.hidden = true;
        cfEl.innerHTML = '';
        confirmResolve = null;
        res(v);
      };
    });
  }

  // ------------------------------------------------------- actions
  function act(a, el) {
    switch (a) {
      case 'continue': snd('ui_click'); emit('ui:continue'); break;
      case 'new': snd('ui_click'); openDiff(); break;
      case 'begin': snd('ui_click'); emit('ui:newGame', { difficulty: diffSel }); break;
      case 'diff-back': closeDiff(true); break;
      case 'settings': snd('ui_click'); showScreen('settings'); break;
      case 'controls': snd('ui_click'); showScreen('controls'); break;
      case 'credits': snd('ui_click'); showScreen('credits'); break;
      case 'back': goBack(); break;
      case 'resume': snd('ui_click'); emit('ui:resume'); if (screen === 'pause') showScreen('game'); break;
      case 'save': {
        snd('ui_click');
        emit('ui:saveGame');
        const s = $('.ps-saved');
        s.textContent = `Game saved · ${clockText.day} ${clockText.time}`;
        s.classList.add('is-on');
        later(() => s.classList.remove('is-on'), 2600);
        break;
      }
      case 'quit':
        snd('ui_click');
        confirmDialog({ title: 'Quit to title?', text: 'Progress since your last save will be lost. Installed plane parts are kept.', ok: 'Quit', cancel: 'Keep playing' })
          .then((ok) => { if (ok) { snd('ui_click'); emit('ui:quitToTitle'); } else { snd('ui_back'); focusMenu('pause'); } });
        break;
      case 'quit-desktop': {
        snd('ui_click');
        const from = screen;
        const inGame = from === 'pause';
        confirmDialog(inGame
          ? { title: 'Quit to desktop?', text: 'Your game is saved before Stranded closes.', ok: 'Save and quit', cancel: 'Keep playing' }
          : { title: 'Quit Stranded?', text: 'The island will be here when you get back.', ok: 'Quit', cancel: 'Stay' })
          .then((ok) => { if (ok) { snd('ui_click'); emit('ui:desktopQuit'); } else { snd('ui_back'); focusMenu(inGame ? 'pause' : 'title'); } });
        break;
      }
      case 'respawn': snd('ui_click'); emit('ui:respawn'); break;
      case 'reset':
        snd('ui_click');
        S = Object.assign({}, D.DEFAULT_SETTINGS || {});
        applyLocalSettings();
        renderSettings();
        emit('ui:resetSettings');
        emit('ui:settingsChanged', { settings: { ...S } });
        break;
      case 'end-roll': snd('ui_click'); startRoll(); break;
      case 'end-done': snd('ui_click'); emit('ui:endingDone'); break;
      case 'inv-use': if (invSel >= 0) { snd('ui_click'); emit('ui:useSlot', { slot: invSel }); } break;
      case 'inv-drop': if (invSel >= 0) { snd('ui_click'); emit('ui:dropSlot', { slot: invSel }); } break;
      case 'craft': { const id = el?.dataset.recipe; if (id) { snd('ui_click'); emit('ui:craft', { recipeId: id, times: +(el.dataset.n || 1) }); } break; }
      case 'craft-tab': craftGroup = el.dataset.g; snd('ui_click'); craftList.scrollTop = 0; renderCrafting(); break;
      case 'craft-ready': craftReady = !craftReady; snd('ui_click'); craftList.scrollTop = 0; renderCrafting(); break;
      case 'open-levels': snd('ui_click'); emit('ui:openLevels', { tab: 'prints' }); break;
      case 'map-center': if (mapModel?.player) { view.cx = mapModel.player.x; view.cz = mapModel.player.z; scheduleMap(); snd('ui_click'); } break;
    }
  }

  // ------------------------------------------------------- delegated pointer/click
  let lastHoverEl = null, lastHoverT = 0;
  function onClick(e) {
    const cf = e.target.closest('[data-cf]');
    if (cf && confirmResolve) { confirmResolve(cf.dataset.cf === '1'); return; }
    const tab = e.target.closest('.set-tab');
    if (tab) { snd('ui_click'); setTab = tab.dataset.tab; renderSettings(); return; }
    const card = e.target.closest('.diff-card');
    if (card) { selectDiff(card.dataset.diff); if (e.detail >= 2) act('begin'); return; }
    const tg = e.target.closest('.tgl[data-key]');
    if (tg) {
      snd('ui_click');
      const it = findSchema(tg.dataset.key);
      if (it?.desk) deskToggle(it); else setSetting(tg.dataset.key, !S[tg.dataset.key]);
      return;
    }
    const segBtn = e.target.closest('.seg button');
    if (segBtn && !segBtn.disabled) {
      const key = segBtn.closest('[data-key]')?.dataset.key;
      const item = findSchema(key);
      if (item) {
        const opt = item.options.find(([v]) => String(v) === segBtn.dataset.val);
        if (opt) { snd('ui_click'); setSetting(key, opt[0]); }
      }
      return;
    }
    const a = e.target.closest('[data-act]');
    if (a && !a.disabled) act(a.dataset.act, a);
  }
  function onOver(e) {
    const mi = e.target.closest('.menu-item');
    if (mi) {
      const menu = mi.closest('.menu');
      const items = $$('.menu-item', menu);
      const idx = items.indexOf(mi);
      if (!mi.classList.contains('is-active')) setActive(menu, idx);
    }
    const row = e.target.closest('.set-row');
    if (row) showHelp(row.dataset.key);
    const h = e.target.closest('.menu-item, .btn, .set-tab, .diff-card, .seg button, .tgl');
    if (h && h !== lastHoverEl && !h.disabled) {
      const now = performance.now();
      if (now - lastHoverT > 45) snd('ui_hover');
      lastHoverT = now;
    }
    lastHoverEl = h;
    const sl = e.target.closest('.sl');
    hoverSlot = sl ? +sl.dataset.slot : -1;
  }
  function onFocusIn(e) {
    const row = e.target.closest?.('.set-row');
    if (row) showHelp(row.dataset.key);
    const mi = e.target.closest?.('.menu-item');
    if (mi) { const menu = mi.closest('.menu'); setActive(menu, $$('.menu-item', menu).indexOf(mi)); }
  }
  root.addEventListener('click', onClick);
  // HUD hotbar slots are clickable whenever the pointer is free (no pointer lock)
  root.addEventListener('pointerdown', (e) => {
    const hb = e.target.closest && e.target.closest('.hb');
    if (!hb || e.button !== 0) return;
    e.stopPropagation();
    emit('ui:selectHotbar', { slot: +hb.dataset.hb });
    snd('ui_click');
  });
  root.addEventListener('pointerover', onOver);
  root.addEventListener('focusin', onFocusIn);

  // ------------------------------------------------------- keyboard
  function onKey(e) {
    const k = e.key, code = e.code;
    const nav = k.startsWith('Arrow');
    const consume = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.repeat && !nav) {
      if (overlay || ['title', 'pause', 'settings', 'controls', 'credits', 'death', 'ending'].includes(screen)) { if (k === 'Tab' || k === 'Escape') consume(); }
      return;
    }
    if (confirmResolve) {
      if (k === 'Escape') { consume(); snd('ui_back'); confirmResolve(false); }
      else if (k === 'Tab') { /* allow focus cycling between the two buttons */ }
      return;
    }
    if (overlay === 'inventory') {
      if (k === 'Escape' || k === 'Tab' || code === 'KeyI') { consume(); closeOverlays(true); return; }
      const m = /^Digit([1-6])$/.exec(code);
      if (m && hoverSlot >= 0) { consume(); moveSlot(hoverSlot, +m[1] - 1); return; }
      return;
    }
    if (overlay === 'map') {
      if (k === 'Escape' || code === 'KeyM') { consume(); closeOverlays(true); }
      return;
    }
    if (overlay === 'panel') {
      if (e.target?.dataset?.x === 'name' && k !== 'Escape') return;
      if (k === 'Escape' || k === 'Tab' || code === 'KeyG' || (code === 'KeyK' && surv.kind === 'levels')) { consume(); closeOverlays(true); }
      return;
    }
    switch (screen) {
      case 'title':
        if (diffOpen) {
          if (k === 'Escape' || k === 'Backspace') { consume(); closeDiff(true); }
          else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
            consume();
            const keys = Object.keys(D.DIFFICULTIES || {});
            const i = keys.indexOf(diffSel);
            const n = keys[(i + (k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 1) + keys.length) % keys.length];
            selectDiff(n);
            $(`.diff-card[data-diff="${n}"]`)?.focus({ preventScroll: true });
          } else if (k === 'Enter') {
            const a = document.activeElement;
            if (a && a.matches && a.matches('[data-act]')) return; // native click
            consume(); act('begin');
          }
        } else if (k === 'ArrowUp' || k === 'ArrowDown') { consume(); moveMenu(titleMenu, k === 'ArrowUp' ? -1 : 1); }
        else if (k === 'Enter') {
          const a = document.activeElement;
          if (a && root.contains(a) && a.tagName === 'BUTTON') return;
          consume(); $('.menu-item.is-active', titleMenu)?.click();
        }
        break;
      case 'pause': {
        const menu = $('[data-menu="pause"]');
        if (k === 'Escape') { consume(); act('resume'); }
        else if (k === 'ArrowUp' || k === 'ArrowDown') { consume(); moveMenu(menu, k === 'ArrowUp' ? -1 : 1); }
        else if (k === 'Enter') {
          const a = document.activeElement;
          if (a && root.contains(a) && a.tagName === 'BUTTON') return;
          consume(); $('.menu-item.is-active', menu)?.click();
        }
        break;
      }
      case 'settings': case 'controls': case 'credits':
        if (k === 'Escape' || (k === 'Backspace' && document.activeElement?.tagName !== 'INPUT')) { consume(); goBack(); }
        else if (screen === 'settings' && (k === 'q' || k === 'e' || k === 'Q' || k === 'E' || k === 'PageUp' || k === 'PageDown')) {
          consume();
          const i = SETTING_TABS.findIndex(([t]) => t === setTab);
          const dir = k === 'q' || k === 'Q' || k === 'PageUp' ? -1 : 1;
          setTab = SETTING_TABS[(i + dir + SETTING_TABS.length) % SETTING_TABS.length][0];
          snd('ui_hover');
          renderSettings();
        }
        break;
      case 'death':
        if (k === 'Enter') { const a = document.activeElement; if (a && root.contains(a) && a.tagName === 'BUTTON') return; consume(); act('respawn'); }
        break;
      case 'ending':
        if (k === 'Escape' && rolling) { consume(); finishRoll(); }
        break;
      case 'none':
        if (letterboxOn && (k === 'Escape' || k === ' ' || k === 'Enter')) {
          consume();
          const now = performance.now();
          if (skipArmedAt && now - skipArmedAt < 3000) { hideSkip(); emit('ui:skipCutscene'); }
          else { skipArmedAt = now; showSkip(); }
        }
        break;
    }
  }
  window.addEventListener('keydown', onKey, true);

  function showSkip() {
    skipEl.innerHTML = `<div class="sk-box">${dual('<kbd>Esc</kbd>', gpCaps('A'))} Press again to skip</div>`;
    clearTimeout(skipTimer);
    skipTimer = setTimeout(hideSkip, 3000);
  }
  function hideSkip() { skipArmedAt = 0; skipEl.innerHTML = ''; clearTimeout(skipTimer); }

  // =====================================================================
  //  SETTINGS
  // =====================================================================
  const setList = $('.set-list'), setHelp = $('.set-help');
  function findSchema(key) {
    for (const tab of Object.values(SCHEMA)) for (const it of tab) if (it.key === key) return it;
    return null;
  }
  // Desktop-only options live in the shell's config, not in the game settings.
  function deskValue(it) {
    try { return !!DESK.config()?.[it.desk]; } catch { return false; }
  }
  async function deskToggle(it) {
    const next = !deskValue(it);
    if (it.desk === 'fullscreen') { await DESK.setFullscreen(next); syncControls(); return; }
    if (it.desk === 'vsync') {
      await DESK.setVsync(next);
      syncControls();
      if (next === DESK_BOOT?.vsync) return; // back to what is running now
      const ok = await confirmDialog({ title: 'Restart to apply VSync?', text: `VSync ${next ? 'on' : 'off'} takes effect when Stranded restarts. A game in progress is saved first.`, ok: 'Restart now', cancel: 'Later' });
      if (ok) { snd('ui_click'); emit('ui:desktopRestart'); }
      else { snd('ui_back'); later(() => $(`#set-${it.key}`)?.focus({ preventScroll: true }), 30); }
    }
  }
  function renderSettings() {
    $$('.set-tab').forEach((t) => { const on = t.dataset.tab === setTab; t.classList.toggle('is-on', on); t.setAttribute('aria-selected', on); });
    const rows = SCHEMA[setTab] || [];
    setList.innerHTML = rows.map((it) => {
      if (it.group) return `<div class="set-group">${esc(it.group)}</div>`;
      if (it.keys) return `<div class="set-group">${dual('Key bindings', 'Controller layout')}</div><div class="set-keys">${dual(keyListHTML(D.CONTROLS), gamepadListHTML(D.GAMEPAD_CONTROLS))}</div>`;
      return `<div class="set-row" data-key="${it.key}"><div class="sr-label">${esc(it.label)}</div><div class="sr-ctrl">${controlHTML(it)}</div></div>`;
    }).join('');
    syncControls();
    const first = rows.find((r) => r.key);
    showHelp(first && first.key);
  }
  function controlHTML(it) {
    const id = `set-${it.key}`;
    if (it.type === 'range') return `<div class="rng"><input type="range" id="${id}" min="${it.min}" max="${it.max}" step="${it.step}" aria-label="${esc(it.label)}"><output for="${id}"></output></div>`;
    if (it.type === 'toggle') return `<button class="tgl" id="${id}" role="switch" data-key="${it.key}" aria-checked="false" aria-label="${esc(it.label)}"><span class="tg-txt">Off</span><span class="tg-track"></span></button>`;
    if (it.type === 'seg') return `<div class="seg" role="radiogroup" aria-label="${esc(it.label)}">${it.options.map(([v, l]) => `<button role="radio" data-val="${esc(String(v))}">${esc(l)}</button>`).join('')}</div>`;
    return '';
  }
  function syncControls() {
    for (const row of $$('.set-row', setList)) {
      const it = findSchema(row.dataset.key);
      if (!it) continue;
      const v = it.desk ? deskValue(it) : S[it.key];
      if (it.type === 'range') {
        const inp = $('input', row), out = $('output', row);
        if (document.activeElement !== inp || +inp.value !== +v) inp.value = v;
        const p = ((+v - it.min) / (it.max - it.min)) * 100;
        inp.style.setProperty('--p', p + '%');
        out.textContent = it.fmt ? it.fmt(+v) : v;
      } else if (it.type === 'toggle') {
        const b = $('.tgl', row);
        b.setAttribute('aria-checked', !!v);
        $('.tg-txt', b).textContent = v ? 'On' : 'Off';
      } else if (it.type === 'seg') {
        for (const b of $$('.seg button', row)) {
          const on = b.dataset.val === String(v);
          b.classList.toggle('is-on', on);
          b.setAttribute('aria-checked', on);
          if (it.key === 'quality') b.disabled = b.dataset.val === 'custom' && !on;
        }
      }
      const dis = it.dependsOn && !S[it.dependsOn];
      row.classList.toggle('is-dis', !!dis);
      $$('button, input', row).forEach((c) => { if (it.key !== 'quality') c.disabled = !!dis; });
    }
  }
  function showHelp(key) {
    const it = key && findSchema(key);
    if (!it) { setHelp.innerHTML = ''; return; }
    const help = typeof it.help === 'function' ? it.help(S) : it.help || '';
    const tab = SETTING_TABS.find(([t]) => t === setTab)?.[1] || '';
    let cost = '';
    if (it.cost != null) {
      const lbl = ['None', 'Low', 'Medium', 'High'][it.cost];
      cost = `<div class="sh-cost">Performance cost <span>${[1, 2, 3].map((n) => `<i class="${n <= it.cost ? 'on' : ''}"></i>`).join(' ')}</span> ${lbl}</div>`;
    }
    setHelp.innerHTML = `<span class="eyebrow">${esc(tab)}</span><div class="sh-name">${esc(it.label)}</div><p>${esc(help)}</p>${cost}`;
  }
  let emitQueued = false;
  function emitSettings() {
    if (emitQueued) return;
    emitQueued = true;
    requestAnimationFrame(() => { emitQueued = false; emit('ui:settingsChanged', { settings: { ...S } }); });
    // rAF may be throttled in background tabs; guarantee delivery.
    later(() => { if (emitQueued) { emitQueued = false; emit('ui:settingsChanged', { settings: { ...S } }); } }, 120);
  }
  function setSetting(key, val) {
    S[key] = val;
    if (key === 'quality' && D.QUALITY_PRESETS?.[val]) Object.assign(S, D.QUALITY_PRESETS[val]);
    else if (PRESET_KEYS.includes(key)) S.quality = 'custom';
    applyLocalSettings();
    syncControls();
    if (key === 'difficulty') showHelp('difficulty');
    emitSettings();
  }
  setList.addEventListener('input', (e) => {
    const row = e.target.closest('.set-row');
    const it = row && findSchema(row.dataset.key);
    if (!it || it.type !== 'range') return;
    setSetting(it.key, +e.target.value);
  });
  function setSettings(s) {
    S = Object.assign({}, D.DEFAULT_SETTINGS || {}, s || {});
    applyLocalSettings();
    if (screen === 'settings') syncControls();
  }
  function applyLocalSettings() {
    hud.style.opacity = clamp(+S.hudOpacity || 1, 0.1, 1);
    fpsEl.hidden = !S.showFps;
    last.cross = null;
    if (S.subtitles === false) subsEl.innerHTML = '';
  }

  // =====================================================================
  //  HUD
  // =====================================================================
  const fpsEl = $('.hud-fps');
  const cmpEl = $('.hud-compass'), cmpWin = $('.cmp-window', cmpEl), cmpTape = $('.cmp-tape', cmpEl), cmpMk = $('.cmp-markers', cmpEl);
  const cmpDeg = $('.cmp-deg'), cmpCard = $('.cmp-card');
  const vitals = {};
  for (const el of $$('.vt')) vitals[el.dataset.k] = { el, fill: $('.vt-bar i', el), val: $('.vt-val', el) };
  const notesEl = $('.hud-notes'), bannerEl = $('.hud-banner');
  const objList = $('.obj-list'), objDay = $('.obj-day'), objTime = $('.obj-time');
  const cross = $('.hud-cross'), hm = $('.hm', cross), ring = $('.ring', cross), ringFg = $('.rg-fg', cross);
  const progLbl = $('.hud-prog-lbl'), interEl = $('.hud-interact'), interKey = $('kbd.ik-kb', interEl), interTxt = $('span', interEl);
  const heatEl = $('.hud-heat'), heatBar = $('.ht-bar i', heatEl);
  const stealthEl = $('.hud-stealth'), stBar = $('.st-bar i', stealthEl), stTxt = $('.st-txt', stealthEl), stIc = $('.st-ic', stealthEl);
  const hbSlots = $$('.hb').map((el) => ({ el, ic: $('.hb-ic', el), n: $('.hb-n', el), d: $('.hb-d', el), di: $('.hb-d i', el), sig: '' }));
  const wpEl = $('.hud-weapon'), wpName = $('.wp-name', wpEl), wpAmmo = $('.wp-ammo', wpEl), wpMag = $('.wp-ammo b', wpEl), wpRes = $('.wp-ammo span', wpEl);
  const bossEl = $('.hud-boss'), bossName = $('.boss-name', bossEl), bossBar = $('.boss-bar i', bossEl);
  const fishEl = $('.hud-fish'), fishKey = $('.fs-key', fishEl), fishLbl = $('.fs-lbl', fishEl), fishBarEl = $('.fs-bar', fishEl), fishBar = $('.fs-bar i', fishEl), fishSub = $('.fs-sub', fishEl), fishLine = $('.fs-line', fishEl);
  const FISH_KEYS = { cast: ['<kbd>Hold LMB</kbd>', gpCaps('RT')], strike: ['<kbd>LMB</kbd>', gpCaps('RT')], reel: ['<kbd>Hold LMB</kbd>', gpCaps('RT')], place: ['<kbd>LMB</kbd>', gpCaps('RT')] };
  const dmgVig = $('.dmg-vig'), dmgLow = $('.dmg-low'), dmgDirs = $$('.dmg-dir');
  const last = {};
  const RING_C = 2 * Math.PI * 20;

  // compass tape (shared builder with flight HUD)
  function buildTape(tape, labelEvery = 15) {
    let html = '';
    for (let d = -180; d <= 540; d += 5) {
      const w = wrap360(d);
      html += `<i class="cmp-tick${d % 15 === 0 ? ' t15' : ''}" style="left:calc(var(--ppd) * ${d + 180})"></i>`;
      if (d % 45 === 0) {
        const c = card8(w);
        html += `<span class="cmp-lbl ${c.length === 1 ? 'card' : 'inter'}${w === 0 ? ' n' : ''}" style="left:calc(var(--ppd) * ${d + 180})">${c}</span>`;
      } else if (d % labelEvery === 0) {
        html += `<span class="cmp-lbl" style="left:calc(var(--ppd) * ${d + 180})">${w}</span>`;
      }
    }
    tape.innerHTML = html;
  }
  buildTape(cmpTape, 15);
  let cmpW = 0, cmpPpd = 0;
  function measureCompass() {
    const w = cmpWin.clientWidth;
    if (!w || w === cmpW) return;
    cmpW = w; cmpPpd = w / COMPASS_FOV;
    cmpEl.style.setProperty('--ppd', cmpPpd + 'px');
    last.hdg = null;
    for (const o of mkPool.values()) o.x = -1;
  }

  function setVital(k, v) {
    const o = vitals[k];
    if (!o || v == null) return;
    v = clamp(+v, 0, 100);
    const r = Math.round(v * 2) / 2;
    if (last['v_' + k] === r) return;
    last['v_' + k] = r;
    o.fill.style.transform = `scaleX(${v / 100})`;
    o.val.textContent = Math.round(v);
    o.el.classList.toggle('is-crit', v < (k === 'stamina' ? 15 : k === 'oxygen' ? 30 : 25));
  }

  function setHeading(h) {
    if (!cmpW) measureCompass();
    if (!cmpW) return;
    const deg = wrap360(h * DEG);
    if (last.hdg != null && Math.abs(deg - last.hdg) < 0.04) return;
    last.hdg = deg;
    cmpTape.style.transform = `translate3d(${(cmpW / 2 - (deg + 180) * cmpPpd).toFixed(2)}px,0,0)`;
    const r = Math.round(deg) % 360;
    if (r !== last.hdgR) {
      last.hdgR = r;
      cmpDeg.textContent = String(r).padStart(3, '0') + '°';
      cmpCard.textContent = card8(r);
    }
  }

  const mkPool = new Map();
  const MK_ICON = { objective: 'objective', plane: 'plane', enemy: 'enemy', poi: 'poi', tame: 'paw', bed: 'b_bed' };
  function setMarkers(list, heading) {
    const seen = new Set();
    if (list && cmpW && S.difficulty !== 'hardcore') {
      const hdgDeg = wrap360((heading || 0) * DEG);
      const lim = COMPASS_FOV / 2 - 9;
      for (const m of list) {
        if (m == null || m.id == null) continue;
        let o = mkPool.get(m.id);
        if (!o) {
          const el = document.createElement('div');
          el.className = 'cmp-mk';
          el.innerHTML = `<span class="mk-ic"></span><span class="mk-d"></span>`;
          cmpMk.appendChild(el);
          o = { el, ic: el.firstChild, d: el.lastChild, kind: null, x: -1, dist: null, edge: false };
          mkPool.set(m.id, o);
        }
        const kind = MK_ICON[m.kind] ? m.kind : 'poi';
        if (o.kind !== kind) { o.kind = kind; o.el.dataset.kind = kind; o.ic.innerHTML = icon(MK_ICON[kind]); }
        let rel = wrap180(wrap360((m.bearing || 0) * DEG) - hdgDeg);
        let edge = false;
        if (Math.abs(rel) > lim) {
          if (kind === 'objective' || kind === 'plane') { rel = Math.sign(rel) * lim; edge = true; }
          else continue;
        }
        seen.add(m.id);
        const px = cmpW / 2 + rel * cmpPpd;
        if (Math.abs(px - o.x) > 0.25) { o.el.style.transform = `translate3d(${px.toFixed(1)}px,0,0)`; o.x = px; }
        if (o.el.hidden) o.el.hidden = false;
        if (edge !== o.edge) { o.edge = edge; o.el.classList.toggle('is-edge', edge); }
        const ds = fmtDist(m.distance);
        if (ds !== o.dist) { o.dist = ds; o.d.textContent = ds; }
      }
    }
    for (const [id, o] of mkPool) if (!seen.has(id) && !o.el.hidden) o.el.hidden = true;
  }

  const WEAPON_BY_NAME = {};
  for (const it of Object.values(ITEMS)) if (it.equip) WEAPON_BY_NAME[it.name] = it;

  // levels, animals, chests (survival.js)
  const surv = createSurvivalUI({ root, emit, snd, ITEMS });
  function openPanel(kind, model, opts) {
    if (overlay === 'inventory') { invEl.hidden = true; endDrag(); }
    if (overlay === 'map') mapEl.hidden = true;
    overlay = 'panel';
    root.dataset.overlay = overlay;
    surv.open(kind, model, opts);
  }

  function updateHUD(s) {
    if (!s) return;
    surv.hud(s);
    // vitals
    setVital('health', s.health); setVital('stamina', s.stamina); setVital('food', s.food); setVital('water', s.water);
    const uw = !!s.underwater;
    if (uw !== last.uw) { last.uw = uw; vitals.oxygen.el.hidden = !uw; notesEl.classList.toggle('has-o2', uw); }
    if (uw) setVital('oxygen', s.oxygen);

    // heat
    const heat = clamp01(s.heat);
    const hr = Math.round(heat * 50) / 50;
    if (hr !== last.heat) {
      last.heat = hr;
      heatEl.hidden = hr <= 0;
      heatBar.style.transform = `scaleX(${hr})`;
      heatEl.classList.toggle('is-hot', hr > 0.6);
    }

    // stealth
    if (s.stealth == null) { if (!stealthEl.hidden) { stealthEl.hidden = true; last.st = null; } }
    else {
      const v = clamp01(s.stealth), r = Math.round(v * 40) / 40;
      if (r !== last.st) {
        last.st = r;
        stealthEl.hidden = false;
        stBar.style.transform = `scaleX(${Math.max(0.03, v)})`;
        const band = v < 0.3 ? 0 : v < 0.65 ? 1 : 2;
        if (band !== last.stBand) {
          last.stBand = band;
          stTxt.textContent = ['Hidden', 'Visible', 'Exposed'][band];
          stealthEl.style.setProperty('--sc', ['var(--teal)', 'var(--bone)', '#ff7a5c'][band]);
          stIc.innerHTML = icon(band === 0 ? 'eye_off' : 'eye');
        }
      }
    }

    // compass
    if (s.heading != null) setHeading(s.heading);
    setMarkers(s.markers, s.heading);

    // clock
    if (s.clock) {
      const key = `${s.clock.day}|${s.clock.hours}|${s.clock.minutes}`;
      if (key !== last.clock) {
        last.clock = key;
        clockText = { day: `DAY ${s.clock.day ?? 1}`, time: `${pad2(Math.floor(s.clock.hours ?? 0))}:${pad2(Math.floor(s.clock.minutes ?? 0))}` };
        objDay.textContent = clockText.day + ' ·';
        objTime.textContent = clockText.time;
      }
    }

    // hotbar
    if (s.hotbar) {
      for (let i = 0; i < 6; i++) {
        const sl = s.hotbar[i];
        const o = hbSlots[i];
        const dur = sl && sl.durability != null ? Math.round(clamp01(sl.durability) * 50) / 50 : null;
        const sig = sl ? `${sl.id}|${sl.count}|${dur}` : '';
        if (sig === o.sig) continue;
        o.sig = sig;
        o.el.classList.toggle('is-empty', !sl);
        o.ic.innerHTML = sl ? itemIcon(ITEMS, sl.id) : '';
        o.n.textContent = sl && sl.count > 1 ? sl.count : '';
        o.el.classList.toggle('has-n', !!(sl && sl.count > 1));
        o.d.hidden = dur == null;
        if (dur != null) { o.di.style.transform = `scaleX(${dur})`; o.d.classList.toggle('low', dur < 0.2); }
      }
    }
    const as = s.activeSlot ?? -1;
    if (as !== last.active) {
      last.active = as;
      hbSlots.forEach((o, i) => o.el.classList.toggle('is-on', i === as));
    }

    // weapon & ammo
    const wn = s.weaponName || '';
    const ammoSig = s.ammo ? `${s.ammo.mag}|${s.ammo.reserve}` : '';
    if (wn !== last.wn || ammoSig !== last.ammo) {
      last.wn = wn; last.ammo = ammoSig;
      wpEl.hidden = !wn && !s.ammo;
      wpName.textContent = wn;
      wpAmmo.hidden = !s.ammo;
      if (s.ammo) {
        wpMag.textContent = s.ammo.mag;
        wpRes.textContent = '/ ' + s.ammo.reserve;
        const magSize = WEAPON_BY_NAME[wn]?.mag || 10;
        wpAmmo.classList.toggle('is-empty', s.ammo.mag <= 0);
        wpAmmo.classList.toggle('is-low', s.ammo.mag > 0 && s.ammo.mag <= Math.max(2, Math.ceil(magSize * 0.25)));
      }
    }

    // crosshair
    const ch = s.crosshair || 'default';
    const chKey = ch + '|' + (S.crosshair !== false);
    if (chKey !== last.cross) {
      if (ch === 'hit' && !String(last.cross).startsWith('hit')) { hm.classList.remove('is-on'); void hm.offsetWidth; hm.classList.add('is-on'); }
      last.cross = chKey;
      cross.classList.toggle('is-aim', ch === 'aim');
      cross.classList.toggle('is-off', ch === 'none' || S.crosshair === false);
    }

    // progress
    const pr = s.progress;
    const prSig = pr ? `${pr.label}|${Math.round(clamp01(pr.value) * 200)}` : '';
    if (prSig !== last.prog) {
      last.prog = prSig;
      ring.toggleAttribute('hidden', !pr);
      progLbl.hidden = !pr || !pr.label;
      interEl.classList.toggle('has-prog', !!pr);
      if (pr) {
        ringFg.style.strokeDashoffset = (RING_C * (1 - clamp01(pr.value))).toFixed(2);
        progLbl.textContent = pr.label || '';
      }
    }

    // interact
    const it = s.interact;
    const itSig = it ? `${it.key || 'E'}|${it.text}` : '';
    if (itSig !== last.inter) {
      last.inter = itSig;
      interEl.hidden = !it;
      if (it) { interKey.textContent = it.key || 'E'; interTxt.textContent = it.text || ''; }
    }

    // fps
    if (S.showFps && s.fps != null) {
      const now = performance.now();
      if (!last.fpsT || now - last.fpsT > 250) {
        last.fpsT = now;
        const f = Math.round(s.fps), p = s.perf;
        let txt = `${f} FPS · ${(1000 / Math.max(1, s.fps)).toFixed(1)} ms`;
        if (p) {
          txt += ` · CPU ${p.cpu.toFixed(1)}`;
          if (p.gpu > 0) txt += ` · GPU ${p.gpu.toFixed(1)}`;
          if (p.w) txt += ` · ${p.w}×${p.h} (${Math.round(p.scale * 100)}%)`;
        }
        if (txt !== last.fps) { last.fps = txt; fpsEl.textContent = txt; }
      }
    }

    // fishing
    const fs = s.fishing;
    const fSig = fs ? `${fs.label}|${fs.sub || ''}|${fs.prompt || ''}|${fs.line == null ? '' : Math.round(fs.line)}|${fs.urgent ? 1 : 0}|${fs.tension == null ? '' : 1}` : '';
    if (fSig !== last.fish) {
      last.fish = fSig;
      fishEl.hidden = !fs;
      if (fs) {
        fishLbl.textContent = fs.label || '';
        const k = FISH_KEYS[fs.prompt];
        fishKey.innerHTML = k ? dual(k[0], k[1]) : '';
        fishKey.hidden = !k;
        fishSub.textContent = fs.sub || '';
        fishLine.textContent = fs.line == null ? '' : `Line ${Math.round(fs.line)} m`;
        fishEl.classList.toggle('is-urgent', !!fs.urgent);
        fishBarEl.hidden = fs.tension == null;
      }
    }
    if (fs && fs.tension != null) {
      const t = Math.round(clamp01(fs.tension / 1.1) * 100) / 100;
      if (t !== last.fishT) { last.fishT = t; fishBar.style.transform = `scaleX(${t})`; fishBarEl.dataset.zone = t > 0.82 ? 'red' : t > 0.6 ? 'warn' : 'ok'; }
    }

    // boss
    const b = s.bossBar;
    const bSig = b ? `${b.name}|${Math.round(clamp01(b.value) * 200)}` : '';
    if (bSig !== last.boss) {
      last.boss = bSig;
      bossEl.hidden = !b;
      if (b) { bossName.textContent = b.name || ''; bossBar.style.transform = `scaleX(${clamp01(b.value)})`; }
    }

    // low-health heartbeat vignette
    const hp = s.health == null ? 100 : +s.health;
    const lv = hp < 30 ? Math.round(((1 - hp / 30) * 0.8 + 0.2) * 20) / 20 : 0;
    if (lv !== last.lv) {
      last.lv = lv;
      dmgLow.classList.toggle('is-on', lv > 0);
      dmgLow.style.setProperty('--lv', lv);
    }
  }

  // ------------------------------------------------------- notifications
  function resolveIcon(ic, kind) {
    if (ic && ITEMS[ic]) return itemIcon(ITEMS, ic);
    if (ic) {
      const entry = Object.entries(ITEMS).find(([, v]) => v.icon === ic);
      if (entry) return itemIcon(ITEMS, entry[0]);
      return icon(ic);
    }
    return icon(kind === 'warn' ? 'warn' : kind === 'item' ? 'hand' : 'info');
  }
  function noteText(text) {
    const m = /^([+\-−]\s?\d+)\s+(.+)$/.exec(text);
    return m ? `<b>${esc(m[1].replace(/\s/g, ''))}</b>${esc(m[2])}` : esc(text);
  }
  function notify(text, kind = 'info', ic = null) {
    text = String(text ?? '');
    if (kind === 'discovery' || kind === 'objective' || kind === 'catch') return queueBanner(text, kind);
    // merge "+N Name" item pickups
    if (kind === 'item') {
      const m = /^\+\s?(\d+)\s+(.+)$/.exec(text);
      if (m) {
        const existing = $$('.nt', notesEl).find((n) => n.dataset.name === m[2] && !n.classList.contains('out'));
        if (existing) {
          const total = +existing.dataset.count + +m[1];
          existing.dataset.count = total;
          $('.nt-txt', existing).innerHTML = noteText(`+${total} ${m[2]}`);
          existing.classList.remove('bump'); void existing.offsetWidth; existing.classList.add('bump');
          clearTimeout(existing._t);
          existing._t = setTimeout(() => dismissNote(existing), 4200);
          return;
        }
      }
    }
    const el = document.createElement('div');
    el.className = 'nt';
    el.dataset.kind = kind;
    const m = /^\+\s?(\d+)\s+(.+)$/.exec(text);
    if (m) { el.dataset.name = m[2]; el.dataset.count = m[1]; }
    el.innerHTML = `<span class="nt-ic">${resolveIcon(ic, kind)}</span><span class="nt-txt">${noteText(text)}</span>`;
    notesEl.prepend(el);
    const all = $$('.nt', notesEl);
    for (let i = MAX_NOTES; i < all.length; i++) all[i].remove();
    el._t = setTimeout(() => dismissNote(el), kind === 'warn' ? 5200 : 4200);
  }
  function dismissNote(el) {
    if (!el.isConnected) return;
    el.classList.add('out');
    setTimeout(() => el.remove(), 460);
  }

  const bannerQ = [];
  let bannerBusy = false;
  function queueBanner(text, kind) {
    bannerQ.push({ text, kind });
    if (!bannerBusy) nextBanner();
  }
  function nextBanner() {
    const b = bannerQ.shift();
    if (!b) { bannerBusy = false; return; }
    bannerBusy = true;
    let eyebrow = b.kind === 'discovery' ? 'Discovered' : b.kind === 'catch' ? 'Catch' : 'Objective';
    let main = b.text;
    const c = b.text.indexOf(': ');
    if (c > 0 && c < 32) { eyebrow = b.text.slice(0, c); main = b.text.slice(c + 2); }
    let sub = '';
    const bar = main.indexOf('|');
    if (bar >= 0) { sub = main.slice(bar + 1); main = main.slice(0, bar); }
    if (b.kind === 'discovery' && !sub) {
      const poi = POIS.find((p) => p.name.toLowerCase() === main.toLowerCase());
      sub = poi ? geo(poi.x, poi.z) : COORDS;
    }
    const el = document.createElement('div');
    el.className = 'bn';
    el.dataset.kind = b.kind;
    el.innerHTML = `<div class="bn-eye">${esc(eyebrow)}</div><div class="bn-main">${esc(main)}</div>${sub ? `<div class="bn-sub">${esc(sub)}</div>` : ''}`;
    bannerEl.innerHTML = '';
    bannerEl.appendChild(el);
    const dur = b.kind === 'discovery' ? 4200 : 3600;
    later(() => el.classList.add('out'), dur);
    later(() => { el.remove(); nextBanner(); }, dur + 620);
  }

  // ------------------------------------------------------- subtitles
  function subtitle(speaker, text, seconds = 4) {
    if (S.subtitles === false) return;
    subsEl.innerHTML = `<div class="sb-box">${speaker ? `<span class="sb-who">${esc(speaker)}</span>` : ''}${esc(text)}</div>`;
    clearTimeout(subTimer);
    subTimer = setTimeout(() => { subsEl.innerHTML = ''; }, Math.max(0.5, seconds) * 1000);
  }

  // ------------------------------------------------------- objectives
  const seenObj = new Set();
  function objRowHTML(o, isNew = false) {
    const prog = o.progress ? `<span class="or-prog">${esc(o.progress)}</span>` : '';
    const sub = o.sub && o.sub.length
      ? `<div class="obj-sub">${o.sub.map((x) => `<div class="os${x.done ? ' is-done' : ''}">${esc(x.label)}<i></i></div>`).join('')}</div>`
      : '';
    return `<div class="obj-row${o.done ? ' is-done' : ''}${isNew ? ' is-new' : ''}" data-id="${esc(o.id)}"><span class="or-label">${esc(o.label)}${prog}</span><i class="or-box"></i>${sub}</div>`;
  }
  function setObjectives(list) {
    objectives = Array.isArray(list) ? list : [];
    objList.innerHTML = objectives.map((o) => {
      const n = !seenObj.has(o.id);
      seenObj.add(o.id);
      return objRowHTML(o, n);
    }).join('');
    if (screen === 'pause') renderPauseLog();
  }

  // ------------------------------------------------------- damage
  let dmgIdx = 0, vigT = 0;
  function damage(intensity = 0.5, dir = null) {
    const v = clamp01(intensity);
    dmgVig.style.transition = 'none';
    dmgVig.style.opacity = Math.min(1, 0.3 + v * 0.7);
    void dmgVig.offsetWidth;
    clearTimeout(vigT);
    vigT = setTimeout(() => { dmgVig.style.transition = 'opacity 1.2s ease-out'; dmgVig.style.opacity = 0; }, 90);
    if (dir != null && isFinite(dir)) {
      const el = dmgDirs[dmgIdx++ % dmgDirs.length];
      el.style.transform = `rotate(${dir}rad)`;
      el.classList.remove('is-on'); void el.offsetWidth; el.classList.add('is-on');
    }
  }

  // =====================================================================
  //  INVENTORY
  // =====================================================================
  const craftTabs = $('.craft-tabs');
  let craftGroup = 'all', craftReady = false;
  const invHot = $('.inv-grid.hot'), invPack = $('.inv-grid.pack'), invDetail = $('.inv-detail'), craftList = $('.craft-list');
  let invModel = null, invSel = -1, hoverSlot = -1;

  function openInventory(model) {
    if (overlay === 'map') mapEl.hidden = true;
    overlay = 'inventory';
    root.dataset.overlay = overlay;
    invModel = model || { slots: [], recipes: [] };
    invEl.hidden = false;
    if (invSel >= 0 && !invModel.slots?.[invSel]) invSel = -1;
    renderInventory();
  }
  function refreshInventory(model) {
    invModel = model || invModel;
    if (overlay === 'inventory') renderInventory();
  }
  function slotHTML(sl, i) {
    const eq = invModel.equippedSlot === i;
    let inner = i < 6 ? `<span class="sl-k">${i + 1}</span>` : '';
    if (sl) {
      inner += `<span class="sl-ic">${itemIcon(ITEMS, sl.id)}</span>`;
      if (sl.count > 1) inner += `<span class="sl-n">${sl.count}</span>`;
      if (sl.durability != null) { const d = clamp01(sl.durability); inner += `<span class="sl-d${d < 0.2 ? ' low' : ''}"><i style="transform:scaleX(${d})"></i></span>`; }
      if (eq) inner += `<i class="sl-eq" title="Equipped"></i>`;
    }
    const name = sl ? (ITEMS[sl.id]?.name || sl.id) : 'Empty slot';
    return `<div class="sl${i === invSel ? ' is-sel' : ''}" data-slot="${i}" title="${esc(name)}">${inner}</div>`;
  }
  function countHave() {
    const have = {};
    for (const sl of invModel.slots || []) if (sl) have[sl.id] = (have[sl.id] || 0) + (sl.count || 1);
    return have;
  }
  function renderInventory() {
    const slots = invModel.slots || [];
    const n = Math.max(36, slots.length);
    let hot = '', pack = '';
    for (let i = 0; i < n; i++) (i < 6 ? (hot += slotHTML(slots[i], i)) : (pack += slotHTML(slots[i], i)));
    invHot.innerHTML = hot;
    invPack.innerHTML = pack;
    const used = slots.filter(Boolean).length;
    $('.inv-cap').textContent = `${used} / ${n} slots${invModel.carry ? ` · ${Math.round(invModel.kg)} / ${Math.round(invModel.carry)} kg` : ''}`;
    renderDetail();
    renderCrafting();
  }
  function renderDetail() {
    const sl = invModel?.slots?.[invSel];
    if (!sl) {
      invDetail.className = 'inv-detail is-empty';
      invDetail.innerHTML = 'Select an item to inspect it. Drag to rearrange; the top row is your hotbar.';
      return;
    }
    const it = ITEMS[sl.id] || { name: sl.id, icon: null };
    const cat = itemCategory(it);
    const chips = [];
    const c = it.consumable;
    if (c) for (const [k, v] of Object.entries(c)) chips.push(`<span class="chip ${v >= 0 ? 'pos' : 'neg'}">${v >= 0 ? '+' : '−'}${Math.abs(v)} ${k.toUpperCase()}</span>`);
    if (it.uses) chips.push(`<span class="chip">${sl.uses ?? (sl.durability != null ? Math.round(sl.durability * it.uses) : it.uses)}/${it.uses} USES</span>`);
    if (it.mag) chips.push(`<span class="chip">MAG ${it.mag}</span>`);
    if (it.ammo && ITEMS[it.ammo]) chips.push(`<span class="chip">${esc(ITEMS[it.ammo].name.toUpperCase())}</span>`);
    if (sl.durability != null && !it.uses) chips.push(`<span class="chip ${sl.durability < 0.2 ? 'neg' : ''}">${Math.round(sl.durability * 100)}% CONDITION</span>`);
    if (sl.count > 1) chips.push(`<span class="chip">×${sl.count}</span>`);
    let use = null;
    if (c) use = c.water && !c.food && !c.health ? 'Drink' : c.health && !c.food && !c.water ? 'Apply' : 'Eat';
    else if (it.equip) use = invModel.equippedSlot === invSel ? 'Holster' : 'Equip';
    else if (it.placeable || it.build) use = 'Place';
    if (it.weight) chips.push(`<span class="chip">${Math.round(it.weight * sl.count * 10) / 10} KG</span>`);
    const noDrop = it.key || it.part;
    invDetail.className = 'inv-detail';
    invDetail.innerHTML = `
      <div class="dt-ic">${itemIcon(ITEMS, sl.id)}</div>
      <div class="dt-cat">${esc(CATEGORY_LABEL[cat] || 'Item')}</div>
      <div class="dt-name">${esc(it.name)}</div>
      <div class="dt-desc">${esc(it.desc || '')}</div>
      ${chips.length ? `<div class="dt-stats">${chips.join('')}</div>` : ''}
      <div class="dt-act">
        <button class="btn small${use ? ' primary' : ''}" data-act="inv-use"${use ? '' : ' disabled'}>${use || 'Use'}</button>
        <button class="btn small" data-act="inv-drop"${noDrop ? ' disabled title="Key items cannot be dropped"' : ''}>Drop</button>
      </div>`;
  }
  function renderCrafting() {
    const have = countHave();
    const all = invModel.recipes || [], known = all.filter((r) => r.known !== false), locked = all.length - known.length;
    const groups = Object.keys(RECIPE_GROUPS).filter((g) => known.some((r) => r.group === g));
    if (craftGroup !== 'all' && !groups.includes(craftGroup)) craftGroup = 'all';
    const tabs = ['all', ...groups].map((g) => `<button class="ct${craftGroup === g ? ' is-on' : ''}" data-act="craft-tab" data-g="${g}">${g === 'all' ? 'All' : esc(RECIPE_GROUPS[g])}</button>`).join('') + `<button class="ct${craftReady ? ' is-on' : ''}" data-act="craft-ready">Ready</button>`;
    if (craftTabs.innerHTML !== tabs) craftTabs.innerHTML = tabs;
    $('.craft-cap').textContent = `${known.filter((r) => r.canCraft).length} available`;
    const top = craftList.scrollTop;
    craftList.innerHTML = known.filter((r) => (craftGroup === 'all' || r.group === craftGroup) && (!craftReady || r.canCraft)).map((r) => {
      const out = ITEMS[r.outId] || { name: r.outId };
      const cost = Object.entries(r.cost || {}).map(([id, need]) => {
        const h = have[id] || 0;
        const nm = ITEMS[id]?.name || id;
        return `<span class="cc${h >= need ? '' : ' miss'}">${icon(ITEMS[id]?.icon)}${Math.min(h, 999)}/${need} ${esc(nm)}</span>`;
      }).join('');
      const stn = r.station ? `<div class="cr-stn${r.stationOk ? '' : ' miss'}">${icon(r.station === 'campfire' ? 'campfire' : r.station === 'forge' ? 'b_forge' : 'b_bench')}${r.stationOk ? `At ${STATIONS[r.station]}` : `Needs ${STATIONS[r.station]} nearby`}</div>` : '';
      const five = r.canCraft && r.many >= 5;
      return `<div class="cr${r.canCraft ? '' : ' is-no'}">
        <div class="cr-ic">${itemIcon(ITEMS, r.outId)}</div>
        <div><div class="cr-name">${esc(out.name)}${r.outCount > 1 ? `<small>×${r.outCount}</small>` : ''}</div><div class="cr-cost">${cost}</div>${stn}</div>
        <div class="cr-go"><button class="btn small${r.canCraft ? ' primary' : ''}" data-act="craft" data-recipe="${esc(r.id)}"${r.canCraft ? '' : ' disabled'}>Craft</button>${five ? `<button class="btn small" data-act="craft" data-n="5" data-recipe="${esc(r.id)}" title="Craft five">×5</button>` : ''}</div>
      </div>`;
    }).join('') || `<div style="color:var(--faint)">${craftReady ? 'Nothing you can make right now.' : 'Nothing to craft yet.'}</div>`;
    if (locked && !craftReady) craftList.innerHTML += `<button class="craft-more" data-act="open-levels">${icon('star')}<span><b>${locked} more blueprints</b>Learn them with the points you get for every level (K)</span></button>`;
    craftList.scrollTop = top;
  }
  function moveSlot(from, to) {
    if (from === to || !invModel?.slots) return;
    emit('ui:moveSlot', { from, to });
    snd('ui_click');
    // optimistic local swap; the game's refreshInventory() will correct merges
    const s = invModel.slots.slice();
    [s[from], s[to]] = [s[to], s[from]];
    let eq = invModel.equippedSlot;
    if (eq === from) eq = to; else if (eq === to) eq = from;
    invModel = { ...invModel, slots: s, equippedSlot: eq };
    if (invSel === from) invSel = to;
    renderInventory();
  }

  // drag & drop with pointer events
  let drag = null;
  function slotAt(x, y) {
    const el = document.elementFromPoint(x, y);
    return el && el.closest ? el.closest('.sl') : null;
  }
  invEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const sl = e.target.closest('.sl');
    if (!sl) return;
    const i = +sl.dataset.slot;
    drag = { from: i, x: e.clientX, y: e.clientY, started: false, hasItem: !!invModel?.slots?.[i], src: sl, ghost: null, over: null };
    window.addEventListener('pointermove', onDragMove, true);
    window.addEventListener('pointerup', onDragEnd, true);
    window.addEventListener('pointercancel', endDrag, true);
  });
  function onDragMove(e) {
    if (!drag) return;
    if (!drag.started) {
      if (!drag.hasItem || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
      drag.started = true;
      drag.src.classList.add('is-drag-src');
      const g = document.createElement('div');
      g.className = 'inv-ghost';
      g.innerHTML = itemIcon(ITEMS, invModel.slots[drag.from].id);
      root.appendChild(g);
      drag.ghost = g;
    }
    drag.ghost.style.transform = `translate3d(${e.clientX - drag.ghost.offsetWidth / 2}px, ${e.clientY - drag.ghost.offsetHeight / 2}px, 0)`;
    const t = slotAt(e.clientX, e.clientY);
    if (t !== drag.over) {
      drag.over?.classList.remove('is-drop');
      drag.over = t && t !== drag.src ? t : null;
      drag.over?.classList.add('is-drop');
    }
  }
  function onDragEnd(e) {
    if (!drag) return;
    const d = drag;
    if (d.started) {
      const t = slotAt(e.clientX, e.clientY);
      endDrag();
      if (t) { const to = +t.dataset.slot; if (to !== d.from) moveSlot(d.from, to); }
    } else {
      endDrag();
      invSel = d.from;
      $$('.sl', invEl).forEach((el) => el.classList.toggle('is-sel', +el.dataset.slot === invSel));
      renderDetail();
      if (d.hasItem) snd('ui_click');
    }
  }
  function endDrag() {
    if (!drag) return;
    drag.ghost?.remove();
    drag.src?.classList.remove('is-drag-src');
    drag.over?.classList.remove('is-drop');
    drag = null;
    window.removeEventListener('pointermove', onDragMove, true);
    window.removeEventListener('pointerup', onDragEnd, true);
    window.removeEventListener('pointercancel', endDrag, true);
  }
  invEl.addEventListener('dblclick', (e) => {
    const sl = e.target.closest('.sl');
    if (sl && invModel?.slots?.[+sl.dataset.slot]) { invSel = +sl.dataset.slot; emit('ui:useSlot', { slot: invSel }); snd('ui_click'); }
  });
  invEl.addEventListener('pointerdown', (e) => { if (e.target === invEl) closeOverlays(true); });

  // =====================================================================
  //  MAP
  // =====================================================================
  const mapCv = $('.map-cv'), mapCtx = mapCv.getContext('2d');
  const msMax = $('.ms-max'), msBar = $('.ms-bar'), mapCur = $('.map-cur');
  const planePath = typeof Path2D !== 'undefined' ? new Path2D(PATHS.plane) : null;
  const playerPath = typeof Path2D !== 'undefined' ? new Path2D(PATHS.player) : null;
  let mapModel = null, mapW = 0, mapH = 0, mapDpr = 1, mapRaf = 0;
  const view = { cx: 0, cz: 0, scale: 1, min: 0.1, max: 10 };

  function openMap(model) {
    const first = overlay !== 'map';
    if (overlay === 'inventory') { invEl.hidden = true; endDrag(); }
    overlay = 'map';
    root.dataset.overlay = overlay;
    mapModel = model || mapModel || {};
    mapEl.hidden = false;
    sizeMap();
    if (first) fitMap();
    drawMap();
  }
  let bgImg = null, bgCol = '#0a1a20';
  function mapBg(img) {
    if (!img || img === bgImg) return bgCol;
    bgImg = img;
    try {
      const c = document.createElement('canvas'); c.width = c.height = 1;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, 2, 2, 0, 0, 1, 1);
      const d = g.getImageData(0, 0, 1, 1).data;
      bgCol = `rgb(${d[0]},${d[1]},${d[2]})`;
    } catch (_) { bgCol = '#0a1a20'; }
    return bgCol;
  }
  function sizeMap() {
    mapDpr = Math.min(window.devicePixelRatio || 1, 2);
    mapW = mapEl.clientWidth || window.innerWidth;
    mapH = mapEl.clientHeight || window.innerHeight;
    mapCv.width = Math.round(mapW * mapDpr);
    mapCv.height = Math.round(mapH * mapDpr);
  }
  function fitMap() {
    const ws = mapModel.worldSize || 2400;
    const islandSpan = Math.min(ws, 2000); // coast to coast, motu included
    view.scale = Math.min(mapW, mapH) / islandSpan;
    view.min = Math.min(mapW, mapH) / ws * 0.9;
    view.max = view.scale * 9;
    view.cx = 0; view.cz = 0;
  }
  function scheduleMap() {
    if (mapRaf) return;
    mapRaf = requestAnimationFrame(() => { mapRaf = 0; drawMap(); });
  }
  const w2s = (x, z) => [(x - view.cx) * view.scale + mapW / 2, (z - view.cz) * view.scale + mapH / 2];
  function drawMap() {
    if (overlay !== 'map' || !mapW) return;
    const ctx = mapCtx, ws = mapModel.worldSize || 2400;
    const k = clamp(window.innerWidth * 0.000625, 0.8, 2); // same scale as the CSS --u unit
    ctx.setTransform(mapDpr, 0, 0, mapDpr, 0, 0);
    ctx.fillStyle = mapBg(mapModel.image);
    ctx.fillRect(0, 0, mapW, mapH);
    const [x0, y0] = w2s(-ws / 2, -ws / 2);
    const size = ws * view.scale;
    if (mapModel.image) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      try { ctx.drawImage(mapModel.image, x0, y0, size, size); } catch (_) { /* image not ready */ }
    }
    // chart wash for a printed look
    ctx.fillStyle = 'rgba(8, 20, 26, 0.16)';
    ctx.fillRect(0, 0, mapW, mapH);

    // survey grid (200 m) with lettered columns and numbered rows
    const cell = 200;
    const n = Math.round(ws / cell);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(236, 230, 214, 0.13)';
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const [gx] = w2s(-ws / 2 + i * cell, 0);
      const [, gy] = w2s(0, -ws / 2 + i * cell);
      if (gx >= 0 && gx <= mapW) { ctx.moveTo(Math.round(gx) + 0.5, Math.max(0, y0)); ctx.lineTo(Math.round(gx) + 0.5, Math.min(mapH, y0 + size)); }
      if (gy >= 0 && gy <= mapH) { ctx.moveTo(Math.max(0, x0), Math.round(gy) + 0.5); ctx.lineTo(Math.min(mapW, x0 + size), Math.round(gy) + 0.5); }
    }
    ctx.stroke();
    ctx.font = `600 ${Math.round(11 * k)}px "JetBrains Mono", Menlo, monospace`;
    ctx.fillStyle = 'rgba(236, 230, 214, 0.55)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const [cx] = w2s(-ws / 2 + (i + 0.5) * cell, 0);
      const [, cy] = w2s(0, -ws / 2 + (i + 0.5) * cell);
      if (cx > 20 && cx < mapW - 20) ctx.fillText(String.fromCharCode(65 + i), cx, Math.max(y0, 0) + 12 * k);
      if (cy > 20 && cy < mapH - 20) ctx.fillText(String(i + 1), Math.max(x0, 0) + 12 * k, cy);
    }

    // your own animals and camps
    for (const p of mapModel.own || []) {
      const [sx, sy] = w2s(p.x, p.z); ctx.save(); ctx.translate(sx, sy); ctx.scale(k, k); const c = p.icon === 'paw' ? '#b5d69a' : '#ece6d6';
      ctx.fillStyle = 'rgba(8, 18, 22, 0.85)'; ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.beginPath(); if (p.icon === 'paw') ctx.arc(0, 0, 6, 0, Math.PI * 2); else { ctx.moveTo(-7, 6); ctx.lineTo(0, -8); ctx.lineTo(7, 6); ctx.closePath(); } ctx.fill(); ctx.stroke(); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, p.icon === 'paw' ? 0 : 1, 2, 0, Math.PI * 2); ctx.fill();
      ctx.font = '600 12px "Barlow Condensed", "Arial Narrow", sans-serif'; ctx.textAlign = 'left'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(5, 10, 12, 0.85)'; ctx.strokeText(p.name, 10, 4); ctx.fillText(p.name, 10, 4); ctx.restore();
    }

    // POIs
    const pois = mapModel.pois || [];
    ctx.textBaseline = 'alphabetic';
    for (const p of pois) {
      const [sx, sy] = w2s(p.x, p.z);
      if (sx < -80 * k || sy < -40 * k || sx > mapW + 80 * k || sy > mapH + 40 * k) continue;
      const col = p.done ? 'rgba(154, 166, 168, 0.85)' : p.objective ? '#f26b1d' : p.discovered ? '#ece6d6' : 'rgba(154, 166, 168, 0.9)';
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(k, k);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(5, 10, 12, 0.85)';
      if (p.objective && !p.done) {
        ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(8, 0); ctx.lineTo(0, 9); ctx.lineTo(-8, 0); ctx.closePath();
        ctx.fillStyle = col; ctx.stroke(); ctx.fill();
        ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(242, 107, 29, 0.45)'; ctx.lineWidth = 1.5; ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(8, 18, 22, 0.85)'; ctx.fill();
        ctx.lineWidth = 1.6; ctx.strokeStyle = col; ctx.stroke();
        if (!p.discovered) {
          ctx.fillStyle = col; ctx.font = '700 10px "Barlow Condensed", "Arial Narrow", sans-serif'; ctx.textAlign = 'center'; ctx.fillText('?', 0, 3.6);
        } else if (p.done) {
          ctx.beginPath(); ctx.moveTo(-3.2, 0.2); ctx.lineTo(-0.8, 2.6); ctx.lineTo(3.4, -2.4); ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.stroke();
        } else {
          ctx.beginPath(); ctx.arc(0, 0, 2.2, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
        }
      }
      if (p.discovered || p.objective) {
        const label = (p.discovered ? p.name : 'Unknown').toUpperCase();
        ctx.font = '600 13px "Barlow Condensed", "Arial Narrow", sans-serif';
        try { ctx.letterSpacing = '1.5px'; } catch (_) { /* older canvas */ }
        ctx.textAlign = 'left';
        ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(5, 10, 12, 0.85)'; ctx.lineJoin = 'round';
        ctx.strokeText(label, 15, 4.5);
        ctx.fillStyle = col; ctx.fillText(label, 15, 4.5);
        try { ctx.letterSpacing = '0px'; } catch (_) { /* older canvas */ }
      }
      ctx.restore();
    }

    // plane
    if (mapModel.plane && planePath) {
      const [sx, sy] = w2s(mapModel.plane.x, mapModel.plane.z);
      ctx.save();
      ctx.translate(sx, sy); ctx.scale(1.15 * k, 1.15 * k); ctx.translate(-12, -12);
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(5, 10, 12, 0.9)'; ctx.stroke(planePath);
      ctx.fillStyle = '#3fc1c0'; ctx.fill(planePath);
      ctx.restore();
    }

    // player with a view cone
    if (mapModel.player && playerPath) {
      const [sx, sy] = w2s(mapModel.player.x, mapModel.player.z);
      const h = mapModel.player.heading || 0;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(k, k);
      ctx.rotate(h);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 60);
      g.addColorStop(0, 'rgba(236, 230, 214, 0.28)'); g.addColorStop(1, 'rgba(236, 230, 214, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 60, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); ctx.closePath(); ctx.fill();
      ctx.scale(0.95, 0.95); ctx.translate(-12, -12);
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(5, 10, 12, 0.95)'; ctx.stroke(playerPath);
      ctx.fillStyle = '#ece6d6'; ctx.fill(playerPath);
      ctx.restore();
    }

    // scale bar
    const steps = [10, 25, 50, 100, 200, 250, 500, 1000];
    let dist = steps[0];
    for (const s of steps) if (s * view.scale <= 180 * k) dist = s;
    msBar.style.width = Math.round(dist * view.scale) + 'px';
    msMax.textContent = dist >= 1000 ? dist / 1000 + ' km' : dist + ' m';
  }
  // map interactions
  let mapDrag = null;
  mapCv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = mapCv.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const wx = (mx - mapW / 2) / view.scale + view.cx, wz = (my - mapH / 2) / view.scale + view.cz;
    view.scale = clamp(view.scale * Math.exp(-e.deltaY * 0.0015), view.min, view.max);
    view.cx = wx - (mx - mapW / 2) / view.scale;
    view.cz = wz - (my - mapH / 2) / view.scale;
    clampView();
    scheduleMap();
  }, { passive: false });
  mapCv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    mapDrag = { x: e.clientX, y: e.clientY };
    mapCv.setPointerCapture?.(e.pointerId);
    mapCv.classList.add('is-drag');
  });
  mapCv.addEventListener('pointermove', (e) => {
    const r = mapCv.getBoundingClientRect();
    const wx = (e.clientX - r.left - mapW / 2) / view.scale + view.cx;
    const wz = (e.clientY - r.top - mapH / 2) / view.scale + view.cz;
    const ws = mapModel?.worldSize || 2400;
    const col = Math.floor((wx + ws / 2) / 200), row = Math.floor((wz + ws / 2) / 200);
    const ref = col >= 0 && row >= 0 && col < ws / 200 && row < ws / 200 ? `${String.fromCharCode(65 + col)}${row + 1} · ` : '';
    mapCur.textContent = ref + geo(wx, wz);
    if (!mapDrag) return;
    view.cx -= (e.clientX - mapDrag.x) / view.scale;
    view.cz -= (e.clientY - mapDrag.y) / view.scale;
    mapDrag.x = e.clientX; mapDrag.y = e.clientY;
    clampView();
    scheduleMap();
  });
  const endMapDrag = () => { mapDrag = null; mapCv.classList.remove('is-drag'); };
  mapCv.addEventListener('pointerup', endMapDrag);
  mapCv.addEventListener('pointercancel', endMapDrag);
  mapCv.addEventListener('dblclick', (e) => {
    const r = mapCv.getBoundingClientRect();
    mapCv.dispatchEvent(new WheelEvent('wheel', { deltaY: -460, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true }));
    void r;
  });
  function clampView() {
    const ws = (mapModel?.worldSize || 2400) / 2;
    view.cx = clamp(view.cx, -ws, ws);
    view.cz = clamp(view.cz, -ws, ws);
  }

  // ------------------------------------------------------- overlays
  function closeOverlays(fromUI = false) {
    if (!overlay) return;
    overlay = null;
    root.dataset.overlay = '';
    invEl.hidden = true;
    mapEl.hidden = true;
    surv.close();
    endDrag();
    endMapDrag();
    hoverSlot = -1;
    blurInside();
    if (fromUI === true) { snd('ui_back'); emit('ui:overlayClosed'); }
  }
  function isOverlayOpen() {
    return !!overlay || !!confirmResolve || ['pause', 'settings', 'controls', 'credits', 'death', 'ending'].includes(screen);
  }

  // =====================================================================
  //  DEATH & ENDING
  // =====================================================================
  function showDeath(cause) {
    $('.dt-cause').textContent = cause || 'You did not make it';
    showScreen('death');
  }
  let rolling = false, rollT = 0;
  const endMain = $('.end-main'), endRoll = $('.end-roll'), endRollInner = $('.end-roll-inner'), endFinal = $('.end-final'), endScr = $('[data-screen="ending"]');
  function showEnding(stats = {}) {
    const st = [
      [stats.days ?? 1, 'Days survived'],
      [fmtTime(stats.timePlayed), 'Time played'],
      [stats.smugglersKilled ?? 0, 'Smugglers neutralized'],
      [stats.partsFound ?? 0, 'Parts recovered'],
      [((stats.distanceWalked || 0) / 1000).toFixed(1) + ' km', 'Distance on foot'],
      [stats.deaths ?? 0, 'Deaths'],
      [stats.fishCaught ?? 0, 'Fish caught'],
      [stats.biggestFish ? (stats.biggestFish < 1 ? `${Math.round(stats.biggestFish * 1000)} g` : `${stats.biggestFish.toFixed(1)} kg`) : '–', 'Biggest catch'],
      [stats.craftedTotal ?? stats.crafted ?? 0, 'Items crafted'],
    ];
    $('.end-stats').innerHTML = st.map(([v, l]) => `<div class="end-stat"><div class="es-val">${esc(v)}</div><div class="es-lbl">${esc(l)}</div></div>`).join('');
    resetEnding();
    showScreen('ending');
    later(() => screen === 'ending' && $('[data-act="end-roll"]', endMain)?.focus({ preventScroll: true }), 2500);
  }
  function resetEnding() {
    rolling = false;
    clearTimeout(rollT);
    endMain.hidden = false;
    endRoll.hidden = true;
    endFinal.hidden = true;
    endScr.classList.remove('is-roll');
    endRollInner.classList.remove('is-run');
    endRollInner.innerHTML = '';
  }
  function startRoll() {
    rolling = true;
    endMain.hidden = true;
    endRoll.hidden = false;
    endScr.classList.add('is-roll');
    endRollInner.innerHTML = `<div class="wordmark" data-text="${esc(TITLE)}">${esc(TITLE)}</div>` +
      (D.CREDITS || []).map(([r, n]) => `<div><div class="cr-role">${esc(r)}</div><div class="cr-name">${esc(n)}</div></div>`).join('') +
      `<div><div class="cr-role">Flight ${esc(REG)}</div><div class="cr-name">Coral Air Charters · Departed Papeete 21:10 · Overdue</div></div>` +
      `<div><div class="cr-role">${esc(ISLAND)}</div><div class="cr-name">${esc(COORDS)}</div></div>`;
    void endRollInner.offsetWidth;
    endRollInner.classList.add('is-run');
    const done = () => finishRoll();
    endRollInner.addEventListener('animationend', done, { once: true });
    rollT = setTimeout(done, 27500);
  }
  function finishRoll() {
    if (!rolling) return;
    rolling = false;
    clearTimeout(rollT);
    endRollInner.classList.remove('is-run');
    endRollInner.innerHTML = '';
    endFinal.hidden = false;
    later(() => $('[data-act="end-done"]', endFinal)?.focus({ preventScroll: true }), 50);
  }

  // =====================================================================
  //  CINEMATIC HELPERS
  // =====================================================================
  function fade(to = 1, seconds = 1) {
    return new Promise((res) => {
      const secs = Math.max(0, +seconds || 0);
      fadeEl.style.transition = 'none';
      void fadeEl.offsetWidth;
      fadeEl.style.transition = secs ? `opacity ${secs}s ease-in-out` : 'none';
      fadeEl.style.opacity = clamp01(to);
      setTimeout(res, secs * 1000 + 20);
    });
  }
  function letterbox(on, seconds = 0.8) {
    letterboxOn = !!on;
    for (const b of $$('i', lbEl)) b.style.transitionDuration = `${Math.max(0, seconds)}s`;
    lbEl.classList.toggle('is-on', letterboxOn);
    if (!letterboxOn) hideSkip();
  }
  let cardToken = 0;
  function titleCard(lines, seconds = 4, o = {}) {
    const arr = (Array.isArray(lines) ? lines : [lines]).filter((l) => l != null && l !== '');
    const token = ++cardToken;
    const secs = Math.max(1, +seconds || 4);
    const fd = Math.min(0.9, secs / 3);
    cardEl.innerHTML = `<div class="cd-inner${o.logo ? ' is-logo' : ''}${o.low ? ' is-low' : ''}"><div class="cd-l1">${esc(arr[0] || '')}</div>${arr.length > 1 ? '<div class="cd-rule"></div>' : ''}${arr.slice(1).map((l) => `<div class="cd-ln">${esc(l)}</div>`).join('')}</div>`;
    const inner = cardEl.firstChild;
    inner.style.transitionDuration = fd + 's';
    void inner.offsetWidth;
    inner.classList.add('is-on');
    return new Promise((res) => {
      setTimeout(() => { if (token === cardToken) inner.classList.remove('is-on'); }, (secs - fd) * 1000);
      setTimeout(() => { if (token === cardToken) cardEl.innerHTML = ''; res(); }, secs * 1000);
    });
  }

  // =====================================================================
  //  FLIGHT HUD
  // =====================================================================
  const flHdg = $('.fl-hdg'), flHdgWin = $('.cmp-window', flHdg), flHdgTape = $('.cmp-tape', flHdg), flBox = $('.fl-box', flHdg);
  buildTape(flHdgTape, 15);
  const flSpd = $('.fr-spd'), flAlt = $('.fr-alt'), flVs = $('.fr-vs'), flThr = $('.fr-thr'), flThrBar = $('.th-bar i');
  const flExit = $('.fl-exit'), flExitLbl = $('.fx-lbl', flExit), flExitVal = $('.fx-val', flExit), flWarn = $('.fl-warn');
  const tapes = {};
  for (const el of $$('.fl-tape')) {
    const cfg = el.dataset.tape === 'spd' ? { step: 10, major: 20, px: 2.6 } : { step: 100, major: 500, px: 0.25 };
    const ticks = [];
    for (let i = 0; i < 15; i++) {
      const t = document.createElement('div');
      t.className = 'fl-tk';
      t.innerHTML = '<i></i><b></b>';
      el.appendChild(t);
      ticks.push({ el: t, b: t.lastChild, v: null, maj: null });
    }
    tapes[el.dataset.tape] = { ...cfg, ticks, last: null };
  }
  function updateTape(tp, v) {
    if (tp.last != null && Math.abs(v - tp.last) < 0.05) return;
    tp.last = v;
    const base = Math.round(v / tp.step) * tp.step;
    const half = tp.ticks.length >> 1;
    tp.ticks.forEach((t, i) => {
      const tv = base + (i - half) * tp.step;
      if (tv < 0) { if (!t.el.hidden) t.el.hidden = true; return; }
      if (t.el.hidden) t.el.hidden = false;
      t.el.style.transform = `translate3d(0,${((v - tv) * tp.px).toFixed(1)}px,0)`;
      if (tv !== t.v) {
        t.v = tv;
        const maj = tv % tp.major === 0;
        if (maj !== t.maj) { t.maj = maj; t.el.classList.toggle('maj', maj); }
        t.b.textContent = maj ? tv.toLocaleString('en-US') : '';
      }
    });
  }
  let flW = 0, flPpd = 0;
  const flLast = {};
  function flightHUD(s) {
    if (!s) { if (!flEl.hidden) flEl.hidden = true; return; }
    if (flEl.hidden) { flEl.hidden = false; flW = 0; for (const k in flLast) delete flLast[k]; for (const t of Object.values(tapes)) t.last = null; }
    if (!flW) { flW = flHdgWin.clientWidth; flPpd = flW / FLIGHT_FOV; flHdg.style.setProperty('--ppd', flPpd + 'px'); }
    const deg = wrap360((s.heading || 0) * DEG);
    if (flW && deg !== flLast.hdg) {
      flLast.hdg = deg;
      flHdgTape.style.transform = `translate3d(${(flW / 2 - (deg + 180) * flPpd).toFixed(2)}px,0,0)`;
      const r = String(Math.round(deg) % 360).padStart(3, '0');
      if (r !== flLast.hdgR) { flLast.hdgR = r; flBox.textContent = r; }
    }
    const spd = Math.max(0, +s.airspeed || 0), alt = Math.max(0, +s.altitude || 0);
    updateTape(tapes.spd, spd);
    updateTape(tapes.alt, alt);
    const sr = Math.round(spd), ar = Math.round(alt / 10) * 10, vr = Math.round((+s.vs || 0) / 10) * 10, tr = Math.round(clamp01(s.throttle) * 100);
    if (sr !== flLast.spd) { flLast.spd = sr; flSpd.textContent = sr; }
    if (ar !== flLast.alt) { flLast.alt = ar; flAlt.textContent = ar.toLocaleString('en-US'); }
    if (vr !== flLast.vs) { flLast.vs = vr; flVs.textContent = (vr >= 0 ? '+' : '−') + Math.abs(vr).toLocaleString('en-US'); }
    if (tr !== flLast.thr) { flLast.thr = tr; flThr.textContent = tr + '%'; flThrBar.style.transform = `scaleY(${tr / 100})`; }
    const ex = +s.exitDistance;
    const exS = !(ex > 0) ? 'clear' : ex >= 1000 ? (ex / 1000).toFixed(1) + ' km' : Math.round(ex / 10) * 10 + ' m';
    if (exS !== flLast.exit) {
      flLast.exit = exS;
      const clear = exS === 'clear';
      flExit.classList.toggle('is-clear', clear);
      flExitLbl.textContent = clear ? 'Clear of the reef' : 'Reef boundary';
      flExitVal.textContent = clear ? 'Keep climbing' : exS;
    }
    const w = s.warning || '';
    if (w !== flLast.warn) { flLast.warn = w; flWarn.hidden = !w; flWarn.textContent = w; }
  }

  // =====================================================================
  //  RESIZE & TEARDOWN
  // =====================================================================
  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => { cmpW = 0; measureCompass(); flW = 0; });
    ro.observe(cmpWin);
    ro.observe(flHdgWin);
  }
  function onResize() {
    cmpW = 0; measureCompass(); flW = 0;
    if (overlay === 'map') { sizeMap(); drawMap(); }
  }
  window.addEventListener('resize', onResize);

  function destroy() {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    ro?.disconnect();
    endDrag();
    clearInterval(tipTimer);
    for (const t of timers) clearTimeout(t);
    root.removeEventListener('click', onClick);
    root.removeEventListener('pointerover', onOver);
    root.removeEventListener('focusin', onFocusIn);
    root.innerHTML = '';
    root.classList.remove('sui');
  }

  // =====================================================================
  //  GAMEPAD — menu navigation driven by gamepad.js
  // =====================================================================
  let inputMode = 'kbm';
  function setInputMode(m) {
    inputMode = m === 'gamepad' ? 'gamepad' : 'kbm';
    root.classList.toggle('gp-mode', inputMode === 'gamepad');
    document.body.classList.toggle('gp-cursorless', inputMode === 'gamepad');
    if (inputMode === 'kbm') $$('.gp-focus', root).forEach((e) => e.classList.remove('gp-focus'));
  }
  const sendKey = (key, code = key) => window.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }));
  function navLayer() {
    if (confirmResolve) return cfEl;
    if (overlay === 'inventory') return invEl;
    if (overlay === 'map') return mapEl;
    if (overlay === 'panel') return surv.el;
    if (!screen || screen === 'none') return null;
    return $(`[data-screen="${screen}"]`);
  }
  const navVisible = (el) => { if (el.closest('[hidden]')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const navItems = (layer) => $$('button:not(:disabled), input[type="range"]:not(:disabled), .sl', layer).filter(navVisible);
  function navCurrent() {
    const a = document.activeElement, L = navLayer();
    return a && L && a !== document.body && L.contains(a) && navVisible(a) ? a : null;
  }
  function navFocus(el, quiet) {
    if (!el) return;
    $$('.gp-focus', root).forEach((e) => e.classList.remove('gp-focus'));
    if (!el.hasAttribute('tabindex') && !/BUTTON|INPUT/.test(el.tagName)) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
    el.classList.add('gp-focus');
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (el.closest('.set-row')) showHelp(el.closest('.set-row').dataset.key);
    if (!quiet) snd('ui_hover');
  }
  function navDefault() {
    const L = navLayer();
    if (!L) return null;
    return $('.menu-item.is-active', L) || $('[data-cf="0"]', L) || $('.set-tab.is-on', L) || $('.sl.is-sel', L) || navItems(L)[0] || null;
  }
  function navSpatial(dir) {
    const L = navLayer();
    if (!L) return;
    const cur = navCurrent();
    if (!cur) { navFocus(navDefault()); return; }
    // Settings is a list of rows whose controls sit at different x positions
    // (sliders mid-row, toggles at the right edge). Pure spatial scoring would
    // skip the sliders, so up/down walks the rows in order instead.
    if ((dir === 'up' || dir === 'down') && screen === 'settings' && !confirmResolve) {
      const rows = $$('.set-row', L).filter((r) => navVisible(r) && navItems(r).length);
      const row = cur.closest('.set-row');
      const pick = (r) => $('input[type="range"]', r) || $('button.is-on', r) || navItems(r)[0];
      let target = null;
      if (row) {
        const i = rows.indexOf(row) + (dir === 'down' ? 1 : -1);
        if (i >= 0 && i < rows.length) target = pick(rows[i]);
        else if (i < 0) target = $('.set-tab.is-on', L);
      } else if (dir === 'down' && cur.classList.contains('set-tab') && rows.length) target = pick(rows[0]);
      else if (dir === 'up' && cur.closest('footer') && rows.length) target = pick(rows[rows.length - 1]);
      if (target) { navFocus(target); return; }
    }
    const a = cur.getBoundingClientRect();
    const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bestScore = Infinity;
    for (const el of navItems(L)) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const dx = r.left + r.width / 2 - ax, dy = r.top + r.height / 2 - ay;
      let main, cross;
      if (dir === 'up') { if (dy > -4) continue; main = -dy; cross = Math.abs(dx); }
      else if (dir === 'down') { if (dy < 4) continue; main = dy; cross = Math.abs(dx); }
      else if (dir === 'left') { if (dx > -4) continue; main = -dx; cross = Math.abs(dy); }
      else { if (dx < 4) continue; main = dx; cross = Math.abs(dy); }
      const score = main + cross * 2.5;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) navFocus(best);
  }
  function navSelectSlot(el) {
    invSel = +el.dataset.slot;
    $$('.sl', invEl).forEach((x) => x.classList.toggle('is-sel', +x.dataset.slot === invSel));
    renderDetail();
    snd('ui_click');
  }
  // Menus that already have arrow-key handling get synthetic keys; the rest
  // use spatial focus navigation.
  const keyMenus = () => !confirmResolve && !overlay && (screen === 'title' || screen === 'pause');
  function gamepadNav(action) {
    const cur = navCurrent();
    const letterboxed = screen === 'none' && letterboxOn;
    switch (action) {
      case 'up': case 'down': case 'left': case 'right': {
        if (letterboxed) return;
        if (keyMenus()) { sendKey('Arrow' + action[0].toUpperCase() + action.slice(1)); return; }
        if (cur && cur.matches('input[type="range"]') && (action === 'left' || action === 'right')) {
          const step = +cur.step || 0.01, min = +cur.min, max = +cur.max;
          const v = Math.min(max, Math.max(min, +cur.value + (action === 'left' ? -step : step)));
          cur.value = String(+v.toFixed(4));
          cur.dispatchEvent(new Event('input', { bubbles: true }));
          snd('ui_hover');
          return;
        }
        navSpatial(action);
        return;
      }
      case 'accept':
        if (letterboxed) { sendKey('Escape'); return; }
        if (cur && cur.classList.contains('sl')) { if (overlay === 'panel') cur.click(); else navSelectSlot(cur); return; }
        if (cur && cur.matches('.diff-card')) { sendKey('Enter'); return; }
        if (cur && cur.tagName === 'BUTTON') { cur.click(); return; }
        if (keyMenus() || screen === 'death') { sendKey('Enter'); return; }
        navFocus(navDefault());
        return;
      case 'back':
        sendKey('Escape');
        return;
      case 'menu':
        if (letterboxed || overlay || screen === 'pause' || screen === 'settings' || screen === 'controls' || screen === 'credits') sendKey('Escape');
        return;
      case 'view':
        if (overlay === 'map') sendKey('Escape');
        return;
      case 'inventory':
        if (overlay === 'inventory') sendKey('Escape');
        return;
      case 'alt':
        if (overlay === 'inventory' && invSel >= 0) act('inv-use');
        return;
      case 'prevTab': case 'nextTab':
        if (screen === 'settings' && !overlay && !confirmResolve) sendKey(action === 'prevTab' ? 'PageUp' : 'PageDown');
        return;
    }
  }
  function gamepadMap(dx, dy, dz) {
    if (overlay !== 'map') return;
    if (dz) view.scale = clamp(view.scale * Math.exp(dz * 2.2), view.min, view.max);
    view.cx += (dx * 700) / view.scale;
    view.cz += (dy * 700) / view.scale;
    clampView();
    scheduleMap();
  }

  applyLocalSettings();
  setLoading(0, 'Preparing the island');

  return {
    showScreen, setLoading, setHasSave, updateHUD, notify, subtitle, setObjectives, damage, setCatchLog,
    openInventory, refreshInventory, openMap, openPanel, refreshPanel: (m) => { if (overlay === 'panel') surv.refresh(m); }, floaters: surv.floaters, get panel() { return overlay === 'panel' ? surv.kind : null; }, setCraftGroup: (g) => { craftGroup = g; }, closeOverlays: () => closeOverlays(false), isOverlayOpen,
    setInputMode, gamepadNav, gamepadMap, mapOpen: () => overlay === 'map',
    get inputMode() { return inputMode; },
    showDeath, showEnding, fade, letterbox, titleCard, flightHUD, setSettings,
    get screen() { return screen; },
    get settings() { return { ...S }; },
    destroy,
  };
}
