// Exposes the Image Harvester API to the page (context-isolated, sandboxed preload).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = ch => (...args) => ipcRenderer.invoke('harvester:' + ch, ...args);
const API = {};
for (const ch of ['init', 'saveConfig', 'start', 'pause', 'stop', 'resume', 'retry', 'setFilters', 'setDownload', 'download', 'state', 'sessions', 'openSession', 'deleteSession', 'readImage', 'pickFolder', 'importList', 'exportConfig', 'importConfig', 'showFile', 'openRoot', 'cacheInfo', 'clearCache']) API[ch] = call(ch);
API.onEvent = fn => { const h = (_e, payload) => fn(payload); ipcRenderer.on('harvester:event', h); return () => ipcRenderer.removeListener('harvester:event', h); };
API.previewUrl = sha => /^[0-9a-f]{64}$/.test(String(sha)) ? 't17h://img/' + sha : '';
contextBridge.exposeInMainWorld('T17Harvester', Object.freeze(API));
