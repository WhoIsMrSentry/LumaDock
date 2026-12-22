'use strict';
// "face" and "notify" for your coding agents: the server, the way in, and the entry in each agent's settings.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
process.env.LUMADOCK_HOOK_PORT = String(45000 + (process.pid % 9000));
const { createHub } = require('../src/main/claude-code-hooks.cjs');
const { splitToml } = require('../src/main/agent-tools.cjs');
const { FACES, GESTURES, TOOLS, answer } = require('../src/main/lumadock-mcp.cjs');

const RUNNER = { platform: process.platform, nodePath: process.execPath, execPath: '/opt/LumaDock/lumadock', gitBash: '' };
const PORT = process.env.LUMADOCK_HOOK_PORT;
function home(t, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-tools-')), at = (...p) => path.join(dir, ...p), used = [];
  for (const d of ['.claude', '.codex', '.gemini', '.cursor', 'data']) fs.mkdirSync(at(d));
  const make = extra => createHub({ userData: at('data'), settingsFile: at('.claude', 'settings.json'), codexHome: at('.codex'), geminiHome: at('.gemini'), cursorHome: at('.cursor'), scriptRunner: RUNNER, onTool: what => used.push(what), ...more, ...extra });
  const hub = make(), read = (...p) => fs.readFileSync(at(...p), 'utf8'), json = (...p) => JSON.parse(read(...p));
  t.after(() => { hub.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { at, hub, make, used, read, json, write: (text, ...p) => fs.writeFileSync(at(...p), typeof text === 'string' ? text : JSON.stringify(text)), script: at('data', 'hooks', 'lumadock-mcp.cjs') };
}
async function started(hub) { hub.start(); for (let i = 0; i < 200 && !(await fetch(`http://127.0.0.1:${PORT}/`).then(() => true, () => false)); i++) await new Promise(r => setTimeout(r, 15)); }
/** Run the installed script like an agent does; messages in, answers out. */
function talk(h, messages, agent = 'codex') {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [h.script, agent], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, USERPROFILE: h.at(), HOME: h.at() } }); let out = '', err = '';
    child.stdout.on('data', x => { out += x; }); child.stderr.on('data', x => { err += x; }); child.on('error', reject);
    child.on('exit', code => (code || err ? reject(new Error(`${code} ${err}`)) : resolve(out.trim().split('\n').filter(Boolean).map(x => JSON.parse(x)))));
    child.stdin.end(messages.map(m => (typeof m === 'string' ? m : JSON.stringify({ jsonrpc: '2.0', ...m }))).join('\n') + '\n');
  });
}
const call = (id, name, args) => ({ id, method: 'tools/call', params: { name, arguments: args } });

test('the faces the tool offers are the ones the character has', () => {
  const LC = require('../src/ui/character/engine.js'), root = path.join(__dirname, '..', 'src', 'ui', 'character', 'effects');
  for (const d of fs.readdirSync(root)) for (const f of fs.readdirSync(path.join(root, d))) require(path.join(root, d, f));
  const c = LC.catalog(), names = group => c[group].map(x => (typeof x === 'string' ? x : x.name)).sort();
  assert.deepEqual([...FACES.moods].sort(), names('moods')); assert.deepEqual([...FACES.actions].sort(), names('actions')); assert.deepEqual([...FACES.scenes].sort(), names('vibes'));
  assert.deepEqual([...GESTURES].sort(), [...names('gestures'), ...names('reactions')].sort());
  assert.deepEqual(TOOLS.map(x => x.name), ['face', 'notify']);
});

