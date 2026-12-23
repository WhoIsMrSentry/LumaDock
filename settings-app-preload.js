// The Settings window (settings-app.html): the options that live in the island, the AI choice, our news, and your character's live face.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('settingsApp', {
  i18nBundle: () => ipcRenderer.sendSync('i18n:get-bundle'),
  i18nSetLang: lang => ipcRenderer.invoke('i18n:set-lang', lang),
  onI18nChanged: callback => { const fn = (_e, data) => callback(data); ipcRenderer.on('i18n:lang-changed', fn); return () => ipcRenderer.removeListener('i18n:lang-changed', fn); },
  get: req => ipcRenderer.invoke('settings-app:get', req),
  recording: on => ipcRenderer.send('settings-app:recording', on === true), // a new shortcut is being pressed
  theme: name => ipcRenderer.send('settings-app:theme', name),
  news: () => ipcRenderer.invoke('settings-app:news'),
  updateCheck: silent => ipcRenderer.invoke('settings-app:update-check', silent),
  updateState: () => ipcRenderer.invoke('settings-app:update-state'),
  updateInstallNow: () => ipcRenderer.invoke('updater:install-now'),
  updateSetBeta: on => ipcRenderer.invoke('updater:set-beta', on === true),
  onUpdateState: callback => { const fn = (_e, s) => callback(s); ipcRenderer.on('updater:state', fn); return () => ipcRenderer.removeListener('updater:state', fn); },
  home: () => ipcRenderer.invoke('settings-app:home'),
  connections: () => ipcRenderer.invoke('settings-app:connections'),
  connect: (id, on) => ipcRenderer.invoke('settings-app:connect', { id, on }),
  ollama: req => ipcRenderer.invoke('settings-app:ollama', req), // { do: 'look' | 'start' | 'use' | 'off' | 'pull' | 'stop' | 'address', model, url }
  permissions: { // macOS
    list: () => ipcRenderer.invoke('permissions:list'),
    request: kind => ipcRenderer.invoke('permissions:request', { kind }),
    openSettings: kind => ipcRenderer.invoke('permissions:settings', { kind })
  },
  openUrl: url => ipcRenderer.send('settings-app:open-url', url),
  // packs bought on lumadock.app (license-main.cjs)
  license: {
    get: () => ipcRenderer.invoke('license:get'),
    activate: code => ipcRenderer.invoke('license:activate', String(code || '')),
    remove: () => ipcRenderer.invoke('license:remove'),
    onChange: callback => { const fn = (_e, v) => callback(v); ipcRenderer.on('license:changed', fn); return () => ipcRenderer.removeListener('license:changed', fn); }
  },
  // AI & Chat: the same settings the project chat and Robo the buddy use (project-mode-main.js)
  ai: {
    get: check => ipcRenderer.invoke('ai-settings:get', { check: check === true }), // check: really ask Codex (can take a moment)
    setProvider: provider => ipcRenderer.invoke('ai-settings:set-provider', provider),
    setKey: (type, key) => ipcRenderer.invoke('ai-settings:set-key', { type, key }),
    clearKey: type => ipcRenderer.invoke('ai-settings:clear-key', type),
    setModel: model => ipcRenderer.invoke('ai-settings:set-model', model),
    setBaseUrl: baseUrl => ipcRenderer.invoke('ai-settings:set-base-url', baseUrl),
    test: () => ipcRenderer.invoke('ai-settings:test'),
    chatgptLogin: () => ipcRenderer.invoke('ai-settings:chatgpt-login'),
    chatgptCancel: () => ipcRenderer.invoke('ai-settings:chatgpt-cancel'),
    chatgptLogout: () => ipcRenderer.invoke('ai-settings:chatgpt-logout')
  },
  github: {
    summary: force => ipcRenderer.invoke('github:summary', { force: Boolean(force) }),
    configGet: () => ipcRenderer.invoke('github:config-get'),
    configSet: payload => ipcRenderer.invoke('github:config-set', payload)
  },
  spotify: {
    getConfig: () => ipcRenderer.invoke('spotify:get-config'),
    setClientId: id => ipcRenderer.invoke('spotify:set-client-id', id),
    addPlaylistUrl: payload => ipcRenderer.invoke('spotify:add-playlist-url', payload),
    removeCustomPlaylist: id => ipcRenderer.invoke('spotify:remove-custom-playlist', id),
    connect: opts => ipcRenderer.invoke('spotify:connect', opts),
    disconnect: () => ipcRenderer.invoke('spotify:disconnect')
  },
  onGoto: callback => { const fn = (_e, tab) => callback(tab); ipcRenderer.on('settings-app:goto', fn); return () => ipcRenderer.removeListener('settings-app:goto', fn); },
  onFace: callback => { const fn = (_e, url) => callback(url); ipcRenderer.on('settings-app:face', fn); return () => ipcRenderer.removeListener('settings-app:face', fn); }
});
