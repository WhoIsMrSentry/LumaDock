'use strict';
// What the island says by itself, in the real app: npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');

test('messages of the island', { timeout: 150000 }, async t => {
  const app = await launch({ boot: 2000 });
  t.after(() => app.close());
  await app.stub({ 'github:summary': { ok: false } });

  await t.test('a test run cannot send Windows notifications', async () => {
    assert.equal(await app.main("return require('electron').Notification.isSupported()"), false);
    assert.notEqual(await app.eval("return typeof Notification === 'undefined' ? 'none' : Notification.permission"), 'granted');
    assert.equal(await app.eval("return new Promise(done => { try { const n = new Notification('test'); n.onshow = () => done('shown'); n.onerror = () => done('refused'); setTimeout(() => done('nothing'), 1500); } catch { done('refused'); } })"), 'refused');
  });

  await t.test('a test run does not use the GitHub account of the computer', async () => {
    const { hasGhCli, authSource } = await app.eval('return window.lumadock.githubConfigGet()');
    assert.deepEqual({ hasGhCli, gh: authSource === 'gh' }, { hasGhCli: false, gh: false });
  });

  const shown = () => app.eval("const c = document.querySelector('.ld-peek'); return ld.live.shown ? { kind: ld.live.shown.kind, title: c.querySelector('b').textContent, sub: c.querySelector('.pk-text span')?.textContent || '', code: c.querySelector('code')?.textContent || '', buttons: [...c.querySelectorAll('.pk-acts button')].map(b => b.getAttribute('aria-label') || b.textContent), mode, size: [Math.round(islandBounds.width), Math.round(islandBounds.height)] } : null");
  const card = (test, what) => app.until(async () => { const c = await shown(); return c && test(c) ? c : null; }, 6000, what);
  const gone = () => app.until(async () => !(await shown()), 6000, 'the card gone');
  const button = i => app.at(`.pk-acts button:nth-child(${i})`);
  const press = async i => { await app.sleep(650); const at = await button(i); await app.mouse('click', at.x, at.y); };
  // The island also hears where the real mouse is. Whoever runs this may be using it, so here it is wherever the test says.
  const cursor = at => app.main(`const { screen, BrowserWindow } = require('electron'), b = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/mascot.html')).getBounds();
    globalThis.__cursor = ${at ? `{ x: b.x + ${at[0]}, y: b.y + ${at[1]} }` : '{ x: b.x - 4000, y: b.y }'}; screen.getCursorScreenPoint = () => ({ ...globalThis.__cursor });`);
  const away = async () => { await cursor(null); await app.eval('pointer.known = false; pointer.x = -1; pointer.y = -1'); };
  await cursor(null);
  await app.eval('window.__lumadockStayOpen = false; ld.live.close()');
  await app.until(() => app.eval('return !window.__lumadockHelloBusy() && mode !== "expanded"'), 15000, 'the hello over');

  await t.test('achievements: one card for all of them, once, in the island and not in Windows', async () => {
    await app.eval("window.__sent = []; window.Notification = class { constructor(title) { __sent.push(title); } }; localStorage.removeItem('lumadock:badges')");
    const earned = "window.dispatchEvent(new CustomEvent('lumadock:github-stats', { detail: { currentStreak: 40, longestStreak: 40, totalContributions: 900, stargazers: [1], prs: [1] } }))";
    const before = await app.eval('return __lumadockLocker().badges');
    await app.eval(earned); await app.eval(earned);
    const now = await app.eval('return __lumadockLocker().badges');
    if (now > before) { const c = await card(c => c.kind === 'award', 'the card'); if (now - before > 1) assert.equal(c.title, `${now - before} achievements earned`); }
    await app.eval('ld.live.close()'); await gone();
    await app.eval(earned); await app.sleep(2200);
    assert.equal(await shown(), null, 'never twice');
    assert.deepEqual(await app.eval('return __sent'), []);
  });

  const song = (name, more = '') => app.eval(`spotifyConnected = true; spotifyState = { active: true, is_playing: true, progress_ms: 0, duration_ms: 200000, track: { id: 'x', name: ${JSON.stringify(name)}, artist: 'Someone', image_url: '' }${more} }; spotifySyncAt = performance.now()`);
  await t.test('a new song: the card, its buttons, and not again when the sources take turns', async () => {
    await app.stub({ 'spotify:control': { ok: true }, 'spotify:get-state': { ok: false } }); await app.eval('refreshSpotify = async () => {}');
    await song('First'); await app.sleep(500); await app.eval('ld.live.close()'); await song('Second (feat. X)');
    const c = await card(c => c.kind === 'song', 'the song card');
    assert.deepEqual([c.title, c.sub, c.mode, c.buttons.length], ['Second (feat. X)', 'Someone', 'compact', 3]);
    await press(3); await app.until(async () => (await app.calls('spotify:control')).some(a => a[0] === 'next'), 2000, 'next song');
    assert.equal((await shown())?.kind, 'song', 'it stays for the next press');
    await away(); await app.eval('ld.live.close()'); await gone();
    await song('Second'); await app.sleep(500); assert.equal(await shown(), null);
    await song('<img src=x onerror="window.__pwned=1">'); assert.match((await card(c => c.kind === 'song', 'odd name')).title, /^<img/);
    assert.equal(await app.eval('return window.__pwned || 0'), 0);
    await app.eval('ld.live.close()'); await gone();
  });

  await t.test('music and a timer: the second one stands beside the island, a click swaps them', async () => {
    await app.eval('__lumadockFocus.start(600)'); await app.sleep(1500);
    const pill = () => app.eval('return hit.splitPill ? { x: hit.splitPill.x + 10, y: hit.splitPill.y + hit.splitPill.height / 2, pick: hit.splitPill.pick } : null');
    const first = await app.until(pill, 4000, 'the second pill'); assert.equal(first.pick, 'timer');
    await app.mouse('click', first.x, first.y); await app.until(async () => (await pill())?.pick === 'media', 3000, 'swapped');
    assert.equal(await app.eval('return ld.live.picked()'), 'timer');
    await app.eval('__lumadockFocus.stop()'); await app.sleep(300);
    assert.equal(await app.eval('return ld.live.picked()'), '', 'the timer is over: back to the music');
    assert.equal(await shown(), null, 'you stopped it yourself: nothing to tell');
    await app.eval('spotifyState = { is_playing: false, track: null }; spotifyConnected = false'); await away();
  });

  await t.test('the end of a focus session: five more minutes, please', async () => {
    await app.eval('__lumadockFocus.start(1)');
    assert.deepEqual((await card(c => c.kind === 'timer', 'the timer card')).buttons, ['5 min more', 'OK']);
    await press(1); await gone(); const left = await app.eval('const l = __lumadockFocus.left(); __lumadockFocus.stop(); return l');
    assert.ok(left > 290000 && left <= 300000, String(left)); await away();
  });

  await t.test('permissions: answered on the card, but never by a click meant for something else, and nothing dangerous', async () => {
    const answer = p => p.then(r => r.text()).then(x => (x ? JSON.parse(x).hookSpecificOutput.decision.behavior : 'released'), () => 'closed');
    const ask = (id, command) => { const a = { done: null }; answer(app.hook({ session_id: id, cwd: '/w/' + id, hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command } })).then(x => { a.done = x; }); return a; };
    await app.eval("await window.lumadock.aiMonitorHooksInstall('claude')");
    await app.until(() => app.eval("return window.lumadock.aiMonitorGet().then(s => s.providers.find(p => p.provider === 'claudecode').connected)"), 9000, 'connected'); await app.sleep(400);
    const one = ask('shop', 'npm test'), c = await card(c => c.kind === 'ask', 'the permission card');
    assert.deepEqual([c.title, c.sub, c.code, c.buttons], ['Claude Code asks for permission', 'shop', 'npm test', ['Allow', 'Deny']]);
    await app.eval("ld.live.close()"); await gone(); assert.equal(one.done, null, 'closing the card answers nothing');
    await app.eval("window.lumadock.aiMonitorGet().then(s => { const p = s.providers.find(x => x.provider === 'claudecode'); ld.live.news.agent({ ...p, permission: p.permission || p.pending[0] }, () => true); })");
    await card(c => c.kind === 'ask', 'again'); const at = await button(1); await app.mouse('click', at.x, at.y); await app.sleep(300);
    assert.equal(one.done, null, 'too early to be meant'); await press(1);
    await app.until(() => one.done, 4000, 'answered'); assert.equal(one.done, 'allow'); await away(); await gone();
    const two = ask('shop', 'npm run build && rm -rf ~/projects'), d = await card(c => c.kind === 'ask', 'the dangerous one');
    assert.deepEqual(d.buttons, ['View', 'Deny']); await press(2); await app.until(() => two.done, 4000, 'denied'); assert.equal(two.done, 'deny');
    await away(); await gone();
  });

  await t.test('the mouse keeps a card open, a click on it opens its page, and the island does not unfold under it', async () => {
    await app.eval("ld.live.peek({ id: 'x', kind: 'note', ms: 1200, title: 'Hold', open: () => { window.__opened = 1; } })"); const c = await card(c => c.title === 'Hold', 'the card');
    await app.sleep(250); await cursor([430, 40]); await app.mouse('move', 430, 40); await app.sleep(1800);
    assert.deepEqual([(await shown())?.title, await app.eval('return mode')], ['Hold', 'compact'], JSON.stringify(c));
    await app.mouse('click', 430, 60); await gone(); assert.equal(await app.eval('return window.__opened'), 1);
    // The mouse still rests where the lower half of the card was: the island folds in once, and does not flutter.
    await app.eval("window.__modes = []; window.__watch = setInterval(() => { if (__modes.at(-1) !== mode) __modes.push(mode); }, 8)"); await app.sleep(900);
    assert.deepEqual(await app.eval('clearInterval(__watch); return __modes.filter((m, i) => i || m !== "compact")'), ['rest']);
    // It opens again for a mouse that went away and came back.
    await cursor([430, 300]); await app.sleep(200); await cursor([430, 18]); await app.until(() => app.eval("return mode !== 'rest'"), 3000, 'the island opens again'); await away();
    await app.eval("setMode('rest')"); await app.sleep(500);
  });

  await t.test('switched off: one line of text; in full screen: nothing', async () => {
    await app.eval("__lumadockPrefs().peek = false; ld.clocks.addTimer(0.01, 'Tea')");
    await app.until(() => app.eval("return /Tea/.test(__lumadockCompactMessage() || '')"), 5000, 'the line'); assert.equal(await shown(), null);
    await app.eval('__lumadockPrefs().peek = true; window.__lumadockFullscreenActive = true'); assert.equal(await app.eval('return ld.live.news.battery(12)'), false);
    await app.eval('window.__lumadockFullscreenActive = false');
  });

  assert.deepEqual([...new Set(app.errors)], []);
});
