'use strict';
// Updates on macOS. electron-updater needs an Apple Developer signature there, so LumaDock has its own way, with the same
// face as electron-updater (events and methods), and updater.cjs drives both alike:
//
//   1. the release carries latest-mac.json (version, and size + SHA-256 of the zip for each processor) and its Ed25519
//      signature. The private key is a secret of the release workflow; the public one is src/main/mac-update-key.pem.
//   2. the zip is downloaded, compared with that list, unpacked, and the app in it has to be LumaDock, whole and signed.
//   3. when LumaDock quits, a small script (src/native/darwin-swap.sh) puts it in the place of the old one. If that
//      does not work, the old one goes back to its place.
//
// What LumaDock downloads itself carries no "from the internet" mark, so macOS does not ask again as after a browser download.
const { EventEmitter } = require('node:events');
const { execFile, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const nodeFs = require('node:fs');
const path = require('node:path');

const APP_ID = 'com.lumadock.assistant', APP_NAME = 'LumaDock.app';
const MANIFEST = 'latest-mac.json', SIGNATURE = 'latest-mac.json.sig';
const KEY_FILE = path.join(__dirname, 'mac-update-key.pem');

/** …/LumaDock.app of a program inside it */
const appPathOf = execPath => path.posix.resolve(String(execPath || ''), '..', '..', '..');

/** Can this copy be replaced where it is? 'ok', 'image' (opened from the disk image), 'moved' (macOS runs a hidden copy: never moved to Applications) or 'locked' */
function placeOf(appPath, fs = nodeFs) {
  if (appPath.includes('/AppTranslocation/')) return 'moved';
  if (appPath.startsWith('/Volumes/')) return 'image';
  try { fs.accessSync(path.posix.dirname(appPath), fs.constants.W_OK); fs.accessSync(appPath, fs.constants.W_OK); return 'ok'; } catch { return 'locked'; }
}
function publicKey(fs = nodeFs, file = KEY_FILE) {
  try { const key = crypto.createPublicKey(fs.readFileSync(file, 'utf8')); return key.asymmetricKeyType === 'ed25519' ? key : null; } catch { return null; }
}

/** The list of files of a release, only if our key signed exactly this text. */
function readManifest(text, signature, key, { version, arch }) {
  const sig = Buffer.from(String(signature || '').trim(), 'base64');
  if (!key || !crypto.verify(null, Buffer.from(text, 'utf8'), key, sig)) throw new Error('the signature of the update is wrong');
  const list = JSON.parse(text), file = list.files?.[arch];
  // an old, correctly signed list must not pass for a new release
  if (list.app !== APP_ID || list.version !== version) throw new Error('the update list belongs to another version');
  if (!file || !/^[\w.-]+\.zip$/.test(file.name) || !/^[0-9a-f]{64}$/.test(file.sha256) || !(file.size > 0)) throw new Error(`the update has nothing for ${arch}`);
  return file;
}

const runFile = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout: 5 * 60000, maxBuffer: 4 * 1024 * 1024 }, (err, out, errText) => (err ? reject(new Error(`${path.basename(cmd)}: ${String(errText || err.message).trim().split('\n')[0]}`)) : resolve(String(out).trim())));
});

// deps: app, appPath, arch, key, fetch(url, options), findRelease(beta) → { version, notes, assets } | null, workDir, swapScript, fs, run, spawn
class MacUpdater extends EventEmitter {
  constructor(deps) {
    super();
    this.d = { fs: nodeFs, run: runFile, spawn, arch: process.arch, ...deps };
    this.allowPrerelease = false; this.autoInstallOnAppQuit = true; this.logger = { info() {}, warn() {}, error() {} };
    this.ready = null; this.busy = false; this.again = false; this.gone = false;
    this.d.app.on('quit', () => { if (this.ready && (this.autoInstallOnAppQuit || this.again)) this.swap(); });
  }

  async text(asset) {
    const r = await this.d.fetch(asset.browser_download_url, { headers: { 'User-Agent': 'LumaDock' } });
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    return r.text();
  }

  async checkForUpdates() {
    if (this.busy) return null; // one at a time
    this.busy = true; let loading = false;
    this.emit('checking-for-update');
    try {
      const release = await this.d.findRelease(this.allowPrerelease);
      if (!release) { this.emit('update-not-available'); return null; }
      const info = { version: release.version, releaseNotes: release.notes }, asset = name => (release.assets || []).find(a => a.name === name);
      const list = asset(MANIFEST), sig = asset(SIGNATURE);
      if (!list || !sig || this.gaveUp(release.version)) { this.emit('update-manual', info); return { updateInfo: info }; } // you fetch this one yourself
      const file = readManifest(await this.text(list), await this.text(sig), this.d.key, { version: release.version, arch: this.d.arch }), zip = asset(file.name);
      if (!zip) throw new Error(`${file.name} is missing in the release`);
      this.emit('update-available', info);
      loading = true;
      const downloadPromise = this.fetchApp(info, file, zip).catch(err => { this.emit('error', err); throw err; }).finally(() => { this.busy = false; });
      downloadPromise.catch(() => {}); // whoever waits for it hears it; nobody has to
      return { updateInfo: info, downloadPromise };
    } catch (err) { this.emit('error', err); return null; } finally { if (!loading) this.busy = false; }
  }

