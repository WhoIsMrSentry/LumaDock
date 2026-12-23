'use strict';
// updater.cjs with fake Electron and a fake electron-updater (createUpdater takes both as dependencies).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const ROOT = path.resolve(__dirname, '..');
const {
  createUpdater, detectInstallType, betaChannel, compareVersions, isPrerelease, notesText, pickRelease,
  RELEASES_URL, FIRST_CHECK_MS, CHECK_EVERY_MS
} = require(path.join(ROOT, 'src', 'main', 'updater.cjs'));

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-updater-'));

function fakeApp(version = '2.0.0-beta.1', dir = tmpDir()) {
  const app = new EventEmitter();
  app.isPackaged = true;
  app.getVersion = () => version;
  app.getPath = () => dir;
  app.whenReady = () => Promise.resolve();
  return app;
}
function fakeEngine() { // stands in for electron-updater's NsisUpdater / AppImageUpdater
  const u = new EventEmitter();
  u.checks = 0; u.installs = [];
  u.checkForUpdates = async () => { u.checks++; return u.nextResult ?? null; };
  u.quitAndInstall = (silent, forceRun) => u.installs.push([silent, forceRun]);
  return u;
}
function make(opts = {}) {
  const engines = [];
  const app = opts.app || fakeApp(opts.version);
  const updater = createUpdater({
    app,
    installType: opts.installType || 'nsis',
    configFile: opts.configFile ?? path.join(tmpDir(), 'updater.json'),
    updaterFactory: (type, tools) => { const u = fakeEngine(); u.type = type; u.tools = tools; engines.push(u); return u; },
    fetchJson: opts.fetchJson,
    setTimeout: opts.setTimeout,
    setInterval: opts.setInterval,
    now: () => 1234
  });
  return { updater, engines, app };
}

test('versions compare like semver, prereleases included', () => {
  assert.ok(compareVersions('1.2.1', '1.2.0-beta.2') > 0);
  assert.equal(compareVersions('v1.2.0', '1.2.0'), 0);
  assert.ok(compareVersions('1.1.9', '1.2.0') < 0);
  assert.ok(compareVersions('1.3.0', '1.3.0-beta.1') > 0);
  assert.ok(compareVersions('2.0.0-beta.10', '2.0.0-beta.9') > 0);
  assert.ok(compareVersions('2.0.0-beta.1', '2.0.0-alpha.7') > 0);
  assert.ok(compareVersions('2.0.0-beta.2', 'v2.0.0-beta.1') > 0);
  assert.equal(isPrerelease('2.0.0-beta.1'), true);
  assert.equal(isPrerelease('v2.0.0'), false);
  assert.equal(isPrerelease('not a version'), false);
});

test('beta channel: your choice wins, else on while this copy is a prerelease', () => {
  assert.equal(betaChannel({}, '2.0.0-beta.1'), true);
  assert.equal(betaChannel({}, '2.0.0'), false);
  assert.equal(betaChannel({ beta: false }, '2.0.0-beta.1'), false);
  assert.equal(betaChannel({ beta: true }, '2.0.0'), true);
  assert.equal(betaChannel(null, '2.0.0'), false);
});

