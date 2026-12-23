'use strict';
// The Shelf section in the real app, with real files and real drags (sent through the browser engine): npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { launch } = require('../../scripts/dev/island.cjs');

/** 40×20, red at its left edge, with the note "turn me a quarter to the right" and the camera's name, as phones write it. */
const PHOTO = '/9j/4AAQSkZJRgABAQAAAQABAAD/4QA2RXhpZgAATU0AKgAAAAgAAgEPAAIAAAAIAAAAJgESAAMAAAABAAYAAAAAAABUZXN0Q2FtAP/bAEMAAwICAwICAwMDAwQDAwQFCAUFBAQFCgcHBggMCgwMCwoLCw0OEhANDhEOCwsQFhARExQVFRUMDxcYFhQYEhQVFP/bAEMBAwQEBQQFCQUFCRQNCw0UFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFP/AABEIABQAKAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/AOPrhK7uuEr6fwn/AOY7/uH/AO5D9F8bf+Zd/wBxf/cYUUUV/QJ/L4UUUUAd3XCUUV/P3hP/AMx3/cP/ANyH9QeNv/Mu/wC4v/uMKKKK/oE/l8KKKKAP/9k=';

test('dropping, using, removing and undoing files; clipboard and notes', { timeout: 120000 }, async t => {
  const app = await launch({ boot: 4500 });
  t.after(() => app.close());
  const dir = path.join(app.profile, 'files'); fs.mkdirSync(path.join(dir, 'folder'), { recursive: true });
  const file = (name, body = name) => { const p = path.join(dir, name); fs.writeFileSync(p, body); return p; };
  const a = file('report one.txt'), b = file('b.txt'), png = path.join(dir, 'pic.png'), folder = path.join(dir, 'folder');
  fs.copyFileSync(path.join(__dirname, '..', '..', 'assets', 'icon-256.png'), png);
  const drag = (type, x, y, files) => app.send('Input.dispatchDragEvent', { type, x, y, data: { items: [], files, dragOperationsMask: 1 } });
  /** Held over a spot for a moment and let go there; the system keeps sending "over" as well. */
  const dropAt = async (x, y, files) => { await drag('dragEnter', x, y, files); for (let i = 0; i < 5; i++) { await drag('dragOver', x, y, files); await app.sleep(60); } await drag('drop', x, y, files); };
  // The clipboard belongs to whoever runs this: what the app would copy is written down here instead.
  await app.main("globalThis.__copied = []; require('electron').clipboard.writeText = text => { globalThis.__copied.push(text); };");
  const names = () => app.eval('return __lumadockShelf.files.map(f => f.name)');
  const saved = () => JSON.parse(fs.readFileSync(path.join(app.profile, 'userData', 'shelf.json'), 'utf8'));
  const hold = () => app.eval("window.__hold ||= setInterval(() => { pointer.known = true; pointer.x = islandBounds.x + islandBounds.width / 2; pointer.y = 20; }, 40)");

  await t.test('files held over the small island open it, and dropping them puts them on the shelf', async () => {
    await app.eval("window.__lumadockStayOpen = false; setMode('rest')"); await app.sleep(900);
    const pill = await app.eval("return { mode, view: currentView, x: islandBounds.x + islandBounds.width / 2, y: islandBounds.y + islandBounds.height / 2 }");
    assert.equal(pill.mode, 'rest');
    await drag('dragEnter', pill.x, pill.y, [a, b]); await drag('dragOver', pill.x, pill.y, [a, b]);
    await app.until(() => app.eval("return mode === 'expanded' && currentView === 'tray'"), 3000, 'the shelf open');
    await app.eval('window.__lumadockStayOpen = true'); await hold();
    for (let i = 0; i < 8; i++) { await drag('dragOver', pill.x - 100, 150, [a, b]); await app.sleep(80); }
    assert.equal(await app.eval("return document.querySelector('.ld-island-page[data-view=tray]').style.display"), 'none', 'the page makes room for the targets');
    await drag('drop', pill.x - 100, 150, [a, b]);
    await app.until(async () => (await names()).length === 2, 4000, 'both files on the shelf');
    assert.deepEqual(await names(), ['report one.txt', 'b.txt']);
    assert.deepEqual(saved().items.map(i => i.path), [a, b]);
    await app.until(() => app.at('.sh-file.is-on'), 4000, 'the page, with the new files selected');
  });

  await t.test('once: where to turn off the box Windows opens over the island', { skip: process.platform !== 'win32' || Number(require('node:os').release().split('.')[2]) < 26100 }, async () => {
    await app.main("globalThis.__opened = []; require('electron').shell.openExternal = async url => { globalThis.__opened.push(url); };");
    await app.until(() => app.at('[data-act=tip-open]'), 4000, 'the tip'); assert.deepEqual(saved().seen, ['dropTray']);
    await app.click('[data-act=tip-open]'); await app.until(async () => (await app.main('return globalThis.__opened')).length === 1, 2000, 'the setting');
    assert.deepEqual(await app.main('return globalThis.__opened'), ['ms-settings:multitasking']); assert.equal(await app.eval('return __lumadockShelf.tip'), '');
  });

  await t.test('a drag that leaves again changes nothing', async () => {
    const x = await app.eval('return islandBounds.x + 120');
    await drag('dragEnter', x, 150, [png]); await drag('dragOver', x, 150, [png]); await app.sleep(150); await drag('dragCancel', x, 150, [png]);
    await app.until(() => app.eval('return !__lumadockShelf.catching()'), 2500, 'the page back');
    assert.equal((await names()).length, 2);
  });

  await t.test('dropped on "Make a ZIP": the files and the ZIP are on the shelf', async () => {
    const right = await app.eval('return islandBounds.x + islandBounds.width - 100');
    await dropAt(right, 60, [png]);
    await app.until(async () => (await names()).length === 4, 8000, 'picture + ZIP');
    const zip = (await names()).find(n => n.endsWith('.zip')); assert.ok(zip && fs.existsSync(path.join(dir, zip)), String(await names()));
    assert.ok(await app.eval("return __lumadockShelf.files.find(f => f.name === 'pic.png').preview.startsWith('data:image')"), 'the picture has a preview');
  });

  await t.test('select, pin, remove and undo', async () => {
    await app.until(() => app.at('[data-act=pin]'), 4000, 'the actions'); await app.sleep(300);
    await app.click('[data-act=pin]'); await app.until(() => app.eval("return __lumadockShelf.files[0].pinned"), 2000, 'pinned');
    if (await app.at('[data-act=none]')) await app.click('[data-act=none]');
    await app.until(() => app.at('[data-act=all]'), 7000, 'the hint line');
    await app.click('.sh-file[data-path$="b.txt"]'); await app.click('[data-act=remove]');
    await app.until(async () => !(await names()).includes('b.txt'), 2000, 'removed');
    assert.ok(fs.existsSync(b), 'the file itself stays');
    await app.click('[data-act=undo]'); await app.until(async () => (await names()).includes('b.txt'), 2000, 'back');
  });

  await t.test('dragging out hands the selected files to the system, and nothing is caught again', async () => {
    await app.main("const { webContents } = require('electron'); globalThis.__drags = []; for (const w of webContents.getAllWebContents()) w.startDrag = item => { globalThis.__drags.push(item.files); };");
    await app.eval('__lumadockShelf.picked = new Set(); __lumadockShelf.onChange()');
    await app.click('.sh-file[data-path$="b.txt"]'); await app.click('.sh-file[data-path$="report one.txt"]');
    const from = await app.at('.sh-file[data-path$="b.txt"]');
    await app.mouse('down', from.x, from.y); for (let i = 1; i < 7; i++) { await app.mouse('move', from.x + i * 5, from.y + i * 3); await app.sleep(40); } await app.mouse('up', from.x + 30, from.y + 18);
    await app.until(async () => (await app.main('return globalThis.__drags')).length === 1, 3000, 'one drag');
    assert.deepEqual((await app.main('return globalThis.__drags'))[0].sort(), [a, b].sort());
    await app.until(() => app.eval('return __lumadockShelf.outgoing === false'), 2000, 'ready to catch again');
  });

  await t.test('for an AI: into the reply box of the one that waits, otherwise the paths are copied; nothing is sent', async () => {
    await app.eval(`await __lumadockShelf.askAi([${JSON.stringify(a)}])`);
    assert.deepEqual(await app.main('return globalThis.__copied'), [a]); assert.equal(await app.eval('return currentView'), 'tray');
    await app.eval("await lumadock.aiMonitorHooksInstall('claude')");
    const event = { session_id: 's1', cwd: dir, stop_hook_active: false, last_assistant_message: 'Which file?' };
    await app.hook({ ...event, hook_event_name: 'UserPromptSubmit', prompt: 'x' }); await app.hook({ ...event, hook_event_name: 'Stop' });
    let sent = false; app.wait({ ...event, hook_event_name: 'Stop' }).then(() => { sent = true; }, () => {});
    await app.until(() => app.eval("return window.__lumadockMonitorIndicator.some(p => p.canReply)"), 4000, 'an AI that waits');
    await app.eval(`await __lumadockShelf.askAi(${JSON.stringify([a, png])})`);
    await app.until(() => app.at('[data-reply]'), 3000, 'the reply box');
    await app.until(async () => (await app.eval("return document.querySelector('[data-reply]').value")) === `"${a}"\n${png}\n`, 2000, 'both paths');
    await app.sleep(300); assert.equal(sent, false);
    await app.eval("ld.pages.open('tray')"); await app.until(() => app.at('.sh-file'), 3000, 'the shelf again'); await app.sleep(300);
  });

  await t.test('only files on the shelf can be opened, zipped, shared or converted', async () => {
    const secret = file('not on the shelf.png', 'x');
    const r = await app.eval(`const p = ${JSON.stringify(secret)}, out = {}; for (const [k, call] of Object.entries({ open: () => lumadock.trayOpen(p), reveal: () => lumadock.trayReveal(p), path: () => lumadock.trayCopyPath([p]), put: () => lumadock.trayPut([p], { move: true }), read: () => lumadock.trayOcr(p), zip: () => lumadock.mediaZip([p]), picture: () => lumadock.mediaRead(p), save: () => lumadock.mediaSave(p, { bytes: new Uint8Array(20), format: 'png' }), share: () => lumadock.lanShareStart([p]) })) out[k] = (await call().catch(() => ({ ok: false }))).ok; return out`);
    assert.deepEqual(r, { open: false, reveal: false, path: false, put: false, read: false, zip: false, picture: false, save: false, share: false });
  });

  await t.test('copying into a folder you choose keeps what is there, and the folder is offered from now on', async () => {
    fs.writeFileSync(path.join(folder, 'b.txt'), 'mine');
    await app.main(`globalThis.__asked = 0; require('electron').dialog.showOpenDialog = async () => { globalThis.__asked++; return { canceled: false, filePaths: [${JSON.stringify(folder)}] }; }`);
    await app.eval(`__lumadockShelf.say(''); __lumadockShelf.picked = new Set([${JSON.stringify(b)}]); __lumadockShelf.onChange()`);
    await app.click('[data-act=menu][data-id=folder]'); await app.click('[data-act=put][data-id=""]');
    await app.until(() => fs.readdirSync(folder).length === 2, 4000, 'the copy');
    assert.deepEqual(fs.readdirSync(folder).sort(), ['b (2).txt', 'b.txt']); assert.equal(fs.readFileSync(path.join(folder, 'b.txt'), 'utf8'), 'mine'); assert.ok(fs.existsSync(b));
    await app.until(() => app.eval("return __lumadockShelf.folders.map(f => f.name).join() === 'folder'"), 2000, 'the folder is known');
    assert.equal((await app.eval(`return (await lumadock.trayPut([${JSON.stringify(b)}], { folder: ${JSON.stringify(dir)} })).ok`)), false, 'only folders you chose yourself');
  });

  await t.test('a copy that takes a while is shown in the island until it is done', async () => {
    await app.main("const { promises } = require('fs'); globalThis.__cp = promises.cp; promises.cp = async (...a) => { await new Promise(r => setTimeout(r, 1700)); return globalThis.__cp(...a); };");
    const put = app.eval(`return (await lumadock.trayPut([${JSON.stringify(b)}], { folder: ${JSON.stringify(folder)} })).ok`);
    const job = await app.until(() => app.eval('return __lumadockCopying()'), 3000, 'the copy in the island'); assert.deepEqual(job, { count: 1, bytes: fs.statSync(b).size, folder: 'folder', move: false });
    assert.equal(await put, true); await app.until(async () => !(await app.eval('return __lumadockCopying()')), 1500, 'gone when it is done');
    await app.main("require('fs').promises.cp = globalThis.__cp"); fs.rmSync(path.join(folder, 'b (3).txt'));
  });

  await t.test('moving is a choice, the file stays on the shelf at its new place, and Undo brings it back', async () => {
    await app.eval(`__lumadockShelf.say(''); __lumadockShelf.picked = new Set([${JSON.stringify(a)}]); __lumadockShelf.onChange()`);
    await app.click('[data-act=menu][data-id=folder]'); await app.click('[data-pick=moving] button[value=move]'); await app.until(() => app.eval('return __lumadockShelf.moving'), 2000, 'move');
    await app.click('.sh-dir [data-act=put]'); const there = path.join(folder, 'report one.txt');
    await app.until(() => fs.existsSync(there) && !fs.existsSync(a), 4000, 'moved'); await app.until(() => app.at('[data-act=put-undo]'), 3000, 'Undo');
    assert.ok(await app.eval(`return __lumadockShelf.files.some(f => f.path === ${JSON.stringify(there)})`)); assert.equal(await app.main('return globalThis.__asked'), 1, 'it did not ask again');
    await app.click('[data-act=put-undo]'); await app.until(() => fs.existsSync(a) && !fs.existsSync(there), 4000, 'back');
    await app.until(() => app.eval(`return __lumadockShelf.files.some(f => f.path === ${JSON.stringify(a)})`), 2000, 'on the shelf as well'); await app.eval('await __lumadockShelf.setMoving(false)');
  });

  await t.test('dropped on a folder: it goes there and does not stay on the shelf; Shift moves it', async () => {
    const one = file('one.md'), two = file('two.md'), before = (await names()).length;
    const spot = async () => { await drag('dragEnter', 430, 20, [one]); await drag('dragOver', 430, 20, [one]); await app.until(() => app.eval("return currentView === 'tray' && __lumadockShelf.catching()"), 2000, 'the targets'); await app.sleep(200); return app.eval(`return __lumadockShelf.targetSpot('folder', ${JSON.stringify(folder)})`); };
    const s = await spot(); await dropAt(s.x, s.y, [one]); await app.until(() => fs.existsSync(path.join(folder, 'one.md')), 4000, 'copied'); assert.ok(fs.existsSync(one));
    await app.until(() => app.eval('return !__lumadockShelf.catching()'), 4000, 'done');
    await spot(); const shift = type => app.send('Input.dispatchDragEvent', { type, x: s.x, y: s.y, modifiers: 8, data: { items: [], files: [two], dragOperationsMask: 1 } });
    for (let i = 0; i < 4; i++) { await shift('dragOver'); await app.sleep(60); } await shift('drop');
    await app.until(() => fs.existsSync(path.join(folder, 'two.md')) && !fs.existsSync(two), 4000, 'moved'); await app.until(() => app.eval('return !__lumadockShelf.catching()'), 4000, 'done');
    assert.equal((await names()).length, before);
  });

  await t.test('pictures: a photo taken upright stays upright, without its camera; smaller sizes; other formats', async () => {
    const photo = path.join(dir, 'photo.jpg'); fs.writeFileSync(photo, Buffer.from(PHOTO, 'base64'));
    const measure = async name => { const bytes = fs.readFileSync(path.join(dir, name)); return app.eval(`const i = await createImageBitmap(new Blob([Uint8Array.from(atob('${bytes.toString('base64')}'), c => c.charCodeAt(0))])); const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); const [r, , b] = c.getImageData(i.width >> 1, 1, 1, 1).data; return i.width + 'x' + i.height + (r > b ? ' red on top' : '')`); };
    await app.eval(`await __lumadockShelf.add([${JSON.stringify(photo)}])`); await app.until(() => app.at('[data-act=menu][data-id=image]'), 3000, 'the picture tools');
    await app.click('[data-act=menu][data-id=image]'); await app.click('[data-act=redraw][data-id=clean]'); await app.until(() => fs.existsSync(path.join(dir, 'photo-clean.jpg')), 5000, 'without camera');
    assert.equal(await measure('photo-clean.jpg'), '20x40 red on top'); assert.ok(!fs.readFileSync(path.join(dir, 'photo-clean.jpg')).includes('TestCam'));
    for (const [how, name, looks] of [['webp', 'photo.webp', '20x40 red on top'], ['png', 'photo.png', '20x40 red on top'], ['small', 'photo-small.jpg', '20x40 red on top'], ['half', 'photo-half.jpg', '10x20 red on top']]) {
      await app.eval(`await __lumadockShelf.convert([${JSON.stringify(photo)}], '${how}')`); assert.equal(await measure(name), looks, how);
    }
    await app.eval(`await __lumadockShelf.convert([${JSON.stringify(photo)}], '1280')`); assert.ok(!fs.readdirSync(dir).some(f => f.includes('1280')), 'never made bigger');
    await app.eval(`await __lumadockShelf.add([${JSON.stringify(png)}]); await __lumadockShelf.convert([${JSON.stringify(png)}], '640')`); // 256 px: smaller already
    const broken = file('broken.png', 'not a picture'); await app.eval(`await __lumadockShelf.add([${JSON.stringify(broken)}]); await __lumadockShelf.convert([${JSON.stringify(broken)}], 'webp')`); assert.equal(await app.eval('return __lumadockShelf.notice.bad'), true);
    assert.ok(!(await app.eval("return (await lumadock.mediaSave(__lumadockShelf.files[0].path, { bytes: new Uint8Array(40), format: 'png' })).ok")), 'only real pictures are written');
  });

  await t.test('the text in a picture on the shelf is copied and shown', async () => {
    await app.stub({ 'extras:tray-ocr': { ok: true, text: 'Hello from a picture' } });
    await app.eval(`await __lumadockShelf.add([${JSON.stringify(png)}])`); await app.click('[data-act=menu][data-id=image]'); await app.click('[data-act=read-picture]');
    await app.until(() => app.eval("return currentView === 'clips' && document.querySelector('.sh-ocr pre')?.textContent === 'Hello from a picture'"), 3000, 'the text');
    assert.deepEqual(await app.calls('extras:tray-ocr'), [[{ path: png }]]); await app.eval("__lumadockShelf.tabs.clips = 'recent'; setView('tray')"); await app.sleep(300);
  });

  await t.test('a file that was deleted elsewhere is shown as missing', async () => {
    fs.rmSync(b); await app.eval('await __lumadockShelf.load()');
    assert.equal(await app.eval("return __lumadockShelf.files.find(f => f.name === 'b.txt').missing"), true);
    await app.until(() => app.at('.sh-file.is-missing'), 2000, 'greyed out');
  });

  await t.test('clipboard history: long texts are pinned whole, one entry can be removed', { skip: process.platform !== 'win32' }, async () => {
    // "Something was copied", as the Windows helper reports it, with texts of our own instead of the real clipboard.
    await app.main("const { clipboard } = require('electron'); globalThis.__clip = ''; clipboard.availableFormats = () => ['text/plain']; clipboard.readText = () => globalThis.__clip;");
    const long = 'word '.repeat(200).trim() + ' END', copy = async (text, n) => { await app.main(`globalThis.__clip = ${JSON.stringify(text)}; for (const h of process._getActiveHandles()) if (h.spawnargs?.some(x => /volume-watch/.test(x))) h.stdout.emit('data', 'C ${n} test\\n')`); await app.until(() => app.eval(`return __lumadockShelf.clips[0]?.text === ${JSON.stringify(text.slice(0, 400))}`), 4000, text.slice(0, 20)); };
    await copy(long, 900001); await copy('short', 900002);
    await app.click('[data-pick=view] button[value=clips]'); await app.until(() => app.at('.sh-clip'), 3000, 'the list');
    const [short, whole] = await app.eval('return __lumadockShelf.clips.map(c => c.id)');
    await app.click(`[data-act=clip-pin][data-id="${whole}"]`); await app.until(() => app.at(`[data-act=clip-pin][data-id="${whole}"].is-on`), 2000, 'marked as pinned');
    assert.equal(await app.eval('return (await lumadock.vaultGet()).vault.pinned[0].text'), long);
    await app.click(`.sh-clip__main[data-id="${whole}"]`); await app.until(async () => (await app.main('return globalThis.__copied')).at(-1) === long, 2000, 'the whole text copied');
    await app.click(`[data-act=clip-x][data-id="${short}"]`); await app.until(() => app.eval(`return !__lumadockShelf.clips.some(c => c.id === ${short})`), 2000, 'removed');
    await app.eval('const id = __lumadockShelf.vault.pinned[0].id; await __lumadockShelf.unpin(id); await __lumadockShelf.unpin(id)');
    assert.deepEqual(await app.eval('return __lumadockShelf.vault.pinned'), [], 'taken off twice is still off');
  });

  await t.test('clipboard: a click copies that entry, also when a new one arrives meanwhile', async () => {
    const clip = (id, text) => ({ id, at: Date.now(), kind: 'text', text, badge: '', pinId: 'x' + id });
    await app.stub({ 'extras:clips-get': { ok: true, clips: [clip(2, 'second'), clip(1, 'first')] }, 'extras:clips-copy': { ok: true } });
    await app.click('[data-pick=view] button[value=tray]'); await app.until(() => app.at('.sh-file'), 2000, 'the files'); await app.click('[data-pick=view] button[value=clips]'); await app.until(() => app.at('.sh-clip__main[data-id="2"]'), 3000, 'the list');
    await app.main(`for (const w of require('electron').BrowserWindow.getAllWindows()) w.webContents.send('extras:clips', { clips: ${JSON.stringify([clip(3, 'third'), clip(2, 'second'), clip(1, 'first')])} })`);
    await app.until(() => app.at('.sh-clip__main[data-id="3"]'), 2000, 'the new entry');
    await app.click('.sh-clip__main[data-id="1"]'); await app.until(async () => (await app.calls('extras:clips-copy')).length === 1, 2000, 'copied');
    assert.deepEqual((await app.calls('extras:clips-copy'))[0], [{ id: 1 }]);
  });

  await t.test('writing: nothing that arrives disturbs it, and the note is saved', async () => {
    await app.click('[data-pick=view] button[value=note]'); await app.until(() => app.at('[data-note]'), 3000, 'the note');
    await app.click('[data-note]'); await app.type('hello '); await app.eval('await __lumadockShelf.load(); await __lumadockShelf.loadVault()'); await app.type('world');
    assert.equal(await app.eval("return document.activeElement.value"), 'hello world');
    await app.sleep(700); assert.equal((await app.eval('return lumadock.noteGet()')).text, 'hello world');
    await app.click('[data-pick=sub] button[value=todo]'); await app.click('[data-form=todo] input'); await app.type('milk'); await app.click('[data-form=todo] button');
    await app.until(() => app.at('.sh-box'), 2000, 'the to-do'); await app.click('.sh-box');
    await app.until(() => app.at('.sh-todo.is-done'), 2000, 'ticked off');
  });

  assert.deepEqual(app.errors, []);
});