  async fetchApp(info, file, asset) {
    const { fs, workDir } = this.d, zip = path.join(workDir, file.name), stage = path.join(workDir, 'new');
    fs.mkdirSync(workDir, { recursive: true });
    for (const name of fs.readdirSync(workDir)) if (name !== file.name && name !== 'result.txt') fs.rmSync(path.join(workDir, name), { recursive: true, force: true });
    if (!await this.isRight(zip, file)) await this.download(asset.browser_download_url, zip, file);
    fs.mkdirSync(stage, { recursive: true });
    await this.d.run('/usr/bin/ditto', ['-x', '-k', zip, stage]);
    const next = path.join(stage, APP_NAME), plist = path.join(next, 'Contents', 'Info.plist');
    const field = name => this.d.run('/usr/bin/plutil', ['-extract', name, 'raw', '-o', '-', plist]);
    if (await field('CFBundleIdentifier') !== APP_ID || await field('CFBundleShortVersionString') !== info.version) throw new Error('the update is not this LumaDock');
    await this.d.run('/usr/bin/codesign', ['--verify', '--deep', '--strict', next]);
    fs.rmSync(zip, { force: true });
    this.ready = { version: info.version, path: next };
    this.logger.info(`update ${info.version} is unpacked and checked`);
    this.emit('update-downloaded', info);
  }

  async isRight(zip, file) {
    const { fs } = this.d;
    try {
      if (fs.statSync(zip).size !== file.size) return false;
      const hash = crypto.createHash('sha256');
      for await (const chunk of fs.createReadStream(zip)) hash.update(chunk);
      return hash.digest('hex') === file.sha256;
    } catch { return false; }
  }

  async download(url, zip, file) {
    const { fs } = this.d, part = `${zip}.part`, hash = crypto.createHash('sha256');
    const response = await this.d.fetch(url, { headers: { 'User-Agent': 'LumaDock' } });
    if (!response.ok || !response.body) throw new Error(`GitHub ${response.status}`);
    const out = await fs.promises.open(part, 'w'); let size = 0, told = 0;
    try {
      for await (const chunk of response.body) {
        size += chunk.length; if (size > file.size) break;
        hash.update(chunk); await out.write(chunk);
        if (Date.now() - told > 250) { told = Date.now(); this.emit('download-progress', { percent: (size / file.size) * 100, transferred: size, total: file.size }); }
      }
    } finally { await out.close(); }
    if (size !== file.size || hash.digest('hex') !== file.sha256) { fs.rmSync(part, { force: true }); throw new Error('the download is damaged'); }
    fs.renameSync(part, zip);
  }

  /** Starts the script that waits until LumaDock is gone and then changes the two apps. */
  swap() {
    if (this.gone) return; this.gone = true;
    const { fs, workDir, app, appPath } = this.d, script = path.join(workDir, 'swap.sh'), result = path.join(workDir, 'result.txt');
    fs.copyFileSync(this.d.swapScript, script); // it must not lie in the app it moves away
    fs.writeFileSync(result, `${this.ready.version}\nstarted\n`);
    this.logger.info(`put ${this.ready.version} in the place of ${app.getVersion()}`);
    this.d.spawn('/bin/sh', [script, String(process.pid), this.ready.path, appPath, this.again ? '1' : '0', result], { detached: true, stdio: 'ignore', cwd: '/' }).unref();
  }
  /** Did putting this version in its place fail the last time? Then it is not tried again and again: you get the link. */
  gaveUp(version) {
    try { const [tried, how] = this.d.fs.readFileSync(path.join(this.d.workDir, 'result.txt'), 'utf8').split('\n'); return tried === version && how !== 'ok'; } catch { return false; }
  }

  quitAndInstall(_silent, runAfter) {
    if (!this.ready) return;
    this.again = Boolean(runAfter);
    this.d.app.quit();
  }
}

/** The real one: updater.cjs asks for it on a Mac. */
function create({ app, net, findRelease }) {
  const fs = require('original-fs'), appPath = appPathOf(process.execPath); // Electron's own fs takes the app.asar inside an app for a folder
  let workDir = path.join(app.getPath('home'), 'Library', 'Caches', APP_ID, 'update');
  // Moving only works in one step on the same disk
  try { fs.mkdirSync(workDir, { recursive: true }); if (fs.statSync(workDir).dev !== fs.statSync(path.dirname(appPath)).dev) workDir = path.join(path.dirname(appPath), '.LumaDock-update'); } catch {}
  return new MacUpdater({ app, fs, appPath, workDir, findRelease, key: publicKey(), fetch: (url, options) => net.fetch(url, options), swapScript: require('./bundled-runtime.cjs').nativeFile('darwin-swap.sh') });
}

module.exports = { MacUpdater, create, readManifest, publicKey, placeOf, appPathOf, MANIFEST, SIGNATURE, APP_ID, APP_NAME, KEY_FILE };
