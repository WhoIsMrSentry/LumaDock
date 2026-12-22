'use strict';
(function monitorIsland() {
  const api = window.lumadock;
  if (!api?.aiMonitorGet) return;
  const names = { chatgpt: 'ChatGPT', claude: 'Claude', claudecode: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', cursor: 'Cursor Agent' };
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const tn = (keyBase, count, params) => (window.__lumadockTn ? window.__lumadockTn(keyBase, count, params) : keyBase);
  const loc = () => (window.__lumadockLocale ? window.__lumadockLocale() : 'en-US');
  const colours = { running: '#ff9a1f', sending: '#ff9a1f', question: '#ff9a1f', error: '#ff3b3b',
    stopped: '#ff3b3b', unavailable: '#ff3b3b', done: '#22e05a', ready: '#b8c0b5',
    connecting: '#b8c0b5', disconnected: '#7e887a', login: '#7e887a' };
  const LABEL_KEYS = { running: 'status.working', sending: 'status.sending', question: 'status.question', error: 'status.error',
    stopped: 'status.stopped', unavailable: 'status.unavailable', done: 'status.done', ready: 'status.idle',
    connecting: 'status.connecting', disconnected: 'status.notConnected', login: 'status.signIn' };
  const stateLabel = st => t(LABEL_KEYS[st] || 'status.idle');
  let state = { providers: Object.keys(names).map(provider => ({ provider, name: names[provider], state: 'disconnected', detail: t('monitor.connectChat') })) };
  let selected = null, choosing = false, windows = [], error = '', errorKey = null, pending = false, lastSignature = '';
  const setErr = (msg = '', key = null) => { error = msg || ''; errorKey = msg && key ? key : null; };
  const drafts = new Map();
  const root = document.createElement('section'); root.id = 'lumadock-ai-monitor'; document.body.appendChild(root);
  const statusReader = document.createElement('div'); statusReader.id = 'lumadock-ai-monitor-status';
  statusReader.setAttribute('role', 'status'); statusReader.setAttribute('aria-live', 'polite'); document.body.appendChild(statusReader);
  const style = document.createElement('style'); style.textContent = `
#lumadock-ai-monitor{position:absolute;z-index:60;display:none;pointer-events:auto}
#lumadock-ai-monitor-status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);pointer-events:none}
`; document.head.appendChild(style);
  const escape = text => String(text || '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
  function md(text) {
    const inline = t => t.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    let html = '', list = null, block = null, para = [];
    const flush = () => { if (para.length) { html += '<p>' + inline(para.join('<br>')) + '</p>'; para = []; } }, close = () => { if (list) { html += `</${list}>`; list = null; } };
    for (const line of escape(text).split('\n')) {
      if (/^\s*```/.test(line)) { if (block) { html += `<pre>${block.join('\n')}</pre>`; block = null; } else { flush(); close(); block = []; } continue; }
      if (block) { block.push(line); continue; }
      const item = line.match(/^\s*(?:([-•*])|(\d+)[.)])\s+(.*)$/), head = line.match(/^#{1,4}\s+(.*)$/);
      if (item) { flush(); const kind = item[1] ? 'ul' : 'ol'; if (list !== kind) { close(); html += `<${kind}>`; list = kind; } html += '<li>' + inline(item[3]) + '</li>'; continue; }
      if (head) { flush(); close(); html += '<p><b>' + inline(head[1]) + '</b></p>'; continue; }
      if (!line.trim()) { flush(); close(); continue; }
      close(); para.push(line);
    }
    if (block) html += `<pre>${block.join('\n')}</pre>`;
    flush(); close(); return html;
  }
  const providers = () => state.providers || [];
  const current = () => providers().find(p => p.provider === selected);
  // Claude Code only shows in the small island while a session has something to tell (like Coucou).
  const shown = p => p.connected && !(p.kind === 'hooks' && p.state === 'ready');
  const active = () => providers().some(shown);
  const busy = p => ['running', 'sending'].includes(p.state);
  const key = p => p?.provider + ':' + (p?.questionId || '');
  const colourOf = state => paletteColour(state) || colours[state] || colours.disconnected; // paletteColour: defined below, used after init
  const lamp = p => `<span class="am-dot ${busy(p) ? 'am-blink' : ''}" style="--lamp:${colourOf(p.state)}"></span>`;
  // After you have looked at Claude Code, green/red/question go quiet again (eyes back to normal).
  function markSeen() {
    if (currentView === 'monitor' && ['claudecode', 'codex', 'gemini', 'cursor'].includes(selected) && api.aiMonitorHooksSeen) api.aiMonitorHooksSeen().then(update).catch(() => {});
  }
  function open(provider, exact) {
    // Claude Code, Codex, Claude or ChatGPT (the switch at the top of the page).
    // the AI tile on the home screen opens whichever AI has something to tell right now
    if (!exact && provider === 'claudecode' && top() && top().provider !== 'claudecode') provider = top().provider;
    const next = Object.hasOwn(names, provider) ? provider : 'claudecode';
    if (next !== selected) markSeen();
    selected = next; choosing = false; error = ''; render();
    setView('monitor'); setMode('expanded'); lastActivity = performance.now();
  }
  // For ld.apps (apps.js): the AI app's status, colour and open action.
  window.__lumadockAgentTop = () => top() || null;
  window.__lumadockAgentLabel = stateLabel;
  window.__lumadockAgentColour = colourOf;
  window.__lumadockOpenAgent = provider => open(provider || 'claudecode');
  /** Files from the shelf for the AI that waits for an answer: into its reply box, you write the question and send it. */
  window.__lumadockAskAbout = added => {
    const p = providers().find(q => q.connected && q.canReply && !q.ask && !q.plan && !(q.pending || []).length); if (!p) return false;
    const before = (drafts.get(key(p)) || '').trimEnd();
    drafts.set(key(p), (before ? before + '\n' : '') + added);
    open(p.provider, true); setTimeout(() => page?.showDraft(), 350);
    return true;
  };
  function small() {
    if (root.contains(document.activeElement)) document.activeElement.blur();
    markSeen(); currentView = 'home'; setMode('rest');
  }
  // ---- the page itself: src/ui/pages/ai-page.js (this file keeps the data and the actions) ----
  let receivedAt = Date.now(), page = null;
  function render() { page?.update(); }
  function mountPage() {
    page = window.ld?.aiPage?.mount(root, {
      t, tn, loc, md, stateLabel, colourOf, busy, ringColour,
      providers, current, history: () => state.history || [], receivedAt: () => receivedAt,
      pending: () => pending, error: () => error, windows: () => ({ choosing, list: windows }),
      select(id) { if (id === selected) return; markSeen(); selected = id; choosing = false; setErr(); render(); },
      call: hooks, reply, launch, choose, scan, connect: index => connect(windows[index]?.id),
      stopChoosing() { choosing = false; setErr(); render(); },
      async disconnect() { const result = await api.aiMonitorDisconnect(selected); if (result.ok) { setErr(); update(result); } else setErr(result.error, result.errorKey); render(); },
      openConnections() { window.lumadock.settingsOpen?.('connect'); small(); }, // connecting lives in the settings window
      openChat: () => setView('chat'),
      draft: () => drafts.get(key(current())) || '', setDraft: text => drafts.set(key(current()), text),
      typing(on) { projectInputFocused = on; if (on) sendInteractive(true); }
    }) || null;
    render();
  }
  const toolNow = k => t('tools.now.' + (k || 'other'));
  const clock = sec => sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  const shortWhat = (kind, what) => !what ? '' : ['read', 'edit'].includes(kind) ? what.split(/[\\/]/).pop() : what.replace(/\s+/g, ' ');
  async function hooks(method, ...args) {
    if (pending) return; pending = true; setErr(); render();
    try { const result = await api[method](...args); if (result.ok) update(result); else setErr(result.error, result.errorKey); }
    catch (failure) { setErr(failure.message); } finally { pending = false; render(); }
  }
  async function launch() {
    const result = await api.aiMonitorOpenSource(selected);
    if (!result.ok) { setErr(result.error, result.errorKey); render(); }
  }
  async function choose() { choosing = true; setErr(); render(); await scan(); }
  async function scan() {
    if (pending) return; pending = true; render();
    try { const result = await api.aiMonitorWindows(); windows = result.windows || []; if (result.ok) setErr(); else setErr(result.error, result.errorKey); }
    catch (failure) { setErr(failure.message); } finally { pending = false; render(); }
  }
  async function connect(targetId) {
    if (pending || !targetId) return; const provider = selected; pending = true; setErr(); render();
    try {
      const result = await api.aiMonitorConnect(provider, targetId);
      if (result.ok) { choosing = false; update(result); } else setErr(result.error, result.errorKey);
    } catch (failure) { setErr(failure.message); } finally { pending = false; render(); }
  }
  async function reply() {
    const p = current(), text = (drafts.get(key(p)) || '').trim();
    if (pending || !p?.canReply || !text) return;
    const provider = p.provider, questionId = p.questionId, draftKey = key(p);
    pending = true; setErr(); render();
    try {
      // Claude Code: the answer wakes Claude through the asyncRewake Stop hook.
      const result = p.kind === 'hooks' ? await api.aiMonitorHooksReply(p.sessionId, text) : await api.aiMonitorReply(provider, questionId, text);
      if (result.ok && p.kind === 'hooks') update(result);
      if (result.ok) drafts.delete(draftKey); else setErr(result.error, result.errorKey);
    } catch (failure) { setErr(failure.message); } finally { pending = false; render(); }
  }
  function update(next) {
    if (!next?.ok || !Array.isArray(next.providers)) return;
    state = next; receivedAt = Date.now(); window.__lumadockMonitorIndicator = providers();
    try { askSize(); } catch {}
    // Ignore ticking clocks when deciding to re-render; they are updated in place below.
    const signature = JSON.stringify(providers().map(p => ({ ...p, elapsed: 0, list: p.list?.map(s => ({ ...s, elapsed: 0 })) }))) + (state.history?.[0]?.at || 0);
    if (signature !== lastSignature) {
      lastSignature = signature; render();
      statusReader.textContent = providers().map(p => `${p.name}: ${stateLabel(p.state)}`).join('. ');
      const topAi = top();
      if (topAi?.state === 'running') window.__lumadockBuddyBurst?.('happy', `${topAi.name}: ${stateLabel(topAi.state)}`, 5000, colourOf(topAi.state)); // (the rest are live cards: live-ui.js)
    }
  }
  // ---- Traffic light in the eyes of the ghost (read by drawGhost in mascot.html) ----
  // Bright, saturated colours so they stand out from the normal pale eyes, even in the tiny island.
  const EYES = { running: { color: '#ff9a1f', blink: true }, sending: { color: '#ff9a1f', blink: true }, question: { color: '#ff9a1f' },
    done: { color: '#22e05a' }, error: { color: '#ff3b3b' }, stopped: { color: '#ff3b3b' }, unavailable: { color: '#ff3b3b' } };
  const PRIORITY = ['question', 'error', 'stopped', 'unavailable', 'running', 'sending', 'done'];
  const top = () => providers().filter(shown).sort((a, b) => PRIORITY.indexOf(a.state) - PRIORITY.indexOf(b.state))[0];
  // A colour-blind friendly palette can be chosen in Settings (lumadock-fun.js provides it).
  const paletteColour = state => {
    const pal = window.__lumadockPalette?.(); if (!pal) return null;
    return { running: pal.busy, sending: pal.busy, question: pal.question, done: pal.done, error: pal.error, stopped: pal.error, unavailable: pal.error }[state] || null;
  };
  window.__lumadockEyes = () => { const s = top()?.state, e = EYES[s]; return e ? { ...e, color: paletteColour(s) || e.color } : null; };
  window.__lumadockStateColour = s => paletteColour(s) || EYES[s]?.color || null; // your traffic-light colours (Robo's stage glows in them too)
  // Leaving the Claude Code screen any other way (home, apps, settings) also counts as "seen".
  const oldSetView = setView;
  setView = function (next) { if (next !== 'monitor') markSeen(); return oldSetView(next); };

  // ---- Three sizes: small (rest), medium (compact: music + lyrics bar), large (expanded) ----
  let lastPlayingAt = 0;
  try { localStorage.removeItem('lumadock:music-tucked'); } catch {}
  const music = () => {
    const playing = Boolean(spotifyConnected && spotifyState.is_playing && spotifyState.track);
    if (playing) {
      lastPlayingAt = performance.now();
      return true;
    }
    return Boolean(spotifyConnected && spotifyState.active && spotifyState.track && (performance.now() - lastPlayingAt) < 3500);
  };
  const needsAnswer = () => { const p = top(); return Boolean(p && (p.permission || p.state === 'question')); };
  // Never drop into tiny pill while music is playing or active downloads run
  const hasActiveDl = () => Boolean(window.__lumadockDownloads?.()?.active?.length);
  const medium = () => music() || Boolean(window.__lumadockFocus?.active()) || Boolean(window.__lumadockCompactMessage?.()) || Boolean(window.__lumadockNextMeeting?.()) || hasActiveDl() || needsAnswer();
  window.__lumadockStatus = () => top();
  // Several things at once: the usual order is music, timer, download, meeting. A click on the second pill picks another (live-ui.js).
  const wants = kind => { const picked = window.ld?.live?.picked?.() || ''; return !picked || picked === kind; };
  const showsMusic = () => music() && wants('media');
  window.__lumadockAlive = () => { const meeting = Boolean(window.__lumadockNextMeeting?.()); return { media: music(), timer: Boolean(window.__lumadockFocus?.active()), meeting, download: hasActiveDl() && !meeting }; };
  let holdClosed = null; // where the mouse was then
  window.__lumadockHoldClosed = () => { holdClosed = { x: pointer.x, y: pointer.y }; };
  window.__lumadockPreferSpotifyOnClick = () => showsMusic() && !needsAnswer() && !window.__lumadockCompactMessage?.() && !window.__lumadockNextMeeting?.() && !(top() && performance.now() < attentionUntil);
  // While Claude waits for an answer the small island pops open and gets wider (room for the buttons).
  let wideFor = '', lastRenderedLyric = '', prevRenderedLyric = '', lyricStartedAt = 0, lyricSwitchedAt = 0;
  let compactControlsAnim = 0, compactAnimAt = 0, lastPickedColour = null;
  function askSize() {
    const want = needsAnswer();
    const hasMusic = showsMusic();
    const hasMeet = Boolean(window.__lumadockNextMeeting?.() && !hasMusic && wants('meeting'));
    const hasDl = Boolean(hasActiveDl() && !hasMusic && !hasMeet);
    let targetW = 300;
    if (want) {
      targetW = 440;
    } else if (hasMusic) {
      // Steady wide lyrics bar width while music plays
      targetW = 560;
    } else if (hasMeet) {
      targetW = 420;
    } else if (hasDl) {
      targetW = 360;
    }

    const key = `${want}:${hasMusic}:${hasMeet}:${hasDl}:${targetW}`;
    if (key === wideFor && UI.COMPACT_W === targetW) return;
    wideFor = key;
    UI.COMPACT_W = targetW;
    if (want && mode !== 'expanded') oldSetMode('compact', false);
    else if (!want && mode === 'compact') { oldSetMode('compact', false); settleSize(); }
  }
  const oldTargetHeight = targetHeight, oldSetMode = setMode, oldDrawExpanded = drawExpanded, oldDrawSmall = drawSmall, oldHover = updateHover;
  targetHeight = function () {
    const notchExtra = window.__lumadockNotch?.()?.headerExtra || 0;
    return ['monitor', 'assistant'].includes(currentView) ? (330 + notchExtra) : oldTargetHeight();
  };
  // While music plays, the island stays at compact lyrics bar size instead of dropping into rest pill.
  setMode = function (next, playSound = true) { return oldSetMode(next === 'rest' && medium() ? 'compact' : next, playSound); };
  function settleSize(force = false) {
    if (!introFinished) return;
    const over = pointer.known && inside(pointer.x, pointer.y, islandBounds);
    askSize();
    if (medium() && mode === 'rest') { setMode('compact', false); return; }
    if (!force && over) return;
    if (!medium() && mode === 'compact') oldSetMode('rest', false);
  }
  window.__lumadockSettleSize = settleSize;
  setInterval(async () => {
    try {
      if (typeof refreshSpotify === 'function') await refreshSpotify();
      settleSize();
    } catch {}
  }, 5000);
  drawExpanded = function (alpha) {
    if (!['monitor', 'assistant'].includes(currentView)) return oldDrawExpanded(alpha);
    drawHeader(alpha); // the Claude page uses the full width (no LumaDock, usage is shown in the page itself)
    // Claude Code / Codex: Robo's stage, warm orange for Claude, violet for Codex (like the chat, chat-ui.js)
    // ...and it glows in your traffic-light colour of the moment: busy, a question, done or an error
    // The character stands in the left column, under the list of agents, as big as the free room allows.
    const p = current(), st = p?.permission ? 'question' : p?.state, live = Boolean(p?.connected);
    const area = contentRect(), r = window.__lumadockStageRect?.(area);
    if (!r) return;
    const free = r.height - (page?.railBottom() || 0) - 10, size = Math.max(40, Math.min(112, free * 0.72));
    const tint = !live ? '#1b1d20' : ['running', 'sending', 'question', 'done', 'error', 'stopped'].includes(st) ? window.__lumadockStateColour(st) : null;
    window.__lumadockRoboStage?.(area, p?.agent === 'codex' ? 'codex' : 'claude', live && busy(p), tint, free > 46 ? { x: r.x + 96, y: r.y + r.height - 8 - size * 0.5, size } : null);
  };
  function drawLamp(p, x, y) {
    const colour = colourOf(p.state);
    ctx.save(); ctx.globalAlpha = busy(p) ? .6 + .4 * Math.cos(performance.now() / 205) : 1;
    ctx.beginPath(); ctx.arc(x, y, 3.8, 0, Math.PI * 2); ctx.fillStyle = colour; ctx.shadowColor = colour; ctx.shadowBlur = 6; ctx.fill(); ctx.restore();
  }
  const short = (value, max) => { const s = String(value || ''); return s.length > max ? s.slice(0, max - 1) + '…' : s; };
  // Medium island: music (or status text) on the left, the ghost with traffic-light eyes far right.
  // Medium island, one clear layout: [left: cover or icon] [middle: wave or text] [right: LumaDock].
  // LumaDock's eyes always show Claude's state; a focus timer is the ring around him.
  // Priority for the middle: short message > Claude needs you > music > focus timer > Claude working.
  let attentionState = '', attentionUntil = 0;
  // The sound wave shows only REAL sound from this PC. Silent (or the sound can't be read) → flat little dots,
  // never a fake wave. Each bar eases to its level, so it rises and settles smoothly.
  const barLevels = {};
  function bars(x0, x1, y, count, maxH = 18) {
    const levels = window.__lumadockAudioLevels?.(), w = (x1 - x0) / count, key = count + ':' + Math.round(maxH);
    const shown = barLevels[key] ||= new Array(count).fill(0);
    const loud = levels ? Math.max(...levels) : 0;
    ctx.save();
    const c1 = window.__lumadockAlbumColour || '#1ed760';
    const c2 = window.__lumadockAlbumSecondary || c1;
    let grad = c1;
    if (c2 !== c1 && typeof ctx.createLinearGradient === 'function') {
      grad = ctx.createLinearGradient(x0, y - maxH / 2, x1, y + maxH / 2);
      grad.addColorStop(0, c1);
      grad.addColorStop(1, c2);
    }
    ctx.fillStyle = grad;
    for (let i = 0; i < count; i++) {
      const want = levels && loud > 0.03 ? levels[Math.floor(i * levels.length / count)] : 0;
      shown[i] += (want - shown[i]) * (want > shown[i] ? 0.55 : 0.18);
      const h = Math.max(2, Math.min(maxH, 2 + shown[i] * (maxH - 2)));
      ctx.globalAlpha = 0.35 + 0.65 * Math.min(1, shown[i] * 4);
      ctx.beginPath(); ctx.roundRect(x0 + i * w + w * 0.2, y - h / 2, w * 0.6, h, 1.5); ctx.fill();
    }
    ctx.restore();
  }
  window.__lumadockBars = bars; // also used by the big Spotify player
  // Medium island (36 px high): [album cover] [real sound wave] [LumaDock], like the iPhone's Dynamic Island.
  // While Spotify plays (here or on your phone): a thin line along the bottom of the small island shows how far the song is.
  function drawPrivacyDots(rx, cy) {
    const priv = window.__lumadockPrivacy?.();
    if (!priv || (!priv.mic && !priv.cam)) return 0;
    let x = rx, count = 0;
    ctx.save();
    for (const [on, col] of [[priv.cam, '#22e05a'], [priv.mic, '#ff9a1f']]) {
      if (!on) continue;
      count++;
      ctx.beginPath(); ctx.arc(x, cy, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 7; ctx.fill();
      x -= 10;
    }
    ctx.restore();
    return count * 10;
  }
  function songLine() {
    if (!showsMusic() || !spotifyState.duration_ms) return;
    const pos = Math.min(spotifyState.duration_ms, (spotifyState.progress_ms || 0) + (spotifyState.is_playing ? performance.now() - spotifySyncAt : 0));
    const ib = islandBounds;
    const nz = window.__lumadockNotchZones?.();
    const inset = Math.min(16, ib.width * 0.16);
    const x0 = nz?.active ? (ib.x + 14) : (ib.x + inset);
    const w = nz?.active ? Math.max(24, nz.notchLeft - 8 - x0) : (ib.width - inset * 2);
    const y = ib.height - 3.5;
    const part = Math.max(0, Math.min(1, pos / spotifyState.duration_ms));
    const col = window.__lumadockAlbumColour || '#1ed760';
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.beginPath(); ctx.roundRect(x0, y, w, 2.2, 1.1); ctx.fill();
    ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 4;
    ctx.beginPath(); ctx.roundRect(x0, y, Math.max(3, w * part), 2.2, 1.1); ctx.fill();
    ctx.restore();
  }
  // Compact interactive buttons (mini playback, download open, meeting join) caught in capture phase
  let swallowTuckClick = false, tuckBox = null, ctrlZoneBox = null, dlBox = null, joinBox = null;
  window.addEventListener('pointerdown', e => {
    if (mode !== 'compact') return;
    const at = b => b && inside(e.clientX, e.clientY, b);
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); swallowTuckClick = true; };
    if (showsMusic() && at(hit.cPrev)) { stop(); window.__lumadockSpotifyControl?.('previous'); window.__lumadockHaptic?.('level'); sound('click'); return; }
    if (showsMusic() && at(hit.cPlay)) { stop(); window.__lumadockSpotifyControl?.('toggle'); window.__lumadockHaptic?.('level'); sound('click'); return; }
    if (showsMusic() && at(hit.cNext)) { stop(); window.__lumadockSpotifyControl?.('next'); window.__lumadockHaptic?.('level'); sound('click'); return; }
    if (at(hit.cDl) && hit.cDl.path) { stop(); api.downloadOpen?.(hit.cDl.path); window.__lumadockHaptic?.('level'); sound('click'); return; }
    if (at(hit.cJoin) && hit.cJoin.url) { stop(); api.openExternalUrl?.(hit.cJoin.url); window.__lumadockHaptic?.('level'); sound('click'); return; }
  }, true);
  for (const type of ['pointerup', 'mousedown', 'mouseup', 'click']) window.addEventListener(type, e => { if (!swallowTuckClick) return; e.preventDefault(); e.stopImmediatePropagation(); if (type === 'click') swallowTuckClick = false; }, true);
  let lastWheelAt = 0, swipeAccX = 0, lastSwipeAt = 0;
  window.addEventListener('wheel', e => {
    const overWin = window.__lumadockOverIsland
      ? window.__lumadockOverIsland(e.clientX, e.clientY)
      : inside(e.clientX, e.clientY, islandBounds);
    if (!['compact', 'rest'].includes(mode) || !overWin) return;
    const tNow = performance.now();
    // Horizontal 2-finger trackpad swipe skips tracks when media is playing
    if (music() && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.4 && Math.abs(e.deltaX) >= 2) {
      e.preventDefault();
      if (tNow - lastSwipeAt > 300) swipeAccX = 0;
      lastSwipeAt = tNow;
      swipeAccX += e.deltaX;
      if (Math.abs(swipeAccX) >= 44) {
        const dir = swipeAccX > 0 ? 'next' : 'previous';
        swipeAccX = 0;
        window.__lumadockSpotifyControl?.(dir);
        window.__lumadockHaptic?.('level');
        sound('click');
      }
      return;
    }
    if (Math.abs(e.deltaY) < 2) return;
    e.preventDefault();
    if (tNow - lastWheelAt < 45) return;
    lastWheelAt = tNow;
    api.volumeStep?.(e.deltaY < 0 ? 4 : -4);
    window.__lumadockHaptic?.('alignment');
  }, { passive: false });
  // Permission in the small island: show the real command, and offer Allow only when all of it fits and it is
  // not dangerous. Everything else gets "View": you should see what you allow.
  const askText = r => !r.what ? r.tool : r.run ? r.what.replace(/\s+/g, ' ') : r.what.split(/[\\/]/).pop();
  const allowHere = r => r.level !== 'danger' && !r.cut && r.full === r.what && askText(r).length <= 44;
  function smallStatus(p) {
    const step = (p.steps || []).filter(x => x.state === 'running').pop();
    if (busy(p)) return step ? `${toolNow(step.kind)} ${shortWhat(step.kind, step.what)}` : t('status.working');
    return t(({ done: 'status.doneCheck', question: 'status.waitingForYou', error: 'status.error', stopped: 'status.stopped' })[p.state] || 'status.idle');
  }
  // For the live cards (live-ui.js): what is asked, the answer, and "I have told it already".
  window.__lumadockAskOf = r => ({ text: askText(r), here: allowHere(r) });
  window.__lumadockDecide = (requestId, sessionId, answer) => { hooks('aiMonitorHooksDecide', sessionId, answer === 'allow' ? 'allow' : 'deny', { requestId }); sound('click'); };
  window.__lumadockAttentionSeen = () => { attentionState = top()?.state || ''; attentionUntil = 0; };
  // The volume in the small island: the speaker, a bar that glides to the new level, and the percentage.
  let volumeShown = null;
  function drawVolume(icon, level, left, cy, right) {
    const k = Math.max(0, Math.min(1, level / 100));
    volumeShown = volumeShown == null ? k : volumeShown + (k - volumeShown) * 0.35;
    text(icon, left + 4, cy + 4, 11.5, '#f2f5ed', 700, 'left');
    const x = left + 30, w = Math.max(60, right - x - 46), h = 6, y = cy - h / 2;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fill();
    if (volumeShown > 0.005) { ctx.beginPath(); ctx.roundRect(x, y, Math.max(h, w * volumeShown), h, h / 2); ctx.fillStyle = '#f2f5ed'; ctx.fill(); }
    ctx.restore();
    text(`${level}%`, right - 4, cy + 4, 11.5, '#f2f5ed', 700, 'right');
  }
  drawSmall = function () {
    askSize();
    hit.musicTuck = hit.cPrev = hit.cPlay = hit.cNext = hit.cCtrlZone = hit.cDl = hit.cJoin = null;
    hit.cAllow = hit.cDeny = hit.cOpen = null; // only what is drawn in this frame can be clicked
    ctrlZoneBox = dlBox = joinBox = null;
    if (mode !== 'compact') tuckBox = null;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - (compactAnimAt || now)) / 1000));
    compactAnimAt = now;
    if (mode !== 'compact') {
      compactControlsAnim += (0 - compactControlsAnim) * Math.min(1, dt * 12);
      oldDrawSmall(); songLine();
      const nzRest = window.__lumadockNotchZones?.();
      drawPrivacyDots(islandBounds.x + islandBounds.width - (nzRest?.active ? 10 : 14), islandBounds.height / 2);
      return;
    }
    songLine();
    const nz = window.__lumadockNotchZones?.();
    if (nz?.active) {
      const H = islandBounds.height, cy = H / 2;
      const lx = islandBounds.x + 10, lr = nz.notchLeft - 8, lw = Math.max(32, lr - lx);
      const rx = nz.notchRight + 8, rr = islandBounds.x + islandBounds.width - 10, rw = Math.max(32, rr - rx);
      const cover = Math.max(16, Math.min(24, H - 10));
      const p = top(), focus = window.__lumadockFocus;
      const message = window.__lumadockCompactMessage?.(), needsYou = p && (p.state === 'question' || p.permission);
      const overCompact = pointer.known && inside(pointer.x, pointer.y, islandBounds);
      compactControlsAnim += (((overCompact && showsMusic()) ? 1 : 0) - compactControlsAnim) * Math.min(1, dt * 14);
      const musicOnly = showsMusic() && !message && !(p && (needsYou || now < attentionUntil));
      if (p && p.state !== attentionState) { attentionState = p.state; if (['question', 'done', 'error'].includes(p.state)) attentionUntil = now + 4000; }
      if (!p) attentionState = '';
      const iconL = name => window.__lumadockIcon?.(name, lx + cover / 2, cy, Math.min(16, cover - 2));
      const leftText = (s, colour = '#f2f5ed', x = lx + cover + 8) => text(s, x, cy + 4, 11, colour, 700, 'left', Math.max(20, lr - x));
      const priv = window.__lumadockPrivacy?.();
      const privW = (priv?.mic ? 10 : 0) + (priv?.cam ? 10 : 0);
      const drawRightMiniRobo = (reserveLeft = 0) => {
        drawGhost(rr - 12, cy + 1, Math.min(20, H - 10));
        hit.ghost = { x: Math.max(rx, rr - 26 - reserveLeft), y: 0, width: 28, height: H };
      };

      if (message) {
        const volume = /^(\S+) [▮▯]{10} (\d+)%$/u.exec(message);
        if (volume) {
          const k = Math.max(0, Math.min(1, Number(volume[2]) / 100));
          volumeShown = volumeShown == null ? k : volumeShown + (k - volumeShown) * 0.35;
          text(volume[1], lx + 2, cy + 4, 11, '#f2f5ed', 700, 'left');
          const bx = lx + 22, bw = Math.max(24, lr - bx), bh = 5, by = cy - bh / 2;
          ctx.save();
          ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, bh / 2); ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fill();
          if (volumeShown > 0.005) { ctx.beginPath(); ctx.roundRect(bx, by, Math.max(bh, bw * volumeShown), bh, bh / 2); ctx.fillStyle = '#f2f5ed'; ctx.fill(); }
          ctx.restore();
          text(`${Number(volume[2])}%`, rx + 2, cy + 4, 11.5, '#f2f5ed', 700, 'left', rw - 30);
          drawRightMiniRobo();
          return;
        }
        const dl = window.__lumadockDownloads?.();
        if (dl?.completed && message.startsWith('⬇') && Date.now() - dl.completed.at < 7000) {
          text(message, lx + 2, cy + 4, 11, '#f2f5ed', 700, 'left', lw);
          const bh = Math.min(22, Math.max(18, H - 8)), bw = Math.min(54, Math.max(40, rw - 28)), by = cy - bh / 2;
          const bx = rr - 26 - bw;
          const overDl = inside(pointer.x, pointer.y, { x: bx, y: by, width: bw, height: bh });
          ctx.save(); ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, bh / 2); ctx.fillStyle = overDl ? '#d9f7b3' : '#c6e994'; ctx.fill(); ctx.restore();
          text(t('common.open'), bx + bw / 2, cy + 3.5, 10, '#10180c', 700, 'center');
          hit.cDl = dlBox = { x: bx, y: by, width: bw, height: bh, path: dl.completed.path };
          drawGhost(rr - 12, cy + 1, Math.min(20, H - 10));
          hit.ghost = { x: lx - 6, y: 0, width: lw + 12, height: H };
          return;
        }
        text(message, lx + 2, cy + 4, 11, '#f2f5ed', 700, 'left', lw);
        drawRightMiniRobo();
        return;
      }

      if (p && (needsYou || now < attentionUntil)) {
        ctx.save(); ctx.globalAlpha = 0.75 + 0.25 * Math.sin(now / 180);
        ctx.beginPath(); ctx.arc(lx + 7, cy, 4.5, 0, Math.PI * 2); ctx.fillStyle = colourOf(p.state); ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 9; ctx.fill(); ctx.restore();
        hit.ghost = { x: lx - 6, y: 0, width: lw + 12, height: H };
        if (p.permission && !p.ask && !p.plan && p.permission.kind === 'tool') {
          const r = p.permission, bind = { requestId: r.id, sessionId: p.sessionId };
          leftText(t('monitor.mayIAllow', { what: askText(r) }), '#f2f5ed', lx + 16);
          const bh = Math.min(22, Math.max(18, H - 8)), by = cy - bh / 2;
          const gap = 5, avail = Math.max(76, rw - 24);
          const noW = Math.min(60, Math.floor((avail - gap) / 2)), yesW = Math.min(60, avail - gap - noW);
          const noX = rr - noW, yesX = noX - gap - yesW;
          const btn = (x, w, label, key, primary) => {
            const over = inside(pointer.x, pointer.y, { x, y: by, width: w, height: bh });
            ctx.save(); ctx.beginPath(); ctx.roundRect(x, by, w, bh, bh / 2); ctx.fillStyle = primary ? (over ? '#d9f7b3' : '#c6e994') : (over ? '#3a2b29' : '#2a2321'); ctx.fill(); ctx.restore();
            text(label, x + w / 2, cy + 3.5, 10.5, primary ? '#10180c' : '#ffb3a8', 700, 'center', w - 6);
            hit[key] = { x, y: by, width: w, height: bh, ...bind };
          };
          if (allowHere(r)) btn(yesX, yesW, t('monitor.allow'), 'cAllow', true); else btn(yesX, yesW, t('monitor.view'), 'cOpen', true);
          btn(noX, noW, t('monitor.deny'), 'cDeny', false);
          return;
        }
        if (p.state === 'question' && !p.permission && !p.ask && !p.plan) {
          leftText(t('monitor.claudeHasQuestion'), '#f2f5ed', lx + 16);
          if (privW) drawPrivacyDots(rr - 24, cy);
          drawGhost(rr - 12, cy + 1, Math.min(20, H - 10));
          return;
        }
        if (p.ask || p.plan) {
          leftText(p.ask ? t('monitor.claudeAsksSomething') : t('status.planReadyApprove'), '#f2f5ed', lx + 16);
          const bw = Math.min(58, Math.max(44, rw - 26)), bh = Math.min(22, Math.max(18, H - 8)), bx = rr - 24 - bw, by = cy - bh / 2;
          const over = inside(pointer.x, pointer.y, { x: bx, y: by, width: bw, height: bh });
          ctx.save(); ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, bh / 2); ctx.fillStyle = over ? '#d9f7b3' : '#c6e994'; ctx.fill(); ctx.restore();
          text(t('monitor.view'), bx + bw / 2, cy + 3.5, 10.5, '#10180c', 700, 'center', bw - 6);
          hit.cOpen = { x: bx, y: by, width: bw, height: bh };
          drawGhost(rr - 12, cy + 1, Math.min(20, H - 10));
          return;
        }
        leftText(`${p.name || 'Claude'} · ${smallStatus(p)}`, '#f2f5ed', lx + 16);
        drawLamp(p, rr - 26 - privW, cy);
        if (privW) drawPrivacyDots(rr - 24, cy);
        drawGhost(rr - 12, cy + 1, Math.min(20, H - 10));
        return;
      }

      if (showsMusic()) {
        hit.ghost = null;
        if (albumImage?.complete && albumImage.naturalWidth) {
          ctx.save(); ctx.beginPath(); ctx.roundRect(lx, cy - cover / 2, cover, cover, 6); ctx.clip(); ctx.drawImage(albumImage, lx, cy - cover / 2, cover, cover); ctx.restore();
        } else {
          box(lx, cy - cover / 2, cover, cover, 6, '#1b211a');
          iconL('music');
        }
        const textStart = lx + cover + 7;
        const availW = Math.max(24, lr - textStart);
        const tr = spotifyState.track || {};
        const activeLyric = window.__lumadockGetActiveLyric?.();
        if (activeLyric && activeLyric.text) {
          ctx.save();
          ctx.beginPath(); ctx.rect(textStart, 2, availW, H - 4); ctx.clip();
          if (activeLyric.text !== lastRenderedLyric) {
            prevRenderedLyric = lastRenderedLyric; lastRenderedLyric = activeLyric.text; lyricStartedAt = now; lyricSwitchedAt = now;
          }
          const swapP = Math.min(1, (now - lyricSwitchedAt) / 220), easeP = 1 - Math.pow(1 - swapP, 3);
          const lrcColour = window.__lumadockAlbumColour || '#1ed760';
          if (prevRenderedLyric && swapP < 1) {
            ctx.save(); ctx.globalAlpha *= (1 - easeP) * 0.75;
            text('♪ ' + prevRenderedLyric, textStart, cy + 3.5 - easeP * 5, 11, lrcColour, 600, 'left', availW);
            ctx.restore();
          }
          const lrcText = '♪ ' + activeLyric.text;
          ctx.font = '600 11px "Inter Variable","Segoe UI Variable Text", "Segoe UI", Arial, sans-serif';
          const tw = ctx.measureText ? ctx.measureText(lrcText).width : 100;
          let ox = 0;
          if (tw > availW) {
            const elapsed = (now - lyricStartedAt) / 1000, maxShift = tw - availW;
            if (elapsed >= 2.0) {
              const cycle = (elapsed - 2.0) % 9.0;
              if (cycle < 4.0) ox = -(0.5 - 0.5 * Math.cos((cycle / 4.0) * Math.PI)) * maxShift;
              else if (cycle < 6.0) ox = -maxShift;
              else ox = -(0.5 + 0.5 * Math.cos(((cycle - 6.0) / 3.0) * Math.PI)) * maxShift;
            }
          }
          ctx.globalAlpha *= (0.35 + 0.65 * easeP);
          text(lrcText, textStart + ox, cy + 3.5 + (1 - easeP) * 4, 11, lrcColour, 600, 'left');
          ctx.restore();
        } else {
          lastRenderedLyric = ''; prevRenderedLyric = '';
          text(tr.name || 'Spotify', textStart, cy + 3.5, 11, '#f2f5ed', 700, 'left', availW);
        }

        // Right Wing: live equalizer bars + focus timer + hover [Prev][Play][Next] + privacy + AI lamp
        const rightEdge = rr - (p ? 18 : 2) - privW - (privW ? 4 : 0);
        if (privW) drawPrivacyDots(rr - (p ? 18 : 2), cy);
        if (p) drawLamp(p, rr - 6, cy);
        const stepGap = rw < 130 ? 18 : 22;
        const ctrlBlockW = stepGap * 2 + 22;
        const ctrlW = Math.round(compactControlsAnim * ctrlBlockW);
        const showMiniBars = Boolean(rw >= 134 && spotifyState.is_playing && window.__lumadockAudioLevels?.());
        if (showMiniBars) bars(rx + 2, rx + Math.min(24, Math.max(14, rw - ctrlBlockW - 20)), cy, 4, 12);
        const fxStart = rx + (showMiniBars ? 30 : 2);
        const fxMaxW = Math.max(0, rightEdge - ctrlW - 6 - fxStart);
        if (focus?.active() && fxMaxW >= 26) text(focus.label(), fxStart, cy + 3.5, 11, '#ffd28a', 700, 'left', fxMaxW);
        hit.cCtrlZone = ctrlZoneBox = { x: rightEdge - ctrlBlockW, y: 0, width: Math.max(ctrlBlockW + 8, (islandBounds.x + islandBounds.width) - (rightEdge - ctrlBlockW)), height: H };
        const slideOffset = (1 - compactControlsAnim) * 12;
        const nextBx = rightEdge - 10;
        const playBx = nextBx - stepGap;
        const prevBx = playBx - stepGap;
        const ctrlButtons = [
          ['previous', 'cPrev', prevBx],
          [spotifyState.is_playing ? 'pause' : 'play', 'cPlay', playBx],
          ['next', 'cNext', nextBx]
        ];
        if (overCompact || compactControlsAnim > 0.03) {
          for (const [, key, baseBx] of ctrlButtons) {
            const rad = key === 'cPlay' ? 10 : 8.5;
            hit[key] = { x: baseBx - rad, y: cy - rad, width: rad * 2, height: rad * 2 };
          }
        }
        if (compactControlsAnim > 0.03) {
          ctx.save();
          ctx.globalAlpha *= compactControlsAnim;
          for (const [kind, key, baseBx] of ctrlButtons) {
            const bx = baseBx + slideOffset;
            const rad = key === 'cPlay' ? 10 : 8.5;
            const bb = { x: bx - rad, y: cy - rad, width: rad * 2, height: rad * 2 };
            const overBtn = inside(pointer.x, pointer.y, bb);
            ctx.beginPath(); ctx.arc(bx, cy, rad, 0, Math.PI * 2);
            ctx.fillStyle = key === 'cPlay' ? (overBtn ? '#ffffff' : 'rgba(255,255,255,.92)') : (overBtn ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.09)');
            ctx.fill();
            window.__lumadockMediaIcon?.(kind, bx, cy, key === 'cPlay' ? 9 : 7.5, key === 'cPlay' ? '#0b0c0d' : '#f2f5ed');
            hit[key] = bb;
          }
          ctx.restore();
        }
        return;
      }

      if (focus?.active() && wants('timer')) {
        const r = cover / 2 - 2, done = 1 - focus.left() / focus.length();
        ctx.save(); ctx.lineWidth = 2.4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(lx + cover / 2, cy, r, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.stroke();
        ctx.beginPath(); ctx.arc(lx + cover / 2, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * done); ctx.strokeStyle = '#ffb35c'; ctx.stroke(); ctx.restore();
        leftText(focus.label(), '#ffd28a');
        if (p?.state === 'running') text(t('monitor.claudeWorkingShort'), rx + 2, cy + 3.5, 10, '#8f998d', 600, 'left', rw - 32 - privW);
        if (privW) drawPrivacyDots(rr - 24, cy);
        drawRightMiniRobo();
        return;
      }

      const dlActive = window.__lumadockDownloads?.()?.active?.[0];
      if (dlActive && !window.__lumadockNextMeeting?.() && wants('download')) {
        const r = cover / 2 - 2, ang = (now / 450) % (Math.PI * 2);
        ctx.save(); ctx.lineWidth = 2.2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(lx + cover / 2, cy, r, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(198,233,148,.16)'; ctx.stroke();
        ctx.beginPath(); ctx.arc(lx + cover / 2, cy, r, ang, ang + Math.PI * 1.15); ctx.strokeStyle = '#c6e994'; ctx.stroke(); ctx.restore();
        leftText(`DL ${dlActive.name}`, '#f2f5ed');
        const mb = (dlActive.size / 1048576).toFixed(1);
        const spd = dlActive.speedBps > 1048576 ? `${(dlActive.speedBps / 1048576).toFixed(1)} MB/s` : dlActive.speedBps > 1024 ? `${Math.round(dlActive.speedBps / 1024)} KB/s` : '';
        text(`${mb} MB${spd ? ' · ' + spd : ''}`, rx + 2, cy + 3.5, 10, '#c6e994', 600, 'left', rw - 30);
        drawRightMiniRobo();
        return;
      }

      const meet = window.__lumadockNextMeeting?.();
      if (meet && meet.url) {
        iconL('clock');
        const whenLbl = meet.mins <= 0 ? t('header.nowWord') : `${meet.mins}m`;
        leftText(`${whenLbl} · ${meet.title}`, '#f2f5ed');
        const bw = Math.min(58, Math.max(44, rw - 28)), bh = Math.min(22, Math.max(18, H - 8)), bx = rr - 26 - bw, by = cy - bh / 2;
        const overJoin = inside(pointer.x, pointer.y, { x: bx, y: by, width: bw, height: bh });
        ctx.save(); ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, bh / 2); ctx.fillStyle = overJoin ? '#d9f7b3' : '#22e05a'; ctx.fill(); ctx.restore();
        text(t('header.join'), bx + bw / 2, cy + 3.5, 10, '#09150c', 700, 'center');
        hit.cJoin = joinBox = { x: bx, y: by, width: bw, height: bh, url: meet.url };
        drawGhost(rr - 12, cy + 1, Math.min(20, H - 10));
        hit.ghost = { x: lx - 6, y: 0, width: lw + 12, height: H };
        return;
      }

      if (p) {
        iconL('terminal');
        leftText(smallStatus(p), '#f2f5ed');
        drawLamp(p, rr - 28 - privW, cy);
        if (privW) drawPrivacyDots(rr - 24, cy);
        drawRightMiniRobo();
        return;
      }

      if (privW) drawPrivacyDots(rr - 24, cy);
      drawRightMiniRobo();
      return;
    }
    const N = window.__lumadockNotch?.() || { active: false, insetTop: 0 };
    const topSafe = N.active ? Math.min(N.insetTop, Math.max(0, islandBounds.height - 36)) : 0;
    const H = islandBounds.height, bandH = H - topSafe, cy = topSafe + bandH / 2, right = islandBounds.x + islandBounds.width, left = islandBounds.x + 12;
    const cover = Math.max(16, bandH - 12), mid0 = left + cover + 12;
    const p = top(), focus = window.__lumadockFocus;
    const message = window.__lumadockCompactMessage?.(), needsYou = p && (p.state === 'question' || p.permission);
    const overCompact = pointer.known && inside(pointer.x, pointer.y, islandBounds);
    compactControlsAnim += (((overCompact && showsMusic()) ? 1 : 0) - compactControlsAnim) * Math.min(1, dt * 14);
    // While music plays the island belongs to the music: no LumaDock, Claude's traffic light becomes a small dot.
    const musicOnly = showsMusic() && !message && !(p && (needsYou || now < attentionUntil));
    const mid1 = musicOnly ? right - (p ? 34 : 16) : right - 52;
    if (!musicOnly) { drawGhost(right - 26, cy + 3, Math.min(22, bandH - 12)); hit.ghost = { x: right - 48, y: topSafe, width: 44, height: bandH }; } else hit.ghost = null;
    if (p && p.state !== attentionState) { attentionState = p.state; if (['question', 'done', 'error'].includes(p.state)) attentionUntil = now + 4000; }
    if (!p) attentionState = '';
    const icon = name => window.__lumadockIcon?.(name, left + cover / 2, cy, 17);
    const line = (s, colour = '#f2f5ed', x = mid0) => text(s, x, cy + 4, 11.5, colour, 700, 'left', mid1 - x);

    if (message) {
      const volume = /^(\S+) [▮▯]{10} (\d+)%$/u.exec(message);
      if (volume) { drawVolume(volume[1], Number(volume[2]), left, cy, mid1); return; }
      const dl = window.__lumadockDownloads?.();
      if (dl?.completed && message.startsWith('⬇') && Date.now() - dl.completed.at < 7000) {
        const bw = 54, bh = 22, bx = mid1 - bw, by = cy - bh / 2;
        const overDl = inside(pointer.x, pointer.y, { x: bx, y: by, width: bw, height: bh });
        text(message, left + 4, cy + 4, 11.5, '#f2f5ed', 700, 'left', bx - left - 12);
        ctx.save(); ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, bh / 2); ctx.fillStyle = overDl ? '#d9f7b3' : '#c6e994'; ctx.fill(); ctx.restore();
        text(t('common.open'), bx + bw / 2, cy + 4, 10.5, '#10180c', 700, 'center');
        hit.cDl = dlBox = { x: bx, y: by, width: bw, height: bh, path: dl.completed.path };
        return;
      }
      text(message, left + 4, cy + 4, 11.5, '#f2f5ed', 700, 'left', mid1 - left); return;
    }
    if (p && (needsYou || now < attentionUntil)) {
      ctx.save(); ctx.globalAlpha = 0.75 + 0.25 * Math.sin(now / 180);
      ctx.beginPath(); ctx.arc(left + cover / 2, cy, 5, 0, Math.PI * 2); ctx.fillStyle = colourOf(p.state); ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 10; ctx.fill(); ctx.restore();
      // Claude asks permission: answer right here, without opening the island.
      if (p.permission && !p.ask && !p.plan && p.permission.kind === 'tool') {
        const yesW = 70, noW = 74, bh = 24, by = cy - bh / 2, noX = mid1 - noW, yesX = noX - yesW - 6;
        const r = p.permission;
        line(t('monitor.mayIAllow', { what: askText(r) }), '#f2f5ed', mid0);
        const btn = (x, w, label, key, primary) => { const over = inside(pointer.x, pointer.y, { x, y: by, width: w, height: bh });
          ctx.save(); ctx.beginPath(); ctx.roundRect(x, by, w, bh, bh / 2); ctx.fillStyle = primary ? (over ? '#d9f7b3' : '#c6e994') : (over ? '#3a2b29' : '#2a2321'); ctx.fill(); ctx.restore();
          text(label, x + w / 2, by + 16, 11, primary ? '#10180c' : '#ffb3a8', 700, 'center'); hit[key] = { x, y: by, width: w, height: bh, requestId: r.id, sessionId: p.sessionId }; };
        ctx.save(); ctx.fillStyle = '#000'; ctx.fillRect(yesX - 30, topSafe + 2, mid1 - yesX + 30, bandH - 4); ctx.restore();
        if (allowHere(r)) btn(yesX, yesW, t('monitor.allow'), 'cAllow', true); else btn(yesX, yesW, t('monitor.view'), 'cOpen', true);
        btn(noX, noW, t('monitor.deny'), 'cDeny', false);
        return;
      }
      if (p.state === 'question' && !p.permission && !p.ask && !p.plan) return line(t('monitor.claudeHasQuestion'));
      if (p.ask || p.plan) {
        line(p.ask ? t('monitor.claudeAsksSomething') : t('status.planReadyApprove'), '#f2f5ed', mid0);
        const w = 64, bh = 24, x = mid1 - w, over = inside(pointer.x, pointer.y, { x, y: cy - bh / 2, width: w, height: bh });
        ctx.save(); ctx.beginPath(); ctx.roundRect(x, cy - bh / 2, w, bh, bh / 2); ctx.fillStyle = over ? '#d9f7b3' : '#c6e994'; ctx.fill(); ctx.restore();
        text(t('monitor.view'), x + w / 2, cy + 4, 11, '#10180c', 700, 'center'); hit.cOpen = { x, y: cy - bh / 2, width: w, height: bh };
        return;
      }
      return line(`${p.name || 'Claude'} · ${smallStatus(p)}`);
    }
    if (showsMusic()) {
      if (albumImage?.complete && albumImage.naturalWidth) {
        ctx.save(); ctx.beginPath(); ctx.roundRect(left, cy - cover / 2, cover, cover, 7); ctx.clip(); ctx.drawImage(albumImage, left, cy - cover / 2, cover, cover); ctx.restore();
      } else { box(left, cy - cover / 2, cover, cover, 7, '#1b211a'); icon('music'); }
      const showMiniBars = Boolean(spotifyState.is_playing && window.__lumadockAudioLevels?.());
      const barPad = showMiniBars ? 24 : 0;
      if (showMiniBars) bars(left + cover + 6, left + cover + 26, cy, 5, 14);
      const textStart = mid0 + barPad;
      const tr = spotifyState.track || {}, timer = focus?.active() ? 60 : 8;
      const priv = window.__lumadockPrivacy?.();
      const privW = (priv?.mic ? 10 : 0) + (priv?.cam ? 10 : 0);
      const ctrlW = Math.round(compactControlsAnim * 76);
      const rightEdge = right - (p ? 38 : 14) - privW - (privW ? 4 : 0);
      if (privW) drawPrivacyDots(right - (p ? 36 : 14), cy);
      hit.cCtrlZone = ctrlZoneBox = { x: rightEdge - 78, y: topSafe, width: Math.max(92, right - (rightEdge - 78) + 6), height: bandH + 4 };
      // Always register mini control hitboxes while hovering compact music bar; render animated controls as they slide in
      const slideOffset = (1 - compactControlsAnim) * 14;
      const ctrlButtons = [
        ['previous', 'cPrev', rightEdge - 60],
        [spotifyState.is_playing ? 'pause' : 'play', 'cPlay', rightEdge - 36],
        ['next', 'cNext', rightEdge - 12]
      ];
      if (overCompact || compactControlsAnim > 0.03) {
        for (const [, key, baseBx] of ctrlButtons) {
          const rad = key === 'cPlay' ? 11 : 9;
          hit[key] = { x: baseBx - rad, y: cy - rad, width: rad * 2, height: rad * 2 };
        }
      }
      if (compactControlsAnim > 0.03) {
        ctx.save();
        ctx.globalAlpha *= compactControlsAnim;
        for (const [kind, key, baseBx] of ctrlButtons) {
          const bx = baseBx + slideOffset;
          const rad = key === 'cPlay' ? 11 : 9;
          const bb = { x: bx - rad, y: cy - rad, width: rad * 2, height: rad * 2 };
          const overBtn = inside(pointer.x, pointer.y, bb);
          ctx.beginPath(); ctx.arc(bx, cy, rad, 0, Math.PI * 2);
          ctx.fillStyle = key === 'cPlay' ? (overBtn ? '#ffffff' : 'rgba(255,255,255,.92)') : (overBtn ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.09)');
          ctx.fill();
          window.__lumadockMediaIcon?.(kind, bx, cy, key === 'cPlay' ? 9.5 : 8, key === 'cPlay' ? '#0b0c0d' : '#f2f5ed');
          hit[key] = bb;
        }
        ctx.restore();
      }
      const activeLyric = window.__lumadockGetActiveLyric?.();
      const availW = Math.max(50, mid1 - textStart - timer - privW - ctrlW - 14);
      if (activeLyric && activeLyric.text) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(textStart, cy - 12, availW, 24);
        ctx.clip();
        if (activeLyric.text !== lastRenderedLyric) {
          prevRenderedLyric = lastRenderedLyric;
          lastRenderedLyric = activeLyric.text;
          lyricStartedAt = now;
          lyricSwitchedAt = now;
        }
        const swapP = Math.min(1, (now - lyricSwitchedAt) / 220);
        const easeP = 1 - Math.pow(1 - swapP, 3);
        const lrcColour = window.__lumadockAlbumColour || '#1ed760';
        if (prevRenderedLyric && swapP < 1) {
          ctx.save(); ctx.globalAlpha *= (1 - easeP) * 0.75;
          text('♪ ' + prevRenderedLyric, textStart, cy + 4 - easeP * 6, 11.5, lrcColour, 600, 'left', availW);
          ctx.restore();
        }
        const lrcText = '♪ ' + activeLyric.text;
        ctx.font = '600 11.5px "Inter Variable","Segoe UI Variable Text", "Segoe UI", Arial, sans-serif';
        const tw = ctx.measureText ? ctx.measureText(lrcText).width : 100;
        let ox = 0;
        if (tw > availW) {
          const elapsed = (now - lyricStartedAt) / 1000;
          const maxShift = tw - availW;
          if (elapsed >= 2.0) {
            const cycle = (elapsed - 2.0) % 9.0;
            if (cycle < 4.0) ox = -(0.5 - 0.5 * Math.cos((cycle / 4.0) * Math.PI)) * maxShift;
            else if (cycle < 6.0) ox = -maxShift;
            else ox = -(0.5 + 0.5 * Math.cos(((cycle - 6.0) / 3.0) * Math.PI)) * maxShift;
          }
        }
        ctx.globalAlpha *= (0.35 + 0.65 * easeP);
        text(lrcText, textStart + ox, cy + 4 + (1 - easeP) * 5, 11.5, lrcColour, 600, 'left');
        ctx.restore();
      } else {
        lastRenderedLyric = ''; prevRenderedLyric = '';
        const titleAvail = Math.max(40, (mid1 - textStart - timer - privW - ctrlW) * 0.55);
        text(tr.name || 'Spotify', textStart, cy + 4, 11.5, '#f2f5ed', 700, 'left', titleAvail);
        const nameW = Math.min(titleAvail, (ctx.measureText ? (ctx.font = '700 11.5px "Inter Variable","Segoe UI"', ctx.measureText(tr.name || 'Spotify').width) : 80));
        if (tr.artist) text(tr.artist, textStart + nameW + 10, cy + 4, 11, 'rgba(235,240,230,.55)', 600, 'left', Math.max(0, mid1 - timer - privW - ctrlW - textStart - nameW - 10));
      }
      if (focus?.active()) text(focus.label(), mid1 - 8 - privW - ctrlW, cy + 4, 11.5, '#ffd28a', 700, 'right');
      if (p) drawLamp(p, right - 18, cy);
      return;
    }
    if (focus?.active() && wants('timer')) {
      // Timer: a small progress ring + the time left
      const r = cover / 2 - 2, done = 1 - focus.left() / focus.length();
      ctx.save(); ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(left + cover / 2, cy, r, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(left + cover / 2, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * done); ctx.strokeStyle = '#ffb35c'; ctx.stroke(); ctx.restore();
      line(focus.label(), '#ffd28a');
      if (p?.state === 'running') text(t('monitor.claudeWorkingShort'), mid1, cy + 4, 10, '#8f998d', 600, 'right');
      return;
    }
    const dlActive = window.__lumadockDownloads?.()?.active?.[0];
    if (dlActive && !window.__lumadockNextMeeting?.() && wants('download')) {
      const r = cover / 2 - 2, ang = (now / 450) % (Math.PI * 2);
      ctx.save(); ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(left + cover / 2, cy, r, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(198,233,148,.16)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(left + cover / 2, cy, r, ang, ang + Math.PI * 1.15); ctx.strokeStyle = '#c6e994'; ctx.stroke();
      ctx.restore();
      const mb = (dlActive.size / 1048576).toFixed(1);
      const spd = dlActive.speedBps > 1048576 ? `${(dlActive.speedBps / 1048576).toFixed(1)} MB/s` : dlActive.speedBps > 1024 ? `${Math.round(dlActive.speedBps / 1024)} KB/s` : '';
      text(`DL ${dlActive.name}`, mid0, cy + 4, 11.5, '#f2f5ed', 700, 'left', mid1 - mid0 - 90);
      text(`${mb} MB${spd ? ' · ' + spd : ''}`, mid1, cy + 4, 10.5, '#c6e994', 600, 'right');
      return;
    }
    const meet = window.__lumadockNextMeeting?.();
    if (meet && meet.url) {
      icon('clock');
      const bw = 64, bh = 22, bx = mid1 - bw, by = cy - bh / 2;
      const overJoin = inside(pointer.x, pointer.y, { x: bx, y: by, width: bw, height: bh });
      const whenLbl = meet.mins <= 0 ? t('header.nowWord') : `${meet.mins}m`;
      text(`${whenLbl} · ${meet.title}`, mid0, cy + 4, 11.5, '#f2f5ed', 700, 'left', bx - mid0 - 8);
      ctx.save(); ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, bh / 2); ctx.fillStyle = overJoin ? '#d9f7b3' : '#22e05a'; ctx.fill(); ctx.restore();
      text(t('header.join'), bx + bw / 2, cy + 4, 10.5, '#09150c', 700, 'center');
      hit.cJoin = joinBox = { x: bx, y: by, width: bw, height: bh, url: meet.url };
      return;
    }
    if (p) { icon('terminal'); line(smallStatus(p)); }
  };  updateHover = function (now) {
    if (['monitor', 'assistant'].includes(currentView)) {
      if (mode !== 'expanded') return;
      // Only stay open while you are really typing here (window focused), or while a reply is being sent.
      const typing = document.hasFocus() && root.contains(document.activeElement) && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName);
      if (typing || pending) { leaveStartedAt = null; return; }
      const over = pointer.known && inside(pointer.x, pointer.y, islandBounds);
      if (over) leaveStartedAt = null;
      else { leaveStartedAt ||= now; if (now - leaveStartedAt > (UI.MONITOR_LEAVE_DELAY || 900)) { small(); leaveStartedAt = null; } }
      return;
    }
    // Folded in with the collapse button, or a card closed: stay closed until the mouse has left the island once.
    // The island getting smaller under a mouse that rests does not count as leaving.
    if (holdClosed) {
      if (pointer.known && inside(pointer.x, pointer.y, islandBounds)) { hoverStartedAt = null; return; }
      if (!pointer.known || Math.hypot(pointer.x - holdClosed.x, pointer.y - holdClosed.y) > 3) holdClosed = null;
    }
    // Playback controls on the right side of the compact music bar NEVER trigger expanded hover; rest of bar triggers after delay
    if (mode === 'compact' && showsMusic() && pointer.known && inside(pointer.x, pointer.y, islandBounds)) {
      const pNow = top();
      const nzHover = window.__lumadockNotchZones?.();
      const privNow = window.__lumadockPrivacy?.();
      const privW = (privNow?.mic ? 10 : 0) + (privNow?.cam ? 10 : 0);
      if (nzHover?.active) {
        if (ctrlZoneBox && inside(pointer.x, pointer.y, ctrlZoneBox)) { hoverStartedAt = null; return; }
      } else {
        const rightEdge = islandBounds.x + islandBounds.width - (pNow ? 38 : 14) - privW - (privW ? 4 : 0);
        const topSafeCtrl = window.__lumadockNotch?.()?.insetTop || 0;
        const liveCtrlZone = { x: rightEdge - 78, y: topSafeCtrl, width: Math.max(92, (islandBounds.x + islandBounds.width) - (rightEdge - 78) + 6), height: Math.max(36, islandBounds.height - topSafeCtrl) + 4 };
        if (inside(pointer.x, pointer.y, liveCtrlZone) || (ctrlZoneBox && inside(pointer.x, pointer.y, ctrlZoneBox))) { hoverStartedAt = null; return; }
      }
    }
    // On compact interactive controls (tuck, mini playback zone, download open, meeting join) keep compact so user can click cleanly
    if (mode === 'compact' && pointer.known && [tuckBox, ctrlZoneBox, dlBox, joinBox].some(b => b && inside(pointer.x, pointer.y, b))) { hoverStartedAt = null; return; }
    const pa = top(); // (only when there are buttons to press; a plain question just opens on hover)
    if (mode === 'compact' && pa && (pa.permission || pa.ask || pa.plan) && pointer.known && inside(pointer.x, pointer.y, islandBounds)) { hoverStartedAt = null; return; }
    return oldHover(now);
  };
  const ringColour = used => used >= 85 ? '#ff3b3b' : used >= 60 ? '#ff9a1f' : '#22e05a'; // how full a usage limit is
  // Screen colour picker (the Picker app): copies the colour and remembers it for the Studio page.
  function pickColor() {
    const runPicker = api.eyedropperStart ? api.eyedropperStart('picker') : api.buddyPickColor?.();
    runPicker?.then(res => {
      if (res?.ok && res.hex) {
        lastPickedColour = res.hex;
        window.dispatchEvent(new CustomEvent('lumadock:badge', { detail: 'picker_pro' }));
        window.__lumadockFlash?.(t('home.copiedColor', { hex: res.hex }), 2500);
        window.__lumadockChime?.('pop');
      }
    }).catch(() => {});
  }
  window.__lumadockPickColor = pickColor;
  window.__lumadockLastColour = () => lastPickedColour;
  canvas.addEventListener('click', event => {
    // Answer from the compact island (Allow / Deny / View).
    if (mode === 'compact') {
      const p = top(), stop = () => { event.preventDefault(); event.stopImmediatePropagation(); };
      if (p && inside(event.clientX, event.clientY, hit.cAllow)) { stop(); hooks('aiMonitorHooksDecide', hit.cAllow.sessionId, 'allow', { requestId: hit.cAllow.requestId }); window.__lumadockHaptic?.('level'); sound('click'); return; }
      if (p && inside(event.clientX, event.clientY, hit.cDeny)) { stop(); hooks('aiMonitorHooksDecide', hit.cDeny.sessionId, 'deny', { requestId: hit.cDeny.requestId }); window.__lumadockHaptic?.('level'); sound('click'); return; }
      if (p && inside(event.clientX, event.clientY, hit.cOpen)) { stop(); window.__lumadockHaptic?.('level'); open(p.provider); return; }
    }
    // Click the small or medium island while the eyes show a colour: open that status.
    const onWing = window.__lumadockOverIsland ? window.__lumadockOverIsland(event.clientX, event.clientY) : inside(event.clientX, event.clientY, islandBounds);
    if (active() && mode !== 'expanded' && onWing) {
      event.preventDefault(); event.stopImmediatePropagation();
      const p = top();
      // Claude is done or wants you: go straight to the Claude Code window (the page only if that fails).
      if (p?.kind === 'hooks' && p.canJump && ['done', 'error'].includes(p.state) && !p.ask && !p.plan && !p.permission) { // a question opens the page, so you can read it
        api.aiMonitorHooksJump(p.sessionId).then(result => {
          if (!result?.ok) return open(p.provider);
          if (p.state !== 'question') api.aiMonitorHooksSeen?.().then(update).catch(() => {});
          sound('click');
        }).catch(() => open(p.provider));
        return;
      }
      open(p?.provider);
    }
  }, true);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && ['monitor', 'assistant'].includes(currentView)) { event.preventDefault(); event.stopImmediatePropagation(); small(); }
  }, true);
  api.onAiMonitorState(update); api.onAiMonitorOpen(({ provider }) => open(provider));
  api.aiMonitorGet().then(update).catch(failure => { error = failure.message; render(); });
  function position() {
    const show = ['monitor', 'assistant'].includes(currentView) && mode === 'expanded' && visual.width > 600 && visual.height > 245;
    const display = show ? 'block' : 'none'; if (root.style.display !== display) root.style.display = display;
    if (show) {
      (window.__lumadockPlaceOnStage || window.__lumadockPage.place)(root, contentRect());
    }
    requestAnimationFrame(position);
  }
  window.addEventListener('lumadock:prefs', () => { lastSignature = ''; render(); });
  window.__lumadockI18n?.onChange?.(() => { if (errorKey) error = t(errorKey); lastSignature = ''; render(); });
  window.__lumadockMonitor = Object.freeze({ open, small, state: () => state, refresh: () => { lastSignature = ''; update(state); } }); mountPage(); requestAnimationFrame(position);
})();
