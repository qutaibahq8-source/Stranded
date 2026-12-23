// STRANDED desktop shell (Electron).
//
// Loads the game from dist-desktop (or resources/game when packaged) over a
// private app:// scheme, keeps saves in files so Steam Cloud can sync them,
// and exposes a small, validated bridge to the page through preload.js.
'use strict';

const { app, BrowserWindow, Menu, ipcMain, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createEpic, stripOneTimeArgs } = require('./epic.js');

const ORIGIN = 'app://stranded';
const GAME_DIR = app.isPackaged
  ? path.join(process.resourcesPath, 'game')
  : path.join(__dirname, '..', 'dist-desktop');

// --------------------------------------------------------------- config
// Settings that must be known before Chromium starts (VSync, window mode)
// live here; everything else is the game's own settings blob.
const CONFIG_FILE = () => path.join(app.getPath('userData'), 'desktop.json');
const CONFIG_DEFAULTS = { vsync: true, fullscreen: true, width: 1600, height: 900 };

function readConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE(), 'utf8'));
    const c = { ...CONFIG_DEFAULTS };
    if (typeof raw.vsync === 'boolean') c.vsync = raw.vsync;
    if (typeof raw.fullscreen === 'boolean') c.fullscreen = raw.fullscreen;
    if (Number.isFinite(raw.width)) c.width = Math.min(7680, Math.max(800, raw.width | 0));
    if (Number.isFinite(raw.height)) c.height = Math.min(4320, Math.max(600, raw.height | 0));
    return c;
  } catch {
    return { ...CONFIG_DEFAULTS };
  }
}

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function writeConfig(c) {
  try { writeJsonAtomic(CONFIG_FILE(), JSON.stringify(c, null, 2)); return true; } catch { return false; }
}

const config = readConfig();

// ----------------------------------------------------- Chromium switches
// The game runs in WebGL 2. Ask for the discrete GPU on laptops and don't let
// Chromium's blocklist drop us to software rendering.
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
// With VSync off the frame rate is only limited by the game's own cap
// (Settings > Display > Frame rate limit) and the GPU. Takes a restart.
if (!config.vsync) {
  app.commandLine.appendSwitch('disable-frame-rate-limit');
  app.commandLine.appendSwitch('disable-gpu-vsync');
}
// No background downloads (component updater, etc.): the game is offline.
app.commandLine.appendSwitch('disable-component-update');
// Keep the game running at full speed when the window is covered.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
// Extra switches for testing (e.g. software GL in CI) without touching code.
for (const sw of (process.env.STRANDED_CHROMIUM_SWITCHES || '').split(/\s+/).filter(Boolean)) {
  const m = /^--?([a-z0-9-_]+)(?:=(.*))?$/i.exec(sw);
  if (m) app.commandLine.appendSwitch(m[1], m[2] ?? '');
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

// ------------------------------------------------------------ Steamworks
// Optional. Works only when the Steam client is running and an app ID is
// known (set by Steam at launch, or steam_appid.txt next to the executable
// for testing). Without it the
// game simply runs without achievements.
let steam = null;
const steamStatus = { enabled: false, reason: 'not configured' };
const ACHIEVEMENTS = new Set([
  'ACH_FIRST_PART', 'ACH_ALL_PARTS', 'ACH_CAMPFIRE', 'ACH_BOSS',
  'ACH_ESCAPE', 'ACH_ESCAPE_HARDCORE', 'ACH_PACIFIST', 'ACH_EXPLORER',
  'ACH_FIRST_FISH', 'ACH_ALL_FISH', 'ACH_BIG_FISH',
]);

function readSteamAppId() {
  // The Steam client sets SteamAppId when it launches the game.
  for (const env of [process.env.STRANDED_STEAM_APPID, process.env.SteamAppId]) {
    if (env && /^\d+$/.test(env)) return Number(env);
  }
  const candidates = [
    path.join(process.resourcesPath || '', 'steam_appid.txt'),
    path.join(path.dirname(process.execPath), 'steam_appid.txt'),
    path.join(__dirname, 'steam_appid.txt'),
  ];
  for (const f of candidates) {
    try {
      const id = fs.readFileSync(f, 'utf8').trim();
      if (/^\d+$/.test(id)) return Number(id);
    } catch { /* not there */ }
  }
  return 0;
}

function initSteam() {
  const appId = readSteamAppId();
  if (!appId) return;
  try {
    // eslint-disable-next-line global-require
    const steamworks = require('steamworks.js');
    steam = steamworks.init(appId);
    steamStatus.enabled = true;
    steamStatus.reason = '';
    steamStatus.appId = appId;
    try { steamStatus.user = steam.localplayer.getName(); } catch { /* ignore */ }
  } catch (err) {
    steam = null;
    steamStatus.enabled = false;
    steamStatus.reason = String(err && err.message || err).slice(0, 200);
  }
}

// --------------------------------------------------------- Epic Games Store
// Optional too. Works only when the Epic Games Launcher started the game,
// epic.json is filled in and the EOS SDK library is in eos/ (see epic.js and
// EPIC.md). Otherwise it does nothing.
let epic = null;
function initEpic() {
  try {
    epic = createEpic({ app, allowed: ACHIEVEMENTS });
    epic.init();
  } catch {
    epic = null;
  }
}

// ---------------------------------------------------------------- saves
// localStorage keys the game uses (stranded.settings.v1, stranded.save.v1)
// are stored as files under userData/saves. Steam Auto-Cloud can then sync
// that folder (see STEAM.md).
const SAVE_DIR = () => path.join(app.getPath('userData'), 'saves');
const KEY_RE = /^stranded\.[a-z0-9.]{1,64}$/;
const MAX_VALUE = 8 * 1024 * 1024;
const keyFile = (k) => path.join(SAVE_DIR(), `${k}.json`);

function storeGet(k) {
  if (typeof k !== 'string' || !KEY_RE.test(k)) return null;
  try { return fs.readFileSync(keyFile(k), 'utf8'); } catch { return null; }
}
function storeSet(k, v) {
  if (typeof k !== 'string' || !KEY_RE.test(k) || typeof v !== 'string' || v.length > MAX_VALUE) return false;
  try { writeJsonAtomic(keyFile(k), v); return true; } catch { return false; }
}
function storeDel(k) {
  if (typeof k !== 'string' || !KEY_RE.test(k)) return false;
  try { fs.rmSync(keyFile(k), { force: true }); return true; } catch { return false; }
}

// ------------------------------------------------------- file serving
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
  '.hdr': 'image/vnd.radiance',
  '.exr': 'image/x-exr',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
};

