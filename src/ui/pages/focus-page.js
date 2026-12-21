'use strict';
// Focus: the focus timer with background sounds, quick countdowns with the eye break, and a stopwatch.
// Timer: window.__lumadockFocus (lumadock-fun.js). Sounds and clocks: ld.clocks (focus-ui.js).
(function focusPage() {
  const ld = window.ld, C = ld?.clocks;
  if (!ld?.toolPage || !C) return;
  const { html } = ld, raw = html.raw, L = ld.toolLogic;
  const F = () => window.__lumadockFocus, two = n => String(n).padStart(2, '0');
  const at = ms => new Date(ms).toLocaleTimeString(window.__lumadockLocale?.(), { hour: '2-digit', minute: '2-digit' });
  const PRESETS = [15, 25, 45, 60], QUICK = [1, 3, 5, 10, 20, 30];

  const draw = {
    focus() {
      const f = F(); if (!f) return '';
      if (f.active()) return html`<div class="fo-run"><div class="fo-ring"><ld-progress variant="ring" data-ring value="${f.left()}" max="${f.length()}" tint="#ffb35c"></ld-progress><div><b class="ld-num" data-left>${f.label()}</b><small>${P.$('of', { count: Math.round(f.length() / 60000) })}</small></div></div>
        <div class="ld-stack" style="--gap:12px"><div><h3 data-end>${P.$('doneAt', { time: at(Date.now() + f.left()) })}</h3><p class="tk-hint">${P.$('runningText')}</p></div><div class="ld-inline"><button type="button" class="ld-btn" data-act="more" data-id="5">+5 ${P.$('min')}</button><button type="button" class="ld-btn" data-act="more" data-id="15">+15 ${P.$('min')}</button><button type="button" class="ld-btn ld-btn--danger" data-act="stop">${P.$('stop')}</button></div></div></div>`;
      const sec = f.chosen(), parts = [['hours', Math.floor(sec / 3600), 3600], ['minutes', Math.floor(sec % 3600 / 60), 60], ['seconds', sec % 60, 1]];
      const dial = ([name, value, unit]) => raw(html`<div class="fo-dial" data-unit="${unit}">${P.btn('dial', 'plus', P.$('moreOf', { name: P.$(name) }), { id: unit })}<b class="ld-num">${two(value)}</b>${P.btn('dial', 'minus', P.$('lessOf', { name: P.$(name) }), { id: -unit })}<small>${P.$(name)}</small></div>`);
      return html`<div class="fo-set"><div class="fo-dials">${dial(parts[0])}<i>:</i>${dial(parts[1])}<i>:</i>${dial(parts[2])}</div>
        <div class="fo-side"><div class="fo-presets">${PRESETS.map(m => raw(html`<button type="button" class="ld-chip" data-act="preset" data-id="${m}" aria-pressed="${sec === m * 60}">${m} ${P.$('min')}</button>`))}</div><button type="button" class="ld-btn ld-btn--primary fo-go" data-act="start"><ld-icon name="play"></ld-icon>${P.$('start')}</button></div></div>`;
    },
    timers: () => html`<div class="tk-cols" style="--cols:1fr 236px"><section>${C.timers.length ? P.list(C.timers.map(x => P.row({ icon: 'hourglass', tint: '#ffb35c', title: x.label, sub: P.$('endsAt', { time: at(x.endAt) }), trail: raw(html`<b class="fo-time ld-num" data-timer="${x.id}">${L.clock(x.endAt - Date.now() + 999)}</b>${P.btn('drop', 'close', P.$('dropTimer', { name: x.label }), { id: x.id })}`) }))) : P.empty('hourglass', P.$('noTimers'), P.$('noTimersText'))}</section>
      <section><div class="fo-eyes"><ld-icon name="eye" size="20"></ld-icon><b>${P.$('eyes')}</b><p class="tk-hint">${P.$('eyesText')}</p><div class="ld-inline">${P.toggle('eyes', Boolean(C.eyes), P.$('eyes'))}<small data-eyes>${C.eyes ? P.$('eyesNext', { time: at(C.eyes) }) : ''}</small></div></div></section></div>`,
    watch() {
      const w = C.watch, n = w.laps.length;
      return html`<div class="tk-cols" style="--cols:${n ? '1fr 250px' : '1fr'}"><section class="fo-watch"><output class="ld-num" data-watch>${precise(C.watchMs())}</output><div class="ld-inline"><button type="button" class="ld-btn ${w.running ? '' : 'ld-btn--primary'}" data-act="watch"><ld-icon name="${w.running ? 'pause' : 'play'}"></ld-icon>${P.$(w.running ? 'pause' : w.kept ? 'resume' : 'startWatch')}</button><button type="button" class="ld-btn" data-act="lap" ${w.running ? '' : raw('disabled')}>${P.$('lap')}</button>${P.btn('watch-reset', 'reset', P.t('common.reset'), { off: !w.kept && !w.running })}</div></section>
        ${n ? raw(html`<section>${P.list(w.laps.map((ms, i) => raw(html`<div class="fo-lap ld-num"><span>${P.$('lapNo', { count: i + 1 })}</span><b>${precise(ms - (w.laps[i - 1] || 0))}</b><small>${precise(ms)}</small></div>`)).reverse())}</section>`) : ''}</div>`;
    }
  };
  /** 1:05.3 */
  const precise = ms => `${L.clock(ms)}.${Math.floor(ms % 1000 / 100)}`;

  const P = ld.toolPage({
    view: 'focus', tabs: ['focus', 'timers', 'watch'], data: ['clocks'],
    fieldKey: () => '',
    field: () => (P.tab === 'timers' ? html`<form class="ld-inline" data-form="timer">${QUICK.map(m => raw(html`<button type="button" class="ld-chip" data-act="quick" data-id="${m}">${m} ${P.$('min')}</button>`))}<span class="ld-grow"></span><input class="ld-input" name="label" maxlength="40" style="width:140px;height:28px" placeholder="${P.$('timerName')}"><input class="ld-input" name="minutes" type="number" min="1" max="1440" step="1" required style="width:66px;height:28px" placeholder="${P.$('min')}" aria-label="${P.$('minutes')}"><button class="ld-btn ld-btn--sm ld-btn--primary">${P.$('startWatch')}</button></form>` : ''),
    panel: () => draw[P.tab](),
    bar: () => (P.tab === 'focus' ? html`<span>${P.$('sounds')}</span>${C.sounds.TRACKS.map(id => raw(html`<button type="button" class="ld-chip" data-act="sound" data-id="${id}" aria-pressed="${C.sounds.playing(id)}"><ld-icon name="${{ rain: 'rain', cafe: 'coffee', brown: 'noise', alpha: 'moon' }[id]}"></ld-icon>${P.$('sound.' + id)}</button>`))}<span class="ld-grow"></span><ld-icon name="speaker" size="14"></ld-icon><ld-slider data-on="volume" min="5" max="100" value="${Math.round(C.sounds.volume * 100)}" label="${P.$('volume')}" style="width:110px"></ld-slider>` : ''),
    render: page => page.el.panel.addEventListener('wheel', e => { // scroll on a number to change it
      const dial = e.target.closest('.fo-dial'), f = F(); if (!dial || !f) return;
      e.preventDefault(); f.choose(f.chosen() + (e.deltaY < 0 ? 1 : -1) * Number(dial.dataset.unit)); P.update();
    }, { passive: false }),
    tick: () => {
      const f = F(), box = P.el.panel, put = (sel, text) => { const n = box.querySelector(sel); if (n && n.textContent !== text) n.textContent = text; };
      if (P.tab === 'focus') {
        if (Boolean(box.querySelector('[data-ring]')) !== Boolean(f?.active())) { P.update(); return; } // started or finished somewhere else
        if (!f?.active()) return;
        put('[data-left]', f.label()); put('[data-end]', P.$('doneAt', { time: at(Date.now() + f.left()) }));
        const ring = box.querySelector('[data-ring]'), left = String(Math.round(f.left() / 1000) * 1000); if (ring.getAttribute('value') !== left) { ring.setAttribute('max', f.length()); ring.setAttribute('value', left); }
      } else if (P.tab === 'timers') { for (const x of C.timers) put(`[data-timer="${x.id}"]`, L.clock(x.endAt - Date.now() + 999)); }
      else put('[data-watch]', precise(C.watchMs()));
    },
    inputs: { volume: v => C.sounds.setVolume(Number(v) / 100) }, picks: { volume: v => { C.sounds.setVolume(Number(v) / 100); if (C.sounds.TRACKS.some(C.sounds.playing)) C.sounds.sync(); }, eyes: on => C.setEyes(on) },
    acts: {
      dial: unit => { F().choose(F().chosen() + Number(unit)); }, preset: m => { F().choose(Number(m) * 60); }, start: () => { F().start(); C.sounds.sync(); }, more: m => { F().add(Number(m) * 60); }, stop: () => { F().stop(); C.sounds.quiet(); },
      sound: id => C.sounds.toggle(id), quick: m => C.addTimer(Number(m), P.value('label').trim() || `${m} ${P.$('min')}`), drop: id => C.dropTimer(id),
      watch: () => C.watchToggle(), lap: () => C.watchLap(), 'watch-reset': () => C.watchReset()
    },
    forms: { timer: (v, form) => { const m = Math.max(1, Math.min(1440, Math.round(Number(v.minutes)))); C.addTimer(m, v.label.trim() || `${m} ${P.$('min')}`); form.reset(); } },
    css: `
.fo-set,.fo-run{display:flex;align-items:center;justify-content:center;gap:34px;flex:1}.fo-dials{display:flex;align-items:center;gap:4px;padding:10px 16px 12px;border-radius:var(--ld-radius-xl);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1)}
.fo-dial{display:flex;flex-direction:column;align-items:center;width:74px}.fo-dial b{font-size:44px;line-height:1.1;font-weight:var(--ld-fw-bold);letter-spacing:-.04em;color:var(--ld-text-strong)}.fo-dial small{margin-top:2px;font-size:var(--ld-fs-xs);color:var(--ld-text-3)}.fo-dials i{font:700 32px var(--ld-font);color:var(--ld-text-4);margin-bottom:22px}
.fo-side{display:flex;flex-direction:column;gap:12px;width:190px}.fo-presets{display:grid;grid-template-columns:1fr 1fr;gap:6px}.fo-presets .ld-chip{justify-content:center;height:30px}.fo-go{height:42px;font-size:var(--ld-fs-md)}
.fo-ring{position:relative;width:158px;height:158px}.fo-ring ld-progress{--size:158px}.fo-ring circle{stroke-width:2.4}.fo-ring>div{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}.fo-ring b{font-size:32px;line-height:1.15;font-weight:var(--ld-fw-bold);letter-spacing:-.03em;color:var(--ld-text-strong)}.fo-ring small{font-size:var(--ld-fs-xs);color:var(--ld-text-3)}.fo-run h3{font-size:var(--ld-fs-xl);color:var(--ld-text-strong)}
.fo-time{font-size:var(--ld-fs-lg);color:#ffb35c;margin-right:4px}.fo-eyes{display:flex;flex-direction:column;gap:6px;padding:14px 16px;border-radius:var(--ld-radius-lg);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1)}.fo-eyes>ld-icon{color:#7fd8ff}.fo-eyes b{color:var(--ld-text-strong)}.fo-eyes small{color:var(--ld-text-3);font-size:var(--ld-fs-xs)}.fo-eyes .ld-inline{margin-top:4px}
.fo-watch{align-items:center;justify-content:center;gap:14px!important}.fo-watch output{font-size:56px;line-height:1.1;font-weight:var(--ld-fw-bold);letter-spacing:-.04em;color:var(--ld-text-strong)}
.fo-lap{display:flex;gap:10px;align-items:baseline;flex:none;padding:6px 12px;border-radius:var(--ld-radius-sm);background:var(--ld-surface-1);font-size:var(--ld-fs-sm)}.fo-lap span{flex:1;color:var(--ld-text-3)}.fo-lap b{color:var(--ld-text-strong)}.fo-lap small{color:var(--ld-text-3)}
.tk-focus input[type=number]::-webkit-inner-spin-button{display:none}`
  });
})();
