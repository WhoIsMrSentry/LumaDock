#!/usr/bin/env node
'use strict';
// Screenshots of the real island, without touching the real installation.
//
//   node scripts/dev/snap.cjs --out shots/ --shot apps:"setMode('expanded');setView('apps')" --shot home:"setView('home')"
//
// Starts LumaDock (dev Electron) isolated: its own userData (LUMADOCK_USER_DATA), its own home folder
// (so ~/.claude, ~/.codex are temp copies), and its own hook port, then drives the island through the
// Chrome DevTools Protocol and saves one PNG per --shot. Options: --wait <ms> before each shot (default 900),
// --boot <ms> after start (default 4500), --keep (leave the temp profile), --width/--height (window).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const ROOT = path.resolve(__dirname, '..', '..');

function parseArgs(argv) {
  const opts = { shots: [], out: path.join(ROOT, 'shots'), wait: 900, boot: 4500, keep: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--shot') { const v = argv[++i]; const c = v.indexOf(':'); opts.shots.push({ name: v.slice(0, c), js: v.slice(c + 1) }); }
    else if (a === '--out') opts.out = path.resolve(argv[++i]);
    else if (a === '--wait') opts.wait = Number(argv[++i]);
    else if (a === '--boot') opts.boot = Number(argv[++i]);
    else if (a === '--keep') opts.keep = true;
  }
  if (!opts.shots.length) opts.shots.push({ name: 'island', js: '' });
  return opts;
}

const freePort = () => new Promise(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitForTarget(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find(t => t.type === 'page' && /mascot\.html/.test(t.url));
      if (page) return page;
    } catch {}
    await sleep(300);
  }
  throw new Error('island window did not appear (mascot.html)');
}

function cdp(wsUrl, onEvent = () => {}) {
  const ws = new WebSocket(wsUrl);
  let id = 0; const pending = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.method) { onEvent(m.method, m.params); return; } const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } };
  const ready = new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  return {
    ready,
    send: (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })); }),
    close: () => ws.close()
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-snap-'));
  const home = path.join(profile, 'home');
  fs.mkdirSync(home, { recursive: true });
  const debugPort = await freePort(), hookPort = await freePort();
  const electron = require(path.join(ROOT, 'node_modules', 'electron'));
  const env = { ...process.env, LUMADOCK_USER_DATA: path.join(profile, 'userData'), LUMADOCK_HOOK_PORT: String(hookPort),
    USERPROFILE: home, HOME: home, CODEX_HOME: path.join(home, '.codex'), ELECTRON_ENABLE_LOGGING: '0' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, [ROOT, `--remote-debugging-port=${debugPort}`], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = ''; child.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
  try {
    const target = await waitForTarget(debugPort);
    const errors = [];
    const c = cdp(target.webSocketDebuggerUrl, (method, params) => {
      if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails?.exception?.description || params.exceptionDetails?.text);
      else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') errors.push(params.args.map(a => a.value ?? a.description ?? '').join(' '));
    });
    await c.ready;
    await c.send('Page.enable'); await c.send('Runtime.enable');
    await sleep(opts.boot);
    await c.send('Runtime.evaluate', { expression: 'window.__lumadockStayOpen = true' });
    fs.mkdirSync(opts.out, { recursive: true });
    for (const shot of opts.shots) {
      if (shot.js) {
        const r = await c.send('Runtime.evaluate', { expression: `(async () => { ${shot.js} })()`, awaitPromise: true });
        if (r.exceptionDetails) console.error(`[snap] ${shot.name}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
      }
      await sleep(opts.wait);
      const { data } = await c.send('Page.captureScreenshot', { format: 'png' });
      const file = path.join(opts.out, `${shot.name}.png`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      console.log(`[snap] ${file}`);
    }
    if (errors.length) console.log('[snap] page errors:\n  ' + errors.map(e => String(e).split('\n').slice(0, 3).join('\n    ')).join('\n  '));
    else console.log('[snap] no page errors');
    c.close();
  } catch (error) {
    console.error('[snap] failed:', error.message);
    if (stderr) console.error(stderr);
    process.exitCode = 1;
  } finally {
    child.kill();
    await sleep(800);
    if (!opts.keep) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    else console.log(`[snap] profile kept: ${profile}`);
  }
}

main();
