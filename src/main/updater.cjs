'use strict';
// LumaDock updates. Only tagged GitHub releases of WhoIsMrSentry/LumaDock count, never a new commit.
// - Windows installer (NSIS) and Linux AppImage: electron-updater downloads the update in the background
//   (only the changed blocks when the release carries .blockmap files) and installs it when LumaDock
//   quits, or right away with "restart" in the island, the tray menu or Settings > News.
// - macOS: the same, with LumaDock's own updater (mac-updater.cjs); electron-updater needs an Apple signature there.
// - Portable exe, zip, tar.gz, deb, rpm, pacman, a source checkout, and a LumaDock.app that is not in Applications
//   cannot update themselves: LumaDock only says that a new version is out and links its release page.
// Electron and electron-updater come in through createUpdater(deps), so the tests can fake both.
const path = require('node:path');
const nodeFs = require('node:fs');
const { pathToFileURL } = require('node:url');

// Only LumaDock's own two pages may drive the updater: the exact files, not any URL that contains their names.
const OWN_PAGES = ['mascot.html', 'settings-app.html'];
const defaultPageUrls = () => OWN_PAGES.map(f => pathToFileURL(path.join(__dirname, '..', '..', f)).href);
function normalizePageUrl(url) {
  let s = String(url || '').split(/[?#]/)[0];
  try { s = decodeURIComponent(s); } catch {}
  return /^file:\/\/\/[a-z]:/i.test(s) ? s.toLowerCase() : s; // Windows paths compare without case
}

const OWNER = 'WhoIsMrSentry', REPO = 'LumaDock', PRODUCT_NAME = 'LumaDock';
const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases`;
const RELEASES_API = `https://api.github.com/repos/${OWNER}/${REPO}/releases?per_page=20`;
const FIRST_CHECK_MS = 30 * 1000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const AUTO_TYPES = ['nsis', 'appimage', 'mac']; // these install updates themselves; every other install gets a link
const RELEASE_URL_RE = /^https:\/\/github\.com\/WhoIsMrSentry\/LumaDock\/releases(\/|$)/;

// ---------- versions (semver, as electron-updater compares them) ----------
const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
function parseVersion(v) {
  const m = SEMVER.exec(String(v || '').trim());
  return m ? { nums: [+m[1], +m[2], +m[3]], pre: m[4] ? m[4].split('.') : [] } : null;
}
const isPrerelease = v => (parseVersion(v)?.pre.length || 0) > 0;
function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] - y.nums[i];
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length; // 1.0.0 is newer than 1.0.0-beta.9
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn) { if (+p !== +q) return +p - +q; }
    else if (pn !== qn) return pn ? -1 : 1;
    else if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

// Beta channel: what you chose in Settings > News, else on while this copy is itself a prerelease.
const betaChannel = (config, version) => (typeof config?.beta === 'boolean' ? config.beta : isPrerelease(version));

// ---------- which kind of install is this ----------
function detectInstallType({ platform = process.platform, env = process.env, isPackaged = false, execPath = process.execPath, resourcesPath = process.resourcesPath, fs = nodeFs, updateKey } = {}) {
  if (!isPackaged) return 'dev';
  if (platform === 'darwin') {
    const mac = require('./mac-updater.cjs'), place = mac.placeOf(mac.appPathOf(execPath), fs);
    if (place === 'image' || place === 'moved') return 'mac-move'; // still on the disk image or in Downloads
    return place === 'ok' && (updateKey === undefined ? mac.publicKey(fs) : updateKey) ? 'mac' : 'dmg';
  }
  if (platform === 'win32') {
    if (env.PORTABLE_EXECUTABLE_FILE || env.PORTABLE_EXECUTABLE_DIR) return 'portable';
    return fs.existsSync(path.join(path.dirname(execPath), `Uninstall ${PRODUCT_NAME}.exe`)) ? 'nsis' : 'zip';
  }
  if (platform === 'linux') {
    if (env.APPIMAGE) return 'appimage'; // first: electron-builder may leave a package-type file in the AppImage too
    try { // deb / rpm / pacman install to /opt/LumaDock; a tar.gz can carry the same file but lives anywhere
      const kind = String(fs.readFileSync(path.join(resourcesPath || '', 'package-type'), 'utf8')).trim();
      if (['deb', 'rpm', 'pacman'].includes(kind) && /^\/(opt|usr)\//.test(String(execPath))) return kind;
    } catch {}
    return 'archive'; // tar.gz
  }
  return 'unknown';
}

// ---------- small helpers ----------
function notesText(notes) { // GitHub release notes (HTML from the feed, or Markdown from the API) as short plain text
  const raw = Array.isArray(notes) ? notes.map(n => n?.note || '').join('\n') : String(notes || '');
  return raw
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d|ul|ol|div|pre)>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ *\n\s*/g, '\n').trim().slice(0, 2000);
}
const releaseUrl = (url, version) => (RELEASE_URL_RE.test(String(url || '')) ? String(url) : version ? `${RELEASES_URL}/tag/v${version}` : RELEASES_URL);
const shortError = err => String(err?.message || err || 'error').split('\n')[0].trim().slice(0, 300);
const percentOf = p => Math.max(0, Math.min(100, Math.round(Number(p?.percent) || 0)));