test('the protocol: versions, notifications, unknown methods and broken input', async () => {
  const send = async () => ({ ok: true }), ask = m => answer({ jsonrpc: '2.0', ...m }, send);
  assert.equal((await ask({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } })).result.protocolVersion, '2024-11-05');
  assert.equal((await ask({ id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } })).result.protocolVersion, '2025-06-18');
  assert.deepEqual((await ask({ id: 'x', method: 'ping' })), { jsonrpc: '2.0', id: 'x', result: {} });
  assert.equal(await ask({ method: 'notifications/initialized' }), null); assert.equal(await ask({ id: 5, result: {} }), null);
  assert.equal((await ask({ id: 2, method: 'resources/list' })).error.code, -32601); assert.equal((await ask(call(3, 'format_disk', {}))).error.code, -32602);
  for (const bad of [null, 5, [], {}]) assert.equal((await answer(bad, send)).error.code, -32600);
  assert.equal((await ask(call(4, 'face', { name: 'Ping Pong', gesture: 'nod' }))).result.isError, undefined);
  for (const args of [{}, { name: 'constructor' }, { name: 'happy', gesture: 'dance' }]) assert.equal((await ask(call(4, 'face', args))).result.isError, true);
  assert.equal((await ask(call(4, 'notify', { reason: '  ' }))).result.isError, true);
  assert.match((await answer({ jsonrpc: '2.0', ...call(6, 'face', { name: 'happy' }) }, async () => { throw new Error('ECONNREFUSED'); })).result.content[0].text, /not running/);
});

