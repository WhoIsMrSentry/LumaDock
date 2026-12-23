'use strict';
// How often the real island draws: npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');
const { fakeMusic } = require('../../scripts/dev/fake-music.cjs');

test('the island draws only as often as there is something to see', { timeout: 90000 }, async t => {
  const app = await launch({ boot: 1500, prefs: { seasonal: false } });
  t.after(() => app.close());
  await app.main("const { screen } = require('electron'); globalThis.__mouse = { x: -4000, y: 10 }; screen.getCursorScreenPoint = () => globalThis.__mouse;");
  await app.until(() => app.eval('return !window.__lumadockHelloBusy() && mode !== "expanded"'), 15000, 'the hello is over');
  await app.eval("window.__lumadockStayOpen = false; ld.live.close(); setMode('rest')");
  const rate = async (ms = 2000) => { const [a, at] = await app.eval('return [ld.frame.count, performance.now()]'); await app.sleep(ms); const [b, end] = await app.eval('return [ld.frame.count, performance.now()]'); return (b - a) / ((end - at) / 1000); };

  await t.test('resting: a few pictures a second', async () => {
    await app.until(() => app.eval("return ld.frame.now === 'calm'"), 8000, 'calm');
    // It may still be settling, or the real mouse goes over it: what counts is how it is when nothing happens.
    const rates = []; for (let i = 0; i < 4; i++) rates.push(await rate(1500)); const r = Math.min(...rates);
    assert.ok(r > 5 && r < 24, `${rates.map(x => x.toFixed(0))} a second`);
  });
  await t.test('the mouse over it opens it as fast as before', async () => {
    const at = await app.main("const w = require('electron').BrowserWindow.getAllWindows().find(w => /mascot/.test(w.webContents.getURL())).getBounds(); globalThis.__mouse = { x: w.x + Math.round(w.width / 2), y: w.y + 12 }; return Date.now()");
    await app.until(() => app.eval("return mode === 'expanded' && visual.width > 700"), 2500, 'open'); assert.ok(Date.now() - at < 2500);
    await app.main('globalThis.__mouse = { x: -4000, y: 10 }'); await app.until(() => app.eval("return mode === 'rest'"), 9000, 'closed again');
  });
  await t.test('music: lively', async () => {
    await fakeMusic(app); await app.eval('ld.live.close()'); await app.sleep(1200); const r = await rate();
    assert.ok(r > 18 && r < 45, `${r.toFixed(0)} a second`);
  });
  await t.test('hidden: none at all, and back at once', async () => {
    await app.main("require('electron').app.lumadockHideTemporarily(20000)"); await app.sleep(400); assert.equal(Math.round(await rate(1500)), 0);
    await app.main("require('electron').app.lumadockEnsureVisible('test')"); await app.sleep(400); assert.ok(await rate(1000) > 10);
  });
  assert.deepEqual(app.errors, []);
});
