'use strict';
// Ollama: AI models that run on your own computer. No account, no key, and what you ask stays here.
// Settings → Connections finds it, starts it, downloads a model and picks one; the chat asks it (buddy-main.cjs).
//
//   look()      what is there: installed, running, the models that can talk, and which one you chose
//   answer()    asks the chosen model; its words come in one by one (onText)
//   pull(name)  downloads a model; look().pulling says how far it is
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { t } = require('../shared/i18n.cjs');

const HOME = 'http://127.0.0.1:11434';
const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i;
/** On this computer or in your own network: there plain http is fine. Everywhere else it has to be https. */
const NEARBY = /^(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|[a-z0-9-]+|[a-z0-9-]+\.(?:local|lan|home|internal))$/i;

/** "192.168.1.5", "localhost:11434/v1" … → the address to use, or '' when it is none. */
function address(raw) {
  const text = String(raw || '').trim(); if (!text) return HOME;
  let u; try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'http://' + text); } catch { return ''; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return '';
  const host = u.hostname === '0.0.0.0' ? '127.0.0.1' : u.hostname;
  if (u.protocol === 'http:' && !LOOPBACK.test(host) && !NEARBY.test(host)) return '';
  const port = u.port || (u.protocol === 'http:' && !/^https?:\/\/[^/]*:\d/i.test(text) ? '11434' : '');
  return `${u.protocol}//${host}${port ? ':' + port : ''}${u.pathname.replace(/\/(?:v1|api)?\/*$/, '').replace(/\/+$/, '')}`;
}
const local = url => { try { return LOOPBACK.test(new URL(url).hostname); } catch { return false; } };
const modelName = name => { const n = String(name || '').trim(); return n.length <= 120 && /^[a-z0-9][\w.-]*(?:\/[\w.-]+)*(?::[\w.-]+)?$/i.test(n) ? n : ''; };

