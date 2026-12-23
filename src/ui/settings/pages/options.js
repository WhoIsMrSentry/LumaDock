'use strict';
// The pages made of options: General, Island, Alerts and Behaviour. What is on them stands in settings/options.js; the few
// blocks that are more than a list of options (status lights, badges, shortcuts, tests, the little screen) are drawn here.
(function (root) {
  const W = root.LumaSettings, O = root.LumaOptions, { h, raw, gt, get } = W;
  const o = (key, params) => gt('options.' + key, params);

  // ---------------------------------------------------------------- what the island says, and what you change
  let state = null;            // the island's answer: { options, displays, shortcuts, defaults, badges, hunger, platform }
  let pending = {}, sending = null, changes = 0;
  let allowed = []; // macOS: what LumaDock may do, [{ kind, state }]
  const value = key => (key === 'theme' ? W.themeMode() : state.options[key]);
  const mac = () => state?.platform === 'darwin';

  async function load() {
    const before = changes, r = await get({ kind: 'options' });
    if (r?.ok && before === changes && !sending) state = r; // an answer from before your last click would undo it on the screen
    if (mac() && W.tab() === 'general') allowed = (await W.S.permissions.list().catch(() => null))?.items || allowed;
  }
  function set(key, next) {
    if (key === 'theme') { W.setTheme(next); W.draw(); return; }
    if (O.check(key, next) === undefined || !state) return;
    changes++; state.options[key] = next; pending[key] = next; W.draw();
    sending ||= send().finally(() => { sending = null; });
  }
  async function send() { // one at a time and only the last value of each: dragging in a colour picker sends a lot
    while (Object.keys(pending).length) {
      const [key] = Object.keys(pending), next = pending[key]; delete pending[key];
      const r = await get({ kind: 'set', key, value: next });
      if (r?.options) state.options = { ...r.options, ...pending };
    }
    W.draw();
  }
  const demo = (id, extra) => get({ kind: 'demo', id, value: extra });
  const flush = async () => { typed.forEach(({ timer, run }) => { clearTimeout(timer); run(); }); await sending; };

  // ---------------------------------------------------------------- one option, one row
  const shown = one => (!one.only || one.only.includes(state.platform)) && (one.key !== 'displayIndex' || state.displays.length > 1 || value('displayIndex') !== -1);
  const usable = one => !one.needs || value(one.needs[0]) === one.needs[1];
  const sub = one => (one.key === 'hunger' && state.hunger != null && value('hunger') ? o('items.hunger.full', { pct: Math.round(state.hunger) }) : o(`items.${one.key}.sub`));
  const choices = one => (one.key === 'displayIndex'
    ? [[-1, o('values.displayIndex.main')], ...state.displays.map((d, i) => [d.index, `${i + 1} · ${d.width}×${d.height}`])]
    : one.values.map(v => [v, o(`values.${one.key}.${v}`)]));
  const typed = new Map(), wrong = new Set();

  function control(one) {
    const label = o(`items.${one.key}.title`), off = !usable(one) && raw('disabled');
    if (one.type === 'toggle') return h`<ld-toggle data-opt="${one.key}" label="${label}" ${value(one.key) && raw('checked')} ${off}></ld-toggle>`;
    if (one.type === 'choice') return h`<ld-segmented data-opt="${one.key}" value="${value(one.key)}" aria-label="${label}" ${off}>${choices(one).map(([v, text]) => h`<button type="button" value="${v}">${text}</button>`)}</ld-segmented>`;
    return h`<input class="ld-input ${wrong.has(one.key) ? 'is-bad' : ''}" data-opt="${one.key}" value="${value(one.key)}" maxlength="${one.max}" placeholder="${o(`items.${one.key}.placeholder`)}" aria-label="${label}" spellcheck="false" autocomplete="off">`;
  }
  const row = (key, icon, title, text, trail, cls = '', attrs = '') => h`<div class="row ${cls}" data-key="${key}" ${attrs}><ld-icon class="row__icon" name="${icon}"></ld-icon><div class="row__text"><b>${title}</b>${text && h`<small>${text}</small>`}</div>${trail}</div>`;
  const optionRow = one => row(one.key, one.icon, o(`items.${one.key}.title`), wrong.has(one.key) ? o(`items.${one.key}.wrong`) : sub(one), h`<div class="row__trail">${control(one)}</div>`,
    `${usable(one) ? '' : 'is-off'} ${one.type === 'text' ? 'row--wide' : ''} ${wrong.has(one.key) ? 'is-wrong' : ''} ${one.demo && W.tab() === 'character' ? 'row--demo' : ''}`, one.demo && W.tab() === 'character' ? raw(`data-act="demo" title="${root.ld.esc(o('tryIt'))}"`) : '');
  const block = (id, title, text, body, extra = '') => h`<section class="block" data-key="block-${id}"><header class="block__head"><h2>${title}</h2>${text && h`<p>${text}</p>`}${extra}</header>${body}</section>`;
  const card = rows => h`<div class="card">${rows}</div>`;

  function groups(page) {
    return O.PAGES[page].filter(g => !g.only || g.only.includes(state.platform)).map(g => {
      if (g.custom) return CUSTOM[g.id](g);
      const items = g.items.filter(shown); if (!items.length) return '';
      return block(g.id, o(`groups.${g.id}.title`), o(`groups.${g.id}.sub`), card(items.map(optionRow)));
    });
  }

  // ---------------------------------------------------------------- blocks that are more than a list
  const PERMISSION_ICONS = { screen: 'monitor', music: 'music', camera: 'camera', microphone: 'mic', downloads: 'download', clipboard: 'clips' };
  const eyes = colour => h`<span class="eyes" style="--c:${colour}"><i></i><i></i></span>`;
  const CUSTOM = {
    lights: g => {
      const now = g.items.map(one => value(one.key)), same = list => list.every((c, i) => c === now[i]);
      return block('lights', o('groups.lights.title'), o('groups.lights.sub'), card([
        h`<div class="lights" data-key="presets">${Object.entries(O.LIGHTS).map(([id, list]) => h`<button type="button" class="preset" data-act="preset" data-id="${id}" aria-pressed="${same(list)}"><span>${list.map(eyes)}</span><b>${o(`lights.${id}`)}</b></button>`)}</div>`,
        ...g.items.map(one => h`<div class="row row--light" data-key="${one.key}">${eyes(value(one.key))}<div class="row__text"><b>${o(`items.${one.key}.title`)}</b><small>${o(`items.${one.key}.sub`)}</small></div>
          <div class="row__trail swatches">${O.SWATCHES[one.key].map(c => h`<button type="button" class="swatch" data-act="colour" data-of="${one.key}" data-colour="${c}" style="--c:${c}" aria-label="${c}" aria-pressed="${c === value(one.key)}"></button>`)}
          <label class="swatch swatch--own" style="--c:${value(one.key)}" title="${o('lights.own')}" aria-pressed="${!O.SWATCHES[one.key].includes(value(one.key))}"><ld-icon name="picker"></ld-icon><input type="color" data-opt="${one.key}" value="${value(one.key)}" aria-label="${o('lights.own')}"></label></div></div>`)
      ]));
    },
    badges: () => {
      const won = state.badges.filter(b => b.on).length;
      return block('badges', o('groups.badges.title'), o('groups.badges.sub', { won, total: state.badges.length }),
        h`<div class="badges">${state.badges.map(b => h`<div class="badge ${b.on ? 'is-on' : ''}" data-key="badge-${b.id}"><span><ld-icon name="${b.icon}"></ld-icon></span><b>${gt(`fun.badges.${b.id}.name`)}</b><small>${gt(`fun.badges.${b.id}.how`)}</small></div>`)}</div>`);
    },
    shortcuts: () => {
      const line = id => {
        const keys = state.shortcuts[id] || '', live = recording?.id === id, text = o(`shortcuts.names.${id}`);
        const caps = live ? (recording.held.length ? recording.held.map(k => h`<kbd>${k}</kbd>`) : o('shortcuts.press')) : keys ? O.keycaps(keys, mac()).map(k => h`<kbd>${k}</kbd>`) : o('shortcuts.off');
        return h`<div class="row row--key ${problems[id] ? 'is-wrong' : ''}" data-key="key-${id}"><div class="row__text"><b>${text}</b>${(problems[id] || live) && h`<small>${problems[id] || o('shortcuts.help')}</small>`}</div>
          <button type="button" class="keys ${live ? 'is-live' : ''} ${keys || live ? '' : 'is-empty'}" data-act="record" data-id="${id}" aria-label="${text}: ${keys || o('shortcuts.off')}">${caps}</button></div>`;
      };
      const changed = Object.keys(state.defaults).some(id => state.defaults[id] !== state.shortcuts[id]);
      return block('shortcuts', o('groups.shortcuts.title'), o('groups.shortcuts.sub'), h`<div class="card">${O.SHORTCUTS.main.map(line)}<details class="more" data-key="more-keys"><summary><span>${o('shortcuts.pages')}</span><ld-icon name="chevronDown"></ld-icon></summary>${O.SHORTCUTS.pages.map(line)}</details></div>`,
        changed && h`<button type="button" class="ld-btn ld-btn--ghost ld-btn--sm" data-act="resetKeys"><ld-icon name="reset"></ld-icon>${o('shortcuts.reset')}</button>`);
    },
    permissions: () => block('permissions', o('groups.permissions.title'), o('groups.permissions.sub'), card(allowed.map(({ kind, state: now }) => row('allow-' + kind, PERMISSION_ICONS[kind], o(`permissions.${kind}.title`), o(`permissions.${kind}.sub`),
      h`<div class="row__trail">${now === 'granted' ? h`<span class="allowed"><ld-icon name="check"></ld-icon>${o('permissions.granted')}</span>` : h`<button type="button" class="ld-btn" data-act="allow" data-id="${kind}">${o(now === 'ask' && kind !== 'clipboard' ? 'permissions.allow' : 'permissions.open')}</button>`}</div>`)))),
    tests: g => block('tests', o('tests.title'), o('tests.sub'), h`<div class="card"><div class="tests" data-key="tests">${O.TESTS.map(id => h`<button type="button" class="ld-btn" data-act="test" data-id="${id}">${o(`tests.names.${id}`)}</button>`)}</div>${g.items.filter(shown).map(optionRow)}</div>`),
    more: () => block('more', o('groups.more.title'), '', h`<div class="card">
      ${row('reset', 'reset', o('reset.title'), o('reset.sub'), h`<div class="row__trail"><button type="button" class="ld-btn" data-act="reset">${o('reset.button')}</button></div>`)}
      ${row('restart', 'refresh', o('power.restart'), o('power.restartSub'), h`<div class="row__trail"><button type="button" class="ld-btn" data-act="power" data-id="restart">${o('power.restartButton')}</button></div>`)}
      ${row('quit', 'power', o('power.quit'), o('power.quitSub'), h`<div class="row__trail"><button type="button" class="ld-btn ld-btn--danger" data-act="power" data-id="quit">${o('power.quitButton')}</button></div>`)}</div>`)
  };

  // ---------------------------------------------------------------- pressing a new shortcut
  let recording = null; // { id, held: keycaps that are down }
  const problems = {};
  function record(id) {
    if (recording) stop();
    recording = { id, held: [] }; delete problems[id];
    W.S.recording(true); // the shortcuts that exist must not go off now
    addEventListener('keydown', press, true); addEventListener('keyup', press, true); addEventListener('blur', stop); addEventListener('pointerdown', away, true);
    W.draw();
  }
  function stop() {
    if (!recording) return;
    recording = null; W.S.recording(false);
    removeEventListener('keydown', press, true); removeEventListener('keyup', press, true); removeEventListener('blur', stop); removeEventListener('pointerdown', away, true);
    W.draw();
  }
  const away = e => { if (!e.target.closest?.('[data-act=record]')) stop(); };
  function press(e) {
    e.preventDefault(); e.stopPropagation();
    if (!recording) return;
    const bare = !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey), { id } = recording;
    if (e.type === 'keydown' && bare && e.key === 'Escape') return stop();
    if (e.type === 'keydown' && bare && (e.key === 'Delete' || e.key === 'Backspace')) { stop(); return keep(id, ''); }
    const keys = e.type === 'keydown' ? O.accelerator(e) : '';
    if (keys) { stop(); return keep(id, keys); }
    recording.held = [(e.ctrlKey || e.metaKey) && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean).flatMap(k => O.keycaps(k, mac()));
    W.draw();
  }
  async function keep(id, keys) {
    const twin = keys && Object.keys(state.shortcuts).find(k => k !== id && state.shortcuts[k] === keys);
    if (twin) { problems[id] = o('shortcuts.twin', { keys: O.keycaps(keys, mac()).join(' + '), other: o(`shortcuts.names.${twin}`) }); return W.draw(); }
    const r = await get({ kind: 'shortcut', id, value: keys });
    answer(r);
    if (r?.failed?.includes(id)) problems[id] = o('shortcuts.taken'); else W.toast(o(keys ? 'shortcuts.saved' : 'shortcuts.cleared'));
    W.draw();
  }
  function answer(r) {
    changes++;
    if (r?.shortcuts) state.shortcuts = r.shortcuts; else W.toast(r?.error || gt('common.error'), true);
  }

  // ---------------------------------------------------------------- the little screen on the Island page
  let open = false, openTimer = 0;
  function peek() { open = true; clearTimeout(openTimer); openTimer = setTimeout(() => { open = false; if (W.tab() === 'island') W.draw(); }, 1500); }
  // It has to look like the real one (mascot.html: islandPath, drawIsland): at rest black with the character in the middle, light and
  // weather only when open, all four corners round as soon as there is a gap above it. (.4 of the real size: 766 px for a 1920 px screen)
  const screen = () => {
    const wx = value('weatherFx'), style = value('islandStyle');
    return h`<div class="screen" data-key="screen" aria-hidden="true"><div class="screen__view">
      <div class="screen__island ${open ? 'is-open' : ''} ${value('appAnim') ? 'is-soft' : ''}" data-look="${style}" data-speed="${value('speed')}" data-place="${value('alignment')}" style="--off:${Math.round(value('topOffset') * 0.6)}px">
        ${wx && h`<span class="screen__rain">${[8, 21, 37, 52, 68, 83, 94].map((x, i) => h`<i style="left:${x}%;animation-delay:-${(i * 0.37).toFixed(2)}s"></i>`)}</span>`}
        <img class="face" alt=""><span class="screen__text"><b>${o('screen.title')}</b><small>${o('screen.sub')}</small></span></div>
      <span class="screen__window"><i></i><i></i><i></i></span></div></div>`;
  };

  // ---------------------------------------------------------------- your character next to its options (Behaviour)
  const stage = () => {
    const i = W.info(), won = state.badges.filter(b => b.on).length;
    return h`<aside class="stage" data-key="stage"><div class="stage__show"><img class="face" alt=""></div><b>${i.name}</b><small>${W.t('stats', { count: i.done ?? 0 })}</small>
      <div class="stage__bar"><ld-progress value="${won}" max="${state.badges.length || 1}"></ld-progress><small>${W.t('badges', { badges: won, total: state.badges.length })}</small></div>
      <button type="button" class="ld-btn ld-btn--sm" data-goto="studio"><ld-icon name="shirt"></ld-icon>${o('toStudio')}</button></aside>`;
  };

  // ---------------------------------------------------------------- events
  const acts = {
    demo: (el, e) => { if (!e.target.closest('.row__trail')) demo(O.get(el.dataset.key).demo); },
    preset: el => { O.LIGHTS[el.dataset.id].forEach((c, i) => { set(['lightBusy', 'lightDone', 'lightError'][i], c); setTimeout(() => demo('lights', c), i * 900); }); },
    colour: el => { set(el.dataset.of, el.dataset.colour); demo('lights', el.dataset.colour); },
    record: el => (recording?.id === el.dataset.id ? stop() : record(el.dataset.id)),
    async resetKeys() { for (const id of Object.keys(problems)) delete problems[id]; const r = await get({ kind: 'shortcut', id: 'reset' }); answer(r); if (r?.ok) for (const id of r.failed || []) problems[id] = o('shortcuts.taken'); W.draw(); },
    async reset() { changes++; const r = await get({ kind: 'reset' }); if (r?.options) { state.options = r.options; W.toast(o('reset.done')); } W.draw(); },
    async allow(el) {
      const { id } = el.dataset, one = allowed.find(x => x.kind === id); if (!one) return;
      if (one.state === 'ask' && id !== 'clipboard') one.state = (await W.S.permissions.request(id).catch(() => null))?.state || one.state;
      else await W.S.permissions.openSettings(id);
      W.draw();
    },
    test: el => get({ kind: 'test', id: el.dataset.id }),
    power: el => get({ kind: 'power', id: el.dataset.id })
  };
  function change(el) {
    const one = O.get(el.dataset.opt); if (!one || el.localName === 'input') return;
    const next = one.type === 'toggle' ? el.checked : (one.values || choices(one).map(([v]) => v)).find(v => String(v) === el.value);
    set(one.key, next);
    if (W.tab() === 'island') { peek(); W.draw(); }
    if (one.demo && (one.type !== 'toggle' || next)) demo(one.demo);
  }
  function input(el) {
    const one = O.get(el.dataset.opt); if (!one || el.localName !== 'input') return;
    if (one.type === 'colour') { set(one.key, el.value); demo('lights', el.value); return; }
    clearTimeout(typed.get(one.key)?.timer);
    const run = () => { typed.delete(one.key); const ok = O.check(one.key, el.value); wrong[ok === undefined ? 'add' : 'delete'](one.key); if (ok === undefined) W.draw(); else set(one.key, ok); };
    typed.set(one.key, { run, timer: setTimeout(run, 350) });
  }

  const found = page => O.PAGES[page].flatMap(g => g.items).filter(one => !state || shown(one)).map(one => ({ key: one.key, icon: one.icon, title: o(`items.${one.key}.title`), sub: o(`items.${one.key}.sub`), words: one.values ? one.values.map(v => o(`values.${one.key}.${v}`)).join(' ') : '' }));
  const EXTRA = {
    general: () => [...allowed.map(({ kind }) => ({ key: 'allow-' + kind, icon: PERMISSION_ICONS[kind], title: o(`permissions.${kind}.title`), sub: o(`permissions.${kind}.sub`) })), ...[...O.SHORTCUTS.main, ...O.SHORTCUTS.pages].map(id => ({ key: 'key-' + id, icon: 'keyboard', title: o(`shortcuts.names.${id}`), sub: o('groups.shortcuts.title') })),
      { key: 'reset', icon: 'reset', title: o('reset.title'), sub: o('reset.sub') }, { key: 'restart', icon: 'refresh', title: o('power.restart') }, { key: 'quit', icon: 'power', title: o('power.quit') }, { key: 'tests', icon: 'flask', title: o('tests.title'), sub: o('tests.sub') }],
    character: () => [{ key: 'block-badges', icon: 'award', title: o('groups.badges.title') }, ...(state?.badges || []).map(b => ({ key: 'badge-' + b.id, icon: b.icon, title: gt(`fun.badges.${b.id}.name`), sub: gt(`fun.badges.${b.id}.how`) }))]
  };
  const waiting = () => h`<p class="empty">${W.t('wait')}</p>`;
  const LAYOUT = {
    character: () => h`<div class="duo">${stage()}<div class="duo__main">${groups('character')}</div></div>`,
    island: () => h`${screen()}${groups('island')}`
  };
  for (const id of Object.keys(O.PAGES)) W.page(id, {
    load, flush, change, input, acts,
    view: () => (state ? LAYOUT[id]?.() || h`${groups(id)}` : waiting()),
    leave: () => { stop(); wrong.clear(); },
    find: () => [...found(id), ...(EXTRA[id]?.() || [])]
  });
})(window);
