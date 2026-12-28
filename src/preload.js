// GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  invoke: (name, arg) => ipcRenderer.invoke(name, arg),
  pcm: (ch, pcm) => ipcRenderer.send('pcm', ch, pcm),
  on: (fn) => ipcRenderer.on('event', (_e, m) => fn(m)),
});
