'use strict';
// Every LumaDock app, registered once in ld.apps (app-registry.js). Statuses read live state lazily,
// through the window.__lumadock* hooks the feature files expose, so this file has no load-order traps.
(function registerApps() {
  const reg = window.ld?.apps;
  if (!reg) return;
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const tn = (key, n, params) => (window.__lumadockTn ? window.__lumadockTn(key, n, params) : key);
  const loc = () => (window.__lumadockLocale ? window.__lumadockLocale() : 'en-US');
  const short = (value, max) => { const s = String(value || ''); return s.length > max ? s.slice(0, max - 1) + '…' : s; };
  const bytes = b => (b >= 1048576 ? `${(b / 1048576).toFixed(1)}M` : b >= 1024 ? `${Math.round(b / 1024)}K` : `${b || 0}B`);
  const agent = () => window.__lumadockAgentTop?.() || null;
  /* global spotifyState, spotifyConnected */
  const music = () => (typeof spotifyState !== 'undefined' ? spotifyState : {});
  const musicOn = () => (typeof spotifyConnected !== 'undefined' ? spotifyConnected : false);

  const APPS = [
    // ---- Media ----
    { id: 'spotify', order: 10, section: 'media', view: 'spotify', key: 'spotifyApp', icon: 'music', canvasIcon: 'music',
      name: 'Spotify', tint: () => window.__lumadockAlbumColour || '#1ed760',
      status: () => (music().track ? short(music().track.name, 24) : (musicOn() ? t('home.noMusic') : t('status.notConnected'))),
      live: () => (music().track && music().isPlaying ? { kind: 'media', priority: 40, text: short(music().track.name, 28) } : null) },
    { id: 'mixer', order: 20, section: 'media', group: 'everyday', view: 'mixer', key: 'mixerApp', icon: 'mixer', canvasIcon: 'mixer',
      name: () => t('appsDir.mixerName'), tint: '#7fd8ff',
      status: () => (window.__lumadockContextState?.()?.ducked ? t('studio.duckShort') : t('studio.mixerShort')) },

    // ---- AI ----
    { id: 'claude', order: 10, section: 'ai', key: 'monitor_claudecode', icon: 'ai', canvasIcon: 'terminal', aliases: ['ai', 'monitor'], canDisable: false,
      name: () => t('appsDir.aiName'), run: provider => window.__lumadockOpenAgent?.(provider),
      tint: () => { const p = agent(); return p ? window.__lumadockAgentColour?.(p.state) || '#c6e994' : '#c6e994'; },
      status: () => { const p = agent(); return p ? `${p.name} · ${p.detail || window.__lumadockAgentLabel?.(p.state) || ''}` : 'Claude, Codex, Gemini'; },
      live: () => { const p = agent(); if (!p) return null; const ask = p.permission || p.state === 'question';
        return { kind: 'agent', priority: ask ? 100 : p.state === 'error' ? 90 : p.state === 'running' ? 60 : 20, text: p.detail || p.name, state: p.state }; } },
    { id: 'relay', order: 20, section: 'ai', view: 'relay', key: 'relayApp', icon: 'relay', canvasIcon: 'shield',
      name: () => t('appsDir.relayName'), tint: '#ffd166', status: () => t('appsDir.relayShort') },

    // ---- Shelf ----
    { id: 'tray', order: 10, section: 'shelf', view: 'tray', key: 'trayApp', icon: 'shelf', canvasIcon: 'tray',
      name: () => t('appsDir.trayName'), tint: '#7ab8ff',
      status: () => { const n = window.__lumadockTrayCount?.() || 0; return n ? tn('monitor.files', n) : t('appsDir.trayShort'); } },
    { id: 'clips', order: 20, section: 'shelf', view: 'clips', key: 'clipsApp', icon: 'clips', canvasIcon: 'copy',
      name: () => t('appsDir.clipsName'), tint: '#5ad1c4', status: () => t('appsDir.clipsShort') },
    { id: 'note', order: 30, section: 'shelf', view: 'note', key: 'noteApp', icon: 'note', canvasIcon: 'note',
      name: () => t('appsDir.noteName'), tint: '#ffd166', status: () => t('appsDir.noteShort') },

    // ---- Tools: developer ----
    { id: 'github', order: 10, group: 'dev', view: 'github', key: 'githubApp', icon: 'github', canvasIcon: 'github', aliases: ['dev'],
      name: () => t('appsDir.githubName'), tint: '#c6e994',
      status: () => { const gh = window.__lumadockGitHubData?.(), git = window.__lumadockGit?.();
        return gh?.ok ? `${gh.currentStreak || 0}d streak · ${(gh.prs || []).length} PR` : (git ? git.branch : 'Streak, PR, Git'); } },
    { id: 'ports', order: 20, group: 'dev', view: 'ports', key: 'portsApp', icon: 'ports', canvasIcon: 'ports',
      name: () => t('appsDir.portsName'), tint: '#ff9d6c',
      status: () => { const p = window.__lumadockPorts?.() || []; return p.length ? `${p.length} ports` : t('appsDir.portsShort'); } },
    { id: 'devtools', order: 30, group: 'dev', view: 'devtools', key: 'devtoolsApp', icon: 'devtools', canvasIcon: 'devtools',
      name: () => t('appsDir.devtoolsName'), tint: '#b98cff', status: () => t('appsDir.devtoolsShort') },
    { id: 'vault', order: 40, group: 'dev', view: 'vault', key: 'vaultApp', icon: 'vault', canvasIcon: 'vault',
      name: () => t('appsDir.vaultName'), tint: '#38f8b2', status: () => t('appsDir.vaultShort') },
    { id: 'command', order: 50, group: 'dev', view: 'command', key: 'commandApp', icon: 'command', canvasIcon: 'command',
      name: () => t('appsDir.commandName'), tint: '#c6e994', status: 'Ctrl+Alt+Space' },

    // ---- Tools: screen ----
    { id: 'studio', order: 10, group: 'screen', view: 'studio', key: 'studioApp', icon: 'studio', canvasIcon: 'pin',
      name: () => t('appsDir.studioName'), tint: '#ff9a9e', status: () => t('appsDir.studioShort') },
    { id: 'picker', order: 20, group: 'screen', key: 'pickerApp', icon: 'picker', canvasIcon: 'picker',
      name: () => t('appsDir.pickerName'), run: () => window.__lumadockPickColor?.(),
      tint: () => window.__lumadockLastColour?.() || '#ff85b3', status: () => window.__lumadockLastColour?.() || t('home.pickScreenColor') },

    // ---- Tools: everyday ----
    { id: 'focus', order: 10, group: 'everyday', view: 'focus', key: 'focusApp', icon: 'timer', canvasIcon: 'timer',
      name: () => t('appsDir.focusName'), tint: '#ffb35c',
      status: () => { const f = window.__lumadockFocus; return f?.active() ? f.label() : t('appsDir.focusShort'); },
      live: () => { const f = window.__lumadockFocus; return f?.active() ? { kind: 'timer', priority: 70, text: f.label() } : null; } },
    { id: 'net', order: 20, group: 'everyday', view: 'net', key: 'netApp', icon: 'net', canvasIcon: 'net', aliases: ['cpu'],
      name: () => t('appsDir.sysNetName'), tint: '#5ef2b6',
      status: () => { const st = window.__lumadockStats?.(), tel = window.__lumadockTelemetry?.();
        return st && tel ? `${st.cpuPct}% CPU · ${st.memPct}% RAM · D ${bytes(tel.rxBps)}` : 'System & Net'; } },
    { id: 'weather', order: 30, group: 'everyday', view: 'weather', key: 'weatherApp', icon: 'weather', canvasIcon: 'weather',
      name: () => t('appsDir.weatherName'), tint: '#ffd470',
      status: () => { const wx = window.__lumadockWeather?.(); return wx ? `${wx.temp}° ${wx.place}` : t('weatherPage.noCityShort'); } },
    { id: 'market', order: 40, group: 'everyday', view: 'market', key: 'marketApp', icon: 'market', canvasIcon: 'market',
      name: () => t('appsDir.marketName'), tint: '#a8ff78',
      status: () => { const m = window.__lumadockMarket?.()?.items?.[0]; return m ? `${m.pair} ${m.symbol}${m.price}` : 'FX & Crypto'; } },
    { id: 'translate', order: 50, group: 'everyday', view: 'translate', key: 'translateApp', icon: 'translate', canvasIcon: 'translate',
      name: () => t('appsDir.translateName'), tint: '#7fb2ff', status: () => t('appsDir.translateShort') },
    { id: 'clock', order: 60, group: 'everyday', view: 'focus', key: 'clockApp', icon: 'clock', canvasIcon: 'clock',
      name: () => t('home.appsLabels.clock'), tint: '#8ab4ff',
      status: () => new Date().toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) },

    // ---- System ----
    { id: 'settings', order: 90, section: 'system', view: 'settings', key: 'settingsApp', icon: 'settings', canvasIcon: 'gear',
      canDisable: false, name: () => t('home.appsLabels.settings'), tint: '#b9c2b4', status: () => t('home.colorsSoundMore') }
  ];
  for (const app of APPS) reg.register({ section: 'tools', ...app });
})();
