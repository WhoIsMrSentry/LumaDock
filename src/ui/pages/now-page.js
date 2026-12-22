'use strict';
// Now: the first section. A big character stage on the left (the canvas draws the character there; a speech
// bubble says what it is doing) and live cards on the right: music, the coding agent, focus, the next meeting
// or the weather, the shelf and the system. The + in the header switches to editing: the left side then lists every
// card that is not on the board (these, and one for each app) to add with a click; an ✕ takes a card off again.
(function nowPage() {
  const ld = window.ld;
  if (!ld?.pages) return;
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const { html } = ld;
  const PAGE = window.__lumadockPage;

  const CARDS = ['media', 'agent', 'focus', 'agenda', 'shelf', 'system'];
  const ICON = { media: 'music', agent: 'ai', focus: 'timer', agenda: 'weather', shelf: 'shelf', system: 'cpu' };
  const store = key => ({
    get: () => { try { const v = JSON.parse(localStorage.getItem(key)); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } },
    set: v => { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }
  });
  const hiddenStore = store('lumadock:now-hidden'), addedStore = store('lumadock:now-added');
  const hidden = new Set(hiddenStore.get());
  let added = addedStore.get();              // apps with a card of their own, in the order you added them
  const HAVE = new Set(['spotify', 'claude', 'focus', 'weather', 'tray', 'net', 'settings']); // a card above shows it already
  const appCards = () => ld.apps.list().map(a => a.id).filter(id => !HAVE.has(id));
  const isApp = id => !CARDS.includes(id);
  /** On the board now, and what could be added. */
  const board = () => { const apps = new Set(appCards()); return [...CARDS.filter(id => !hidden.has(id)), ...added.filter(id => apps.has(id))]; };
  const rest = () => [...CARDS.filter(id => hidden.has(id)), ...appCards().filter(id => !added.includes(id))];
  let editing = false;
  let pageRoot = null;
  const STAGE_W = 214;                       // left column, the character lives here

  // ---- the character on the stage (drawn by the canvas under this page) ----
  /* global drawHome, drawGhost, hit, currentView, mode, spotifyState, setView */
  drawHome = function (area) {
    if (!pageRoot || pageRoot.style.display === 'none') return; // the island is still opening
    if (editing || ld.desk?.out) { hit.ghost = null; return; } // the list of cards is there; or it is on your taskbar
    const stage = stageRect(area);
    // Under the speech bubble, with room for the tallest hat.
    const who = window.__lumadockCharacter, top = 42, room = stage.height - top - 6;
    const { size, dy } = who.fit(room, who.size().stage);
    const x = stage.x + stage.width / 2, y = stage.y + top + room / 2 + dy;
    drawGhost(x, y, size);
    hit.ghost = { x: x - size / 2, y: y - size / 2, width: size, height: size };
  };
  function stageRect(area) {
    const x = area.x + (PAGE?.contentX ?? 24);
    return { x, y: area.y, width: STAGE_W, height: area.height };
  }

  // ---- island height: room for the stage ----
  /* global targetHeight */
  const NOW_HEIGHT = 292;
  const baseTargetHeight = targetHeight;
  targetHeight = function () {
    if (currentView !== 'home') return baseTargetHeight();
    const rows = Math.ceil(board().reduce((n, id) => n + (WIDE.has(id) ? 2 : 1), 0) / 3); // three rows fit, a fourth makes the island higher, more scroll
    return NOW_HEIGHT + (rows > 3 ? 74 : 0) + (window.__lumadockNotch?.()?.headerExtra || 0);
  };

  // ---- editing (the header's + and Done drive these) ----
  const setEditing = on => { editing = on ?? !editing; if (pageRoot) draw(pageRoot); window.__lumadockHaptic?.('level'); };
  window.__lumadockHomeEdit = on => setEditing(on);
  window.__lumadockHomeEditing = () => editing;
  window.__lumadockGallery = () => setEditing(true);

  // ---- what the character says ----
  const short = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  // Paths become file names; nothing longer than a line.
  const tidy = s => short(String(s || '').replace(/(?:[A-Za-z]:)?(?:[\\/][^\\/\s]+)+[\\/]([^\\/\s]+)/g, '$1'), 64);
  function bubble() {
    const p = window.__lumadockStatus?.();
    if (p?.permission || p?.state === 'question') return { tone: 'warn', text: t('nowPage.say.asks', { name: p.name }) };
    if (p && ['running', 'sending'].includes(p.state)) return { tone: 'busy', text: `${p.name}: ${tidy(p.detail) || t('status.working')}` };
    if (p?.state === 'error') return { tone: 'bad', text: t('nowPage.say.error', { name: p.name }) };
    if (p?.state === 'done') return { tone: 'good', text: t('nowPage.say.done', { name: p.name }) };
    const f = window.__lumadockFocus;
    if (f?.active()) return { tone: 'busy', text: t('nowPage.say.focus', { time: f.label() }) };
    const tr = typeof spotifyState !== 'undefined' ? spotifyState?.track : null;
    if (tr && spotifyState.is_playing) return { tone: 'music', text: `♪ ${short(tr.name, 34)}${tr.artist ? ' — ' + short(tr.artist, 22) : ''}` };
    if (window.__lumadockSleeping?.()) return { tone: 'quiet', text: t('nowPage.say.sleep') };
    const h = new Date().getHours();
    return { tone: 'quiet', text: t(h < 6 ? 'nowPage.say.night' : h < 12 ? 'nowPage.say.morning' : h < 18 ? 'nowPage.say.day' : 'nowPage.say.evening', { name: window.__lumadockPrefs?.()?.name || 'LumaDock' }) };
  }

  // ---- cards ----
  function cardData(id) {
    if (id === 'media') {
      const s = typeof spotifyState !== 'undefined' ? spotifyState : null, tr = s?.track;
      if (!tr) return { key: 'none', empty: true };
      return { key: `${tr.name}|${tr.artist}|${s.is_playing}|${tr.image_url}`, tr, playing: s.is_playing,
        pos: s.progress_ms || 0, dur: s.duration_ms || 0 };
    }
    if (id === 'agent') {
      const p = window.__lumadockStatus?.();
      return p ? { key: `${p.provider}|${p.state}|${p.detail}|${Boolean(p.permission)}`, p } : { key: 'none' };
    }
    if (id === 'focus') {
      const f = window.__lumadockFocus;
      return { key: `${f?.active()}|${f?.label()}`, active: f?.active(), label: f?.active() ? f.label() : `${f?.minutes?.() || 25}:00`,
        k: f?.active() ? 1 - f.left() / Math.max(1, f.length()) : 0 };
    }
    if (id === 'agenda') {
      const m = window.__lumadockNextMeeting?.(), w = window.__lumadockWeather?.();
      if (m) return { key: `m|${m.title}|${m.mins}|${m.url}`, meet: m };
      return { key: `w|${w?.temp}|${w?.place}`, wx: w };
    }
    if (id === 'shelf') { const n = window.__lumadockTrayCount?.() || 0; return { key: String(n), n }; }
    if (id === 'system') { const st = window.__lumadockStats?.(); return { key: st ? `${st.cpuPct}|${st.memPct}` : 'none', st }; }
    const app = ld.apps.view(id); return { key: app ? `${app.name}|${app.status}` : '', app };
  }

  const DOT = { running: 'var(--ld-busy)', sending: 'var(--ld-busy)', question: 'var(--ld-warn)', done: 'var(--ld-done)', error: 'var(--ld-error)' };
  function cardHtml(id, d) {
    if (id === 'media') {
      if (d.empty) return html`<div class="now-card__head"><ld-icon name="music"></ld-icon><span>${t('nav.media')}</span></div>
        <div class="ld-muted now-card__body">${t('nowPage.noMusic')}</div>`;
      const art = d.tr.image_url ? html`<img class="now-art" src="${d.tr.image_url}" alt="">` : html`<span class="now-art now-art--empty"><ld-icon name="music"></ld-icon></span>`;
      return html`<div class="now-media">${html.raw(art)}
        <div class="ld-grow"><div class="now-title ld-ellipsis">${d.tr.name}</div><div class="ld-muted ld-ellipsis">${d.tr.artist || ''}</div>
          <ld-progress data-media-progress value="${d.pos}" max="${d.dur || 1}" style="margin-top:8px"></ld-progress></div>
        <div class="now-controls">
          <button class="ld-btn ld-btn--icon ld-btn--ghost" data-media="previous" aria-label="${t('nowPage.prev')}"><ld-icon name="prev"></ld-icon></button>
          <button class="ld-btn ld-btn--icon ld-btn--pill" data-media="toggle" aria-label="${t('nowPage.playPause')}"><ld-icon name="${d.playing ? 'pause' : 'play'}"></ld-icon></button>
          <button class="ld-btn ld-btn--icon ld-btn--ghost" data-media="next" aria-label="${t('nowPage.next')}"><ld-icon name="next"></ld-icon></button>
        </div></div>`;
    }
    if (id === 'agent') {
      if (!d.p) return html`<div class="now-card__head"><ld-icon name="ai"></ld-icon><span>${t('nav.ai')}</span></div>
        <div class="ld-muted now-card__body">${t('nowPage.noAgent')}</div>`;
      const ask = d.p.permission || d.p.state === 'question';
      return html`<div class="now-card__head"><span class="ld-dot" style="--tint:${html.raw(DOT[d.p.state] || 'var(--ld-text-4)')}"></span><span class="ld-ellipsis">${d.p.name}</span>
        ${ask ? html.raw(html`<span class="ld-badge" style="--tint:var(--ld-warn)">${t('nowPage.waiting')}</span>`) : ''}</div>
        <div class="now-card__body ld-ellipsis">${tidy(d.p.detail) || t('status.idle')}</div>`;
    }
    if (id === 'focus') {
      return html`<div class="now-card__head"><ld-icon name="timer"></ld-icon><span class="ld-grow">${t('nowPage.cards.focus')}</span>
          <button class="ld-btn ld-btn--sm ${d.active ? '' : 'ld-btn--primary'}" data-focus>${d.active ? t('nowPage.stop') : t('nowPage.start')}</button></div>
        <div class="now-focus"><ld-progress variant="ring" value="${d.k}" max="1" style="--size:30px" tint="#ffb35c"></ld-progress><div class="now-big ld-num">${d.label}</div></div>`;
    }
    if (id === 'agenda') {
      if (d.meet) {
        const when = d.meet.mins <= 0 ? t('header.nowWord') : t('header.inMinutes', { mins: d.meet.mins });
        return html`<div class="now-card__head"><ld-icon name="calendar"></ld-icon><span>${when}</span></div>
          <div class="now-card__body ld-ellipsis">${d.meet.title}</div>
          ${d.meet.url ? html.raw(html`<button class="ld-btn ld-btn--sm ld-btn--primary" data-join>${t('header.join')}</button>`) : ''}`;
      }
      return html`<div class="now-card__head"><ld-icon name="weather"></ld-icon><span>${t('nowPage.cards.weather')}</span></div>
        <div class="now-big ld-num">${d.wx ? `${d.wx.temp}°` : '—'}</div><div class="ld-muted ld-ellipsis">${d.wx?.place || t('weatherPage.noCityShort')}</div>`;
    }
    if (id === 'shelf') {
      return html`<div class="now-card__head"><ld-icon name="shelf"></ld-icon><span>${t('nav.shelf')}</span></div>
        ${d.n ? html.raw(html`<div class="now-big ld-num">${d.n}</div>`) : ''}<div class="ld-muted now-card__body">${d.n ? t('nowPage.shelfFiles') : t('nowPage.shelfEmpty')}</div>`;
    }
    if (id === 'system') {
      if (!d.st) return html`<div class="now-card__head"><ld-icon name="cpu"></ld-icon><span>${t('nowPage.cards.system')}</span></div><div class="ld-muted now-card__body">…</div>`;
      return html`<div class="now-card__head"><ld-icon name="cpu"></ld-icon><span>${t('nowPage.cards.system')}</span></div>
        <div class="now-meter"><span>CPU</span><ld-progress value="${d.st.cpuPct}" max="100" tint="#5ef2b6"></ld-progress><b class="ld-num">${ld.num.pct(d.st.cpuPct)}</b></div>
        <div class="now-meter"><span>RAM</span><ld-progress value="${d.st.memPct}" max="100" tint="#7fb2ff"></ld-progress><b class="ld-num">${ld.num.pct(d.st.memPct)}</b></div>`;
    }
    if (!d.app) return '';
    return html`<div class="now-card__head"><ld-icon name="${d.app.icon}"></ld-icon><span class="ld-ellipsis">${d.app.name}</span></div>
      <div class="${d.app.status.length <= 7 ? 'now-big ld-num' : 'now-card__body now-card__two'}">${d.app.status}</div>`;
  }

  const OPENS = { media: () => ld.apps.open('spotify'), agent: () => ld.apps.open('claude'), focus: () => ld.apps.open('focus'),
    agenda: () => ld.apps.open('weather'), shelf: () => ld.apps.open('tray'), system: () => ld.apps.open('net') };
  const WIDE = new Set(['media']);
  const NAME = { media: 'nav.media', agent: 'nav.ai', focus: 'nowPage.cards.focus', agenda: 'nowPage.cards.weather', shelf: 'nav.shelf', system: 'nowPage.cards.system' };
  const nameOf = id => (isApp(id) ? ld.apps.view(id)?.name || id : t(NAME[id])), iconOf = id => (isApp(id) ? ld.apps.view(id)?.icon : ICON[id]);

  function render(root) {
    pageRoot = root;
    // The grid lives in a wrapper: the shell sets display on the page root itself.
    root.innerHTML = html`<div class="ld-now">
      <div class="now-stage"><div class="now-bubble" data-bubble></div>
        <button class="now-studio ld-btn ld-btn--icon ld-btn--sm ld-btn--ghost" data-studio title="${t('nowPage.studio')}" aria-label="${t('nowPage.studio')}"><ld-icon name="palette"></ld-icon></button>
        <button class="now-out ld-btn ld-btn--icon ld-btn--sm ld-btn--ghost" data-out title="${t('nowPage.goOut')}" aria-label="${t('nowPage.goOut')}"><ld-icon name="monitor"></ld-icon></button>
        <div class="now-away"><ld-icon name="monitor" size="26"></ld-icon><b>${t('nowPage.away')}</b><button class="ld-btn ld-btn--sm" data-call>${t('nowPage.call')}</button></div>
        <div class="now-picker"><b>${t('nowPage.add')}</b><div class="now-picker__list" data-picker></div></div></div>
      <div class="now-grid" data-grid></div></div>`;
    root.addEventListener('click', e => {
      const media = e.target.closest('[data-media]');
      if (media) { e.stopPropagation(); window.__lumadockSpotifyControl?.(media.dataset.media); return; }
      if (e.target.closest('[data-studio]')) { e.stopPropagation(); window.lumadock?.settingsOpen?.('studio'); return; }
      if (e.target.closest('[data-out]')) { e.stopPropagation(); ld.desk?.send(); return; }
      if (e.target.closest('[data-call]')) { e.stopPropagation(); ld.desk?.call(); return; }
      if (e.target.closest('[data-focus]')) { e.stopPropagation(); window.__lumadockFocus?.toggle(); return; }
      if (e.target.closest('[data-join]')) { e.stopPropagation(); const m = window.__lumadockNextMeeting?.(); if (m?.url) window.lumadock?.openExternalUrl?.(m.url); return; }
      const toggle = e.target.closest('[data-hide]');
      if (toggle) {
        e.stopPropagation();
        const id = toggle.dataset.hide;
        if (isApp(id)) added = added.filter(x => x !== id); else hidden.add(id);
        save(); draw(root); return;
      }
      const add = e.target.closest('[data-add]');
      if (add) {
        e.stopPropagation();
        const id = add.dataset.add, at = [...add.parentNode.children].indexOf(add), list = add.parentNode, top = list.scrollTop;
        if (isApp(id)) added = [...added.filter(x => x !== id), id]; else hidden.delete(id);
        save(); draw(root); window.__lumadockHaptic?.('level');
        list.scrollTop = top; if (!e.detail) (list.children[at] || list.lastElementChild)?.focus({ preventScroll: true }); // with the keyboard: on to the next
        const card = root.querySelector(`[data-card="${CSS.escape(id)}"]`); card?.classList.add('is-new'); card?.scrollIntoView({ block: 'nearest' });
        return;
      }
      const card = e.target.closest('[data-card]');
      if (card && !editing) { const id = card.dataset.card; if (isApp(id)) ld.apps.open(id); else OPENS[id](); }
    });
    draw(root);
  }

  const save = () => { hiddenStore.set([...hidden]); addedStore.set(added); };
  const shown = {};
  function draw(root) {
    const grid = root.querySelector('[data-grid]');
    root.querySelector('.now-stage').classList.toggle('is-editing', editing);
    root.querySelector('[data-picker]').innerHTML = !editing ? '' : rest().map(id => html`<button class="now-add" data-add="${id}" title="${nameOf(id)}" aria-label="${t('nowPage.addNamed', { name: nameOf(id) })}">
      <ld-icon name="${iconOf(id)}"></ld-icon><span class="ld-ellipsis">${nameOf(id)}</span><ld-icon name="plus"></ld-icon></button>`).join('');
    grid.classList.toggle('is-editing', editing);
    grid.innerHTML = board().map(id => html`<article class="ld-card ld-card--interactive now-card${WIDE.has(id) ? ' now-card--wide' : ''}" data-card="${id}"${editing ? '' : html.raw(html` tabindex="0" role="link" aria-label="${nameOf(id)}"`)}>
      ${editing ? html.raw(html`<button class="now-hide ld-btn ld-btn--icon ld-btn--sm" data-hide="${id}" aria-label="${t('nowPage.hideNamed', { name: nameOf(id) })}"><ld-icon name="close"></ld-icon></button>`) : ''}
      <div data-body></div></article>`).join('');
    for (const k of Object.keys(shown)) delete shown[k];
    refresh(root, true);
  }

  let tickAt = 0;
  function refresh(root, force = false) {
    const now = performance.now();
    if (!force && now - tickAt < 400) return;
    tickAt = now;
    const stage = root.querySelector('.now-stage'); stage.classList.toggle('is-away', Boolean(ld.desk?.out)); stage.classList.toggle('is-stuck', !ld.desk?.allowed());
    const b = bubble(), bubbleEl = root.querySelector('[data-bubble]');
    if (bubbleEl && (bubbleEl.textContent !== b.text || bubbleEl.dataset.tone !== b.tone)) { bubbleEl.textContent = b.text; bubbleEl.dataset.tone = b.tone; }
    for (const card of root.querySelectorAll('[data-card]')) {
      const id = card.dataset.card, d = cardData(id), body = card.querySelector('[data-body]');
      if (shown[id] !== d.key) { shown[id] = d.key; body.innerHTML = cardHtml(id, d); }
      else if (id === 'media' && !d.empty) body.querySelector('[data-media-progress]')?.setAttribute('value', String(d.pos));
    }
  }

  const style = document.createElement('style');
  style.textContent = `
.ld-now{display:grid;grid-template-columns:${STAGE_W}px 1fr;gap:var(--ld-space-3);height:100%}
.ld-now .now-stage{position:relative;pointer-events:none}
.ld-now .now-studio{position:absolute;left:0;bottom:0;pointer-events:auto;opacity:.55;transition:opacity var(--ld-dur)}
.ld-now .now-out{position:absolute;right:0;bottom:0;pointer-events:auto;opacity:.55;transition:opacity var(--ld-dur)}
.ld-now .now-studio:hover,.ld-now .now-studio:focus-visible,.ld-now .now-out:hover,.ld-now .now-out:focus-visible{opacity:1}
.ld-now .is-away .now-out,.ld-now .is-stuck .now-out{display:none}
.ld-now .now-away{display:none;position:absolute;inset:44px 10px 34px;flex-direction:column;align-items:center;justify-content:center;gap:8px;border:1.5px dashed rgba(255,255,255,.12);border-radius:20px;color:var(--ld-text-2);font-size:var(--ld-fs-sm);text-align:center;pointer-events:auto}
.ld-now .is-away .now-away{display:flex}.ld-now .now-away b{font-weight:var(--ld-fw-medium)}
.ld-now .now-bubble{position:absolute;left:0;right:0;top:4px;margin:0 auto;width:max-content;max-width:${STAGE_W - 8}px;padding:7px 12px;border-radius:14px 14px 14px 4px;
  background:var(--ld-surface-2);box-shadow:var(--ld-shadow-2);font-size:var(--ld-fs-sm);font-weight:var(--ld-fw-medium);color:var(--ld-text);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;animation:ld-toast-in var(--ld-dur-slow) var(--ld-ease-spring)}
.ld-now .now-bubble[data-tone=busy]{box-shadow:0 0 0 1px color-mix(in srgb,var(--ld-busy) 45%,transparent),var(--ld-shadow-2)}
.ld-now .now-bubble[data-tone=warn]{box-shadow:0 0 0 1px var(--ld-warn),var(--ld-shadow-2);color:var(--ld-text-strong)}
.ld-now .now-bubble[data-tone=bad]{box-shadow:0 0 0 1px var(--ld-bad),var(--ld-shadow-2)}
.ld-now .now-bubble[data-tone=good]{box-shadow:0 0 0 1px var(--ld-good),var(--ld-shadow-2)}
.ld-now .now-bubble[data-tone=music]{color:var(--ld-accent)}
.ld-now .now-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:minmax(68px,auto);gap:var(--ld-space-2);align-content:start;overflow:auto;min-height:0;padding:2px}
.ld-now .now-card{position:relative;display:flex;flex-direction:column;justify-content:center;gap:3px;min-width:0;padding:10px 12px}
.ld-now .now-card--wide{grid-column:span 2}
.ld-now .now-card.is-new{animation:now-new .5s var(--ld-ease-spring)}
@keyframes now-new{from{transform:scale(.8);opacity:0}}
.ld-now .now-picker{display:none;position:absolute;inset:2px 0 0;flex-direction:column;gap:6px;pointer-events:auto}
.ld-now .now-stage.is-editing>*{display:none}.ld-now .now-stage.is-editing>.now-picker{display:flex}
.ld-now .now-picker>b{padding:4px 8px 0;color:var(--ld-text-2);font-size:var(--ld-fs-sm);font-weight:var(--ld-fw-semibold)}
.ld-now .now-picker__list{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:4px;padding:2px 6px 2px 2px}
.ld-now .now-add{flex:none;display:flex;align-items:center;gap:8px;height:34px;padding:0 8px 0 10px;border:0;border-radius:11px;background:var(--ld-surface-2);color:var(--ld-text);font:var(--ld-fw-medium) var(--ld-fs-sm) var(--ld-font);text-align:left;cursor:pointer;transition:background var(--ld-dur)}
.ld-now .now-add:hover{background:var(--ld-surface-3)}.ld-now .now-add span{flex:1;min-width:0}
.ld-now .now-add ld-icon{--size:15px;color:var(--ld-text-3)}.ld-now .now-add ld-icon:last-child{color:var(--ld-accent)}
.ld-now .now-card__head{display:flex;align-items:center;gap:6px;color:var(--ld-text-3);font-size:var(--ld-fs-xs);font-weight:var(--ld-fw-semibold);min-width:0}
.ld-now .now-card__head ld-icon{--size:14px}
.ld-now .now-card__body{font-size:var(--ld-fs-sm);color:var(--ld-text)}
.ld-now .now-card__two{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.3;color:var(--ld-text-2)}
.ld-now .now-big{font-size:var(--ld-fs-xl);font-weight:var(--ld-fw-bold);color:var(--ld-text-strong);letter-spacing:-.02em}
.ld-now .now-title{font-weight:var(--ld-fw-semibold);color:var(--ld-text-strong)}
.ld-now .now-media{display:flex;align-items:center;gap:var(--ld-space-3);min-width:0}
.ld-now .now-art{width:52px;height:52px;border-radius:12px;object-fit:cover;flex:none;background:var(--ld-surface-3);display:grid;place-items:center;color:var(--ld-text-3)}
.ld-now .now-controls{display:flex;align-items:center;gap:2px;flex:none}
.ld-now .now-focus{display:flex;align-items:center;gap:var(--ld-space-2)}
.ld-now .now-card__head .ld-btn--sm{height:22px;padding:0 8px;margin:-2px 0}
.ld-now .now-meter{display:grid;grid-template-columns:28px 1fr 30px;align-items:center;gap:6px;font-size:var(--ld-fs-2xs);color:var(--ld-text-3);line-height:1.3}
.ld-now .now-meter b{font-size:var(--ld-fs-xs);color:var(--ld-text);text-align:right}
.ld-now .now-hide{position:absolute;top:-5px;right:-5px;z-index:2;width:22px;height:22px;min-width:0;padding:0;border-radius:11px;background:var(--ld-surface-3);box-shadow:0 0 0 2px #0a0b0c}
.ld-now .now-hide:hover{background:var(--ld-bad);color:#1a0b0a}.ld-now .now-hide ld-icon{--size:12px}
.ld-now .now-grid.is-editing{padding:6px}
.ld-now .now-grid.is-editing [data-focus],.ld-now .now-grid.is-editing .now-controls,.ld-now .now-grid.is-editing [data-join]{visibility:hidden}
.ld-now .now-grid.is-editing .now-card{animation:now-wiggle .5s ease-in-out infinite alternate}
@keyframes now-wiggle{from{transform:rotate(-.4deg)}to{transform:rotate(.4deg)}}
:root[data-motion=reduced] .ld-now .now-grid.is-editing .now-card{animation:none}`;
  document.head.appendChild(style);

  ld.pages.define('home', {
    height: NOW_HEIGHT,
    render,
    onEnter: root => refresh(root, true),
    onLeave: () => { if (editing) setEditing(false); },
    onTick: root => refresh(root)
  });
})();
