// The Settings window (settings-app.html, opened by settings-app-main.cjs) works on what lives here in the island:
// the options (settings/options.js), the character's look (character/look.js) and the apps you want to see.
//
// Everything you change there is a draft first: the window's own character shows it right away, the island only gets it
// when you press Save (and nothing at all when you press Cancel). Language, shortcuts and the test buttons work at once.
(() => {
  const OPTIONS = window.LumaOptions, LOOK = window.LumaCharacter.look, island = window.__lumadockOptions;
  const openView = setView;
  // The gear, the Settings tile and the AI shortcut all open the window.
  // An app from a pack you don't have yet opens Settings -> Apps instead, where you can get it (once per few seconds:
  // dragging a file over the island asks for the Tray again and again).
  const PACK_VIEWS = ['focus', 'tray', 'clips', 'note', 'spotify'];
  let askedAt = 0;
  setView = (view, ...rest) => {
    if (view === 'settings') { window.lumadock?.settingsOpen?.(); return; }
    if (PACK_VIEWS.includes(view) && license.locked.includes(view)) {
      if (performance.now() - askedAt > 4000) { askedAt = performance.now(); window.lumadock?.settingsOpen?.('apps'); }
      return;
    }
    return openView(view, ...rest);
  };

  // ---------- apps you removed (ai-monitor-ui.js leaves them out of the island, buddy-ui.js for the desktop buddy) ----------
  let offCache = null, allOff = null; // read once, the island asks every frame
  const appsOff = () => { if (!offCache) { try { offCache = new Set(JSON.parse(localStorage.getItem('lumadock:apps-off')) || []); } catch { offCache = new Set(); } } return offCache; };
  // ---------- packs (license-main.cjs): apps from a pack you did not buy are not in the island either ----------
  let license = { apps: ['focus', 'tray', 'clips', 'note', 'spotify', 'outfits'], locked: [] }; // free during the beta: everything is open
  window.__lumadockLicense = () => license;
  const setLicense = v => { if (v && Array.isArray(v.locked)) { license = v; allOff = null; } };
  window.lumadock?.licenseGet?.().then(setLicense).catch(() => {});
  window.lumadock?.onLicense?.(setLicense);
  // what the island leaves out: the apps you removed, plus the ones still locked
  window.__lumadockAppsOff = () => (allOff ??= new Set([...appsOff(), ...license.locked]));

  // ---------- the draft: only what is different from how the island is now ----------
  // prefs: options and look; login, sleep, city, calendarUrl: options that live somewhere else; apps: the removed ones.
  const fresh = () => ({ prefs: {}, apps: null });
  let draft = fresh();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const ELSEWHERE = { sleep: () => Boolean(sleepEnabled), login: () => island.login(), city: () => island.extras().city, calendarUrl: () => island.extras().calendarUrl };
  const wanted = () => ({ ...island.prefs(), ...draft.prefs });
  const sorted = list => [...list].sort();

  /** What the draft changes; what is back to how it was falls out again. */
  function tidy() {
    const real = island.prefs();
    for (const key of Object.keys(draft.prefs)) if (same(draft.prefs[key], real[key])) delete draft.prefs[key];
    for (const key of Object.keys(ELSEWHERE)) if (key in draft && draft[key] === ELSEWHERE[key]()) delete draft[key];
    if (draft.apps && same(sorted(draft.apps), sorted(appsOff()))) draft.apps = null;
    window.__lumadockPreviewPrefs(Object.keys(draft.prefs).length ? wanted() : null);
  }
  const dirty = () => Object.keys(draft.prefs).length > 0 || draft.apps !== null || Object.keys(ELSEWHERE).some(key => key in draft);

  function set(key, value) {
    const v = OPTIONS.check(key, value); if (v === undefined) return;
    if (key === 'lang') { island.save({ lang: v }, { quiet: true }); return; } // both windows speak it right away
    if (key in ELSEWHERE) draft[key] = v; else draft.prefs[key] = v;
    tidy();
  }

  async function save() {
    const d = draft, errors = {};
    if (Object.keys(d.prefs).length) island.save(d.prefs);
    if ('sleep' in d) { sleepEnabled = d.sleep; localStorage.setItem('lumadock:sleep', d.sleep ? 'on' : 'off'); }
    if ('login' in d) await window.__lumadockSetLogin(d.login);
    for (const key of ['city', 'calendarUrl']) if (key in d) { const error = await island.saveExtras({ [key]: d[key] }); if (error) errors[key] = error; }
    if (d.apps) { offCache = new Set(d.apps); allOff = null; try { localStorage.setItem('lumadock:apps-off', JSON.stringify(d.apps)); } catch {} }
    draft = fresh();
    for (const key of Object.keys(errors)) draft[key] = d[key]; // not accepted: still yours to correct
    tidy();
    return errors;
  }

  /** Every option as the draft wants it. */
  function options() {
    const prefs = wanted();
    return Object.fromEntries(OPTIONS.ALL.filter(o => o.store !== 'window').map(o => [o.key, o.key in ELSEWHERE ? (o.key in draft ? draft[o.key] : ELSEWHERE[o.key]()) : prefs[o.key]]));
  }
  /** Back to how LumaDock comes. Your character, its name, the language, your city and calendar stay. */
  function reset() {
    for (const o of OPTIONS.ALL) if (o.store === 'prefs' && o.key !== 'lang') draft.prefs[o.key] = island.defaults[o.key];
    draft.sleep = true;
    tidy();
  }

  // ---------- the Character Studio: look, name and sound pack in one go (character/look.js checks them) ----------
  const lookOf = p => ({ ...LOOK.normalize(p), name: p.name, pack: p.pack });
  function setLook(next) {
    Object.assign(draft.prefs, LOOK.normalize({ ...wanted(), ...next }));
    if (typeof next.name === 'string') draft.prefs.name = next.name.trim().slice(0, 18) || 'LumaDock';
    if (window.__lumadockPacks().includes(next.pack)) draft.prefs.pack = next.pack;
    tidy();
  }

  const info = () => { const p = wanted(), base = window.__lumadockLocker(); return { ...base, name: (p.name || '').trim() || base.name, lang: p.lang, look: lookOf(p), dirty: dirty() }; };
  const known = name => /^[a-z_]{2,24}$/.test(name || '');

  // One request of the window: { kind, ... } (settings-app-main.cjs only lets plain values through). The answer always has `info`.
  const KINDS = {
    async options() {
      const [displays, keys] = await Promise.all([window.lumadock?.windowDisplays?.(), window.lumadock?.shortcutsGet?.(), island.refresh()]).catch(() => []);
      tidy();
      return { options: options(), displays: Array.isArray(displays) ? displays : [], shortcuts: keys?.shortcuts || {}, defaults: keys?.defaults || {}, badges: island.badges(), hunger: window.__lumadockHunger?.() ?? 0, platform: window.lumadock?.platform || '' };
    },
    set(req) { set(req.key, req.value); return { options: options() }; },
    reset() { reset(); return { options: options() }; },
    demo(req) { if (req.id === 'guide') { window.ld.guide.start(); return; } if (req.id === 'peek') { window.ld.live.news.sample(wanted().peekTime); return; } window.__lumadockPreviewDemo(req.id, OPTIONS.check('lightBusy', req.value)); },
    test(req) { if (OPTIONS.TESTS.includes(req.id)) island.test(req.id); },
    async shortcut(req) { // works at once: the system has to agree with it
      const r = await window.lumadock.shortcutsSet(req.id === 'reset' ? { reset: true } : { shortcuts: { [req.id]: String(req.value ?? '') } });
      return r?.ok ? { shortcuts: r.shortcuts, failed: r.failed || [] } : { failed: [req.id], error: r?.error || '' };
    },
    power(req) { if (req.id === 'quit') window.lumadock?.close?.(); if (req.id === 'restart') window.lumadock?.restart?.(); },
    async save() { return { errors: await save() }; },
    discard() { draft = fresh(); tidy(); },
    look(req) { if (req.look) setLook(req.look); return { look: lookOf(wanted()), packs: window.__lumadockPacks() }; },
    play(req) { // the real one on the island shows it too
      if (!known(req.name)) return;
      const ms = Math.min(8000, Math.max(800, +req.ms || 3000));
      window.__lumadockCharacter?.play(req.name, known(req.gesture) ? req.gesture : 'none', ms);
      if (mode === 'rest') window.__lumadockBuddyBurst?.('happy', '', ms);
    },
    sound(req) { window.__lumadockHearPack?.(req.id); },
    apps(req) {
      const list = window.ld.apps.list({ includeDisabled: true }).map(a => { const v = window.ld.apps.view(a.id); return { id: a.id, name: v.name, icon: v.icon, tint: v.tint, section: v.section, group: v.group, fixed: !a.canDisable }; });
      if (req.id && (req.id === 'buddy' || list.some(a => a.id === req.id && !a.fixed))) {
        const off = new Set(draft.apps || appsOff()); if (req.on) off.delete(req.id); else off.add(req.id);
        draft.apps = [...off]; tidy();
      }
      return { apps: list, off: [...(draft.apps || appsOff())], locked: license.locked };
    }
  };
  window.__lumadockRemoteSettings = async req => { const answer = await KINDS[req?.kind]?.(req); return { ...answer, info: info() }; };

  // While the window is open its character is drawn too (buddy-ui.js), from the draft.
  window.__lumadockFaceForSettings = false;
  window.__lumadockSettingsClosed = () => { draft = fresh(); tidy(); };
})();
