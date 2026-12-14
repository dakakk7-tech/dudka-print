const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dudka', {
  api: (method, path, body) => ipcRenderer.invoke('api', method, path, body),
  hasSession: () => ipcRenderer.invoke('session:has'),
  loginStart: () => ipcRenderer.invoke('login:start'),
  loginPoll: () => ipcRenderer.invoke('login:poll'),
  logout: () => ipcRenderer.invoke('session:clear'),
  getAutostart: () => ipcRenderer.invoke('autostart:get'),
  setAutostart: (v) => ipcRenderer.invoke('autostart:set', v),
  setPass: (p) => ipcRenderer.invoke('pass:set', p),
  attention: () => ipcRenderer.invoke('attention'),
  focus: () => ipcRenderer.invoke('focus'),
  version: () => ipcRenderer.invoke('version'),
  printHtml: (html, silent, size, device) => ipcRenderer.invoke('print:html', html, !!silent, size || null, device || ''),
  printers: () => ipcRenderer.invoke('print:printers'),
  usbDevices: () => ipcRenderer.invoke('print:usb'),
  geocode: (q) => ipcRenderer.invoke('geo', q),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => ipcRenderer.on('update', (_e, d) => cb(d)),
});
