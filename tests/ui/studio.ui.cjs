'use strict';
// The Character Studio in the real Settings window, next to the real island: npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');

test('the Character Studio: choose, colour, dress, name, play, save and cancel', { timeout: 120000 }, async t => {
  const app = await launch({ boot: 3000 });
  t.after(() => app.close());
  const real = () => app.eval('return __lumadockOptions.prefs()');
  await app.eval("setMode('expanded'); setView('home')");
  await app.click('[data-studio]'); // the palette button next to the character on the Now page
  const win = await app.settings('studio');
  const see = (js, what, ms = 4000) => app.until(() => win.eval(`return Boolean(${js})`), ms, what);
  const on = sel => win.eval(`return document.querySelector(${JSON.stringify(sel)})?.getAttribute('aria-pressed') === 'true'`);
  const value = sel => win.eval(`return document.querySelector(${JSON.stringify(sel)}).value`);
  const panel = async name => { await win.click(`[data-panel=${name}]`); await app.sleep(150); };
  const fill = async (sel, text) => { await win.click(sel); await win.eval(`document.querySelector(${JSON.stringify(sel)}).select()`); await win.type(text); };
  const saveBar = () => win.eval("return document.querySelector('#savebar').classList.contains('on')");
  const barReady = () => see("document.querySelector('#savebar.on') && !document.querySelector('#savebar').getAnimations().length", 'the Save bar has slid in');
  const save = async () => { await barReady(); await win.click('#sbSave'); await app.until(async () => !(await saveBar()), 4000, 'saved'); };
  await see("document.querySelectorAll('[data-species]').length === 6", 'the six characters', 8000);

  await t.test('a change is a draft: the island only gets it after Save', async () => {
    assert.equal(await saveBar(), false, 'just looking is not a change');
    await win.click('[data-species=fox]');
    await app.until(saveBar, 3000, 'the Save bar');
    assert.equal(await on('[data-species=fox]'), true);
    assert.equal((await real()).species, 'robo');
    await win.click('[data-choice=charSize] button[value=L]'); await win.click('[data-choice=pack] button[value=soft]');
    await fill('[data-name]', 'Tarçın'); await app.sleep(200);
    await save();
    const p = await real();
    assert.deepEqual([p.species, p.charSize, p.pack, p.name], ['fox', 'L', 'soft', 'Tarçın']);
    assert.equal(await app.eval('return __lumadockCharacter.species()'), 'fox');
    assert.equal(await app.eval('return __lumadockCharacter.size().small'), 1.1);
  });

  await t.test('palettes, HEX colours, going back one colour and undo', async () => {
    await panel('colours');
    await win.click('[data-palette=lagoon]'); await app.until(() => on('[data-palette=lagoon]'), 2000, 'the palette');
    await fill('[data-colour=body] [data-hex]', '#12'); await app.sleep(100);
    assert.equal(await win.eval("return document.querySelector('[data-colour=body] [data-hex]').classList.contains('is-bad')"), true, 'half a colour is not used');
    assert.equal(await value('[data-colour=body] [type=color]'), '#1f8a8c');
    await fill('[data-colour=body] [data-hex]', 'AB12CD'); await app.sleep(100);
    assert.equal(await value('[data-colour=body] [type=color]'), '#ab12cd');
    assert.equal(await on('[data-palette=lagoon]'), false);
    await win.click('[data-revert=eye]'); await app.sleep(100);
    assert.equal(await value('[data-colour=eye] [type=color]'), '#fff3c4', "the fox's own eyes");
    await win.click('[data-undo]'); await app.sleep(100);
    assert.equal(await value('[data-colour=eye] [type=color]'), '#e4fff8');
    await save();
    assert.deepEqual((await real()).colors, { fox: { body: '#ab12cd', eye: '#e4fff8', accent: '#ffb35c', glow: '#5ff0e0' } });
    assert.equal((await app.eval('return __lumadockLook()')).body, '#ab12cd');
  });

  await t.test('clothes go on and off, and Cancel puts everything back', async () => {
    await panel('clothes');
    for (const item of ['head:crown', 'neck:scarf', 'back:wings']) await win.click(`[data-item="${item}"]`);
    await win.click('[data-item="back:wings"]'); // again: off
    await win.click('[data-seasonal]'); await app.sleep(150);
    await save();
    let p = await real();
    assert.deepEqual([p.accessories, p.seasonal], [{ head: 'crown', neck: 'scarf' }, false]);
    assert.deepEqual(await app.eval('return __lumadockCharacter.clothes()'), { head: 'crown', neck: 'scarf' });
    await win.click('[data-random]'); await barReady();
    await win.click('#sbCancel'); await app.until(async () => !(await saveBar()), 4000, 'cancelled');
    await app.until(() => on('[data-item="head:crown"]'), 3000, 'the crown again');
    p = await real();
    assert.deepEqual([p.species, p.accessories], ['fox', { head: 'crown', neck: 'scarf' }]);
  });

  await t.test('all 110 expressions: find one, play it here and on the island, play them all', async () => {
    await panel('faces');
    await see("document.querySelectorAll('[data-face]').length === 110", '110 expressions', 8000);
    await fill('[data-find]', 'mushroom'); await app.sleep(150);
    assert.deepEqual(await win.eval("return [...document.querySelectorAll('[data-face]')].map(b => b.dataset.face)"), ['nuke']);
    await win.click('[data-face=nuke]');
    await see("document.querySelector('[data-now].is-on') && document.querySelector('[data-face=nuke].is-playing')", 'it plays on the stage');
    await app.until(() => app.eval("return __lumadockCharacter.showing().startsWith('D:') && __lumadockCharacter.face.state().activity === 'nuke'"), 3000, 'the island joins in');
    await win.click('[data-face=nuke]'); await see("!document.querySelector('[data-now].is-on')", 'a second click stops it');
    await win.eval("const i = document.querySelector('[data-find]'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true }))");
    await win.click('[data-choice=group] button[value=moves]');
    await see("document.querySelectorAll('[data-face]').length === 22", 'only the moves');
    await win.click('[data-play-all]');
    await see("/^2 /.test(document.querySelector('[data-now-count]').textContent)", 'the next one follows by itself', 6000);
    await win.click('[data-play-all]'); await see("!document.querySelector('[data-now].is-on')", 'stopped');
    assert.equal(await saveBar(), false, 'playing changes nothing');
  });

  await t.test('another tab and back, and the other language', async () => {
    await win.click('#nav [data-tab=general]'); await see("document.querySelector('[data-opt=lang]') && !document.querySelector('.studio')", 'General');
    await win.click('#nav [data-tab=studio]'); await see("document.querySelector('[data-face]')", 'the Studio again, on the panel you left', 6000);
    await win.click('#nav [data-tab=general]'); await win.click('[data-opt=lang] button[value=tr]'); await app.sleep(300); await win.click('#nav [data-tab=studio]');
    await see("document.querySelector('[data-panel=faces]').textContent === 'İfadeler' && document.querySelector('[data-face=nod] b').textContent === 'Evet'", 'Turkish');
  });

  await t.test('settings of an older version become the new look', async () => {
    await app.eval("localStorage.setItem('lumadock:prefs', JSON.stringify({ name: 'Eski', body: 'night', eye: 'pink', outfit: 'crown', newLook: true })); setTimeout(() => location.reload(), 50)");
    await app.sleep(1500);
    await app.until(() => app.eval("return typeof __lumadockOptions === 'object' && __lumadockOptions.prefs().name === 'Eski'"), 8000, 'the island again');
    const p = await real();
    assert.deepEqual([p.colors, p.accessories], [{ robo: { body: '#1d2432', eye: '#ff5ca8', accent: '#ff5ca8' } }, { head: 'crown' }]);
    assert.equal(await app.eval("return 'outfit' in JSON.parse(localStorage.getItem('lumadock:prefs'))"), false);
  });

  assert.deepEqual(app.errors, []);
});
