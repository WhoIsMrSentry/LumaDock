'use strict';
// The Shelf section: files you want at hand, what you copied, and your notes, as three tabs of one page
// (views 'tray', 'clips' and 'note'). Data and actions: window.__lumadockShelf (shelf-ui.js).
(function shelfPage() {
  const ld = window.ld, S = window.__lumadockShelf;
  if (!ld?.pages || !S) return;
  /* global setView, currentView, projectInputFocused:writable, sendInteractive */
  const { html } = ld, raw = html.raw;
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const p$ = (key, params) => t('shelfPage.' + key, params);
  const VIEWS = ['tray', 'clips', 'note'];
  const size = n => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);
  const span = ms => { const f = new Intl.RelativeTimeFormat(window.__lumadockLocale?.() || 'en', { numeric: 'auto', style: 'short' }), m = Math.round(ms / 60000), a = Math.abs(m); return a < 60 ? f.format(m, 'minute') : a < 1440 ? f.format(Math.round(m / 60), 'hour') : f.format(Math.round(m / 1440), 'day'); };
  const btn = (act, icon, label, { text = false, id = '', on, cls = '', off = false } = {}) => raw(html`<button type="button" class="ld-btn ld-btn--sm ${text ? '' : 'ld-btn--icon'} ${cls || 'ld-btn--ghost'}${on ? ' is-on' : ''}" data-act="${act}" data-id="${id}" ${off ? raw('disabled') : ''} ${on === undefined ? '' : raw(`aria-pressed="${on}"`)} title="${label}" aria-label="${label}"><ld-icon name="${icon}"></ld-icon>${text ? raw(html`<span class="ld-ellipsis">${label}</span>`) : ''}</button>`);

  let el = null, copied = '', menu = ''; // menu: what the action bar shows instead: 'image' | 'size' | 'folder'
  const last = new Map();
  function patch(name, markup) {
    if (last.get(name) === markup || !el[name]) return false;
    last.set(name, markup);
    const scroller = el[name].querySelector('[data-scroll]'), top = scroller?.scrollTop || 0, focus = el[name].contains(document.activeElement) ? document.activeElement.dataset : null;
    el[name].innerHTML = markup;
    const again = el[name].querySelector('[data-scroll]'); if (again && top) again.scrollTop = top;
    // Working with the keyboard: the same button (or file) keeps the focus when its list is drawn again.
    if (focus) [...el[name].querySelectorAll('button,[tabindex]')].find(n => n.dataset.act === focus.act && n.dataset.id === focus.id && n.dataset.path === focus.path)?.focus({ preventScroll: true });
    return true;
  }

  // ---------------------------------------------------------------- files
  const picked = () => S.files.filter(f => S.picked.has(f.path)).map(f => f.path);
  function files() {
    if (S.share) return html`<div class="sh-share"><img src="${S.share.qrDataUrl}" alt="QR"><div><h3>${t('trayApp.qrTitle')}</h3><p class="ld-muted">${t('trayApp.qrSub', { count: S.share.files?.length || 0 })}</p><p class="ld-muted">${p$('shareTime')}</p><div class="ld-inline"><button type="button" class="ld-btn" data-act="share-copy"><ld-icon name="copy"></ld-icon>${t('trayApp.qrCopyUrl')}</button><button type="button" class="ld-btn ld-btn--danger" data-act="share-stop">${t('trayApp.qrStop')}</button></div></div></div>`;
    if (!S.files.length) return html`<div class="sh-empty"><h3>${p$('emptyTitle')}</h3><p class="ld-muted">${p$('emptyText')}</p><button type="button" class="ld-btn ld-btn--primary" data-act="pick"><ld-icon name="plus"></ld-icon>${t('trayApp.pickFilesBtn')}</button></div>`;
    return html`<div class="sh-files${S.files.length > 6 ? '' : ' is-few'}" data-scroll role="listbox" aria-multiselectable="true" aria-label="${p$('files')}">${S.files.map(f => {
      const on = S.picked.has(f.path), when = f.pinned ? p$('stays') : f.leavesAt ? p$('leaves', { when: span(f.leavesAt - Date.now()) }) : '';
      return raw(html`<div class="sh-file${on ? ' is-on' : ''}${f.missing ? ' is-missing' : ''}" role="option" aria-selected="${on}" tabindex="0" draggable="${!f.missing}" data-path="${f.path}" title="${[f.path, when].filter(Boolean).join('\n')}">
        <span class="sh-look">${f.preview ? raw(html`<img class="is-preview" src="${f.preview}" alt="">`) : f.icon ? raw(html`<img src="${f.icon}" alt="">`) : raw(html`<ld-icon name="${f.missing ? 'close' : f.folder ? 'folder' : 'file'}" size="26"></ld-icon>`)}</span>
        <b class="ld-ellipsis">${f.name}</b><small class="ld-ellipsis">${f.missing ? p$('missing') : f.folder ? p$('folder') : size(f.size)}</small>
        ${f.pinned ? raw('<ld-icon class="sh-pin" name="pin" size="12"></ld-icon>') : ''}<ld-icon class="sh-check" name="check" size="12"></ld-icon>
        <button type="button" class="sh-x" data-act="remove-one" data-id="${f.path}" tabindex="-1" aria-label="${t('trayApp.removeLabel', { name: f.name })}" title="${p$('remove')}"><ld-icon name="close" size="11"></ld-icon></button></div>`);
    })}</div>`;
  }
  function bar() {
    if (currentView !== 'tray' || S.share || (!S.files.length && !S.notice)) return '';
    const list = picked(), n = S.notice;
    const note = n ? raw(html`<span class="sh-note${n.bad ? ' is-bad' : ''}" title="${n.text}">${n.text}</span>${n.undo ? btn(n.undo, 'undo', p$('undo'), { text: true, cls: ' ' }) : ''}${n.actions.map(([act, label]) => btn(act, act === 'tip-ok' ? 'check' : 'settings', label, { text: true, cls: ' ' }))}`) : '';
    if (n?.actions.length) return html`${note}`;
    if (!list.length) return n?.undo || !S.files.length ? html`${note}` : html`${note || raw(html`<span class="sh-note">${p$('hint')}</span>`)}${btn('all', 'check', p$('selectAll'), { text: true })}${btn('keep', 'timer', p$('keep.' + S.keepHours), { text: true })}`;
    const pick = (act, icon, label, id = '') => btn(act, icon, label, { text: true, cls: ' ', id });
    if (menu === 'folder') return html`${btn('menu', 'back', t('common.back'))}<ld-segmented value="${S.moving ? 'move' : 'copy'}" data-pick="moving"><button type="button" value="copy">${p$('copy')}</button><button type="button" value="move">${p$('move')}</button></ld-segmented><span class="sh-dirs">${S.folders.map(f => raw(html`<span class="sh-dir">${btn('put', 'folder', f.missing ? `${f.name}: ${p$('folderGone')}` : f.name, { text: true, cls: ' ', id: f.path, off: f.missing })}<button type="button" class="sh-dir__x" data-act="forget" data-id="${f.path}" title="${p$('forgetFolder')}" aria-label="${p$('forgetFolder')}: ${f.name}"><ld-icon name="close" size="10"></ld-icon></button></span>`))}${pick('put', 'plus', p$(S.folders.length ? 'other' : 'chooseFolder'))}</span>`;
    const one = list.length === 1, images = list.filter(S.isImage), pinned = S.files.filter(f => S.picked.has(f.path)).every(f => f.pinned);
    if (menu === 'size' && images.length) return html`${btn('menu', 'back', t('common.back'), { id: 'image' })}<span class="sh-note">${p$('sizeHint')}</span>${['1920', '1280', '640'].map(px => pick('redraw', 'image', px + ' px', px))}${pick('redraw', 'image', p$('half'), 'half')}`;
    if (menu === 'image' && images.length) return html`${btn('menu', 'back', t('common.back'))}<span class="sh-note">${p$('imageHint')}</span>${pick('redraw', 'image', 'WebP', 'webp')}${pick('redraw', 'image', 'PNG', 'png')}${pick('redraw', 'image', p$('smaller'), 'small')}${pick('menu', 'expand', p$('size'), 'size')}${pick('redraw', 'eye', p$('strip'), 'clean')}${one ? pick('read-picture', 'scanText', p$('readText')) : ''}`;
    return html`${btn('none', 'close', p$('selectNone'))}${note || raw(html`<b class="sh-count">${p$('selected', { count: list.length })}</b><span class="ld-grow"></span>`)}
      ${one ? btn('open', 'external', p$('open')) : ''}${one ? btn('reveal', 'folder', p$('reveal')) : ''}${btn('copy-path', 'link', p$('copyPath'))}${btn('pin', 'pin', p$(pinned ? 'unpin' : 'pin'), { on: pinned })}${images.length ? btn('menu', 'image', p$('imageTools'), { id: 'image' }) : ''}${btn('ai', 'bot', p$('toAi'))}${btn('remove', 'trash', p$('remove'))}
      <span class="sh-line"></span>${btn('zip', 'archive', 'ZIP', { text: true, cls: ' ' })}${btn('phone', 'phone', p$('phone'), { text: true, cls: ' ' })}${btn('menu', 'folder', p$('toFolder'), { text: true, cls: ' ', id: 'folder' })}`;
  }

  // ---------------------------------------------------------------- clipboard
  const nothing = (icon, title, text) => html`<ld-empty icon="${icon}" heading="${title}" text="${text}"></ld-empty>`;
  function clips() {
    const tab = S.tabs.clips;
    if (tab === 'recent') {
      if (!S.clips.length) return nothing('clips', t('toolsPage.clipboardEmptyTitle'), t('toolsPage.clipboardEmptySub'));
      const pinned = new Set(S.vault.pinned.map(x => x.id));
      return html`<div class="sh-clips" data-scroll>${S.clips.map(c => raw(html`<article class="sh-clip${copied === 'c' + c.id ? ' is-copied' : ''}${c.kind === 'image' ? ' is-image' : ''}">
        <button type="button" class="sh-clip__main" data-act="clip" data-id="${c.id}" aria-label="${p$('copyAgain')}">${c.kind === 'image' ? raw(html`<img src="${c.thumbUrl}" alt="">`) : raw(html`<span>${c.text}</span>`)}</button>
        <footer><small>${copied === 'c' + c.id ? t('common.copiedCheck') : [c.kind === 'image' ? c.text : c.badge, c.at ? span(c.at - Date.now()) : ''].filter(Boolean).join(' · ')}</small>
        ${c.kind === 'image' ? btn('ocr', S.ocr.busy === c.id ? 'refresh' : 'scanText', t('toolsPage.ocrBtn'), { id: c.id, off: Boolean(S.ocr.busy) }) : btn('clip-pin', 'pin', p$(pinned.has(c.pinId) ? 'unpin' : 'pin'), { id: c.id, on: pinned.has(c.pinId) })}${c.qrText ? btn('clip-qr', 'qr', c.qrText.slice(0, 120), { id: c.id }) : ''}${btn('clip-x', 'close', p$('remove'), { id: c.id })}</footer></article>`))}</div>`;
    }
    if (tab === 'pinned') {
      if (!S.vault.pinned.length) return nothing('pin', p$('noPins'), p$('noPinsText'));
      return html`<div class="sh-clips" data-scroll>${S.vault.pinned.map(x => raw(html`<article class="sh-clip${copied === 'v' + x.id ? ' is-copied' : ''}"><button type="button" class="sh-clip__main" data-act="pinned" data-id="${x.id}" aria-label="${p$('copyAgain')}"><span>${x.text.slice(0, 400)}</span></button><footer><small>${copied === 'v' + x.id ? t('common.copiedCheck') : x.badge || ''}</small>${btn('unpin', 'pin', p$('unpin'), { id: x.id, on: true })}</footer></article>`))}</div>`;
    }
    if (tab === 'qr') {
      const found = S.clips.filter(c => c.qrText);
      return html`<div class="sh-qr"><div class="sh-qr__img">${S.qr.image ? raw(html`<img src="${S.qr.image}" alt="QR">`) : raw('<ld-icon name="qr" size="54"></ld-icon>')}</div><div class="sh-qr__side">${S.qr.image ? raw(html`<p class="ld-muted">${p$('qrReady')}</p>`) : raw(html`<p class="ld-muted">${p$('qrText')}</p>`)}
        ${found.map(c => raw(html`<div class="ld-inline"><span class="ld-ellipsis ld-grow">${c.qrText}</span>${btn('clip-qr', S.isLogin(c.qrText) ? 'lock' : /^https?:/i.test(c.qrText) ? 'external' : 'copy', S.isLogin(c.qrText) ? p$('addLogin') : p$('useQr'), { id: c.id })}</div>`))}</div></div>`;
    }
    return html`<div class="sh-ocr" data-scroll>${S.ocr.text ? raw(html`<pre>${S.ocr.text}</pre>`) : raw(nothing('scanText', p$('ocrTitle'), p$('ocrText')))}</div>`;
  }

  // ---------------------------------------------------------------- notes
  function notes() {
    if (S.tabs.note === 'todo') {
      if (!S.vault.todos.length) return nothing('check', p$('noTodos'), p$('noTodosText'));
      return html`<div class="sh-todos" data-scroll>${S.vault.todos.map(x => raw(html`<div class="sh-todo${x.done ? ' is-done' : ''}"><button type="button" class="sh-box" role="checkbox" aria-checked="${Boolean(x.done)}" data-act="todo" data-id="${x.id}" aria-label="${x.text}"><ld-icon name="check" size="12"></ld-icon></button><span class="ld-grow">${x.text}</span>${btn('todo-x', 'close', p$('remove'), { id: x.id })}</div>`))}</div>`;
    }
    if (S.tabs.note === 'prompts') return html`<div class="sh-clips" data-scroll>${S.vault.prompts.map(x => raw(html`<article class="sh-clip${copied === 'p' + x.id ? ' is-copied' : ''}"><button type="button" class="sh-clip__main" data-act="prompt" data-id="${x.id}" aria-label="${p$('copyAgain')}"><b>${x.title}</b><span>${x.body}</span></button><footer><small>${copied === 'p' + x.id ? t('common.copiedCheck') : x.tag}</small>${btn('prompt-ai', 'bot', p$('toAi'), { id: x.id })}${btn('prompt-x', 'close', p$('remove'), { id: x.id })}</footer></article>`))}</div>`;
    return '';
  }

  // ---------------------------------------------------------------- the frame: tabs, tools and the text fields
  const sub = () => S.tabs[currentView] || '';
  const SUBS = { clips: ['recent', 'pinned', 'qr', 'ocr'], note: ['note', 'todo', 'prompts'] };
  const field = () => {
    if (currentView === 'clips' && sub() === 'qr') return html`<form class="ld-inline" data-form="qr"><input class="ld-input ld-grow" name="text" maxlength="1200" placeholder="${t('toolsPage.qrGenPh')}" value="${S.qr.text}"><button class="ld-btn ld-btn--primary">${t('common.generate')}</button></form>`;
    if (currentView === 'clips' && sub() === 'ocr') return html`<div class="ld-inline"><button type="button" class="ld-btn ld-btn--primary" data-act="ocr-screen"><ld-icon name="scanText"></ld-icon>${t('toolsPage.ocrSnipBtn')}</button><button type="button" class="ld-btn" data-act="ocr-file"><ld-icon name="image"></ld-icon>${t('toolsPage.ocrPickFileBtn')}</button><span class="ld-grow"></span>${S.ocr.text ? raw(html`<button type="button" class="ld-btn" data-act="ocr-copy"><ld-icon name="copy"></ld-icon>${t('common.copy')}</button>`) : ''}</div>`;
    if (currentView === 'note' && sub() === 'todo') return html`<form class="ld-inline" data-form="todo"><input class="ld-input ld-grow" name="text" maxlength="240" placeholder="${t('toolsPage.todoPh')}"><button class="ld-btn ld-btn--primary" aria-label="${p$('add')}"><ld-icon name="plus"></ld-icon></button></form>`;
    if (currentView === 'note' && sub() === 'prompts') return html`<form class="ld-inline" data-form="prompt"><input class="ld-input" name="title" maxlength="48" style="width:150px" placeholder="${p$('promptName')}"><input class="ld-input ld-grow" name="body" maxlength="8000" placeholder="${t('toolsPage.promptBodyPh')}"><button class="ld-btn ld-btn--primary" aria-label="${p$('add')}"><ld-icon name="plus"></ld-icon></button></form>`;
    if (currentView === 'note') return html`<textarea class="ld-input sh-text" data-note maxlength="20000" placeholder="${t('toolsPage.notePlaceholder')}">${S.note || ''}</textarea>`;
    return '';
  };
  const tabNames = () => VIEWS.filter(v => v === currentView || !ld.apps?.isEnabled || ld.apps.isEnabled(v));
  function render(root) {
    root.innerHTML = '<div class="sh"><div class="sh-top"><div data-tabs></div><span class="ld-grow"></span><div data-subs></div><div class="ld-inline" data-tools style="--gap:2px"></div></div><div class="sh-field" data-field></div><div class="sh-panel" data-panel></div><div class="sh-bar" data-bar></div></div>';
    const q = name => root.querySelector(`[data-${name}]`);
    el = { root, tabs: q('tabs'), subs: q('subs'), tools: q('tools'), field: q('field'), panel: q('panel'), bar: q('bar') };
    root.addEventListener('change', e => {
      if (e.target.dataset.pick === 'view') setView(e.target.value);
      else if (e.target.dataset.pick === 'moving') S.setMoving(e.target.value === 'move');
      else if (e.target.dataset.pick === 'sub') { S.tabs[currentView] = e.target.value; update(); ld.motion.enter(el.panel); }
    });
    root.addEventListener('click', onClick);
    root.addEventListener('dblclick', e => { const f = e.target.closest('.sh-file'); if (f && !e.target.closest('[data-act]')) S.open(f.dataset.path); });
    root.addEventListener('keydown', onKey);
    root.addEventListener('dragstart', e => {
      const f = e.target.closest?.('.sh-file'); if (!f) return;
      e.preventDefault(); // the system does this drag: files, not a web page's picture of them
      const list = S.picked.has(f.dataset.path) ? picked() : [f.dataset.path];
      S.dragOut(list.filter(p => !S.files.find(x => x.path === p)?.missing));
    });
    root.addEventListener('submit', onSubmit);
    root.addEventListener('input', e => { if (e.target.dataset.note !== undefined) S.setNote(e.target.value); else if (e.target.closest('[data-form=qr]')) S.qr.text = e.target.value; });
    root.addEventListener('focusin', e => { if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { projectInputFocused = true; sendInteractive(true); } });
    root.addEventListener('focusout', () => setTimeout(() => { if (!root.contains(document.activeElement)) projectInputFocused = false; }, 0));
  }

  function toggle(path) { if (S.picked.has(path)) S.picked.delete(path); else S.picked.add(path); menu = ''; if (S.notice?.actions.length) S.say(''); update(); }
  function flashCopied(id) { copied = id; update(); setTimeout(() => { if (copied === id) { copied = ''; update(); } }, 1400); }
  const acts = {
    pick: () => S.pickFiles(), all: () => { S.picked = new Set(S.files.map(f => f.path)); }, none: () => S.picked.clear(), keep: () => S.nextKeep(), undo: () => S.undo(),
    'remove-one': id => S.remove([id]), remove: () => S.remove(picked()), open: () => S.open(picked()[0]), reveal: () => S.reveal(picked()[0]), 'copy-path': () => S.copyPath(picked()),
    menu: id => { menu = id; }, put: folder => { menu = ''; return S.put(picked(), { folder }); }, 'put-undo': () => S.putUndo(), forget: folder => S.forgetFolder(folder),
    redraw: how => { menu = ''; return S.convert(picked(), how); }, 'read-picture': () => { menu = ''; return S.readPicture(picked()[0]); },
    'tip-open': () => { S.say(''); window.lumadock.trayTip(true); }, 'tip-ok': () => S.say(''),
    pin: () => S.pin(picked(), !S.files.filter(f => S.picked.has(f.path)).every(f => f.pinned)), zip: () => S.zip(picked()), phone: () => S.toPhone(picked()), ai: () => S.askAi(picked()),
    'share-stop': () => S.stopShare(), 'share-copy': async () => { await S.copyText(S.share?.url); window.__lumadockFlash?.(t('common.copiedCheck'), 1400); },
    clip: async id => { if (await S.copyClip(Number(id))) flashCopied('c' + id); }, 'clip-x': id => S.removeClip(Number(id)), 'clip-pin': id => S.pinClip(Number(id)), 'clip-clear': () => S.clearClips(), ocr: id => S.readClip(Number(id)),
    'clip-qr': async id => { const text = S.clips.find(c => c.id === Number(id))?.qrText; if (!text) return; if (S.isLogin(text)) return S.addLogin(text); if (/^https?:\/\//i.test(text)) window.lumadock.openUrl?.(text); await S.copyText(text); window.__lumadockFlash?.('QR: ' + text, 2400); },
    pinned: async id => { await S.copyText(S.vault.pinned.find(x => x.id === id)?.text); flashCopied('v' + id); }, unpin: id => S.unpin(id),
    'ocr-screen': () => S.readScreen(), 'ocr-file': () => S.readFile(), 'ocr-copy': async () => { if (S.ocr.text) { await S.copyText(S.ocr.text); window.__lumadockFlash?.(t('common.copiedCheck'), 1400); } },
    todo: id => S.toggleTodo(id), 'todo-x': id => S.removeTodo(id), sticky: () => S.sticky(S.tabs.note === 'note' ? S.note : ''),
    prompt: async id => { await S.copyText(S.vault.prompts.find(x => x.id === id)?.body); flashCopied('p' + id); }, 'prompt-x': id => S.removePrompt(id), 'prompt-ai': id => S.sendPrompt(S.vault.prompts.find(x => x.id === id)?.body)
  };
  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (b) { acts[b.dataset.act]?.(b.dataset.id); update(); return; }
    const f = e.target.closest('.sh-file'); if (f) toggle(f.dataset.path);
  }
  function onKey(e) {
    const f = e.target.classList?.contains('sh-file') ? e.target : null; if (!f) return;
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (e.key === ' ') toggle(f.dataset.path);
    else if (e.key === 'Enter') S.open(f.dataset.path);
    else if (e.key === 'Delete') S.remove(S.picked.has(f.dataset.path) ? picked() : [f.dataset.path]);
    else if (step) (step > 0 ? f.nextElementSibling : f.previousElementSibling)?.focus();
    else return;
    e.preventDefault();
  }
  async function onSubmit(e) {
    e.preventDefault();
    const form = e.target, v = Object.fromEntries(new FormData(form)), kind = form.dataset.form;
    if (kind === 'qr') return S.makeQr(v.text);
    if (kind === 'todo' && v.text.trim()) { form.reset(); return S.addTodo(v.text.trim()); }
    if (kind === 'prompt' && v.title.trim() && v.body.trim() && await S.savePrompt({ title: v.title.trim(), body: v.body })) form.reset();
  }

  // ---------------------------------------------------------------- update: only the parts that changed are drawn again
  let fieldKey = '';
  function update() {
    if (!el || !VIEWS.includes(currentView)) return;
    const view = currentView, name = { tray: p$('files'), clips: p$('clips'), note: p$('notes') };
    patch('tabs', html`<ld-segmented value="${view}" data-pick="view">${tabNames().map(v => raw(html`<button type="button" value="${v}">${name[v]}${v === 'tray' && S.files.length ? ` ${S.files.length}` : ''}</button>`))}</ld-segmented>`);
    patch('subs', SUBS[view] ? html`<ld-tabs value="${sub()}" data-pick="sub">${SUBS[view].map(v => raw(html`<button type="button" value="${v}">${p$('sub.' + v)}</button>`))}</ld-tabs>` : '');
    patch('tools', view === 'tray' ? html`${S.files.length ? btn('pick', 'plus', t('trayApp.pickFilesBtn'), { text: true, cls: ' ' }) : ''}` : view === 'clips' ? html`${sub() === 'recent' && S.clips.length ? btn('clip-clear', 'trash', t('common.clear')) : ''}` : html`${btn('sticky', 'pin', t('toolsPage.stickyBtn'))}`);
    // The text fields are built once per tab, so nothing that arrives meanwhile disturbs your typing.
    const key = `${view}/${sub()}/${view === 'note' && sub() === 'note' && S.note === null ? 'loading' : ''}${sub() === 'ocr' && S.ocr.text ? 'text' : ''}/${window.__lumadockLocale?.()}`;
    if (key !== fieldKey) { fieldKey = key; const markup = field(); el.field.innerHTML = markup; el.field.hidden = !markup; el.root.classList.toggle('is-writing', view === 'note' && sub() === 'note'); }
    patch('panel', view === 'tray' ? files() : view === 'clips' ? clips() : notes());
    patch('bar', bar());
    el.bar.hidden = !last.get('bar');
    S.emptyShown = view === 'tray' && !S.files.length && !S.share;
  }
  S.onChange = () => { if (el && el.root.style.display !== 'none') update(); };
  window.__lumadockI18n?.onChange?.(() => { last.clear(); fieldKey = ''; S.onChange(); });

  const style = document.createElement('style');
  style.textContent = `
.sh{display:flex;flex-direction:column;gap:9px;height:100%}
.sh-top{display:flex;align-items:center;gap:10px;flex:none;min-height:32px}
.sh-field[hidden],.sh-bar[hidden]{display:none}.sh-field{flex:none}.is-writing .sh-field{flex:1;min-height:0}.is-writing .sh-panel{display:none}
.sh-text{width:100%;height:100%!important;resize:none!important;font-size:var(--ld-fs-md);user-select:text}
.sh-panel{position:relative;flex:1 1 0;min-height:0;display:flex;flex-direction:column}
.sh :is(h3,p){margin:0}.sh h3{font-size:var(--ld-fs-lg);color:var(--ld-text-strong)}
.sh-files{display:grid;grid-template-columns:repeat(auto-fill,minmax(100px,1fr));grid-auto-rows:92px;gap:8px;overflow:auto;min-height:0;padding:2px 6px 2px 2px}
.sh-files.is-few{grid-template-columns:repeat(auto-fill,minmax(100px,1fr));grid-auto-rows:132px}.is-few .sh-look img.is-preview{max-height:78px;border-radius:8px}
.sh-file{position:relative;display:flex;flex-direction:column;align-items:center;gap:1px;min-width:0;padding:7px 7px 6px;border-radius:var(--ld-radius-md);background:var(--ld-surface-2);box-shadow:inset 0 0 0 1px var(--ld-line);cursor:grab;text-align:center;outline:none;transition:background var(--ld-dur-fast),box-shadow var(--ld-dur-fast)}
.sh-file:hover{background:var(--ld-surface-3)}.sh-file:focus-visible{box-shadow:inset 0 0 0 2px var(--ld-text-2)}.sh-file:active{cursor:grabbing}
.sh-file.is-on{background:var(--ld-accent-soft);box-shadow:inset 0 0 0 1.5px var(--ld-accent)}.sh-file.is-missing{opacity:.5;cursor:default}
.sh-look{flex:1;min-height:0;width:100%;display:grid;place-items:center;color:var(--ld-text-3);pointer-events:none}.sh-look img{max-width:100%;max-height:44px;border-radius:5px;object-fit:contain}.sh-look img:not(.is-preview){width:32px;height:32px}
.sh-file b{width:100%;font-size:var(--ld-fs-xs);font-weight:var(--ld-fw-semibold);color:var(--ld-text-strong)}.sh-file small{width:100%;font-size:var(--ld-fs-2xs);color:var(--ld-text-3)}
.sh-check,.sh-pin,.sh-x{position:absolute;top:5px}.sh-check{left:5px;display:none;width:17px;height:17px;place-items:center;border-radius:50%;background:var(--ld-accent);color:var(--ld-accent-ink)}.is-on>.sh-check{display:grid}
.sh-pin{right:7px;color:var(--ld-accent)}.sh-x{right:4px;display:grid;place-items:center;width:19px;height:19px;padding:0;border:0;border-radius:50%;background:rgba(0,0,0,.8);color:#fff;cursor:pointer;opacity:0}.sh-file:hover .sh-x{opacity:1}
.sh-bar{display:flex;align-items:center;gap:3px;flex:none;min-height:32px;padding:0 4px;border-radius:var(--ld-radius-md)}
.sh-note{flex:1;min-width:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;line-height:1.3;font-size:var(--ld-fs-xs);color:var(--ld-text-2)}.sh-note.is-bad{color:var(--ld-bad)}.sh-count{font-size:var(--ld-fs-sm);color:var(--ld-text-strong);white-space:nowrap}.sh-line{width:1px;height:18px;margin:0 5px;background:var(--ld-line-strong)}
.sh .ld-btn.is-on{color:var(--ld-accent)}
.sh-dirs{flex:1;min-width:0;display:flex;align-items:center;gap:6px;justify-content:flex-end}.sh-dir{position:relative;min-width:0;display:flex}.sh-dir .ld-btn{min-width:0;max-width:150px;padding-right:22px}.sh-dir .ld-btn span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sh-dir__x{position:absolute;right:4px;top:50%;translate:0 -50%;display:grid;place-items:center;width:16px;height:16px;padding:0;border:0;border-radius:50%;background:none;color:var(--ld-text-3);cursor:pointer}.sh-dir__x:hover,.sh-dir__x:focus-visible{background:var(--ld-surface-3);color:var(--ld-text-strong)}
.sh-empty{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:8px;height:100%;margin-left:270px;max-width:330px}.sh-empty .ld-btn{margin-top:6px}
.sh-share{display:flex;align-items:center;gap:22px;height:100%;padding-left:20px}.sh-share img{width:178px;height:178px;border-radius:16px;background:#fff;padding:8px}.sh-share>div{display:flex;flex-direction:column;gap:6px}.sh-share .ld-inline{margin-top:8px}
.sh-clips{display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:86px;gap:8px;overflow:auto;min-height:0;padding:2px 6px 2px 2px}
.sh-clip{display:flex;flex-direction:column;min-width:0;border-radius:var(--ld-radius-md);background:var(--ld-surface-2);box-shadow:inset 0 0 0 1px var(--ld-line);transition:background var(--ld-dur-fast),box-shadow var(--ld-dur-fast)}.sh-clip:hover{background:var(--ld-surface-3)}.sh-clip.is-copied{box-shadow:inset 0 0 0 1.5px var(--ld-accent)}
.sh-clip__main{flex:1;min-height:0;display:block;width:100%;padding:8px 11px 0;border:0;background:none;color:var(--ld-text);font-size:var(--ld-fs-sm);line-height:1.4;text-align:left;cursor:pointer;overflow:hidden;border-radius:inherit}
.sh-clip__main span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;white-space:pre-line}.sh-clip__main b{display:block;color:var(--ld-text-strong)}.sh-clip__main b+span{-webkit-line-clamp:1;color:var(--ld-text-2)}
.sh-clip__main img{height:100%;max-width:100%;border-radius:8px 8px 0 0;object-fit:cover;object-position:top;display:block}
.sh-clip footer{display:flex;align-items:center;gap:0;flex:none;padding:0 4px 3px 11px}.sh-clip small{flex:1;font-size:var(--ld-fs-2xs);color:var(--ld-text-3)}.sh-clip.is-copied small{color:var(--ld-accent)}
.sh-clip footer .ld-btn:not(.is-on){opacity:.45}.sh-clip:hover footer .ld-btn,.sh-clip footer .ld-btn:focus-visible{opacity:1}
.sh-todos{display:flex;flex-direction:column;gap:4px;overflow:auto;min-height:0;padding-right:6px}.sh-todo{display:flex;align-items:center;gap:10px;flex:none;padding:5px 6px 5px 11px;border-radius:var(--ld-radius-sm);background:var(--ld-surface-2);font-size:var(--ld-fs-sm);color:var(--ld-text)}.sh-todo.is-done span{color:var(--ld-text-3);text-decoration:line-through}
.sh-box{display:grid;place-items:center;width:18px;height:18px;padding:0;flex:none;border:1.5px solid var(--ld-line-strong);border-radius:6px;background:none;color:transparent;cursor:pointer}.sh-box[aria-checked=true]{background:var(--ld-accent);border-color:transparent;color:var(--ld-accent-ink)}
.sh-qr{display:flex;gap:18px;align-items:center;height:100%}.sh-qr__img{display:grid;place-items:center;flex:none;width:172px;height:172px;border-radius:16px;background:var(--ld-surface-2);color:var(--ld-text-4)}.sh-qr__img img{width:100%;height:100%;border-radius:inherit}.sh-qr__side{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;font-size:var(--ld-fs-sm)}
.sh-ocr{overflow:auto;min-height:0;height:100%}.sh-ocr pre{margin:0;padding:10px 12px;border-radius:var(--ld-radius-md);background:var(--ld-surface-2);white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:var(--ld-fs-sm);color:var(--ld-text);user-select:text}`;
  document.head.appendChild(style);

  ld.pages.define('tray', {
    views: ['clips', 'note'], height: 330, render,
    shouldShow: view => !(view === 'tray' && S.catching?.()),
    onEnter: (_root, view) => { menu = ''; if (view === 'tray') S.load(); else if (view === 'clips') S.loadClips(); else S.loadVault(); update(); },
    onLeave: () => { S.flushNote(); S.emptyShown = false; if (el.root.contains(document.activeElement)) document.activeElement.blur(); }
  });
})();
