// Bridge between the game page and the desktop shell. Runs sandboxed; only
// the functions below are visible to the page, as window.strandedDesktop.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const str = (v) => (typeof v === 'string' ? v : String(v));

contextBridge.exposeInMainWorld('strandedDesktop', {
  platform: process.platform,
  storage: {
    get: (k) => ipcRenderer.sendSync('store:get', str(k)),
    set: (k, v) => ipcRenderer.sendSync('store:set', str(k), str(v)),
    del: (k) => ipcRenderer.sendSync('store:del', str(k)),
  },
  config: () => ipcRenderer.sendSync('desktop:config'),
  setVsync: (on) => ipcRenderer.invoke('desktop:setVsync', !!on),
  setFullscreen: (on) => ipcRenderer.invoke('desktop:setFullscreen', !!on),
  restart: () => ipcRenderer.invoke('desktop:restart'),
  quit: () => ipcRenderer.invoke('desktop:quit'),
  // Unlocks on every store the game was started from (Steam and/or Epic).
  achievement: (id) => ipcRenderer.invoke('achievement', str(id)),
  steam: () => ipcRenderer.sendSync('steam:status'),
  stores: () => ipcRenderer.sendSync('store:status'),
});
