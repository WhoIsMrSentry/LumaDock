'use strict';
// The parts of Studio, Mixer and Relay that work without their page being open: the action strip under the small
// island, the screen recorder, WebP conversion, news from the main process, and the little live pill.
// The pages themselves: src/ui/pages/{studio,mixer,relay}-page.js, their data: ld.data (tools-ui.js).
(function dockStudioUi() {
  const api = window.lumadock, ld = window.ld;
  if (!api?.contextGet || !ld?.data) return;
  /* global currentView, mode, setMode, setView, islandBounds, spotifyConnected, spotifyState */
  const { html, data } = ld, raw = html.raw;
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const flash = (text, ms = 1600) => window.__lumadockFlash?.(text, ms);
  const changed = what => ld.bus.emit('tools:data', { what });

  setTimeout(() => { data.refresh('context'); data.refresh('watchdog'); }, 1800);
  window.__lumadockContextState = () => data.context;

  // ---------------------------------------------------------------- the action strip: 8 seconds under the island
  const strip = document.createElement('div');
  strip.id = 'lumadock-strip'; strip.className = 'ld'; strip.style.display = 'none';
  document.body.appendChild(strip);
  const style = document.createElement('style');
  style.textContent = `
#lumadock-strip{position:fixed;z-index:85;align-items:center;gap:6px;padding:6px 7px 6px 12px;border-radius:var(--ld-radius-md);background:rgba(11,12,13,.96);box-shadow:var(--ld-shadow-3);font-size:var(--ld-fs-sm);animation:ld-page-in var(--ld-dur) var(--ld-ease-out)}
#lumadock-strip .strip-text{max-width:210px;margin-right:4px;font-weight:var(--ld-fw-semibold);color:var(--ld-text-strong)}`;
  document.head.appendChild(style);

  let timer = null, shown = null;
  function hideStrip() { clearTimeout(timer); timer = null; shown = null; strip.style.display = 'none'; }
  function showStrip(next, ms = 8000) {
    if (data.context.shield) return;
    shown = next; clearTimeout(timer); timer = setTimeout(hideStrip, ms);
    strip.innerHTML = html`${next.badge ? raw(html`<span class="ld-badge">${next.badge}</span>`) : ''}<span class="strip-text ld-ellipsis" title="${next.text}">${next.text}</span>${(next.buttons || []).map((b, i) => raw(html`<button type="button" class="ld-btn ld-btn--sm${b.pri ? ' ld-btn--primary' : ''}" data-do="${i}">${b.label}</button>`))}<button type="button" class="ld-btn ld-btn--sm ld-btn--icon ld-btn--ghost" data-close aria-label="${t('common.close')}"><ld-icon name="close"></ld-icon></button>`;
    follow();
  }
  /** Under the middle of the island, wherever it is now; away while the big island is open. */
  function follow() {
    if (!shown) return;
    const show = mode === 'expanded' ? 'none' : 'flex';
    if (strip.style.display !== show) strip.style.display = show;
    if (show === 'none') return;
    const w = strip.offsetWidth, left = `${Math.max(8, Math.min(innerWidth - w - 8, Math.round(islandBounds.x + islandBounds.width / 2 - w / 2)))}px`, top = `${islandBounds.height + 8}px`;
    if (strip.style.left !== left) strip.style.left = left;
    if (strip.style.top !== top) strip.style.top = top;
  }
  (function watch() { follow(); requestAnimationFrame(watch); })();
  strip.addEventListener('mouseenter', () => clearTimeout(timer));
  strip.addEventListener('mouseleave', () => { if (shown) timer = setTimeout(hideStrip, 4000); });
  strip.addEventListener('click', async e => {
    e.stopPropagation();
    if (e.target.closest('[data-close]')) { hideStrip(); return; }
    const b = e.target.closest('[data-do]'), act = shown?.buttons?.[Number(b?.dataset.do)]; if (!b || !act) return;
    hideStrip();
    try { await act.run?.(); } catch {}
  });
  window.__lumadockStripBounds = () => { if (strip.style.display === 'none') return null; const r = strip.getBoundingClientRect(); return r.width > 0 ? { x: r.left, y: r.top, width: r.width, height: r.height } : null; };

  // ---------------------------------------------------------------- handing something to another AI
  data.relay = { text: '', target: 'claudecode' };
  const relayWith = text => { data.relay.text = String(text || ''); setMode('expanded'); ld.tools.open('relay', 'relay'); ld.tools.page('relay')?.resetField(); };
  window.__lumadockOpenRelayWithText = relayWith;
  window.__lumadockStudioOpen = (view, tab) => ld.tools.open(view, tab);

  // ---------------------------------------------------------------- pictures to WebP (the canvas does what the main process can't)
  window.__lumadockConvertWebp = async file => {
    const r = await api.mediaConvert?.(file, 'webp');
    if (!r?.needsCanvasWebp) return r;
    const img = new Image(); img.src = r.dataUrl; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return api.mediaWriteWebp?.(r.filePath, c.toDataURL('image/webp', 0.84));
  };

  // ---------------------------------------------------------------- recording the screen
  let recorder = null, chunks = [], streams = [];
  const rec = data.recorder = {
    mic: false, source: '', startedAt: 0,
    get on() { return Boolean(recorder); },
    label: () => ld.toolLogic.clock(Date.now() - rec.startedAt),
    stop() { try { recorder?.stop(); } catch {} },
    /** Resolves to true once it is recording. */
    async start() {
      if (recorder) return true;
      const id = rec.source || (await api.screenSourceGet?.().catch(() => null))?.sourceId || ''; if (!id) return false;
      const end = () => { for (const s of streams) for (const track of s.getTracks()) track.stop(); streams = []; recorder = null; changed('recorder'); };
      try {
        const screen = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id } } });
        streams = [screen];
        if (rec.mic) { try { const mic = await navigator.mediaDevices.getUserMedia({ audio: true, video: false }); streams.push(mic); for (const track of mic.getAudioTracks()) screen.addTrack(track); } catch {} } // without a microphone: only the picture
        const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
        chunks = []; recorder = new MediaRecorder(screen, type ? { mimeType: type } : undefined);
        recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
        recorder.onstop = async () => {
          const blob = new Blob(chunks, { type: 'video/webm' }); chunks = []; end();
          const url = await new Promise(done => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsDataURL(blob); });
          const saved = await api.recordingSave?.(url.slice(url.indexOf(',') + 1)).catch(() => null);
          ld.live?.news.note({ id: 'recording', kind: saved?.ok ? 'file' : 'warn', title: t(saved?.ok ? 'toolPages.studio.recSaved' : 'toolPages.studio.recFailed'), sub: String(saved?.path || '').split(/[\\/]/).pop(), icon: saved?.ok ? 'record' : 'alert', tint: saved?.ok ? '#22e05a' : '#ff6b6b', feel: saved?.ok ? 'happy' : 'sad', open: () => ld.tools.open('studio') });
        };
        screen.getVideoTracks()[0].onended = () => rec.stop(); // the recorded window was closed
        recorder.start(500); rec.startedAt = Date.now();
        window.__lumadockBuddyBurst?.('focus', 'REC', 3000, '#ff3b3b'); changed('recorder');
        return true;
      } catch { end(); return false; }
    }
  };

  // ---------------------------------------------------------------- news from the main process
  api.onContext?.(s => { if (s) data.set('context', s); });
  api.onToast?.(d => { if (d?.text) { flash(d.text, 2600); window.__lumadockBuddyBurst?.('happy', '', 2600); } });
  api.onPins?.(d => { data.pins = Number(d?.count) || 0; changed('pins'); });
  data.pins = 0;
  api.onWatchdog?.(st => {
    if (!st) return;
    data.set('watchdog', { ...data.watchdog, state: st });
    if (st.running) { window.__lumadockBuddyBurst?.('focus', st.name, 5000, '#ffd166'); return; }
    const ask = !st.ok && st.errorTail ? { label: t('studio.askAi'), primary: true, run: () => relayWith(st.errorTail) } : null, open = () => ld.tools.open('relay', 'scripts');
    const said = ld.live?.news.note({ id: 'command', kind: st.ok ? 'done' : 'error', title: t(st.ok ? 'toolPages.relay.passed' : 'toolPages.relay.failedRun', { name: st.name }), sub: `${((st.durationMs || 0) / 1000).toFixed(1)} s`,
      icon: st.ok ? 'done' : 'alert', tint: st.ok ? '#22e05a' : '#ff6b6b', feel: st.ok ? 'happy' : 'sad', open, actions: ask ? [ask] : [] });
    if (!said) showStrip({
      badge: t(st.ok ? 'toolPages.relay.ok' : 'toolPages.relay.bad'), text: `${st.name} · ${((st.durationMs || 0) / 1000).toFixed(1)} s`,
      buttons: [...(!st.ok && st.errorTail ? [{ label: t('studio.askAi'), pri: true, run: () => relayWith(st.errorTail) }] : []), { label: t('common.open'), run: () => { setMode('expanded'); ld.tools.open('relay', 'scripts'); } }]
    });
  });
  api.onFlowAlert?.(d => {
    window.__lumadockFeel?.('angry', 2600);
    if (!ld.live?.news.note({ id: 'flow', kind: 'warn', title: t('studio.flowWarnTitle'), sub: t('studio.flowWarnBody', { app: d?.title || d?.process || '' }), icon: 'focus', tint: '#ff8a8a', open: () => ld.tools.open('focus') })) showStrip({ badge: t('focus.title'), text: t('studio.flowWarnBody', { app: d?.process || '' }), buttons: [{ label: t('common.open'), pri: true, run: () => { setMode('expanded'); ld.tools.open('focus'); } }] });
  });
  api.onSnipAi?.(d => { if (d?.text) relayWith(d.text); });

  // ---------------------------------------------------------------- what you copied: quick things to do with it
  const copied = async text => { const r = await api.copyText?.(text); if (r?.ok) flash(t('common.copiedCheck')); };
  const CLIP = {
    'kill-port': m => ({ label: t('studio.actInspectPort', { port: m.port }), pri: true, run: () => { setMode('expanded'); ld.tools.open('ports', 'ports'); } }),
    'copy-decoded': m => ({ label: t('studio.actCopyDecoded'), pri: true, run: () => copied(m.pretty || m.decoded) }),
    'copy-pretty': m => ({ label: t('studio.actFormatJson'), pri: true, run: () => copied(m.pretty) }),
    'copy-ts': m => ({ label: t('studio.actCopyTs'), run: () => copied(m.tsInterface) }),
    'copy-compact': m => ({ label: t('studio.actMinifyJson'), run: () => copied(m.compact) }),
    'copy-date': m => ({ label: t('studio.actCopyDate'), pri: true, run: () => copied(m.local || m.iso) }),
    'save-color': m => ({ label: t('studio.actSaveColor'), pri: true, run: async () => { await api.colorsAdd?.(m.hex, m.rgb); data.refresh('colors'); flash(m.hex); } }),
    'copy-tailwind': m => ({ label: m.tailwind || 'Tailwind', run: () => copied(m.tailwind) }),
    'copy-rgb': m => ({ label: 'RGB', run: () => copied(m.rgb) }),
    'copy-clean': m => ({ label: t('studio.actCopyClean'), pri: true, run: () => copied(m.clean) }),
    'open-url': m => ({ label: t('common.open'), pri: true, run: () => api.openExternalUrl?.(m.url) }),
    'make-qr': m => ({ label: t('studio.actMakeQr'), run: () => { setMode('expanded'); window.__lumadockTools?.open('clips', 'qr', m.url); } }),
    'ask-ai': (m, text) => ({ label: t('studio.askAi'), run: () => relayWith(text) })
  };
  api.onActionStrip?.(e => {
    const a = e?.kind === 'clip' ? e.analysis : null; if (!a) return;
    window.__lumadockBuddyBurst?.('curious', '', 3000);
    showStrip({ badge: a.badge, text: a.preview, buttons: (a.actions || []).slice(0, 3).map(id => CLIP[id]?.(a.meta || {}, e.rawText || a.preview)).filter(Boolean) });
  });
  /** Files that just landed on the shelf. */
  window.__lumadockOnNotchDrop = paths => {
    if (!Array.isArray(paths) || !paths.length) return;
    const picture = /\.(?:png|jpe?g|webp|bmp)$/i.test(paths[0]), name = paths.length > 1 ? t('trayApp.processingFiles', { count: paths.length }).replace(/…$/, '') : paths[0].split(/[\\/]/).pop();
    window.__lumadockBuddyBurst?.('surprised', '', 3000);
    showStrip({ badge: name.slice(0, 16), text: t('studio.dropReady'), buttons: [
      ...(picture ? [{ label: 'WebP', pri: true, run: () => window.__lumadockConvertWebp(paths[0]) }, { label: t('studio.actCompress'), run: () => api.mediaConvert?.(paths[0], 'compress') }, { label: t('studio.actStripExif'), run: () => api.mediaConvert?.(paths[0], 'strip') }] : []),
      { label: 'ZIP', pri: !picture, run: () => api.mediaZip?.(paths) },
      { label: 'QR', run: async () => { await api.lanShareStart?.(paths); setMode('expanded'); setView('tray'); } }] });
  };

  // ---------------------------------------------------------------- the live pill next to the small island
  window.__lumadockSplitPill = () => {
    const c = data.context;
    if (recorder) return { label: `REC ${rec.label()}`, color: '#ff5f56', view: 'studio' };
    if (c.shield) return { label: t('studio.shieldShort'), color: '#ff9a9e', view: 'studio' };
    if (data.watchdog.state?.running) return { label: String(data.watchdog.state.name || '').slice(0, 14), color: '#ffd166', view: 'relay' };
    const other = ld.live?.other(); if (other) return other; // the second activity: a click brings it into the island
    if (c.ducked) return { label: t('studio.duckShort'), color: '#7fd8ff', view: 'mixer' };
    if (c.caffeine) return { label: t('toolPages.studio.awakeShort'), color: '#c6e994', view: 'studio' };
    return null;
  };
})();
