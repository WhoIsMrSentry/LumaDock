'use strict';
// Island extras (renderer): volume bar, battery warnings, updates, weather and calendar data,
// and the album colour used by the Spotify screen and sound wave.
(function islandExtras() {
  const api = window.lumadock;
  if (!api) return;
  const prefs = () => window.__lumadockPrefs?.() || {};
  const say = (title, body) => window.__lumadockSay?.(title, body);
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);

  // ---------- messages in the medium island (volume, battery) ----------
  let hud = null;
  window.__lumadockFlash = (text, ms) => flash(text, ms); // short message in the small island (also used by swipe)
  function flash(text, ms = 1600, level = null) {
    // Right after start Robo is still saying hi in the middle of the island: a message then ran
    // straight through him (the battery check fires at start). Wait until the hello is over.
    if (!introFinished || window.__lumadockHelloBusy?.()) { clearTimeout(flash.later); flash.later = setTimeout(() => flash(text, ms, level), 400); return; }
    hud = { text, until: performance.now() + ms, level };
    if (mode === 'rest' && introFinished) setMode('compact', false);
    clearTimeout(flash.timer); flash.timer = setTimeout(() => { hud = null; window.__lumadockSettleSize?.(); }, ms + 50);
  }
  const baseMessage = window.__lumadockCompactMessage;
  window.__lumadockCompactMessage = () => (hud && performance.now() < hud.until ? hud.text : '') || baseMessage?.() || '';
  /** The message is a level: { kind: 'volume' | 'brightness', value, muted, from }. */
  window.__lumadockLevel = () => (hud && performance.now() < hud.until ? hud.level : null);

  // Updates (updater.cjs): "Downloading update 40%", then "Update ready · Restart". A click on the small
  // island while that message shows restarts into the new version (installs that can't update themselves
  // get "New version · Download", and the click opens the release page instead).
  let updateAction = null, updateStep = -1, updateManualSeen = '';
  function onUpdate(s) {
    if (!s) return;
    if (s.installable && (s.status === 'downloading' || s.status === 'available')) {
      const pct = Math.max(0, Math.min(100, Math.round(s.percent || 0))), step = Math.floor(pct / 25);
      if (step === updateStep) return;
      updateStep = step; updateAction = null;
      flash(t('updater.downloading', { pct }), 1800);
    } else if (s.installable && s.status === 'ready') {
      updateStep = -1;
      if (window.ld.live?.news.update(s.version, true)) return;
      const text = t('updater.ready', { version: s.version });
      updateAction = { text, run: () => api.updaterInstallNow?.() };
      flash(text, 8000);
    } else if (!s.installable && s.status === 'available' && s.version && s.version !== updateManualSeen) {
      updateManualSeen = s.version;
      if (window.ld.live?.news.update(s.version, false)) return;
      const text = t('updater.availableManual', { version: s.version });
      updateAction = { text, run: () => api.updaterOpenRelease?.() };
      flash(text, 6000);
    } else if (s.status === 'error' || s.status === 'up_to_date') updateStep = -1;
  }
  api.onUpdaterState?.(onUpdate);
  api.updaterGetState?.().then(onUpdate).catch(() => {});
  // capture phase: before the island's own click, which would open the big island
  window.addEventListener('click', e => {
    if (!updateAction || !hud || hud.text !== updateAction.text || performance.now() > hud.until) return;
    if (mode === 'expanded' || (typeof notchDrag !== 'undefined' && notchDrag.suppressClick)) return;
    if (window.__lumadockOverIsland && !window.__lumadockOverIsland(e.clientX, e.clientY)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const { run } = updateAction;
    updateAction = null; hud = null; window.__lumadockSettleSize?.();
    run();
  }, true);

  // Volume and brightness: a bar in the small island
  const levels = {};
  function showLevel(kind, value, muted = false, quiet = false) {
    const from = levels[kind]; levels[kind] = value;
    if (quiet || from === undefined || prefs().volumeHud === false) return; // the first report is just the starting value
    flash(ld.num.pct(value), 1400, { kind, value, muted, from });
  }
  api.onVolume(({ level, muted, quiet }) => showLevel('volume', level, muted, quiet)); // quiet: the sleep timer turns it down
  api.onSoundGuard?.(news => { // sound-guard.cjs
    if (news.what === 'mic') window.ld.live?.news.microphone();
    else if (!window.ld.live?.news.headphonesOff()) flash(t('live.headphonesOff'), 3200);
  });
  // A screen that follows the light in the room changes a little all the time: only what looks like a key or a slider is shown.
  api.onBrightness?.(({ level }) => { if (levels.brightness === undefined || Math.abs(level - levels.brightness) >= 5) showLevel('brightness', level); else levels.brightness = level; });

  // Sync language to extras main process (weather localization etc.)
  const syncLang = () => api.extrasConfig?.({ lang: prefs().lang || 'en' });
  syncLang();
  window.addEventListener('lumadock:prefs', syncLang);
  window.__lumadockI18n?.onChange?.(next => api.extrasConfig?.({ lang: next }));

  // Mic / Cam privacy dots & fullscreen state
  let privacy = { mic: false, cam: false };
  api.onPrivacy?.(p => { if (p) privacy = { mic: Boolean(p.mic), cam: Boolean(p.cam) }; });
  window.__lumadockPrivacy = () => privacy;
  api.onFullscreen?.(d => { window.__lumadockFullscreenActive = Boolean(d?.fullscreen); });

  // Downloads watcher
  let dlState = { active: [], completed: null }, lastDlAt = 0;
  api.onDownloads?.(d => {
    dlState = d || { active: [], completed: null };
    if (dlState.completed && dlState.completed.at && dlState.completed.at !== lastDlAt) {
      lastDlAt = dlState.completed.at;
      if (!window.ld.live?.news.download(dlState.completed)) flash(t('notifications.downloaded', { name: dlState.completed.name }), 4500);
      window.__lumadockChime?.('pop');
    }
  });
  window.__lumadockDownloads = () => dlState;
  let copying = null;
  api.onTrayBusy?.(job => { copying = job || null; window.__lumadockSettleSize?.(); });
  window.__lumadockCopying = () => copying;

  // System stats (CPU & RAM), polled live at 1.5s when expanded or miniHud is active
  let sysStats = { cpuPct: 0, memPct: 0, memUsedGb: 0, memTotalGb: 0, history: [] };
  async function pollStats() {
    try {
      const r = await api.systemStats?.();
      if (r?.ok) {
        const hist = [...(sysStats.history || []), r.cpuPct].slice(-18);
        sysStats = { ...r, history: hist };
        const tel = window.__lumadockTelemetry?.() || {};
        window.__lumadockLiveStats = { ...sysStats, rxBps: tel.rxBps || 0, txBps: tel.txBps || 0 };
        window.dispatchEvent(new CustomEvent('lumadock:stats', { detail: sysStats }));
      }
    } catch {}
  }
  pollStats();
  setInterval(() => {
    if ((mode === 'expanded' && ['home', 'net'].includes(currentView)) || prefs().miniHud) pollStats();
  }, 1500);
  setInterval(() => {
    if (mode !== 'expanded' && !prefs().miniHud) pollStats();
  }, 15000);
  window.__lumadockStats = () => sysStats;

  // Battery & AC charger Live Activity
  const warned = new Set();
  let lastCharging = null, lastPct = null;
  navigator.getBattery?.().then(battery => {
    const check = () => {
      const pct = Math.round(battery.level * 100);
      if (lastCharging !== null && battery.charging && !lastCharging) {
        const mins = Number.isFinite(battery.chargingTime) ? Math.round(battery.chargingTime / 60) : 0;
        if (!window.ld.live?.news.charging(pct, mins)) flash(t('notifications.acConnected', { pct }), 2600);
        window.__lumadockHaptic?.('generic');
      }
      if (battery.charging && pct === 100 && lastPct !== null && lastPct < 100 && prefs().batteryWarn !== false) window.ld.live?.news.full();
      lastCharging = Boolean(battery.charging); lastPct = pct;
      if (prefs().batteryWarn === false || battery.charging) { if (battery.charging) warned.clear(); return; }
      for (const at of [20, 10]) {
        if (pct <= at && !warned.has(at)) {
          warned.add(at); if (!window.ld.live?.news.battery(pct)) flash(t('notifications.batteryFlash', { pct }), 4000);
          say(t('notifications.batteryLowTitle', { pct }), t('notifications.batteryLowBody')); window.__lumadockFeel?.('surprised', 1500);
        }
      }
    };
    battery.addEventListener('levelchange', check); battery.addEventListener('chargingchange', check); check();
  }).catch(() => {});

  // Bluetooth devices (headphones, mouse): warn once a day when low & popup card on new connection
  let prevBtNames = null;
  api.onBluetooth(({ devices }) => {
    const list = Array.isArray(devices) ? devices : [];
    window.__lumadockBluetooth = list;
    if (prevBtNames !== null) {
      const joined = list.find(d => !prevBtNames.has(d.name));
      if (joined) {
        if (!window.ld.live?.news.device(joined)) flash(`${joined.name} · ${ld.num.pct(joined.battery)}`, 3200);
        window.__lumadockHaptic?.('generic');
      }
    }
    prevBtNames = new Set(list.map(d => d.name));
    if (prefs().batteryWarn === false) return;
    for (const d of list) {
      const key = 'lumadock:bt-warned:' + d.name + ':' + new Date().toDateString();
      if (d.battery <= 20 && !localStorage.getItem(key)) {
        localStorage.setItem(key, '1');
        if (!window.ld.live?.news.deviceLow(d)) flash(t('notifications.btFlash', { name: d.name, pct: d.battery }), 4000);
        say(t('notifications.btLowTitle', { name: d.name }), t('notifications.btLowBody', { pct: d.battery }));
      }
    }
  });

  // ---------- weather + calendar line on the home screen ----------
  let weather = null, nextEvent = null;
  async function refreshInfo() {
    try { const w = await api.weatherNow(); weather = w.ok ? w.weather : null; } catch {}
    try { const c = await api.calendarNext(); nextEvent = c.ok ? c.next : null; } catch {}
    window.ld?.bus?.emit('tools:data', { what: 'weather' });
  }
  refreshInfo(); setInterval(refreshInfo, 2 * 60000);
  window.__lumadockRefreshInfo = refreshInfo;
  window.__lumadockWeather = () => weather;
  window.__lumadockCalendarRaw = () => nextEvent;
  window.__lumadockNextMeeting = () => {
    if (!nextEvent || !nextEvent.url) return null;
    const mins = Math.round((nextEvent.start - Date.now()) / 60000);
    return mins >= -5 && mins <= 15 ? { ...nextEvent, mins } : null;
  };
  // ---------- system Core Audio peak reactive equalizer (no DXGI/WGC screen capture!) ----------
  const BARS = 18;
  const audio = { levels: new Array(BARS).fill(0), peak: 0, peakAt: 0, smoothed: 0, lastAt: 0 };
  api.onAudioPeak?.(d => {
    const p = Number(d?.peak);
    if (Number.isFinite(p)) {
      audio.peak = Math.max(0, Math.min(1, p / 100));
      audio.peakAt = performance.now();
    }
  });

  window.__lumadockAudioLevels = () => {
    const playing = Boolean(spotifyConnected && spotifyState.is_playing);
    if (!playing) {
      window.__lumadockHearing = false;
      window.__lumadockBeatEnergy = 0;
      return null;
    }
    const tmMs = performance.now();
    if (tmMs - audio.lastAt < 14) return audio.levels;
    audio.lastAt = tmMs;
    const tm = tmMs / 1000;
    const age = tmMs - audio.peakAt;
    const rawPeak = age < 1200 ? audio.peak : 0;
    audio.smoothed = audio.smoothed * 0.65 + rawPeak * 0.35;
    const liveDrive = spotifyState.track?.id === 'test'
      ? (0.55 + 0.4 * Math.sin(tm * 7.2))
      : rawPeak > 0.015 ? Math.min(1, 0.24 + audio.smoothed * 1.15) : 0.38;

    window.__lumadockHearing = true;
    window.__lumadockBeatEnergy = Math.max(0.1, Math.min(1, liveDrive * 0.9));
    for (let i = 0; i < BARS; i++) {
      const waveA = 0.5 + 0.5 * Math.sin(tm * 7.4 - i * 0.42);
      const waveB = 0.5 + 0.5 * Math.cos(tm * 4.5 + i * 0.68);
      const arch = Math.sin((i / (BARS - 1)) * Math.PI) * 0.72 + 0.28;
      const lvl = (waveA * 0.58 + waveB * 0.42) * arch * Math.max(0.28, liveDrive);
      audio.levels[i] = Math.max(0.06, Math.min(0.98, lvl));
    }
    return audio.levels;
  };

  // ---------- dual-color album palette (dominant + complementary accent) ----------
  let colourFor = '';
  const rgbStr = ([r, g, b]) => `rgb(${r},${g},${b})`;
  const boostRgb = (r, g, b) => {
    const k = 212 / Math.max(68, Math.max(r, g, b));
    return [r, g, b].map(v => Math.min(255, Math.round(v * k)));
  };
  setInterval(() => {
    if (spotifyState.track?.id === 'test') {
      window.__lumadockAlbumPalette = { primary: '#00e5ff', secondary: '#b87aff' };
      return;
    }
    const url = spotifyState.track?.image_url || '';
    if (url === colourFor) return; colourFor = url;
    if (!url) {
      window.__lumadockAlbumColour = null;
      window.__lumadockAlbumSecondary = null;
      window.__lumadockAlbumPalette = null;
      return;
    }
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 12; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 12, 12);
        const d = x.getImageData(0, 0, 12, 12).data;
        const pixels = [];
        let pr = 0, pg = 0, pb = 0, pn = 0;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i + 1], b = d[i + 2];
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          const w = 1 + sat / 14;
          pr += r * w; pg += g * w; pb += b * w; pn += w;
          pixels.push({ r, g, b, sat });
        }
        const c1 = boostRgb(pr / pn, pg / pn, pb / pn);
        let best = null, bestScore = -1;
        for (const px of pixels) {
          const diff = Math.abs(px.r - c1[0]) + Math.abs(px.g - c1[1]) + Math.abs(px.b - c1[2]);
          const score = diff * (0.4 + px.sat / 180);
          if (score > bestScore) { bestScore = score; best = px; }
        }
        const c2 = best ? boostRgb(best.r, best.g, best.b) : c1;
        window.__lumadockAlbumColour = rgbStr(c1);
        window.__lumadockAlbumSecondary = rgbStr(c2);
        window.__lumadockAlbumPalette = { primary: rgbStr(c1), secondary: rgbStr(c2) };
      } catch {
        window.__lumadockAlbumColour = null;
        window.__lumadockAlbumSecondary = null;
        window.__lumadockAlbumPalette = null;
      }
    };
    img.src = url;
  }, 1000);
})();
