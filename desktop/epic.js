// Epic Games Store achievements through the EOS SDK (Epic Online Services).
//
// Epic has no Web API for achievements, so this talks to the EOS SDK's own
// runtime library (EOSSDK-Win64-Shipping.dll / libEOSSDK-Mac-Shipping.dylib),
// loaded at run time through the koffi FFI module. No compiler or native
// addon build is needed: drop the library from your EOS SDK download into
// desktop/eos/ before packaging (see EPIC.md).
//
// Flow, when the Epic Games Launcher starts the game:
//   launcher passes -AUTH_PASSWORD=<exchange code> -AUTH_TYPE=exchangecode
//   -epicsandboxid=<sandbox> [-epicdeploymentid=<deployment>]
//   EOS_Auth_Login (exchange code)        -> Epic Account ID
//   EOS_Auth_CopyIdToken                   -> ID token (JWT)
//   EOS_Connect_Login (EPIC_ID_TOKEN)      -> Product User ID
//     (EOS_Connect_CreateUser the first time a player is seen)
//   EOS_Achievements_UnlockAchievements    -> unlocked
//
// Everything is optional and silent: without the launcher's exchange code,
// a complete config or the SDK library, Epic support stays off and the game
// runs normally. Unlocks that can't be sent yet are kept in
// userData/epic-pending.json and sent after the next successful login.
// Secrets (client secret, exchange code, tokens) are never logged.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Struct layouts and API versions match the EOS SDK C headers
// (eos_init.h, eos_types.h, eos_auth_types.h, eos_connect_types.h,
// eos_achievements_types.h). Newer SDK libraries accept these versions.
const API = {
  INITIALIZE: 5,
  PLATFORM_OPTIONS: 15,
  AUTH_CREDENTIALS: 4,
  AUTH_LOGIN: 3,
  AUTH_COPYIDTOKEN: 1,
  CONNECT_CREDENTIALS: 1,
  CONNECT_LOGIN: 2,
  CONNECT_CREATEUSER: 1,
  CONNECT_ADDNOTIFYAUTHEXPIRATION: 1,
  ACHIEVEMENTS_UNLOCK: 1,
};
const R = { Success: 0, NoConnection: 1, InvalidUser: 3, InvalidAuth: 4, TooManyRequests: 8, AlreadyConfigured: 15, NotFound: 18, TimedOut: 27 };
const LCT_ExchangeCode = 1;
const LCT_PersistentAuth = 2;
const ECT_EPIC_ID_TOKEN = 16;
const SCOPES = { basic_profile: 1, friends_list: 2, presence: 4, friends_management: 8, email: 16, country: 32 };
const PF_DISABLE_OVERLAY = 2;
const PF_DISABLE_SOCIAL_OVERLAY = 4;

const LIB_NAME = {
  win32: 'EOSSDK-Win64-Shipping.dll',
  darwin: 'libEOSSDK-Mac-Shipping.dylib',
  linux: 'libEOSSDK-Linux-Shipping.so',
};

const TICK_MS = 100;
const OP_TIMEOUT_MS = 90 * 1000;
const RETRY_MIN_MS = 30 * 1000;
const RETRY_MAX_MS = 10 * 60 * 1000;

// ------------------------------------------------------------ arguments
// Launcher arguments look like -AUTH_PASSWORD=xyz (one dash). Accept one or
// two dashes and any letter case for the names.
function launcherArgs(argv) {
  const out = {};
  for (const a of argv) {
    const m = /^--?([A-Za-z_]+)(?:=(.*))?$/.exec(String(a));
    if (m) out[m[1].toLowerCase()] = m[2] ?? true;
  }
  return out;
}

