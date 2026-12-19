// Context-isolated, sandboxed preload: exposes a narrow, promise-based API to the page.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = ch => (...args) => ipcRenderer.invoke('vision:' + ch, ...args);
const V = {};
for (const ch of ['list', 'location', 'install', 'update', 'installFile', 'setEnabled', 'uninstall', 'uninstallAll', 'verify', 'clearCache', 'plan', 'saveScene', 'loadScene', 'exportJson', 'importJson', 'moveStorage', 'resetStorage', 'openFolder', 'netStats', 'memory']) V[ch] = call(ch);
V.onEvent = fn => { const h = (_e, ev) => fn(ev); ipcRenderer.on('vision:event', h); return () => ipcRenderer.removeListener('vision:event', h); };
contextBridge.exposeInMainWorld('T17VisionHost', Object.freeze(V));