test('install type: NSIS and AppImage update themselves, everything else gets a link', () => {
  const dir = tmpDir();
  const exe = path.join(dir, 'LumaDock.exe');
  const base = { isPackaged: true, execPath: exe, resourcesPath: path.join(dir, 'resources') };
  assert.equal(detectInstallType({ ...base, platform: 'win32', env: {} }), 'zip');
  fs.writeFileSync(path.join(dir, 'Uninstall LumaDock.exe'), '');
  assert.equal(detectInstallType({ ...base, platform: 'win32', env: {} }), 'nsis');
  assert.equal(detectInstallType({ ...base, platform: 'win32', env: { PORTABLE_EXECUTABLE_FILE: 'C:\\x\\LumaDock-Portable.exe' } }), 'portable');
  assert.equal(detectInstallType({ ...base, platform: 'linux', env: { APPIMAGE: '/home/a/LumaDock.AppImage' } }), 'appimage');
  assert.equal(detectInstallType({ ...base, platform: 'linux', env: {} }), 'archive');
  fs.mkdirSync(base.resourcesPath);
  for (const kind of ['deb', 'rpm', 'pacman']) {
    fs.writeFileSync(path.join(base.resourcesPath, 'package-type'), kind + '\n');
    assert.equal(detectInstallType({ ...base, execPath: '/opt/LumaDock/lumadock', platform: 'linux', env: {} }), kind);
  }
  // a tar.gz unpacked in your home folder can carry the same file: still a tar.gz
  assert.equal(detectInstallType({ ...base, execPath: '/home/a/LumaDock-2.0.0-linux-x64/lumadock', platform: 'linux', env: {} }), 'archive');
  // an AppImage stays an AppImage even if a package-type file was packed into it
  assert.equal(detectInstallType({ ...base, platform: 'linux', env: { APPIMAGE: '/a.AppImage' } }), 'appimage');
  // a Mac: only in Applications, where it may write, and in a build that knows our key
  const mac = (execPath, updateKey = 'key', fsToo = { accessSync() {}, constants: fs.constants }) => detectInstallType({ ...base, execPath, platform: 'darwin', env: {}, updateKey, fs: fsToo });
  assert.equal(mac('/Applications/LumaDock.app/Contents/MacOS/LumaDock'), 'mac');
  assert.equal(mac('/Applications/LumaDock.app/Contents/MacOS/LumaDock', null), 'dmg');
  assert.equal(mac('/Applications/LumaDock.app/Contents/MacOS/LumaDock', 'key', { accessSync() { throw new Error('EACCES'); }, constants: fs.constants }), 'dmg');
  assert.equal(mac('/Volumes/LumaDock 2.0.0/LumaDock.app/Contents/MacOS/LumaDock'), 'mac-move');
  assert.equal(detectInstallType({ ...base, isPackaged: false, platform: 'darwin', env: {} }), 'dev');
  assert.equal(detectInstallType({ ...base, isPackaged: false, platform: 'win32', env: {} }), 'dev');
});

test('electron-updater is set up for background, differential downloads that install on quit', () => {
  const { updater, engines } = make({ installType: 'nsis', version: '2.0.0-beta.1' });
  const u = updater.engine();
  assert.equal(engines.length, 1);
  assert.equal(u.type, 'nsis');
  assert.equal(u.autoDownload, true);
  assert.equal(u.autoInstallOnAppQuit, true);
  assert.equal(u.disableDifferentialDownload, false);
  assert.equal(u.allowDowngrade, false);
  assert.equal(u.allowPrerelease, true);
  assert.ok(u.logger && typeof u.logger.info === 'function');
  assert.equal(updater.engine(), u, 'one engine only');

  assert.equal(make({ installType: 'appimage' }).updater.engine().type, 'appimage');
  for (const type of ['portable', 'zip', 'archive', 'deb', 'rpm', 'pacman', 'dev', 'dmg', 'mac-move']) {
    const m = make({ installType: type });
    assert.equal(m.updater.engine(), null, `${type} must not get electron-updater`);
    assert.equal(m.updater.view().installable, false);
  }
  assert.equal(make({ installType: 'nsis', version: '2.0.0' }).updater.engine().allowPrerelease, false);
});

test('beta switch is saved and reaches electron-updater', async () => {
  const configFile = path.join(tmpDir(), 'updater.json');
  const { updater, engines } = make({ configFile, version: '2.0.0-beta.1' });
  updater.engine();
  assert.equal(updater.view().beta, true);
  const v = updater.setBeta(false);
  assert.equal(v.beta, false);
  assert.equal(engines[0].allowPrerelease, false);
  assert.deepEqual(JSON.parse(fs.readFileSync(configFile, 'utf8')), { beta: false });
  await new Promise(r => setImmediate(r));
  assert.equal(engines[0].checks, 1, 'switching the channel checks again');
  assert.equal(make({ configFile, version: '2.0.0-beta.1' }).updater.view().beta, false, 'the choice survives a restart');
});