// Windows sends a drag to the window under the mouse. So the small island must be that window while the mouse is on it,
// and only then. The mouse of whoever runs this stays where it is: the app is told another position.
test('the small island is a drop target for the system, its surroundings are not', { timeout: 60000, skip: process.platform !== 'win32' }, async t => {
  const app = await launch({ boot: 4500 });
  t.after(() => app.close());
  await app.eval("window.__lumadockStayOpen = false; setMode('rest')"); await app.sleep(900);
  const pill = await app.eval("return { x: islandBounds.x + islandBounds.width / 2, y: islandBounds.y + islandBounds.height / 2, bottom: islandBounds.y + islandBounds.height, mode }");
  const win = await app.main("const w = require('electron').BrowserWindow.getAllWindows().find(x => /mascot\\.html/.test(x.webContents.getURL())); const b = w.getBounds(); return { hwnd: String(w.getNativeWindowHandle().readUInt32LE(0)), x: b.x, y: b.y }");
  const under = async (x, y) => {
    const at = { x: Math.round(win.x + x), y: Math.round(win.y + y) };
    await app.main(`const { screen } = require('electron'); screen.getCursorScreenPoint = () => (${JSON.stringify(at)})`); await app.sleep(400);
    const px = await app.main(`return require('electron').screen.dipToScreenPoint(${JSON.stringify(at)})`);
    const ps = `Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [StructLayout(LayoutKind.Sequential)] public struct P { public int x, y; } [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p); [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetProp(IntPtr h, string n);' -Name W -Namespace T; [void][T.W]::SetProcessDPIAware(); $p = New-Object T.W+P; $p.x = ${px.x}; $p.y = ${px.y}; $h = [T.W]::GetAncestor([T.W]::WindowFromPoint($p), 2); "$h $([T.W]::GetProp([IntPtr]${win.hwnd}, 'OleDropTargetInterface'))"`;
    const [hwnd, target] = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim().split(' ');
    return { mine: hwnd === win.hwnd, target: target !== '0' };
  };
  const beside = await under(pill.x, pill.bottom + 160), on = await under(pill.x, pill.y); // (in this order: with the mouse on it the island grows)
  assert.deepEqual({ on: on.mine, registered: on.target, beside: beside.mine }, { on: true, registered: true, beside: false });
});
