'use strict';
// The Shelf section in the real app, with real files and real drags (sent through the browser engine): npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { launch } = require('../../scripts/dev/island.cjs');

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
    const r = await app.eval(`const p = ${JSON.stringify(secret)}, out = {}; for (const [k, call] of Object.entries({ open: () => lumadock.trayOpen(p), reveal: () => lumadock.trayReveal(p), path: () => lumadock.trayCopyPath([p]), copy: () => lumadock.trayCopyTo([p]), zip: () => lumadock.mediaZip([p]), convert: () => lumadock.mediaConvert(p, 'compress'), share: () => lumadock.lanShareStart([p]) })) out[k] = (await call().catch(() => ({ ok: false }))).ok; return out`);
    assert.deepEqual(r, { open: false, reveal: false, path: false, copy: false, zip: false, convert: false, share: false });
  });

  await t.test('copying into a folder keeps what is there', async () => {
    fs.writeFileSync(path.join(folder, 'b.txt'), 'mine');
    await app.main(`require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [${JSON.stringify(folder)}] })`);
    await app.eval(`await __lumadockShelf.copyTo([${JSON.stringify(b)}])`);
    assert.deepEqual(fs.readdirSync(folder).sort(), ['b (2).txt', 'b.txt']); assert.equal(fs.readFileSync(path.join(folder, 'b.txt'), 'utf8'), 'mine');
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
    await app.click('[data-pick=view] button[value=tray]'); await app.click('[data-pick=view] button[value=clips]'); await app.until(() => app.at('.sh-clip__main[data-id="2"]'), 3000, 'the list');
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
