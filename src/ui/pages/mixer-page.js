'use strict';
// Mixer: how loud each program is, where the sound comes out, and how bright the screens are.
(function mixerPage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html, data } = ld, raw = html.raw;

  /** Sends the last value only: every change starts a helper program, so they must not pile up while you drag. */
  function latest(send) {
    let next = null, busy = false;
    return async value => {
      next = { value }; if (busy) return; busy = true;
      while (next) { const { value: now } = next; next = null; await send(now); }
      busy = false;
    };
  }
  const lines = new Map(), lane = (key, send) => { if (!lines.has(key)) lines.set(key, latest(send)); return lines.get(key); };
  const app = id => data.audio?.sessions?.find(s => String(s.pid) === id), screen = id => data.monitors?.find(m => String(m.id) === id);
  const level = m => Number(m.value ?? m.brightness ?? 50);
  const show = (el, v) => { const n = el.closest('.mx-line,.mx-screen')?.querySelector('b.ld-num'); if (n) n.textContent = ld.num.pct(v); };

  function apps() {
    const a = data.audio; if (!a) return P.loading();
    if (a.unsupported) return P.empty('mixer', P.$('notHere'), P.$('notHereText'));
    if (a.locked?.length && !a.sessions?.length) return P.empty('music', P.$('locked', { name: a.locked.join(' + ') }), P.$('lockedText'), raw(html`<button type="button" class="ld-btn" data-act="unlock">${P.$('unlock')}</button>`));
    if (!a.sessions?.length) return P.empty('music', P.$('quiet'), P.$(a.macPartialMixer ? 'quietMac' : 'quietText'));
    return P.list(a.sessions.map(s => raw(html`<div class="mx-line${s.muted ? ' is-muted' : ''}">${P.btn('mute', s.muted ? 'mute' : 'speaker', P.$(s.muted ? 'unmute' : 'mute', { name: s.name || s.process }), { id: s.pid })}<span class="ld-ellipsis" title="${s.name || s.process}">${s.name || s.process}</span><ld-slider data-on="volume" data-id="${s.pid}" min="0" max="100" value="${s.volume}" label="${P.$('volumeOf', { name: s.name || s.process })}"></ld-slider><b class="ld-num">${ld.num.pct(s.volume)}</b></div>`)));
  }
  const outputs = () => (data.audio?.devices || []).map(d => raw(html`<button type="button" class="mx-out${d.active ? ' is-on' : ''}" data-act="device" data-id="${d.id}" aria-pressed="${Boolean(d.active)}" title="${d.name}"><ld-icon name="${/head|kulak|buds|phone|airpod/i.test(d.name) ? 'headphones' : 'speaker'}" size="15"></ld-icon><span class="ld-ellipsis">${d.name}</span>${d.active ? raw('<ld-icon name="check" size="14"></ld-icon>') : ''}</button>`));

  const P = ld.toolPage({
    view: 'mixer', data: ['audio', 'monitors', 'context'],
    tools: () => P.btn('refresh', 'refresh', P.t('common.refresh')),
    panel: () => {
      const out = outputs(), screens = data.monitors || [];
      return html`<div class="tk-cols" style="--cols:1fr 250px"><section>${apps()}</section><section class="mx-side" data-scroll>${out.length ? raw(html`${P.caps(P.$('outputs'))}${out}`) : ''}${screens.length ? raw(html`${P.caps(P.$('brightness'))}${screens.map(m => raw(html`<div class="mx-screen"><span class="ld-ellipsis" title="${m.name}">${m.name || P.$('screen')}</span><b class="ld-num">${ld.num.pct(level(m))}</b><ld-slider data-on="brightness" data-id="${m.id}" min="0" max="100" value="${level(m)}" label="${P.$('brightnessOf', { name: m.name || P.$('screen') })}"></ld-slider></div>`))}`) : ''}</section></div>`;
    },
    bar: () => {
      const c = data.context;
      return html`<ld-icon name="mic" size="14"></ld-icon><span class="ld-grow">${P.$(c.ducked ? 'ducked' : 'duck')}</span>${c.undoAvailable ? raw(html`<button type="button" class="ld-btn ld-btn--sm" data-act="undo">${P.$('undo')}</button>`) : ''}${P.toggle('duck', c.rules?.meetingDuck, P.$('duck'))}`;
    },
    load: () => { data.refresh('audio', true); data.refresh('monitors'); data.refresh('context'); },
    inputs: {
      volume: (v, el) => { const s = app(el.dataset.id); if (!s) return; s.volume = Math.round(v); show(el, v); lane(`app:${s.pid}`, x => P.ask('audioSetApp', s.pid, x))(s.volume); },
      brightness: (v, el) => { const m = screen(el.dataset.id); if (!m) return; m.value = Math.round(v); show(el, v); lane(`screen:${m.id}`, x => P.ask('brightnessSet', m.id, x))(m.value); }
    },
    picks: { duck: async on => { const r = await P.get('contextRules', { meetingDuck: on }); if (r?.state) data.set('context', r.state); return Boolean(r); } },
    acts: {
      unlock: async () => { await P.ask('permissionNeed', 'music'); await data.refresh('audio', true); },
      refresh: () => Promise.all([data.refresh('audio', true), data.refresh('monitors')]),
      mute: async id => { const r = await P.get('audioMuteApp', Number(id), !app(id)?.muted); if (r?.sessions) data.set('audio', r); },
      device: async id => { const r = await P.get('audioSetDevice', id); if (r?.devices) data.set('audio', r); },
      undo: async () => { if (await P.get('contextUndo')) await data.refresh('context'); }
    },
    css: `
.mx-line{display:flex;align-items:center;gap:10px;flex:none;height:42px;padding:0 14px 0 7px;border-radius:var(--ld-radius-md);background:var(--ld-surface-1)}.mx-line>span{width:112px;flex:none;font-size:var(--ld-fs-sm);font-weight:var(--ld-fw-semibold);color:var(--ld-text-strong)}.mx-line ld-slider{flex:1}.mx-line b{width:38px;text-align:right;font-size:var(--ld-fs-xs);color:var(--ld-text-3)}.mx-line.is-muted :is(span,ld-slider,b){opacity:.45}.mx-line.is-muted .ld-btn{color:var(--ld-bad)}
.mx-side{overflow:auto;padding:1px 6px 1px 1px}.mx-out{display:flex;align-items:center;gap:9px;flex:none;height:34px;padding:0 12px;border:0;border-radius:var(--ld-radius-sm);background:var(--ld-surface-1);color:var(--ld-text-2);font-size:var(--ld-fs-sm);text-align:left;cursor:pointer}.mx-out span{flex:1}.mx-out:hover{background:var(--ld-surface-2)}.mx-out.is-on{color:var(--ld-accent);box-shadow:inset 0 0 0 1px var(--ld-accent-line)}
.mx-side .tk-caps:not(:first-child){margin-top:6px}.mx-screen{display:grid;grid-template-columns:1fr auto;gap:0 8px;flex:none;padding:7px 12px 4px;border-radius:var(--ld-radius-sm);background:var(--ld-surface-1);font-size:var(--ld-fs-sm)}.mx-screen b{font-size:var(--ld-fs-xs);color:var(--ld-text-3)}.mx-screen ld-slider{grid-column:1/-1}`
  });
})();
