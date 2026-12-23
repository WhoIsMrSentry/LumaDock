'use strict';
// Sounds and clocks behind the Focus page (src/ui/pages/focus-page.js), running whether the page is open or not:
// rain, café, brown noise and a calm tone made with Web Audio (no sound files), quick countdowns, a stopwatch and
// the 20-20-20 eye break. The focus timer itself lives in lumadock-fun.js (window.__lumadockFocus).
(function focusClocks() {
  const ld = window.ld;
  if (!ld?.bus) return;
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const changed = () => ld.bus.emit('tools:data', { what: 'clocks' });

  // ---------------------------------------------------------------- sounds
  const TRACKS = ['rain', 'cafe', 'brown', 'alpha'];
  const saved = (() => { try { return JSON.parse(localStorage.getItem('lumadock:ambient') || '{}') || {}; } catch { return {}; } })();
  const ambState = {
    on: new Set(Array.isArray(saved.on) ? saved.on.filter(x => TRACKS.includes(x)) : []), // your mix: starts together with a focus session
    vol: Number.isFinite(saved.vol) ? Math.max(0.05, Math.min(1, saved.vol)) : 0.45
  };
  let actx = null, master = null;
  const nodes = new Map();

  function makeNoiseBuffer(ctx, modeName) {
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    if (modeName === 'brown') {
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        data[i] = last * 3.2;
      }
    } else if (modeName === 'cafe') {
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.95 * b2 + w * 0.048;
        data[i] = (b0 + b1 + b2) * 0.45;
      }
    } else {
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  function startTrack(id) {
    if (nodes.has(id)) return;
    actx ||= new AudioContext();
    if (actx.state === 'suspended') actx.resume().catch(() => {});
    if (!master) {
      master = actx.createGain();
      master.gain.value = ambState.vol * 0.25;
      master.connect(actx.destination);
    }
    const stopList = [];
    const chGain = actx.createGain();
    chGain.connect(master);

    if (id === 'rain') {
      chGain.gain.value = 0.42;
      const src = actx.createBufferSource();
      src.buffer = makeNoiseBuffer(actx, 'rain');
      src.loop = true;
      const bp = actx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1150; bp.Q.value = 0.55;
      const lp = actx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 3400;
      src.connect(bp).connect(lp).connect(chGain);
      src.start();
      stopList.push(src);
    } else if (id === 'cafe') {
      chGain.gain.value = 0.55;
      const src = actx.createBufferSource();
      src.buffer = makeNoiseBuffer(actx, 'cafe');
      src.loop = true;
      const lp = actx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 520;
      const lfo = actx.createOscillator(), lfoG = actx.createGain();
      lfo.frequency.value = 0.14; lfoG.gain.value = 140;
      lfo.connect(lfoG).connect(lp.frequency);
      src.connect(lp).connect(chGain);
      src.start(); lfo.start();
      stopList.push(src, lfo);
    } else if (id === 'brown') {
      chGain.gain.value = 0.65;
      const src = actx.createBufferSource();
      src.buffer = makeNoiseBuffer(actx, 'brown');
      src.loop = true;
      const lp = actx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 280;
      src.connect(lp).connect(chGain);
      src.start();
      stopList.push(src);
    } else if (id === 'alpha') {
      chGain.gain.value = 0.14;
      for (const freq of [216, 226, 324]) {
        const o = actx.createOscillator();
        o.type = 'sine';
        o.frequency.value = freq;
        const g = actx.createGain();
        g.gain.value = freq > 300 ? 0.25 : 0.4;
        o.connect(g).connect(chGain);
        o.start();
        stopList.push(o);
      }
    }
    nodes.set(id, { chGain, stopList });
  }

  function stopTrack(id) {
    const n = nodes.get(id);
    if (!n) return;
    nodes.delete(id);
    for (const s of n.stopList) { try { s.stop(); } catch {} try { s.disconnect(); } catch {} }
    try { n.chGain.disconnect(); } catch {}
  }

  function sync() {
    if (master && actx) master.gain.setTargetAtTime(ambState.vol * 0.25, actx.currentTime, 0.04);
    for (const id of TRACKS) if (ambState.on.has(id)) startTrack(id); else stopTrack(id);
    try { localStorage.setItem('lumadock:ambient', JSON.stringify({ on: [...ambState.on], vol: ambState.vol })); } catch {}
    changed();
  }
  const sounds = {
    TRACKS, sync,
    get volume() { return ambState.vol; },
    playing: id => nodes.has(id),
    toggle(id) { if (nodes.has(id)) ambState.on.delete(id); else ambState.on.add(id); for (const x of [...ambState.on]) if (x !== id && !nodes.has(x)) ambState.on.delete(x); sync(); },
    setVolume(v) { ambState.vol = Math.max(0.05, Math.min(1, v)); if (master) master.gain.setTargetAtTime(ambState.vol * 0.25, actx.currentTime, 0.04); },
    quiet() { for (const id of TRACKS) stopTrack(id); changed(); } // the mix is kept for next time
  };

  // ---------------------------------------------------------------- countdowns, stopwatch, eye break
  // ---------------------------------------------------------------- sleep timer: it runs in the main process (sleep-timer.cjs)
  const api = window.lumadock || {}, sleep = { state: { on: false, sleep: true, able: false } };
  function slept(state) {
    const before = sleep.state; sleep.state = { able: before.able, ...state };
    if (state.fading && !before.fading) ld.live?.news.sleep();
    if (state.done) sounds.quiet();
    if (state.woke) window.__lumadockFlash?.(t('live.more10'), 2600);
    if (state.lost) window.__lumadockFlash?.(t('toolPages.focus.sleepLost'), 4000);
    if (before.on !== state.on || before.sleep !== state.sleep || before.mode !== state.mode) changed();
  }
  /** what: { act: 'start', minutes } | { act: 'end' } | { act: 'more', minutes } | { act: 'stop' } | { act: 'sleep', on } → { ok, error } */
  sleep.ask = async what => { const r = await api.sleepTimer?.(what).catch(error => ({ ok: false, error: error.message })) || { ok: false }; if (r.ok) slept(r.state); return r; };
  api.onSleepTimer?.(slept); sleep.ask();

  const EYES = 20 * 60000;
  const timers = [], watch = { running: false, from: 0, kept: 0, laps: [] };
  let eyesAt = 0;
  const clocks = ld.clocks = {
    sounds, timers, watch, sleep,
    addTimer(minutes, label) { timers.push({ id: String(Date.now()) + timers.length, label, minutes, endAt: Date.now() + minutes * 60000 }); timers.sort((a, b) => a.endAt - b.endAt); changed(); },
    dropTimer(id) { const i = timers.findIndex(x => x.id === id); if (i >= 0) timers.splice(i, 1); changed(); },
    watchMs: () => watch.kept + (watch.running ? Date.now() - watch.from : 0),
    watchToggle() { if (watch.running) { watch.kept = clocks.watchMs(); watch.running = false; } else { watch.from = Date.now(); watch.running = true; } changed(); },
    watchLap() { watch.laps.push(clocks.watchMs()); changed(); },
    watchReset() { Object.assign(watch, { running: false, from: 0, kept: 0, laps: [] }); changed(); },
    get eyes() { return eyesAt; },
    setEyes(on) { eyesAt = on ? Date.now() + EYES : 0; changed(); }
  };
  setInterval(() => {
    const now = Date.now();
    for (const done of timers.filter(x => x.endAt <= now)) {
      clocks.dropTimer(done.id);
      if (!ld.live?.news.timer(done)) { window.__lumadockFlash?.(t('toolPages.focus.timerDone', { name: done.label }), 5000); window.__lumadockChime?.('party'); }
    }
    if (eyesAt && now >= eyesAt) {
      eyesAt = now + EYES; changed();
      if (!ld.live?.news.eyes()) { window.__lumadockFlash?.(t('toolPages.focus.eyesNow'), 5000); window.__lumadockChime?.('pop'); }
    }
  }, 400);
})();
