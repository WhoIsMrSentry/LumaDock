'use strict';
// The page that explains a macOS permission before the system asks, on any computer: npm run test:ui
// (what the main process does with the answers: tests/mac.test.cjs)
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');

const SHOTS = process.env.LUMADOCK_SHOTS || '';

test('a permission is explained before macOS asks', { timeout: 120000 }, async t => {
  const app = await launch({ boot: 1200, prefs: { seasonal: false } });
  t.after(() => app.close());
  await app.main("const { screen } = require('electron'); screen.getCursorScreenPoint = () => ({ x: -4000, y: 10 });");
  await app.until(() => app.eval('return !window.__lumadockHelloBusy()'), 15000, 'the hello is over');
  await app.eval('window.__lumadockStayOpen = false; ld.live.close()');
  const ask = (id, kind, state = 'ask') => app.main(`for (const w of require('electron').BrowserWindow.getAllWindows()) w.webContents.send('permissions:show', ${JSON.stringify({ id, kind, state })})`);
  const root = "document.querySelector('.ld-island-page[data-view=permission]')";
  const text = () => app.eval(`return ${root}?.innerText || ''`), view = () => app.eval('return mode === "expanded" ? currentView : mode');
  const shows = what => app.until(async () => (await text()).includes(what), 4000, what);
  const press = act => app.click(`.ld-island-page[data-view=permission] [data-act=${act}]`);
  const answers = async () => (await app.calls('permissions:answer')).map(c => c[0]);
  const asked = (channel, kind) => app.until(async () => (await app.calls(channel)).some(c => c[0]?.kind === kind), 2000, `${channel} ${kind}`);

  await t.test('from the small island: it opens, says what for, and closes again on "Not now"', async () => {
    await app.stub({ 'permissions:answer': { ok: true, state: 'denied' } });
    await app.eval("setMode('rest')"); await ask(1, 'screen');
    await shows('May LumaDock look at your screen?'); await shows('Switch LumaDock on there');
    await app.sleep(700); if (SHOTS) await app.shot(`${SHOTS}/permission-ask.png`);
    await press('no'); await app.until(async () => (await view()) !== 'permission', 3000, 'closed');
    assert.deepEqual(await answers(), [{ id: 1, yes: false }]);
  });

  await t.test('allowed: back to the page you came from', async () => {
    await app.stub({ 'permissions:answer': { ok: true, state: 'granted' } });
    await app.eval("ld.pages.open('mixer')"); await app.until(async () => (await view()) === 'mixer', 3000, 'mixer');
    await ask(2, 'music'); await shows('May LumaDock control Spotify and Music?');
    await press('yes'); await app.until(async () => (await view()) === 'mixer', 3000, 'back on the mixer');
    assert.deepEqual((await answers()).at(-1), { id: 2, yes: true });
  });

  await t.test('refused: it says where to switch it on', async () => {
    await app.stub({ 'permissions:answer': { ok: true, state: 'denied' }, 'permissions:settings': { ok: true }, 'permissions:restart': { ok: true } });
    await ask(3, 'screen'); await shows('look at your screen'); await press('yes');
    await shows('Screen & System Audio Recording'); await app.sleep(300); if (SHOTS) await app.shot(`${SHOTS}/permission-off.png`);
    await press('settings'); await asked('permissions:settings', 'screen');
    await press('restart'); await app.until(async () => (await app.calls('permissions:restart')).length, 2000, 'restart');
  });

  await t.test('leaving the page is "Not now" too', async () => {
    await ask(4, 'downloads'); await shows('look into Downloads');
    await app.eval("ld.pages.open('tools')"); await app.until(async () => (await answers()).some(a => a.id === 4), 2000, 'an answer');
    assert.equal((await answers()).find(a => a.id === 4).yes, false);
  });

  await t.test('the mixer shows a player it may not turn down yet', async () => {
    await app.stub({ 'extras:audio-sessions': { ok: true, devices: [], sessions: [], locked: ['Spotify'], macPartialMixer: true }, 'permissions:need': { ok: true, granted: true } });
    await app.eval("ld.pages.open('home'); ld.pages.open('mixer')"); await app.until(() => app.eval("return document.querySelector('[data-view=mixer]').innerText.includes('Spotify is playing')"), 4000, 'locked');
    await app.click('.ld-island-page[data-view=mixer] [data-act=unlock]');
    await asked('permissions:need', 'music');
  });

  await t.test('Settings lists them on a Mac, and only there', async () => {
    let win = await app.settings('general'); await app.until(() => win.eval("return Boolean(document.querySelector('[data-key=block-shortcuts]'))"), 5000, 'general');
    assert.equal(await win.eval("return Boolean(document.querySelector('[data-key=block-permissions]'))"), false);
    await app.main(`const { ipcMain } = require('electron'), all = ipcMain._invokeHandlers, was = all.get('settings-app:get');
      all.set('settings-app:get', async (e, req) => { const r = await was(e, req); return r && 'platform' in r ? { ...r, platform: 'darwin' } : r; });`);
    await app.stub({ 'permissions:list': { ok: true, items: [{ kind: 'screen', state: 'granted' }, { kind: 'music', state: 'ask' }, { kind: 'camera', state: 'denied' }, { kind: 'microphone', state: 'ask' }, { kind: 'downloads', state: 'ask' }, { kind: 'clipboard', state: 'granted' }] },
      'permissions:request': { ok: true, state: 'granted' }, 'permissions:settings': { ok: true } });
    await win.eval("document.querySelector('[data-tab=home],[data-goto=home]')?.click()"); await app.sleep(300); win = await app.settings('general');
    await app.until(() => win.eval("return document.querySelectorAll('[data-key^=allow-]').length === 6"), 8000, 'six permissions');
    await win.eval("document.querySelector('[data-key=block-permissions]').scrollIntoView({ block: 'center' })"); await app.sleep(500); if (SHOTS) await win.shot(`${SHOTS}/permission-settings.png`);
    assert.match(await win.eval("return document.querySelector('[data-key=allow-screen]').innerText"), /Allowed/);
    await win.click('[data-key=allow-music] [data-act=allow]'); await app.until(() => win.eval("return /Allowed/.test(document.querySelector('[data-key=allow-music]').innerText)"), 3000, 'allowed now');
    await win.click('[data-key=allow-camera] [data-act=allow]'); await asked('permissions:settings', 'camera');
  });
  assert.deepEqual(app.errors.filter(e => !/net::ERR/.test(e)), []);
});
