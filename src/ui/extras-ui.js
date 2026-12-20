'use strict';
// Island extras (renderer): quick mirror, volume bar, battery warnings, weather + calendar
// on the home screen, and the album colour used by the Spotify screen and sound wave.
(function islandExtras() {
  const api = window.lumadock;
  if (!api) return;
  const prefs = () => window.__lumadockPrefs?.() || {};
  const say = (title, body) => window.__lumadockSay?.(title, body);
  const badge = id => window.dispatchEvent(new CustomEvent('lumadock:badge', { detail: id }));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const loc = () => (window.__lumadockLocale ? window.__lumadockLocale() : 'en-US');
  // (page height and layout come from pages-ui.js)

  // ---------- quick mirror: a look at yourself before a call ----------
  const root = document.createElement('section'); root.id = 'lumadock-extras'; document.body.appendChild(root);
  const style = document.createElement('style'); style.textContent = `
#lumadock-extras{position:absolute;z-index:60;display:none;color:#f4f7ef;font:12px/1.4 Arial,sans-serif;pointer-events:auto}
#lumadock-extras *{box-sizing:border-box}
#lumadock-extras button{border:1px solid #394333;border-radius:12px;padding:7px 11px;color:#eef3e8;background:#252c22;font:600 11px Arial,sans-serif;cursor:pointer}
#lumadock-extras button:hover{background:#343e2d}
#lumadock-extras .ex-hint{color:#aab4a5;font-size:11px}
#lumadock-extras video{width:100%;height:176px;object-fit:cover;border-radius:16px;transform:scaleX(-1);background:#0d100c}`;
  document.head.appendChild(style);

  function render() {
    if (currentView === 'mirror') {
      const existingVideo = root.querySelector('video');
      if (!existingVideo) {
        root.innerHTML = `<div class="tc-page-head"><div><p class="tc-page-title">${esc(t('trayApp.mirrorTitle'))}</p><p class="tc-page-sub">${esc(t('trayApp.mirrorSub'))}</p></div></div><video autoplay muted playsinline></video><p class="ex-hint" id="ex-cam"></p>`;
        startCamera();
      } else {
        const titleEl = root.querySelector('.tc-page-title');
        const subEl = root.querySelector('.tc-page-sub');
        if (titleEl) titleEl.textContent = t('trayApp.mirrorTitle');
        if (subEl) subEl.textContent = t('trayApp.mirrorSub');
      }
    } else root.innerHTML = '';
  }
  window.__lumadockI18n?.onChange?.(() => { if (currentView === 'mirror') render(); });

  let stream = null;
  async function startCamera() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: false });
      if (currentView !== 'mirror') return stopCamera();
      const video = root.querySelector('video'); if (video) video.srcObject = stream;
      badge('mirror');
    } catch { const p = root.querySelector('#ex-cam'); if (p) p.textContent = t('trayApp.noCameraError'); }
  }
  function stopCamera() { stream?.getTracks().forEach(t => t.stop()); stream = null; }

  const baseExpanded = drawExpanded;
  drawExpanded = function (alpha) { if (currentView === 'mirror') drawHeader(alpha); else baseExpanded(alpha); };
  window.__lumadockPage.mount({
    root,
    views: ['mirror'],
    minHeight: 245,
    onEnter: render,
    onLeave: () => { stopCamera(); render(); }
  });
  canvas.addEventListener('click', event => {
    if (mode !== 'expanded' || !['home', 'apps', 'shortcuts'].includes(currentView)) return;
    for (const [key, view] of [['mirrorApp', 'mirror'], ['settingsApp', 'settings']]) {
      if (inside(event.clientX, event.clientY, hit[key])) { event.preventDefault(); event.stopImmediatePropagation(); setView(view); return; }
    }
  }, true);

  // ---------- messages in the medium island (volume, battery) ----------
  let hud = null;
  window.__lumadockFlash = (text, ms) => flash(text, ms); // short message in the small island (also used by swipe)
  function flash(text, ms = 1600) {
    // Right after start Robo is still saying hi in the middle of the island: a message then ran
    // straight through him (the battery check fires at start). Wait until the hello is over.
    if (!introFinished || window.__lumadockHelloBusy?.()) { clearTimeout(flash.later); flash.later = setTimeout(() => flash(text, ms), 400); return; }
    hud = { text, until: performance.now() + ms };
    if (mode === 'rest' && introFinished) setMode('compact', false);
    clearTimeout(flash.timer); flash.timer = setTimeout(() => { hud = null; window.__lumadockSettleSize?.(); }, ms + 50);
  }
  const baseMessage = window.__lumadockCompactMessage;
  window.__lumadockCompactMessage = () => (hud && performance.now() < hud.until ? hud.text : '') || baseMessage?.() || '';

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
      const text = t('updater.ready', { version: s.version });
      updateAction = { text, run: () => api.updaterInstallNow?.() };
      flash(text, 8000);
    } else if (!s.installable && s.status === 'available' && s.version && s.version !== updateManualSeen) {
      updateManualSeen = s.version;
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

  // Volume bar: "VOL ▮▮▮▮▮▮▯▯▯▯ 62%"
  let firstVolume = true;
  api.onVolume(({ level, muted }) => {
    if (firstVolume) { firstVolume = false; return; } // the first report is just the starting value
    if (prefs().volumeHud === false) return;
    const blocks = Math.round(level / 10);
    flash(muted ? t('header.muted') : `VOL ${'▮'.repeat(blocks)}${'▯'.repeat(10 - blocks)} ${level}%`, 1400);
  });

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
      flash(t('notifications.downloaded', { name: dlState.completed.name }), 4500);
      window.__lumadockChime?.('pop');
    }
  });
  window.__lumadockDownloads = () => dlState;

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
    if ((mode === 'expanded' && ['home', 'apps', 'net'].includes(currentView)) || prefs().miniHud) pollStats();
  }, 1500);
  setInterval(() => {
    if (mode !== 'expanded' && !prefs().miniHud) pollStats();
  }, 15000);
  window.__lumadockStats = () => sysStats;

  // Battery & AC charger Live Activity
  const warned = new Set();
  let lastCharging = null;
  navigator.getBattery?.().then(battery => {
    const check = () => {
      const pct = Math.round(battery.level * 100);
      if (lastCharging !== null && battery.charging && !lastCharging) {
        flash(t('notifications.acConnected', { pct }), 2600);
        window.__lumadockChime?.('pop');
        window.__lumadockHaptic?.('generic');
      }
      lastCharging = Boolean(battery.charging);
      if (prefs().batteryWarn === false || battery.charging) { if (battery.charging) warned.clear(); return; }
      for (const at of [20, 10]) {
        if (pct <= at && !warned.has(at)) {
          warned.add(at); flash(t('notifications.batteryFlash', { pct }), 4000);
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
        flash(`${joined.name} · ${joined.battery}%`, 3200);
        window.__lumadockChime?.('pop');
        window.__lumadockHaptic?.('generic');
        window.__lumadockFeel?.('happy', 1400);
      }
    }
    prevBtNames = new Set(list.map(d => d.name));
    if (prefs().batteryWarn === false) return;
    for (const d of list) {
      const key = 'lumadock:bt-warned:' + d.name + ':' + new Date().toDateString();
      if (d.battery <= 20 && !localStorage.getItem(key)) {
        localStorage.setItem(key, '1');
        flash(t('notifications.btFlash', { name: d.name, pct: d.battery }), 4000);
        say(t('notifications.btLowTitle', { name: d.name }), t('notifications.btLowBody', { pct: d.battery }));
      }
    }
  });

  // ---------- weather + calendar line on the home screen ----------
  let weather = null, nextEvent = null;
  async function refreshInfo() {
    try { const w = await api.weatherNow(); weather = w.ok ? w.weather : null; } catch {}
    try { const c = await api.calendarNext(); nextEvent = c.ok ? c.next : null; } catch {}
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
  window.__lumadockHomeInfo = () => {
    const parts = [];
    if (weather) parts.push(`${weather.temp}° ${weather.place}`);
    if (nextEvent) {
      const start = new Date(nextEvent.start), mins = Math.round((nextEvent.start - Date.now()) / 60000);
      const todayW = t('header.todayWord');
      const nowW = t('header.nowWord');
      const inMins = t('header.inMinutes', { mins });
      const defTitle = t('header.meetingDefault');
      const when = nextEvent.allDay ? todayW : mins <= 0 ? nowW : mins < 60 ? inMins : start.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' });
      parts.push(`${when}: ${nextEvent.title || defTitle}`);
      if (mins === 10 && !warned.has('cal' + nextEvent.start)) {
        warned.add('cal' + nextEvent.start);
        flash(t('notifications.calendarInTenFlash', { title: nextEvent.title }), 5000);
        say(t('notifications.calendarInTenTitle'), nextEvent.title);
      }
    }
    return parts.join('  ·  ');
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
