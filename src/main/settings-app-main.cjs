// @ts-nocheck
// LumaDock Settings: settings as their own app, with your character live next to every choice.
// Opened from the island's gear (settings-bridge-ui.js) or from the tray menu (tray-main.cjs).
// The options themselves live in the island: this window (src/ui/settings/) asks for them and sends back what you change.
const { app, BrowserWindow, ipcMain, net, shell, dialog, globalShortcut } = require('electron');
const path = require('node:path');
const { t, setLanguage } = require('../shared/i18n.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const handleIpc = (ch, fn) => ipcMain?.handle?.(ch, fn);
const onIpc = (ch, fn) => ipcMain?.on?.(ch, fn);
let win = null, dirty = false, closing = false;
// Its own app for Windows: own name, own icon, own taskbar button (tray-main.cjs makes the Start menu shortcut).
const APP_ID = 'com.lumadock.settings', APP_NAME = 'LumaDock Settings', ICON = path.join(ROOT, 'assets', process.platform === 'win32' ? 'settings-icon.ico' : 'icon-512.png');
// light or dark, chosen in the app (the window's own buttons top right follow it)
const THEMES = { dark: { bg: '#0e0f11', symbol: '#e6e6ea' }, light: { bg: '#f6f6f8', symbol: '#1a1b1e' } };
const island = () => BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && /mascot\.html/.test(w.webContents.getURL()));
const fromApp = e => win && !win.isDestroyed() && e.sender === win.webContents;
const fromIsland = e => /mascot\.html/.test(e.senderFrame?.url || '');
const faceWanted = on => island()?.webContents.executeJavaScript(`window.__lumadockFaceForSettings = ${on ? 'true' : 'false'}`).catch(() => {});

let theme = 'dark';
const TABS = ['home', 'connect', 'ai', 'apps', 'studio', 'character', 'general', 'island', 'notify', 'news'];
function open(tab) {
  if (tab === 'karakter') tab = 'character';
  if (tab === 'wardrobe') tab = 'studio';
  tab = TABS.includes(tab) ? tab : '';
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
    if (tab) win.webContents.send('settings-app:goto', tab);
    return;
  }
  win = new BrowserWindow({
    width: 1120, height: 760, minWidth: 820, minHeight: 560, show: false, title: APP_NAME,
    backgroundColor: THEMES[theme].bg, icon: ICON,
    ...(process.platform === 'linux'
      ? { frame: true, autoHideMenuBar: true }
      : {
          titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
          ...(process.platform !== 'darwin' ? { titleBarOverlay: { color: THEMES[theme].bg, symbolColor: THEMES[theme].symbol, height: 44 } } : {})
        }),
    webPreferences: { preload: path.join(ROOT, 'settings-app-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setMenuBarVisibility(false);
  if (process.platform === 'win32') {
    try {
      win.setAppDetails({ appId: APP_ID, appIconPath: ICON, appIconIndex: 0, relaunchDisplayName: APP_NAME,
        relaunchCommand: `"${process.execPath}" ` + (app.isPackaged ? '' : `"${app.getAppPath()}" `) + '--settings' });
    } catch {}
  }
  win.loadFile(path.join(ROOT, 'settings-app.html'), tab ? { query: { tab } } : {});
  win.once('ready-to-show', () => { win.show(); win.focus(); });
  win.on('blur', () => pauseShortcuts(false));
  win.on('show', () => faceWanted(true));
  win.on('hide', () => faceWanted(false));
  win.on('minimize', () => faceWanted(false));
  win.on('restore', () => faceWanted(true));
  // closing with changes that are not saved yet: ask first
  win.on('close', e => {
    if (!dirty || closing) return;
    e.preventDefault();
    const buttons = [
      t('settings.unsavedDialog.save'),
      t('settings.unsavedDialog.dontSave'),
      t('settings.unsavedDialog.cancel')
    ];
    const message = t('settings.unsavedDialog.message');
    const detail = t('settings.unsavedDialog.detail');
    dialog.showMessageBox(win, { type: 'question', title: t('common.appName'), noLink: true, defaultId: 0, cancelId: 2,
      buttons, message, detail })
      .then(async ({ response }) => {
        if (response === 2 || !win) return;
        await relay({ kind: response === 0 ? 'save' : 'discard' });
        closing = true; win?.close();
      });
  });
  win.on('closed', () => {
    win = null; dirty = false; closing = false; faceWanted(false); pauseShortcuts(false);
    island()?.webContents.executeJavaScript('window.__lumadockSettingsClosed?.()').catch(() => {}); // an unsaved draft is gone
  });
  // links in settings (for example "how to get your calendar link") open in the browser
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) require('electron').shell.openExternal(url); return { action: 'deny' }; });
}