test('electron-updater events map to checking / available / downloading / ready / up_to_date / error', () => {
  const { updater } = make();
  const u = updater.engine();
  const seen = [];
  updater.onState(v => seen.push(v.status));

  u.emit('checking-for-update');
  assert.equal(updater.view().status, 'checking');
  u.emit('update-not-available', { version: '2.0.0-beta.1' });
  assert.equal(updater.view().status, 'up_to_date');

  u.emit('update-available', { version: '2.0.0-beta.2', releaseNotes: '<h2>New</h2><ul><li>Fixes &amp; more</li></ul>' });
  let v = updater.view();
  assert.equal(v.status, 'available');
  assert.equal(v.version, '2.0.0-beta.2');
  assert.equal(v.notes, 'New\n- Fixes & more');
  assert.equal(v.url, `${RELEASES_URL}/tag/v2.0.0-beta.2`);
  assert.equal(updater.legacyView().status, 'downloading', 'old contract: an installable update is downloading');
  assert.equal(updater.legacyView().tag, 'v2.0.0-beta.2');

  u.emit('download-progress', { percent: 42.6, transferred: 1, total: 2 });
  v = updater.view();
  assert.equal(v.status, 'downloading');
  assert.equal(v.percent, 43);
  assert.equal(updater.legacyView().progress, 43);

  u.emit('update-downloaded', { version: '2.0.0-beta.2', releaseNotes: 'Short notes' });
  v = updater.view();
  assert.deepEqual([v.status, v.version, v.notes, v.percent], ['ready', '2.0.0-beta.2', 'Short notes', 100]);
  const legacy = updater.legacyView();
  assert.equal(legacy.status, 'ready');
  assert.equal(legacy.state, 'ready');
  assert.equal(legacy.ok, true);

  u.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'));
  assert.equal(updater.view().status, 'ready', 'a failed re-check keeps the downloaded update');
  assert.deepEqual(seen, ['checking', 'up_to_date', 'available', 'downloading', 'ready']);

  const fresh = make().updater, e = fresh.engine();
  e.emit('error', new Error('Cannot download\n   at stack line'));
  assert.equal(fresh.view().status, 'error');
  assert.equal(fresh.view().error, 'Cannot download');
  assert.equal(fresh.legacyView().ok, false);
  e.emit('error', Object.assign(new Error('No published versions on GitHub'), { code: 'ERR_UPDATER_NO_PUBLISHED_VERSIONS' }));
  assert.equal(fresh.view().status, 'up_to_date');
});

test('checks: one at a time, none while downloading or ready, a failed download does not throw', async () => {
  const { updater } = make();
  const u = updater.engine();
  const failedDownload = Promise.reject(new Error('download failed'));
  u.nextResult = { updateInfo: { version: '2.0.0-beta.2' }, downloadPromise: failedDownload };
  u.checkForUpdates = async () => { u.checks++; u.emit('checking-for-update'); u.emit('update-available', { version: '2.0.0-beta.2' }); return u.nextResult; };
  const [a, b] = await Promise.all([updater.checkNow(), updater.checkNow()]);
  assert.equal(u.checks, 1);
  assert.equal(a.status, 'available');
  assert.equal(b.status, 'available');
  await new Promise(r => setImmediate(r)); // the rejected downloadPromise is handled (no unhandled rejection)

  u.emit('download-progress', { percent: 10 });
  await updater.checkNow();
  assert.equal(u.checks, 1, 'no new check while downloading');
  u.emit('update-downloaded', { version: '2.0.0-beta.2' });
  await updater.checkNow();
  assert.equal(u.checks, 1, 'no new check while an update waits to be installed');

  const off = make().updater; // electron-updater inactive (returns null): back to idle
  off.engine().checkForUpdates = async function () { this.emit('checking-for-update'); return null; };
  assert.equal((await off.checkNow()).status, 'idle');
  const broken = make().updater;
  broken.engine().checkForUpdates = async () => { throw new Error('boom'); };
  assert.equal((await broken.checkNow()).status, 'error');
});