// Arguments to drop when the game restarts itself: an exchange code works once.
function stripOneTimeArgs(argv) {
  return argv.filter((a) => !/^--?AUTH_PASSWORD=/i.test(String(a)));
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

// --------------------------------------------------------------- Epic
function createEpic({ app, allowed, argv = process.argv, env = process.env, baseDir = __dirname, log = () => {}, retryMs = RETRY_MIN_MS }) {
  const status = { enabled: false, launchedByEpic: false, loggedIn: false, pending: 0, reason: 'not launched from the Epic Games Launcher' };
  const pendingFile = () => path.join(app.getPath('userData'), 'epic-pending.json');
  const pending = new Set();
  let cfg = null;
  let eos = null; // { lib functions, structs, callbacks }
  let platform = null, hAuth = null, hConnect = null, hAch = null;
  let tickTimer = null, retryTimer = null, watchdog = null, laterTimer = null;
  let epicAccountId = null, productUserId = null;
  let busy = false, retryDelay = retryMs, expiryHooked = false, shuttingDown = false;
  let resolveOp = null;

  // ---- pending queue
  function loadPending() {
    const d = readJson(pendingFile());
    if (d && Array.isArray(d.ids)) for (const id of d.ids) if (allowed.has(id)) pending.add(id);
    status.pending = pending.size;
  }
  function savePending() {
    status.pending = pending.size;
    try {
      if (pending.size) writeAtomic(pendingFile(), JSON.stringify({ v: 1, ids: [...pending] }));
      else fs.rmSync(pendingFile(), { force: true });
    } catch { /* ignore */ }
  }

  // ---- config: epic.json < env < launcher arguments
  function readConfig() {
    const args = launcherArgs(argv);
    const candidates = [
      env.STRANDED_EPIC_CONFIG,
      app.isPackaged ? path.join(process.resourcesPath || '', 'epic.json') : null,
      path.join(baseDir, 'epic.json'),
    ].filter(Boolean);
    let file = {};
    for (const f of candidates) { const d = readJson(f); if (d && typeof d === 'object') { file = d; break; } }
    const pick = (...vals) => vals.find((v) => typeof v === 'string' && v.trim()) ?? '';
    const sandboxId = pick(typeof args.epicsandboxid === 'string' ? args.epicsandboxid : '', env.STRANDED_EPIC_SANDBOX_ID, file.sandboxId);
    const deployments = file.deployments && typeof file.deployments === 'object' ? file.deployments : {};
    const c = {
      productId: pick(env.STRANDED_EPIC_PRODUCT_ID, file.productId),
      sandboxId,
      deploymentId: pick(typeof args.epicdeploymentid === 'string' ? args.epicdeploymentid : '', env.STRANDED_EPIC_DEPLOYMENT_ID, deployments[sandboxId], file.deploymentId),
      clientId: pick(env.STRANDED_EPIC_CLIENT_ID, file.clientId),
      clientSecret: pick(env.STRANDED_EPIC_CLIENT_SECRET, file.clientSecret),
      exchangeCode: pick(typeof args.auth_password === 'string' && String(args.auth_type || '').toLowerCase() === 'exchangecode' ? args.auth_password : '', env.STRANDED_EPIC_EXCHANGE_CODE),
      launchedByEpic: !!(args.epicportal || args.auth_password || args.epicapp),
      sdkPath: pick(env.STRANDED_EPIC_SDK, file.sdkPath),
      scopes: Array.isArray(file.scopes) ? file.scopes : ['basic_profile'],
      achievements: file.achievements && typeof file.achievements === 'object' ? file.achievements : {},
      overlay: file.overlay === true,
    };
    return c;
  }

  function findLibrary() {
    const name = LIB_NAME[process.platform];
    const list = [
      cfg.sdkPath,
      name && app.isPackaged ? path.join(process.resourcesPath || '', 'eos', name) : null,
      name ? path.join(baseDir, 'eos', name) : null,
    ].filter(Boolean);
    return list.find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } }) || null;
  }

  // ---- FFI bindings
  function bind(libPath) {
    // eslint-disable-next-line global-require
    const koffi = require('koffi');
    const lib = koffi.load(libPath);
    const S = {};
    S.ClientCredentials = koffi.struct('EOS_Platform_ClientCredentials', { ClientId: 'const char *', ClientSecret: 'const char *' });
    S.InitializeOptions = koffi.struct('EOS_InitializeOptions', {
      ApiVersion: 'int32', AllocateMemoryFunction: 'void *', ReallocateMemoryFunction: 'void *', ReleaseMemoryFunction: 'void *',
      ProductName: 'const char *', ProductVersion: 'const char *', Reserved: 'void *', SystemInitializeOptions: 'void *', OverrideThreadAffinity: 'void *',
    });
    S.PlatformOptions = koffi.struct('EOS_Platform_Options', {
      ApiVersion: 'int32', Reserved: 'void *', ProductId: 'const char *', SandboxId: 'const char *',
      ClientCredentials: 'EOS_Platform_ClientCredentials', bIsServer: 'int32', EncryptionKey: 'const char *',
      OverrideCountryCode: 'const char *', OverrideLocaleCode: 'const char *', DeploymentId: 'const char *', Flags: 'uint64',
      CacheDirectory: 'const char *', TickBudgetInMilliseconds: 'uint32', RTCOptions: 'void *',
      IntegratedPlatformOptionsContainerHandle: 'void *', SystemSpecificOptions: 'void *', TaskNetworkTimeoutSeconds: 'void *',
    });
    S.AuthCredentials = koffi.struct('EOS_Auth_Credentials', {
      ApiVersion: 'int32', Id: 'const char *', Token: 'const char *', Type: 'int32', SystemAuthCredentialsOptions: 'void *', ExternalType: 'int32',
    });
    S.AuthLoginOptions = koffi.struct('EOS_Auth_LoginOptions', { ApiVersion: 'int32', Credentials: 'EOS_Auth_Credentials *', ScopeFlags: 'int32', LoginFlags: 'uint64' });
    S.AuthLoginInfo = koffi.struct('EOS_Auth_LoginCallbackInfo', {
      ResultCode: 'int32', ClientData: 'void *', LocalUserId: 'void *', PinGrantInfo: 'void *', ContinuanceToken: 'void *',
      AccountFeatureRestrictedInfo_DEPRECATED: 'void *', SelectedAccountId: 'void *',
    });
    S.CopyIdTokenOptions = koffi.struct('EOS_Auth_CopyIdTokenOptions', { ApiVersion: 'int32', AccountId: 'void *' });
    S.IdToken = koffi.struct('EOS_Auth_IdToken', { ApiVersion: 'int32', AccountId: 'void *', JsonWebToken: 'const char *' });
    S.ConnectCredentials = koffi.struct('EOS_Connect_Credentials', { ApiVersion: 'int32', Token: 'const char *', Type: 'int32' });
    S.ConnectLoginOptions = koffi.struct('EOS_Connect_LoginOptions', { ApiVersion: 'int32', Credentials: 'EOS_Connect_Credentials *', UserLoginInfo: 'void *' });
    S.ConnectLoginInfo = koffi.struct('EOS_Connect_LoginCallbackInfo', { ResultCode: 'int32', ClientData: 'void *', LocalUserId: 'void *', ContinuanceToken: 'void *' });
    S.CreateUserOptions = koffi.struct('EOS_Connect_CreateUserOptions', { ApiVersion: 'int32', ContinuanceToken: 'void *' });
    S.CreateUserInfo = koffi.struct('EOS_Connect_CreateUserCallbackInfo', { ResultCode: 'int32', ClientData: 'void *', LocalUserId: 'void *' });
    S.AuthExpirationOptions = koffi.struct('EOS_Connect_AddNotifyAuthExpirationOptions', { ApiVersion: 'int32' });
    S.AuthExpirationInfo = koffi.struct('EOS_Connect_AuthExpirationCallbackInfo', { ClientData: 'void *', LocalUserId: 'void *' });
    S.UnlockOptions = koffi.struct('EOS_Achievements_UnlockAchievementsOptions', { ApiVersion: 'int32', UserId: 'void *', AchievementIds: 'const char **', AchievementsCount: 'uint32' });
    S.UnlockInfo = koffi.struct('EOS_Achievements_OnUnlockAchievementsCompleteCallbackInfo', { ResultCode: 'int32', ClientData: 'void *', UserId: 'void *', AchievementsCount: 'uint32' });

    // Every completion callback takes one pointer to its info struct.
    const Cb = koffi.proto('void EOS_StrandedCallback(void *Data)');
    const f = {
      Initialize: lib.func('int32 EOS_Initialize(const EOS_InitializeOptions *Options)'),
      Shutdown: lib.func('int32 EOS_Shutdown()'),
      PlatformCreate: lib.func('void *EOS_Platform_Create(const EOS_Platform_Options *Options)'),
      PlatformRelease: lib.func('void EOS_Platform_Release(void *Handle)'),
      PlatformTick: lib.func('void EOS_Platform_Tick(void *Handle)'),
      GetAuth: lib.func('void *EOS_Platform_GetAuthInterface(void *Handle)'),
      GetConnect: lib.func('void *EOS_Platform_GetConnectInterface(void *Handle)'),
      GetAchievements: lib.func('void *EOS_Platform_GetAchievementsInterface(void *Handle)'),
      AuthLogin: lib.func('void EOS_Auth_Login(void *Handle, const EOS_Auth_LoginOptions *Options, void *ClientData, EOS_StrandedCallback *Cb)'),
      AuthCopyIdToken: lib.func('int32 EOS_Auth_CopyIdToken(void *Handle, const EOS_Auth_CopyIdTokenOptions *Options, _Out_ void **OutIdToken)'),
      AuthIdTokenRelease: lib.func('void EOS_Auth_IdToken_Release(void *IdToken)'),
      ConnectLogin: lib.func('void EOS_Connect_Login(void *Handle, const EOS_Connect_LoginOptions *Options, void *ClientData, EOS_StrandedCallback *Cb)'),
      ConnectCreateUser: lib.func('void EOS_Connect_CreateUser(void *Handle, const EOS_Connect_CreateUserOptions *Options, void *ClientData, EOS_StrandedCallback *Cb)'),
      ConnectAddNotifyAuthExpiration: lib.func('uint64 EOS_Connect_AddNotifyAuthExpiration(void *Handle, const EOS_Connect_AddNotifyAuthExpirationOptions *Options, void *ClientData, EOS_StrandedCallback *Cb)'),
      Unlock: lib.func('void EOS_Achievements_UnlockAchievements(void *Handle, const EOS_Achievements_UnlockAchievementsOptions *Options, void *ClientData, EOS_StrandedCallback *Cb)'),
    };
    // One long-lived callback per operation type. Operations run one at a
    // time, so the active handler is simply whatever is waiting now.
    const handlers = {};
    const cb = {};
    for (const [name, type] of [['authLogin', S.AuthLoginInfo], ['connectLogin', S.ConnectLoginInfo], ['createUser', S.CreateUserInfo], ['unlock', S.UnlockInfo], ['expiry', S.AuthExpirationInfo]]) {
      cb[name] = koffi.register((ptr) => {
        let info = null;
        try { info = koffi.decode(ptr, type); } catch { info = null; }
        const h = handlers[name];
        if (name !== 'expiry') handlers[name] = null;
        if (h) { try { h(info); } catch (err) { log(`epic: ${name} handler failed: ${err && err.message}`); } }
      }, koffi.pointer(Cb));
    }
    const decode = (ptr, type) => koffi.decode(ptr, type);
    return { koffi, lib, S, f, cb, handlers, decode };
  }

  // ---- one operation at a time, with a watchdog
  function op(name, start) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (info) => { if (done) return; done = true; clearTimeout(watchdog); watchdog = null; resolveOp = null; resolve(info); };
      resolveOp = () => finish(null);
      eos.handlers[name] = finish;
      watchdog = setTimeout(() => { eos.handlers[name] = null; finish({ ResultCode: R.TimedOut, timedOutLocally: true }); }, OP_TIMEOUT_MS);
      try { start(); } catch (err) { eos.handlers[name] = null; finish({ ResultCode: -1, error: String(err && err.message || err) }); }
    });
  }

  // Run again shortly when another operation is in progress.
  function later(what) {
    if (shuttingDown || laterTimer) return;
    laterTimer = setTimeout(() => { laterTimer = null; what(); }, 1000);
    if (laterTimer.unref) laterTimer.unref();
  }

  function scheduleRetry(what) {
    if (shuttingDown) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { retryTimer = null; what(); }, retryDelay);
    if (retryTimer.unref) retryTimer.unref();
    retryDelay = Math.min(RETRY_MAX_MS, retryDelay * 2);
  }

  // ---- login chain
  async function login() {
    if (shuttingDown) return;
    if (busy) { later(login); return; }
    busy = true;
    try {
      if (!epicAccountId) {
        const useCode = !!cfg.exchangeCode;
        const creds = { ApiVersion: API.AUTH_CREDENTIALS, Id: null, Token: useCode ? cfg.exchangeCode : null, Type: useCode ? LCT_ExchangeCode : LCT_PersistentAuth, SystemAuthCredentialsOptions: null, ExternalType: 0 };
        const scope = cfg.scopes.reduce((m, s) => m | (SCOPES[String(s).toLowerCase()] || 0), 0) || SCOPES.basic_profile;
        const info = await op('authLogin', () => eos.f.AuthLogin(hAuth, { ApiVersion: API.AUTH_LOGIN, Credentials: creds, ScopeFlags: scope, LoginFlags: 0 }, null, eos.cb.authLogin));
        cfg.exchangeCode = ''; // single use
        if (!info || info.ResultCode !== R.Success || !info.LocalUserId) {
          status.reason = `Epic account login failed (${info ? info.ResultCode : 'no result'})`;
          // A used or missing exchange code can't be retried; persistent auth can.
          if (info && [R.NoConnection, R.TimedOut, R.TooManyRequests].includes(info.ResultCode)) scheduleRetry(login);
          return;
        }
        epicAccountId = info.LocalUserId;
      }
      await connectLogin();
    } finally {
      busy = false;
    }
    flush();
  }

  async function connectLogin() {
    const out = [null];
    const rc = eos.f.AuthCopyIdToken(hAuth, { ApiVersion: API.AUTH_COPYIDTOKEN, AccountId: epicAccountId }, out);
    if (rc !== R.Success || !out[0]) { status.reason = `Epic ID token unavailable (${rc})`; scheduleRetry(login); return; }
    let jwt = '';
    try { jwt = eos.decode(out[0], eos.S.IdToken).JsonWebToken || ''; } finally { eos.f.AuthIdTokenRelease(out[0]); }
    if (!jwt) { status.reason = 'Epic ID token empty'; scheduleRetry(login); return; }
    let info = await op('connectLogin', () => eos.f.ConnectLogin(hConnect, { ApiVersion: API.CONNECT_LOGIN, Credentials: { ApiVersion: API.CONNECT_CREDENTIALS, Token: jwt, Type: ECT_EPIC_ID_TOKEN }, UserLoginInfo: null }, null, eos.cb.connectLogin));
    jwt = '';
    if (info && info.ResultCode === R.InvalidUser && info.ContinuanceToken) {
      // First time this Epic account plays: create its Product User ID.
      const token = info.ContinuanceToken;
      info = await op('createUser', () => eos.f.ConnectCreateUser(hConnect, { ApiVersion: API.CONNECT_CREATEUSER, ContinuanceToken: token }, null, eos.cb.createUser));
    }
    if (!info || info.ResultCode !== R.Success || !info.LocalUserId) {
      status.loggedIn = false;
      status.reason = `EOS Connect login failed (${info ? info.ResultCode : 'no result'})`;
      scheduleRetry(login);
      return;
    }
    productUserId = info.LocalUserId;
    status.loggedIn = true;
    status.reason = '';
    retryDelay = retryMs;
    if (!expiryHooked) {
      expiryHooked = true;
      // Connect tokens last about an hour; log in again with a fresh ID token
      // (the SDK refreshes the Epic account token by itself).
      eos.handlers.expiry = () => { status.loggedIn = false; productUserId = null; setImmediate(login); };
      eos.f.ConnectAddNotifyAuthExpiration(hConnect, { ApiVersion: API.CONNECT_ADDNOTIFYAUTHEXPIRATION }, null, eos.cb.expiry);
    }
  }

  // ---- unlocks
  async function flush() {
    if (shuttingDown || busy || !productUserId || !pending.size) return;
    busy = true;
    const ids = [...pending];
    const epicIds = ids.map((id) => (typeof cfg.achievements[id] === 'string' && cfg.achievements[id]) || id);
    try {
      const info = await op('unlock', () => eos.f.Unlock(hAch, { ApiVersion: API.ACHIEVEMENTS_UNLOCK, UserId: productUserId, AchievementIds: epicIds, AchievementsCount: epicIds.length }, null, eos.cb.unlock));
      if (info && info.ResultCode === R.Success) {
        for (const id of ids) pending.delete(id);
        savePending();
        retryDelay = retryMs;
        status.reason = '';
        if (pending.size) setImmediate(flush); // unlocked while this one was in flight
      } else {
        status.reason = `Epic achievement unlock failed (${info ? info.ResultCode : 'no result'})`;
        if (info && (info.ResultCode === R.InvalidUser || info.ResultCode === R.InvalidAuth)) { status.loggedIn = false; productUserId = null; scheduleRetry(login); } else scheduleRetry(flush);
      }
    } finally {
      busy = false;
    }
  }

  // ---- public API
  function init() {
    try {
      cfg = readConfig();
      status.launchedByEpic = cfg.launchedByEpic || !!cfg.exchangeCode;
      if (!status.launchedByEpic) return status;
      const missing = ['productId', 'sandboxId', 'deploymentId', 'clientId', 'clientSecret'].filter((k) => !cfg[k]);
      loadPending();
      if (missing.length) { status.reason = `epic.json is missing ${missing.join(', ')}`; return status; }
      const libPath = findLibrary();
      if (!libPath) { status.reason = `EOS SDK library not found (${LIB_NAME[process.platform] || 'unsupported platform'})`; return status; }
      eos = bind(libPath);
      let rc = eos.f.Initialize({ ApiVersion: API.INITIALIZE, AllocateMemoryFunction: null, ReallocateMemoryFunction: null, ReleaseMemoryFunction: null, ProductName: 'Stranded', ProductVersion: String(app.getVersion()).replace(/[^A-Za-z0-9._ !?&()+:-]/g, '').slice(0, 64) || '1.0.0', Reserved: null, SystemInitializeOptions: null, OverrideThreadAffinity: null });
      if (rc !== R.Success && rc !== R.AlreadyConfigured) { status.reason = `EOS_Initialize failed (${rc})`; eos = null; return status; }
      platform = eos.f.PlatformCreate({
        ApiVersion: API.PLATFORM_OPTIONS, Reserved: null, ProductId: cfg.productId, SandboxId: cfg.sandboxId,
        ClientCredentials: { ClientId: cfg.clientId, ClientSecret: cfg.clientSecret }, bIsServer: 0, EncryptionKey: null,
        OverrideCountryCode: null, OverrideLocaleCode: null, DeploymentId: cfg.deploymentId,
        // The overlay hooks the renderer; like Steam's, it is left off by default.
        Flags: cfg.overlay ? 0 : (PF_DISABLE_OVERLAY | PF_DISABLE_SOCIAL_OVERLAY),
        CacheDirectory: null, TickBudgetInMilliseconds: 0, RTCOptions: null, IntegratedPlatformOptionsContainerHandle: null,
        SystemSpecificOptions: null, TaskNetworkTimeoutSeconds: null,
      });
      cfg.clientSecret = '';
      if (!platform) { status.reason = 'EOS_Platform_Create failed'; eos.f.Shutdown(); eos = null; return status; }
      hAuth = eos.f.GetAuth(platform);
      hConnect = eos.f.GetConnect(platform);
      hAch = eos.f.GetAchievements(platform);
      tickTimer = setInterval(() => { try { eos.f.PlatformTick(platform); } catch { /* ignore */ } }, TICK_MS);
      status.enabled = true;
      status.reason = 'logging in';
      login();
    } catch (err) {
      status.enabled = false;
      status.reason = `Epic disabled: ${String(err && err.message || err).slice(0, 160)}`;
      eos = null;
    }
    return status;
  }

  // Returns true when the unlock is sent now or queued for Epic.
  function unlock(id) {
    try {
      if (!status.launchedByEpic || !allowed.has(id)) return false;
      if (!pending.has(id)) { pending.add(id); savePending(); }
      if (status.enabled) flush();
      return true;
    } catch { return false; }
  }

  function shutdown() {
    shuttingDown = true;
    clearInterval(tickTimer); tickTimer = null;
    clearTimeout(retryTimer); clearTimeout(watchdog); clearTimeout(laterTimer);
    if (resolveOp) resolveOp();
    if (eos && platform) {
      try { eos.f.PlatformRelease(platform); } catch { /* ignore */ }
      try { eos.f.Shutdown(); } catch { /* ignore */ }
    }
    platform = null;
    status.enabled = false;
    status.loggedIn = false;
  }

  return { init, unlock, shutdown, status: () => ({ ...status }) };
}

module.exports = { createEpic, launcherArgs, stripOneTimeArgs };