// Ask the island, or give it a change; it always answers with how things are now.
async function relay(req) {
  const isl = island();
  if (!isl) return { ok: false, error: t('settings.wait') };
  try { return { ok: true, ...(await isl.webContents.executeJavaScript(`window.__lumadockRemoteSettings(${JSON.stringify(req)})`)) }; }
  catch (error) { const msg = error instanceof Error ? error.message : String(error); return { ok: false, error: msg.slice(0, 200) }; }
}
// Only plain data of a sensible size; the island decides what is a real option, colour or accessory (settings/options.js, character/look.js).
const cleanLook = look => { try { const s = JSON.stringify(look); return look && typeof look === 'object' && !Array.isArray(look) && s.length < 4000 ? JSON.parse(s) : undefined; } catch { return undefined; } };
const KINDS = ['options', 'set', 'reset', 'demo', 'test', 'shortcut', 'power', 'save', 'discard', 'look', 'play', 'sound', 'apps'];
const word = (v, max) => (typeof v === 'string' ? v.slice(0, max) : undefined);
const clean = req => ({
  kind: KINDS.includes(req?.kind) ? req.kind : 'options',
  id: word(req?.id, 24),
  key: word(req?.key, 32),
  value: typeof req?.value === 'boolean' || Number.isFinite(req?.value) ? req.value : word(req?.value, 2000),
  on: req?.on === true,
  look: cleanLook(req?.look),
  name: word(req?.name, 24),
  gesture: word(req?.gesture, 24),
  ms: Number.isFinite(req?.ms) ? req.ms : undefined
});

onIpc('settings-app:open', (e, tab) => { if (fromIsland(e)) open(tab); });
handleIpc('settings-app:get', async (e, req) => {
  if (!fromApp(e)) return null;
  const r = await relay(clean(req));
  if (r?.info) {
    dirty = !!r.info.dirty;
    if (r.info.lang === 'en' || r.info.lang === 'tr') setLanguage(r.info.lang, { persist: false });
  }
  return r;
});
// While you press a new shortcut the current ones must not go off.
const pauseShortcuts = on => { try { globalShortcut?.setSuspended?.(on); } catch {} };
onIpc('settings-app:recording', (e, on) => { if (fromApp(e)) pauseShortcuts(on === true); });
onIpc('settings-app:theme', (e, name) => {
  if (!fromApp(e) || !THEMES[name]) return;
  theme = name;
  try { win.setTitleBarOverlay({ color: THEMES[name].bg, symbolColor: THEMES[name].symbol, height: 44 }); win.setBackgroundColor(THEMES[name].bg); } catch {}
});
onIpc('settings-app:frame', (e, url) => { // the app's own Robo, drawn by the island from your draft (buddy-ui.js)
  if (fromIsland(e) && win && !win.isDestroyed() && typeof url === 'string' && url.startsWith('data:image/')) win.webContents.send('settings-app:face', url);
});
app?.on?.('lumadock-open-settings', () => open()); // tray menu, or the Start menu shortcut while LumaDock runs
if (app && process.argv.includes('--settings')) app.whenReady().then(() => setTimeout(() => open(), 1200)); // started from the Start menu shortcut

