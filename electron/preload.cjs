// Context-isolated, sandboxed preload: exposes narrow, promise-based APIs to the page.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// Semantic Vision
const callV = ch => (...args) => ipcRenderer.invoke('vision:' + ch, ...args);
const V = {};
for (const ch of ['list', 'location', 'install', 'update', 'installFile', 'setEnabled', 'uninstall', 'uninstallAll', 'verify', 'clearCache', 'plan', 'saveScene', 'loadScene', 'exportJson', 'importJson', 'moveStorage', 'resetStorage', 'openFolder', 'netStats', 'memory', 'nativeOcr', 'nativeCancel']) V[ch] = callV(ch);
V.onEvent = fn => { const h = (_e, ev) => fn(ev); ipcRenderer.on('vision:event', h); return () => ipcRenderer.removeListener('vision:event', h); };
contextBridge.exposeInMainWorld('T17VisionHost', Object.freeze(V));

// Image Harvester
const callH = ch => (...args) => ipcRenderer.invoke('harvester:' + ch, ...args);
const H = {};
for (const ch of ['init', 'saveConfig', 'start', 'pause', 'stop', 'resume', 'retry', 'setFilters', 'setDownload', 'download', 'state', 'sessions', 'openSession', 'deleteSession', 'readImage', 'pickFolder', 'importList', 'exportConfig', 'importConfig', 'showFile', 'openRoot', 'cacheInfo', 'clearCache', 'removeImages']) H[ch] = callH(ch);
H.onEvent = fn => { const h = (_e, payload) => fn(payload); ipcRenderer.on('harvester:event', h); return () => ipcRenderer.removeListener('harvester:event', h); };
H.previewUrl = sha => /^[0-9a-f]{64}$/.test(String(sha)) ? 't17h://img/' + sha : '';
contextBridge.exposeInMainWorld('T17Harvester', Object.freeze(H));

// Project files (.t17proj): save / open / recent list / unsaved-changes guard
const callP = ch => (...args) => ipcRenderer.invoke('project:' + ch, ...args);
const P = {};
for (const ch of ['defaultDir', 'save', 'open', 'recent', 'clearRecent', 'setDirty', 'ask', 'closeNow', 'autosave', 'autosaveClear', 'recoveryList', 'recoveryLoad', 'recoveryDrop']) P[ch] = callP(ch);
P.onEvent = fn => { const h = (_e, ev) => fn(ev); ipcRenderer.on('project:event', h); return () => ipcRenderer.removeListener('project:event', h); };
contextBridge.exposeInMainWorld('T17ProjectHost', Object.freeze(P));

// PDF Studio: save one file, or many into a folder the user picks
const D = {};
for (const ch of ['save', 'pickDir', 'write', 'show']) D[ch] = (...args) => ipcRenderer.invoke('pdf:' + ch, ...args);
contextBridge.exposeInMainWorld('T17PdfHost', Object.freeze(D));
