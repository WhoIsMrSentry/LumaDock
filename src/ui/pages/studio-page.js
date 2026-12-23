'use strict';
// Studio: what you do with the screen (cut out, record, measure, pin), the open windows, setups that open a whole
// project with one click, and what LumaDock may do by itself.
(function studioPage() {
  const ld = window.ld;
  if (!ld?.toolPage || !ld.data?.recorder) return;
  const { html, data } = ld, raw = html.raw, api = window.lumadock, rec = data.recorder;
  /* global setMode */
  const mac = api.platform === 'darwin', keys = k => (mac ? `⌘⌥${k}` : `Ctrl+Alt+${k}`);
  const RULES = [['meetingDuck', 'speaker', '#7fd8ff'], ['aiQuestionDuck', 'bot', '#b98cff'], ['flowGuard', 'focus', '#ffb35c'], ['ideMode', 'code', '#5ad1c4'], ['autoActionStrip', 'clips', '#c6e994']];
  let adding = false;

  const card = (act, icon, tint, sub, { on, title = P.$('do.' + act), off = false } = {}) => raw(html`<button type="button" class="su-card${on ? ' is-on' : ''}" data-act="${act}" style="--tint:${tint}" ${on === undefined ? '' : raw(`aria-pressed="${Boolean(on)}"`)} ${off ? raw('disabled') : ''}><ld-icon name="${icon}" size="19"></ld-icon><b>${title}</b><small>${sub}</small></button>`);
  const draw = {
    capture() {
      const c = data.context, w = c.lastWindow;
      return html`<div class="su-grid">${card('snip', 'snip', '#ff9a9e', keys('S'))}${card('record', rec.on ? 'stop' : 'record', '#ff5f56', rec.on ? raw(html`<span data-rec>${rec.label()}</span>`) : P.$('recordSub'), { on: rec.on, title: P.$(rec.on ? 'do.recordStop' : 'do.record') })}${card('pick', 'picker', '#ff85b3', window.__lumadockLastColour?.() || P.$('pickSub'))}${card('ruler', 'ruler', '#7fd8ff', P.$('rulerSub'))}
        ${card('pin', 'pin', '#ffd166', w ? w.process : P.$('pinNone'), { off: !w })}${card('unpin', 'close', '#ff9a9e', data.pins ? P.$('pinsOpen', { count: data.pins }) : P.$('pinsNone'), { off: !data.pins })}${card('awake', 'coffee', '#c6e994', P.$(c.caffeine ? 'awakeOn' : 'awakeOff'), { on: c.caffeine })}${card('shield', 'shield', '#8ab4ff', P.$(c.shield ? 'shieldOn' : 'shieldOff'), { on: c.shield })}</div>`;
    },
    windows() {
      const list = data.windows;
      if (!list) return P.loading();
      if (!list.length) return P.empty('windowLeft', P.$('noWindows'), P.$('noWindowsText'));
      return P.list(list.map(w => {
        const id = w.hwnd, snap = (icon, how) => P.btn('snap', icon, P.$('snap.' + how), { id: `${id}|${how}` });
        const state = [w.topmost && P.$('state.pinned'), w.ghost && P.$('state.ghost'), !mac && w.opacity < 100 && P.$('state.clear', { pct: w.opacity })].filter(Boolean).join(' · ');
        return P.row({ icon: 'monitor', tint: w.topmost ? '#ffd166' : '#8ab4ff', title: w.title || w.process, sub: [w.process, state].filter(Boolean).join(' · '), hint: w.title,
          trail: mac ? P.btn('front', 'external', P.t('common.open'), { id }) : raw(html`${snap('windowLeft', 'left')}${snap('windowRight', 'right')}${snap('columns', 'left65')}${snap('expand', 'max')}<span class="su-line"></span>${P.btn('win-pin', 'pin', P.$('winPin'), { id, on: w.topmost })}${P.btn('win-clear', 'eye', P.$('winClear'), { id, on: w.opacity < 100 })}${P.btn('win-ghost', 'ghost', P.$('winGhost'), { id, on: w.ghost })}`) });
      }));
    },
    setups() {
      const spaces = data.context.workspaces || [];
      if (!data.profiles.length && !spaces.length) return P.empty('layers', P.$('noSetups'), P.$('noSetupsText'), adding ? '' : raw(html`<button type="button" class="ld-btn ld-btn--primary" data-act="add">${P.$('addSetup')}</button>`));
      const line = (kind, x, icon, sub) => P.row({ icon, tint: '#b98cff', title: x.name, sub, act: kind + '-go', id: x.id, trail: raw(html`${P.btn(kind + '-go', 'play', P.$('launch'), { id: x.id, text: true, look: 'plain' })}${P.btn(kind + '-del', 'trash', P.$('removeSetup', { name: x.name }), { id: x.id, sure: true })}`) });
      return P.list([...data.profiles.map(p => line('prof', p, 'folder', [p.dir, p.url].filter(Boolean).join(' · '))), ...spaces.map(w => line('ws', w, 'layers', [...(w.urls || []), ...(w.apps || []), w.caffeine ? P.$('do.awake') : ''].filter(Boolean).join(' · ')))]);
    },
    auto: () => P.list(RULES.map(([id, icon, tint]) => P.row({ icon, tint, title: P.$(`rule.${id}.title`), sub: P.$(`rule.${id}.text`), trail: P.toggle('rule', data.context.rules?.[id], P.$(`rule.${id}.title`), id) })), 'is-tight')
  };
  const windowsAfter = fn => async (...args) => { if (await fn(...args)) await data.refresh('windows'); };
  const find = id => data.windows?.find(w => String(w.hwnd) === id);
  const state = r => { if (r?.state) data.set('context', r.state); return Boolean(r); };

  const P = ld.toolPage({
    view: 'studio', tabs: ['capture', 'windows', 'setups', 'auto'], data: ['context', 'windows', 'sources', 'profiles', 'pins', 'recorder'],
    tools: () => (P.tab === 'windows' ? P.btn('refresh', 'refresh', P.t('common.refresh')) : P.tab === 'setups' && (data.profiles.length || data.context.workspaces?.length) ? P.btn('add', adding ? 'close' : 'plus', P.$(adding ? 'cancel' : 'addSetup')) : ''),
    fieldKey: () => adding,
    field: () => (P.tab === 'setups' && adding ? html`<form class="ld-inline" data-form="setup"><input class="ld-input" name="name" maxlength="40" required style="width:140px" placeholder="${P.$('setupName')}"><input class="ld-input ld-grow" name="dir" maxlength="300" placeholder="${P.$('setupFolder')}"><input class="ld-input" name="url" maxlength="300" style="width:170px" placeholder="http://localhost:3000"><button class="ld-btn ld-btn--primary">${P.t('common.save')}</button></form>` : ''),
    panel: () => draw[P.tab](),
    bar: () => (P.tab === 'capture' && data.sources.length ? html`<ld-icon name="video" size="14"></ld-icon><span>${P.$('recordWhat')}</span>${P.select('source', rec.source, [['', P.$('wholeScreen')], ...data.sources.filter(s => s.kind !== 'screen' || data.sources.filter(x => x.kind === 'screen').length > 1).map(s => [s.id, s.name])], P.$('recordWhat'))}<span class="ld-grow"></span><span>${P.$('mic')}</span>${P.toggle('mic', rec.mic, P.$('mic'))}` : ''),
    load: tab => { adding = false; P.update(); if (tab === 'windows') data.refresh('windows'); else if (tab === 'setups') data.refresh('profiles'); else if (tab === 'capture') data.refresh('sources'); data.refresh('context'); },
    tick: () => { if (rec.on) { const el = P.el.panel.querySelector('[data-rec]'), s = rec.label(); if (el && el.textContent !== s) el.textContent = s; } },
    picks: {
      source: v => { rec.source = v; }, mic: v => { rec.mic = v; },
      rule: async (on, el) => state(await P.get('contextRules', { [el.dataset.id]: on }))
    },
    acts: {
      snip: () => { setMode('rest'); setTimeout(() => api.snipStart?.(), 90); },
      record: async () => { if (rec.on) { rec.stop(); return; } if (!await rec.start()) P.say(P.$('recFailed'), true); },
      pick: () => { window.__lumadockPickColor?.(); }, ruler: () => { P.ask('eyedropperStart', 'ruler'); },
      pin: async () => { const w = data.context.lastWindow; if (await P.get('winPin', '', 'pin', 1)) P.say(P.$('pinned', { title: w?.title || w?.process || '' })); },
      unpin: async () => { if (await P.get('pinsClear')) data.pins = 0; },
      awake: async () => { state(await P.get('caffeineSet', !data.context.caffeine)); }, shield: async () => { state(await P.get('shieldSet', !data.context.shield)); },
      refresh: () => data.refresh('windows'),
      snap: windowsAfter(key => { const [id, how] = key.split('|'); return P.get('winPin', id, 'snap', how); }),
      'win-pin': windowsAfter(id => P.get('winPin', id, 'pin', find(id)?.topmost ? 0 : 1)), 'win-clear': windowsAfter(id => P.get('winPin', id, 'opacity', find(id)?.opacity < 100 ? 100 : 75)), 'win-ghost': windowsAfter(id => P.get('winPin', id, 'ghost', find(id)?.ghost ? 0 : 1)),
      front: id => P.get('winPin', id, 'focus', 1),
      add: () => { adding = !adding; setTimeout(() => P.focus(), 0); },
      'prof-go': id => P.get('profilesRun', id), 'ws-go': id => P.get('workspaceLaunch', id),
      'prof-del': async id => { const r = await P.get('profilesDel', id); if (r) data.set('profiles', r.items || []); }, 'ws-del': async id => { state(await P.get('workspaceDelete', id)); }
    },
    forms: {
      setup: async v => {
        const name = v.name.trim(), dir = v.dir.trim(), url = v.url.trim() && !/^https?:\/\//i.test(v.url.trim()) ? `http://${v.url.trim()}` : v.url.trim();
        if (!dir && !url) { P.say(P.$('setupEmpty'), true); return; }
        const r = await P.get('profilesSave', { name, dir, url }); if (r) { adding = false; data.set('profiles', r.items || []); }
      }
    },
    leave: () => { adding = false; },
    css: `
.su-grid{display:grid;grid-template-columns:repeat(4,1fr);grid-auto-rows:1fr;gap:8px;flex:1 1 0;min-height:0}
.su-card{display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:2px;min-width:0;padding:8px 13px;border:0;border-radius:var(--ld-radius-md);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1);text-align:left;cursor:pointer;transition:background var(--ld-dur-fast),transform var(--ld-dur-fast) var(--ld-ease-out)}
.su-card:hover{background:var(--ld-surface-2)}.su-card:active{transform:scale(.97)}.su-card:disabled{opacity:.45;pointer-events:none}.su-card ld-icon{color:var(--tint);margin-bottom:5px}
.su-card b{font-size:var(--ld-fs-sm);font-weight:var(--ld-fw-semibold);color:var(--ld-text-strong)}.su-card :is(b,small){width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.su-card small{font-size:var(--ld-fs-xs);color:var(--ld-text-3)}
.su-card.is-on{background:color-mix(in srgb,var(--tint) 14%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--tint) 45%,transparent)}.su-card.is-on small{color:var(--tint)}
.su-line{width:1px;height:16px;margin:0 3px;background:var(--ld-line-strong)}.tk-studio .tk-bar .tk-select{height:28px;font-size:var(--ld-fs-xs);max-width:240px}`
  });
})();