/** Where the program is: { app, exe }. app starts it quietly in the tray, exe is the bare server. */
function findOllama({ platform = process.platform, env = process.env, home = os.homedir(), exists = fs.existsSync } = {}) {
  const first = list => list.find(p => p && exists(p)) || '';
  const onPath = name => first(String(env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':').filter(Boolean).map(d => path.join(d.replace(/^"|"$/g, ''), name)));
  if (platform === 'win32') {
    const exe = first([env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe')]) || onPath('ollama.exe');
    return exe ? { exe, app: first([path.join(path.dirname(exe), 'ollama app.exe')]) } : null;
  }
  const app = platform === 'darwin' ? first(['/Applications/Ollama.app', path.join(home, 'Applications', 'Ollama.app')]) : '';
  const exe = first(['/usr/local/bin/ollama', '/usr/bin/ollama', '/opt/homebrew/bin/ollama', path.join(home, '.local', 'bin', 'ollama')]) || onPath('ollama');
  return app || exe ? { app, exe } : null;
}

function problem(code, params = {}) { const e = new Error(code); e.code = code; e.params = params; return e; }

function createOllama({ file, fetch: ask = globalThis.fetch, find = findOllama, launch, home = HOME, patience = { first: 240000, next: 90000, start: 20000 } }) {
  let saved = null, pulling = null, stopPull = null, looked = null;
  const known = new Map(); // what a model can do, by its fingerprint (older versions only tell it one by one)

  function config() {
    if (!saved) { try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { saved = {}; } saved = { on: saved?.on === true, model: modelName(saved?.model), url: saved?.url ? address(saved.url) : '' }; }
    return saved;
  }
  function keep(next) { saved = { ...config(), ...next }; looked = null; try { fs.writeFileSync(file(), JSON.stringify(saved)); } catch {} }
  const url = () => config().url || home;

  async function call(route, { body, signal, ms = 4000 } = {}) {
    const res = await ask(url() + route, { method: body ? 'POST' : 'GET', signal: signal || AbortSignal.timeout(ms), ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (res.ok) return res;
    let why = ''; try { why = String((await res.json()).error || ''); } catch {}
    throw res.status === 404 && /not found/i.test(why) ? problem('gone') : problem('says', { why: (why || `HTTP ${res.status}`).slice(0, 200) });
  }

  async function abilities(m) {
    if (Array.isArray(m.capabilities)) return m.capabilities;
    const key = m.digest || m.name; if (known.has(key)) return known.get(key);
    let can = []; try { can = (await (await call('/api/show', { body: { model: m.name } })).json()).capabilities || []; } catch { return []; }
    known.set(key, can); return can;
  }
  /** What there is right now. Never throws. */
  async function look() {
    const c = config();
    if (looked && Date.now() - looked.at < 1500) return { ...(await looked.what), pulling: pulling && { ...pulling } };
    const what = (async () => {
      const base = { ok: true, on: c.on, model: c.model, url: url(), own: Boolean(c.url), local: local(url()), installed: Boolean(find()), running: false, version: '', models: [], gone: false };
      try {
        const [version, tags] = await Promise.all([call('/api/version', { ms: 2500 }).then(r => r.json()).catch(() => ({})), call('/api/tags', { ms: 2500 }).then(r => r.json())]);
        const all = (Array.isArray(tags?.models) ? tags.models : []).slice(0, 60);
        const models = (await Promise.all(all.map(async m => { const can = await abilities(m); return { name: String(m.name || ''), bytes: Number(m.size) || 0, cloud: Boolean(m.remote_host) || /[:-]cloud$/.test(String(m.name)), size: String(m.details?.parameter_size || ''), talks: !can.length || can.includes('completion'), sees: can.includes('vision'), thinks: can.includes('thinking') }; })))
          .filter(m => m.name && m.talks);
        return { ...base, running: true, installed: true, version: String(version?.version || ''), models, gone: Boolean(c.model) && !models.some(m => m.name === c.model) };
      } catch { return base; }
    })();
    looked = { at: Date.now(), what };
    return { ...(await what), pulling: pulling && { ...pulling } };
  }

  /** Use this model (or none any more). Without a name: the one you had, else the first that can see. (Ollama also has models in its cloud.) */
  async function connect({ on = true, model, url: where } = {}) {
    if (where !== undefined) { const next = address(where); if (!next) throw problem('address'); keep({ url: next === home ? '' : next }); }
    if (!on) { keep({ on: false }); return look(); }
    const now = await look(), names = now.models.map(m => m.name);
    const pick = [modelName(model), config().model].find(n => n && names.includes(n)) || [m => m.sees && !m.cloud, m => !m.cloud, () => true].map(fits => now.models.find(fits)).find(Boolean)?.name; // one that stays on this computer first
    if (!now.running) throw problem('off'); if (!pick) throw problem('empty');
    keep({ on: true, model: pick }); return look();
  }

  async function start() {
    const at = find(); if (!at) throw problem('missing');
    const until = Date.now() + patience.start; let now = await look();
    if (!now.running) launch(at);
    while (!now.running && Date.now() < until) { await new Promise(r => setTimeout(r, 400)); looked = null; now = await look(); }
    if (!now.running) throw problem('off');
    return now;
  }

  /** The lines of an answer that comes in bit by bit, one object per line. */
  async function* lines(body, alive = () => {}) {
    const text = new TextDecoder(); let rest = '';
    for await (const part of body) {
      alive(); rest += text.decode(part, { stream: true }); let at;
      while ((at = rest.indexOf('\n')) >= 0) { const line = rest.slice(0, at).trim(); rest = rest.slice(at + 1); if (line) yield JSON.parse(line); }
    }
    if (rest.trim()) yield JSON.parse(rest);
  }

  function pull(raw) {
    const name = modelName(raw); if (!name) throw problem('name'); if (pulling && !pulling.error) throw problem('busy');
    const control = new AbortController(), mine = pulling = { name, percent: 0, bytes: 0, total: 0, error: '' }; stopPull = () => control.abort();
    const sizes = new Map(); // a model comes in several files
    const job = (async () => {
      const res = await call('/api/pull', { body: { model: name, stream: true }, signal: control.signal });
      for await (const step of lines(res.body)) {
        if (step.error) throw problem('says', { why: String(step.error).slice(0, 200) });
        if (step.digest && step.total) sizes.set(step.digest, [Number(step.completed) || 0, Number(step.total)]);
        mine.bytes = [...sizes.values()].reduce((n, [done]) => n + done, 0); mine.total = [...sizes.values()].reduce((n, [, all]) => n + all, 0);
        mine.percent = Math.max(mine.percent, mine.total ? Math.min(100, Math.floor(mine.bytes / mine.total * 100)) : 0);
      }
      if (pulling === mine) pulling = null; looked = null;
      if (!config().on) await connect({ model: name.includes(':') ? name : name + ':latest' }).catch(() => {});
    })().catch(error => { looked = null; if (control.signal.aborted) { if (pulling === mine) pulling = null; } else { mine.error = error.code || 'off'; mine.why = error.params?.why || ''; } });
    return { ...mine, job };
  }
  function cancelPull() { stopPull?.(); pulling = null; }

  /** read(file): the text in a picture, for a model that cannot see. */
  async function answer(prompt, instructions, images = [], { json = false, onText = () => {}, signal, read = async () => '' } = {}) {
    let now = await look();
    if (!now.running) { if (!now.local || !now.installed) throw problem('off'); now = await start(); }
    const model = now.models.find(m => m.name === config().model); if (!model) throw problem('gone');
    let said = String(prompt);
    if (images.length && !model.sees) {
      const words = (await Promise.all(images.map(f => read(f).catch(() => '')))).join('\n').trim().slice(0, 12000);
      said += words ? `\n\nYou cannot see the screenshot. This is the text on it, read by the computer:\n${words}` : '\n\n(You cannot see the screenshot and no text could be read from it. Say so.)';
    }
    const control = new AbortController(); let timer = 0;
    const alive = ms => { clearTimeout(timer); timer = setTimeout(() => control.abort('slow'), ms); };
    const stopped = () => control.abort('stopped'); signal?.addEventListener('abort', stopped, { once: true });
    const need = Math.ceil((said.length + String(instructions).length) / 3) + 1500; // rough number of tokens; only long texts ask for more room than usual
    try {
      alive(patience.first);
      const res = await call('/api/chat', { signal: control.signal, body: { model: model.name, stream: true, ...(json ? { format: 'json' } : {}), ...(model.thinks ? { think: false } : {}),
        ...(need > 4096 ? { options: { num_ctx: Math.min(32768, Math.ceil(need / 4096) * 4096) } } : {}),
        messages: [{ role: 'system', content: String(instructions) }, { role: 'user', content: said, ...(images.length && model.sees ? { images: images.map(f => fs.readFileSync(f).toString('base64')) } : {}) }] } });
      let text = '';
      for await (const step of lines(res.body, () => alive(patience.next))) {
        if (step.error) throw problem('says', { why: String(step.error).slice(0, 200) });
        if (step.message?.content) { text += step.message.content; onText(clean(text)); }
      }
      if (!clean(text)) throw problem('silent');
      return clean(text);
    } catch (error) {
      if (control.signal.aborted) throw problem(control.signal.reason === 'stopped' ? 'stopped' : 'slow');
      throw error.code && error.params ? error : problem('off');
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', stopped); }
  }
  /** Some models think out loud: that is not the answer. */
  const clean = text => text.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').trim();

  return { look, connect, start, pull, cancelPull, answer, config: () => ({ ...config() }) };
}

/** What went wrong, for you to read. */
const WORDS = { off: 'buddy.errors.ollamaOff', missing: 'buddy.errors.ollamaMissing', gone: 'buddy.errors.ollamaGone', empty: 'buddy.errors.ollamaEmpty', slow: 'buddy.errors.ollamaSlow',
  stopped: 'buddy.errors.ollamaStopped', silent: 'buddy.errors.ollamaSilent', says: 'buddy.errors.ollamaSays', address: 'buddy.errors.ollamaAddress', name: 'buddy.errors.ollamaName', busy: 'buddy.errors.ollamaBusy' };
const words = (error, lang) => (WORDS[error?.code] ? t(WORDS[error.code], error.params, lang) : String(error?.message || error).slice(0, 200));

module.exports = { createOllama, findOllama, address, modelName, words, HOME };

// ---------------------------------------------------------------- in the app
const electron = require('electron');
if (electron?.app?.getPath) {
  const { app } = electron, { spawn } = require('node:child_process'), test = app.lumadockIsolated;
  module.exports.ollama = createOllama({
    file: () => path.join(app.getPath('userData'), 'ollama.json'),
    // A test run never talks to the Ollama of whoever runs it.
    home: test ? process.env.LUMADOCK_OLLAMA || 'http://127.0.0.1:9' : address(process.env.OLLAMA_HOST) || HOME, find: test ? () => (process.env.LUMADOCK_OLLAMA ? { app: '', exe: 'test' } : null) : findOllama,
    launch(at) {
      if (test) return;
      const [program, args] = process.platform === 'darwin' && at.app ? ['open', ['-j', '-a', at.app]] : at.app ? [at.app, ['hidden']] : [at.exe, ['serve']];
      const child = spawn(program, args, { detached: true, stdio: 'ignore', windowsHide: true }); child.on('error', () => {}); child.unref();
    }
  });
}
