'use strict';
// Start the real LumaDock isolated and drive it: screenshots (snap.cjs) and UI tests (tests/ui/*.ui.cjs).
//
//   const app = await launch();                    // own userData, own home (~/.claude, ~/.codex), own hook port
//   await app.eval("setMode('expanded')");         // run JS in the island (async, returns JSON values)
//   await app.main("return require('electron').app.getVersion()");   // the same in the main process
//   await app.stub({ 'spotify:get-state': { connected: true } });   // answer IPC calls yourself; app.calls() lists them
//   await app.mouse('down', x, y);                 // real, trusted mouse events (also 'up', 'move', 'click')
//   await app.hook({ session_id, hook_event_name, … });   // speak to it like Claude Code does
//   const win = await app.settings('studio');      // open the Settings window; it has eval, mouse, at, click, key, type, shot too
//   await app.shot('file.png'); await app.close();
//
// Nothing of the installed app, its settings, the real ~/.claude or your GitHub account is read or changed, and it sends
// no Windows notifications and makes no sound (dev-isolation.cjs).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const freePort = () => new Promise(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

async function until(fn, timeoutMs, what) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let value = null;
    try { value = await fn(); } catch {}
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out: ${what}`);
    await sleep(100);
  }
}

async function launch({ boot = 4500, keep = false, prefs = null, files = {}, env: more = {} } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-dev-'));
  const home = path.join(profile, 'home'), userData = path.join(profile, 'userData');
  fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(userData, { recursive: true });
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(userData, name), JSON.stringify(data)); // what LumaDock kept from before
  const debugPort = await freePort(), hookPort = await freePort(), mainPort = await freePort();
  const env = { ...process.env, LUMADOCK_USER_DATA: userData, LUMADOCK_HOOK_PORT: String(hookPort), USERPROFILE: home, HOME: home, CODEX_HOME: path.join(home, '.codex'), ...more };
  for (const key of ['ELECTRON_RUN_AS_NODE', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key];
  // LUMADOCK_APP=<path of a packed LumaDock.exe>: drive that copy, to see that it works installed, too
  const packed = process.env.LUMADOCK_APP;
  const child = spawn(packed || require(path.join(ROOT, 'node_modules', 'electron')), [`--inspect=127.0.0.1:${mainPort}`, ...(packed ? [] : [ROOT]), `--remote-debugging-port=${debugPort}`], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = ''; child.stderr.on('data', d => { stderr = (stderr + d).slice(-4000); });
  const exited = new Promise(resolve => child.once('exit', resolve));
  const errors = [];
  const sockets = []; let mainWs = null;
  const close = async () => {
    for (const ws of [...sockets, mainWs]) try { ws?.close(); } catch {}
    child.kill();
    await Promise.race([exited, sleep(5000)]); await sleep(300);
    // Windows (or a virus scanner) can hold a file a little longer: a folder in the temp directory is no reason to fail.
    if (!keep) try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 }); } catch (e) { console.warn(`left behind: ${profile} (${e.code})`); }
  };
  try {
    /** Attach to one window of the app and return the ways to drive it. */
    const attach = async (page, what) => {
      const target = await until(async () => (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(t => t.type === 'page' && page.test(t.url)), 40000, what);
      const ws = new WebSocket(target.webSocketDebuggerUrl); sockets.push(ws);
      await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
      let seq = 0; const waiting = new Map();
      ws.onmessage = ev => {
        const m = JSON.parse(ev.data);
        if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);
        else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description ?? '').join(' '));
        const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id);
        if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
      };
      const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
      await send('Page.enable'); await send('Runtime.enable');
      const evaluate = async js => {
        const r = await send('Runtime.evaluate', { expression: `(async () => { ${js} })()`, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      };
      const mouse = async (kind, x, y, which = 'left') => {
        const one = (type, pressed) => { const buttons = pressed && which === 'middle' ? 4 : pressed; return send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : which, buttons, clickCount: type === 'mouseMoved' ? 0 : 1 }); };
        if (kind === 'move') return one('mouseMoved', mouse.held ? 1 : 0);
        if (kind === 'down') { await one('mouseMoved', 0); mouse.held = true; return one('mousePressed', 1); }
        if (kind === 'up') { mouse.held = false; return one('mouseReleased', 0); }
        await one('mouseMoved', 0); await one('mousePressed', 1); return one('mouseReleased', 0);
      };
      /** Middle of an element, as the mouse sees it (scrolled into view first). */
      const at = selector => evaluate(`const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null`);
      const click = async selector => { const p = await until(() => at(selector), 5000, `element ${selector}`); await mouse('click', p.x, p.y); };
      return { send, eval: evaluate, mouse, at, click,
        key: async (key, code = key, { ctrl, alt, shift } = {}) => {
          const text = ctrl || alt ? '' : key === 'Enter' ? '\r' : key === ' ' ? ' ' : '', digit = /^Digit(\d)$/.exec(code);
          const base = { key, code, modifiers: (alt ? 1 : 0) + (ctrl ? 2 : 0) + (shift ? 8 : 0), windowsVirtualKeyCode: digit ? 48 + Number(digit[1]) : { Tab: 9, Enter: 13, Escape: 27, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 }[key] || 0 };
          await send('Input.dispatchKeyEvent', { type: 'keyDown', ...base, ...(text ? { text } : {}) }); await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
        },
        type: text => send('Input.insertText', { text }),
        shot: async file => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(data, 'base64')); return file; } };
    };
    const island = await attach(/mascot\.html/, 'the island window'), evaluate = island.eval;
    await sleep(boot);
    // On a busy computer the start takes longer. Its hello makes the island small when it begins, so wait for that first.
    await until(() => evaluate('return introFinished'), 20000, 'the start'); await sleep(250);
    await evaluate('window.__lumadockStayOpen = true'); // the island does not fold away because no mouse is over it
    if (prefs) await evaluate(`Object.assign(window.__lumadockPrefs(), ${JSON.stringify(prefs)})`);
    let mainSeq = 0; const mainWaiting = new Map();
    const main = async js => {
      if (!mainWs) {
        const [node] = await (await fetch(`http://127.0.0.1:${mainPort}/json/list`)).json();
        mainWs = new WebSocket(node.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { mainWs.onopen = resolve; mainWs.onerror = reject; });
        mainWs.onmessage = ev => { const m = JSON.parse(ev.data), done = mainWaiting.get(m.id); mainWaiting.delete(m.id); done?.(m); };
      }
      const m = await new Promise(resolve => { const id = ++mainSeq; mainWaiting.set(id, resolve); mainWs.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(async () => { ${js} })()`, awaitPromise: true, returnByValue: true, includeCommandLineAPI: true } })); });
      if (m.error || m.result.exceptionDetails) throw new Error(m.error?.message || m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text);
      return m.result.result.value;
    };
    const stub = answers => main(`const { ipcMain } = require('electron'); globalThis.__calls ||= [];
      for (const [channel, answer] of Object.entries(${JSON.stringify(answers)})) { ipcMain.removeHandler(channel); ipcMain.handle(channel, (_e, ...args) => { globalThis.__calls.push([channel, ...args]); return answer; }); }`);
    const calls = channel => main(`return (globalThis.__calls || []).filter(c => ${JSON.stringify(channel || '')} === '' || c[0] === ${JSON.stringify(channel || '')}).map(c => c.slice(${channel ? 1 : 0}))`);
    const token = () => fs.readFileSync(path.join(userData, 'claude-code-hook-token'), 'utf8').trim();
    const post = (route, body) => fetch(`http://127.0.0.1:${hookPort}${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-lumadock-token': token() }, body: JSON.stringify(body) });
    const settings = async (tab = '') => { await evaluate(`window.lumadock.settingsOpen(${JSON.stringify(tab)})`); const win = await attach(/settings-app\.html/, 'the Settings window'); await win.send('Emulation.setFocusEmulationEnabled', { enabled: true }); return win; }; // it can be typed in while you work in another window
    return { ...island, errors, main, stub, calls, until, sleep, close, profile, settings,
      hook: event => post('/lumadock-hook', event), wait: event => post('/lumadock-wait', event), status: usage => post('/lumadock-status', usage), tool: data => post('/lumadock-mcp', data).then(r => r.json()) };
  } catch (error) {
    await close();
    throw new Error(`${error.message}${stderr ? '\n' + stderr : ''}`);
  }
}

module.exports = { launch, until, sleep, ROOT };
