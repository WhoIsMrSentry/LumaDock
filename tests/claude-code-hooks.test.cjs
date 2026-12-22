'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
if (!process.env.LUMADOCK_HOOK_PORT) {
  const p = execFileSync(process.execPath, ['-e', "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close();});"], { encoding: 'utf8' }).trim();
  process.env.LUMADOCK_HOOK_PORT = /^\d+$/.test(p) ? p : '52899';
}
const { createHub, EVENTS, PORT } = require('../src/main/claude-code-hooks.cjs');
const { setLanguage } = require('../src/shared/i18n.cjs');
setLanguage('en');

function temp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-hooks-'));
  return { dir, settingsFile: path.join(dir, 'claude', 'settings.json'), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

async function waitFor(predicate, timeoutMs = 5000, message = 'condition timed out') {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const value = predicate();
    if (value) return value;
    if (Date.now() >= deadline) throw new Error(message);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

async function startListening(hub) {
  hub.install();
  hub.start();
  await waitFor(() => {
    const view = hub.view();
    if (view.error) throw new Error(view.error);
    return view.connected;
  }, 5000, 'hook server did not start listening');
}

test('install keeps existing settings and hooks, uninstall removes only ours', () => {
  const t = temp();
  try {
    fs.mkdirSync(path.dirname(t.settingsFile), { recursive: true });
    const own = { hooks: [{ type: 'command', command: 'echo mine' }] };
    fs.writeFileSync(t.settingsFile, JSON.stringify({ model: 'opus', hooks: { Stop: [own] } }));
    const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile });
    assert.equal(hub.installed(), false);
    hub.install(); hub.install(); // twice: no duplicates
    const after = JSON.parse(fs.readFileSync(t.settingsFile, 'utf8'));
    assert.equal(after.model, 'opus'); assert.deepEqual(after.hooks.Stop[0], own);
    for (const event of EVENTS) assert.equal(after.hooks[event].filter(g => g.hooks.some(h => h.url?.includes(':' + PORT))).length, 1);
    assert.equal(hub.installed(), true); assert.ok(fs.existsSync(t.settingsFile + '.lumadock-backup'));
    hub.uninstall();
    assert.deepEqual(JSON.parse(fs.readFileSync(t.settingsFile, 'utf8')), { model: 'opus', hooks: { Stop: [own] } });
  } finally { t.cleanup(); }
});

test('broken settings.json is never overwritten', () => {
  const t = temp();
  try {
    setLanguage('en');
    fs.mkdirSync(path.dirname(t.settingsFile), { recursive: true }); fs.writeFileSync(t.settingsFile, '{ broken');
    const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile });
    assert.throws(() => hub.install(), /not valid JSON/);
    assert.equal(fs.readFileSync(t.settingsFile, 'utf8'), '{ broken');
  } finally { t.cleanup(); }
});

test('hook events drive the traffic light: busy, question, done, error', () => {
  const t = temp(), finished = [];
  try {
    const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile, onFinish: s => finished.push(s.state) });
    const send = (hook_event_name, extra = {}) => hub.apply({ session_id: 's1', cwd: 'C:\\code\\app', hook_event_name, ...extra });
    send('UserPromptSubmit'); assert.equal(hub.view().connected, false); // not installed, server not running
    send('PreToolUse', { tool_name: 'Edit', tool_input: { file_path: 'C:\\code\\app\\main.js' } });
    send('PermissionRequest', { tool_name: 'Bash' }); assert.deepEqual(finished, ['question']);
    send('PostToolUse');
    send('Stop', { last_assistant_message: 'Done. Should I also run the tests?' }); assert.equal(finished.at(-1), 'question');
    send('UserPromptSubmit'); send('Stop', { last_assistant_message: 'Everything is fixed.' }); assert.equal(finished.at(-1), 'done');
    send('UserPromptSubmit'); send('StopFailure', { error_type: 'rate_limit' }); assert.equal(finished.at(-1), 'error');
  } finally { t.cleanup(); }
});

