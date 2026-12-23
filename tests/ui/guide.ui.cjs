'use strict';
// The tour for someone new, in the real app: npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { launch } = require('../../scripts/dev/island.cjs');

test('the tour', { timeout: 100000 }, async t => {
  const app = await launch({ boot: 500, env: { LUMADOCK_GUIDE: '1' } });
  t.after(() => app.close());
  const step = () => app.eval('return ld.guide.step'), at = (id, ms = 5000) => app.until(async () => (await step()) === id, ms, `step ${id}`);
  const kept = () => JSON.parse(fs.readFileSync(path.join(app.profile, 'userData', 'guide.json'), 'utf8')).state;
  const spot = () => app.eval("const s = document.querySelector('.gd-spot'), r = s.getBoundingClientRect(); return s.hidden ? null : { x: r.x + r.width / 2, y: r.y + r.height / 2, press: s.classList.contains('is-press') }");
  /** The light has arrived on this button of the header. */
  const lit = id => app.until(async () => { const s = await spot(), h = await app.eval(`const h = hit['${id}']; return h && { x: h.x + h.width / 2, y: h.y + h.height / 2 }`); return s && h && Math.abs(s.x - h.x) < 3 && Math.abs(s.y - h.y) < 4; }, 4000, `the light on ${id}`);
  /** The card glides to its next place: it has arrived when it stays where it is. */
  const settled = async () => { let was = ''; await app.until(async () => { await app.sleep(120); const now = await app.eval("const r = document.querySelector('.gd-card').getBoundingClientRect(); return `${r.x},${r.y}`"), same = now === was; was = now; return same; }, 4000, 'the card is there'); };
  const primary = async () => { await settled(); await app.click('.gd-card footer .ld-btn--primary'); };

  await t.test('it starts by itself after the hello, and nothing else can be pressed', async () => {
    await at('hello', 20000); assert.equal(kept(), 'new'); await app.sleep(500);
    const tools = await app.eval('return { x: hit.sec_tools.x + 20, y: hit.sec_tools.y + 10 }'); await app.mouse('click', tools.x, tools.y); await app.sleep(150);
    assert.deepEqual([await step(), await app.eval('return currentView')], ['hello', 'home']);
    await primary(); await at('now'); await lit('editWidgets'); await app.click('.gd-spot'); await at('character');
    assert.equal(await app.eval('return Boolean(__lumadockHomeEditing())'), false, 'it only told about it');
    await primary(); await at('media');
  });

  await t.test('the glowing place really opens, then the light moves on', async () => {
    for (const [id, view, next] of [['media', 'spotify', 'ai'], ['ai', 'monitor', 'shelf'], ['shelf', 'tray', 'tools'], ['tools', 'tools', 'search']]) {
      await at(id); await lit('sec_' + id); assert.equal((await spot()).press, true);
      await app.click('.gd-spot'); await app.until(() => app.eval(`return currentView === '${view}' && document.querySelector('.ld-guide').classList.contains('is-showing')`), 1500, `${view} is open and can be seen`);
      await at(next);
    }
  });

  await t.test('the card is always inside the island and never over the glowing place', async () => {
    await app.eval("ld.guide.stop(); ld.guide.start()"); await app.sleep(300);
    for (const id of await app.eval('return ld.guide.STEPS')) {
      await at(id); await app.sleep(650);
      const r = await app.eval("const box = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }, s = document.querySelector('.gd-spot'); return { card: box(document.querySelector('.gd-card')), spot: s.hidden ? null : box(s), island: { l: islandBounds.x, r: islandBounds.x + islandBounds.width, b: islandBounds.height } }");
      assert.ok(r.card.l >= r.island.l && r.card.r <= r.island.r && r.card.b <= r.island.b && r.card.t >= 36, `${id}: ${JSON.stringify(r)}`);
      if (r.spot) assert.ok(r.card.l >= r.spot.r || r.card.r <= r.spot.l || r.card.t >= r.spot.b, `${id} covers the light: ${JSON.stringify(r)}`);
      if (id !== 'end') await app.key('ArrowRight');
    }
  });

  await t.test('with the keyboard: Tab stays in it, back, and Esc ends it for good', async () => {
    await app.key('ArrowLeft'); await at('settings'); for (let i = 0; i < 5; i++) { await app.key('Tab'); assert.equal(await app.eval("return Boolean(document.activeElement.closest('.gd-card'))"), true); }
    await app.key('Digit3', 'Digit3', { ctrl: true }); await app.sleep(150); assert.notEqual(await app.eval('return currentView'), 'monitor', 'no other shortcuts now');
    await app.key('Escape'); await at(''); assert.equal(await app.eval("return document.querySelector('.ld-guide').hidden && mode === 'expanded'"), true); await app.until(() => kept() === 'done', 2000, 'remembered');
  });

  await t.test('again from Settings; folded in, it waits and goes on where it was; the last button opens the connections', async () => {
    const win = await app.settings('home'); await win.click('[data-act=guide]'); await at('hello'); await primary(); await at('now');
    await app.eval("setMode('rest')"); await app.until(() => app.eval("return document.querySelector('.ld-guide').hidden"), 2000, 'out of the way'); assert.equal(await step(), 'now');
    await app.eval("setMode('expanded')"); await app.until(() => app.eval("return !document.querySelector('.ld-guide').hidden"), 2000, 'it is back');
    await app.eval("document.documentElement.dataset.motion = 'reduced'"); for (const id of ['character', 'media', 'ai', 'shelf', 'tools', 'search', 'settings', 'end']) { await app.key('ArrowRight'); await at(id); }
    await settled(); await app.click('.gd-card [data-do=connect]'); await at(''); await app.until(() => win.eval("return LumaSettings.tab() === 'connect'"), 4000, 'the connections');
  });
  assert.deepEqual(app.errors, []);
});