test('an agent changes the face and says something, through the real script and the real way in', async t => {
  const h = home(t); h.hub.setTools(true); await started(h.hub);
  const said = await talk(h, [{ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { method: 'notifications/initialized' }, 'not json', { id: 2, method: 'tools/list' }, call(3, 'face', { name: 'happy', gesture: 'nod', seconds: 900 })]);
  const by = id => said.find(m => m.id === id); assert.equal(said.length, 4); assert.equal(by(null).error.code, -32700); assert.equal(by(2).result.tools.length, 2); assert.equal(by(3).result.isError, undefined);
  assert.deepEqual(h.used, [{ kind: 'face', agent: 'codex', name: 'happy', gesture: 'nod', ms: 60000 }]);
  await talk(h, [call(1, 'notify', { reason: 'Saved in C:\\Users\\jo\\shop\\plan.md, token: abc123' })]);
  assert.equal(h.used[1].who, 'Codex'); assert.equal(h.used[1].provider, 'codex'); assert.equal(h.used[1].text, 'Saved in plan.md, token: •••');
  assert.match((await talk(h, [call(1, 'notify', { reason: 'again' })]))[0].result.content[0].text, /not shown|island/); // too soon, or not any more on a slow computer
  // Without the key nobody comes in, and a switched-off tool says so.
  for (const key of ['', 'f'.repeat(48)]) assert.equal((await fetch(`http://127.0.0.1:${PORT}/lumadock-mcp`, { method: 'POST', headers: { 'x-lumadock-token': key }, body: '{"tool":"face","name":"nuke"}' })).status, 403);
  h.hub.setTools(false); assert.match((await talk(h, [call(1, 'face', { name: 'happy' })]))[0].result.content[0].text, /switched/);
  h.hub.stop(); assert.match((await talk(h, [call(1, 'face', { name: 'happy' })]))[0].result.content[0].text, /not running/);
  assert.equal(h.used.filter(x => x.kind === 'face').length, 1);
});

test('notes are limited', t => {
  const h = home(t); h.hub.setTools(true); let at = 1e12; t.mock.method(Date, 'now', () => at);
  const note = () => h.hub.useTool({ tool: 'notify', reason: 'hi' }).ok, got = [];
  for (let i = 0; i < 6; i++) { got.push(note()); at += 3000; } assert.deepEqual(got, [true, true, true, true, false, false]);
  at += 60000; assert.equal(note(), true); at += 500; assert.equal(note(), false);
  assert.equal(h.hub.useTool({ tool: 'face', name: '__proto__' }).ok, false); assert.equal(h.hub.useTool(null).ok, false); assert.equal(h.hub.useTool({ tool: 'face', name: 'happy', agent: 'constructor' }).ok, true);
  assert.equal(h.used.at(-1).agent, 'claude');
});

test('the switch: only connected agents get the tools, also those connected later, and everything else stays', t => {
  const h = home(t), toml = '# mine\nmodel = "x"\n\n[mcp_servers.other]\ncommand = "o"\n\n[mcp_servers.other.env]\nA = "[mcp_servers.lumadock]"\n';
  h.write({ numStartups: 7, mcpServers: { other: { command: 'x' } }, projects: { a: { mcpServers: {} } } }, '.claude.json'); h.write(toml, '.codex', 'config.toml'); h.write({ theme: 'dark' }, '.gemini', 'settings.json');
  h.hub.install(); assert.equal(h.json('.claude.json').mcpServers.lumadock, undefined); // off until you switch it on
  h.hub.setTools(true);
  assert.deepEqual(h.json('.claude.json'), { numStartups: 7, mcpServers: { other: { command: 'x' }, lumadock: { type: 'stdio', command: process.execPath, args: [h.script, 'claude'] } }, projects: { a: { mcpServers: {} } } });
  assert.equal(h.read('.codex', 'config.toml'), toml); assert.equal(fs.existsSync(h.at('.cursor', 'mcp.json')), false);
  h.hub.installCodex(); h.hub.installGemini(); h.hub.installCursor();
  const codex = h.read('.codex', 'config.toml'); assert.ok(codex.startsWith(toml)); assert.ok(codex.endsWith(`\n\n[mcp_servers.lumadock]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(h.script)}, "codex"]\n`), codex);
  assert.deepEqual(h.json('.gemini', 'settings.json').mcpServers.lumadock.args, [h.script, 'gemini']); assert.equal(h.json('.gemini', 'settings.json').theme, 'dark'); assert.ok(h.json('.gemini', 'settings.json').hooks);
  assert.deepEqual(h.json('.cursor', 'mcp.json').mcpServers.lumadock.args, [h.script, 'cursor']);
  // No key in any of these files' entries.
  const key = h.read('data', 'claude-code-hook-token').trim(); for (const f of [['.claude.json'], ['.codex', 'config.toml'], ['.cursor', 'mcp.json']]) assert.ok(!h.read(...f).includes(key));
  assert.equal(h.make().tools().on, true); // remembered
  h.hub.uninstallCodex(); assert.equal(h.read('.codex', 'config.toml'), toml); assert.ok(h.json('.claude.json').mcpServers.lumadock);
  h.hub.setTools(false); assert.deepEqual(h.json('.claude.json').mcpServers, { other: { command: 'x' } }); assert.equal(h.json('.gemini', 'settings.json').mcpServers, undefined);
  assert.equal(h.hub.installed(), true, 'the connection itself stays');
});

test('an older entry with the key in it is replaced at the start; entries of others are not touched', async t => {
  const h = home(t); h.hub.install(); h.hub.setTools(false); fs.rmSync(h.at('data', 'agent-tools.json'));
  h.write({ mcpServers: { lumadock: { command: 'node', args: [h.script, 'a'.repeat(48)] } } }, '.claude.json');
  const next = h.make(); t.after(() => next.stop()); assert.equal(next.tools().on, true); next.start();
  assert.deepEqual(h.json('.claude.json').mcpServers.lumadock.args, [h.script, 'claude']); assert.ok(!h.read('.claude.json').includes('aaaa'));
  next.stop();
  // The entry of another LumaDock (another data folder) is left as it is.
  const theirs = { mcpServers: { lumadock: { command: 'node', args: ['/other/hooks/lumadock-mcp.cjs', 'b'.repeat(48)] } } }; h.write(theirs, '.claude.json'); fs.rmSync(h.at('data', 'agent-tools.json'), { force: true });
  const third = h.make(); t.after(() => third.stop()); assert.equal(third.tools().on, false); third.start(); assert.deepEqual(h.json('.claude.json'), theirs);
  // Someone else's server with this name.
  h.write({ mcpServers: { lumadock: { command: 'theirs' } } }, '.claude.json'); assert.throws(() => third.setTools(true), /lumadock/); assert.equal(third.tools().on, false);
  assert.deepEqual(h.json('.claude.json').mcpServers.lumadock, { command: 'theirs' }); third.setTools(false); assert.ok(h.json('.claude.json').mcpServers.lumadock);
  // A broken file is not overwritten.
  h.write('{ broken', '.claude.json'); assert.throws(() => third.setTools(true), /\.claude\.json/); assert.equal(h.read('.claude.json'), '{ broken');
});

test('what the agent writes into its file at the same moment is not lost', t => {
  const h = home(t); h.write({ n: 1 }, '.claude.json'); h.hub.install();
  const real = fs.writeFileSync; let meddled = 0;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => { real(file, ...rest); if (String(file).includes('.claude.json.lumadock') && meddled++ < 2) real(h.at('.claude.json'), JSON.stringify({ n: 1 + meddled })); });
  h.hub.setTools(true); assert.equal(meddled, 3); const now = h.json('.claude.json'); assert.equal(now.n, 3); assert.ok(now.mcpServers.lumadock);
  assert.deepEqual(fs.readdirSync(h.at()).filter(f => f.includes('.tmp')), []);
});

