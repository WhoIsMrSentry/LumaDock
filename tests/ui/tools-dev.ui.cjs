'use strict';
// GitHub, Ports, DevTools, Vault and Command in the real app, with made-up answers (tools-data.cjs): npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');
const { stubs } = require('./tools-data.cjs');

test('developer tools', { timeout: 120000 }, async t => {
  const app = await launch({ boot: 2000, prefs: { lang: 'en' } });
  t.after(() => app.close());
  await app.stub(stubs);
  await app.eval("__lumadockI18n.setLang('en'); window.__lumadockStayOpen = true; setMode('expanded'); window.__hold = setInterval(() => { pointer.known = true; pointer.x = islandBounds.x + 40; pointer.y = 200; }, 40)");
  await app.sleep(700);
  const open = async (view, tab) => { await app.eval(`ld.tools.open('${view}'${tab ? `, '${tab}'` : ''})`); await app.until(() => app.eval(`const P = ld.tools.page('${view}'); return P.shown && (!'${tab || ''}' || P.tab === '${tab || ''}')`), 3000, `${view} ${tab || ''}`); await app.sleep(350); };
  const text = view => app.eval(`return ld.tools.page('${view}').el.root.innerText`);
  const page = view => `.ld-island-page[data-view=${view}]`;
  const last = async channel => (await app.calls(channel)).at(-1);

  await t.test('back goes to where you came from', async () => {
    await app.eval("setView('home')"); await app.sleep(300); await open('ports', 'ports');
    await app.click(`${page('ports')} [data-back]`); await app.until(() => app.eval("return currentView === 'home'"), 2000, 'home again');
    await app.eval("setView('tools')"); await app.sleep(300); await open('github');
    await app.click(`${page('github')} [data-back]`); await app.until(() => app.eval("return currentView === 'tools'"), 2000, 'the tools again');
  });

  await t.test('no name or text in the launcher is cut off, in either language', async () => {
    const cut = [];
    for (const lang of ['tr', 'en']) { // English last: the other tests read English
      await app.eval(`__lumadockI18n.setLang('${lang}'); setView('home')`); await app.sleep(300); await app.eval("setView('tools')");
      await app.until(async () => (lang === 'tr' ? /Kasa/ : /Vault/).test(await app.eval("return document.querySelector('.ld-island-page[data-view=tools]').innerText")), 4000, lang); await app.sleep(300);
      cut.push(...await app.eval("return [...document.querySelectorAll('.ld-island-page[data-view=tools] *')].filter(e => !e.children.length && e.textContent.trim() && e.clientWidth && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)"));
    }
    assert.deepEqual(cut, []);
  });

  await t.test('GitHub shows streak, work and builds, and explains a failed build', async () => {
    await open('github', 'overview'); await app.until(async () => /12 days[\s\S]*41 days/.test(await text('github')), 4000, 'the streak');
    await open('github', 'work'); assert.match(await text('github'), /Fix the race in the token refresh/);
    await open('github', 'builds'); await app.click(`${page('github')} [data-act=explain]`);
    await app.until(() => app.eval("return currentView === 'relay' || currentView === 'chat' || currentView === 'monitor'"), 3000, 'an AI with the log');
    assert.ok((await app.calls('github:run-log')).length, 'the log was asked for');
  });

  await t.test('a port and a pull request open in the browser', async () => {
    await app.main("globalThis.__opened = []; require('electron').shell.openExternal = async url => { globalThis.__opened.push(url); };");
    const opened = () => app.main('return globalThis.__opened');
    await open('ports', 'ports'); await app.click(`${page('ports')} [data-act=url][data-id*="5173"]`); await app.until(async () => (await opened()).length === 1, 2000, 'the port');
    await open('github', 'work'); await app.click(`${page('github')} [data-act=url][data-id$="/pull/54"]`); await app.until(async () => (await opened()).length === 2, 2000, 'the pull request');
    assert.deepEqual(await opened(), ['http://localhost:5173', 'https://github.com/team/api/pull/54']);
  });

  await t.test('stopping a program asks again first', async () => {
    await open('ports', 'ports'); const kill = `${page('ports')} [data-sure]`;
    await app.click(kill); await app.sleep(250);
    assert.equal((await app.calls('extras:port-kill')).length, 0, 'the first click only asks');
    assert.match(await text('ports'), /Sure\?/);
    await app.click(kill); await app.until(async () => (await app.calls('extras:port-kill')).length === 1, 2000, 'the second click acts');
    await app.until(async () => !/:5173/.test(await text('ports')), 2000, 'the port is gone from the list');
  });

  await t.test('DevTools: the kit answers while you type and says when the text is wrong', async () => {
    await open('devtools', 'kit'); await app.click(`${page('devtools')} textarea`);
    await app.type('{"a":1}'); await app.until(async () => /"a": 1/.test(await text('devtools')), 2500, 'the formatted JSON');
    await app.type('x'); await app.until(async () => /not valid JSON/.test(await text('devtools')), 2500, 'what is wrong');
  });

  await t.test('Vault: codes, copying, and adding a key', async () => {
    await open('vault', 'codes'); assert.match(await text('vault'), /492 039/);
    await app.click(`${page('vault')} [data-act=copy-code]`); await app.until(async () => (await app.calls('power:totp-copy')).length === 1, 2000, 'copied by the main process');
    await open('vault', 'secrets'); assert.doesNotMatch(await text('vault'), /sk_/);
    await app.click(`${page('vault')} .tk-tools [data-act]`); await app.until(() => app.at(`${page('vault')} form input[name=name]`), 2000, 'the form');
    await app.sleep(150); await app.click(`${page('vault')} form input[name=name]`); await app.type('TEST_KEY');
    await app.click(`${page('vault')} form input[name=value]`); await app.type('made-up'); await app.key('Enter');
    await app.until(async () => (await app.calls('power:secret-add')).length === 1, 2000, 'saved');
    assert.equal(JSON.stringify(await last('power:secret-add')).includes('TEST_KEY'), true);
  });

  await t.test('Command: finds apps in any spelling, calculates, and opens with Enter', async () => {
    await app.stub({ 'extras:eval': { ok: true, result: null } });
    await open('command'); await app.click(`${page('command')} input`);
    await app.type('mixer'); await app.until(() => app.eval("return document.querySelector('.cm-item')?.innerText.includes('Mixer')"), 2500, 'the mixer first');
    await app.key('Enter'); await app.until(() => app.eval("return currentView === 'mixer'"), 2500, 'the mixer open');
    await app.stub({ 'extras:eval': stubs['extras:eval'] });
    await open('command'); await app.eval("const f = document.querySelector('.ld-island-page[data-view=command] input'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); f.focus()");
    await app.type('6*7'); await app.until(() => app.eval("return document.querySelector('.cm-item.is-big')?.innerText.includes('42')"), 2500, 'the sum');
  });

  await t.test('typing never closes or redraws the field under your hands', async () => {
    await open('ports', 'files'); await app.click(`${page('ports')} input`); await app.type('C:/a');
    await app.eval("ld.bus.emit('tools:data', { what: 'ports' })"); await app.sleep(1700); await app.type('b');
    assert.equal(await app.eval("return document.querySelector('.ld-island-page[data-view=ports] input').value"), 'C:/ab');
  });

  assert.deepEqual([...new Set(app.errors)], []);
});