test('install now calls quitAndInstall only when an update is ready', () => {
  const { updater } = make();
  assert.deepEqual(updater.installNow(), { ok: false, error: 'not_ready' });
  const u = updater.engine();
  assert.deepEqual(updater.installNow(), { ok: false, error: 'not_ready' });
  u.emit('update-downloaded', { version: '2.0.0-beta.2' });
  assert.deepEqual(updater.installNow(), { ok: true });
  assert.deepEqual(u.installs, [[true, true]], 'silent installer, then LumaDock starts again');
  assert.deepEqual(make({ installType: 'portable' }).updater.installNow(), { ok: false, error: 'not_ready' });
});

test('copies that cannot update themselves are told about tagged releases with a link', async () => {
  const releases = [
    { tag_name: 'v9.0.0', draft: true, html_url: 'https://github.com/WhoIsMrSentry/LumaDock/releases/tag/v9.0.0' },
    { tag_name: 'v2.1.0-beta.1', prerelease: true, html_url: 'https://github.com/WhoIsMrSentry/LumaDock/releases/tag/v2.1.0-beta.1', body: '**beta**' },
    { tag_name: 'v2.0.0', prerelease: false, html_url: 'https://github.com/WhoIsMrSentry/LumaDock/releases/tag/v2.0.0', body: 'stable' },
    { tag_name: 'nightly', prerelease: false, html_url: 'https://github.com/WhoIsMrSentry/LumaDock/releases/tag/nightly' },
    { tag_name: 'v1.9.0', html_url: 'https://evil.example/LumaDock' }
  ];
  assert.equal(pickRelease(releases, { beta: false, current: '1.9.0' }).version, '2.0.0');
  assert.equal(pickRelease(releases, { beta: true, current: '1.9.0' }).version, '2.1.0-beta.1');
  assert.equal(pickRelease(releases, { beta: true, current: '2.1.0' }), null);

  let asked = '';
  const { updater, engines } = make({ installType: 'portable', version: '1.9.0', fetchJson: async url => { asked = url; return releases; } });
  const v = await updater.checkNow();
  assert.match(asked, /api\.github\.com\/repos\/WhoIsMrSentry\/LumaDock\/releases/);
  assert.equal(engines.length, 0);
  assert.deepEqual([v.status, v.version, v.installable, v.installType], ['available', '2.0.0', false, 'portable']);
  assert.equal(v.url, 'https://github.com/WhoIsMrSentry/LumaDock/releases/tag/v2.0.0');
  assert.equal(updater.legacyView().status, 'available_web');

  const evil = make({ installType: 'deb', version: '1.0.0', fetchJson: async () => [{ tag_name: 'v1.9.0', html_url: 'https://evil.example/x' }] }).updater;
  assert.equal((await evil.checkNow()).url, `${RELEASES_URL}/tag/v1.9.0`, 'only our own release pages are linked');
  const latest = make({ installType: 'zip', version: '2.0.0', fetchJson: async () => releases }).updater;
  assert.equal((await latest.checkNow()).status, 'up_to_date');
  const offline = make({ installType: 'archive', version: '2.0.0', fetchJson: async () => { throw new Error('GitHub 403'); } }).updater;
  const o = await offline.checkNow();
  assert.deepEqual([o.status, o.error], ['error', 'GitHub 403']);
});

