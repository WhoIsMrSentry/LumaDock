'use strict';
// The Shelf section's data and actions: files, clipboard history, note, to-dos and prompt templates.
// The page is src/ui/pages/shelf-page.js; catching files on the island is src/ui/shelf-drop-ui.js.
(function shelf() {
  const api = window.lumadock;
  if (!api?.trayGet) return;
  /* global setView, setMode, canvas, mode, currentView, inside, hit */
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const badge = id => window.dispatchEvent(new CustomEvent('lumadock:badge', { detail: id }));
  const flash = (text, ms = 1600) => window.__lumadockFlash?.(text, ms);
  const isImage = p => /\.(?:png|jpe?g|webp|bmp)$/i.test(p);
  const S = {
    files: [], keepHours: 24, share: null,              // share: files offered to a phone on this Wi-Fi
    folders: [], moving: false, tip: '',                // folders you put files into, and whether that moves or copies them
    clips: [], vault: { pinned: [], prompts: [], todos: [] }, note: null,
    ocr: { text: '', busy: 0 }, qr: { text: '', image: '' },
    isImage, picked: new Set(), notice: null, outgoing: false, version: 0
  };
  window.__lumadockShelf = S;
  window.__lumadockTrayCount = () => S.files.length;
  const changed = () => { S.version++; S.onChange?.(); };

  /** A line in the page's action bar for a few seconds. undo: 'undo' or 'put-undo' (what the Undo button does); actions: [[act, label]]. */
  let noticeTimer = null;
  S.say = (text, { bad = false, undo = '', actions = [], ms = 5000 } = {}) => {
    S.notice = text ? { text, bad, undo, actions } : null; clearTimeout(noticeTimer);
    if (text) noticeTimer = setTimeout(() => { S.notice = null; changed(); }, ms);
    changed();
  };
  /** Runs an API call; a failure becomes a notice. Returns the answer, or null when it failed. */
  async function call(promise) {
    let r = null;
    try { r = await promise; } catch (error) { r = { ok: false, error: error?.message }; }
    if (r?.ok) return r;
    S.say(r?.error || t('common.error'), { bad: true });
    return null;
  }

  // ---- files ----
  function take(r) {
    if (!Array.isArray(r?.files)) return;
    S.files = r.files; S.keepHours = r.keepHours ?? S.keepHours;
    S.folders = r.folders || S.folders; S.moving = r.moving ?? S.moving; S.tip = r.tip ?? S.tip;
    const there = new Set(S.files.map(f => f.path));
    for (const p of S.picked) if (!there.has(p)) S.picked.delete(p);
    changed();
  }
  S.load = async () => {
    const [r, s] = await Promise.all([call(api.trayGet()), api.lanShareStatus?.().catch(() => null)]);
    S.share = s?.ok && s.share?.active ? s.share : null; take(r); changed();
  };
  window.__lumadockTrayReload = S.load;
  api.onTray?.(take);
  /** Puts files on the shelf and picks them, so the actions apply to what just arrived. */
  S.add = async paths => {
    const r = await call(api.trayAdd(paths)); if (!r) return [];
    S.picked = new Set(r.added || []); take(r); badge('tray:' + S.files.length);
    return r.added || [];
  };
  S.pickFiles = async () => { const r = await call(api.trayPickFiles()); if (!r || r.cancelled) return; S.picked = new Set(r.added || []); take(r); window.__lumadockCheer?.(); badge('tray:' + S.files.length); };
  S.remove = async paths => { const r = await call(api.trayRemove(paths)); if (r) { take(r); if (r.removed) S.say(t('shelfPage.removed', { count: r.removed }), { undo: 'undo', ms: 7000 }); } };
  S.undo = async () => { take(await call(api.trayUndo())); S.say(''); };
  S.pin = async (paths, on) => take(await call(api.trayPin(paths, on)));
  S.nextKeep = async () => { const steps = [24, 168, 0]; take(await call(api.trayKeep(steps[(steps.indexOf(S.keepHours) + 1) % steps.length]))); };
  S.open = path => call(api.trayOpen(path));
  S.reveal = path => call(api.trayReveal(path));
  S.copyPath = async paths => { if (await call(api.trayCopyPath(paths))) S.say(t('shelfPage.pathCopied')); };
  /** Into a folder: one of yours, or (without one) a folder you choose now. move: true or false, otherwise as you set it. */
  S.put = async (paths, { folder = '', move, passing = false } = {}) => {
    S.say(t('shelfPage.working'), { ms: 60000 });
    const r = await call(api.trayPut(paths, { folder, move, passing })); if (!r) return;
    take(r); if (r.cancelled) { S.say(''); return; }
    const { put } = r, said = [t(put.move ? 'shelfPage.movedTo' : 'shelfPage.copiedTo', { count: put.count, folder: put.folder })];
    if (put.kept) said.push(t('shelfPage.keptOriginal'));
    if (put.failed.length) said.push(t('shelfPage.putFailed', { names: put.failed.join(', ') }));
    S.say(said.join(' '), { bad: put.failed.length > 0, undo: put.canUndo ? 'put-undo' : '', ms: 8000 });
  };
  S.putUndo = async () => { const r = await call(api.trayPutUndo()); if (r) { take(r); S.say(r.back ? t('shelfPage.movedBack', { count: r.back }) : t('shelfPage.notBack'), { bad: !r.back }); } };
  S.forgetFolder = async folder => take(await call(api.trayFolderForget(folder)));
  S.setMoving = async on => take(await call(api.trayMoving(on)));
  /** Once, after the first files: where to turn off the box Windows itself opens over the island. */
  S.showTip = async () => { if (!S.tip) return; S.tip = ''; await api.trayTip(false); S.say(t('shelfPage.windowsTray'), { ms: 20000, actions: [['tip-open', t('shelfPage.openSetting')], ['tip-ok', t('shelfPage.okay')]] }); };
  S.zip = async paths => { S.say(t('shelfPage.working'), { ms: 60000 }); const r = await call(api.mediaZip(paths)); if (r) { S.say(t('shelfPage.zipDone', { name: r.outPath.split(/[\\/]/).pop() })); S.picked = new Set([r.outPath]); changed(); } };
  /**
   * Draws a picture anew. how: 'webp' | 'png' | 'small' (a light JPG) | 'clean' (the same, without place and camera) |
   * '1920' | '1280' | '640' (longest side) | 'half'. A new file next to the original, and on the shelf.
   */
  async function redraw(file, how) {
    const read = await api.mediaRead(file); if (!read?.ok) return read;
    let picture; try { picture = await createImageBitmap(new Blob([read.bytes])); } catch { return { ok: false, error: t('shelfPage.badImage', { name: file.split(/[\\/]/).pop() }) }; }
    const longest = Math.max(picture.width, picture.height), limit = how === 'half' ? longest / 2 : how === 'small' ? 1920 : Number(how) || longest, k = Math.min(1, limit / longest);
    if (Number(how) && k === 1) { picture.close(); return { ok: true, same: true }; } // it is smaller already
    const own = /\.jpe?g$/i.test(file) ? 'jpg' : /\.webp$/i.test(file) ? 'webp' : 'png', format = how === 'webp' || how === 'png' ? how : how === 'small' ? 'jpg' : own;
    const sheet = new OffscreenCanvas(Math.max(1, Math.round(picture.width * k)), Math.max(1, Math.round(picture.height * k))), pen = sheet.getContext('2d');
    if (format === 'jpg') { pen.fillStyle = '#fff'; pen.fillRect(0, 0, sheet.width, sheet.height); } // a JPG has no see-through parts
    pen.imageSmoothingQuality = 'high'; pen.drawImage(picture, 0, 0, sheet.width, sheet.height); picture.close();
    const blob = await sheet.convertToBlob({ type: { jpg: 'image/jpeg', webp: 'image/webp', png: 'image/png' }[format], quality: how === 'small' ? 0.82 : how === 'webp' ? 0.84 : 0.92 });
    const tag = Number(how) ? how + 'px' : { half: 'half', small: 'small', clean: 'clean' }[how] || '';
    return api.mediaSave(file, { bytes: new Uint8Array(await blob.arrayBuffer()), format, tag });
  }
  S.convert = async (paths, how) => {
    S.say(t('shelfPage.working'), { ms: 60000 }); const made = []; let same = 0;
    for (const p of paths.filter(isImage)) { const r = await call(redraw(p, how)); if (!r) return; if (r.same) same++; else made.push(r.outPath); }
    if (made.length) S.picked = new Set(made);
    S.say(made.length ? t('shelfPage.converted', { count: made.length }) : same ? t('shelfPage.smallAlready') : '');
  };
  S.toPhone = async paths => { const r = await call(api.lanShareStart(paths)); if (r) { S.share = r.share; changed(); } };
  S.stopShare = async () => { await call(api.lanShareStop()); S.share = null; changed(); };
  /** Files for an AI agent: their paths wait in its reply box. You write the question and send it yourself. */
  S.askAi = async paths => {
    if (window.__lumadockAskAbout?.(paths.map(p => (/\s/.test(p) ? `"${p}"` : p)).join('\n') + '\n')) return;
    if (await call(api.trayCopyPath(paths))) S.say(t('shelfPage.pathsForAi'), { ms: 7000 });
  };
  // While files are dragged OUT of the shelf the island must not offer to catch them again.
  S.dragOut = paths => { S.outgoing = true; api.trayDrag(paths); };
  api.onTrayDragEnd?.(() => { S.outgoing = false; });
  window.addEventListener('mousemove', e => { if (!e.buttons) S.outgoing = false; }, { passive: true });

  // ---- clipboard history ----
  const takeClips = r => { if (Array.isArray(r?.clips)) { S.clips = r.clips; readQrCodes(); changed(); } };
  const takeVault = r => { if (r?.vault) { S.vault = r.vault; changed(); } };
  S.loadVault = async () => takeVault(await api.vaultGet?.().catch(() => null));
  S.loadClips = async () => { takeClips(await api.clipsGet().catch(() => null)); await S.loadVault(); };
  api.onClips?.(takeClips);
  S.copyClip = async id => { const r = await call(api.clipsCopy(id)); if (r) takeClips(r); return Boolean(r); };
  S.removeClip = async id => takeClips(await call(api.clipsRemove(id)));
  S.clearClips = async () => takeClips(await call(api.clipsClear()));
  S.pinClip = async id => takeVault(await call(api.clipsPin(id)));
  S.unpin = async id => takeVault(await call(api.vaultPin('x', id)));
  S.copyText = async text => { await api.copyText?.(text); };
  // QR codes in copied pictures are read here, on this computer.
  let detector = null; const looked = new Set();
  try { if (typeof window.BarcodeDetector === 'function') detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch {}
  async function readQrCodes() {
    if (!detector) return;
    for (const c of S.clips) {
      if (c.kind !== 'image' || c.qrText || !c.thumbUrl || looked.has(c.id)) continue;
      looked.add(c.id);
      try { const img = new Image(); img.src = c.thumbUrl; await img.decode(); const value = (await detector.detect(img))?.[0]?.rawValue; if (value) takeClips(await api.clipsSetQr(c.id, value)); } catch {}
    }
  }
  S.makeQr = async text => { S.qr.text = String(text || ''); const r = S.qr.text.trim() ? await call(api.qrGenerate(S.qr.text.trim())) : null; S.qr.image = r?.dataUrl || ''; changed(); };
  S.isLogin = text => /^otpauth(?:-migration)?:\/\//i.test(text || ''); // a QR code of a two-step login
  S.addLogin = async uri => {
    const r = await call(api.totpAdd({ uri })); if (!r) return;
    flash(r.format === 'migration' ? t('snip.qrAddedMigration', { added: r.added ?? 0, skipped: r.skippedDuplicates ?? 0 }) : t('snip.qrAdded'), 2600);
    setView('vault');
  };
  // ---- text in pictures ----
  const readDone = text => { S.ocr.text = text || ''; if (text) badge('snip_ocr'); changed(); };
  S.readClip = async id => { S.ocr.busy = id; changed(); const r = await call(api.clipsOcr(id, true)); S.ocr.busy = 0; if (r) { takeClips(r); S.ocr.text = r.text || ''; flash(r.text ? t('toolsPage.ocrCopied') : t('toolsPage.ocrEmpty'), 2000); } changed(); };
  S.readPicture = async file => { // one on the shelf
    S.say(t('shelfPage.working'), { ms: 30000 }); const r = await call(api.trayOcr(file)); if (!r) return;
    S.say(r.text ? '' : t('toolsPage.ocrEmpty')); if (!r.text) return;
    readDone(r.text); flash(t('toolsPage.ocrCopied'), 2000); S.show('clips', 'ocr');
  };
  S.readFile = async () => { const r = await call(api.ocrFilePick()); if (r && !r.cancelled) readDone(r.text); };
  S.readScreen = () => { setMode('rest'); setTimeout(() => api.snipStart?.({ autoAction: 'ocr' }), 90); };
  api.onOcrResult?.(r => { if (!r) return; readDone(r.text); if (r.text) flash(t('toolsPage.ocrCopied'), 2200); S.show('clips', 'ocr'); });

  // ---- note, to-dos, templates ----
  let noteTimer = null;
  api.noteGet().then(r => { S.note = r?.ok ? r.text : ''; changed(); }).catch(() => { S.note = ''; });
  const saveNote = () => { clearTimeout(noteTimer); noteTimer = null; return api.noteSet(S.note || '').catch(() => {}); };
  S.setNote = text => { S.note = text; clearTimeout(noteTimer); noteTimer = setTimeout(saveNote, 400); };
  S.flushNote = () => { if (noteTimer) saveNote(); };
  window.addEventListener('pagehide', S.flushNote);
  S.sticky = async text => { await call(api.stickyNoteCreate({ text: String(text || '').slice(0, 6000) })); };
  S.addTodo = async text => takeVault(await call(api.vaultTodoAdd(text)));
  S.toggleTodo = async id => takeVault(await call(api.vaultTodoToggle(id)));
  S.removeTodo = async id => takeVault(await call(api.vaultTodoDel(id)));
  S.savePrompt = async prompt => { const r = await call(api.vaultPromptSave(prompt)); takeVault(r); return Boolean(r); };
  S.removePrompt = async id => takeVault(await call(api.vaultPromptDel(id)));
  S.sendPrompt = text => call(api.aiRelaySend('claudecode', text));

  // ---- opening it from elsewhere (shortcuts, the command palette, the clipboard strip) ----
  S.tabs = { clips: 'recent', note: 'note' };
  S.show = (view, tab) => { if (tab && view in S.tabs) S.tabs[view] = tab; setMode('expanded'); setView(view); S.loadVault(); changed(); };
  window.__lumadockTools = { open: (view, tab, qrText) => { S.show(view, tab); if (tab === 'qr' && qrText) S.makeQr(qrText); } };
  api.onShortcut?.((view, again) => {
    // The page is open already. Once more: the keyboard goes there; and once more: away again.
    if (again && mode === 'expanded' && (view === 'claude' ? ['monitor', 'assistant'].includes(currentView) : currentView === view)) {
      if (document.hasFocus()) { currentView = 'home'; setMode('rest'); } else window.ld.keys.enter();
      return;
    }
    window.__lumadockKeepOpen?.(6000); // your mouse is somewhere else: time to read it
    if (view === 'claude') { window.__lumadockMonitor?.open('claudecode'); return; }
    setMode('expanded'); setView(view);
  });
  S.load(); S.loadVault();
})();
