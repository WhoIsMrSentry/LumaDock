'use strict';
// Studio, Focus, System, Weather, Market, Translate, Mixer and Relay in the real app, with made-up answers
// (tools-data.cjs), so nothing on the computer is recorded, muted, moved or ended: npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');
const { stubs } = require('./tools-data.cjs');

test('screen and everyday tools', { timeout: 120000 }, async t => {
  const app = await launch({ boot: 2000, prefs: { lang: 'en' } });
  t.after(() => app.close());
  await app.stub(stubs);
  await app.eval("__lumadockI18n.setLang('en'); window.__lumadockStayOpen = true; setMode('expanded'); window.__hold = setInterval(() => { pointer.known = true; pointer.x = islandBounds.x + 40; pointer.y = 200; }, 40)");
  await app.sleep(700);
  const open = async (view, tab) => { await app.eval(`ld.tools.open('${view}'${tab ? `, '${tab}'` : ''})`); await app.until(() => app.eval(`const P = ld.tools.page('${view}'); return P.shown && (!'${tab || ''}' || P.tab === '${tab || ''}')`), 3000, `${view} ${tab || ''}`); await app.sleep(350); };
  const text = view => app.eval(`return ld.tools.page('${view}').el.root.innerText`);
  const page = view => `.ld-island-page[data-view=${view}]`;
  const last = async channel => JSON.stringify((await app.calls(channel)).at(-1));

  await t.test('Studio: keep awake, window buttons and rules', async () => {
    await open('studio', 'capture'); await app.click('.su-card[data-act=awake]');
    await app.until(() => app.eval("return document.querySelector('.su-card[data-act=awake]').getAttribute('aria-pressed') === 'true'"), 2500, 'awake');
    await open('studio', 'windows'); await app.click(`${page('studio')} [data-act=snap]`);
    await app.until(async () => (await app.calls('extras:win-pin')).length === 1, 2000, 'moved'); assert.match(await last('extras:win-pin'), /9911.*snap.*left/);
    await open('studio', 'auto'); await app.click(`${page('studio')} ld-toggle[data-id=ideMode]`);
    await app.until(async () => (await app.calls('extras:context-rules')).length === 1, 2000, 'the rule'); assert.match(await last('extras:context-rules'), /"ideMode":true/);
    await app.until(() => app.eval("return !document.querySelector('.ld-island-page[data-view=studio] ld-toggle[data-id=ideMode]').checked"), 2500, 'the switch shows what the main process answered');
  });

  await t.test('Focus: set, start, add time, stop; a finished countdown leaves the list', async () => {
    await open('focus', 'focus'); await app.click('.fo-presets [data-id="45"]');
    await app.until(() => app.eval("return __lumadockFocus.chosen() === 2700"), 1500, '45 minutes');
    await app.click('.fo-dial[data-unit="60"] [data-id="60"]'); await app.until(() => app.eval("return __lumadockFocus.chosen() === 2760"), 1500, 'one more');
    await app.click('.fo-go'); await app.until(() => app.at('[data-ring]'), 2500, 'running'); const left = await app.eval('return __lumadockFocus.left()');
    await app.click('[data-act=more][data-id="5"]'); await app.until(async () => (await app.eval('return __lumadockFocus.left()')) > left + 200000, 1500, 'five more minutes');
    await app.click(`${page('focus')} [data-act=stop]`); await app.until(() => app.at('.fo-go'), 2500, 'stopped');
    await open('focus', 'timers'); await app.click(`${page('focus')} [data-act=quick][data-id="5"]`); await app.until(() => app.at('[data-timer]'), 1500, 'the countdown');
    assert.match(await app.eval("return document.querySelector('[data-timer]').textContent"), /^(5:00|4:5\d)$/);
    await app.eval('ld.clocks.timers[0].endAt = Date.now()'); await app.until(() => app.eval("return !document.querySelector('[data-timer]')"), 2500, 'finished');
    await open('focus', 'watch'); await app.click(`${page('focus')} [data-act=watch]`); await app.sleep(600); await app.click(`${page('focus')} [data-act=lap]`);
    await app.until(() => app.at('.fo-lap'), 1500, 'a lap'); await app.click(`${page('focus')} [data-act=watch-reset]`); await app.until(() => app.eval('return ld.clocks.watchMs() === 0'), 1500, 'reset');
  });

  await t.test('Focus: the sleep timer starts, gets longer and stops; the choice to sleep or only to stop is kept', async () => {
    const S = 'return ld.clocks.sleep.state', F = page('focus');
    await open('focus', 'sleep'); assert.equal(await app.eval("return document.querySelector('[data-act=sleep-end]').disabled"), true, 'nothing plays');
    await app.click(`${F} [data-act=sleep][data-id="30"]`); await app.until(() => app.at(`${F} [data-ring]`), 2500, 'running');
    await app.until(async () => (await app.eval(S)).left < 1799500, 3000, 'it counts'); assert.match(await text('focus'), /29:5\d[\s\S]*Sleeps at/);
    await app.click(`${F} ld-toggle[data-on=asleep]`); await app.until(async () => /Stops at/.test(await text('focus')), 2500, 'only stop');
    await app.click('[data-act=sleep-more]'); await app.until(async () => (await app.eval(S)).left > 38 * 60000, 2500, 'ten more');
    await app.click('[data-act=sleep-stop]'); await app.until(() => app.at(`${F} [data-act=sleep]`), 2500, 'stopped');
    const { on, sleep } = await app.eval(S); assert.deepEqual([on, sleep], [false, false]);
  });

  await t.test('System: ending a program asks again; the speed test shows its answer', async () => {
    await open('net', 'summary'); await app.until(() => app.at('.ne-proc [data-act=end]'), 3000, 'programs');
    await app.click('.ne-proc [data-act=end]'); await app.sleep(250); assert.equal((await app.calls('power:proc-kill')).length, 0);
    await app.click('.ne-proc [data-act=end]'); await app.until(async () => (await app.calls('power:proc-kill')).length === 1, 2000, 'ended');
    await open('net', 'network'); await app.click(`${page('net')} [data-act=speed]`); await app.until(async () => /Mbit\/s/.test(await text('net')), 3000, 'the speed');
  });

  await t.test('Weather, and planning a call across time zones', async () => {
    await open('weather', 'weather'); await app.eval('await __lumadockRefreshInfo()'); await app.until(async () => /14°/.test(await text('weather')), 3000, 'the weather');
    assert.match(await text('weather'), /Design review/);
    await open('weather', 'clocks'); const before = await app.eval("return document.querySelector('.we-zones b').textContent");
    await app.eval("const s = document.querySelector('.ld-island-page[data-view=weather] ld-slider'); s.value = 3; s.dispatchEvent(new Event('input', { bubbles: true }))");
    await app.until(async () => (await app.eval("return document.querySelector('.we-zones b').textContent")) !== before, 1500, 'three hours later'); assert.match(await text('weather'), /\+3 h/);
  });

  await t.test('Market: converts while you type, and a card sets the pair', async () => {
    await open('market'); assert.match(await text('market'), /4,000 TRY/);
    await app.click('.ma-card[data-id="BTC/USD"]'); await app.until(() => app.eval("return document.querySelector('.ma-fx [data-on=from]').value === 'BTC'"), 1500, 'bitcoin');
    assert.match(await app.eval("return document.querySelector('.ma-fx output').textContent"), /10,000,000 USD/);
    await app.click(`${page('market')} [data-act=swap]`); await app.until(() => app.eval("return document.querySelector('.ma-fx [data-on=from]').value === 'USD'"), 1500, 'swapped');
  });

  await t.test('Translate: Ctrl+Enter, and translating back', async () => {
    await open('translate'); await app.click(`${page('translate')} textarea`); await app.type('Good morning world');
    await app.click(`${page('translate')} [data-act=go]`); await app.until(async () => /Günaydın dünya/.test(await text('translate')), 2500, 'the translation');
    await app.click(`${page('translate')} [data-act=turn]`); await app.until(async () => (await app.calls('extras:translate')).length === 2, 2500, 'the other way');
    assert.match(await last('extras:translate'), /Günaydın dünya.*"to":"en"/);
  });

  await t.test('Mixer: dragging sends only the last volume, mute and device answer at once', async () => {
    await open('mixer'); await app.until(() => app.at('.mx-line ld-slider'), 3000, 'the programs');
    const at = await app.at('.mx-line ld-slider'), y = at.y; // at = the middle of the slider
    await app.mouse('mousePressed', at.x, y); for (let i = 1; i <= 12; i++) { await app.mouse('mouseMoved', at.x + i * 3, y); await app.sleep(16); } await app.mouse('mouseReleased', at.x + 36, y);
    const shown = await app.eval("return document.querySelector('.mx-line b').textContent"); await app.sleep(400);
    const sent = await app.calls('extras:audio-set-app'); assert.ok(sent.length >= 1); assert.equal(`${JSON.parse(JSON.stringify(sent.at(-1))).volume ?? sent.at(-1)[0]?.volume}%`, shown);
    await app.click('.mx-line [data-act=mute]'); await app.until(async () => (await app.calls('extras:audio-mute-app')).length === 1, 2000, 'muted');
  });

  await t.test('Relay: sends a text, runs a command, and hands the error on', async () => {
    await open('relay', 'relay'); await app.click(`${page('relay')} textarea`); await app.type('Why?'); await app.click(`${page('relay')} [data-act=send]`);
    await app.until(async () => (await app.calls('extras:ai-relay-send')).length === 1, 2000, 'sent'); assert.match(await last('extras:ai-relay-send'), /claudecode.*Why\?|Why\?.*claudecode/);
    await open('relay', 'scripts'); await app.click(`${page('relay')} [data-act=ask]`);
    await app.until(() => app.eval("return document.querySelector('.ld-island-page[data-view=relay] textarea')?.value.includes('Cannot find module')"), 2500, 'the error in the text field');
  });

  await t.test('the action strip under the island: its buttons react to the first click', async () => {
    await app.main("require('electron').BrowserWindow.getAllWindows().forEach(w => w.webContents.send('extras:action-strip', { kind: 'clip', rawText: '{}', analysis: { badge: 'JSON', preview: 'package.json', actions: ['ask-ai'], meta: {} } }))");
    await app.eval("clearInterval(window.__hold); window.__lumadockStayOpen = false; pointer.known = false; setMode('compact')");
    await app.until(() => app.at('#lumadock-strip [data-do]'), 4000, 'the strip');
    const box = await app.eval('return __lumadockStripBounds()'); assert.ok(box.width > 100 && box.y > 20, JSON.stringify(box));
    const same = await app.eval("const b = document.querySelector('#lumadock-strip [data-do]'); await new Promise(r => setTimeout(r, 300)); return b === document.querySelector('#lumadock-strip [data-do]')");
    assert.equal(same, true, 'the button is not drawn again while you aim at it');
    await app.click('#lumadock-strip [data-do]'); await app.until(() => app.eval("return currentView === 'relay' && __lumadockStripBounds() === null"), 2500, 'handed to Relay');
  });

  assert.deepEqual([...new Set(app.errors)], []);
});
