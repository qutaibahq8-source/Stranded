// Desktop (Electron) integration. Everything here is a no-op in a browser.
//
// The desktop shell's preload script exposes window.strandedDesktop. When it
// is present, saves go to files (so Steam Cloud can sync them), the menus get
// "Quit to desktop", and story moments unlock Steam achievements.

export const DESK = globalThis.strandedDesktop || null;

// Running config as it was when the game started. VSync is applied by the
// shell at launch, so this is what is in effect now even if the saved value
// has since changed.
export const DESK_BOOT = (() => {
  if (!DESK) return null;
  try { return DESK.config() || null; } catch { return null; }
})();

// Storage with the same shape as the browser path in main.js.
export function desktopStore() {
  if (!DESK?.storage) return null;
  const s = DESK.storage;
  return {
    get(k) { try { return s.get(k) ?? null; } catch { return null; } },
    set(k, v) { try { return !!s.set(k, v); } catch { return false; } },
    del(k) { try { s.del(k); } catch { /* ignore */ } },
  };
}

function unlock(id) {
  if (!DESK?.achievement) return;
  try { DESK.achievement(id).catch(() => {}); } catch { /* ignore */ }
}

export function installDesktop(G) {
  if (!DESK) return;
  const bus = G.bus;

  bus.on('plane:installed', () => {
    unlock('ACH_FIRST_PART');
    if (G.plane?.allInstalled?.()) unlock('ACH_ALL_PARTS');
  });
  bus.on('campfire:built', () => unlock('ACH_CAMPFIRE'));
  bus.on('fish:caught', ({ weight, speciesCount, speciesTotal } = {}) => {
    unlock('ACH_FIRST_FISH');
    if (speciesCount >= speciesTotal) unlock('ACH_ALL_FISH');
    if (weight >= 15) unlock('ACH_BIG_FISH');
  });
  bus.on('poi:discovered', ({ count, total } = {}) => { if (count >= total) unlock('ACH_EXPLORER'); });
  bus.on('ai:killed', ({ agent } = {}) => { if (agent?.role === 'boss') unlock('ACH_BOSS'); });
  bus.on('plane:escaped', () => {
    unlock('ACH_ESCAPE');
    if (G.settings?.difficulty === 'hardcore') unlock('ACH_ESCAPE_HARDCORE');
    if ((G.stats?.smugglersKilled | 0) === 0) unlock('ACH_PACIFIST');
  });

  // Save a game in progress before the shell restarts or quits.
  const saveIfPlaying = () => { try { G.save?.(); } catch { /* ignore */ } }; // no-op outside a game
  bus.on('ui:desktopRestart', () => { saveIfPlaying(); DESK.restart(); });
  bus.on('ui:desktopQuit', () => { saveIfPlaying(); DESK.quit(); });
}
