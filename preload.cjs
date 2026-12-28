const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tvbox', {
  read: (address, userAgent) => ipcRenderer.invoke('tvbox:read', address, userAgent),
  open: kind => ipcRenderer.invoke('tvbox:open', kind),
  fullscreen: enabled => ipcRenderer.invoke('tvbox:fullscreen', enabled),
  onScreenChange: callback => ipcRenderer.on('tvbox:screen-change', (_, active) => callback(active)),
});
