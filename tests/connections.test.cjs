'use strict';
// Connections that new users set up: paths outside processes need in packaged builds, the Claude Code
// hook commands, Spotify 403 explanations and the per-architecture Codex runtime.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, execFile } = require('node:child_process');
// Async on purpose: the hook server lives in this process, a sync child would block it.
const run = (file, args, input) => new Promise((resolve, reject) => {
  const child = execFile(process.execPath, [file, ...args], { encoding: 'utf8' }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  child.stdin.end(input);
});
if (!process.env.LUMADOCK_HOOK_PORT) {
  const p = execFileSync(process.execPath, ['-e', "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close();});"], { encoding: 'utf8' }).trim();
  process.env.LUMADOCK_HOOK_PORT = /^\d+$/.test(p) ? p : '52898';
}

const {
  toUnpackedPath, isInsideAsar, toShellPath, findOnPath, findGitBash, nodeScriptCommand
} = require('../src/main/bundled-runtime.cjs');
const { createHub, statusLineText } = require('../src/main/claude-code-hooks.cjs');
const { describeSpotifyForbidden, classifySpotifyPlaylistsError } = require('../src/main/spotify-helpers.cjs');
const { otherCodexPackages, codexExecutable } = require('../scripts/ci/prepare-codex-runtime.cjs');
const { verify } = require('../scripts/ci/verify-packaged-app.cjs');
const { setLanguage } = require('../src/shared/i18n.cjs');

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-conn-'));
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('paths inside app.asar map to app.asar.unpacked; other paths stay as they are', () => {
  assert.equal(
    toUnpackedPath('C:\\Program Files\\LumaDock\\resources\\app.asar\\node_modules\\@openai\\codex\\vendor\\x\\codex.exe'),
    'C:\\Program Files\\LumaDock\\resources\\app.asar.unpacked\\node_modules\\@openai\\codex\\vendor\\x\\codex.exe'
  );
  assert.equal(
    toUnpackedPath('/opt/LumaDock/resources/app.asar/src/main/lumadock-reply.cjs'),
    '/opt/LumaDock/resources/app.asar.unpacked/src/main/lumadock-reply.cjs'
  );
  const already = '/opt/LumaDock/resources/app.asar.unpacked/src/main/x.cjs';
  assert.equal(toUnpackedPath(already), already);
  assert.equal(toUnpackedPath('/home/me/LumaDock/src/main/x.cjs'), '/home/me/LumaDock/src/main/x.cjs');
  assert.equal(isInsideAsar('/a/app.asar/b'), true);
  assert.equal(isInsideAsar('/a/app.asar.unpacked/b'), false);
  assert.equal(toShellPath('C:\\Users\\Ali Veli\\x.cjs', 'win32'), 'C:/Users/Ali Veli/x.cjs');
  assert.equal(toShellPath('/home/a\\b', 'linux'), '/home/a\\b');
});

test('node and Git Bash are found on PATH / in the usual places', () => {
  const files = new Set(['C:\\tools\\node\\node.exe', 'C:\\Program Files\\Git\\bin\\bash.exe', '/usr/local/bin/node']);
  const exists = file => files.has(file);
  assert.equal(findOnPath('node', { env: { Path: 'C:\\Windows;C:\\tools\\node', PATHEXT: '.COM;.EXE' }, platform: 'win32', exists }), 'C:\\tools\\node\\node.exe');
  assert.equal(findOnPath('node', { env: { PATH: '/usr/bin:/usr/local/bin' }, platform: 'linux', exists }), '/usr/local/bin/node');
  assert.equal(findOnPath('node', { env: { PATH: '/usr/bin' }, platform: 'linux', exists }), '');
  assert.equal(findGitBash({ env: { ProgramFiles: 'C:\\Program Files' }, exists }), 'C:\\Program Files\\Git\\bin\\bash.exe');
  assert.equal(findGitBash({ env: { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\git\\bash.exe' }, exists: f => f === 'D:\\git\\bash.exe' }), 'D:\\git\\bash.exe');
  assert.equal(findGitBash({ env: {}, exists }), '');
});

test('hook commands: plain node when installed, otherwise LumaDock itself in Node mode for the right shell', () => {
  const token = 'a'.repeat(48);
  assert.equal(
    nodeScriptCommand('C:\\Users\\me\\AppData\\Roaming\\LumaDock\\hooks\\lumadock-reply.cjs', [token], { platform: 'win32', nodePath: 'C:\\node\\node.exe' }),
    `node "C:/Users/me/AppData/Roaming/LumaDock/hooks/lumadock-reply.cjs" ${token}`
  );
  // Windows + Git Bash: Claude Code runs the command in bash.
  assert.equal(
    nodeScriptCommand('C:\\Users\\me\\hooks\\r.cjs', [token], { platform: 'win32', execPath: 'C:\\Program Files\\LumaDock\\LumaDock.exe', gitBash: 'C:\\Git\\bin\\bash.exe' }),
    `ELECTRON_RUN_AS_NODE=1 "C:/Program Files/LumaDock/LumaDock.exe" "C:/Users/me/hooks/r.cjs" ${token}`
  );
  // Windows without Git Bash: Claude Code falls back to PowerShell.
  assert.equal(
    nodeScriptCommand("C:\\Users\\O'Neil\\hooks\\r.cjs", [token], { platform: 'win32', execPath: 'C:\\Program Files\\LumaDock\\LumaDock.exe' }),
    `$env:ELECTRON_RUN_AS_NODE='1'; $input | & 'C:/Program Files/LumaDock/LumaDock.exe' 'C:/Users/O''Neil/hooks/r.cjs' ${token} | Write-Output; exit $LASTEXITCODE`
  );
  // macOS / Linux: sh -c.
  assert.equal(
    nodeScriptCommand('/home/me/.config/LumaDock/hooks/r.cjs', [token], { platform: 'linux', execPath: '/opt/LumaDock/lumadock' }),
    `ELECTRON_RUN_AS_NODE=1 "/opt/LumaDock/lumadock" "/home/me/.config/LumaDock/hooks/r.cjs" ${token}`
  );
});

test('installed hooks run copies of the scripts in userData, never files inside the app bundle', () => {
  const t = tempDir();
  const settingsFile = path.join(t.dir, 'claude', 'settings.json');
  try {
    // No node on PATH: LumaDock's own executable runs the script (bash/sh form on every OS here).
    const hub = createHub({ userData: t.dir, settingsFile, scriptRunner: { platform: process.platform, nodePath: '', execPath: '/opt/LumaDock/lumadock', gitBash: 'bash' } });
    hub.install();
    const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    const reply = settings.hooks.Stop.flatMap(g => g.hooks).find(h => h.type === 'command');
    const hooksDir = path.join(t.dir, 'hooks');
    assert.ok(reply.command.startsWith('ELECTRON_RUN_AS_NODE=1 "/opt/LumaDock/lumadock" '));
    assert.ok(reply.command.includes(`"${toShellPath(path.join(hooksDir, 'lumadock-reply.cjs'))}"`));
    assert.ok(settings.statusLine.command.includes(`"${toShellPath(path.join(hooksDir, 'lumadock-statusline.cjs'))}"`));
    assert.ok(!reply.command.includes('app.asar'));
    for (const name of ['lumadock-reply.cjs', 'lumadock-statusline.cjs', 'lumadock-mcp.cjs']) {
      assert.equal(
        fs.readFileSync(path.join(hooksDir, name), 'utf8'),
        fs.readFileSync(path.join(__dirname, '..', 'src', 'main', name), 'utf8')
      );
    }
    assert.equal(hub.installed(), true);
    // An older install pointing into the app bundle is not "installed" any more, so start() upgrades it.
    const legacy = JSON.parse(JSON.stringify(settings));
    legacy.statusLine.command = `node "/opt/LumaDock/resources/app.asar/src/main/lumadock-statusline.cjs" ${'b'.repeat(48)}`;
    fs.writeFileSync(settingsFile, JSON.stringify(legacy));
    assert.equal(hub.installed(), false);
  } finally { t.cleanup(); }
});

test('hook scripts only use Node built-ins, so a copied script runs on its own', () => {
  for (const name of ['lumadock-reply.cjs', 'lumadock-statusline.cjs', 'lumadock-mcp.cjs']) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', name), 'utf8');
    const requires = [...source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => m[1]);
    assert.deepEqual(requires.filter(r => !r.startsWith('node:')), [], `${name} requires ${requires.join(', ')}`);
  }
});

test('status line: LumaDock sends the text in the island language; without LumaDock it still prints', async () => {
  const t = tempDir();
  const settingsFile = path.join(t.dir, 'claude', 'settings.json');
  setLanguage('tr');
  const hub = createHub({ userData: t.dir, settingsFile });
  try {
    hub.install(); hub.start();
    const deadline = Date.now() + 5000;
    while (!hub.view().connected) {
      if (Date.now() > deadline) throw new Error('hook server did not start');
      await new Promise(r => setTimeout(r, 10));
    }
    const token = JSON.parse(fs.readFileSync(settingsFile, 'utf8')).statusLine.command.split(' ').at(-1);
    const copied = path.join(t.dir, 'hooks', 'lumadock-statusline.cjs');
    const input = JSON.stringify({ session_id: 's', context_window: { used_percentage: 8 }, rate_limits: { five_hour: { used_percentage: 23.5 } } });
    const out = await run(copied, [token], input);
    assert.equal(out.trim(), 'LumaDock · 5 sa: %24 · bağlam: %8 dolu');
    hub.stop();
    const offline = await run(copied, [token], input);
    assert.equal(offline.trim(), 'LumaDock · 5h: 24% · context: 8% used');
  } finally { hub.stop(); setLanguage('en'); t.cleanup(); }
});

test('status line text is built from the forwarded usage', () => {
  setLanguage('en');
  assert.equal(statusLineText({ five_hour: { used: 10 }, seven_day: { used: 50 }, context: 3 }), 'LumaDock · 5h: 10% · week: 50% · context: 3% used');
  assert.equal(statusLineText({}), 'LumaDock');
});

test('Spotify 403s are explained: Development Mode user list and Premium', () => {
  setLanguage('en');
  const unregistered = 'Check settings on developer.spotify.com/dashboard, the user may not be registered.';
  assert.match(describeSpotifyForbidden(unregistered), /at most 5 users/);
  assert.match(describeSpotifyForbidden(unregistered), /127\.0\.0\.1:8888\/callback/);
  assert.match(describeSpotifyForbidden(unregistered, { isCustom: true }), /User Management/);
  assert.match(describeSpotifyForbidden('Player command failed: Premium required PREMIUM_REQUIRED'), /Premium/);
  assert.equal(describeSpotifyForbidden('Forbidden'), '');
  const friendly = Object.assign(new Error('plain text'), { status: 403, friendly: true });
  assert.equal(classifySpotifyPlaylistsError(friendly).error, 'plain text');
  assert.match(classifySpotifyPlaylistsError(Object.assign(new Error('Forbidden'), { status: 403 })).error, /Spotify 403/);
});

test('Codex runtime: one platform package per build, executable found in both vendor layouts', () => {
  assert.deepEqual(
    otherCodexPackages(['codex', 'codex-darwin-arm64', 'codex-darwin-x64', 'codex-linux-x64', 'something-else'], 'darwin-x64'),
    ['codex-darwin-arm64', 'codex-linux-x64']
  );
  const t = tempDir();
  try {
    const pkg = path.join(t.dir, 'codex-linux-arm64');
    assert.equal(codexExecutable(pkg, 'linux-arm64'), '');
    fs.mkdirSync(path.join(pkg, 'vendor', 'aarch64-unknown-linux-musl', 'bin'), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'vendor', 'aarch64-unknown-linux-musl', 'bin', 'codex'), '');
    assert.equal(codexExecutable(pkg, 'linux-arm64'), path.join(pkg, 'vendor', 'aarch64-unknown-linux-musl', 'bin', 'codex'));
  } finally { t.cleanup(); }
});

test('packed app check catches a missing or foreign Codex and unpacked hook scripts', () => {
  const t = tempDir();
  try {
    const res = path.join(t.dir, 'resources');
    fs.mkdirSync(res, { recursive: true });
    fs.writeFileSync(path.join(res, 'app.asar'), '');
    const problems = verify(res, 'win32', 'x64');
    assert.ok(problems.some(p => /Codex executable/.test(p)));
    assert.ok(problems.some(p => /lumadock-reply/.test(p)));
    assert.ok(problems.some(p => /volume-watch\.ps1/.test(p)));

    const unpacked = path.join(res, 'app.asar.unpacked');
    const bin = path.join(unpacked, 'node_modules', '@openai', 'codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc', 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'codex.exe'), '');
    fs.mkdirSync(path.join(unpacked, 'node_modules', '@openai', 'codex-linux-x64'), { recursive: true });
    fs.mkdirSync(path.join(unpacked, 'src', 'main'), { recursive: true });
    for (const name of ['lumadock-reply.cjs', 'lumadock-statusline.cjs', 'lumadock-mcp.cjs']) fs.writeFileSync(path.join(unpacked, 'src', 'main', name), '');
    fs.cpSync(path.join(__dirname, '..', 'src', 'native'), path.join(unpacked, 'src', 'native'), { recursive: true });
    assert.deepEqual(verify(res, 'win32', 'x64'), ['other Codex platform packages were packed too: codex-linux-x64']);
    fs.rmSync(path.join(unpacked, 'node_modules', '@openai', 'codex-linux-x64'), { recursive: true });
    assert.deepEqual(verify(res, 'win32', 'x64'), []);
  } finally { t.cleanup(); }
});
