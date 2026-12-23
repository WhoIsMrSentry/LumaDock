'use strict';
// LumaDock fun: esplink-mcp-robot / Grokbot expressions, blinking, startup show, sounds, confetti,
// sleeping, dancing, limit warnings, focus timer, and Settings options (EN + TR).
// What the character looks like (species, colours, clothes, size): character/look.js and the Character Studio in Settings.
(function lumadockFun() {
  const now = () => performance.now();
  const store = {
    get: (key, fallback) => { try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } },
    set: (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
  };

  // ---------- preferences (Settings → General) ----------
  const DEFAULTS = { lang: 'en', speed: 'fast', focusMin: 25, focusSec: 1500, palette: 'classic', faces: true, blink: true,
    dance: true, confetti: true, chimes: true, notify: true, startup: true, sleepMin: 10, warnAt: 80,
    pack: 'classic', seasonal: true, hunger: true, volumeHud: true, batteryWarn: true, desk: false, deskWalk: true, deskTalk: true, peek: true, peekSong: true, peekAi: true, peekTime: 'normal', appAnim: true, fullscreenHide: false, fullscreenQuiet: true, menuBarFit: true, haptics: true, displayIndex: -1,
    alignment: 'center', topOffset: 0, notchSim: false, focusDnd: true, headphones: true,
    islandStyle: 'aurora', weatherFx: true, miniHud: false,
    species: 'robo', colors: {}, accessories: {}, charSize: 'M', // the look: character/look.js
    name: 'LumaDock', lightBusy: '#ff9a1f', lightDone: '#22e05a', lightError: '#ff3b3b' };
  const LOOK = window.LumaCharacter.look;
  // Versions before the Character Studio had one outfit, a body and an eye colour: they become the new look once.
  const storedPrefs = store.get('lumadock:prefs', {});
  const savedPrefs = LOOK.migrate(storedPrefs);
  if (Object.keys(storedPrefs).some(key => !(key in savedPrefs))) store.set('lumadock:prefs', savedPrefs);
  if (!['en', 'tr'].includes(savedPrefs.lang)) savedPrefs.lang = 'en';
  const prefs = { ...DEFAULTS, ...savedPrefs };
  Object.assign(prefs, LOOK.normalize(prefs));
  if (!['en', 'tr'].includes(prefs.lang)) prefs.lang = 'en';
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params, prefs.lang) : key);
  const loc = () => (window.__lumadockLocale ? window.__lumadockLocale(prefs.lang) : (prefs.lang === 'tr' ? 'tr-TR' : 'en-US'));
  if (savedPrefs.lightBusy === undefined && savedPrefs.palette && savedPrefs.palette !== 'classic') {
    const old = { soft: ['#ffc27a', '#8ef0a8', '#ff8a8a'], highContrast: ['#ffb000', '#3d9bff', '#ff5ac8'] }[savedPrefs.palette];
    if (old) [prefs.lightBusy, prefs.lightDone, prefs.lightError] = old;
  }
  const petName = () => String(prefs.name || '').trim() || 'LumaDock';
  if (!['fast', 'normal'].includes(prefs.speed)) prefs.speed = 'normal';
  const save = () => {
    store.set('lumadock:prefs', prefs);
    if (window.__lumadockI18n && window.__lumadockLang?.() !== prefs.lang) {
      window.__lumadockI18n.setLang(prefs.lang);
    }
    apply();
  };
  window.__lumadockI18n?.onChange?.(next => {
    if (prefs.lang !== next) {
      prefs.lang = next;
      store.set('lumadock:prefs', prefs);
      apply();
    }
  });

  const SPEEDS = { fast: { t: 0.5, peek: 140, musicPeek: 900, home: 300, view: 1500, mon: 600 }, normal: { t: 0.8, peek: 260, musicPeek: 1100, home: 400, view: 2200, mon: 800 } };

  window.__lumadockLook = () => { const k = LOOK.colours(prefs); return { ...k, shell1: k.body, shell2: k.body2 }; };
  window.__lumadockPalette = () => ({ busy: prefs.lightBusy, question: prefs.lightBusy, done: prefs.lightDone, error: prefs.lightError });
  window.__lumadockName = petName;

  const baseSetMode = setMode;
  setMode = function (next, playSound) {
    const prevMode = typeof mode === 'string' ? mode : 'rest';
    const result = baseSetMode(next, playSound);
    if (transition && !transition.scaled) { transition.duration *= SPEEDS[prefs.speed].t; transition.scaled = true; }
    if (playSound !== false && next !== prevMode && (next === 'expanded' || prevMode === 'expanded')) {
      window.__lumadockHaptic?.('alignment');
    }
    return result;
  };
  function apply() {
    const s = SPEEDS[prefs.speed];
    UI.NORMAL_PEEK_DELAY = s.peek; UI.MUSIC_PEEK_DELAY = s.musicPeek; UI.HOME_LEAVE_DELAY = s.home; UI.VIEW_LEAVE_DELAY = s.view; UI.MONITOR_LEAVE_DELAY = s.mon;
    window.lumadock?.aiMonitorSetNotify?.(prefs.notify).catch?.(() => {});
    window.lumadock?.setWindowPrefs?.({
      fullscreenHide: Boolean(prefs.fullscreenHide),
      fullscreenQuiet: prefs.fullscreenQuiet !== false,
      menuBarFit: prefs.menuBarFit !== false,
      haptics: prefs.haptics !== false,
      displayIndex: Number.isInteger(prefs.displayIndex) ? prefs.displayIndex : -1,
      alignment: prefs.alignment === 'left' || prefs.alignment === 'right' ? prefs.alignment : 'center',
      topOffset: Number(prefs.topOffset) || 0,
      focusDnd: prefs.focusDnd !== false,
      headphones: prefs.headphones !== false
    });
    window.dispatchEvent(new Event('lumadock:prefs'));
  }
  apply();

  const say = (title, body) => { if (!prefs.notify || (focus.active() && prefs.focusDnd)) return; try { new Notification(title, { body, silent: true }); } catch {} };
  window.__lumadockPrefs = () => prefs;
  window.__lumadockSay = say;

  // ---------- sounds: the same melodies in different sound packs ----------
  const PACKS = {
    classic: { wave: 'sine', vol: 1, mul: 1, len: 1 },
    '8bit': { wave: 'square', vol: 0.45, mul: 1, len: 0.8 },
    soft: { wave: 'sine', vol: 0.55, mul: 0.75, len: 1.4 },
    chimes: { wave: 'triangle', vol: 0.9, mul: 2, len: 1.8 }
  };
  if (!PACKS[prefs.pack]) prefs.pack = DEFAULTS.pack;
  let audio = null;
  function synth(from, to, dur, vol, delay = 0) {
    const pack = PACKS[prefs.pack] || PACKS.classic;
    try {
      audio ||= new AudioContext();
      const t = audio.currentTime + delay, osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = pack.wave; osc.frequency.setValueAtTime(from * pack.mul, t); osc.frequency.exponentialRampToValueAtTime(to * pack.mul, t + dur * pack.len);
      gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(vol * pack.vol, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur * pack.len);
      osc.connect(gain).connect(audio.destination); osc.start(t); osc.stop(t + dur * pack.len + 0.05);
    } catch {}
  }
  const MELODIES = {
    done: [[660, 880, 0.12, 0.02], [880, 1320, 0.18, 0.018, 0.12]],
    question: [[520, 600, 0.09, 0.018], [600, 820, 0.14, 0.016, 0.1]],
    error: [[300, 220, 0.18, 0.022], [220, 160, 0.22, 0.02, 0.16]],
    party: [523, 659, 784, 1047].map((f, i) => [f, f * 1.01, 0.12, 0.016, i * 0.09]),
    warn: [[440, 440, 0.1, 0.02], [440, 440, 0.1, 0.02, 0.18]],
    hello: [392, 523, 659, 784].map((f, i) => [f, f * 1.02, 0.1, 0.014, i * 0.07]),
    pop: [[700, 1100, 0.06, 0.012]],
    badge: [784, 988, 1175, 1568].map((f, i) => [f, f * 1.01, 0.1, 0.014, i * 0.06]),
    yum: [[500, 760, 0.08, 0.016], [760, 620, 0.08, 0.014, 0.09]],
    send: [[480, 960, 0.07, 0.011]],
    reply: [[880, 1175, 0.08, 0.012], [1175, 1568, 0.12, 0.01, 0.08]],
    fix: [523, 659, 784, 1047, 1319].map((f, i) => [f, f * 1.01, 0.13, 0.015, i * 0.075])
  };
  function chime(kind) {
    if (!soundEnabled || !prefs.chimes) return;
    for (const note of MELODIES[kind] || []) synth(...note);
  }

  // ---------- finished tasks ----------
  let doneCount = store.get('lumadock:done-count', 0);
  function countDone() {
    doneCount++; store.set('lumadock:done-count', doneCount);
    window.__lumadockMonitor?.refresh?.();
    feed(25);
    if (doneCount >= 10) earn('ai_10');
  }

  // ---------- achievements (GitHub & LumaDock milestones — zero locks) ----------
  const BADGES = [
    { id: 'gh_streak_3', icon: 'flame' },
    { id: 'gh_streak_7', icon: 'flame' },
    { id: 'gh_streak_30', icon: 'crown' },
    { id: 'gh_contrib_100', icon: 'github' },
    { id: 'gh_star', icon: 'star' },
    { id: 'gh_pr', icon: 'pr' },
    { id: 'focus_5', icon: 'timer' },
    { id: 'dj_10', icon: 'music' },
    { id: 'tray_5', icon: 'tray' },
    { id: 'snip_ocr', icon: 'scanText' },
    { id: 'ai_10', icon: 'sparkles' },
    { id: 'picker_pro', icon: 'picker' }
  ];
  const validIds = new Set(BADGES.map(b => b.id));
  const badges = new Set(store.get('lumadock:badges', []).filter(id => validIds.has(id)));
  const counters = store.get('lumadock:counters', {});
  function earn(id) {
    if (badges.has(id)) return;
    const b = BADGES.find(x => x.id === id); if (!b) return;
    badges.add(id); store.set('lumadock:badges', [...badges]);
    fresh.push(id); clearTimeout(announce); announce = setTimeout(celebrate, 1500);
  }
  // Told once, in the island and never as a Windows notification. Connecting GitHub can earn six at a time: that is one message.
  const fresh = []; let announce = 0;
  function celebrate() {
    const won = fresh.splice(0); if (!won.length || (focus.active() && prefs.focusDnd)) return; // (Settings → Character lists them all)
    if (!window.ld.live?.news.award(won)) window.__lumadockFlash?.(won.length > 1 ? t('fun.badges.several', { count: won.length }) : `${t('fun.badges.achievementLabel')}: ${t(`fun.badges.${won[0]}.name`)}`, 4500);
    chime('badge'); confetti(50); jump(); feel('heart', 1500);
  }
  function bump(name, goal, id) { counters[name] = (counters[name] || 0) + 1; store.set('lumadock:counters', counters); if (counters[name] >= goal) earn(id); }
  window.addEventListener('lumadock:badge', e => {
    const what = String(e.detail || '');
    if (what === 'dj') bump('dj', 10, 'dj_10');
    else if (what === 'focus') bump('focus', 5, 'focus_5');
    else if (what === 'ai_10') bump('ai_10', 10, 'ai_10');
    else if (what === 'snip_ocr') earn('snip_ocr');
    else if (what === 'picker_pro') earn('picker_pro');
    else if (what === 'mirror') earn('picker_pro');
    else if (what.startsWith('tray:') && Number(what.slice(5)) >= 5) earn('tray_5');
  });
  window.addEventListener('lumadock:github-stats', e => {
    const g = e.detail;
    if (!g) return;
    if ((g.currentStreak || 0) >= 3 || (g.longestStreak || 0) >= 3) earn('gh_streak_3');
    if ((g.currentStreak || 0) >= 7 || (g.longestStreak || 0) >= 7) earn('gh_streak_7');
    if ((g.currentStreak || 0) >= 30 || (g.longestStreak || 0) >= 30) earn('gh_streak_30');
    if ((g.totalContributions || 0) >= 100) earn('gh_contrib_100');
    if ((g.stargazers || []).length >= 1) earn('gh_star');
    if ((g.prs || []).length >= 1) earn('gh_pr');
  });

  // ---------- hunger: finishing tasks recharges LumaDock ----------
  let food = store.get('lumadock:food', { value: 80, at: Date.now() });
  const hunger = () => {
    const lost = Math.floor((Date.now() - food.at) / 600000);
    if (lost > 0) { food = { value: Math.max(0, food.value - lost), at: food.at + lost * 600000 }; store.set('lumadock:food', food); }
    return food.value;
  };
  function feed(points) {
    if (!prefs.hunger) return;
    hunger(); food = { value: Math.min(100, food.value + points), at: food.at }; store.set('lumadock:food', food); chime('yum');
  }
  const hungry = () => prefs.hunger && hunger() < 30;
  window.__lumadockHunger = () => (prefs.hunger ? hunger() : null);
  window.__lumadockHomeTitle = () => (hungry() ? t('fun.hungryTitle') : '');
  if (Date.now() - food.at > 600000) { food.at = Date.now(); store.set('lumadock:food', food); }

  // ---------- focus timer ----------
  if (!prefs.focusSec) prefs.focusSec = (prefs.focusMin || 25) * 60;
  let focusEnd = store.get('lumadock:focus-end', 0), focusLength = store.get('lumadock:focus-length', prefs.focusSec * 1000);
  const clock = ms => { const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`; };
  const focus = {
    active: () => focusEnd > Date.now(),
    left: () => Math.max(0, focusEnd - Date.now()),
    length: () => focusLength,
    chosen: () => prefs.focusSec,
    minutes: () => Math.round(prefs.focusSec / 60),
    label: () => clock(focus.left()),
    choose(sec) { prefs.focusSec = Math.max(5, Math.min(24 * 3600 - 1, Math.round(sec))); save(); },
    start(sec = prefs.focusSec) {
      focusLength = sec * 1000; focusEnd = Date.now() + focusLength;
      store.set('lumadock:focus-end', focusEnd); store.set('lumadock:focus-length', focusLength);
      window.lumadock?.focusSync?.(true, 0, prefs.focusDnd !== false);
      chime('pop'); feel('heart', 1200); wake(); window.__lumadockSettleSize?.();
    },
    add(sec) { if (!focus.active()) return; focusEnd += sec * 1000; focusLength += sec * 1000; store.set('lumadock:focus-end', focusEnd); store.set('lumadock:focus-length', focusLength); },
    stop() { focusEnd = 0; store.set('lumadock:focus-end', 0); window.lumadock?.focusSync?.(false, 0); chime('error'); window.__lumadockSettleSize?.(); },
    toggle() { focus.active() ? focus.stop() : focus.start(); }
  };
  window.__lumadockFocus = focus;

  // ---------- confetti ----------
  const layer = document.createElement('canvas');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:80';
  document.body.appendChild(layer);
  const lctx = layer.getContext('2d');
  let bits = [], running = false;
  function confetti(amount = 90) {
    if (!prefs.confetti) return;
    const cx = islandBounds.x + islandBounds.width / 2, colours = ['#00e5ff', '#38f8b2', '#ffd166', '#4cc9f0', '#f72585', window.__lumadockLook().eye];
    for (let i = 0; i < amount; i++) {
      bits.push({ x: cx + (Math.random() - 0.5) * Math.max(80, islandBounds.width * 0.6), y: islandBounds.height * 0.6, vx: (Math.random() - 0.5) * 5,
        vy: -Math.random() * 3 - 1, size: 3 + Math.random() * 4, spin: Math.random() * 6, colour: colours[i % colours.length], life: 1 });
    }
    if (!running) { running = true; requestAnimationFrame(drawConfetti); }
  }
  function drawConfetti() {
    layer.width = innerWidth; layer.height = innerHeight;
    bits = bits.filter(b => b.life > 0 && b.y < innerHeight + 10);
    for (const b of bits) {
      b.vy += 0.12; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.spin += 0.2; b.life -= 0.008;
      lctx.save(); lctx.globalAlpha = Math.min(1, b.life * 2); lctx.translate(b.x, b.y); lctx.rotate(b.spin);
      lctx.fillStyle = b.colour; lctx.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2); lctx.restore();
    }
    if (bits.length) requestAnimationFrame(drawConfetti); else running = false;
  }

  // ---------- feelings ----------
  let feeling = null, feelingUntil = 0, bounceAt = -1e9;
  let previewing = false; // drawing the Settings window's character right now
  const pv = { prefs: null, light: null, lightUntil: 0, feeling: null, feelingUntil: 0, bounceAt: -1e9, danceUntil: 0, waveUntil: 0, nextBlink: 0 };
  function feel(mood, ms) {
    pv.feeling = mood; pv.feelingUntil = now() + ms; feeling = mood; feelingUntil = now() + ms;
    if (ms >= 900) window.__lumadockBuddyBurst?.(mood, '', 5000);
  }
  function jump() { pv.bounceAt = now(); bounceAt = now(); }
  window.__lumadockFeel = feel;
  // character/island.js: the feeling that is on right now (it ends by itself after its time).
  window.__lumadockFeeling = () => (feeling && now() < feelingUntil ? feeling : null);
  window.__lumadockCelebrate = (kind = 'done', bits = 40) => { chime(kind); jump(); confetti(bits); window.__lumadockBuddyBurst?.('happy', '', 5000); };
  window.__lumadockChime = kind => chime(kind);
  window.__lumadockCheer = () => { jump(); feel('happy', 1000); chime('pop'); window.__lumadockBuddyBurst?.('happy', '', 5000); };

  // ---------- sleeping ----------
  let lastWake = Date.now();
  function wake() { lastWake = Date.now(); }
  canvas.addEventListener('click', wake, true);
  const asleep = () => sleepEnabled && !window.__lumadockStatus?.() && !focus.active() && !spotifyState.is_playing
    && !(pointer.known && inside(pointer.x, pointer.y, islandBounds)) && Date.now() - lastWake > prefs.sleepMin * 60000;
  window.__lumadockSleeping = asleep;
  window.__lumadockWake = wake;

  // ---------- hello and goodbye ----------
  let showAt = null;
  const baseEyes = window.__lumadockEyes;
  const inLocker = () => window.__lumadockLockerDraw === true;
  const HELLO = { land: 380, hi: 700, tilt: 1300, wink: 2000, end: 2700 };
  const BYE = { squash: 650, off: 880, end: 1400 };
  const spring = (ms, amp, hz = 3, damp = 6) => ms < 0 ? 0 : amp * Math.exp(-damp * ms / 1000) * Math.sin(2 * Math.PI * hz * ms / 1000);

  // ---- Robo's voice: soft, round chirps ----
  const soundVolume = () => { const v = window.__lumadockVolume?.() ?? 1; return soundEnabled && v > 0 ? v : 0; };
  const ac = () => { audio ||= new AudioContext(); if (audio.state === 'suspended') audio.resume(); return audio; };
  function chirp(at, from, to, dur, trill = 0, gain = 0.055) {
    const V = soundVolume(); if (!V) return;
    try {
      const c = ac(), t = c.currentTime + at, out = c.createGain();
      out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(gain * V, t + 0.015);
      out.gain.setValueAtTime(gain * V, t + dur * 0.6); out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      out.connect(c.destination);
      const tones = [['sine', 1, 1], ['triangle', 2, 0.18]].map(([type, mul, level]) => {
        const o = c.createOscillator(), g = c.createGain(); o.type = type; g.gain.value = level;
        o.frequency.setValueAtTime(from * mul, t); o.frequency.exponentialRampToValueAtTime(to * mul, t + dur * 0.7);
        o.connect(g).connect(out); return o;
      });
      if (trill) { const lfo = c.createOscillator(), depth = c.createGain(); lfo.frequency.value = 16; depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(trill, t + dur);
        lfo.connect(depth); tones.forEach(o => depth.connect(o.frequency)); lfo.start(t); lfo.stop(t + dur + 0.05); }
      tones.forEach(o => { o.start(t); o.stop(t + dur + 0.05); });
    } catch {}
  }
  function blobTone(at, from, to, dur, gain = 0.05) {
    const V = soundVolume(); if (!V) return;
    try {
      const c = ac(), t = c.currentTime + Math.max(0, at), o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain * V, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.03);
    } catch {}
  }
  const sayHi = () => { chirp(0, 760, 1180, 0.09); chirp(0.085, 1180, 1580, 0.2, 28); };
  const sayByeBye = () => { chirp(0, 1180, 940, 0.11); chirp(0.17, 1080, 640, 0.26, 24); };
  window.__lumadockVoice = { hi: sayHi, bye: sayByeBye };

  const kicks = [];
  const kick = (amp, hz = 2.6, damp = 5.5) => { kicks.push({ at: now(), amp, hz, damp }); if (kicks.length > 6) kicks.shift(); ld.frame.hurry(900); };
  window.__lumadockKick = kick;
  const baseDrawIsland = drawIsland;
  const baseDrawGhost = drawGhost;
  drawGhost = function (x, y, size, ...rest) {
    if ((showAt != null || byeAt != null) && mode === 'compact' && y < 40 && !inLocker()) { x = islandBounds.x + islandBounds.width / 2; size *= 1.2; }
    return baseDrawGhost(x, y, size, ...rest);
  };
  drawIsland = function () {
    const t = now(); let j = 0;
    for (const k of kicks) j += spring(t - k.at, k.amp, k.hz, k.damp);
    if (Math.abs(j) < 0.002) return baseDrawIsland();
    const w = visual.width, h = visual.height;
    visual.width = w * (1 + j); visual.height = h * (1 - j * 1.4);
    try { return baseDrawIsland(); } finally { visual.width = w; visual.height = h; }
  };
  let byeAt = null;
  window.__lumadockEyes = () => {
    if (previewing && now() < pv.lightUntil) return { color: pv.light };
    if (inLocker()) return null;
    return baseEyes?.() || null;
  };
  let waveUntil = 0, popAt = -1e9;
  const waving = () => now() < waveUntil;
  window.__lumadockCompactMessage = () => byeAt != null ? (now() - byeAt < BYE.off ? ' ' : '') : showAt != null && now() - showAt < HELLO.end ? ' ' : '';

  let showId = 0;
  const step = (id, ms, fn) => setTimeout(() => { if (id === showId) fn(); }, ms);
  function startHello() {
    const id = ++showId;
    showAt = now(); popAt = now() + 180; setMode('compact', false);
    kick(0.12); blobTone(0, 180, 620, 0.16, 0.06);
    step(id, HELLO.land, () => blobTone(0, 520, 240, 0.08, 0.05));
    step(id, HELLO.hi, () => { sayHi(); feel('happy', 1100); waveUntil = now() + 1100; });
    step(id, HELLO.tilt, () => feel('happy', 600));
    step(id, HELLO.wink, () => { feel('wink', 450); blobTone(0, 900, 1300, 0.05, 0.025); });
    step(id, HELLO.end, () => { showAt = null; if (mode === 'compact' && !(pointer.known && inside(pointer.x, pointer.y, islandBounds))) { setMode('rest', false); kick(0.07, 3); } });
  }
  let helloQueued = true;
  const startShow = setInterval(() => {
    if (!introFinished) return;
    clearInterval(startShow);
    helloQueued = false;
    if (prefs.startup) startHello();
  }, 100);
  window.__lumadockHelloBusy = () => (helloQueued && prefs.startup) || showAt != null || byeAt != null;
  window.__lumadockHello = startHello;
  window.__lumadockBye = () => {
    ++showId; byeAt = now(); showAt = null; sayByeBye(); feel('happy', BYE.squash); waveUntil = now() + BYE.squash;
    if (mode !== 'compact') setMode('compact', false);
    setTimeout(() => { blobTone(0, 640, 150, 0.2, 0.06); kick(-0.1, 3.2); }, BYE.squash);
    setTimeout(() => setMode('rest', false), BYE.off);
  };
  window.lumadock?.onGoodbye?.(() => window.__lumadockBye());

  // ---------- poking ----------
  let pokes = [], dizzyUntil = 0, pokeMessage = '', pokeMessageUntil = 0;
  addEventListener('click', event => {
    if (!window.__lumadockOnCharacter?.(event)) return;
    const at = now(); pokes = pokes.filter(p => at - p < 1600); pokes.push(at);
    jump(); chime('pop');
    if (pokes.length >= 6) {
      dizzyUntil = at + 2600; pokes = []; feel('dizzy', 2600); chime('error');
      pokeMessage = t('fun.pokeDizzy'); pokeMessageUntil = at + 2600;
      if (mode === 'rest') setMode('compact', false);
    } else if (pokes.length >= 3) { angry = 1; feel('angry', 900); }
    else feel('surprised', 400);
  });
  setInterval(() => {
    angry = Math.max(0, angry - 0.12);
    dizzy = now() < dizzyUntil ? 1 : Math.max(0, dizzy - 0.15);
  }, 100);
  const startMessage = window.__lumadockCompactMessage;
  window.__lumadockCompactMessage = () => (now() < pokeMessageUntil ? pokeMessage : '') || startMessage?.() || '';

  // ---------- watch AI status ----------
  let lastState = null, lastDetail = '', wasFocus = focus.active(), statusSadUntil = 0, petScore = 0, petCooldown = 0, lastPetX = 0;
  setInterval(() => {
    const status = window.__lumadockStatus?.(), state = status?.state || null;
    if (pointer.known && inside(pointer.x, pointer.y, islandBounds)) {
      wake();
      if (hit?.ghost && inside(pointer.x, pointer.y, hit.ghost)) {
        const dx = Math.abs(pointer.x - lastPetX);
        if (dx > 8 && lastPetX > 0) petScore += 1;
        else petScore = Math.max(0, petScore - 0.5);
        lastPetX = pointer.x;
        if (petScore >= 4 && now() > petCooldown) {
          petScore = 0;
          petCooldown = now() + 4500;
          feel('heart', 1800); jump(); chime('pop'); feed(10);
        }
      } else {
        petScore = 0; lastPetX = 0;
      }
    }
    if (state !== lastState) {
      if (state) wake();
      if (state === 'done') { chime('done'); jump(); countDone(); if ((status.elapsed || 0) >= 300) confetti(); }
      if (state === 'question') chime('question');
      if (state === 'error' || state === 'stopped' || state === 'unavailable') {
        statusSadUntil = now() + 15000;
        if (state === 'error') chime('error');
      } else {
        statusSadUntil = 0;
      }
      lastState = state;
    }
    const detail = status?.detail || '';
    if (detail !== lastDetail && /Allowed|answer was sent|İzin verildi|Yanıtınız gönderildi/i.test(detail)) { feel('heart', 1400); chime('pop'); bump('helper', 10, 'ai_10'); }
    lastDetail = detail;
    if (wasFocus && !focus.active() && focusEnd > 0) { // (0: you stopped it yourself, that is nothing to celebrate)
      window.ld.live?.news.focus(focusLength);
      say(t('notifications.focusCompleteTitle'), t('notifications.focusCompleteBody', { duration: clock(focusLength) }));
      chime('party'); confetti(); jump(); feel('happy', 2000);
      bump('focus', 5, 'focus_5'); feed(10);
      window.__lumadockSettleSize?.();
    }
    wasFocus = focus.active();
    warnLimit();
  }, 300);

  function warnLimit() {
    const usage = window.__lumadockMonitor?.state()?.providers?.find(p => p.provider === 'claudecode')?.usage?.fiveHour;
    if (!usage || !prefs.warnAt) return;
    const level = usage.used >= 95 ? 95 : usage.used >= prefs.warnAt ? prefs.warnAt : 0;
    const key = `${usage.resetsAt || 'x'}:${level}`;
    if (!level || store.get('lumadock:limit-warned', '') === key) return;
    store.set('lumadock:limit-warned', key);
    const at = usage.resetsAt ? new Date(usage.resetsAt * 1000).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }) : '';
    const news = [t('notifications.buddyLimitTitle', { used: usage.used }), at ? t('notifications.buddyLimitReset', { time: at }) : t('notifications.buddyLimitRest')];
    window.ld.live?.news.limit(...news); say(...news);
    chime('warn'); feel('surprised', 1500);
  }

  // ---------- random life: blinking, occasional wink and curious idle peek ----------
  let nextBlink = now() + 2500, nextPeek = now() + 16000;
  function idleLife(t, mood) {
    if (mood) return mood;
    if (t > nextPeek) {
      if (t > nextPeek + 1100) nextPeek = t + 16000 + Math.random() * 14000;
      else return 'curious';
    }
    if (!prefs.blink) return null;
    if (t > nextBlink) {
      if (t > nextBlink + 140) nextBlink = t + 2400 + Math.random() * 3400;
      else return Math.random() < 0.005 ? 'wink' : 'blink';
    }
    return null;
  }

  let danceDemoUntil = 0;
  const MOODS = { running: 'focus', sending: 'focus', question: 'curious', done: 'happy', error: 'sad', stopped: 'sad', unavailable: 'sad' };
  function fx() {
    const t = now(), status = window.__lumadockStatus?.();
    let dy = Math.sin(t / 1100) * 1.1, tilt = 0, scale = 1;
    const rawMood = status?.permission ? 'surprised' : MOODS[status?.state] || null;
    let mood = prefs.faces && !inLocker()
      ? (rawMood === 'sad' && t >= statusSadUntil ? null : rawMood)
      : null;
    if (feeling && t < feelingUntil) mood = feeling;
    const hop = (t - bounceAt) / 700;
    if (hop >= 0 && hop < 1) { dy -= Math.abs(Math.sin(hop * Math.PI)) * 11 * (1 - hop * 0.5); scale = 1 + Math.sin(hop * Math.PI) * 0.06; }
    else if ((prefs.dance && spotifyState.is_playing && (window.__lumadockHearing || Number(window.__lumadockBeatEnergy) > 0) || now() < danceDemoUntil) && !mood) {
      const id = spotifyState.track?.id || spotifyState.track?.name || '';
      const move = [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 4;
      const pulse = Number(window.__lumadockBeatEnergy) || 0.35;
      if (move === 0) { dy -= Math.abs(Math.sin(t / 250)) * (2.2 + pulse * 3); tilt = Math.sin(t / 500) * 0.08; }
      if (move === 1) { tilt = Math.sin(t / 380) * (0.12 + pulse * 0.08); dy -= Math.abs(Math.sin(t / 380)) * 2; }
      if (move === 2) { dy -= Math.abs(Math.sin(t / 180)) * (2.5 + pulse * 3); scale = 1 + Math.abs(Math.sin(t / 180)) * (0.02 + pulse * 0.04); }
      if (move === 3) { tilt = Math.sin(t / 120) * 0.09; dy -= Math.abs(Math.sin(t / 240)) * (1.8 + pulse * 2.5); }
    }
    if (!mood && focus.active() && prefs.faces && !inLocker()) mood = 'focus';
    if (mood === 'sad') dy += 2;
    if (!mood && asleep()) { mood = 'sleep'; dy += Math.sin(t / 900) * 1.5; }
    mood = idleLife(t, mood);
    const pop = (t - popAt) / 420;
    if (pop >= 0 && pop < 1) scale *= 1 + 2.70158 * Math.pow(pop - 1, 3) + 1.70158 * Math.pow(pop - 1, 2);
    let sx = 1, sy = 1;
    if (showAt != null) {
      const k = t - showAt;
      if (k < 180) scale = 0;
      const land = spring(k - HELLO.land, 0.3, 3.2, 7);
      const hi = spring(k - HELLO.hi, -0.22, 3, 6);
      sx += land + hi; sy -= land + hi;
      const hop = (k - HELLO.hi) / 450; if (hop > 0 && hop < 1) dy -= Math.sin(hop * Math.PI) * 7;
      const hehe = (k - HELLO.tilt) / 600; if (hehe > 0 && hehe < 1) tilt += Math.sin(hehe * Math.PI * 2) * 0.22 * (1 - hehe);
    }
    if (byeAt != null) {
      const k = t - byeAt, pre = (k - (BYE.squash - 250)) / 250, zip = (k - BYE.squash) / 230;
      if (pre > 0 && pre < 1) { sx *= 1 + 0.25 * pre; sy *= 1 - 0.25 * pre; dy += 3 * pre; }
      if (zip > 0) { const z = Math.min(1, zip); scale *= Math.max(0, 1 - z * z); sx *= 1 - 0.35 * z; sy *= 1 + 0.5 * z; dy -= 4 * z; }
    }
    const b = window.__lumadockBasket?.(); if (b?.show) tilt += Math.max(-0.25, Math.min(0.25, b.vx * 0.03));
    return { dy, tilt, scale, sx, sy, mood };
  }
  window.__lumadockGhostFx = fx;

  // ---------- what happens around the character (its clothes are part of it: character/accessories.js) ----------
  window.__lumadockGhostDecor = c => {
    const hk = showAt != null ? (now() - showAt - HELLO.hi - 120) / 900 : -1;
    if (hk > 0 && hk < 1) {
      c.save(); c.globalAlpha = hk < 0.7 ? 1 : 1 - (hk - 0.7) / 0.3; c.translate(20 + Math.sin(hk * 6) * 3, -34 - hk * 22); c.scale(1 + hk * 0.6, 1 + hk * 0.6);
      c.fillStyle = '#ff5ca8'; c.beginPath(); c.moveTo(0, 4); c.bezierCurveTo(-9, -3, -5, -11, 0, -6); c.bezierCurveTo(5, -11, 9, -3, 0, 4); c.fill(); c.restore();
    }
    c.save();
    if (fx().mood === 'sleep') {
      c.fillStyle = '#00e5ff'; c.font = '700 16px Arial';
      const t = now() / 1000;
      ['z', 'Z', 'Z'].forEach((letter, i) => { const k = (t * 0.5 + i / 3) % 1; c.globalAlpha = 1 - k; c.fillText(letter, 30 + k * 18, -20 - k * 34); });
    }
    // A note rises while music plays, a drop of sweat when the computer works hard
    if (!inLocker() && spotifyState?.is_playing && prefs.dance) {
      const k = (now() / 1200) % 1;
      c.save(); c.globalAlpha *= 1 - k; c.fillStyle = window.__lumadockAlbumColour || window.__lumadockLook().accent; c.font = '700 13px Arial';
      c.fillText('♪', 44 + Math.sin(k * 6) * 3, -18 - k * 18); c.restore();
    }
    const sys = window.__lumadockStats?.();
    if (!inLocker() && sys && (sys.cpuPct >= 85 || sys.memPct >= 90)) {
      const dropPhase = (now() / 900) % 1;
      c.save();
      c.globalAlpha = 1 - dropPhase * 0.5;
      c.fillStyle = '#5ee0ff';
      c.beginPath();
      const dy = -18 + dropPhase * 12;
      c.moveTo(26, dy - 6);
      c.quadraticCurveTo(30, dy, 26, dy + 3);
      c.quadraticCurveTo(22, dy, 26, dy - 6);
      c.fill();
      c.restore();
    }
    if (focus.active() && mode !== 'expanded' && !previewing) {
      const part = 1 - focus.left() / focusLength;
      c.globalAlpha = 1; c.lineWidth = 5; c.lineCap = 'round';
      c.beginPath(); c.arc(0, 0, 50, 0, Math.PI * 2); c.strokeStyle = 'rgba(255,255,255,.12)'; c.stroke();
      c.beginPath(); c.arc(0, 0, 50, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * part); c.strokeStyle = '#00e5ff'; c.stroke();
    }
    const hand = (x, y, angle = 0) => {
      const look = window.__lumadockLook?.() || {};
      c.save(); c.translate(x, y); c.rotate(angle); c.globalAlpha = 1;
      c.beginPath(); c.ellipse(0, 0, 8, 10, 0, 0, Math.PI * 2); c.fillStyle = look.shell1 || '#f2f7ff'; c.fill();
      c.beginPath(); c.ellipse(-6, 3, 3.5, 4.5, -0.6, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1.5; c.beginPath(); c.ellipse(0, 0, 8, 10, 0, 0, Math.PI * 2); c.stroke();
      c.restore();
    };
    if (waving()) hand(50, -14, Math.sin(now() / 85) * 0.55);
    const b = window.__lumadockBasket?.();
    if (b?.show) {
      c.save(); c.translate(0, 48); c.rotate(b.wobble * 0.3); c.globalAlpha = 1;
      c.beginPath(); c.moveTo(-36, -8); c.lineTo(36, -8); c.lineTo(26, 24); c.lineTo(-26, 24); c.closePath();
      const wood = c.createLinearGradient(0, -8, 0, 24); wood.addColorStop(0, '#c98d4a'); wood.addColorStop(1, '#8a5a2b'); c.fillStyle = wood; c.fill();
      c.strokeStyle = 'rgba(70,40,15,.55)'; c.lineWidth = 2;
      for (const y of [2, 12]) { c.beginPath(); c.moveTo(-33 + (y + 8) * 0.3, y); c.lineTo(33 - (y + 8) * 0.3, y); c.stroke(); }
      for (const x of [-20, -7, 7, 20]) { c.beginPath(); c.moveTo(x, -8); c.lineTo(x * 0.75, 24); c.stroke(); }
      c.beginPath(); c.roundRect(-39, -13, 78, 8, 4); c.fillStyle = '#d9a05c'; c.fill();
      c.restore();
      hand(-38, 38, 0.4); hand(38, 38, -0.4);
    }
    c.restore();
  };

  /** Hear a sound pack in the Character Studio, also while the sounds are off. */
  window.__lumadockHearPack = pack => { if (!PACKS[pack]) return; const own = prefs.pack; prefs.pack = pack; for (const note of [...MELODIES.done, [1320, 1760, 0.2, 0.016, 0.3]]) synth(...note); prefs.pack = own; };
  window.__lumadockPacks = () => Object.keys(PACKS);

  window.__lumadockLocker = () => ({ name: petName(), done: doneCount, badges: badges.size, total: BADGES.length });

  // ---------- the test buttons in Settings → General ----------
  let fakeMusicUntil = 0;
  function fakeMusic() {
    const realRefresh = window.__lumadockRealRefresh || refreshSpotify;
    window.__lumadockRealRefresh = realRefresh;
    refreshSpotify = async () => {};
    const c = document.createElement('canvas'); c.width = c.height = 200; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 200, 200); gr.addColorStop(0, '#00e5ff'); gr.addColorStop(1, '#3d1a8e'); g.fillStyle = gr; g.fillRect(0, 0, 200, 200);
    g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(100, 100, 46, 0, Math.PI * 2); g.fill();
    albumImage = new Image(); albumImage.src = c.toDataURL(); window.__lumadockAlbumColour = '#00e5ff';
    spotifyConnected = true; spotifyState = { is_playing: true, progress_ms: 0, duration_ms: 210000, track: { name: t('fun.demoTrack'), artist: 'LumaDock', id: 'test' } }; spotifySyncAt = performance.now();
    fakeMusicUntil = now() + 30000; window.__lumadockSettleSize?.();
    setTimeout(() => { if (now() >= fakeMusicUntil) stopFakeMusic(); }, 30100);
  }
  function stopFakeMusic() {
    fakeMusicUntil = 0;
    if (window.__lumadockRealRefresh) { refreshSpotify = window.__lumadockRealRefresh; window.__lumadockRealRefresh = null; }
    spotifyState = { is_playing: false, track: null }; albumImage = null; window.__lumadockAlbumColour = null; refreshSpotify(); window.__lumadockSettleSize?.();
  }
  function runTest(kind) {
    const claude = k => window.lumadock?.aiMonitorHooksTest?.(k).then(() => window.__lumadockMonitor?.refresh()).catch(() => {});
    if (kind === 'hello') startHello();
    else if (kind === 'bye') { window.__lumadockBye(); setTimeout(() => { byeAt = null; jump(); feel('happy', 900); }, BYE.end + 500); }
    else if (kind === 'music') fakeMusic();
    else if (kind === 'focus') focus.start(60);
    else if (kind === 'clear') { claude('clear'); if (fakeMusicUntil) stopFakeMusic(); if (focus.active()) focus.stop(); }
    else if (kind === 'hungry') { food = { value: 12, at: Date.now() }; store.set('lumadock:food', food); }
    else claude(kind);
  }

  // ---------- what the Settings window works with (settings-bridge-ui.js); every option is listed in settings/options.js ----------
  let extras = { city: '', calendarUrl: '' }, loginOn = false;
  const readLogin = async () => { try { const r = await window.lumadock?.loginGet?.(); if (r?.ok) loginOn = Boolean(r.on); } catch {} return loginOn; };
  window.lumadock?.onLoginChanged?.(on => { loginOn = Boolean(on); });
  window.__lumadockSetLogin = async on => { try { const r = await window.lumadock?.loginSet?.(Boolean(on)); if (r?.ok) loginOn = Boolean(r.on); } catch {} return loginOn; };
  window.__lumadockOptions = {
    defaults: { ...DEFAULTS },
    prefs: () => ({ ...prefs }),
    /** Options that become real, all at once. */
    save(changes, { quiet = false } = {}) { Object.assign(prefs, changes); save(); if (!quiet) { jump(); feel('happy', 1400); chime('pop'); } },
    login: () => loginOn,
    extras: () => ({ city: extras.city || '', calendarUrl: extras.calendarUrl || '' }),
    /** What may have changed somewhere else: read again, all at the same time. */
    async refresh() { const r = await Promise.all([readLogin(), window.lumadock?.extrasConfig?.()]).catch(() => []); if (r[1]?.ok) extras = r[1].config; },
    async saveExtras(patch) { const r = await window.lumadock.extrasConfig(patch); if (!r?.ok) return r?.error || t('common.error'); extras = r.config; window.__lumadockRefreshInfo?.(); return ''; },
    badges: () => BADGES.map(b => ({ id: b.id, icon: b.icon, on: badges.has(b.id) })),
    test: runTest
  };
  window.__lumadockOptions.refresh();
  window.__lumadockFeed = feed;
  window.__lumadockTogglePref = key => {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) return false;
    prefs[key] = !prefs[key];
    save();
    return prefs[key];
  };

  // ---------- the character in the Settings window: drawn with the options you are trying out ----------
  const later = (ms, fn) => setTimeout(fn, ms);
  const pFeel = (mood, ms) => { pv.feeling = mood; pv.feelingUntil = now() + ms; };
  const hop = () => { pv.bounceAt = now(); };
  const PREVIEWS = {
    lights: colour => { hop(); pv.feeling = null; pv.light = colour; pv.lightUntil = now() + 1800; },
    faces: () => ['happy', 'curious', 'surprised', 'cool', 'heart'].forEach((mood, i) => later(i * 850, () => { hop(); pFeel(mood, 800); })),
    blink: () => [0, 450, 900].forEach(ms => later(ms, () => pFeel('blink', 160))),
    dance: () => { pv.danceUntil = now() + 3200; },
    sleep: () => pFeel('sleep', 3200),
    hello: () => { hop(); pFeel('happy', 1300); pv.waveUntil = now() + 1300; },
    hunger: () => { pFeel('sad', 1800); later(1900, () => { hop(); pFeel('happy', 900); }); },
    confetti: () => { hop(); pFeel('happy', 900); },
    chimes: () => { for (const note of MELODIES.done) synth(...note); pFeel('happy', 700); }
  };
  window.__lumadockPreviewDemo = (name, value) => PREVIEWS[name]?.(value);
  window.__lumadockPreviewPrefs = p => { pv.prefs = p ? { ...p } : null; };
  window.__lumadockDrawPreview = draw => {
    const keep = { prefs: { ...prefs }, feeling, feelingUntil, bounceAt, danceDemoUntil, waveUntil, showAt, byeAt, popAt, nextBlink, lastWake,
      spotify: spotifyState, angry: typeof angry === 'number' ? angry : 0, dizzy: typeof dizzy === 'number' ? dizzy : 0, basket: window.__lumadockBasket, locker: window.__lumadockLockerDraw };
    if (pv.prefs) Object.assign(prefs, pv.prefs);
    feeling = pv.feeling; feelingUntil = pv.feelingUntil; bounceAt = pv.bounceAt; danceDemoUntil = pv.danceUntil;
    waveUntil = pv.waveUntil; showAt = null; byeAt = null; popAt = -1e9; nextBlink = pv.nextBlink || now() + 2000; lastWake = Date.now();
    spotifyState = { is_playing: false, track: null }; angry = 0; dizzy = 0; window.__lumadockBasket = null; window.__lumadockLockerDraw = true;
    previewing = true;
    try { draw(); }
    finally {
      previewing = false; pv.nextBlink = nextBlink;
      for (const k of Object.keys(prefs)) delete prefs[k];
      Object.assign(prefs, keep.prefs);
      ({ feeling, feelingUntil, bounceAt, danceDemoUntil, waveUntil, showAt, byeAt, popAt, nextBlink, lastWake } = keep);
      spotifyState = keep.spotify; angry = keep.angry; dizzy = keep.dizzy; window.__lumadockBasket = keep.basket; window.__lumadockLockerDraw = keep.locker;
    }
  };
})();