// Home and Connections: your name, what your AI did, and which AIs LumaDock follows (ai-monitor-main.cjs).
const os = require('node:os'), fs = require('node:fs');
const userName = () => { const n = String(os.userInfo().username || '').replace(/[._-]+/g, ' ').trim(); return n ? n[0].toUpperCase() + n.slice(1) : ''; };
async function connections() {
  const m = app.lumadockMonitor; if (!m) return { ok: false };
  const view = m.view(), auto = (await m.handlers['ai-monitor:auto-get']()).auto;
  const by = id => view.providers.find(p => p.provider === id) || {};
  const item = (id, on, available, p) => ({ id, on: !!on, available, soon: !!p.soon, state: p.connected ? (p.permission ? 'question' : p.state) : 'off', detail: p.detail || '', project: p.source?.title || '' });
  const local = ollama.config();
  return { ok: true, webMonitor: !view.chatSoon, ollama: { on: local.on && Boolean(local.model), model: local.model }, agentTools: (await m.handlers['ai-monitor:tools-get']()).on, list: [
    item('claudecode', by('claudecode').hooksInstalled, fs.existsSync(path.join(os.homedir(), '.claude')), by('claudecode')),
    item('codex', by('codex').hooksInstalled, by('codex').available !== false, by('codex')),
    item('gemini', by('gemini').hooksInstalled, by('gemini').available !== false, by('gemini')),
    item('cursor', by('cursor').hooksInstalled, by('cursor').available !== false, by('cursor')),
    item('claude', auto.claude, !view.chatSoon, by('claude')),
    item('chatgpt', auto.chatgpt, !view.chatSoon, by('chatgpt'))
  ] };
}
async function connect(id, on) {
  const h = app.lumadockMonitor?.handlers; if (!h) throw new Error(t('settings.wait'));
  if (id === 'agentTools') await h['ai-monitor:tools-set']({ on });
  else if (id === 'webMonitor') await h['ai-monitor:set-chat-soon']({ enabled: !on });
  else if (['claudecode', 'codex', 'gemini', 'cursor'].includes(id)) await h[on ? 'ai-monitor:hooks-install' : 'ai-monitor:hooks-uninstall']({ agent: id === 'claudecode' ? 'claude' : id });
  else if (id === 'claude' || id === 'chatgpt') { const r = await h['ai-monitor:auto-set']({ provider: id, on }); if (on && !r.found) return { ...(await connections()), waiting: id }; }
  return connections();
}
// Models on this computer (ollama-main.cjs).
const { ollama, words: ollamaWords } = require('./ollama-main.cjs');
const OLLAMA = {
  look: () => ollama.look(), start: () => ollama.start(), stop: () => { ollama.cancelPull(); return ollama.look(); },
  use: async req => { const r = await ollama.connect({ model: word(req.model, 120) }); app.emit('lumadock-ai-chosen', 'ollama'); return r; },
  off: () => ollama.connect({ on: false }),
  pull: req => { ollama.pull(word(req.model, 120)); return ollama.look(); },
  address: async req => { try { return await ollama.connect({ url: word(req.url, 200) || '', on: ollama.config().on }); } catch (error) { if (['off', 'empty'].includes(error.code)) return ollama.look(); throw error; } }
};
handleIpc('settings-app:ollama', async (e, req) => {
  if (!fromApp(e) || !Object.hasOwn(OLLAMA, req?.do)) return null;
  try { return await OLLAMA[req.do](req); } catch (error) { return { ok: false, error: ollamaWords(error) }; }
});
handleIpc('settings-app:home', e => fromApp(e) ? { ok: true, user: userName(), history: app.lumadockMonitor?.history() || [] } : null);
handleIpc('settings-app:connections', e => fromApp(e) ? connections() : null);
handleIpc('settings-app:connect', async (e, req) => {
  if (!fromApp(e) || !['claudecode', 'codex', 'gemini', 'cursor', 'claude', 'chatgpt', 'webMonitor', 'agentTools'].includes(req?.id)) return null;
  try { return await connect(req.id, req.on === true); } catch (error) { const msg = error instanceof Error ? error.message : String(error); return { ok: false, error: msg }; }
});

// News & Updates: live GitHub commits, releases and tags from WhoIsMrSentry/LumaDock
const GITHUB_REPO = 'WhoIsMrSentry/LumaDock';
const GITHUB_API = `https://api.github.com/repos/${GITHUB_REPO}`;
let news = null, newsAt = 0;

let cachedCurrentHash = '';
function currentGitHash() {
  if (cachedCurrentHash) return cachedCurrentHash;
  try {
    if (fs.existsSync(path.join(ROOT, '.git'))) {
      const { execSync } = require('node:child_process');
      cachedCurrentHash = execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (cachedCurrentHash) return cachedCurrentHash;
    }
  } catch {}
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    cachedCurrentHash = String(pkg.buildHash || pkg.version || '');
  } catch { cachedCurrentHash = ''; }
  return cachedCurrentHash;
}