test('IPC keeps the settings contract, pushes updater:state to the island and settings, and serves the tray', async () => {
  const handlers = {};
  const ipcMain = { handle: (ch, fn) => { handlers[ch] = fn; } };
  const win = url => ({ sent: [], isDestroyed: () => false, webContents: { getURL: () => url, send(ch, v) { this.owner.sent.push([ch, v]); } } });
  const island = win('file:///C:/app/mascot.html'), settings = win('file:///C:/app/settings-app.html?tab=news'), other = win('https://example.com/');
  for (const w of [island, settings, other]) w.webContents.owner = w;
  const opened = [];
  const shell = { openExternal: url => opened.push(url) };
  const { updater, app } = make();
  const trayStates = [];
  app.on('lumadock-update-state', s => trayStates.push(s.status));
  updater.attach({ ipcMain, BrowserWindow: { getAllWindows: () => [island, settings, other] }, shell,
    pageUrls: ['file:///C:/app/mascot.html', 'file:///C:/app/settings-app.html'] });

  for (const ch of ['settings-app:update-check', 'settings-app:update-state', 'updater:get-state', 'updater:install-now', 'updater:open-release', 'updater:set-beta']) {
    assert.equal(typeof handlers[ch], 'function', `${ch} is handled`);
  }
  const fromIsland = { senderFrame: { url: 'file:///C:/app/mascot.html' } };
  const fromSettings = { senderFrame: { url: 'file:///C:/app/settings-app.html' } };
  const fromElsewhere = { senderFrame: { url: 'https://example.com/' } };
  // Not enough to contain the name: only the exact files count.
  const lookalike = { senderFrame: { url: 'file:///C:/evil/mascot.html' } };
  const lookalikeQuery = { senderFrame: { url: 'https://example.com/?x=mascot.html' } };
  assert.equal(handlers['updater:get-state'](lookalike), null);
  assert.equal(handlers['updater:get-state'](lookalikeQuery), null);
  assert.notEqual(handlers['updater:get-state']({ senderFrame: { url: 'file:///c:/APP/Mascot.html#top' } }), null, 'Windows paths ignore case and hash');
  assert.equal(handlers['settings-app:update-state'](fromElsewhere), null);
  assert.equal(handlers['settings-app:update-state'](fromSettings).status, 'idle');
  assert.deepEqual(handlers['updater:install-now'](fromElsewhere), { ok: false, error: 'denied' });

  const u = updater.engine();
  u.emit('download-progress', { percent: 50 });
  assert.deepEqual(island.sent.at(-1), ['updater:state', updater.view()]);
  assert.equal(settings.sent.at(-1)[1].percent, 50);
  assert.equal(other.sent.length, 0, 'other pages get nothing');

  u.emit('update-downloaded', { version: '2.0.0-beta.2', releaseNotes: 'n' });
  assert.equal(handlers['updater:get-state'](fromIsland).status, 'ready');
  const legacy = await handlers['settings-app:update-check'](fromSettings, false);
  assert.deepEqual([legacy.status, legacy.state, legacy.tag, legacy.installable], ['ready', 'ready', 'v2.0.0-beta.2', true]);
  assert.deepEqual(trayStates.slice(-2), ['downloading', 'ready']);

  app.emit('lumadock-update-install'); // tray menu "Restart to update"
  assert.deepEqual(u.installs, [[true, true]]);
  assert.deepEqual(handlers['updater:install-now'](fromIsland), { ok: true });
  assert.equal(handlers['updater:open-release'](fromIsland).ok, true);
  assert.deepEqual(opened, [`${RELEASES_URL}/tag/v2.0.0-beta.2`]);
  assert.equal(handlers['updater:set-beta'](fromSettings, false).beta, false);
});

test('first check 30 s after start, then every 4 hours; a ready update only reminds the island', async () => {
  const delays = [], ticks = [];
  const timer = kind => (fn, ms) => { delays.push([kind, ms]); ticks.push(fn); return { unref() {} }; };
  const { updater } = make({ setTimeout: timer('timeout'), setInterval: timer('interval') });
  updater.schedule();
  await new Promise(r => setImmediate(r));
  assert.deepEqual(delays, [['timeout', FIRST_CHECK_MS], ['interval', CHECK_EVERY_MS]]);
  assert.equal(FIRST_CHECK_MS, 30000);
  assert.equal(CHECK_EVERY_MS, 4 * 60 * 60 * 1000);

  const u = updater.engine();
  ticks[0]();
  await new Promise(r => setImmediate(r));
  assert.equal(u.checks, 1);
  u.emit('update-downloaded', { version: '2.0.0-beta.2' });
  let reminded = 0;
  updater.onState(v => { if (v.status === 'ready') reminded++; });
  ticks[1]();
  await new Promise(r => setImmediate(r));
  assert.equal(u.checks, 1, 'no check while an update waits');
  assert.equal(reminded, 1);
});