test('permission waits for Allow in the island and answers Claude Code; a later event releases it', async () => {
  const t = temp();
  setLanguage('en');
  const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile });
  try {
    await startListening(hub);
    const token = fs.readFileSync(path.join(t.dir, 'claude-code-hook-token'), 'utf8');
    const post = body => fetch('http://127.0.0.1:' + PORT + '/lumadock-hook?v=2', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lumadock-token': token }, body: JSON.stringify(body) });
    const asking = post({ session_id: 'p', cwd: '/w/site', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm i' } });
    const view = await waitFor(() => {
      const v = hub.view();
      return v.state === 'question' && v.permission ? v : null;
    }, 5000, 'permission view did not become ready');
    assert.equal(view.state, 'question'); assert.equal(view.permission.what, 'npm i');
    hub.decide('p', 'allow', { requestId: view.permission.id });
    const answer = await (await asking).json();
    assert.deepEqual(answer, { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', updatedInput: { command: 'npm i' } } } });
    assert.throws(() => hub.decide('p', 'allow'), /already answered/);
    // Answered in the terminal instead: the next tool event releases the open request with an empty body.
    const second = post({ session_id: 'p', hook_event_name: 'PermissionRequest', tool_name: 'Edit', tool_input: { file_path: '/w/a.js' } });
    await waitFor(() => hub.view().permission, 5000, 'second permission did not arrive');
    await post({ session_id: 'p', hook_event_name: 'PostToolUse', tool_name: 'Edit' });
    assert.equal(await (await second).text(), ''); assert.equal(hub.view().permission, null);
  } finally { hub.stop(); t.cleanup(); }
});

test('an approval belongs to one request, dangerous ones must be held, and a batch allows only what was shown', async () => {
  const t = temp();
  setLanguage('en');
  const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile });
  try {
    await startListening(hub);
    const token = fs.readFileSync(path.join(t.dir, 'claude-code-hook-token'), 'utf8');
    const post = body => fetch('http://127.0.0.1:' + PORT + '/lumadock-hook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lumadock-token': token }, body: JSON.stringify(body) });
    const ask = (id, tool_name, tool_input) => post({ session_id: id, cwd: '/w/' + id, hook_event_name: 'PermissionRequest', tool_name, tool_input });
    const open = n => waitFor(() => (hub.pendingRequests().length === n ? hub.pendingRequests() : null), 5000, `${n} open requests`);
    const body = async p => (await (await p).json()).hookSpecificOutput.decision.behavior;

    // You read request A; it is answered elsewhere and B takes its place before you click.
    const a = ask('s', 'Bash', { command: 'npm test' });
    const [first] = await open(1);
    assert.deepEqual([first.level, first.full, first.run], ['ok', 'npm test', true]);
    const b = ask('s', 'Bash', { command: 'npm install evil' });
    assert.equal(await (await a).text(), ''); // released without an answer
    const [second] = await waitFor(() => { const l = hub.pendingRequests(); return l[0] && l[0].id !== first.id ? l : null; });
    assert.throws(() => hub.decide('s', 'allow', { requestId: first.id }), /changed/);
    assert.throws(() => hub.decide('s', 'allow'), /changed/);
    hub.decide('s', 'deny', { requestId: second.id });
    assert.equal(await body(b), 'deny');

    // The danger sits after character 300: judged on all of it, and a plain click is refused.
    const long = 'cd /w/project && ' + 'npm run build && '.repeat(25) + 'rm -rf ~/projects';
    const c = ask('s', 'Bash', { command: long });
    const [danger] = await open(1);
    assert.equal(danger.level, 'danger'); assert.equal(danger.full, long); assert.ok(danger.what.length <= 300);
    assert.throws(() => hub.decide('s', 'allow', { requestId: danger.id }), /hold/);
    assert.throws(() => hub.decide('s', 'allow', { requestId: danger.id, held: 'yes' }), /hold/);

    // Four sessions ask; the button on screen counted two of the harmless ones.
    const asks = { one: ask('one', 'Bash', { command: 'npm test' }), two: ask('two', 'Edit', { file_path: '/w/two/a.js' }) };
    const shown = (await open(3)).filter(r => r.level === 'ok').map(r => r.id);
    assert.equal(shown.length, 2);
    asks.late = ask('late', 'Bash', { command: 'git status' }); asks.mcp = ask('mcp', 'mcp__db__query', {});
    const all = await open(5);
    const r = hub.decideMany([...shown, danger.id, all.find(x => x.sessionId === 'mcp').id, 'made-up']);
    assert.deepEqual([r.allowed, r.skipped], [2, 3]);
    assert.equal(await body(asks.one), 'allow'); assert.equal(await body(asks.two), 'allow');
    assert.deepEqual(hub.pendingRequests().map(x => x.sessionId).sort(), ['late', 'mcp', 's']);
    assert.equal(hub.decideMany(shown).allowed, 0); // the same click twice
    assert.throws(() => hub.decideMany([]), /changed/);

    hub.decide('s', 'allow', { requestId: danger.id, held: true });
    assert.equal(await body(c), 'allow');
    for (const x of hub.pendingRequests()) hub.decide(x.sessionId, 'deny', { requestId: x.id });
    await Promise.all([asks.late, asks.mcp]);

    // A question or plan is never "allowed" by the tool button.
    const q = ask('s', 'AskUserQuestion', { questions: [{ question: 'Which?', options: [{ label: 'A' }] }] });
    await waitFor(() => hub.view().ask, 5000, 'question');
    assert.throws(() => hub.decide('s', 'allow'), /changed/);
    assert.equal(hub.pendingRequests().length, 0);
    hub.answerQuestions('s', { 'Which?': 'A' }); assert.equal(await body(q), 'allow');
  } finally { hub.stop(); t.cleanup(); }
});

