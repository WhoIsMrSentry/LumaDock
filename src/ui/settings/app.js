'use strict';
// The Settings window (settings-app.html): its frame, the menu, search, the theme and the Save bar. Every page is a file in pages/:
//
//   LumaSettings.page('general', {
//     view()            what the page shows, as h`…` (drawn again whenever something changed; only what differs is touched)
//     load()            read what it needs (when you open it, every few seconds while it is open, and when the window gets focus)
//     acts              { name(element, event) }: clicks on [data-act=name]
//     change, input     (element, event): the other events of the page
//     enter, leave      it opens or closes       find()  what search finds here: [{ key, title, sub, icon }]
//     reveal(key)       show a search hit (else: the element with that data-key is scrolled to and lights up)
//   })
//
// Options are a draft on the island until you press Save (settings-bridge-ui.js).
(function (root) {
  const S = root.settingsApp, ld = root.ld;
  const MENU = [['secApp', ['home', 'connect', 'ai', 'apps']], ['secRobo', ['studio', 'character']], ['secSettings', ['general', 'island', 'notify', 'news']]];
  const ICONS = { home: 'home', connect: 'link', ai: 'chat', apps: 'apps', studio: 'shirt', character: 'bot', general: 'sliders', island: 'alignTop', notify: 'bell', news: 'download' };
  const OLD_TABS = { karakter: 'character', wardrobe: 'studio' };
  const $ = sel => document.querySelector(sel);
  if (/Mac/i.test(navigator.platform || '')) document.documentElement.classList.add('mac');

  // ---------------------------------------------------------------- texts
  let info = {}, lang = root.__lumadockLang?.() || 'en';
  /** Every text may use {name}: what you call your character. */
  const gt = (key, params) => root.__lumadockT(key, { name: info.name || 'LumaDock', ...params });
  const t = (key, params) => gt('settings.' + key, params);
  const locale = () => root.__lumadockLocale?.() || (lang === 'tr' ? 'tr-TR' : 'en-US');

  // ---------------------------------------------------------------- drawing
  const raw = ld.html.raw;
  /** Safe HTML: values are escaped, other h`…` pieces and lists of them are not; false and null leave nothing. */
  const h = (strings, ...values) => raw(ld.html(strings, ...values.map(v => (v === false || v == null ? '' : v))));

  // morph(host, html): make the page look like the html by touching only what is different, so what you type, the focus, the
  // scroll position, an open <details> and running animations survive a refresh. Our own elements (ld-…) keep their insides.
  const SOURCE = Symbol('as the page wrote it');
  const LIVE = ['checked', 'value', 'disabled']; // of our own elements: what the page says always wins
  const own = el => el.localName.startsWith('ld-');
  const keyOf = node => (node.nodeType === 1 ? node.id || node.dataset?.key || '' : '');
  const attributes = el => Object.fromEntries([...el.attributes].map(a => [a.name, a.value]));
  function adopt(node) {
    if (node.nodeType !== 1) return node;
    node[SOURCE] = { attrs: attributes(node), html: own(node) ? node.innerHTML : '' };
    if (!own(node)) node.childNodes.forEach(adopt);
    return node;
  }
  const alike = (a, b) => a.nodeType === b.nodeType && a.localName === b.localName && keyOf(a) === keyOf(b)
    && (a.nodeType !== 1 || (a[SOURCE] && (!own(a) || a[SOURCE].html === b.innerHTML)));
  function patch(el, to) {
    if (el.nodeType !== 1) { if (el.data !== to.data) el.data = to.data; return; }
    const was = el[SOURCE].attrs, now = attributes(to);
    for (const name of Object.keys(was)) if (!(name in now)) el.removeAttribute(name);
    for (const [name, value] of Object.entries(now)) if (was[name] !== value || (own(el) && LIVE.includes(name))) { if (el.getAttribute(name) !== value) el.setAttribute(name, value); }
    if (own(el)) for (const name of LIVE) { if (!(name in now) && el.hasAttribute(name)) el.removeAttribute(name); }
    if (el.localName === 'input' && was.value !== now.value && el !== document.activeElement) el.value = now.value ?? '';
    el[SOURCE].attrs = now;
    if (!own(el)) children(el, to);
  }
  function children(host, to) {
    const keyed = new Map([...host.childNodes].filter(keyOf).map(n => [keyOf(n), n]));
    let at = host.firstChild;
    for (const next of [...to.childNodes]) {
      const key = keyOf(next), hit = key ? keyed.get(key) : at;
      if (hit && alike(hit, next)) {
        if (hit === at) at = at.nextSibling; else host.insertBefore(hit, at);
        patch(hit, next);
      } else {
        adopt(next);
        if (at && !keyOf(at) && !key) { const gone = at; at = at.nextSibling; gone.replaceWith(next); } else host.insertBefore(next, at);
      }
    }
    while (at) { const gone = at; at = at.nextSibling; gone.remove(); }
  }
  function morph(host, html) {
    const box = document.createElement('template');
    box.innerHTML = html?.__raw ? html.value : String(html ?? '');
    children(host, box.content);
  }

  // ---------------------------------------------------------------- pages
  const pages = {}, dots = {};
  let tab = '', query = '', picked = 0;
  const list = $('#list'), scroll = $('#scroll'), search = $('#search');
  const page = (id, def) => { pages[id] = def; };

  function draw() {
    const now = pages[tab]; if (!now?.view) return;
    morph(list, now.view());
    faces();
  }
  async function load() {
    const at = tab; try { await pages[at]?.load?.(); } catch (error) { console.warn('settings page', at, error); }
    if (at === tab) draw();
  }
  /** Open a page; `key`: also show that row (search). */
  function go(where, key = '') {
    const id = OLD_TABS[where] || where; if (!pages[id]) return;
    if (id !== tab) {
      pages[tab]?.leave?.();
      tab = id; list.replaceChildren(); labels();
      pages[id].enter?.(list); draw();
      scroll.scrollTop = 0; ld.motion.enter(list);
      load().then(() => key && show(key));
    } else if (key) show(key);
  }
  function show(key) {
    if (pages[tab].reveal) return pages[tab].reveal(key);
    const el = list.querySelector(`[data-key="${CSS.escape(key)}"]`); if (!el) return;
    for (let up = el.closest('details'); up; up = up.parentElement.closest('details')) up.open = true;
    el.scrollIntoView({ block: 'center', behavior: ld.motion.reduced() ? 'auto' : 'smooth' });
    el.classList.remove('is-found'); void el.offsetWidth; el.classList.add('is-found');
    setTimeout(() => el.classList.remove('is-found'), 1800);
  }

  function labels() {
    document.documentElement.lang = lang;
    document.title = t('title');
    document.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
    $('#title').textContent = t(tab); $('#sub').textContent = t('sub.' + tab);
    search.placeholder = t('search'); search.setAttribute('aria-label', t('search'));
    document.querySelector('main').dataset.page = tab;
    menu(); themeButton();
  }
  function menu() {
    const found = query ? results() : null;
    picked = Math.max(0, Math.min(picked, (found?.length || 1) - 1));
    morph($('#nav'), !found ? h`${MENU.map(([title, ids]) => h`<p class="nav__title" data-key="t-${title}">${t(title)}</p>${ids.map(id => h`<button type="button" data-tab="${id}" data-key="${id}" ${tab === id ? raw('aria-current="page"') : ''}><ld-icon name="${ICONS[id]}"></ld-icon><span>${t(id)}</span>${dots[id] ? h`<i class="ld-dot"></i>` : ''}</button>`)}`)}`
      : found.length ? h`${found.map((r, i) => h`<button type="button" class="nav__hit ${i === picked ? 'is-picked' : ''}" data-hit="${i}" data-key="hit-${r.page}-${r.key}"><ld-icon name="${r.icon}"></ld-icon><span><b>${r.title}</b><small>${r.key ? t(r.page) : t('searchPage')}</small></span></button>`)}`
      : h`<p class="nav__none">${t('noneFound')}</p>`);
  }
  const dot = (id, on) => { if (Boolean(dots[id]) !== Boolean(on)) { dots[id] = Boolean(on); menu(); } };

  // ---------------------------------------------------------------- search: options, pages, apps and connections, wherever you are
  const plain = s => String(s ?? '').toLocaleLowerCase(locale()).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
  function results() {
    const words = plain(query).split(/\s+/).filter(Boolean), out = [];
    for (const [, ids] of MENU) for (const id of ids) {
      for (const one of [{ key: '', title: t(id), sub: t('sub.' + id), icon: ICONS[id] }, ...(pages[id]?.find?.() || [])]) {
        const title = plain(one.title), all = title + ' ' + plain(one.sub) + ' ' + plain(one.words);
        if (words.every(w => all.includes(w))) out.push({ ...one, page: id, rank: (title.startsWith(words[0]) ? 0 : words.every(w => title.includes(w)) ? 1 : 2) });
      }
    }
    return out.sort((a, b) => a.rank - b.rank).slice(0, 12);
  }
  function pick(i) {
    const hit = results()[i]; if (!hit) return;
    clearSearch(); go(hit.page, hit.key);
  }
  function clearSearch() { query = ''; search.value = ''; picked = 0; menu(); search.blur(); }
  search.addEventListener('input', () => { query = search.value.trim(); picked = 0; menu(); });
  search.addEventListener('focus', () => { for (const p of Object.values(pages)) p.beforeFind?.(); });
  search.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); picked += e.key === 'ArrowDown' ? 1 : -1; menu(); $('#nav .is-picked')?.scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter') { e.preventDefault(); pick(picked); }
    if (e.key === 'Escape') { e.preventDefault(); clearSearch(); }
  });
  $('#nav').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tab) go(b.dataset.tab); else if (b.dataset.hit) pick(+b.dataset.hit);
  });

  // ---------------------------------------------------------------- light and dark
  const system = matchMedia('(prefers-color-scheme: light)');
  const themeMode = () => { const saved = localStorage.getItem('theme'); return ['light', 'dark'].includes(saved) ? saved : 'system'; };
  const theme = () => (themeMode() === 'system' ? (system.matches ? 'light' : 'dark') : themeMode());
  function setTheme(mode) {
    if (mode) localStorage.setItem('theme', ['light', 'dark'].includes(mode) ? mode : 'system');
    document.documentElement.dataset.theme = theme(); S.theme(theme()); themeButton();
  }
  function themeButton() {
    const to = theme() === 'dark' ? 'light' : 'dark', b = $('#themeBtn');
    b.querySelector('ld-icon').setAttribute('name', to === 'light' ? 'sun' : 'moon'); b.title = t(to); b.setAttribute('aria-label', t(to));
  }
  $('#themeBtn').addEventListener('click', () => { setTheme(theme() === 'dark' ? 'light' : 'dark'); draw(); });
  system.addEventListener('change', () => setTheme());

  // ---------------------------------------------------------------- the island: ask, change, save
  const toast = (text, bad = false) => ld.toast(text, bad ? { icon: 'close', tint: 'var(--ld-bad)', ms: 4000 } : {});
  function showInfo(next) {
    if (!next) return;
    const renamed = next.name !== info.name; info = next;
    $('#savebar').classList.toggle('on', Boolean(info.dirty)); $('#savebar').inert = !info.dirty;
    $('#petname').textContent = info.name; $('#stats').textContent = t('stats', { count: info.done ?? 0 });
    if (['en', 'tr'].includes(info.lang) && info.lang !== lang) root.__lumadockI18n?.setLang?.(info.lang, { persist: false });
    else if (renamed) { labels(); draw(); }
  }
  async function get(req) {
    const r = await S.get(req).catch(() => null);
    if (r?.info) showInfo(r.info);
    return r;
  }
  root.__lumadockI18n?.onChange?.(next => {
    if (!next || next === lang) return;
    lang = next; labels(); $('#stats').textContent = t('stats', { count: info.done ?? 0 });
    pages[tab]?.relabel?.(); draw();
  });
  async function settle(kind) {
    const buttons = [$('#sbSave'), $('#sbCancel')]; buttons.forEach(b => { b.disabled = true; });
    try {
      await pages[tab]?.flush?.();
      const r = await get({ kind }), errors = Object.values(r?.errors || {});
      if (!r?.ok) toast(r?.error || t('wait'), true);
      else if (errors.length) toast(errors[0], true);
      else toast(t(kind === 'save' ? 'savedAll' : 'cancelled'));
      await load();
    } finally { buttons.forEach(b => { b.disabled = false; }); }
  }
  const save = () => settle('save'), cancel = () => settle('discard');
  $('#sbSave').addEventListener('click', save);
  $('#sbCancel').addEventListener('click', cancel);
  addEventListener('keydown', e => {
    const key = (e.ctrlKey || e.metaKey) && !e.altKey ? e.key.toLowerCase() : '';
    if (key === 's') { e.preventDefault(); if (info.dirty) save(); }
    if (key === 'f') { e.preventDefault(); search.focus(); search.select(); }
  });

  // ---------------------------------------------------------------- your character, live (drawn by the island, buddy-ui.js)
  let face = '';
  const faces = () => { if (face) document.querySelectorAll('img.face').forEach(img => { if (img.getAttribute('src') !== face) img.src = face; }); };
  S.onFace(url => { face = url; faces(); });

  // ---------------------------------------------------------------- events of the page that is open
  list.addEventListener('click', e => {
    const el = e.target.closest('[data-act], [data-url], [data-goto]'); if (!el || !list.contains(el) || el.disabled) return;
    if (el.dataset.url) S.openUrl(el.dataset.url);
    else if (el.dataset.goto) go(el.dataset.goto);
    else pages[tab]?.acts?.[el.dataset.act]?.(el, e);
  });
  for (const type of ['change', 'input']) list.addEventListener(type, e => pages[tab]?.[type]?.(e.target, e));
  list.addEventListener('keydown', e => { // Enter in a field presses the button it belongs to
    if (e.key !== 'Enter' || e.target.localName !== 'input') return;
    const button = e.target.closest('[data-enter]'); if (button) { e.preventDefault(); list.querySelector(button.dataset.enter)?.click(); }
  });

  page('studio', {
    enter: host => root.LumaStudio.mount(host, { get: S.get, t: gt, info: showInfo, toast }),
    leave: () => root.LumaStudio.unmount(),
    load: () => root.LumaStudio.refresh(),
    relabel: () => root.LumaStudio.relabel(),
    reveal: panel => list.querySelector(`[data-panel=${panel}]`)?.click(),
    find: () => ['character', 'colours', 'clothes', 'faces'].map(id => ({ key: id, title: gt(`characterStudio.tabs.${id}`), sub: t('studio'), icon: { character: 'bot', colours: 'palette', clothes: 'shirt', faces: 'smile' }[id] }))
  });

  /** Everything is loaded: open the page we were asked for. */
  function start() {
    setTheme(); $('#savebar').inert = true;
    const asked = new URLSearchParams(location.search).get('tab') || 'home';
    get({ kind: 'look' });
    go(pages[OLD_TABS[asked] || asked] ? asked : 'home');
    for (const p of Object.values(pages)) p.start?.();
    S.onGoto?.(where => go(where));
    addEventListener('focus', () => load());
    setInterval(() => { if (!document.hidden) load(); }, 3000);
  }

  root.LumaSettings = { page, start, go, draw, load, morph, h, raw, t, gt, locale, get, toast, dot, save, cancel, setTheme, themeMode, info: () => info, tab: () => tab, S };
})(window);
