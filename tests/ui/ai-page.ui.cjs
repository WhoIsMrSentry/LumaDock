'use strict';
// The AI page in the real app, with real mouse events: npm run test:ui (needs a screen; not part of npm test).
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');

test('approvals, holding, batches and typing on the AI page', { timeout: 120000 }, async t => {
  const day = n => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const app = await launch({ boot: 5500, files: { 'lumadock-usage.json': { days: { [day(2)]: { cost: 4, added: 300, removed: 20, projects: { shop: 3, blog: 1 } } }, last: {} } } });
  t.after(() => app.close());
  await app.send('Emulation.setFocusEmulationEnabled', { enabled: true }); // a window that opens elsewhere would let go of a held button, as it should
  const decision = p => p.then(r => r.text()).then(x => (x ? JSON.parse(x).hookSpecificOutput.decision.behavior : 'released'), () => 'closed');
  const ask = (id, tool_name, tool_input) => { const a = { done: null }; decision(app.hook({ session_id: id, cwd: '/w/' + id, hook_event_name: 'PermissionRequest', tool_name, tool_input })).then(x => { a.done = x; }); return a; };
  const event = (id, hook_event_name, more = {}) => app.hook({ session_id: id, cwd: '/w/' + id, hook_event_name, ...more });
  const cards = () => app.eval("return [...document.querySelectorAll('[data-req]')].map(c => c.dataset.session)");
  const waitCards = n => app.until(async () => (await cards()).length === n, 5000, `${n} request cards`);

  await app.eval("setInterval(() => { pointer.known = true; pointer.x = islandBounds.x + islandBounds.width / 2; pointer.y = 20; }, 40)");
  await app.eval("await window.lumadock.aiMonitorHooksInstall('claude'); window.__lumadockOpenAgent('claudecode')");
  await app.until(() => app.eval("return window.lumadock.aiMonitorGet().then(s => s.providers.find(p => p.provider === 'claudecode').connected)"), 9000, 'connected');

  await t.test('a click, letting go early, sliding off, or a redraw under your finger never allow a dangerous command', async () => {
    const danger = ask('shop', 'Bash', { command: 'npm run build && rm -rf ~/projects' });
    await waitCards(1); await app.sleep(500);
    const at = await app.until(() => app.at('[data-req] ld-hold button'), 3000, 'hold button');
    await app.mouse('click', at.x, at.y);
    // held for 0.5 s; meanwhile another session keeps changing the page; then released
    await app.mouse('down', at.x, at.y); const from = performance.now();
    for (let i = 0; performance.now() - from < 500; i++) { event('other', i % 2 ? 'PostToolUse' : 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: `/w/other/${i}.js` } }); await app.sleep(60); }
    const during = await app.eval("const s = await window.lumadock.aiMonitorGet(), p = s.providers.find(x => x.provider === 'claudecode'), h = document.querySelector('ld-hold'); return { holding: h?.holding ?? null, pending: p.pending?.length, connected: p.connected, state: p.state, mode, currentView }");
    assert.equal(during.holding, true, 'still the same button: ' + JSON.stringify({ ...during, done: danger.done }));
    await app.mouse('up', at.x, at.y); const held = performance.now() - from;
    assert.ok(held < 1100, `the test itself held too long (${Math.round(held)} ms)`);
    assert.ok(await app.eval("return window.__lumadockMonitor.state().providers.find(p => p.provider === 'claudecode').list.some(s => s.id === 'other')"), 'updates arrived meanwhile');
    await app.sleep(1300); assert.equal(danger.done, null, 'released early');
    // slid off while pressed
    await app.mouse('down', at.x, at.y); await app.sleep(200); await app.mouse('move', at.x, at.y - 80); await app.sleep(1300); await app.mouse('up', at.x, at.y - 80);
    assert.equal(danger.done, null, 'slid off');
    // the card is removed while pressed
    await app.mouse('down', at.x, at.y); await app.sleep(200);
    await app.eval("const c = document.querySelector('[data-req]'); window.__fired = 0; c.addEventListener('ld-hold', () => { window.__fired++; }); const at = c.parentElement; c.remove(); setTimeout(() => at.append(c), 1400)");
    await app.sleep(1600); await app.mouse('up', at.x, at.y);
    assert.equal(await app.eval('return window.__fired'), 0); assert.equal(danger.done, null, 'removed while held');
    // held all the way
    await app.sleep(500); const again = await app.at('[data-req] ld-hold button');
    await app.mouse('down', again.x, again.y); await app.sleep(1500); await app.mouse('up', again.x, again.y);
    await app.until(() => danger.done, 3000, 'allowed after a full hold'); assert.equal(danger.done, 'allow');
  });

  await t.test('"Allow these N" allows the harmless ones that were counted and nothing else', async () => {
    const one = ask('one', 'Bash', { command: 'npm test' }), two = ask('two', 'Edit', { file_path: '/w/two/a.md' }), risky = ask('three', 'Bash', { command: 'npm install x' });
    await waitCards(3); await app.sleep(600);
    assert.match(await app.eval("return document.querySelector('[data-act=allow-many]').textContent"), /2/);
    await app.click('[data-act=allow-many]');
    await app.until(() => one.done && two.done, 3000, 'both allowed');
    assert.deepEqual([one.done, two.done, risky.done], ['allow', 'allow', null]);
    assert.deepEqual(await cards(), ['three']);
    // A click meant for the card that just left is ignored for a moment.
    await app.click('[data-req] [data-act=allow]'); await app.sleep(300);
    await app.sleep(500);
    if (!risky.done) await app.click('[data-req] [data-act=deny]');
    await app.until(() => risky.done, 3000, 'answered');
  });

  await t.test('agent text is text, and what you type survives updates from other sessions', async () => {
    await event('shop', 'UserPromptSubmit', { prompt: '<img src=x onerror="window.__xss=1"> hi' });
    await event('shop', 'Stop', { last_assistant_message: 'Done **well** <script>window.__xss=1</script><img src=x onerror="window.__xss=1">' });
    await app.sleep(500);
    assert.equal(await app.eval("return document.querySelectorAll('#lumadock-ai-monitor img, #lumadock-ai-monitor script').length + (window.__xss || 0)"), 0);
    const asked = ask('shop', 'AskUserQuestion', { questions: [{ question: 'Which colour?', multiSelect: false, options: [{ label: 'Blue' }, { label: 'Green' }] }] });
    await app.click('[data-typed="0"]'); await app.type('Dark re');
    for (let i = 0; i < 4; i++) await event('other', i % 2 ? 'PostToolUse' : 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: `/x/${i}.js` } });
    await app.sleep(400); await app.type('d');
    assert.equal(await app.eval("return document.activeElement.value"), 'Dark red');
    await app.key('Enter'); await app.until(() => asked.done, 3000, 'answered'); assert.equal(asked.done, 'allow');
  });

  await t.test('usage: the limits, today and the days before, for the mouse and the keyboard', async () => {
    await event('money', 'UserPromptSubmit', { prompt: 'hi' });
    await app.status({ session_id: 'money', project: 'money', five_hour: { used: 47, resets_at: Math.floor(Date.now() / 1000) + 3600 }, seven_day: { used: 82, resets_at: Math.floor(Date.now() / 1000) + 3 * 86400 }, cost: { total_cost_usd: 1.5, total_duration_ms: 9000, total_lines_added: 12, total_lines_removed: 3 } });
    const chip = '[data-act=use-menu]', text = sel => app.eval(`return document.querySelector(${JSON.stringify(sel)})?.innerText.replace(/\\s+/g, ' ').trim() ?? null`), panel = '[data-use]';
    await app.until(async () => (await text(chip)) === '$1.50', 4000, 'the cost of today'); assert.equal(await app.eval(`return document.querySelector('${panel}').hidden`), true);
    await app.click(chip); await app.until(async () => /Total \$5\.50/.test(await text(panel)), 3000, 'the panel');
    const all = await text(panel); for (const part of [/5 hours 47%/, /Week 82%/, /shop \$3\.00/, /money \$1\.50/, /Today \+12 −3 lines \$1\.50|Today \$1\.50 \+12 −3 lines/]) assert.match(all, part);
    const bars = await app.eval("return [...document.querySelectorAll('[data-bar] i')].map(b => Math.round(b.getBoundingClientRect().height))"); assert.equal(bars.length, 7); assert.ok(bars[4] > bars[6] && bars[6] > 0 && bars[5] === 0, String(bars));
    const b = await app.at('[data-bar="4"]'); await app.mouse('move', b.x, b.y); await app.until(async () => /\$4\.00/.test(await text('[data-day]')), 2000, 'the day under the mouse');
    await app.eval("document.querySelector('[data-bar=\"5\"]').focus()"); assert.match(await text('[data-day]'), /\$0\.00/);
    await app.key('Escape'); await app.until(() => app.eval(`return document.querySelector('${panel}').hidden`), 2000, 'closed'); assert.equal(await app.eval('return mode'), 'expanded');
  });

  assert.deepEqual(app.errors, []);
});