test('multiple-choice questions and plans are answered from the island; tool counts per turn', async () => {
  const t = temp();
  setLanguage('en');
  const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile });
  try {
    await startListening(hub);
    const token = fs.readFileSync(path.join(t.dir, 'claude-code-hook-token'), 'utf8');
    const post = body => fetch('http://127.0.0.1:' + PORT + '/lumadock-hook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-lumadock-token': token }, body: JSON.stringify(body) });
    const questions = [{ question: 'Which color?', header: 'Color', multiSelect: false, options: [{ label: 'Blue', description: 'calm' }, { label: 'Green', description: '' }] },
      { question: 'Which parts?', header: 'Parts', multiSelect: true, options: [{ label: 'Button', description: '' }, { label: 'Title', description: '' }] }];
    const asking = post({ session_id: 'q', hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', tool_input: { questions } });
    await waitFor(() => hub.view().ask?.length === 2, 5000, 'multiple-choice question did not arrive');
    assert.equal(hub.view().ask.length, 2); assert.equal(hub.view().ask[0].options[0].label, 'Blue');
    assert.throws(() => hub.answerQuestions('q', { 'Which color?': 'Blue' }), /each question/);
    hub.answerQuestions('q', { 'Which color?': 'Blue', 'Which parts?': ['Button', 'Title'] });
    const sent = await (await asking).json();
    assert.deepEqual(sent.hookSpecificOutput.decision, { behavior: 'allow', updatedInput: { questions, answers: { 'Which color?': 'Blue', 'Which parts?': 'Button, Title' } } });

    const planning = post({ session_id: 'q', hook_event_name: 'PermissionRequest', tool_name: 'ExitPlanMode', tool_input: { plan: '# Plan\n- step 1' } });
    await waitFor(() => hub.view().plan, 5000, 'plan approval request did not arrive');
    assert.equal(hub.view().plan, '# Plan\n- step 1');
    hub.decidePlan('q', false, 'First run the tests');
    const back = await (await planning).json();
    assert.equal(back.hookSpecificOutput.decision.behavior, 'deny'); assert.match(back.hookSpecificOutput.decision.message, /First run the tests/);

    for (const tool of ['Read', 'Read', 'Edit', 'Bash']) hub.apply({ session_id: 'q', hook_event_name: 'PostToolUse', tool_name: tool });
    assert.deepEqual(hub.view().stats, { read: 2, edit: 1, run: 1 });
    hub.apply({ session_id: 'q', hook_event_name: 'UserPromptSubmit' });
    assert.deepEqual(hub.view().stats, {});
  } finally { hub.stop(); t.cleanup(); }
});

test('seen: green, red and questions go quiet after you looked; nothing else changes', async () => {
  const t = temp();
  const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile });
  try {
    await startListening(hub);
    hub.apply({ session_id: 'g', hook_event_name: 'Stop', last_assistant_message: 'Done.' });
    hub.apply({ session_id: 'r', hook_event_name: 'StopFailure', error_type: 'overloaded' });
    assert.equal(hub.view().state, 'error');
    hub.seen();
    assert.equal(hub.view().state, 'ready'); // eyes back to normal
    hub.apply({ session_id: 'w', hook_event_name: 'UserPromptSubmit' });
    hub.seen();
    assert.equal(hub.view().state, 'running'); // busy work is never hidden
  } finally { hub.stop(); t.cleanup(); }
});

test('status line prints usage and forwards it to the ring; your own status line is never replaced', async () => {
  const t = temp();
  setLanguage('en');
  const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile });
  try {
    await startListening(hub);
    const settings = JSON.parse(fs.readFileSync(t.settingsFile, 'utf8'));
    assert.match(settings.statusLine.command, /lumadock-statusline\.cjs" [a-f0-9]{48}$/);
    const token = settings.statusLine.command.split(' ').at(-1);
    hub.apply({ session_id: 's', hook_event_name: 'UserPromptSubmit' });
    const input = JSON.stringify({ session_id: 's', context_window: { used_percentage: 8.4 },
      rate_limits: { five_hour: { used_percentage: 23.5, resets_at: Math.floor(Date.now() / 1000) + 3600 }, seven_day: { used_percentage: 41.2 } } });
    // Async: the hook server runs in this process and answers with the status line text.
    const { execFile } = require('node:child_process');
    const out = await new Promise((resolve, reject) => {
      const child = execFile(process.execPath, [path.join(__dirname, '..', 'src', 'main', 'lumadock-statusline.cjs'), token], { encoding: 'utf8' }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
      child.stdin.end(input);
    });
    assert.equal(out.trim(), 'LumaDock · 5h: 24% · week: 41% · context: 8% used');
    const usage = await waitFor(() => {
      const u = hub.view().usage;
      return u.fiveHour && u.sevenDay && u.context != null ? u : null;
    }, 5000, 'status line usage did not arrive');
    assert.equal(usage.fiveHour.used, 24); assert.equal(usage.sevenDay.used, 41); assert.equal(usage.context, 8);

    const own = { type: 'command', command: 'echo my own status line' };
    fs.writeFileSync(t.settingsFile, JSON.stringify({ ...settings, statusLine: own }));
    hub.install(); hub.uninstall();
    assert.deepEqual(JSON.parse(fs.readFileSync(t.settingsFile, 'utf8')).statusLine, own);
  } finally { hub.stop(); t.cleanup(); }
});

