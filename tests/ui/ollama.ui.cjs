'use strict';
// A model on this computer answers in the chat: Settings, the chat and the way back, in the real app with a stand-in for Ollama.
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');
const { fakeOllama } = require('../../scripts/dev/fake-ollama.cjs');

test('Ollama', { timeout: 100000 }, async t => {
  const server = await fakeOllama({ models: [], pullGap: 90, gap: 60, reply: ['Hello! ', 'I am a ', '**model** ', 'on this ', 'computer.'] });
  const app = await launch({ boot: 2500, env: { LUMADOCK_OLLAMA: server.url } });
  t.after(async () => { await app.close(); await server.close(); });
  const win = await app.settings('connect'), row = () => win.eval("return document.querySelector('[data-key=cx-ollama]')?.textContent || ''");
  const says = (text, ms = 6000) => app.until(async () => (await row()).includes(text), ms, text), chat = () => app.eval("return document.querySelector('#lumadock-chat').innerText");
  const ask = async text => { await app.click('#lumadock-chat input'); await app.type(text); await app.key('Enter'); };

  await t.test('no model yet: download one, see how far it is, and it is in use', async () => {
    await says('has no model yet'); await win.click('[data-act=olPull][data-model="gemma3:4b"]');
    await app.until(() => win.eval("const p = document.querySelector('[data-key=ol-pull] ld-progress'); return p && Number(p.getAttribute('value')) > 0"), 4000, 'the progress');
    await says('Answers with gemma3:4b'); assert.match(await row(), /stay on this computer/); assert.equal(await win.eval("return document.getElementById('olModel').value"), 'gemma3:4b');
  });

  await t.test('another model; one in the cloud does not promise that it stays here', async () => {
    server.set({ models: [{ name: 'gemma3:4b', can: ['completion', 'vision'] }, { name: 'huge:cloud', can: ['completion'] }] });
    await app.until(() => win.eval("return document.getElementById('olModel').options.length === 2"), 6000, 'both models');
    const pick = name => win.eval(`const s = document.getElementById('olModel'); s.value = '${name}'; s.dispatchEvent(new Event('change', { bubbles: true }))`);
    await pick('huge:cloud'); await says('servers of Ollama'); assert.doesNotMatch(await row(), /stay on this computer/); await pick('gemma3:4b'); await says('stay on this computer');
  });

  await t.test('it answers in the chat, bit by bit', async () => {
    await app.eval("setView('tools'); setMode('expanded')"); await app.sleep(300); await app.eval("ld.pages.open('chat')"); await app.until(async () => (await chat()).includes('Ollama · gemma3:4b'), 5000, 'who answers');
    await ask('Who are you?'); await app.until(() => app.eval("return /Hello!/.test(document.querySelector('.cr-part')?.textContent || '')"), 3000, 'the first words'); assert.equal(await app.eval("return Boolean(document.querySelector('.cr-wait'))"), true, 'and more to come');
    await app.until(() => app.eval("return !document.querySelector('.cr-wait') && document.querySelector('.cr-ai b')?.textContent === 'model'"), 4000, 'the whole answer');
    assert.match(server.calls.filter(c => c.path === '/api/chat').at(-1).body.messages[1].content, /Who are you\?/);
  });

  await t.test('stop, a new chat while it still answers, and a clear word when it does not work', async () => {
    server.set({ gap: 400 }); await ask('Tell me more'); await app.until(() => app.eval("return /Hello!/.test(document.querySelector('.cr-part')?.textContent || '')"), 3000, 'the first words');
    await app.click('#lumadock-chat [data-do=stop]'); await app.until(async () => /Hello!.*…/.test(await chat()), 2000, 'what it said so far'); assert.equal(await app.eval("return Boolean(document.querySelector('.cr-wait'))"), false);
    await ask('And now?'); await app.sleep(200); await app.click('#lumadock-chat [data-do=new]'); await app.sleep(1200); assert.equal(await app.eval("return document.querySelectorAll('#lumadock-chat .cr-ai:not(:empty), #lumadock-chat .cr-me').length"), 0, 'the old answer does not come into the new chat');
    server.set({ gap: 5, fail: 'model requires more system memory' }); await ask('Hi'); await app.until(async () => (await chat()).includes('Ollama says: model requires more system memory'), 4000, 'why'); server.set({ fail: '' });
  });

  await t.test('back from the chat: to where you came from, with the button and with Alt+Left', async () => {
    const view = () => app.eval('return currentView'), there = v => app.until(async () => (await view()) === v, 2500, v);
    await app.click('#lumadock-chat [data-back]'); await there('tools');
    await app.eval("setView('monitor')"); await app.sleep(250); await app.eval("setView('chat')"); await app.sleep(400); await app.key('ArrowLeft', 'ArrowLeft', { alt: true }); await there('monitor');
  });

  await t.test('switched off in Settings it no longer answers', async () => {
    await win.click('[data-act=olOff]'); await says('Found on this computer'); await app.eval("setView('chat')"); await app.until(async () => (await chat()).includes('Connect an AI'), 4000, 'nobody to answer');
  });
  assert.deepEqual(app.errors, []);
});