// The newest release this copy may move to (only tagged releases; prereleases only on the beta channel).
function pickRelease(releases, { beta, current }) {
  let best = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    if (!r || r.draft) continue;
    const version = String(r.tag_name || '').replace(/^v/i, '');
    if (!parseVersion(version)) continue;
    if (!beta && (r.prerelease || isPrerelease(version))) continue;
    if (!best || compareVersions(version, best.version) > 0) best = { version, url: r.html_url, notes: r.body || '', name: r.name || '', assets: r.assets || [] };
  }
  return best && compareVersions(best.version, current) > 0 ? best : null;
}

function readConfig(file, fs) {
  try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); return c && typeof c === 'object' ? c : {}; } catch { return {}; }
}
function writeConfig(file, config, fs) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(config, null, 2)); } catch {}
}

// updater.log next to LumaDock's other logs (shows whether a download was differential: "Full: …, To download: …")
function fileLogger(fileOf, fs = nodeFs) {
  const write = (level, args) => {
    try {
      const file = typeof fileOf === 'function' ? fileOf() : fileOf;
      if (!file) return;
      const text = args.map(a => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try { if (fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, file + '.old'); } catch {}
      fs.appendFileSync(file, `[${new Date().toISOString()}] ${level} ${text}\n`);
    } catch {}
  };
  return { info: (...a) => write('info', a), warn: (...a) => write('warn', a), error: (...a) => write('error', a), debug: (...a) => write('debug', a) };
}

function defaultFactory(type) {
  const eu = require('electron-updater');
  return type === 'appimage' ? new eu.AppImageUpdater() : new eu.NsisUpdater();
}

// ---------- the updater ----------
// deps: app, fs, platform, env, execPath, resourcesPath, installType, configFile, logger, fetchJson,
//       updaterFactory(type, { findRelease }) -> electron-updater instance (or our MacUpdater), setTimeout, setInterval, now
function createUpdater(deps = {}) {
  const app = deps.app || null, fs = deps.fs || nodeFs;
  const platform = deps.platform || process.platform, env = deps.env || process.env;
  const now = deps.now || Date.now;
  const setT = deps.setTimeout || setTimeout, setI = deps.setInterval || setInterval;
  const currentVersion = () => String(app?.getVersion?.() || '0.0.0');
  const installType = deps.installType || detectInstallType({
    platform, env, fs, isPackaged: Boolean(app?.isPackaged),
    execPath: deps.execPath || process.execPath, resourcesPath: deps.resourcesPath || process.resourcesPath
  });
  const auto = AUTO_TYPES.includes(installType);
  const configFile = deps.configFile !== undefined ? deps.configFile : (() => { try { return path.join(app.getPath('userData'), 'updater.json'); } catch { return ''; } })();
  const logger = deps.logger || { info() {}, warn() {}, error() {}, debug() {} };
  let config = configFile ? readConfig(configFile, fs) : {};
  const beta = () => betaChannel(config, currentVersion());

  // manual: this one release has to be fetched by hand, although this copy updates itself otherwise
  let state = { status: 'idle', version: '', notes: '', percent: 0, error: '', url: RELEASES_URL, checkedAt: 0, manual: false };
  const listeners = new Set();
  const view = () => ({
    status: state.status, version: state.version, currentVersion: currentVersion(), notes: state.notes, percent: state.percent,
    error: state.error, url: state.url, installable: auto && !state.manual, installType, auto, beta: beta(), checkedAt: state.checkedAt
  });
  // What settings-app:update-check / update-state always answered, with the new fields added.
  // Old statuses: up_to_date, downloading, ready, available_web, error (plus idle and checking).
  const legacyView = (v = view()) => ({
    ...v, ok: v.status !== 'error', state: v.status,
    status: v.status === 'available' ? (v.installable ? 'downloading' : 'available_web') : v.status,
    tag: v.version ? 'v' + v.version : '', hash: '', progress: v.percent
  });
  function set(patch) {
    state = { ...state, ...patch };
    const v = view();
    for (const fn of listeners) { try { fn(v); } catch {} }
    return v;
  }
  function failed(err) {
    // a repository with no releases yet is not an error for the person using LumaDock
    if (err?.code === 'ERR_UPDATER_NO_PUBLISHED_VERSIONS') return { status: 'up_to_date', version: '', notes: '', percent: 0, error: '', checkedAt: now() };
    return { status: 'error', error: shortError(err), checkedAt: now() };
  }

  /** The release this copy may move to, or null. */
  async function findRelease(withBeta) {
    if (typeof deps.fetchJson !== 'function') throw new Error('offline');
    return pickRelease(await deps.fetchJson(RELEASES_API), { beta: withBeta, current: currentVersion() });
  }

  let engineInstance = null;
  function engine() {
    if (!auto) return null;
    if (engineInstance) return engineInstance;
    const u = (deps.updaterFactory || defaultFactory)(installType, { findRelease });
    u.logger = logger;
    u.autoDownload = true;                 // download in the background as soon as a release is found
    u.autoInstallOnAppQuit = true;         // and install it (silently) when LumaDock quits
    u.autoRunAppAfterInstall = true;
    u.allowDowngrade = false;
    u.disableDifferentialDownload = false; // .blockmap: only the changed blocks of the installer / AppImage
    u.fullChangelog = false;
    u.allowPrerelease = beta();
    u.on('checking-for-update', () => { if (state.status !== 'ready') set({ status: 'checking', error: '' }); });
    u.on('update-available', info => {
      if (state.status === 'ready' && info?.version === state.version) return;
      set({ status: 'available', version: String(info?.version || ''), notes: notesText(info?.releaseNotes), percent: 0, error: '', url: releaseUrl(null, info?.version), checkedAt: now(), manual: false });
    });
    u.on('update-manual', info => { // (only MacUpdater says this)
      if (state.status !== 'ready') set({ status: 'available', version: String(info?.version || ''), notes: notesText(info?.releaseNotes), percent: 0, error: '', url: releaseUrl(null, info?.version), checkedAt: now(), manual: true });
    });
    u.on('update-not-available', () => { if (state.status !== 'ready') set({ status: 'up_to_date', version: '', notes: '', percent: 0, error: '', checkedAt: now() }); });
    u.on('download-progress', p => { if (state.status !== 'ready') set({ status: 'downloading', percent: percentOf(p) }); });
    u.on('update-downloaded', info => {
      const version = String(info?.version || state.version);
      set({ status: 'ready', version, notes: notesText(info?.releaseNotes) || state.notes, percent: 100, error: '', url: releaseUrl(null, version) });
    });
    u.on('error', err => { logger.error('update error:', shortError(err)); if (state.status !== 'ready') set(failed(err)); });
    engineInstance = u;
    return u;
  }

  async function checkAuto() {
    const u = engine();
    u.allowPrerelease = beta();
    try {
      const result = await u.checkForUpdates();
      result?.downloadPromise?.catch?.(() => {}); // its error already came through the 'error' event
      if (result == null && state.status === 'checking') set({ status: 'idle' }); // electron-updater is off (not packed)
    } catch (err) {
      if (state.status !== 'ready' && state.status !== 'error') set(failed(err));
    }
    return view();
  }
  async function checkManual() {
    set({ status: 'checking', error: '' });
    try {
      const pick = await findRelease(beta());
      if (!pick) return set({ status: 'up_to_date', version: '', notes: '', percent: 0, error: '', checkedAt: now() });
      return set({ status: 'available', version: pick.version, notes: notesText(pick.notes), percent: 0, error: '', url: releaseUrl(pick.url, pick.version), checkedAt: now() });
    } catch (err) {
      logger.warn('release check failed:', shortError(err));
      return set(failed(err));
    }
  }
  let running = null;
  function checkNow() {
    if (state.status === 'downloading' || state.status === 'ready') return Promise.resolve(view()); // nothing to ask until it is installed
    if (!running) running = (auto ? checkAuto() : checkManual()).finally(() => { running = null; });
    return running;
  }

  function installNow() {
    if (!auto || state.status !== 'ready' || !engineInstance) return { ok: false, error: 'not_ready' };
    logger.info(`install now: ${currentVersion()} -> ${state.version}`);
    engineInstance.quitAndInstall(true, true); // silent installer, then start LumaDock again
    return { ok: true };
  }

  function setBeta(on) {
    config = { ...config, beta: Boolean(on) };
    if (configFile) writeConfig(configFile, config, fs);
    if (engineInstance) engineInstance.allowPrerelease = Boolean(on);
    const v = set({});
    if (state.status !== 'downloading' && state.status !== 'ready') checkNow().catch(() => {});
    return v;
  }

  // First check 30 s after start, then every 4 hours. A downloaded update is not checked again,
  // but the island is reminded of it.
  let timers = [];
  function schedule() {
    const tick = () => { if (state.status === 'ready') set({}); else checkNow().catch(() => {}); };
    const go = () => {
      const a = setT(tick, FIRST_CHECK_MS), b = setI(tick, CHECK_EVERY_MS);
      a?.unref?.(); b?.unref?.();
      timers = [a, b];
    };
    if (app?.whenReady) app.whenReady().then(go); else go();
    return timers;
  }

  // IPC for the island (preload.js) and the settings app (settings-app-preload.js), pushes to both windows,
  // and app events for the tray menu (tray-main.cjs).
  function attach({ ipcMain, BrowserWindow, shell, pageUrls } = {}) {
    const pages = (pageUrls || defaultPageUrls()).map(normalizePageUrl);
    const isOurPage = url => pages.includes(normalizePageUrl(url));
    const pageOf = e => String(e?.senderFrame?.url || e?.sender?.getURL?.() || '');
    const fromOurPages = e => isOurPage(pageOf(e));
    const openRelease = () => {
      const url = releaseUrl(state.url, state.version);
      try { shell?.openExternal?.(url); return { ok: true, url }; } catch (err) { return { ok: false, error: shortError(err) }; }
    };
    const handle = (ch, fn) => ipcMain?.handle?.(ch, fn);
    handle('settings-app:update-check', async e => (fromOurPages(e) ? legacyView(await checkNow()) : null));
    handle('settings-app:update-state', e => (fromOurPages(e) ? legacyView() : null));
    handle('updater:get-state', e => (fromOurPages(e) ? view() : null));
    handle('updater:install-now', e => (fromOurPages(e) ? installNow() : { ok: false, error: 'denied' }));
    handle('updater:open-release', e => (fromOurPages(e) ? openRelease() : { ok: false, error: 'denied' }));
    handle('updater:set-beta', (e, on) => (fromOurPages(e) ? legacyView(setBeta(on === true)) : null));
    listeners.add(v => {
      for (const w of BrowserWindow?.getAllWindows?.() || []) {
        try { if (!w.isDestroyed() && isOurPage(w.webContents.getURL())) w.webContents.send('updater:state', v); } catch {}
      }
      try { app?.emit?.('lumadock-update-state', v); } catch {}
    });
    app?.on?.('lumadock-update-install', () => installNow());
    app?.on?.('lumadock-update-open', () => openRelease());
  }

  return {
    installType, auto, view, legacyView, checkNow, installNow, setBeta, schedule, attach, engine,
    onState: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    beta, config: () => ({ ...config })
  };
}

// Started once from main.js.
function start(deps = {}) {
  const electron = deps.electron || require('electron');
  const { app, ipcMain, BrowserWindow, shell, net } = electron || {};
  if (!app || !ipcMain) return null; // plain Node (tests)
  const updater = createUpdater({
    app,
    updaterFactory: (type, { findRelease }) => (type === 'mac' ? require('./mac-updater.cjs').create({ app, net, findRelease }) : defaultFactory(type)),
    logger: fileLogger(() => path.join(app.getPath('logs'), 'updater.log')),
    fetchJson: async url => {
      const r = await net.fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'LumaDock' } });
      if (!r.ok) throw new Error(`GitHub ${r.status}`);
      return r.json();
    },
    ...deps
  });
  updater.attach({ ipcMain, BrowserWindow, shell });
  updater.schedule();
  return updater;
}

module.exports = {
  createUpdater, start, detectInstallType, normalizePageUrl, betaChannel, compareVersions, isPrerelease, notesText, pickRelease, fileLogger,
  AUTO_TYPES, RELEASES_URL, FIRST_CHECK_MS, CHECK_EVERY_MS
};
