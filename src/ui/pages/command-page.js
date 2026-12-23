'use strict';
// The command field (Ctrl+Alt+Space): type a sum, "250 usd to try", "tr good morning", a slash command, or the name of
// an app, a project or an SSH host. Arrow keys choose, Enter does it. Below: the colours you picked last.
(function commandPage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html, data } = ld, raw = html.raw, L = ld.toolLogic, api = window.lumadock;
  /* global setMode */
  let query = '', at = 0, answer = null, asked = 0, timer = null;

  const ACTIONS = [['snip', 'snip', '#ff9a9e'], ['ruler', 'ruler', '#7fd8ff'], ['sticky', 'note', '#ffd166'], ['hide', 'eye', '#8ab4ff'], ['guide', 'walk', '#c6e994']];
  const DO = {
    snip: () => { setMode('rest'); setTimeout(() => api.snipStart?.(), 90); },
    ruler: () => { P.ask('eyedropperStart', 'ruler'); },
    sticky: () => { P.ask('stickyNoteCreate'); },
    hide: () => { P.ask('hideIslandTemp', 8000); },
    guide: () => ld.guide.start(),
    focus: minutes => { if (minutes) window.__lumadockFocus?.start(minutes * 60); ld.tools.open('focus'); }
  };
  const KIND = { ssh: ['terminal', '#5ad1c4'], project: ['folder', '#ffb35c'], app: ['apps', '#8ab4ff'] };

  /** Everything you can choose right now, best first: { icon, tint, title, sub, go } */
  function choices() {
    const list = [], cmd = L.slash(query);
    if (cmd && cmd.action !== 'help') list.push(slashChoice(cmd));
    if (answer && !cmd) list.push({ icon: answer.icon, tint: '#c6e994', title: answer.value, sub: answer.label, big: true, go: () => P.copy(answer.value) });
    if (cmd) return list.filter(Boolean);
    const apps = [
      ...ld.apps.list().filter(a => a.id !== 'command').map(a => ld.apps.view(a.id)).map(a => ({ icon: a.icon, tint: a.tint, title: a.name, sub: a.status, words: [a.name, a.id], go: () => ld.apps.open(a.id) })),
      ...ACTIONS.map(([id, icon, tint]) => ({ icon, tint, title: P.$('do.' + id), sub: P.$('action'), words: [P.$('do.' + id), id], go: DO[id] }))
    ];
    const found = data.launcher.map(i => ({ icon: (KIND[i.kind] || KIND.app)[0], tint: (KIND[i.kind] || KIND.app)[1], title: i.name, sub: i.sub && i.sub !== i.name ? i.sub : P.$('kind.' + (KIND[i.kind] ? i.kind : 'app')), words: [i.name, i.kind], go: async () => { if (await P.get('launcherRun', { kind: i.kind, target: i.target })) setMode('rest'); } }));
    if (!query.trim()) return [...found.slice(0, 6), ...apps.slice(0, Math.max(0, 12 - Math.min(6, found.length)))];
    return [...list, ...L.search([...apps, ...found], query, x => x.words).slice(0, 14)];
  }
  function slashChoice(cmd) {
    if (cmd.action === 'view') { const a = ld.apps.view(cmd.view); return { icon: a?.icon || 'tools', tint: a?.tint, title: a?.name || cmd.view, sub: P.t('common.open'), go: () => (ld.tools.page(cmd.view) ? ld.tools.open(cmd.view, cmd.tab) : setView(cmd.view)) }; }
    if (cmd.action === 'focus') return { icon: 'timer', tint: '#ffb35c', title: cmd.minutes ? P.$('focusFor', { count: cmd.minutes }) : P.$('focusOpen'), sub: P.$('action'), go: () => DO.focus(cmd.minutes) };
    if (cmd.action === 'translate') return answer ? { icon: 'translate', tint: '#7fb2ff', title: answer.value, sub: answer.label, big: true, go: () => P.copy(answer.value) } : cmd.text ? null : { icon: 'translate', tint: '#7fb2ff', title: P.$('translateHow'), sub: '/tr de …', go: () => {} };
    const known = ACTIONS.find(a => a[0] === cmd.action); return known ? { icon: known[1], tint: known[2], title: P.$('do.' + cmd.action), sub: P.$('action'), go: DO[cmd.action] } : null;
  }

  /** What you typed may also be a sum, a price or something to translate. */
  function work() {
    clearTimeout(timer); const mine = ++asked, text = query.trim(), cmd = L.slash(text);
    const quick = /^tr\s+(\S[\s\S]*)$/i.exec(text), words = cmd ? (cmd.action === 'translate' ? cmd.text : '') : quick?.[1];
    if (!text || (cmd && !words)) { answer = null; return; }
    timer = setTimeout(async () => {
      let next = null;
      if (words) { const r = await P.ask('translateText', words, 'auto', cmd?.to || undefined); if (r.ok && r.translated) next = { icon: 'translate', value: r.translated, label: words }; }
      else { const r = await P.ask('commandEval', text); if (r.ok && r.result?.value) next = { icon: r.result.kind === 'math' ? 'plus' : 'market', value: r.result.value, label: r.result.label === r.result.value ? text : r.result.label }; }
      if (mine !== asked) return;
      answer = next; at = 0; P.update();
    }, words ? 220 : 60);
  }
  function choose(i) { const c = choices()[i]; if (!c) return; api.haptic?.('level'); return c.go(); }

  const P = ld.toolPage({
    view: 'command', data: ['colors', 'launcher'],
    field: () => html`<label class="cm-box"><ld-icon name="search"></ld-icon><input name="q" type="text" maxlength="600" spellcheck="false" autocomplete="off" value="${query}" placeholder="${P.$('placeholder')}" aria-label="${P.$('title')}"></label>`,
    panel: () => {
      if (L.slash(query)?.action === 'help') return html`<div class="cm-help">${L.SLASH.map(s => raw(html`<button type="button" class="ld-chip ld-mono" data-act="slash" data-id="${s}">${s}</button>`))}</div><p class="tk-hint cm-tip">${P.$('slashHelp')}</p>`;
      const list = choices(); at = Math.max(0, Math.min(at, list.length - 1));
      if (!list.length) return P.empty('search', P.$('nothing', { text: query.trim().slice(0, 40) }), P.$('nothingText'));
      return html`<div class="cm-list" data-scroll role="listbox">${list.map((c, i) => raw(html`<button type="button" role="option" class="cm-item${c.big ? ' is-big' : ''}${i === at ? ' is-on' : ''}" aria-selected="${i === at}" data-act="go" data-id="${i}" style="--tint:${c.tint || 'var(--ld-accent)'}"><ld-icon name="${c.icon}" size="15"></ld-icon><b class="ld-ellipsis">${c.title}</b><small class="ld-ellipsis">${c.sub}</small>${i === at ? raw(html`<kbd>${c.big ? P.t('common.copy') : '↵'}</kbd>`) : ''}</button>`))}</div>`;
    },
    bar: () => (data.colors.length ? html`<span>${P.$('colours')}</span>${data.colors.slice(0, 10).map(c => raw(html`<button type="button" class="cm-colour" data-act="colour" data-id="${c.hex}" style="background:${/^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : 'transparent'}" title="${c.hex}" aria-label="${c.hex}"></button>`))}<span class="ld-grow"></span>${P.btn('pick', 'picker', P.$('pick'), { text: true })}` : html`<span class="ld-grow">${P.$('coloursNone')}</span>${P.btn('pick', 'picker', P.$('pick'), { text: true })}`),
    render: page => {
      page.el.field.addEventListener('keydown', e => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (step) { const n = choices().length; at = n ? (at + step + n) % n : 0; }
        else if (e.key === 'Enter') Promise.resolve(choose(at)).then(() => P.update());
        else if (e.key === 'Escape' && query) { query = ''; answer = null; at = 0; P.setValue('q', ''); }
        else return;
        e.preventDefault(); if (e.key === 'Escape') e.stopPropagation();
        P.update(); P.el.panel.querySelector('.is-on')?.scrollIntoView({ block: 'nearest' });
      });
    },
    inputs: { q: v => { query = v; at = 0; if (!v.trim()) answer = null; work(); } },
    acts: {
      go: i => choose(Number(i)), slash: s => { query = s.replace(/25$/, '') + (s === '/focus 25' ? '25' : s === '/tr' ? ' ' : ''); P.setValue('q', query); work(); P.focus(); },
      colour: async hex => { if (await P.get('copyText', hex)) P.say(P.t('home.copiedColor', { hex })); },
      pick: async () => { const r = await P.get('eyedropperStart', 'picker'); if (r?.hex) { data.refresh('colors'); P.say(P.t('home.copiedColor', { hex: r.hex })); } }
    },
    enter: () => { data.refresh('colors'); data.refresh('launcher'); setTimeout(() => { P.focus('q'); P.el.field.querySelector('input')?.select(); }, 80); },
    css: `
.cm-box{display:flex;align-items:center;gap:10px;height:42px;padding:0 14px;border-radius:var(--ld-radius-md);border:1px solid var(--ld-line-strong);background:var(--ld-surface-1);color:var(--ld-text-3);transition:border-color var(--ld-dur-fast),box-shadow var(--ld-dur-fast)}.cm-box:focus-within{border-color:var(--ld-accent-line);box-shadow:0 0 0 3px var(--ld-accent-soft)}
.cm-box input{flex:1;min-width:0;height:100%;border:0;background:none;outline:none!important;box-shadow:none!important;color:var(--ld-text-strong);font:500 var(--ld-fs-lg) var(--ld-font)}.cm-box input::placeholder{color:var(--ld-text-4);font-weight:400}
.cm-list{display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:34px;gap:4px;overflow:auto;min-height:0;padding:1px 6px 1px 1px}
.cm-item{display:flex;align-items:center;gap:9px;min-width:0;padding:0 10px;border:0;border-radius:var(--ld-radius-sm);background:none;text-align:left;cursor:pointer}.cm-item:hover{background:var(--ld-surface-1)}.cm-item.is-on{background:var(--ld-surface-2);box-shadow:inset 0 0 0 1px var(--ld-line-strong)}
.cm-item ld-icon{color:var(--tint)}.cm-item b{font-size:var(--ld-fs-sm);font-weight:var(--ld-fw-semibold);color:var(--ld-text-strong);flex:0 1 auto}.cm-item small{flex:1 1 0;font-size:var(--ld-fs-xs);color:var(--ld-text-3)}.cm-item kbd{font:600 10px var(--ld-font);color:var(--ld-text-3);padding:2px 6px;border-radius:5px;background:var(--ld-surface-3)}
.cm-item.is-big{grid-column:1/-1;grid-row:span 2;border-radius:var(--ld-radius-md);background:var(--ld-surface-1);padding:0 14px}.cm-item.is-big b{font-size:var(--ld-fs-xl);font-weight:var(--ld-fw-bold);letter-spacing:-.02em;flex:0 1 auto}.cm-item.is-big small{text-align:right}
.cm-colour{width:20px;height:20px;padding:0;border:0;border-radius:7px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.18);cursor:pointer;transition:transform var(--ld-dur-fast)}.cm-colour:hover{transform:scale(1.15)}
.cm-help{display:flex;flex-wrap:wrap;gap:6px}.cm-tip{margin-top:10px}`
  });
})();
