'use strict';
// Live cards: when something happens the small island grows for a few seconds, says it, and closes again.
// A new song, a question or a permission of your AI, a finished timer, a meeting, an update, a low battery, …
//
//   ld.live.peek({ id, kind, title, sub?, code?, icon?, tint?, image?, feel?, chime?, valid?(), open?(), actions? })
//   actions: [{ icon?, label, primary?, keep?, run() }]        view?() may give title, sub, image and actions while it is shown
//   → false when cards are switched off or it is quiet time (then the caller can say it in one line)
//   ld.live.news.<what>(…)   the cards LumaDock itself shows, one function each
//
// The frame and the character are drawn on the canvas, the card is plain DOM on top of it. Rules: live-logic.js.
(function liveCards() {
  /* global mode, pointer, islandBounds, inside, introFinished, spotifyState, spotifyConnected, currentView, setView, setMode, hit, albumUrl,
     modeTarget:writable, drawSmall:writable, updateHover:writable, hoverStartedAt:writable */
  const ld = window.ld, L = window.LumaLive, api = window.lumadock || {};
  const { html } = ld, raw = html.raw;
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const prefs = () => window.__lumadockPrefs?.() || {};
  const queue = L.createQueue();
  const NEW_MS = 500; // a card that appears under your mouse does not take the click that was meant for something else

  const root = document.createElement('section');
  root.className = 'ld ld-peek'; root.hidden = true; root.setAttribute('role', 'status'); root.setAttribute('aria-live', 'polite');
  document.body.appendChild(root);
  const style = document.createElement('style');
  style.textContent = `
.ld-peek{position:absolute;z-index:14;display:flex;align-items:center;gap:12px;padding:0 16px 0 92px;overflow:hidden;opacity:0;cursor:pointer;transition:opacity .16s var(--ld-ease-out,ease-out);user-select:none}
.ld-peek.is-alone{padding-left:18px}.ld-peek[hidden]{display:none}.ld-peek.is-in{opacity:1}
.ld-peek.is-in>*{animation:pk-in .3s var(--ld-ease-out,ease-out) backwards}.ld-peek.is-in>:nth-child(2){animation-delay:.03s}.ld-peek.is-in>:nth-child(3){animation-delay:.06s}
@keyframes pk-in{from{opacity:0;transform:translateY(6px)}}
.pk-art{flex:none;width:48px;height:48px;border-radius:12px;object-fit:cover;box-shadow:0 0 0 1px rgba(255,255,255,.08)}
.pk-icon{display:grid;place-items:center;width:38px;height:38px;color:var(--tint);background:color-mix(in srgb,var(--tint) 16%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,var(--tint) 28%,transparent)}
.pk-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.pk-text>*{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pk-text b{font-size:var(--ld-fs-md);font-weight:var(--ld-fw-bold);color:var(--ld-text-strong)}.pk-text span{font-size:var(--ld-fs-sm);color:var(--ld-text-2)}
.pk-text .is-long{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.35}
.pk-text code{align-self:flex-start;max-width:100%;margin-top:3px;padding:3px 7px;border-radius:7px;background:var(--ld-surface-2);font:500 11px var(--ld-font-mono);color:var(--ld-text)}
.pk-acts{flex:none;display:flex;gap:6px;align-items:center}
.pk-x{position:absolute;top:7px;right:9px;width:18px;height:18px;padding:0;border:0;border-radius:9px;background:var(--ld-surface-3);color:var(--ld-text-2);display:grid;place-items:center;opacity:0;cursor:pointer;transition:opacity .12s}
.ld-peek:hover .pk-x,.pk-x:focus-visible{opacity:1}.pk-x:hover{color:var(--ld-text-strong)}
@media (prefers-reduced-motion:reduce){.ld-peek.is-in>*{animation:none}}`;
  document.head.appendChild(style);

  // ---------------------------------------------------------------- the card
  let shown = null, drawn = '', buttons = '', readyAt = 0, pressed = null, hiding = 0;
  const notchTop = () => { const n = window.__lumadockNotch?.(); return n?.active ? Math.max(26, Math.round(n.height || n.insetTop || 34)) : 0; };
  const isOver = () => Boolean(pointer.known && inside(pointer.x, pointer.y, islandBounds));
  const away = () => Boolean(window.__lumadockCarried?.()); // the character is on your taskbar (desk-ui.js) and says it there too
  const look = item => ({ ...item, ...(item.view?.() || {}) });
  /** Two buttons with words need more room, a command a third line. */
  const size = () => { const v = look(shown), words = (v.actions || []).filter(a => !a.icon).length; return { width: (words > 1 ? 530 : v.actions?.length > 1 ? 480 : 440) - (away() ? 70 : 0), height: v.code ? 104 : 86 }; };

  function draw() {
    const v = look(shown), acts = v.actions || [];
    const keys = acts.map(a => `${a.icon || ''}:${a.label}`).join('|');
    const next = html`${raw(v.image ? html`<img class="pk-art" src="${v.image}" alt="">` : v.icon ? html`<span class="pk-art pk-icon" style="--tint:${v.tint || 'var(--ld-accent)'}"><ld-icon name="${v.icon}" size="19"></ld-icon></span>` : '')}
      <div class="pk-text"><b>${v.title}</b>${raw(v.sub ? html`<span class="${v.long ? 'is-long' : ''}">${v.sub}</span>` : '')}${raw(v.code ? html`<code>${v.code}</code>` : '')}</div>
      <div class="pk-acts">${raw(acts.map((a, i) => (a.icon
        ? html`<button type="button" class="ld-btn ld-btn--ghost ld-btn--icon" data-i="${i}" title="${a.label}" aria-label="${a.label}"><ld-icon name="${a.icon}" size="16"></ld-icon></button>`
        : html`<button type="button" class="ld-btn ${a.primary ? 'ld-btn--primary' : ''}" data-i="${i}">${a.label}</button>`)).join(''))}</div>
      <button type="button" class="pk-x" data-x aria-label="${t('live.close')}"><ld-icon name="close" size="11"></ld-icon></button>`;
    if (next === drawn) return;
    drawn = next; root.innerHTML = next; pressed = null;
    if (keys !== buttons && !acts.some(a => a.keep)) readyAt = performance.now() + NEW_MS; // other buttons than a moment ago
    buttons = keys;
  }
  function show(item) {
    shown = item; drawn = ''; buttons = ''; pressed = null; readyAt = performance.now() + NEW_MS;
    clearTimeout(hiding); root.classList.remove('is-in'); root.hidden = false; root.dataset.kind = item.kind; root.classList.toggle('is-alone', away()); draw(); place();
    requestAnimationFrame(() => root.classList.add('is-in'));
    if (mode === 'rest') setMode('compact', false);
    if (item.feel) window.__lumadockFeel?.(item.feel, Math.min(item.ms, 1800));
    if (item.chime) window.__lumadockChime?.(item.chime);
    if (item.kind === 'ask' || item.kind === 'done' || item.kind === 'error') window.__lumadockAttentionSeen?.(); // not once more in one line
  }
  function hide() {
    shown = null; root.classList.remove('is-in'); clearTimeout(hiding); hiding = setTimeout(() => { root.hidden = true; root.innerHTML = ''; }, 170);
    if (mode !== 'expanded' && isOver()) window.__lumadockHoldClosed?.(); // it does not open under the mouse that closed the card
    window.__lumadockSettleSize?.();
  }
  function place() {
    const top = notchTop(), b = islandBounds;
    Object.assign(root.style, { left: `${b.x}px`, top: `${top}px`, width: `${b.width}px`, height: `${Math.max(0, b.height - top)}px` });
  }
  /** Can the small island show a card now? */
  const free = () => introFinished && !window.__lumadockHelloBusy?.() && mode !== 'expanded' && currentView !== 'project' && !window.__lumadockDragging?.() && !document.hidden;
  function tick() {
    const before = queue.current, now = performance.now();
    queue.tick(now, { free: free(), held: Boolean(shown) && (isOver() || root.contains(document.activeElement) && document.hasFocus()) });
    if (queue.current !== before || queue.current !== shown) { if (queue.current) show(queue.current); else if (shown) hide(); } else if (shown && !pressed) draw();
  }
  const close = () => { if (shown) queue.drop(shown.id); tick(); };

  root.addEventListener('pointerdown', e => { pressed = shown && performance.now() >= readyAt ? { item: shown, on: e.target.closest('button') } : null; });
  root.addEventListener('click', e => {
    e.stopPropagation();
    const item = shown, on = e.target.closest('button'), ok = item && performance.now() >= readyAt && (e.detail === 0 || (pressed?.item === item && pressed.on === on));
    pressed = null; if (!ok) return;
    if (on?.hasAttribute('data-x')) { close(); return; }
    const act = on ? look(item).actions?.[Number(on.dataset.i)] : null;
    window.__lumadockHaptic?.('level');
    if (act?.keep) { act.run(); return; }
    if (!act && !on) { ld.live.act(); return; }
    close(); act?.run();
  });
  root.addEventListener('error', e => { if (e.target.matches?.('.pk-art')) e.target.remove(); }, true); // a cover that does not load

  // ---------------------------------------------------------------- on the island
  const baseTarget = modeTarget, baseSmall = drawSmall, baseHover = updateHover, baseMessage = window.__lumadockCompactMessage;
  modeTarget = function (target) {
    const to = baseTarget(target); if (!shown || target === 'expanded') return to;
    const n = window.__lumadockNotch?.(), s = size();
    return { width: Math.max(s.width, n?.active ? Math.round(n.width) + 120 : 0), height: notchTop() + s.height, radius: 28 };
  };
  drawSmall = function () {
    if (!shown) return baseSmall();
    const b = islandBounds, top = notchTop(), high = b.height - top, grown = Math.max(0, Math.min(1, (high - 30) / (size().height - 30)));
    window.drawGhost(b.x + 48, top + high / 2 + 4 + 4 * grown, 30 + 26 * grown); // (room for a hat above it)
    place();
  };
  updateHover = function (now) { if (shown && mode !== 'expanded') { hoverStartedAt = null; return; } return baseHover(now); };
  window.__lumadockCompactMessage = () => (shown ? ' ' : baseMessage?.() || ''); // (as long as it says something it stays open)

  // ---------------------------------------------------------------- saying something
  const focusing = () => Boolean(window.__lumadockFocus?.active() && prefs().focusDnd !== false);
  const may = kind => { const p = prefs(); return L.allowed(kind, { on: p.peek !== false, song: p.peekSong !== false, ai: p.peekAi !== false, fullscreen: Boolean(window.__lumadockFullscreenActive && (p.fullscreenQuiet !== false || p.fullscreenHide)), focusing: focusing() }); };
  function peek(item) {
    const kind = L.KINDS[item.kind] ? item.kind : 'note'; if (!item.always && !may(kind)) return false;
    queue.push({ ...item, id: item.id || kind, kind, ms: item.ms || L.time(kind, prefs().peekTime) }, performance.now());
    tick(); return true;
  }
  const page = (view, tab) => () => { if (ld.tools.page(view)) ld.tools.open(view, tab); else ld.pages.open(view); };
  const web = url => () => api.openExternalUrl?.(url);

  const news = {
    song() {
      const track = () => spotifyState?.track || {}, control = what => () => { window.__lumadockSpotifyControl?.(what); };
      return peek({ id: 'song', kind: 'song', icon: 'music', tint: window.__lumadockAlbumColour || '#1ed760', open: page('spotify'), valid: () => Boolean(spotifyState?.track),
        view: () => ({ image: track().image_url || (typeof albumUrl === 'string' ? albumUrl : ''), title: track().name || '', sub: track().artist || '', actions: [
          { icon: 'prev', label: t('live.prev'), keep: true, run: control('previous') },
          { icon: spotifyState.is_playing ? 'pause' : 'play', label: t(spotifyState.is_playing ? 'live.pause' : 'live.play'), keep: true, run: control('toggle') },
          { icon: 'next', label: t('live.next'), keep: true, run: control('next') }] }) });
    },
    agent(p, valid) {
      const name = p.name || 'Claude', open = () => window.__lumadockOpenAgent?.(p.provider), where = p.source?.title && p.source.title !== name ? p.source.title : '';
      const tint = window.__lumadockAgentColour?.(p.permission ? 'question' : p.state) || '#ff9a1f', see = { label: t('monitor.view'), primary: true, run: open };
      if (p.permission && !p.ask && !p.plan && p.permission.kind === 'tool') {
        const r = p.permission, ask = window.__lumadockAskOf(r), decide = answer => () => window.__lumadockDecide(r.id, p.sessionId, answer);
        return peek({ id: 'agent', kind: 'ask', title: t('live.ask', { name }), sub: where, code: ask.text, tint, valid, open, feel: 'curious',
          actions: [ask.here ? { label: t('monitor.allow'), primary: true, run: decide('allow') } : see, { label: t('monitor.deny'), run: decide('deny') }] });
      }
      if (p.permission || p.state === 'question') return peek({ id: 'agent', kind: 'ask', title: t(p.plan ? 'live.plan' : 'live.question', { name }), sub: where || t('live.waits'), icon: p.plan ? 'news' : 'chat', tint, valid, open, feel: 'curious', actions: [see] });
      if (p.state === 'error') return peek({ id: 'agent', kind: 'error', title: t('live.failed', { name }), sub: where, icon: 'alert', tint, valid, open, actions: [see] });
      if (p.state === 'done' && p.elapsed >= 20) return peek({ id: 'agent', kind: 'done', title: t('live.done', { name }), sub: [where, ld.toolLogic.clock(p.elapsed * 1000)].filter(Boolean).join(' · '), icon: 'done', tint, valid, open, feel: 'happy', actions: [see] });
      return false;
    },
    focus(ms) {
      const again = () => window.__lumadockFocus.start(300);
      return peek({ id: 'focus', kind: 'timer', title: t('live.focusDone'), sub: t('live.focusSub', { time: ld.toolLogic.clock(ms) }), icon: 'focus', tint: '#ffb35c', open: page('focus', 'focus'), actions: [{ label: t('live.more5'), run: again }, { label: t('live.ok'), primary: true, run() {} }] });
    },
    timer(x) {
      return peek({ id: 'timer' + x.id, kind: 'timer', title: t('live.timerDone'), sub: x.label, icon: 'timer', tint: '#ffb35c', feel: 'surprised', chime: 'party', open: page('focus', 'timers'), actions: [{ label: t('live.again'), run: () => ld.clocks.addTimer(x.minutes, x.label) }, { label: t('live.ok'), primary: true, run() {} }] });
    },
    eyes: () => peek({ id: 'eyes', kind: 'timer', title: t('live.eyes'), sub: t('live.eyesSub'), icon: 'eye', tint: '#7fd8ff', feel: 'curious', chime: 'pop', open: page('focus', 'timers') }),
    /** The last minute of the sleep timer: here you can still say no, also in a film. */
    sleep() {
      const s = () => ld.clocks.sleep.state, ask = act => () => ld.clocks.sleep.ask({ act, minutes: 10 });
      return peek({ id: 'sleep', kind: 'timer', always: true, ms: s().left + 1500, icon: 'moon', tint: '#9db1ff', feel: 'sleep', open: page('focus', 'sleep'), valid: () => s().on && s().fading,
        view: () => ({ title: t(s().sleep ? 'live.sleepSoon' : 'live.stopSoon'), sub: t('live.inSec', { secs: Math.ceil(s().left / 1000) }), actions: [{ label: t('live.more10'), run: ask('more') }, { label: t('common.cancel'), primary: true, run: ask('stop') }] }) });
    },
    headphonesOff: () => peek({ id: 'headphones', kind: 'warn', title: t('live.headphonesOff'), sub: t('live.headphonesSub'), icon: 'headphones', tint: '#7ab8ff', feel: 'surprised', open: page('spotify'),
      actions: [{ label: t('live.playAnyway'), run: () => { window.__lumadockSpotifyControl?.('play'); } }] }),
    microphone: () => peek({ id: 'microphone', kind: 'warn', ms: 14000, long: true, title: t('live.micTitle'), sub: t('live.micSub'), icon: 'mic', tint: '#7ab8ff', feel: 'curious', open: page('mixer'),
      actions: [{ label: t('live.micSwitch'), primary: true, run: () => { api.micSwitch?.().then(r => { if (r?.microphone) window.__lumadockFlash?.(t('live.micNow', { name: r.microphone.name }), 3000); }).catch(() => {}); } }] }),
    battery: pct => peek({ id: 'battery', kind: 'battery', title: t('live.battery', { pct }), sub: t('live.batterySub'), icon: 'battery', tint: '#ff8a8a', feel: 'surprised' }),
    charging: (pct, mins) => peek({ id: 'battery', kind: 'device', title: t('live.charging'), sub: mins > 0 ? t('live.fullIn', { pct, mins }) : ld.num.pct(pct), icon: 'battery', tint: '#7ddc8a', feel: 'happy', chime: 'pop' }),
    full: () => peek({ id: 'battery', kind: 'device', title: t('live.full'), sub: t('live.fullSub'), icon: 'battery', tint: '#7ddc8a', feel: 'happy' }),
    device: d => peek({ id: 'device', kind: 'device', title: d.name, sub: t('live.device', { pct: d.battery }), icon: 'headphones', tint: '#7ab8ff', feel: 'happy', chime: 'pop' }),
    deviceLow: d => peek({ id: 'device-low', kind: 'battery', title: d.name, sub: t('live.deviceLow', { pct: d.battery }), icon: 'battery', tint: '#ff8a8a' }),
    meeting(e) {
      const mins = () => Math.max(0, Math.round((e.start - Date.now()) / 60000));
      return peek({ id: 'meeting', kind: 'meeting', icon: 'calendar', tint: '#7fd8ff', title: e.title || t('header.meetingDefault'), open: page('weather', 'weather'), chime: 'pop',
        view: () => ({ sub: mins() ? t('live.inMin', { mins: mins() }) : t('live.now') }), actions: e.url ? [{ label: t('header.join'), primary: true, run: web(e.url) }] : [] });
    },
    download: d => peek({ id: 'download', kind: 'file', title: t('live.downloaded'), sub: d.name, icon: 'download', tint: '#c6e994', actions: d.path ? [{ label: t('common.open'), primary: true, run: () => api.downloadOpen?.(d.path) }] : [] }),
    update(version, ready) {
      const run = () => (ready ? api.updaterInstallNow?.() : api.updaterOpenRelease?.());
      return peek({ id: 'update', kind: 'update', title: t(ready ? 'live.updateReady' : 'live.updateNew'), sub: `LumaDock ${version}`, icon: 'refresh', tint: '#c6e994', open: () => {}, actions: [{ label: t('live.later'), run() {} }, { label: t(ready ? 'live.restart' : 'live.get'), primary: true, run }] });
    },
    award: ids => peek({ id: 'award', kind: 'award', title: ids.length > 1 ? t('fun.badges.several', { count: ids.length }) : t(`fun.badges.${ids[0]}.name`),
      sub: ids.length > 1 ? ids.map(id => t(`fun.badges.${id}.name`)).join(', ') : t(`fun.badges.${ids[0]}.how`), icon: 'award', tint: '#ffd166', open: () => api.settingsOpen?.('character') }),
    limit: (title, sub) => peek({ id: 'limit', kind: 'warn', title, sub, icon: 'gauge', tint: '#ffb35c', feel: 'surprised', open: () => window.__lumadockOpenAgent?.() }),
    site: (name, up) => peek({ id: 'site-' + name, kind: up ? 'note' : 'warn', title: name, sub: t(up ? 'live.siteUp' : 'live.siteDown'), icon: 'globe', tint: up ? '#22e05a' : '#ff6b6b', feel: up ? 'happy' : 'surprised', open: page('github', 'sites') }),
    note: item => peek({ kind: 'note', ...item }),
    /** An agent has something to say (its "notify" tool; the text was cleaned: agent-note.cjs). */
    agentNote: n => prefs().peekAi !== false && peek({ id: 'agent-note', kind: 'note', long: true, ms: Math.round(L.time('note', prefs().peekTime) * 1.6), title: t('live.says', { name: n.who }), sub: n.text, icon: 'chat',
      tint: '#ffb35c', feel: 'curious', chime: 'pop', open: () => window.__lumadockOpenAgent?.(n.provider) }),
    /** For the Settings window: how it looks, also before you save. */
    sample: length => peek({ id: 'sample', kind: 'note', always: true, ms: L.time('note', length), title: t('live.sample'), sub: t('live.sampleSub'), icon: 'bell', feel: 'happy', open: () => {} })
  };

  // ---------------------------------------------------------------- what LumaDock watches itself
  const now = () => performance.now();
  let songNow = null, agentNow = null; const heard = new Map(), told = new Set();
  function watchSong() {
    const playing = Boolean(spotifyConnected && spotifyState?.is_playing && spotifyState.track?.name), key = playing ? L.songKey(spotifyState.track) : '';
    if (!key || key === songNow) return;
    const first = songNow === null; songNow = key;
    const again = heard.has(key) && now() - heard.get(key) < 20000; heard.set(key, now()); // two sources that take turns are no news
    if (heard.size > 30) heard.delete(heard.keys().next().value);
    if (!first && !again) news.song();
  }
  function watchAgent() {
    const p = window.__lumadockAgentTop?.(), key = x => (x ? [x.provider, x.sessionId, x.state, x.permission?.id || ''].join('|') : '');
    const is = key(p); if (is === agentNow) return;
    const first = agentNow === null; agentNow = is;
    if (!first && p) news.agent(p, () => key(window.__lumadockAgentTop?.()) === is);
  }
  function watchMeeting() {
    const e = window.__lumadockCalendarRaw?.(); if (!e?.start || e.allDay) return;
    const mins = (e.start - Date.now()) / 60000, at = mins <= 1 ? 1 : 10; // ten minutes before, and when it starts
    if (mins > 10 || mins < -2 || told.has(`${e.start}:${at}`)) return;
    told.add(`${e.start}:${at}`); if (at === 1) told.add(`${e.start}:10`);
    if (!news.meeting(e) && at === 10) window.__lumadockFlash?.(t('notifications.calendarInTenFlash', { title: e.title }), 5000);
    if (at === 10) window.__lumadockSay?.(t('live.inMin', { mins: Math.max(1, Math.round(mins)) }), e.title);
  }
  api.onAgentTool?.(what => { if (what.kind === 'face') window.__lumadockCharacter?.ask(what.name, what.gesture, what.ms); else if (what.kind === 'note') news.agentNote(what); });
  setInterval(() => { if (introFinished && !window.__lumadockHelloBusy?.()) { watchSong(); watchAgent(); watchMeeting(); } tick(); }, 150);

  // ---------------------------------------------------------------- several things at once: one in the island, one beside it
  let picked = '';
  const alive = () => window.__lumadockAlive?.() || {};
  const shares = () => L.activities(alive(), picked);
  const label = {
    media: () => ({ label: `♪ ${spotifyState?.track?.name || ''}`.slice(0, 20), color: window.__lumadockAlbumColour || '#1ed760' }),
    timer: () => ({ label: `${t('focus.title')} ${window.__lumadockFocus.label()}`, color: '#ffb35c' }),
    meeting: () => { const m = window.__lumadockNextMeeting?.(); return { label: `${m?.mins > 0 ? t('live.short', { mins: m.mins }) : t('live.now')} · ${m?.title || ''}`.slice(0, 20), color: '#7fd8ff' }; },
    download: () => ({ label: `${t('live.downloading')}`, color: '#c6e994' })
  };
  ld.live = {
    peek, news, close,
    /** What a click on the card does. */
    act() { const item = shown; if (item) { close(); (item.open || (() => ld.pages.open('home')))(); } },
    get shown() { return shown; },
    /** The activity you chose for the small island ('' = the usual order). */
    picked: () => { if (picked && !alive()[picked]) picked = ''; return picked; },
    pick(kind) { picked = kind; window.__lumadockSettleSize?.(true); },
    /** The one beside the island (dock-studio-ui.js draws it as the second pill); a click swaps them. */
    other() { const { other } = shares(); return other ? { ...label[other](), pick: other } : null; },
    /** A click on the small island opens the page of what it shows. */
    openShown() {
      const what = picked && alive()[picked] ? picked : ''; if (!what || what === 'media') return false;
      if (what === 'timer') ld.tools.open('focus', 'focus'); else if (what === 'meeting') ld.tools.open('weather', 'weather'); else return false;
      return true;
    }
  };
})();
