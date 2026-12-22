'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const { createOllama, findOllama, address, modelName } = require('../src/main/ollama-main.cjs');
const { fakeOllama } = require('../scripts/dev/fake-ollama.cjs');

async function setup(t, options = {}, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-ollama-')), server = await fakeOllama(options);
  t.after(async () => { await server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const make = () => createOllama({ file: () => path.join(dir, 'ollama.json'), home: server.url, find: () => ({ exe: 'x', app: '' }), launch: () => {}, ...more });
  return { dir, server, make, o: make() };
}
const code = c => e => e.code === c;

test('the address: this computer, your own network, or https', () => {
  assert.deepEqual(['', 'localhost', '127.0.0.1:11434/v1', 'http://192.168.1.5', '0.0.0.0:11434', 'studio.local:9000', 'https://ai.example.com/ollama/', 'http://localhost:11434/api/'].map(address),
    ['http://127.0.0.1:11434', 'http://localhost:11434', 'http://127.0.0.1:11434', 'http://192.168.1.5:11434', 'http://127.0.0.1:11434', 'http://studio.local:9000', 'https://ai.example.com/ollama', 'http://localhost:11434']);
  for (const bad of ['http://ai.example.com', 'ftp://localhost', 'http://me:secret@localhost', 'file:///c:/x', 'http://']) assert.equal(address(bad), '', bad);
  assert.deepEqual(['gemma3:4b', 'hf.co/me/model:Q4_K_M', 'a b', '../x', '--help me', ''].map(modelName), ['gemma3:4b', 'hf.co/me/model:Q4_K_M', '', '', '', '']);
});

test('where the program is on every system', () => {
  const has = (...files) => p => files.includes(p.replace(/\\/g, '/'));
  assert.equal(findOllama({ platform: 'linux', env: { PATH: '/opt/x:/snap/bin' }, home: '/home/a', exists: has('/snap/bin/ollama') }).exe.replace(/\\/g, '/'), '/snap/bin/ollama');
  assert.equal(findOllama({ platform: 'darwin', env: {}, home: '/Users/a', exists: has('/Applications/Ollama.app') }).app, '/Applications/Ollama.app');
  assert.equal(findOllama({ platform: 'linux', env: {}, home: '/home/a', exists: () => false }), null);
});

test('what is there, and choosing a model: one that can see first; models that cannot talk are left out', async t => {
  const { o, make } = await setup(t, { models: [{ name: 'huge:cloud', can: ['completion', 'vision'] }, { name: 'small:1b' }, { name: 'embed', can: ['embedding'] }, { name: 'eyes:4b', can: ['completion', 'vision'] }] });
  const now = await o.look(); assert.deepEqual([now.running, now.on, now.models.map(m => [m.name, m.sees, m.cloud])], [true, false, [['huge:cloud', true, true], ['small:1b', false, false], ['eyes:4b', true, false]]]);
  assert.equal((await o.connect()).model, 'eyes:4b'); assert.equal((await o.connect({ model: 'small:1b' })).model, 'small:1b');
  assert.deepEqual(make().config(), { on: true, model: 'small:1b', url: '' }, 'remembered'); assert.equal((await o.connect({ on: false })).on, false); assert.equal((await o.connect()).model, 'small:1b', 'the one you had');
  await assert.rejects(o.connect({ url: 'http://example.com' }), code('address'));
});

test('an older Ollama tells what a model can do one by one', async t => {
  const { o, server } = await setup(t, { old: true, models: [{ name: 'eyes:4b', can: ['completion', 'vision'] }] });
  assert.equal((await o.look()).models[0].sees, true); assert.equal(server.calls.filter(c => c.path === '/api/show').length, 1);
});

test('an answer comes in bit by bit; thinking is not part of it; pictures go along only when it can see', async t => {
  const { o, server, dir } = await setup(t, { models: [{ name: 'eyes:4b', can: ['completion', 'vision', 'thinking'] }, { name: 'blind:1b' }], reply: ['<think>hm', 'm</think>', 'Hel', 'lo ', 'ğüş'] });
  const picture = path.join(dir, 'a.png'); fs.writeFileSync(picture, 'png'); await o.connect(); const seen = [];
  assert.equal(await o.answer('Hi', 'Be kind', [picture], { onText: x => seen.push(x) }), 'Hello ğüş'); assert.deepEqual(seen.at(-1), 'Hello ğüş'); assert.ok(seen.every(x => !x.includes('hm')));
  const asked = () => server.calls.filter(c => c.path === '/api/chat').at(-1).body; assert.deepEqual([asked().think, asked().messages[1].images, asked().options], [false, [Buffer.from('png').toString('base64')], undefined]);
  await o.connect({ model: 'blind:1b' }); await o.answer('What is this?', 'x', [picture], { read: async () => 'TypeError: x', json: true });
  assert.deepEqual([asked().messages[1].images, asked().format, 'think' in asked()], [undefined, 'json', false]); assert.match(asked().messages[1].content, /TypeError: x/);
  await o.answer('word '.repeat(6000), 'x'); assert.ok(asked().options.num_ctx >= 12288);
});

test('what can go wrong has a name', async t => {
  const { o, server } = await setup(t, { models: [{ name: 'a:1b' }], reply: [] }, { patience: { first: 300, next: 200, start: 500 } });
  await o.connect(); await assert.rejects(o.answer('Hi', 'x'), code('silent'));
  server.set({ hang: true }); await assert.rejects(o.answer('Hi', 'x'), code('slow'));
  const stop = new AbortController(); setTimeout(() => stop.abort(), 60); await assert.rejects(o.answer('Hi', 'x', [], { signal: stop.signal }), code('stopped'));
  server.set({ hang: false, fail: 'model requires more system memory' }); await assert.rejects(o.answer('Hi', 'x'), e => e.code === 'says' && /memory/.test(e.params.why));
  server.set({ fail: '', models: [] }); await new Promise(r => setTimeout(r, 1550)); await assert.rejects(o.answer('Hi', 'x'), code('gone')); assert.equal((await o.look()).gone, true);
  await server.close(); await new Promise(r => setTimeout(r, 1550)); assert.equal((await o.look()).running, false); await assert.rejects(o.answer('Hi', 'x'), code('off'));
});

test('it is off when you ask something: it is started', async t => {
  const holder = {}, { dir } = await setup(t, {}); const spot = http.createServer(); await new Promise(r => spot.listen(0, '127.0.0.1', r)); const { port } = spot.address(); await new Promise(r => spot.close(r));
  fs.writeFileSync(path.join(dir, 'later.json'), JSON.stringify({ on: true, model: 'a:1b' }));
  const o = createOllama({ file: () => path.join(dir, 'later.json'), home: `http://127.0.0.1:${port}`, find: () => ({ exe: 'x' }), launch: async () => { holder.server = await fakeOllama({ port, models: [{ name: 'a:1b' }], reply: ['Awake'] }); }, patience: { first: 3000, next: 3000, start: 5000 } });
  t.after(() => holder.server?.close()); assert.equal(await o.answer('Hi', 'x'), 'Awake');
});

test('downloading a model: how far it is, then it is in use; stopping it, and a name that does not exist', async t => {
  const { o, server } = await setup(t, { models: [] }); await assert.rejects(o.connect(), code('empty'));
  const p = o.pull('gemma3:4b'); await new Promise(r => setTimeout(r, 90)); const mid = (await o.look()).pulling; assert.equal(mid.name, 'gemma3:4b'); assert.ok(mid.percent > 0 && mid.percent < 100, String(mid.percent));
  assert.throws(() => o.pull('x'), code('busy')); await p.job; const now = await o.look(); assert.deepEqual([now.pulling, now.on, now.model], [null, true, 'gemma3:4b']);
  const second = o.pull('big:70b'); await new Promise(r => setTimeout(r, 40)); o.cancelPull(); await second.job; assert.equal((await o.look()).pulling, null); assert.ok(!(await o.look()).models.some(m => m.name === 'big:70b'));
  server.set({ pullFails: 'pull model manifest: file does not exist' }); await o.pull('nope').job; assert.match((await o.look()).pulling.why, /does not exist/); assert.throws(() => o.pull('a b'), code('name'));
});
