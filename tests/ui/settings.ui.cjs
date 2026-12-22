'use strict';
// The Settings window next to the real island: npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');

const agents = (...on) => ({ ok: true, webMonitor: false, agentTools: on.includes('agentTools'), list: ['claudecode', 'codex', 'gemini', 'cursor', 'claude', 'chatgpt'].map(id => ({ id, on: on.includes(id), available: id !== 'gemini', soon: ['claude', 'chatgpt'].includes(id), state: on.includes(id) ? 'ready' : 'off', detail: '', project: '' })) });

test('the Settings window: options, search, shortcuts, language, connections and apps', { timeout: 120000 }, async t => {
  const app = await launch({ boot: 3000 });
  t.after(() => app.close());
  await app.stub({
    'settings-app:connections': agents('claudecode'), 'settings-app:connect': agents('claudecode', 'codex'),
    'settings-app:home': { ok: true, user: 'Ada', history: [{ at: Date.now() - 60000, agent: 'claude', name: 'Claude Code', project: 'site', prompt: 'Fix the login page', result: 'done', files: 2, seconds: 90 }] },
    'spotify:get-config': { ok: true, connected: false, isCustom: false, clientId: '', customPlaylists: [{ id: 'p1', name: 'Focus <b>mix</b>' }] }, 'spotify:connect': { ok: false, error: 'No answer from Spotify' },
    'github:config-get': { ok: true, username: '', hasToken: false, ghCliUser: '' }, 'github:summary': null, 'github:config-set': { ok: true }
  });
  const win = await app.settings('general');
  const real = () => app.eval('return __lumadockOptions.prefs()');
  const js = code => win.eval(`return ${code}`);
  const see = (code, what, ms = 4000) => app.until(() => js(`Boolean(${code})`), ms, what);
  const q = sel => `document.querySelector(${JSON.stringify(sel)})`;
  const saveBar = () => js(`${q('#savebar')}.classList.contains('on')`);
  const saved = async button => { await see(`!${q('#savebar')}.getAnimations().length`, 'the Save bar has slid in'); await win.click(button); await app.until(async () => !(await saveBar()), 4000, 'the Save bar goes away'); };
  const go = async (tab, sel) => { await win.click(`#nav [data-tab=${tab}]`); await see(q(sel), `${tab}: ${sel}`); await app.sleep(350); };
  const write = async (sel, text) => { await win.click(sel); await win.eval(`${q(sel)}.select()`); await win.type(text); };
  const combo = async (key, code, modifiers) => { for (const type of ['rawKeyDown', 'keyUp']) await win.send('Input.dispatchKeyEvent', { type, key, code, modifiers, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) }); };
  await see(q('[data-opt=lang]'), 'the General page', 8000);

  await t.test('the defaults are values the options know', async () => {
    assert.deepEqual(await app.eval("return LumaOptions.ALL.filter(o => o.store === 'prefs' && LumaOptions.check(o.key, __lumadockOptions.defaults[o.key]) === undefined).map(o => o.key)"), []);
  });

  await t.test('an option is a draft until Save; Cancel puts it back', async () => {
    await go('notify', '[data-opt=batteryWarn]');
    assert.equal(await saveBar(), false);
    const before = (await real()).batteryWarn;
    await win.click('[data-opt=batteryWarn]'); await app.until(saveBar, 3000, 'the Save bar');
    assert.equal((await real()).batteryWarn, before, 'the island has not changed yet');
    await win.click('[data-opt=batteryWarn]'); await app.until(async () => !(await saveBar()), 3000, 'back as it was: nothing to save');
    await win.click('[data-opt=warnAt] button[value="90"]'); await app.until(saveBar, 3000, 'the Save bar');
    await saved('#sbSave');
    assert.equal((await real()).warnAt, 90);
    await win.click('[data-opt=chimes]'); await app.until(saveBar, 3000, 'the Save bar'); const chimes = (await real()).chimes;
    await saved('#sbCancel');
    assert.equal((await real()).chimes, chimes); await see(`${q('[data-opt=chimes]')}.checked === ${chimes}`, 'the switch is back');
  });

  await t.test('the island page: the little screen follows, an option that needs another one waits, a wrong address is not taken', async () => {
    await go('island', '.screen__island');
    await win.click('[data-opt=islandStyle] button[value=glass]'); await win.click('[data-opt=alignment] button[value=right]');
    await see(`${q('.screen__island')}.dataset.look === 'glass' && ${q('.screen__island')}.dataset.place === 'right'`, 'the little screen');
    await win.click('[data-opt=fullscreenHide]'); await see(`${q('[data-opt=fullscreenQuiet]')}.hasAttribute('disabled')`, 'it hides anyway: staying small does not matter');
    await win.click('[data-opt=fullscreenHide]'); await see(`!${q('[data-opt=fullscreenQuiet]')}.hasAttribute('disabled')`, 'it matters again');
    await write('[data-opt=calendarUrl]', 'not an address'); await see(q('[data-key=calendarUrl].is-wrong'), 'the address is wrong');
    await write('[data-opt=calendarUrl]', ' '); await see(`!${q('[data-key=calendarUrl].is-wrong')}`, 'empty is fine');
    await win.eval("LumaSettings.go('island', 'calendarUrl')"); await app.sleep(600); assert.equal(await js('document.body.scrollTop + document.documentElement.scrollTop'), 0, 'only the page scrolls, not the window');
    await saved('#sbCancel');
    assert.equal((await real()).alignment, 'center');
  });

  await t.test('behaviour: status lights', async () => {
    await go('character', '[data-act=preset]');
    await win.click('[data-act=preset][data-id=contrast]'); await see(`${q('[data-act=preset][data-id=contrast]')}.getAttribute('aria-pressed') === 'true'`, 'the preset');
    await win.click('[data-act=colour][data-of=lightDone][data-colour="#c6e994"]'); await see(`!${q('[data-act=preset][aria-pressed=true]')}`, 'your own mix');
    await saved('#sbSave');
    const p = await real(); assert.deepEqual([p.lightBusy, p.lightDone, p.lightError], ['#ffb000', '#c6e994', '#ff5ac8']);
    assert.equal(await js("document.querySelectorAll('.badge').length"), 12);
  });

  await t.test('search finds an option anywhere, with the keyboard', async () => {
    await win.click('#search'); await win.type('confetti');
    await see(q('.nav__hit'), 'a result');
    await win.key('Enter'); await see(`${q('main')}.dataset.page === 'island' && ${q('[data-key=confetti].is-found')}`, 'the option lights up');
    await see(`${q('#nav [data-tab=island]')}.getAttribute('aria-current') === 'page' && ${q('#search')}.value === ''`, 'the menu is back');
    await win.click('#search'); await win.type('zzzz'); await see(q('.nav__none'), 'nothing found');
    await win.key('Escape'); await see(q('#nav [data-tab=home]'), 'the menu again');
  });

  await t.test('a new shortcut: press it, a taken one is refused, Delete turns it off', async () => {
    const keys = () => app.eval('return (await window.lumadock.shortcutsGet()).shortcuts');
    await go('general', '[data-act=record][data-id=sticky]');
    await win.click('[data-act=record][data-id=sticky]'); await see(q('.keys.is-live'), 'it listens');
    await combo('j', 'KeyJ', 1 | 2); // Alt + Ctrl
    await app.until(async () => (await keys()).sticky === 'CommandOrControl+Alt+J', 4000, 'the shortcut is kept');
    await see(`${q('[data-id=sticky]')}.innerText.replace(/\\s+/g, ' ').trim() === 'Ctrl Alt J'`, 'its keys');
    await win.click('[data-act=record][data-id=hide]'); await combo('j', 'KeyJ', 1 | 2); await see(q('[data-key=key-hide].is-wrong'), 'already used');
    await win.click('[data-act=record][data-id=sticky]'); await win.key('Delete'); await app.until(async () => (await keys()).sticky === '', 4000, 'off');
    await win.click('[data-act=record][data-id=sticky]'); await win.key('Escape'); await see(`!${q('.keys.is-live')}`, 'Escape stops listening');
    assert.equal(await saveBar(), false, 'shortcuts work at once');
  });

  await t.test('language and theme change at once', async () => {
    await win.click('[data-opt=lang] button[value=tr]'); await see(`${q('#title')}.textContent === 'Genel' && ${q('#nav [data-tab=home]')}.textContent === 'Ana Sayfa'`, 'Turkish');
    await app.until(async () => (await real()).lang === 'tr', 3000, 'the island too');
    await win.click('[data-opt=lang] button[value=en]'); await see(`${q('#title')}.textContent === 'General'`, 'English');
    await win.click('[data-opt=theme] button[value=light]'); await see("document.documentElement.dataset.theme === 'light'", 'light');
    await win.click('#themeBtn'); await see(`document.documentElement.dataset.theme === 'dark' && ${q('[data-opt=theme]')}.value === 'dark'`, 'dark, and the option knows');
    assert.equal(await saveBar(), false);
  });

  await t.test('connections: a switch, a hint, an error, and what you type survives a refresh', async () => {
    await go('connect', '[data-cx=codex]');
    assert.equal(await js(`${q('[data-cx=gemini]')}.hasAttribute('disabled')`), true, 'not on this computer');
    await win.click('[data-cx=codex]'); await see(q('[data-key=cx-codex] .note'), 'what to do next');
    assert.deepEqual((await app.calls('settings-app:connect')).at(-1), [{ id: 'codex', on: true }]);
    assert.equal(await js(`${q('[data-cx=agentTools]')}.checked`), false); await win.click('[data-cx=agentTools]'); await see(q('[data-key=cx-agentTools] .note'), 'that it is for new sessions');
    assert.deepEqual((await app.calls('settings-app:connect')).at(-1), [{ id: 'agentTools', on: true }]);
    await win.click('[data-act=spConnect]'); await see("document.body.innerText.includes('No answer from Spotify')", 'the error of Spotify');
    await win.click('[data-key=more-spotify] summary'); assert.equal(await js(`${q('.tag')}.firstChild.data`), 'Focus <b>mix</b>', 'names are only text');
    await win.eval("navigator.clipboard.writeText = async text => { window.__copied = text; }"); await win.click('[data-act=spCopy]'); await see("window.__copied === 'http://127.0.0.1:8888/callback'", 'the address to copy');
    await write('#spPlaylistUrlIn', 'half typed'); await win.eval('await LumaSettings.draw(); LumaSettings.load()'); await app.sleep(400);
    assert.deepEqual(await js(`[${q('#spPlaylistUrlIn')}.value, document.activeElement.id, ${q('[data-key=more-spotify]')}.open]`), ['half typed', 'spPlaylistUrlIn', true]);
  });

  await t.test('home shows what your AI did', async () => {
    await go('home', '.job'); assert.match(await js(`${q('#list')}.innerText`), /Ada[\s\S]*Fix the login page[\s\S]*Claude Code · site · 2 files/);
  });

  await t.test('an app you turn off leaves the island after Save', async () => {
    const there = () => app.eval("return ld.apps.list().some(a => a.id === 'weather')");
    await go('apps', '[data-app=weather]'); assert.equal(await js(`${q('[data-app=claude]')} === null`), true, 'the AI page always stays');
    await win.click('[data-app=weather]'); await app.until(saveBar, 3000, 'the Save bar'); assert.equal(await there(), true);
    await saved('#sbSave'); assert.equal(await there(), false);
    await win.click('[data-app=weather]'); await app.until(saveBar, 3000, 'the Save bar'); await saved('#sbSave'); assert.equal(await there(), true);
  });

  await t.test('chat: a service on this computer (like Ollama) can be used without a key', async () => {
    const asked = [], server = require('node:http').createServer((req, res) => { asked.push(req.url); res.setHeader('Content-Type', 'application/json'); res.end('{"data":[]}'); });
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const address = `http://127.0.0.1:${server.address().port}/v1`;
    try {
      await go('ai', '#aiBaseUrl');
      await write('#aiBaseUrl', 'http://example.com/v1'); await win.click('[data-act=save]'); await see("document.body.innerText.includes('http:// when the service runs on this computer')", 'an open address elsewhere is refused');
      await write('#aiBaseUrl', address); await write('#aiModelIn', 'llama3.2:3b'); await win.click('[data-act=save]');
      await app.until(async () => { const ai = await win.eval('return window.settingsApp.ai.get()'); return ai.selectedProvider === 'openai' && ai.openai.baseUrl === address && ai.openai.model === 'llama3.2:3b' && ai.openai.ready; }, 4000, 'saved');
      await see(`!${q('[data-act=test]')}.disabled`, 'ready for the test'); await win.click('[data-act=test]'); await app.until(async () => asked.includes('/v1/models'), 4000, 'the service was asked');
    } finally { server.close(); server.closeAllConnections(); }
  });

  await t.test('back to the defaults keeps your character and language', async () => {
    await app.eval("__lumadockOptions.save({ name: 'Pati' }, { quiet: true })");
    await go('general', '[data-act=reset]'); await win.click('[data-act=reset]'); await app.until(saveBar, 3000, 'the Save bar'); await saved('#sbSave');
    const p = await real(); assert.deepEqual([p.warnAt, p.lightBusy, p.name, p.lang], [80, '#ff9a1f', 'Pati', 'en']);
  });

  assert.deepEqual(app.errors, []);
});