const ROOT = path.resolve(GAME_DIR);

function resolveGameFile(urlStr) {
  let u;
  try { u = new URL(urlStr); } catch { return null; }
  if (u.host !== 'stranded') return null;
  let rel;
  try { rel = decodeURIComponent(u.pathname); } catch { return null; }
  if (rel.includes('\0')) return null;
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.resolve(ROOT, `.${rel}`);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return null;
  return file;
}

async function serveGameFile(request) {
  const file = resolveGameFile(request.url);
  if (!file) return new Response('Forbidden', { status: 403 });
  let stat;
  try { stat = await fs.promises.stat(file); } catch { return new Response('Not found', { status: 404 }); }
  if (!stat.isFile()) return new Response('Not found', { status: 404 });
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
  const range = request.headers.get('range');
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : Math.max(0, stat.size - Number(m[2]));
    let end = m[1] && m[2] ? Number(m[2]) : stat.size - 1;
    end = Math.min(end, stat.size - 1);
    if (start > end || start >= stat.size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${stat.size}` } });
    }
    const fh = await fs.promises.open(file, 'r');
    try {
      const buf = Buffer.alloc(end - start + 1);
      await fh.read(buf, 0, buf.length, start);
      return new Response(buf, {
        status: 206,
        headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': String(buf.length) },
      });
    } finally {
      await fh.close();
    }
  }
  const body = await fs.promises.readFile(file);
  return new Response(body, { status: 200, headers: { ...headers, 'Accept-Ranges': 'bytes', 'Content-Length': String(body.length) } });
}

// ----------------------------------------------------------------- window
let win = null;

// Node's URL parser gives custom schemes an opaque ("null") origin, so the
// sender is checked by prefix. Only the game's own top frame may call in.
const fromGame = (e) => {
  try {
    const frame = e.senderFrame;
    if (!frame || frame.parent) return false;
    return String(frame.url).startsWith(`${ORIGIN}/`);
  } catch { return false; }
};

function createWindow() {
  win = new BrowserWindow({
    title: 'Stranded',
    width: config.width,
    height: config.height,
    minWidth: 800,
    minHeight: 600,
    show: false,
    backgroundColor: '#05090b',
    autoHideMenuBar: true,
    fullscreen: config.fullscreen,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
      devTools: !app.isPackaged || process.env.STRANDED_DEVTOOLS === '1',
    },
  });

  win.once('ready-to-show', () => win.show());

  // F11 / Alt+Enter toggle fullscreen and remember the choice.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const alt = input.alt && !input.control && !input.meta;
    if (input.key === 'F11' || (alt && input.key === 'Enter')) {
      event.preventDefault();
      setFullscreen(!win.isFullScreen());
    }
    if (!app.isPackaged && input.key === 'F12') win.webContents.toggleDevTools();
  });

  win.on('resize', () => {
    if (win.isFullScreen() || win.isMaximized()) return;
    const [w, h] = win.getSize();
    config.width = w; config.height = h;
  });

  // The game never navigates; anything that tries is opened outside or dropped.
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`${ORIGIN}/`)) {
      e.preventDefault();
      if (/^https:\/\//i.test(url)) shell.openExternal(url);
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('closed', () => { win = null; });
  win.loadURL(`${ORIGIN}/index.html`);
}

function setFullscreen(on) {
  if (!win) return false;
  win.setFullScreen(!!on);
  config.fullscreen = !!on;
  writeConfig(config);
  return config.fullscreen;
}

// --------------------------------------------------------------------- IPC
function registerIpc() {
  // Synchronous calls keep the game's storage API synchronous, as it is in
  // the browser. Values are small JSON strings.
  ipcMain.on('store:get', (e, k) => { e.returnValue = fromGame(e) ? storeGet(k) : null; });
  ipcMain.on('store:set', (e, k, v) => { e.returnValue = fromGame(e) ? storeSet(k, v) : false; });
  ipcMain.on('store:del', (e, k) => { e.returnValue = fromGame(e) ? storeDel(k) : false; });
  ipcMain.on('desktop:config', (e) => {
    e.returnValue = fromGame(e)
      ? { vsync: config.vsync, fullscreen: win ? win.isFullScreen() : config.fullscreen, version: app.getVersion(), platform: process.platform }
      : null;
  });
  ipcMain.on('steam:status', (e) => { e.returnValue = fromGame(e) ? { ...steamStatus } : null; });
  ipcMain.on('store:status', (e) => { e.returnValue = fromGame(e) ? { steam: { ...steamStatus }, epic: epic ? epic.status() : null } : null; });

  ipcMain.handle('desktop:setVsync', (e, on) => {
    if (!fromGame(e) || typeof on !== 'boolean') return false;
    config.vsync = on;
    return writeConfig(config);
  });
  ipcMain.handle('desktop:setFullscreen', (e, on) => (fromGame(e) && typeof on === 'boolean' ? setFullscreen(on) : false));
  ipcMain.handle('desktop:restart', (e) => {
    if (!fromGame(e)) return false;
    writeConfig(config);
    // Inside an AppImage the running binary sits on a temporary mount that
    // goes away on exit, so relaunch the AppImage file itself.
    // The Epic exchange code works once, so it is left out; the EOS SDK then
    // tries its saved login, and unlocks wait in the queue if that fails.
    const args = stripOneTimeArgs(process.argv.slice(1));
    app.relaunch(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE, args } : { args });
    app.exit(0);
    return true;
  });
  ipcMain.handle('desktop:quit', (e) => {
    if (!fromGame(e)) return false;
    app.quit();
    return true;
  });
  // One unlock call for every store. Returns true when Steam unlocked it or
  // Epic sent or queued it.
  const unlockAchievement = (e, id) => {
    if (!fromGame(e) || typeof id !== 'string' || !ACHIEVEMENTS.has(id)) return false;
    let ok = false;
    if (steam) {
      try { ok = steam.achievement.isActivated(id) || !!steam.achievement.activate(id); } catch { /* ignore */ }
    }
    if (epic && epic.unlock(id)) ok = true;
    return ok;
  };
  ipcMain.handle('achievement', unlockAchievement);
  ipcMain.handle('steam:achievement', unlockAchievement); // older preload name
}

// ------------------------------------------------------------------ start
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });

  // The game has no text fields: turn the spell checker off as soon as the
  // session exists, before it starts downloading a dictionary.
  app.on('session-created', (s) => {
    try { s.setSpellCheckerEnabled(false); } catch { /* ignore */ }
    if (process.platform !== 'darwin') { try { s.setSpellCheckerLanguages([]); } catch { /* ignore */ } }
  });

  app.whenReady().then(() => {
    protocol.handle('app', serveGameFile);

    // Only pointer lock (mouse look) and fullscreen are ever granted.
    const allowed = new Set(['pointerLock', 'fullscreen']);
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
      cb(allowed.has(permission) && String(details.requestingUrl || '').startsWith(`${ORIGIN}/`));
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => allowed.has(permission) && origin === ORIGIN);

    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'windowMenu' },
      ]));
    } else {
      Menu.setApplicationMenu(null);
    }

    initSteam();
    initEpic();
    registerIpc();
    createWindow();

    app.on('activate', () => { if (!win) createWindow(); });
  });

  app.on('before-quit', () => writeConfig(config));
  app.on('will-quit', () => { if (epic) epic.shutdown(); });
  app.on('window-all-closed', () => app.quit());
}
