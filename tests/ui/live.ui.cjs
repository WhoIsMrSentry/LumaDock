'use strict';
// What the island says by itself, in the real app: npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');
const { fakeMusic } = require('../../scripts/dev/fake-music.cjs');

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
    await app.stub({ 'spotify:control': { ok: true }, 'spotify:get-state': { ok: false } }); await app.eval('window.__refresh = refreshSpotify; refreshSpotify = async () => {}');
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

  await t.test('headphones off: the card plays on when you say so; a better microphone is one click away', async () => {
    const cast = news => app.main(`for (const w of require('electron').BrowserWindow.getAllWindows()) w.webContents.send('extras:sound-guard', ${JSON.stringify(news)})`);
    await app.stub({ 'extras:mic-switch': { ok: true, microphone: { name: 'Studio Microphone' } } });
    await cast({ what: 'paused' }); const off = await card(c => c.kind === 'warn', 'headphones'); assert.match(off.title, /Headphones/);
    await press(1); await gone(); await app.until(async () => (await app.calls('spotify:control')).at(-1)?.[0] === 'play', 2000, 'play anyway');
    await cast({ what: 'mic' }); await card(c => c.kind === 'warn' && /call/.test(c.title), 'the microphone');
    await press(1); await app.until(async () => (await app.calls('extras:mic-switch')).length === 1, 2000, 'switched'); await gone();
  });

  await t.test('the last minute of the sleep timer: more time, no after all, and the end of a video (nothing on this computer sleeps)', async () => {
    const state = () => app.eval('return ld.clocks.sleep.state'), ask = what => app.eval(`return ld.clocks.sleep.ask(${JSON.stringify(what)})`);
    await ask({ act: 'start', minutes: 1 }); const c = await card(x => x.kind === 'timer', 'going to sleep'); assert.match(c.sub, /in \d+ s/);
    await press(1); await gone(); assert.ok((await state()).left > 10 * 60000);
    await ask({ act: 'start', minutes: 1 }); await card(x => x.kind === 'timer', 'again'); await press(2); await gone(); assert.equal((await state()).on, false);
    assert.equal((await ask({ act: 'end' })).ok, false, 'nothing plays');
    const media = JSON.stringify(require('node:path').join(__dirname, '..', '..', 'src', 'main', 'media-watch-main.cjs'));
    await app.main(`const m = require(${media}); globalThis.__film = Date.now(); globalThis.__stopped = 0; globalThis.__was = [m.latest, m.positionNow, m.pauseAll];
      m.latest = () => ({ active: true, is_playing: true, title: 'Film', duration: 90000, rate: 1, source: 'chrome.exe', video: true }); m.positionNow = () => 86000 + Date.now() - globalThis.__film; m.pauseAll = async () => ++globalThis.__stopped`);
    assert.equal((await ask({ act: 'end' })).state.title, 'Film');
    await app.until(async () => !(await state()).on, 9000, 'the film is over'); assert.equal(await app.main('return globalThis.__stopped'), 1);
    await app.main(`const m = require(${media}); [m.latest, m.positionNow, m.pauseAll] = globalThis.__was`); await gone();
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

  const cast = (channel, data) => app.main(`for (const w of require('electron').BrowserWindow.getAllWindows()) w.webContents.send(${JSON.stringify(channel)}, ${JSON.stringify(data)})`);
  const quiet = async () => { await app.eval("spotifyState = { active: false, is_playing: false }; spotifyConnected = false; ld.live.close(); setMode('rest')"); await away(); await gone(); };
  await t.test('volume and brightness: a bar for what you change, and no word about a screen that follows the light', async () => {
    await quiet(); const level = () => app.eval('return __lumadockLevel()');
    await cast('extras:volume', { level: 30, muted: false }); await cast('extras:brightness', { level: 50 }); await app.until(async () => !(await level()), 4000, 'nothing to see');
    await cast('extras:volume', { level: 34, muted: false }); assert.deepEqual(await app.until(level, 2000, 'volume'), { kind: 'volume', value: 34, muted: false, from: 30 });
    await app.until(() => app.eval("return mode === 'compact'"), 2000, 'the small island'); await app.until(async () => !(await level()), 4000, 'it goes away');
    await cast('extras:brightness', { level: 52 }); await cast('extras:brightness', { level: 54 }); await app.sleep(250); assert.equal(await level(), null);
    await cast('extras:brightness', { level: 64 }); assert.deepEqual(await app.until(level, 2000, 'brightness'), { kind: 'brightness', value: 64, muted: false, from: 54 });
    await app.eval('__lumadockPrefs().volumeHud = false'); await app.until(async () => !(await level()), 4000, 'gone'); await cast('extras:volume', { level: 90, muted: false }); await app.sleep(250); assert.equal(await level(), null);
    await app.eval('__lumadockPrefs().volumeHud = true');
  });

  await t.test('copying is an activity of the island, and charging a card', async () => {
    await cast('extras:tray-busy', { count: 2, bytes: 5e8, folder: 'Backup', move: false });
    await app.until(() => app.eval("return __lumadockAlive().download && mode === 'compact'"), 3000, 'copying'); await cast('extras:tray-busy', null);
    await app.until(() => app.eval('return !__lumadockAlive().download'), 2000, 'copied');
    await app.eval('ld.live.news.charging(43, 58)'); const c = await card(c => c.kind === 'device', 'charging'); assert.deepEqual([c.title, c.sub], ['Charging', '43% · full in 58 min']); await quiet();
  });

  await t.test('an agent gives the character a face and says something, but only when you allow it', async () => {
    const face = () => app.eval('return __lumadockCharacter.decide()'), say = (reason, more = {}) => app.tool({ tool: 'notify', agent: 'codex', reason, ...more }), wear = name => app.tool({ tool: 'face', agent: 'claude', name, seconds: 20 });
    const allow = on => app.main(`return require('electron').app.lumadockMonitor.handlers['ai-monitor:tools-set']({ on: ${on} })`);
    assert.match((await wear('campfire')).error, /switched/); assert.notEqual((await face()).fx.play, 'campfire');
    await allow(true); assert.deepEqual(await wear('campfire'), { ok: true }); await app.until(async () => (await face()).fx.play === 'campfire', 2000, 'the face');
    // A question for you is more important than a costume.
    const open = app.hook({ session_id: 'tools', cwd: '/w/tools', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test' } }).catch(() => {});
    await app.until(async () => (await face()).fx.play !== 'campfire', 3000, 'the agent waits for you'); await card(c => c.kind === 'ask', 'the question'); await press(2); await open;
    await app.hook({ session_id: 'tools', hook_event_name: 'SessionEnd' }); await quiet();
    await wear('zen'); await app.until(async () => (await face()).fx.play === 'zen', 2000, 'another face'); await wear('neutral'); await app.until(async () => (await face()).fx.play !== 'zen', 2000, 'back to normal');
    await say('Saved C:\\Users\\jo\\plan.md <b>now</b>, token: abc123'); const c = await card(c => c.title === 'Codex says', 'the note'); assert.equal(c.sub, 'Saved plan.md <b>now</b>, token: •••'); await quiet();
    await app.eval('__lumadockPrefs().peekAi = false'); await app.sleep(2100); assert.equal((await say('Hello')).ok, true); await app.sleep(500); assert.equal(await shown(), null);
    await app.eval('__lumadockPrefs().peekAi = true'); await allow(false);
  });

  await t.test('the middle button plays and pauses; the line of the song fills up while it is sung', async () => {
    await app.eval('refreshSpotify = window.__refresh'); await fakeMusic(app); await app.eval('ld.live.close()'); await app.until(() => app.eval("return mode === 'compact' && Boolean(__lumadockGetActiveLyric())"), 6000, 'a line'); await gone();
    const presses = async () => (await app.calls('spotify:control')).filter(a => a[0] !== 'next').length, before = await presses();
    await cursor([430, 18]); await app.mouse('click', 430, 18, 'middle'); await app.until(async () => (await presses()) === before + 1, 2000, 'pause or play'); assert.equal(await app.eval('return mode'), 'compact');
    await cursor([20, 300]); await app.mouse('click', 20, 300, 'middle'); await app.sleep(300); assert.equal(await presses(), before + 1, 'not beside the island'); await away();
    const seen = await app.eval("const all = []; for (let i = 0; i < 34; i++) { const l = __lumadockGetActiveLyric(); if (l) all.push([l.key, l.part]); await new Promise(r => setTimeout(r, 60)); } return all");
    assert.ok(seen.length > 20, `${seen.length} times a line`); for (const [i, [key, part]] of seen.entries()) { assert.ok(part >= 0 && part <= 1); if (i && seen[i - 1][0] === key) assert.ok(part >= seen[i - 1][1] - 0.06, `${seen[i - 1][1]} → ${part}`); }
    assert.ok(new Set(seen.map(x => x[1])).size > 5, 'it moves');
  });

  assert.deepEqual([...new Set(app.errors)], []);
});