test('a settings file that is a link stays one', t => {
  const h = home(t); h.write({ n: 1 }, 'dotfiles.json');
  try { fs.symlinkSync(h.at('dotfiles.json'), h.at('.claude.json'), 'file'); } catch { t.skip('this account may not make links'); return; }
  h.hub.install(); h.hub.setTools(true); assert.ok(fs.lstatSync(h.at('.claude.json')).isSymbolicLink()); assert.ok(h.json('dotfiles.json').mcpServers.lumadock);
});

test('without Node, LumaDock itself runs the script; tables in a TOML file are told apart', t => {
  const h = home(t, { scriptRunner: { ...RUNNER, nodePath: '' } }); h.hub.installCodex(); h.hub.installCursor(); h.hub.setTools(true);
  assert.deepEqual(h.json('.cursor', 'mcp.json').mcpServers.lumadock, { command: '/opt/LumaDock/lumadock', args: [h.script, 'cursor'], env: { ELECTRON_RUN_AS_NODE: '1' } });
  assert.match(h.read('.codex', 'config.toml'), /env = \{ ELECTRON_RUN_AS_NODE = "1" \}\n$/);
  const { rest, ours } = splitToml('a = 1\n[mcp_servers."lumadock"] # x\ncommand = "c"\n[mcp_servers.lumadock.env]\nB = "2"\n[mcp_servers.lumadock2]\nk = 1\n');
  assert.equal(rest, 'a = 1\n[mcp_servers.lumadock2]\nk = 1'); assert.match(ours, /B = "2"$/);
});

test('the status line passes on the cost, and it counts for its own session and its day', async t => {
  const h = home(t); h.hub.install(); await started(h.hub);
  h.hub.apply({ session_id: 'one', cwd: '/w/shop', hook_event_name: 'UserPromptSubmit', prompt: 'x' }); h.hub.apply({ session_id: 'two', cwd: '/w/blog', hook_event_name: 'UserPromptSubmit', prompt: 'y' });
  const script = h.at('data', 'hooks', 'lumadock-statusline.cjs'), key = h.read('data', 'claude-code-hook-token').trim();
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, key], { stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, USERPROFILE: h.at(), HOME: h.at() } }); child.on('error', reject); child.on('exit', resolve);
    child.stdin.end(JSON.stringify({ session_id: 'one', workspace: { project_dir: '/w/shop' }, cost: { total_cost_usd: 0.42, total_duration_ms: 1000, total_lines_added: 12, total_lines_removed: 3 } }));
  });
  h.hub.applyUsage({ session_id: 'two', context: 5 });
  const v = h.hub.view(); assert.equal(v.spending.total, 0.42); assert.deepEqual(v.spending.projects, [{ name: 'shop', cost: 0.42 }]); assert.equal(v.spending.week[6].added, 12);
  h.hub.apply({ session_id: 'two', hook_event_name: 'Stop', last_assistant_message: 'ok' }); assert.equal(h.hub.history()[0].costUsd, undefined, 'not the cost of the other session');
  h.hub.stop(); assert.equal(h.json('data', 'lumadock-usage.json').last.one.cost, 0.42);
});
