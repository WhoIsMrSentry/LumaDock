'use strict';
// The character living on the taskbar, in the real app: npm run test:ui (needs a screen; not part of npm test).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { launch } = require('../../scripts/dev/island.cjs');

test('the character on the taskbar', { timeout: 120000 }, async t => {
  const app = await launch({ boot: 1500, prefs: { seasonal: false } });
  t.after(() => app.close());
  const WIN = name => `const { BrowserWindow, screen } = require('electron'); const w = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('${name}'));`;
  const page = (js, name = '/desk.html') => app.main(`${WIN(name)} return w ? w.webContents.executeJavaScript(${JSON.stringify(js)}) : null`);
  const brain = js => page(`(() => { const D = __lumadockDesk, b = D.brain; return ${js}; })()`);
  const where = () => app.eval('return ld.desk.where'), at = w => app.until(async () => (await where()) === w, 9000, w);
  // A cursor of its own: the real one stays yours.
  const cursor = (x, y) => app.main(`${WIN('/desk.html')} globalThis.__cursor = { x: ${x}, y: ${y} }; screen.getCursorScreenPoint = () => ({ ...globalThis.__cursor });`);
  // The real mouse never gets into these windows while the test runs: its button is not down, so moving it would mean "let go".
  const closed = name => app.main(`${WIN(name)} globalThis.__in ||= []; w.setIgnoreMouseEvents(true); w.setIgnoreMouseEvents = (through, how) => { globalThis.__in.push(!through); if (how?.forward) globalThis.__forwarded = true; };`);
  const mouse = (type, x, y, more = {}) => app.main(`${WIN('/desk.html')} w.webContents.sendInputEvent(${JSON.stringify({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: type === 'mouseMove' ? 0 : 1, ...more })})`);
  const spot = async () => { const s = await brain('({ x: b.x, y: innerHeight - D.figure.size * 0.45 })'), o = await app.main(`${WIN('/desk.html')} return w.getBounds()`); return { ...s, sx: o.x + s.x, sy: o.y + s.y, o }; };
  /** What sendInputEvent cannot see: whether Windows would give this window a click at all. 3: yes, and it does not take the keyboard. */
  const takesClicks = async () => { if (process.platform !== 'win32') return 3; const id = await app.main(`${WIN('/desk.html')} return w.getNativeWindowHandle().readInt32LE(0)`);
    return new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, '../../scripts/dev/clicks.ps1'), '-Window', String(id)], { windowsHide: true, timeout: 15000 }, (error, out) => (error ? reject(error) : resolve(Number(out))))); };
  await app.until(() => app.eval('return !window.__lumadockHelloBusy()'), 15000, 'the hello over');
  const work = await app.main("return require('electron').screen.getPrimaryDisplay().workArea");
  await cursor(work.x + 40, work.y + 300);

  await t.test('the very first time you pick it up, while its window still loads: you see it in your hand', async () => {
    await cursor(work.x + 500, work.y + 420); await app.eval("__lumadockBuddyOut(true); __lumadockDeskSend(); lumadock.buddyGrab({ lang: 'en' })"); const from = Date.now();
    for (const name of ['/buddy.html', '/desk.html']) { await app.until(() => app.main(`${WIN(name)} return Boolean(w)`), 2000, name);
      if (process.platform === 'win32') assert.ok(await app.main(`${WIN(name)} return w.getOpacity()`) < 1, `${name} would stop the island under it from drawing`); // see buddy-main.cjs
      await closed(name);
    }
    const seen = () => page('({ mode, alpha, x: P.x, y: P.y, wide: robo.width })', '/buddy.html');
    await app.until(async () => { const s = await seen().catch(() => null); return s?.mode === 'carry' && s.alpha === 1 && s.wide > 0; }, 3000, 'in your hand'); t.diagnostic(`visible after ${Date.now() - from} ms`);
    await cursor(work.x + 520, work.y + 460); await app.until(async () => { const s = await seen(); return Math.abs(s.x - 520) < 4 && Math.abs(s.y - 460) < 4; }, 2000, 'it follows');
    const top = await app.main(`${WIN('/mascot.html')} return w.getBounds()`); await cursor(top.x + top.width / 2, top.y + 20); await app.sleep(150); await page('buddy.letGo()', '/buddy.html');
    await app.until(() => app.eval('return !__lumadockCarried()'), 3000, 'home'); await cursor(work.x + 40, work.y + 300);
  });

  await t.test('out with the button on the Now page: it falls from the island and stands on the taskbar', async () => {
    await app.eval("ld.pages.open('home')"); await app.sleep(700); await app.click('[data-out]'); await at('desk');
    const w = await app.main(`${WIN('/desk.html')} return { visible: w.isVisible(), focusable: w.isFocusable(), b: w.getBounds() }`);
    assert.deepEqual([w.visible, w.focusable], [true, false]); assert.equal(w.b.y + w.b.height, work.y + work.height, 'on the taskbar');
    assert.deepEqual(await app.eval("return [__lumadockCarried(), __lumadockPrefs().desk, JSON.parse(localStorage.getItem('lumadock:prefs')).desk, document.querySelector('.now-stage').classList.contains('is-away')]"), [true, true, true, true]);
    await app.until(() => app.main(`${WIN('/buddy.html')} return !w.isVisible()`), 2000, 'only one of it');
    assert.equal(await brain('D.figure.size'), 128); assert.equal(await takesClicks(), 3, 'it gets your clicks');
  });

  await t.test('clicks go through, except on the character', async () => {
    await app.eval('__lumadockPrefs().deskWalk = false'); await app.sleep(300); await brain("b.place(500), 0"); await app.sleep(300);
    await app.main('globalThis.__in = []'); const s = await spot(); await cursor(s.sx, s.sy); await app.sleep(200); await cursor(s.sx + 300, s.sy); await app.sleep(200);
    assert.deepEqual(await app.main('return globalThis.__in'), [true, false]);
  });

  await t.test('a click: it jumps; clicking on and on: dizzy', async () => {
    const s = await spot(); const click = async () => { await mouse('mouseDown', s.x, s.y); await mouse('mouseUp', s.x, s.y); };
    await click(); await app.until(async () => (await brain('b.act')) === 'happy', 1500, 'happy'); assert.ok(await brain('b.pose().h > 0 || b.act === "happy"'));
    for (let i = 0; i < 4; i++) { await click(); await app.sleep(60); }
    await app.until(async () => (await brain('b.act')) === 'dizzy', 1500, 'dizzy');
  });

  await t.test('it says what the live card says, never what is asked, and a click opens it', async () => {
    await app.eval("window.__lumadockStayOpen = false; setMode('rest')"); await app.sleep(500);
    await app.eval("window.__seen = 0; ld.live.news.agent({ provider: 'claudecode', name: 'Claude Code', sessionId: 's', state: 'question', source: { title: 'shop' }, permission: { id: 'r', tool: 'Bash', what: 'deploy --token abc', full: 'deploy --token abc', kind: 'tool', run: 'bash', level: '' } }, () => true); const open = __lumadockOpenAgent; __lumadockOpenAgent = p => { __seen = p; }; setTimeout(() => { __lumadockOpenAgent = open; }, 4000)");
    const text = await app.until(() => page("(() => { const b = document.getElementById('bubble'); return b.classList.contains('is-in') && b.textContent; })()"), 3000, 'the bubble');
    assert.equal(text, 'Claude Code asks for permission'); assert.ok(!(await brain('JSON.stringify(D.state)')).includes('abc'), 'the command stays in the island'); await app.sleep(300);
    const b = await page("(() => { const r = document.getElementById('bubble').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
    await mouse('mouseDown', b.x, b.y); await mouse('mouseUp', b.x, b.y);
    assert.equal(await app.until(() => app.eval('return __seen'), 2000, 'opened'), 'claudecode'); assert.equal(await app.eval('return ld.live.shown'), null);
  });

  await t.test('carried to another place on the taskbar', async () => {
    const s = await spot(), to = { x: work.x + work.width * 0.6, y: work.y + work.height - 40 };
    await mouse('mouseDown', s.x, s.y); await mouse('mouseMove', s.x + 20, s.y - 20, { modifiers: ['leftButtonDown'] });
    await app.until(() => app.main(`${WIN('/buddy.html')} return w.isVisible()`), 2000, 'in your hand');
    // A move without the button, from before it was picked up, is not letting go. (Windows sent those all the time: you could not carry it.)
    await app.main(`${WIN('/buddy.html')} w.webContents.sendInputEvent({ type: 'mouseMove', x: 400, y: 400 })`); await cursor(to.x, to.y); await app.sleep(350); assert.equal(await page('mode', '/buddy.html'), 'carry');
    assert.equal(await app.main('return Boolean(globalThis.__forwarded)'), false);
    await mouse('mouseUp', s.x + 20, s.y - 20);
    await app.until(async () => (await brain('D.shown')) && Math.abs((await spot()).sx - to.x) < 90, 5000, 'standing at the new place');
    await app.until(() => app.main(`${WIN('/buddy.html')} return !w.isVisible()`), 2000, 'the layer gone'); assert.equal(await where(), 'desk');
  });

  await t.test('brought to the island: it goes home; dragged out of the island and let go at the bottom: it stays', async () => {
    const island = await app.main(`${WIN('/mascot.html')} return w.getBounds()`), top = { x: island.x + island.width / 2, y: island.y + 20 };
    const s = await spot(); await mouse('mouseDown', s.x, s.y); await mouse('mouseMove', s.x + 20, s.y - 20, { modifiers: ['leftButtonDown'] });
    await app.until(() => app.main(`${WIN('/buddy.html')} return w.isVisible()`), 2000, 'in your hand'); await cursor(top.x, top.y); await app.sleep(250);
    await mouse('mouseUp', s.x + 20, s.y - 20); await at('island'); assert.equal(await app.eval('return __lumadockPrefs().desk'), false);
    await app.until(() => app.main(`${WIN('/buddy.html')} return !w.isVisible()`), 3000, 'inside');
    await app.eval("__lumadockBuddyOut(true); __lumadockDeskSend(); lumadock.buddyGrab({ lang: 'en' })"); // what pulling it out does (buddy-ui.js)
    await cursor(work.x + 600, work.y + work.height - 30); await app.sleep(300);
    await page('buddy.letGo()', '/buddy.html'); await at('desk'); assert.equal(await app.eval('return __lumadockPrefs().desk'), true);
    assert.ok(Math.abs((await spot()).sx - (work.x + 600)) < 90); assert.equal(await takesClicks(), 3, 'also after it was at home');
  });

  await t.test('picked up and let go at once: it is still there', async () => {
    const s = await spot(); await cursor(s.sx, work.y + work.height - 6); await mouse('mouseDown', s.x, s.y); await mouse('mouseMove', s.x + 20, s.y - 5, { modifiers: ['leftButtonDown'] }); await mouse('mouseUp', s.x + 20, s.y - 5);
    await app.sleep(1200); assert.deepEqual([await where(), await brain('D.shown')], ['desk', true]);
    await app.until(() => app.main(`${WIN('/buddy.html')} return !w.isVisible()`), 2000, 'only one of it');
  });

  await t.test('pulled out of the Now page with the mouse, where a page lies over the picture; clicks there are pokes', async () => {
    await app.eval('ld.desk.call()'); await at('island'); await app.eval("window.__lumadockStayOpen = true; ld.pages.open('home')"); await app.sleep(800);
    const g = await app.eval('return { x: hit.ghost.x + hit.ghost.width / 2, y: hit.ghost.y + hit.ghost.height / 2 }');
    for (let i = 0; i < 6; i++) await app.mouse('click', g.x, g.y);
    await app.until(() => app.eval("return __lumadockCompactMessage() === __lumadockT('fun.pokeDizzy')"), 1500, 'dizzy');
    await cursor(work.x + 900, work.y + work.height - 30);
    await app.mouse('down', g.x, g.y); await app.mouse('move', g.x + 20, g.y + 20);
    await app.until(() => app.main(`${WIN('/buddy.html')} return w.isVisible()`), 2000, 'in your hand'); await app.sleep(250);
    await page('buddy.letGo()', '/buddy.html'); await app.mouse('up', g.x + 20, g.y + 20); await at('desk');
  });

  await t.test('the island is loaded again: it still stands there, and the island knows', async () => {
    await app.send('Page.reload'); await app.sleep(1500);
    await app.until(() => app.eval("return typeof introFinished !== 'undefined' && introFinished && window.ld?.desk?.where === 'desk'").catch(() => false), 9000, 'the island knows');
    assert.equal(await app.eval('return __lumadockCarried()'), true); assert.equal(await brain('D.shown'), true);
  });

  await t.test('away while something fills the screen, and back afterwards', async () => {
    const visible = () => app.main(`${WIN('/desk.html')} return w.isVisible()`), full = on => app.main(`require('electron').app.emit('lumadock-fullscreen', ${on})`);
    await full(true); assert.equal(await visible(), false); await full(false); assert.equal(await visible(), true); await app.sleep(200);
    assert.equal(await takesClicks(), 3, 'and it gets your clicks again'); // it did not: the menu and carrying were dead from then on
    // Meanwhile it sits in the island: it is never nowhere.
    await app.eval('__lumadockFullscreenActive = true'); assert.equal(await app.eval('return __lumadockCarried()'), false);
    await app.eval('__lumadockFullscreenActive = false'); assert.equal(await app.eval('return __lumadockCarried()'), true);
  });

  await t.test('it stays in front of your windows: pushed back or hidden, it is there again a moment later', async () => {
    const front = () => app.main(`${WIN('/desk.html')} return Boolean(w) && w.isVisible() && w.isAlwaysOnTop()`);
    await app.main(`${WIN('/desk.html')} w.setAlwaysOnTop(false)`); assert.equal(await front(), false); await app.until(front, 2500, 'in front again');
    await app.main(`${WIN('/desk.html')} w.hide()`); assert.equal(await front(), false); await app.until(front, 2500, 'visible again'); await app.sleep(200); assert.equal(await takesClicks(), 3);
  });

  await t.test('its window is gone: it stands there again; gone once more: it is back in the island', async () => {
    const gone = () => app.main(`${WIN('/desk.html')} w.destroy()`);
    await gone(); await app.until(async () => (await page('__lumadockDesk.shown').catch(() => false)) === true, 6000, 'there again'); assert.equal(await where(), 'desk');
    await gone(); await at('island'); assert.deepEqual(await app.eval('return [__lumadockCarried(), __lumadockPrefs().desk]'), [false, false]);
    await cursor(work.x + 40, work.y + 300); await app.eval('ld.desk.send()'); await at('desk'); await closed('/desk.html'); // out again for what follows
  });

  await t.test('its menu: walk around, and back into the island', async () => {
    const open = () => page("document.getElementById('figure').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })), [...document.querySelectorAll('#menu button')].map(b => b.dataset.id)");
    assert.deepEqual(await open(), ['chat', 'open', 'roam', 'studio', 'home']);
    await page("document.querySelector('#menu [data-id=roam]').click()"); await app.until(() => app.eval('return __lumadockPrefs().deskWalk'), 2000, 'walks');
    await open(); await page("document.querySelector('#menu [data-id=home]').click()"); await at('island');
    assert.deepEqual(await app.eval('return [__lumadockCarried(), __lumadockPrefs().desk]'), [false, false]);
    await app.until(() => app.main(`${WIN('/desk.html')} return !w.isVisible()`), 2000, 'nobody left on the taskbar');
  });

  assert.deepEqual([...new Set(app.errors)], []);
});