async function getNews() {
  if (news && Date.now() - newsAt < 2 * 60 * 1000) return news;
  const currentHash = currentGitHash();
  const currentVersion = app.getVersion();

  try {
    const [relRes, comRes] = await Promise.all([
      net.fetch(`${GITHUB_API}/releases?per_page=5`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'LumaDock' } }).catch(() => null),
      net.fetch(`${GITHUB_API}/commits?per_page=8`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'LumaDock' } }).catch(() => null)
    ]);

    let list = [];
    if (relRes?.ok) {
      const rels = (await relRes.json()).filter(r => !r.draft);
      list = rels.map(r => ({
        tag: String(r.tag_name || ''),
        name: String(r.name || r.tag_name || ''),
        body: String(r.body || '').slice(0, 8000),
        date: r.published_at || r.created_at || '',
        url: String(r.html_url || ''),
        beta: !!r.prerelease,
        hash: ''
      }));
    }

    // No releases yet: the latest commits are the news
    if (!list.length && comRes?.ok) {
      const commits = await comRes.json();
      if (Array.isArray(commits)) {
        list = commits.slice(0, 6).map(c => ({
          tag: 'v' + currentVersion,
          name: String(c.commit?.message || '').split('\n')[0].slice(0, 100),
          body: String(c.commit?.message || ''),
          date: c.commit?.author?.date || c.commit?.committer?.date || '',
          url: c.html_url || `https://github.com/${GITHUB_REPO}`,
          beta: true,
          hash: String(c.sha || '').slice(0, 7)
        }));
      }
    }

    // Fallback: If GitHub API had no items (offline/rate-limited), read latest commits from local git history
    if (!list.length) {
      try {
        const { execSync } = require('node:child_process');
        const raw = execSync('git log -n 6 --format="%h%x09%s%x09%an%x09%aI"', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
        list = raw.trim().split('\n').filter(Boolean).map(line => {
          const [h, msg, author, d] = line.split('\t');
          return {
            tag: 'v' + currentVersion,
            name: msg || h,
            body: msg || '',
            date: d || new Date().toISOString(),
            url: `https://github.com/${GITHUB_REPO}/commit/${h}`,
            beta: true,
            hash: h || currentHash
          };
        });
      } catch {}
    }

    news = {
      ok: true,
      repo: GITHUB_REPO,
      version: currentVersion,
      hash: currentHash,
      releases: list
    };
    newsAt = Date.now();
    return news;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, version: currentVersion, hash: currentHash, error: msg };
  }
}
handleIpc('settings-app:news', e => fromApp(e) ? getNews() : null);

const isAllowedExternalUrl = url => /^https:\/\/(github\.com\/(WhoIsMrSentry\/LumaDock|lumadock\/lumadock)|lumadock\.app)(\/|$)/.test(String(url || ''));

// only our own pages (GitHub releases/commits, download, site)
const OLLAMA_PAGES = ['https://ollama.com/download', 'https://ollama.com/library'];
onIpc('settings-app:open-url', (e, url) => { if (fromApp(e) && (isAllowedExternalUrl(url) || OLLAMA_PAGES.includes(url))) shell.openExternal(url); });

module.exports = { open, isAllowedExternalUrl };

// video: VIDEO_REC=<folder> opens the app and plays a short tour while saving every frame (for the LumaDock reel).
// Only the test profile is used for this; Claude Code and Codex are never switched (that would change their files).
if (process.env.VIDEO_REC) app.whenReady().then(() => setTimeout(async () => {
  const fs = require('node:fs'), out = process.env.VIDEO_REC, wait = ms => new Promise(r => setTimeout(r, ms));
  fs.mkdirSync(path.join(out, 'app'), { recursive: true });
  const js = code => win.webContents.executeJavaScript(code);
  open(); await wait(4500);
  await js(`LumaSettings.setTheme('dark'); 1`); await wait(500);
  const marks = [], frames = [], t0 = Date.now(); let n = 0, rec = true;
  const mark = name => { marks.push({ name, t: (Date.now() - t0) / 1000 }); console.log('VIDEO', name); };
  (async () => { while (rec) { const img = await win.webContents.capturePage(); const file = String(n++).padStart(5, '0') + '.jpg'; fs.writeFileSync(path.join(out, 'app', file), img.toJPEG(92)); frames.push((Date.now() - t0) / 1000); } })();
  const click = sel => js(`document.querySelector(${JSON.stringify(sel)})?.click(); 1`);
  mark('home'); await wait(4200);
  mark('connect'); await click('nav [data-tab="connect"]'); await wait(1600);
  await click('[data-cx="chatgpt"]'); await wait(1300); await click('[data-cx="claude"]'); await wait(2200);
  mark('studio'); await click('nav [data-tab="studio"]'); await wait(1800);
  await click('[data-species="fox"]'); await wait(1200); await click('[data-species="penguin"]'); await wait(1200);
  await click('[data-panel="clothes"]'); await wait(700); await click('[data-item="head:crown"]'); await wait(1100); await click('[data-item="neck:scarf"]'); await wait(1300);
  mark('theme'); await click('nav [data-tab="home"]'); await wait(1200); await js(`LumaSettings.setTheme('light'); 1`); await wait(2000); await js(`LumaSettings.setTheme('dark'); 1`); await wait(1500);
  mark('end'); rec = false; await wait(400);
  fs.writeFileSync(path.join(out, 'app.json'), JSON.stringify({ marks, frames }));
  await js(`LumaSettings.cancel(); 1`).catch(() => {}); await click('[data-cx="chatgpt"]'); await click('[data-cx="claude"]'); await wait(800);
  app.exit(0);
}, 6000));