test('answer typed in the island wakes Claude (exit 2); typing in the terminal cancels it (exit 0)', async () => {
  const t = temp();
  setLanguage('en');
  const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile });
  const { spawn } = require('node:child_process');
  const run = (token, sessionId) => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'main', 'lumadock-reply.cjs'), token]);
    let stderr = ''; child.stderr.on('data', d => { stderr += d; });
    child.stdin.end(JSON.stringify({ session_id: sessionId, hook_event_name: 'Stop' }));
    return new Promise(resolve => child.on('exit', code => resolve({ code, stderr })));
  };
  try {
    await startListening(hub);
    const stop = JSON.parse(fs.readFileSync(t.settingsFile, 'utf8')).hooks.Stop.flatMap(g => g.hooks).find(h => h.type === 'command');
    assert.equal(stop.asyncRewake, true); assert.match(stop.command, /lumadock-reply\.cjs/);
    const token = stop.command.split(' ').at(-1);

    hub.apply({ session_id: 'r', hook_event_name: 'Stop', last_assistant_message: 'Which color do you want?' });
    const woke = run(token, 'r');
    await waitFor(() => hub.view().canReply, 5000, 'reply wait did not open');
    assert.equal(hub.view().canReply, true);
    hub.reply('r', 'Blue please');
    const result = await woke;
    assert.equal(result.code, 2); assert.match(result.stderr, /Blue please/);
    assert.equal(hub.view().state, 'running');

    const cancelled = run(token, 'r');
    await waitFor(() => hub.view().canReply, 5000, 'second reply wait did not open');
    hub.apply({ session_id: 'r', hook_event_name: 'UserPromptSubmit' });
    assert.equal((await cancelled).code, 0);
    assert.throws(() => hub.reply('r', 'too late'), /no longer waiting/);
  } finally { hub.stop(); t.cleanup(); }
});

test('server only accepts posts with the right token', async () => {
  const t = temp();
  const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile });
  try {
    await startListening(hub);
    const token = fs.readFileSync(path.join(t.dir, 'claude-code-hook-token'), 'utf8');
    const post = (headers, body) => fetch('http://127.0.0.1:' + PORT + '/lumadock-hook', { method: 'POST', headers, body: JSON.stringify(body) });
    const evil = await post({ 'content-type': 'application/json', 'x-lumadock-token': 'wrong' }, { session_id: 'x', hook_event_name: 'UserPromptSubmit' });
    assert.equal(evil.status, 403); assert.equal(hub.view().state, 'ready');
    const good = await post({ 'content-type': 'application/json', 'x-lumadock-token': token }, { session_id: 'x', cwd: '/a/project', hook_event_name: 'UserPromptSubmit' });
    assert.equal(good.status, 200); assert.equal(await good.text(), '');
    const view = hub.view(); assert.equal(view.state, 'running'); assert.equal(view.connected, true); assert.equal(view.source.title, 'project');
  } finally { hub.stop(); t.cleanup(); }
});

test('a tool of an MCP server is called by its name, never mcp__server__tool', async () => {
  const t = temp(); setLanguage('en'); const hub = createHub({ userData: t.dir, settingsFile: t.settingsFile });
  try {
    await startListening(hub);
    const says = tool => { hub.apply({ session_id: 'm', cwd: '/w/site', hook_event_name: 'PreToolUse', tool_name: tool, tool_input: {} }); return hub.view().detail; };
    assert.equal(says('mcp__chrome-devtools__take_snapshot'), 'Using Chrome devtools');
    assert.equal(says('mcp__claude_ai_Gmail__search_threads'), 'Using Gmail');
    assert.equal(says('mcp__plugin_github_github__list_issues'), 'Using Github');
    assert.equal(says('mcp__1a59c906-04da-521d-bda7-7f71b9f9e01c__create_page'), 'Using Create page');
    assert.equal(says('TodoWrite'), 'Using TodoWrite');
  } finally { hub.stop(); t.cleanup(); }
});
