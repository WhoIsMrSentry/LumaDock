// Settings are their own app now (settings-app.html, opened by settings-app-main.cjs). The settings code
// itself stays here in the island, where Robo and all his preferences live: the app asks for a list
// ("general" or "character") and every click in the app is played on a hidden copy of that list here.
//
// Everything you change in the app is a draft first: the app's own Robo shows it right away, the real Robo
// and the island only get it when you press Save (and nothing at all when you press Cancel).
(() => {
  const openView = setView;
  // The gear, the Settings tile and the AI shortcut all open the app instead of the small settings page.
  // An app from a pack you don't have yet opens Settings -> Apps instead, where you can get it (once per few seconds:
  // dragging a file over the island asks for the Tray again and again).
  const PACK_VIEWS = ['focus', 'tray', 'clips', 'note', 'spotify'];
  let askedAt = 0;
  setView = (view, ...rest) => {
    if (view === 'settings' && window.lumadock?.settingsOpen) { window.lumadock.settingsOpen(); return; }
    if (PACK_VIEWS.includes(view) && license.locked.includes(view)) {
      if (performance.now() - askedAt > 4000) { askedAt = performance.now(); window.lumadock?.settingsOpen?.('apps'); }
      return;
    }
    return openView(view, ...rest);
  };

  const root = document.getElementById('lumadock-settings-v2');
  const box = document.createElement('div');
  box.id = 'tc-remote-settings'; box.hidden = true; box.setAttribute('aria-hidden', 'true');
  root.appendChild(box); // inside the settings root, so its click handler runs for clicks in here

  // ---------- apps you removed (ai-monitor-ui.js leaves them out of the island, buddy-ui.js for Robo) ----------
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

  // ---------- the draft ----------
  // prefs: a copy of Robo's preferences; sleep/login: the two switches that live outside prefs;
  // extras: city and calendar link typed but not saved; apps: the apps you want in your LumaDock.
  let draft = null;
  const realLogin = () => Boolean(window.__lumadockGetLogin?.() ?? box.querySelector('[data-login]')?.classList.contains('on'));
  function begin() {
    if (draft) return draft;
    window.__lumadockRefreshLogin?.();
    box.innerHTML = window.__lumadockSettingsHtml?.('general') || '';
    // login: null until you flip it (its real value arrives a moment after start, so it is read when needed)
    draft = { prefs: window.__lumadockRealPrefs(), sleep: !!sleepEnabled, login: null, extras: {}, apps: [...appsOff()] };
    window.__lumadockPreviewPrefs(draft.prefs);
    return draft;
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function dirty() {
    if (!draft) return false;
    box.innerHTML = window.__lumadockSettingsHtml?.('general') || '';
    return !same(draft.prefs, window.__lumadockRealPrefs()) || draft.sleep !== !!sleepEnabled || (draft.login !== null && draft.login !== realLogin())
      || Object.keys(draft.extras).length > 0 || !same([...draft.apps].sort(), [...appsOff()].sort());
  }

  // Return a settings list reflecting the current draft preferences.
  async function list(which) {
    const d = begin();
    box.innerHTML = window.__lumadockWithDraft(d.prefs, () => window.__lumadockSettingsHtml?.(which) || '');
    const set = (sel, on) => box.querySelectorAll(sel).forEach(b => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    set('[data-action="sleep"]', d.sleep);
    if (d.login !== null) set('[data-login]', d.login);
    for (const [key, value] of Object.entries(d.extras)) box.querySelectorAll('#tc-in-' + key).forEach(i => i.setAttribute('value', value));
    return box.innerHTML;
  }
  const info = () => {
    const d = draft, base = window.__lumadockLocker?.() || {};
    const currentLang = d?.prefs?.lang || window.__lumadockPrefs?.().lang;
    return { ...base, name: (d?.prefs.name || '').trim() || base.name, lang: ['en', 'tr'].includes(currentLang) ? currentLang : 'en', dirty: dirty() };
  };

  // Play one click from the app on the draft.
  function clickDraft(el, values) {
    const d = begin();
    // what you typed in the app goes into the field here first
    for (const [id, value] of Object.entries(values || {})) {
      if (!/^tc-in-[\w-]+$/.test(id)) continue;
      document.querySelectorAll('#' + id).forEach(input => { input.value = String(value).slice(0, 2000); }); // every copy (the island may have one too)
    }
    if (el.dataset.action === 'sleep') { d.sleep = !d.sleep; return; }
    if (el.dataset.login) { d.login = !(d.login ?? el.classList.contains('on')); return; }
    if (el.dataset.save) { const key = el.dataset.pref; d.extras[key] = box.querySelector('#tc-in-' + key)?.value || ''; return; }
    // Language switches take effect immediately across both the Settings app and the Dynamic Island
    if (el.dataset.pref === 'lang') {
      d.prefs.lang = el.dataset.value;
      el.click();
      window.__lumadockPreviewPrefs(d.prefs);
      return;
    }
    // these really happen right now: quit, restart, shortcut changes and the test buttons (they test the island itself)
    if (el.dataset.quit || el.dataset.restart || el.dataset.test || el.dataset.shortcutSave || el.dataset.shortcutReset) { el.click(); return; }
    window.__lumadockWithDraft(d.prefs, () => el.click());
    window.__lumadockPreviewPrefs(d.prefs);
  }

  // Save: everything in the draft becomes real at once.
  async function saveDraft() {
    if (!draft) return;
    const d = draft;
    window.__lumadockSaveDraft(d.prefs);
    box.innerHTML = window.__lumadockSettingsHtml?.('character') || '';
    if (d.sleep !== !!sleepEnabled) box.querySelector('[data-action="sleep"]')?.click();
    box.innerHTML = window.__lumadockSettingsHtml?.('general') || '';
    if (d.login !== null && d.login !== realLogin()) {
      if (window.__lumadockSetLogin) await window.__lumadockSetLogin(d.login);
      else box.querySelector('[data-login]')?.click();
    }
    for (const [key, value] of Object.entries(d.extras)) {
      box.innerHTML = window.__lumadockSettingsHtml?.('general') || '';
      document.querySelectorAll('#tc-in-' + key).forEach(i => { i.value = value; });
      box.querySelector(`[data-save][data-pref="${key}"]`)?.click();
    }
    offCache = new Set(d.apps); allOff = null;
    try { localStorage.setItem('lumadock:apps-off', JSON.stringify(d.apps)); } catch {}
    draft = null;
    await new Promise(r => setTimeout(r, 120));
  }

  // ---------- the Character Studio: look, name and sound pack in one go (character/look.js checks them) ----------
  const LOOK = window.LumaCharacter.look;
  const lookOf = p => ({ ...LOOK.normalize(p), name: p.name, pack: p.pack });
  function setLook(next) {
    const d = begin();
    Object.assign(d.prefs, LOOK.normalize({ ...d.prefs, ...next }));
    if (typeof next.name === 'string') d.prefs.name = next.name.trim().slice(0, 18) || 'LumaDock';
    if (window.__lumadockPacks().includes(next.pack)) d.prefs.pack = next.pack;
    window.__lumadockPreviewPrefs(d.prefs);
  }

  // req: { kind: 'list' | 'click' | 'save' | 'discard' | 'apps' | 'app' | 'set-pref' | 'look' | 'play' | 'sound', ... }
  window.__lumadockRemoteSettings = async req => {
    const which = (req?.which === 'character' || req?.which === 'karakter') ? 'character' : 'general';
    if (req?.kind === 'save') await saveDraft();
    if (req?.kind === 'discard') { draft = null; window.__lumadockPreviewPrefs(null); }
    if (req?.kind === 'set-pref') {
      const d = begin();
      const allowed = new Set(['lightBusy', 'lightDone', 'lightError']);
      const val = String(req?.value || '').trim();
      if (allowed.has(req?.key) && /^#[0-9a-f]{6}$/i.test(val)) {
        d.prefs[req.key] = val.toLowerCase();
        window.__lumadockPreviewPrefs(d.prefs);
      }
      return { html: await list(which), info: info() };
    }
    if (req?.kind === 'look') {
      if (req.look) setLook(req.look);
      return { look: lookOf(begin().prefs), packs: window.__lumadockPacks(), info: info() };
    }
    if (req?.kind === 'play' && /^[a-z_]{2,24}$/.test(req.name || '')) { // the real one on the island shows it too
      const ms = Math.min(8000, Math.max(800, +req.ms || 3000));
      window.__lumadockCharacter?.play(req.name, /^[a-z_]{2,24}$/.test(req.gesture || '') ? req.gesture : 'none', ms);
      if (mode === 'rest') window.__lumadockBuddyBurst?.('happy', '', ms);
      return {};
    }
    if (req?.kind === 'sound') { window.__lumadockHearPack?.(req.id); return {}; }
    if (req?.kind === 'apps' || req?.kind === 'app') {
      const d = begin();
      if (req.kind === 'app' && /^[a-z]+$/.test(req.id || '')) {
        const off = new Set(d.apps); if (req.on) off.delete(req.id); else off.add(req.id);
        d.apps = [...off];
      }
      return { off: d.apps, locked: license.locked, info: info() };
    }
    if (req?.kind === 'click') {
      await list(which);
      const el = req.row != null ? box.querySelectorAll('.tc-setting-row')[req.row] : box.querySelectorAll('button')[req.index];
      if (el && req.row != null) window.__lumadockWithDraft(begin().prefs, () => window.__lumadockDemo?.(el.dataset.demo)); // an example block: the app's Robo shows it
      else if (el) clickDraft(el, req.values);
      await new Promise(r => setTimeout(r, 30));
    }
    return { html: await list(which), info: info() };
  };

  // While the app is open its Robo is drawn too (buddy-ui.js), from the draft.
  window.__lumadockFaceForSettings = false;
  window.__lumadockSettingsClosed = () => { draft = null; window.__lumadockPreviewPrefs(null); };
})();
