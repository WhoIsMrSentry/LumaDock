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
  const agent = () => window.__lumadockAgentTop?.() || null;
  /* global spotifyState, spotifyConnected */
  const music = () => (typeof spotifyState !== 'undefined' ? spotifyState : {});
  const musicOn = () => (typeof spotifyConnected !== 'undefined' ? spotifyConnected : false);

  const APPS = [
    // ---- Media ----
    { id: 'spotify', order: 10, section: 'media', view: 'spotify', icon: 'music',
      name: 'Spotify', tint: () => window.__lumadockAlbumColour || '#1ed760',
      status: () => (music().track ? short(music().track.name, 24) : (musicOn() ? t('home.noMusic') : t('status.notConnected'))),
      live: () => (music().track && music().isPlaying ? { kind: 'media', priority: 40, text: short(music().track.name, 28) } : null) },
    { id: 'mixer', order: 20, section: 'media', group: 'everyday', view: 'mixer', icon: 'mixer',
      name: () => t('toolPages.mixer.title'), tint: '#7fd8ff',
      status: () => (window.__lumadockContextState?.()?.ducked ? t('studio.duckShort') : t('appStatus.mixer')) },

    // ---- AI ----
    { id: 'claude', order: 10, section: 'ai', icon: 'ai', aliases: ['ai', 'monitor'], canDisable: false,
      name: () => t('appsDir.aiName'), run: provider => window.__lumadockOpenAgent?.(provider),
      tint: () => { const p = agent(); return p ? window.__lumadockAgentColour?.(p.state) || '#c6e994' : '#c6e994'; },
      status: () => { const p = agent(); return p ? `${p.name} · ${p.detail || window.__lumadockAgentLabel?.(p.state) || ''}` : t('appStatus.aiOff'); },
      live: () => { const p = agent(); if (!p) return null; const ask = p.permission || p.state === 'question';
        return { kind: 'agent', priority: ask ? 100 : p.state === 'error' ? 90 : p.state === 'running' ? 60 : 20, text: p.detail || p.name, state: p.state }; } },
    { id: 'relay', order: 20, section: 'ai', view: 'relay', icon: 'send',
      name: () => t('toolPages.relay.title'), tint: '#ffd166', status: () => t('appStatus.relay') },

    // ---- Shelf ----
    { id: 'tray', order: 10, section: 'shelf', view: 'tray', icon: 'shelf',
      name: () => t('appsDir.trayName'), tint: '#7ab8ff',
      status: () => { const n = window.__lumadockTrayCount?.() || 0; return n ? tn('monitor.files', n) : t('appsDir.trayShort'); } },
    { id: 'clips', order: 20, section: 'shelf', view: 'clips', icon: 'clips',
      name: () => t('appsDir.clipsName'), tint: '#5ad1c4', status: () => t('appsDir.clipsShort') },
    { id: 'note', order: 30, section: 'shelf', view: 'note', icon: 'note',
      name: () => t('appsDir.noteName'), tint: '#ffd166', status: () => t('appsDir.noteShort') },

    // ---- Tools: developer ----
    { id: 'github', order: 10, group: 'dev', view: 'github', icon: 'github', aliases: ['dev'],
      name: () => t('toolPages.github.title'), tint: '#c6e994',
      status: () => { const gh = window.__lumadockGitHubData?.(), git = window.__lumadockGit?.();
        return gh?.ok ? t('appStatus.github', { days: gh.currentStreak || 0, count: (gh.prs || []).length }) : (git?.branch || t('appStatus.githubOff')); } },
    { id: 'ports', order: 20, group: 'dev', view: 'ports', icon: 'ports',
      name: () => t('toolPages.ports.title'), tint: '#ff9d6c',
      status: () => { const p = window.__lumadockPorts?.() || []; return p.length ? t('appStatus.ports', { count: p.length }) : t('appStatus.portsOff'); } },
    { id: 'devtools', order: 30, group: 'dev', view: 'devtools', icon: 'devtools',
      name: () => t('toolPages.devtools.title'), tint: '#b98cff', status: () => t('appStatus.devtools') },
    { id: 'vault', order: 40, group: 'dev', view: 'vault', icon: 'vault',
      name: () => t('toolPages.vault.title'), tint: '#38f8b2', status: () => t('appStatus.vault') },
    { id: 'command', order: 50, group: 'dev', view: 'command', icon: 'command',
      name: () => t('toolPages.command.title'), tint: '#c6e994', status: 'Ctrl+Alt+Space' },

    // ---- Tools: screen ----
    { id: 'studio', order: 10, group: 'screen', view: 'studio', icon: 'studio',
      name: () => t('toolPages.studio.title'), tint: '#ff9a9e', status: () => t('appStatus.studio') },
    { id: 'picker', order: 20, group: 'screen', icon: 'picker',
      name: () => t('appStatus.pickerName'), run: () => window.__lumadockPickColor?.(),
      tint: () => window.__lumadockLastColour?.() || '#ff85b3', status: () => window.__lumadockLastColour?.() || t('appStatus.picker') },
    { id: 'mirror', order: 30, group: 'screen', view: 'mirror', icon: 'mirror',
      name: () => t('toolPages.mirror.title'), tint: '#c9b3ff', status: () => t('appStatus.mirror') },

    // ---- Tools: everyday ----
    { id: 'focus', order: 10, group: 'everyday', view: 'focus', icon: 'timer',
      name: () => t('toolPages.focus.title'), tint: '#ffb35c',
      status: () => { const f = window.__lumadockFocus; const s = window.ld.clocks?.sleep.state; return f?.active() ? f.label() : s?.on ? t('appStatus.sleeps', { mins: Math.ceil(s.left / 60000) }) : t('appStatus.focus'); },
      live: () => { const f = window.__lumadockFocus; return f?.active() ? { kind: 'timer', priority: 70, text: f.label() } : null; } },
    { id: 'net', order: 20, group: 'everyday', view: 'net', icon: 'net', aliases: ['cpu'],
      name: () => t('toolPages.net.title'), tint: '#5ef2b6',
      status: () => { const st = window.__lumadockStats?.(); return st ? t('appStatus.net', { cpu: st.cpuPct, memory: st.memPct }) : t('appStatus.netOff'); } },
    { id: 'weather', order: 30, group: 'everyday', view: 'weather', icon: 'weather',
      name: () => t('toolPages.weather.title'), tint: '#ffd470',
      status: () => { const wx = window.__lumadockWeather?.(); return wx ? `${wx.temp}° ${wx.place}` : t('appStatus.weatherOff'); } },
    { id: 'market', order: 40, group: 'everyday', view: 'market', icon: 'market',
      name: () => t('toolPages.market.title'), tint: '#a8ff78',
      status: () => { const m = window.__lumadockMarket?.()?.items?.[0]; return m ? `${m.pair} ${m.symbol}${window.ld.num.price(m.price)}` : t('appStatus.marketOff'); } },
    { id: 'translate', order: 50, group: 'everyday', view: 'translate', icon: 'translate',
      name: () => t('toolPages.translate.title'), tint: '#7fb2ff', status: () => t('appStatus.translate') },
    { id: 'clock', order: 60, group: 'everyday', run: () => window.ld.tools.open('focus', 'timers'), icon: 'clock',
      name: () => t('home.appsLabels.clock'), tint: '#8ab4ff',
      status: () => new Date().toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) },

    // ---- System ----
    { id: 'settings', order: 90, section: 'system', view: 'settings', icon: 'settings',
      canDisable: false, name: () => t('home.appsLabels.settings'), tint: '#b9c2b4', status: () => t('home.colorsSoundMore') }
  ];
  for (const app of APPS) reg.register({ section: 'tools', ...app });
})();
