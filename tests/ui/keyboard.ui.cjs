'use strict';
// The real island with the keyboard alone: npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');
const { fakeMusic } = require('../../scripts/dev/fake-music.cjs');
const { stubs } = require('./tools-data.cjs');

const VIEWS = ['home', 'spotify', 'mixer', 'monitor', 'chat', 'relay', 'tray', 'clips', 'note', 'tools', 'focus', 'github', 'ports', 'devtools', 'vault', 'command', 'studio', 'mirror', 'net', 'weather', 'market', 'translate'];

test('the island with the keyboard alone', { timeout: 120000 }, async t => {
  const app = await launch({ boot: 1200, prefs: { seasonal: false } });
  t.after(() => app.close());
  await app.main("const { screen } = require('electron'); screen.getCursorScreenPoint = () => ({ x: -4000, y: 10 });");
  await app.stub(stubs); await app.stub({ 'settings:open': { ok: true } });
  await app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await app.until(() => app.eval('return !window.__lumadockHelloBusy()'), 15000, 'the hello is over');
  await app.eval("window.__lumadockStayOpen = false; window.__name = () => { const a = document.activeElement; return a === document.body ? '' : a.dataset.key || a.dataset.card || a.getAttribute('app') || a.getAttribute('aria-label') || a.textContent.trim(); }");
  const on = () => app.eval('return window.__name()'), view = () => app.eval("return mode === 'expanded' ? currentView : mode");
  const small = () => app.eval("return mode !== 'expanded'"); // with a meeting soon it stays middle-sized
  const open = async v => { await app.eval(`ld.pages.open('${v}'); window.__lumadockKeepOpen(4000)`); await app.until(() => app.eval(`return Boolean(document.querySelector('.ld-keys [aria-current]')) && currentView === '${v}'`), 4000, v); await app.sleep(350); };

  await t.test('Tab goes through the header first, with a name on every button', async () => {
    await open('home'); const seen = [];
    for (let i = 0; i < 10; i++) { await app.key('Tab'); seen.push(await on()); }
    assert.deepEqual(seen, ['sec_now', 'sec_media', 'sec_ai', 'sec_shelf', 'sec_tools', 'editWidgets', 'sound', 'settings', 'collapse', 'power']);
    assert.equal(await app.eval("return document.activeElement.getAttribute('aria-label')"), 'Quit LumaDock');
    let over; await app.until(async () => { over = await app.eval("const b = document.querySelector('[data-key=settings]').getBoundingClientRect(); return [b.x - hit.settings.x, b.y - hit.settings.y, b.width - hit.settings.width].map(Math.round)"); return !over.some(Boolean); }, 1500, 'the island has stopped moving').catch(() => {});
    assert.deepEqual(over, [0, 0, 0], 'the ring is around the drawn button');
    await app.key('Tab'); assert.ok(!(await app.eval("return Boolean(document.activeElement.closest('.ld-keys'))")), 'then comes the page');
  });
  await t.test('the volume listens to the arrows, and quitting asks first', async () => {
    await app.eval("document.querySelector('[data-key=sound]').focus()"); const before = await app.eval('return window.__lumadockVolume()');
    await app.key('ArrowLeft'); await app.key('ArrowLeft'); const after = await app.eval('return window.__lumadockVolume()');
    assert.ok(Math.abs(before - after - 0.1) < 0.001, `${before} → ${after}`); await app.key('ArrowRight'); await app.key('ArrowRight');
    await app.eval("document.querySelector('[data-key=power]').focus()"); await app.key('Enter'); await app.until(async () => (await on()) === 'quitNo', 2000, 'No has the focus');
    await app.key('Enter'); await app.sleep(150); assert.equal(await view(), 'home');
  });
  await t.test('sections: Ctrl+1 … 5, Ctrl+Tab, and Enter on a tab', async () => {
    for (const [n, want] of [[2, 'spotify'], [4, 'tray'], [5, 'tools'], [1, 'home']]) { await app.key(String(n), `Digit${n}`, { ctrl: true }); await app.sleep(80); assert.equal(await view(), want); }
    await app.key('Tab', 'Tab', { ctrl: true }); await app.sleep(80); assert.equal(await view(), 'spotify');
    await app.key('Tab', 'Tab', { ctrl: true, shift: true }); await app.sleep(80); assert.equal(await view(), 'home');
    await app.eval("document.querySelector('[data-key=sec_tools]').focus()"); await app.key('Enter'); await app.sleep(80); assert.equal(await view(), 'tools');
  });
  await t.test('arrows walk over the tiles, Enter opens one, Alt+Left goes back', async () => {
    await open('tools'); await app.eval("document.querySelector('ld-tile').focus()"); const first = await on();
    await app.key('ArrowRight'); const second = await on(); await app.key('ArrowDown'); const below = await on(); assert.equal(new Set([first, second, below]).size, 3, `${first}, ${second}, ${below}`);
    await app.key('ArrowUp'); assert.equal(await on(), second); await app.key('ArrowLeft'); assert.equal(await on(), first);
    await app.eval("document.querySelector('ld-tile[app=ports]').focus()"); await app.key('Enter'); await app.sleep(500);
    assert.equal(await view(), 'ports'); assert.ok(await app.eval("return document.activeElement.closest('.ld-island-page')?.dataset.view === 'ports'"), 'the focus came along');
    await app.key('ArrowLeft', 'ArrowLeft', { alt: true }); await app.sleep(100); assert.equal(await view(), 'tools');
  });
  await t.test('a card on the Now page is one stop, and stays it when the page draws itself again', async () => {
    await open('home'); await app.eval("document.querySelector('[data-card=focus]').focus()"); await app.key('Shift');
    await app.eval("document.querySelector('[data-card=focus] [data-focus]').focus()"); await app.key('Enter'); await app.sleep(700); // starts it: the button is a new one now
    assert.ok(await app.eval("return document.activeElement.matches('[data-focus]') && document.activeElement.isConnected"), 'still on the same button');
    await app.key('Enter'); await app.sleep(300); assert.equal(await app.eval('return window.__lumadockFocus.active()'), false);
    await app.eval("document.querySelector('[data-card=system]').focus()"); await app.key('Enter'); await app.sleep(300); assert.equal(await view(), 'net');
  });
  await t.test('it stays open while you use the keys, and Escape closes it', async () => {
    await open('tools'); await app.eval('window.__lumadockKeepOpen(0)'); await app.key('Tab'); await app.sleep(2500); assert.equal(await view(), 'tools', 'the mouse is far away');
    await app.key('Escape'); await app.until(small, 3000, 'closed'); await app.until(async () => (await on()) === '', 1000, 'nothing has the focus');
    assert.ok(await app.eval("return document.querySelector('.ld-keys').hidden"));
  });
  await t.test('the same shortcut: shows the page, hands it the keyboard, and closes it', async () => {
    await app.main("const { ipcMain } = require('electron'); globalThis.__keys = []; for (const c of ['island:focus', 'island:let-go']) { ipcMain.removeAllListeners(c); ipcMain.on(c, () => globalThis.__keys.push(c)); }");
    const press = () => app.main("require('electron').BrowserWindow.getAllWindows().find(w => /mascot/.test(w.webContents.getURL())).webContents.send('extras:shortcut', 'tray', true)"), asked = () => app.main('return globalThis.__keys');
    await app.eval('window.__front = false; document.hasFocus = () => window.__front'); // your own app has the keyboard (the real one is left alone)
    await press(); await app.sleep(1500); assert.equal(await view(), 'tray', 'and it does not fold away at once'); assert.deepEqual(await asked(), []);
    await press(); await app.sleep(300); assert.deepEqual(await asked(), ['island:focus']); await app.eval('window.__front = true'); await app.sleep(100);
    assert.ok(await app.eval("return document.activeElement.closest('.ld-island-page')?.dataset.view === 'tray'"), 'on the first thing of the page');
    await press(); await app.sleep(300); assert.ok(await small()); assert.deepEqual(await asked(), ['island:focus', 'island:let-go']); await app.eval('delete document.hasFocus');
  });
  await t.test('everything you can click can be reached with Tab, and has a name', async () => {
    await fakeMusic(app); await app.eval('window.__lumadockStayOpen = true');
    for (const v of VIEWS) {
      await app.eval(`ld.pages.open('${v}')`); await app.sleep(420);
      const bad = await app.eval(`const out = [], shown = n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden';
        const can = n => { for (let x = n; x && x !== document.body; x = x.parentElement) if (x.matches('button,a[href],input,select,textarea,label,summary,[tabindex]:not([tabindex="-1"])')) return true; return false; };
        for (const n of document.body.querySelectorAll('*')) if (n !== canvas && getComputedStyle(n).cursor === 'pointer' && shown(n) && !can(n)) out.push('not reachable: ' + n.outerHTML.slice(0, 120));
        for (const n of document.querySelectorAll('button,a[href],input,select,textarea,[tabindex]')) if (n.tabIndex >= 0 && shown(n) && !(n.getAttribute('aria-label') || n.title || n.textContent.trim() || n.placeholder || n.labels?.length)) out.push('no name: ' + n.outerHTML.slice(0, 120));
        return out;`);
      assert.deepEqual(bad, [], v);
    }
  });
  assert.deepEqual(app.errors, []);
});
