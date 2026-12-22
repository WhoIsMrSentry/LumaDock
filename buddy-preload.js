// The buddy layer (buddy.html): Robo out of the island, the frame that shows what he looks at, and his card.
const { contextBridge, ipcRenderer } = require('electron');
const subscribe = (channel, callback) => { const fn = (_e, data) => callback(data); ipcRenderer.on(channel, fn); return () => ipcRenderer.removeListener(channel, fn); };
contextBridge.exposeInMainWorld('buddy', {
  i18nBundle: () => ipcRenderer.sendSync('i18n:get-bundle'),
  i18nSetLang: lang => ipcRenderer.invoke('i18n:set-lang', lang),
  onI18nChanged: callback => subscribe('i18n:lang-changed', callback),
  onState: callback => subscribe('buddy:state', callback),
  onMove: callback => subscribe('buddy:move', callback),
  onLens: callback => subscribe('buddy:lens', callback),
  onProgress: callback => subscribe('buddy:progress', callback),
  ask: (kind, text) => ipcRenderer.invoke('buddy:ask', { kind, text }),
  ocr: (copy = true) => ipcRenderer.invoke('buddy:ocr', { copy }),
  apply: () => ipcRenderer.invoke('buddy:apply'),
  copy: text => ipcRenderer.send('buddy:copy', text),
  interactive: on => ipcRenderer.send('buddy:interactive', !!on),
  landed: speed => ipcRenderer.send('buddy:landed', speed),
  letGo: () => ipcRenderer.send('buddy:let-go'),
  arrived: () => ipcRenderer.send('buddy:arrived'),
  home: () => ipcRenderer.send('buddy:home'),
  // living on the taskbar (desk.html, desk-main.cjs)
  onDeskState: callback => subscribe('desk:state', callback),
  onDeskShow: callback => subscribe('desk:show', callback),
  onDeskHide: callback => subscribe('desk:hide', callback),
  onDeskCursor: callback => subscribe('desk:cursor', callback),
  deskReady: () => ipcRenderer.send('desk:ready'),
  deskShown: () => ipcRenderer.send('desk:shown'),
  deskRects: (rects, x) => ipcRenderer.send('desk:rects', rects, x),
  deskHold: on => ipcRenderer.send('desk:hold', Boolean(on)),
  deskGrab: at => ipcRenderer.send('desk:grab', at),
  deskDrop: () => ipcRenderer.send('desk:drop'),
  deskTouch: how => ipcRenderer.send('desk:touch', String(how)),
  deskMenu: id => ipcRenderer.send('desk:menu', String(id))
});