test('macOS: our own updater behind the same buttons, and a link when a release can not be installed', async () => {
  const releases = [{ tag_name: 'v2.0.0', html_url: 'https://github.com/WhoIsMrSentry/LumaDock/releases/tag/v2.0.0', body: 'Notes', assets: [{ name: 'latest-mac.json' }] }];
  const { updater, engines } = make({ installType: 'mac', version: '1.9.0', fetchJson: async () => releases });
  const u = updater.engine(); assert.equal(u.type, 'mac'); assert.equal(u.autoInstallOnAppQuit, true);
  const found = await u.tools.findRelease(false); assert.equal(found.version, '2.0.0'); assert.equal(found.assets[0].name, 'latest-mac.json');
  await updater.checkNow(); assert.equal(u.checks, 1);

  u.emit('update-manual', { version: '2.0.0', releaseNotes: 'Notes' });
  assert.deepEqual([updater.view().status, updater.view().installable, updater.legacyView().status], ['available', false, 'available_web']);
  assert.equal(updater.view().url, 'https://github.com/WhoIsMrSentry/LumaDock/releases/tag/v2.0.0');
  assert.deepEqual(updater.installNow(), { ok: false, error: 'not_ready' });

  u.emit('update-available', { version: '2.0.1' }); assert.equal(updater.view().installable, true, 'the next one installs itself again');
  u.emit('update-downloaded', { version: '2.0.1' }); assert.deepEqual(updater.installNow(), { ok: true }); assert.deepEqual(engines[0].installs, [[true, true]]);
});

test('release notes become short plain text', () => {
  assert.equal(notesText('<p>Hello <b>you</b></p><p>Line&nbsp;2 &lt;3</p>'), 'Hello you\nLine 2 <3');
  assert.equal(notesText([{ version: '2', note: '<p>a</p>' }, { version: '1', note: 'b' }]), 'a\nb');
  assert.equal(notesText(null), '');
  assert.equal(notesText('x'.repeat(5000)).length, 2000);
});

test('packaging, CI and UI carry the update metadata and messages', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.build.publish, [{ provider: 'github', owner: 'WhoIsMrSentry', repo: 'LumaDock' }]);
  assert.ok(pkg.dependencies['electron-updater'], 'electron-updater ships with the app');
  assert.match(pkg.scripts.test, /tests\/updater\.test\.cjs/);

  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8');
  const between = (a, b) => wf.slice(wf.indexOf(a), wf.indexOf(b));
  const win = between('  build-win:', '  build-mac:'), mac = between('  build-mac:', '  build-linux:'), linux = between('  build-linux:', '  publish-release:');
  assert.match(win, /--publish never/);
  assert.match(win, /'\.blockmap'/);
  assert.match(win, /latest\*\.yml/);
  assert.match(linux, /-name '\*\.blockmap' -o -name 'latest\*\.yml'/);
  assert.match(linux, /latest-linux\.yml/);
  assert.match(linux, /latest-linux-arm64\.yml/);
  assert.doesNotMatch(mac, /blockmap|latest[\w*-]*\.yml/, 'macOS has its own list, latest-mac.json');
  assert.match(mac, /cp dist\/\*\.dmg dist\/\*\.zip release-mac\//);
  assert.match(wf, /sha256sum \* > SHA256SUMS\.txt/);

  const preload = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
  assert.match(preload, /onUpdaterState:\s*callback\s*=>\s*subscribe\('updater:state'/);
  assert.match(preload, /updaterInstallNow:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('updater:install-now'\)/);
  const extras = fs.readFileSync(path.join(ROOT, 'src/ui/extras-ui.js'), 'utf8');
  assert.match(extras, /t\('updater\.downloading'/);
  assert.match(extras, /t\('updater\.ready'/);
  for (const lang of ['en', 'tr']) {
    const loc = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/locales', lang + '.json'), 'utf8'));
    for (const key of ['downloading', 'ready', 'availableManual', 'trayRestart', 'trayDownload']) assert.ok(loc.updater[key], `${lang}: updater.${key}`);
    assert.match(loc.updater.downloading, /\{pct\}/);
  }
  const settingsMain = fs.readFileSync(path.join(ROOT, 'src/main/settings-app-main.cjs'), 'utf8');
  assert.ok(!/\/SILENT/.test(settingsMain), 'the old NSIS flag is gone');
  assert.ok(!/handleIpc\('settings-app:update-check'/.test(settingsMain), 'update IPC lives in updater.cjs');
});
