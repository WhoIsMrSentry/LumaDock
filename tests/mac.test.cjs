'use strict';
// What LumaDock does differently on a Mac, checked on any computer: permissions, secrets, updates, signing.
// The parts that need a real Mac are in mac-real.test.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..'), at = rel => path.join(ROOT, rel), read = rel => fs.readFileSync(at(rel), 'utf8');
const { createPermissions, KINDS } = require(at('src/main/mac-permissions-main.cjs'));
const { macVault, memoryKeychain, renewText } = require(at('src/main/secrets.cjs'));
const { isNews } = require(at('src/main/darwin-helpers.cjs'));
const { MacUpdater, readManifest, placeOf, appPathOf, APP_ID } = require(at('src/main/mac-updater.cjs'));
const { makeManifest } = require(at('scripts/ci/mac-update-manifest.cjs'));
const { makeKeys, SECRETS } = require(at('scripts/mac/make-keys.cjs'));
const signing = require(at('scripts/ci/sign-mac-app.cjs'));
const tmpDir = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-mac-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const settle = () => new Promise(r => setTimeout(r, 5));

// ---------------------------------------------------------------- permissions
function permissions({ granted = {}, store = {}, shows = true, platform = 'darwin' } = {}) {
  const asked = [], shown = [], opened = [];
  const status = { screen: 'denied', camera: 'not-determined', microphone: 'not-determined', ...granted };
  const p = createPermissions({
    platform,
    systemPreferences: { getMediaAccessStatus: k => status[k], askForMediaAccess: async k => { asked.push(k); status[k] = status.answer || 'granted'; } },
    desktopCapturer: { getSources: async () => { asked.push('screen'); } },
    shell: { openExternal: url => opened.push(url) },
    helper: async (cmd, args) => { if (args.includes('ask')) asked.push(args[0]); return { ok: true, state: status.music || 'ask' }; },
    clipboardAccess: () => status.clipboard || 'default', downloadsDir: () => '/dl',
    readDir: async () => { asked.push('downloads'); if (status.downloads === 'no') throw new Error('EPERM'); return []; },
    store: { load: () => store, save: v => Object.assign(store, v) },
    show: ask => { shown.push(ask); return shows; }
  });
  return { p, asked, shown, opened, status, store };
}

test('looking a permission up never asks for it', async () => {
  const { p, asked, shown } = permissions();
  for (const kind of KINDS) await p.may(kind);
  assert.deepEqual((await p.list()).map(x => [x.kind, x.state]), [['screen', 'ask'], ['music', 'ask'], ['camera', 'ask'], ['microphone', 'ask'], ['downloads', 'ask'], ['clipboard', 'granted']]);
  assert.deepEqual([asked, shown], [[], []]);
});

test('needing one explains it first, and only "Continue" makes macOS ask', async () => {
  const { p, asked, shown } = permissions(), heard = [];
  p.onGranted(k => heard.push(k));
  const camera = p.need('camera'); await settle();
  assert.deepEqual([asked, shown], [[], [{ id: 1, kind: 'camera', state: 'ask' }]]);
  assert.equal(p.need('camera') === camera || (await settle(), shown.length), 1, 'asked twice, shown once');
  assert.deepEqual(await p.answer(1, true), { state: 'granted' });
  assert.equal(await camera, true); assert.deepEqual([asked, heard], [['camera'], ['camera']]);
  assert.equal(await p.need('camera'), true); assert.equal(shown.length, 1, 'granted: no page any more');

  const mic = p.need('microphone'); await settle(); await p.answer(2, false);
  assert.equal(await mic, false); assert.deepEqual(asked, ['camera'], '"Not now" asks nobody');
  assert.deepEqual(await p.answer(2, true), { state: 'denied' }, 'an old page can not answer any more');
});

test('refused, no island to ask on, and what macOS does not tell', async () => {
  const { p, status, store, shown, opened } = permissions({ granted: { answer: 'denied', downloads: 'no' } });
  const camera = p.need('camera'); await settle(); assert.deepEqual(await p.answer(1, true), { state: 'denied' }); assert.equal(await camera, false);
  assert.equal(await p.request('downloads'), 'denied');
  assert.equal(await p.request('screen'), 'denied'); assert.equal(await p.state('screen'), 'denied', 'asked before: only System Settings helps now');
  assert.ok(store.asked.screen && store.asked.downloads);
  const again = p.need('screen'); await settle(); assert.equal(shown.at(-1).state, 'denied'); await p.answer(shown.at(-1).id, false); await again;
  p.openSettings('screen'); assert.match(opened[0], /Privacy_ScreenCapture$/);
  status.downloads = ''; assert.equal(await p.request('downloads'), 'granted'); assert.equal(await p.may('downloads'), true);

  assert.equal(await permissions({ shows: false }).p.need('music'), false);
  const other = permissions({ platform: 'win32' }); assert.equal(await other.p.need('screen'), true); assert.deepEqual([await other.p.list(), other.shown], [[], []]);
});

test('macOS is only asked for the screen, camera and microphone after LumaDock explained it', () => {
  // whoever starts a capture on a Mac goes through need() or may() first
  assert.match(read('src/main/snip-pin-main.cjs'), /need\('screen'\)/); assert.match(read('src/main/buddy-main.cjs'), /need\('screen'\)/);
  assert.match(read('src/ui/pages/mirror-page.js'), /'permissionNeed', 'camera'/); assert.match(read('src/ui/dock-studio-ui.js'), /permissionNeed\('microphone'\)/);
  const helpers = read('src/main/darwin-helpers.cjs');
  assert.doesNotMatch(helpers, /System Events/, 'would ask for "control your computer"');
  for (const lang of ['en', 'tr']) { const t = JSON.parse(read(`src/locales/${lang}.json`)); for (const k of KINDS) assert.ok(t.toolPages.permission.kinds[k]?.text && t.toolPages.permission.turnOn[k] && t.options.permissions[k]?.title, `${lang} ${k}`); }
  const { extendInfo } = JSON.parse(read('package.json')).build.mac, tr = read('packaging/mac/tr.lproj/InfoPlist.strings');
  for (const key of Object.keys(extendInfo).filter(k => /UsageDescription$/.test(k))) assert.match(tr, new RegExp(`^"${key}" = ".+";$`, 'm'), key);
});

// ---------------------------------------------------------------- secrets
test('secrets on a Mac: one key, in the keychain, and old values move over', () => {
  const keychain = memoryKeychain(), calls = [], security = (args, input) => { calls.push(args.join(' ')); return keychain(args, input); };
  const old = { decryptString: b => { if (b.subarray(0, 3).toString() !== 'v10') throw new Error('not mine'); return b.subarray(3).toString(); } };
  const vault = macVault({ security, old });
  assert.equal(vault.isEncryptionAvailable(), true);
  const secret = vault.encryptString('gümüş anahtar');
  assert.ok(!secret.includes('anahtar')); assert.equal(vault.decryptString(secret), 'gümüş anahtar');
  assert.notDeepEqual(vault.encryptString('x'), vault.encryptString('x'));
  assert.ok(!calls.some(c => /add-generic/.test(c)), 'the key is never an argument: other programs can read those');
  const next = macVault({ security, old }); assert.equal(next.decryptString(secret), 'gümüş anahtar', 'after a restart, or an update');
  const broken = Buffer.from(secret); broken[broken.length - 1] ^= 1; assert.throws(() => next.decryptString(broken));

  const before = JSON.stringify({ a: Buffer.from('v10a-long-old-secret').toString('base64'), b: 'dpapi:' + Buffer.from('v10another-old-secret').toString('base64'), c: 'plain' });
  const after = JSON.parse(renewText(before, next, old));
  assert.equal(next.decryptString(Buffer.from(after.a, 'base64')), 'a-long-old-secret');
  assert.equal(next.decryptString(Buffer.from(after.b.slice(6), 'base64')), 'another-old-secret'); assert.equal(after.c, 'plain');

  const locked = macVault({ security: () => { throw Object.assign(new Error('locked'), { status: 36 }); } });
  assert.equal(locked.isEncryptionAvailable(), false, 'a locked keychain gets no second key');
});

// ---------------------------------------------------------------- music
test('the island hears of music only when something changed', () => {
  const told = { active: true, is_playing: true, title: 'A', artist: 'B', duration: 200000, position: 10000, rate: 1, at: 1000 };
  assert.equal(isNews(told, { ...told, position: 40200, at: 31000 }), false, 'it simply went on');
  assert.equal(isNews(told, { ...told, position: 90000, at: 31000 }), true, 'someone moved it');
  assert.equal(isNews(told, { ...told, is_playing: false }), true); assert.equal(isNews(told, { ...told, title: 'C' }), true);
  const paused = { ...told, is_playing: false }; assert.equal(isNews(paused, { ...paused, at: 90000 }), false);
});

// ---------------------------------------------------------------- updates
const pair = crypto.generateKeyPairSync('ed25519'), pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
function release(t, version = '2.1.0') {
  const dir = tmpDir(t);
  for (const arch of ['arm64', 'x64']) fs.writeFileSync(path.join(dir, `LumaDock-${version}-mac-${arch}.zip`), `zip for ${arch} `.repeat(500));
  return { dir, ...makeManifest(dir, version, pem) };
}

test('an update list counts only with our signature, for this version and processor', t => {
  const { text, signature } = release(t), want = { version: '2.1.0', arch: 'arm64' };
  assert.equal(readManifest(text, signature, pair.publicKey, want).name, 'LumaDock-2.1.0-mac-arm64.zip');
  const bad = /signature/;
  assert.throws(() => readManifest(text.replace('arm64.zip', 'evil0.zip'), signature, pair.publicKey, want), bad);
  assert.throws(() => readManifest(text, '', pair.publicKey, want), bad); assert.throws(() => readManifest(text, signature, null, want), bad);
  assert.throws(() => readManifest(text, signature, crypto.generateKeyPairSync('ed25519').publicKey, want), bad);
  assert.throws(() => readManifest(text, signature, pair.publicKey, { ...want, version: '2.2.0' }), /another version/, 'an old list can not pass for a new release');
  assert.throws(() => readManifest(text, signature, pair.publicKey, { ...want, arch: 'ppc' }), /nothing for ppc/);
});

function updater(t, { change = {}, bundle = { CFBundleIdentifier: APP_ID, CFBundleShortVersionString: '2.1.0' }, assets, verify } = {}) {
  const r = release(t), work = path.join(tmpDir(t), 'update'), app = new EventEmitter(), ran = [], spawned = [], events = [];
  app.getVersion = () => '2.0.0'; app.quit = () => app.emit('quit');
  const files = { 'latest-mac.json': r.text, 'latest-mac.json.sig': r.signature, 'LumaDock-2.1.0-mac-arm64.zip': fs.readFileSync(path.join(r.dir, 'LumaDock-2.1.0-mac-arm64.zip')), ...change };
  const fetched = [];
  const u = new MacUpdater({
    app, appPath: '/Applications/LumaDock.app', arch: 'arm64', key: pair.publicKey, workDir: work, swapScript: at('src/native/darwin-swap.sh'),
    fetch: async url => { fetched.push(url); return new Response(files[url]); },
    findRelease: async () => ({ version: '2.1.0', notes: 'New', assets: (assets || Object.keys(files)).map(name => ({ name, browser_download_url: name })) }),
    run: async (cmd, args) => {
      ran.push(path.basename(cmd));
      if (/ditto/.test(cmd)) fs.mkdirSync(path.join(args[3], 'LumaDock.app'), { recursive: true });
      if (/codesign/.test(cmd) && verify) throw new Error(verify);
      return /plutil/.test(cmd) ? bundle[args[1]] : '';
    },
    spawn: (cmd, args) => { spawned.push([cmd, ...args]); return { unref() {} }; }
  });
  for (const e of ['checking-for-update', 'update-available', 'update-manual', 'update-not-available', 'download-progress', 'update-downloaded', 'error']) u.on(e, x => events.push([e, x?.message || x?.version || '']));
  return { u, app, work, ran, spawned, events, fetched, said: () => events.map(e => e[0]).filter(e => e !== 'download-progress'), go: async () => { const c = await u.checkForUpdates(); await c?.downloadPromise?.catch(() => {}); return c; } };
}

test('an update on a Mac: loaded, compared, unpacked, checked, and put in place when LumaDock quits', async t => {
  const { u, app, work, ran, spawned, said, go, fetched } = updater(t);
  const first = go(); await go(); await first; // a second check in the meantime loads nothing twice
  assert.equal(fetched.filter(f => /zip$/.test(f)).length, 1);
  assert.deepEqual(said().filter(e => e !== 'checking-for-update'), ['update-available', 'update-downloaded']);
  assert.deepEqual(ran, ['ditto', 'plutil', 'plutil', 'codesign']); assert.equal(spawned.length, 0, 'nothing is changed while it runs');
  app.quit(); app.quit();
  assert.equal(spawned.length, 1);
  assert.deepEqual(spawned[0], ['/bin/sh', path.join(work, 'swap.sh'), String(process.pid), path.join(work, 'new', 'LumaDock.app'), '/Applications/LumaDock.app', '0', path.join(work, 'result.txt')]);
  assert.ok(fs.existsSync(path.join(work, 'swap.sh')));

  const now = updater(t); await now.go(); now.u.quitAndInstall(true, true); assert.equal(now.spawned[0][5], '1', '"restart" opens it again');
  const off = updater(t); await off.go(); off.u.autoInstallOnAppQuit = false; off.app.quit(); assert.equal(off.spawned.length, 0);
});

test('an update that is not right is never put in place', async t => {
  const cases = {
    'other bytes': [{ change: { 'LumaDock-2.1.0-mac-arm64.zip': 'zip for arm64 '.repeat(499) + 'zip for evil1 ' } }, /damaged/],
    'too long': [{ change: { 'LumaDock-2.1.0-mac-arm64.zip': 'zip for arm64 '.repeat(5000) } }, /damaged/],
    'another app': [{ bundle: { CFBundleIdentifier: 'com.evil', CFBundleShortVersionString: '2.1.0' } }, /not this LumaDock/],
    'another version': [{ bundle: { CFBundleIdentifier: APP_ID, CFBundleShortVersionString: '1.0.0' } }, /not this LumaDock/],
    'a broken signature': [{ verify: 'codesign: a sealed resource is missing' }, /sealed/],
    'a list by someone else': [{ change: { 'latest-mac.json.sig': 'AAAA' } }, /signature/]
  };
  for (const [name, [options, why]] of Object.entries(cases)) {
    const x = updater(t, options); await x.go(); x.app.quit();
    assert.equal(x.spawned.length, 0, name); assert.match(x.events.find(e => e[0] === 'error')?.[1] || '', why, name);
  }
});

test('a release without a list, and a change that did not work, become a link', async t => {
  const none = updater(t, { assets: ['LumaDock-2.1.0-mac-arm64.zip'] }); await none.go(); assert.deepEqual(none.said(), ['checking-for-update', 'update-manual']);
  const failed = updater(t); fs.mkdirSync(failed.work, { recursive: true });
  fs.writeFileSync(path.join(failed.work, 'result.txt'), '2.1.0\nmv: Operation not permitted\n'); await failed.go(); assert.ok(failed.said().includes('update-manual'));
  fs.writeFileSync(path.join(failed.work, 'result.txt'), '2.0.0\nok\n'); await failed.go(); assert.ok(failed.said().includes('update-downloaded'));
});

test('where LumaDock lies decides whether it can replace itself', () => {
  assert.equal(appPathOf('/Applications/LumaDock.app/Contents/MacOS/LumaDock').replace(/^[A-Z]:/, '').replace(/\\/g, '/'), '/Applications/LumaDock.app');
  const fine = { accessSync() {}, constants: fs.constants }, no = { accessSync() { throw new Error('EACCES'); }, constants: fs.constants };
  assert.equal(placeOf('/Applications/LumaDock.app', fine), 'ok'); assert.equal(placeOf('/Applications/LumaDock.app', no), 'locked');
  assert.equal(placeOf('/Volumes/LumaDock 2.0.0/LumaDock.app', fine), 'image');
  assert.equal(placeOf('/private/var/folders/x/T/AppTranslocation/1/d/LumaDock.app', fine), 'moved');
});

// The script itself: with sh on macOS and Linux, and on Windows with the one of Git.
const sh = process.platform === 'win32' ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'usr', 'bin', 'sh.exe')].find(f => fs.existsSync(f)) : '/bin/sh';
test('the swap script: waits, changes the two apps, and puts the old one back when it fails', { skip: !sh && 'no sh' }, t => {
  const make = () => {
    const dir = tmpDir(t).replace(/\\/g, '/'), work = `${dir}/work`, old = `${dir}/Apps/LumaDock.app`, next = `${work}/new/LumaDock.app`;
    for (const [d, v] of [[old, 'old'], [next, 'new']]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(`${d}/v`, v); }
    fs.writeFileSync(`${work}/result.txt`, '2.1.0\nstarted\n');
    return { dir, work, old, next, version: () => fs.readFileSync(`${old}/v`, 'utf8'), result: () => fs.readFileSync(`${work}/result.txt`, 'utf8') };
  };
  const script = at('src/native/darwin-swap.sh').replace(/\\/g, '/'), env = { ...process.env, PATH: `${path.dirname(sh)}${path.delimiter}${process.env.PATH}` };
  const swap = (x, next = x.next) => spawnSync(sh, ['-c', 'sleep 1 & sh "$1" $! "$2" "$3" 0 "$4"', 'sh', script, next, x.old, `${x.work}/result.txt`], { env, encoding: 'utf8', timeout: 30000 });

  const good = make(), began = Date.now(), r = swap(good);
  assert.equal(r.status, 0, r.stderr); assert.ok(Date.now() - began >= 900, 'it waited until the program was gone');
  assert.deepEqual([good.version(), good.result(), fs.existsSync(`${good.work}/new/old.app`)], ['new', '2.1.0\nok\n', false]);

  const bad = make(); swap(bad, `${bad.work}/new/Missing.app`);
  assert.equal(bad.version(), 'old', 'the old one is back'); assert.match(bad.result(), /^2\.1\.0\n(?!ok)./);
});

// ---------------------------------------------------------------- signing
test('what gets a signature of its own, the deepest first', t => {
  const app = path.join(tmpDir(t), 'LumaDock.app'), machO = Buffer.from('cffaedfe00000000', 'hex');
  const put = (rel, data = machO) => { const f = path.join(app, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
  put('Contents/MacOS/LumaDock'); put('Contents/Resources/app.asar', 'text'); put('Contents/Info.plist', '<plist/>');
  put('Contents/Resources/app.asar.unpacked/src/native/bin/lumadock-mac-helper');
  put('Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework'); put('Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libffmpeg.dylib');
  put('Contents/Frameworks/LumaDock Helper.app/Contents/MacOS/LumaDock Helper');
  assert.deepEqual(signing.signTargets(app).map(f => path.relative(app, f).replace(/\\/g, '/')), [
    'Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libffmpeg.dylib',
    'Contents/Resources/app.asar.unpacked/src/native/bin/lumadock-mac-helper',
    'Contents/Frameworks/Electron Framework.framework', 'Contents/Frameworks/LumaDock Helper.app'
  ]);
  assert.deepEqual(signing.parseSignature('Signature size=9\nTeamIdentifier=2DC432GLL2\n'), { team: '2DC432GLL2', adhoc: false });
  assert.deepEqual(signing.parseSignature('Signature=adhoc\nTeamIdentifier=not set\n'), { team: '', adhoc: true });
  assert.equal(signing.parseIdentity('Policy: Code Signing\n  Matching identities\n  1) 0123456789ABCDEF0123456789ABCDEF01234567 "LumaDock" (CSSMERR_TP_NOT_TRUSTED)\n     1 identities found'), '0123456789ABCDEF0123456789ABCDEF01234567');
});

const hasOpenssl = ['openssl', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe'].find(p => { try { execFileSync(p, ['version'], { stdio: 'ignore' }); return true; } catch { return false; } });
test('the key maker: a certificate for signing programs, and a pair for the update list', { skip: !hasOpenssl && 'no openssl' }, t => {
  const dir = path.join(tmpDir(t), 'keys'), publicFile = path.join(dir, '..', 'public.pem'); makeKeys(dir, publicFile);
  assert.deepEqual(fs.readdirSync(dir).sort(), [...Object.values(SECRETS), 'mac-certificate.p12'].sort(), 'no half-finished files stay');
  const password = fs.readFileSync(path.join(dir, SECRETS.LUMADOCK_MAC_CERT_PASSWORD), 'utf8'), p12 = Buffer.from(fs.readFileSync(path.join(dir, SECRETS.LUMADOCK_MAC_CERT), 'utf8'), 'base64');
  assert.deepEqual(p12, fs.readFileSync(path.join(dir, 'mac-certificate.p12')));
  const cert = new crypto.X509Certificate(execFileSync(hasOpenssl, ['pkcs12', '-in', path.join(dir, 'mac-certificate.p12'), '-nokeys', '-passin', 'env:P'], { env: { ...process.env, P: password }, stdio: ['ignore', 'pipe', 'ignore'] }));
  assert.equal(cert.subject, 'CN=LumaDock', 'nothing about you is in it'); assert.equal(cert.ca, false); assert.deepEqual(cert.keyUsage, ['1.3.6.1.5.5.7.3.3'], 'code signing only');
  assert.ok(new Date(cert.validTo).getFullYear() - new Date().getFullYear() >= 20);
  const text = 'x', sig = crypto.sign(null, Buffer.from(text), fs.readFileSync(path.join(dir, SECRETS.LUMADOCK_UPDATE_KEY), 'utf8'));
  assert.ok(crypto.verify(null, Buffer.from(text), fs.readFileSync(publicFile, 'utf8'), sig)); assert.doesNotMatch(fs.readFileSync(publicFile, 'utf8'), /PRIVATE/);
  assert.throws(() => makeKeys(dir, publicFile), /already/, 'existing keys are never written over');
});

test('packing for macOS: signed by our hook, one processor at a time, steps on the disk image', () => {
  const { build, scripts } = JSON.parse(read('package.json')), wf = read('.github/workflows/release.yml'), mac = wf.slice(wf.indexOf('  build-mac:'), wf.indexOf('  build-linux:'));
  assert.equal(build.afterPack, 'scripts/ci/sign-mac-app.cjs'); assert.equal(build.mac.identity, null); assert.equal(typeof signing, 'function');
  assert.match(mac, /prepare-codex-runtime\.cjs darwin "\$arch"/); assert.match(mac, /verify-packaged-app\.cjs/); assert.match(mac, /mac-update-manifest\.cjs release-mac/);
  assert.doesNotMatch(wf, /install --no-save electron-builder\n/, 'a new major version must not come in by itself');
  assert.ok(!/LUMADOCK_(MAC_CERT|UPDATE_KEY)/.test(wf.slice(0, wf.indexOf('  build-win:'))), 'a pull request never sees the keys');
  for (const s of ['mac:keys', 'mac:picture']) assert.ok(scripts[s]);
  const size = f => { const b = fs.readFileSync(at(f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; }, { window } = build.dmg;
  assert.deepEqual(size(build.dmg.background), [window.width, window.height]); assert.deepEqual(size(build.dmg.background.replace('.png', '@2x.png')), [window.width * 2, window.height * 2]);
  for (const f of ['scripts/mac/install.sh', 'src/native/darwin-swap.sh']) assert.ok(!read(f).includes('\r'), `${f} needs LF`);
  for (const [f, words] of [['README.md', /Open Anyway/], ['README.tr.md', /Yine de Aç/]]) { assert.match(read(f), words); assert.match(read(f), /scripts\/mac\/install\.sh \| bash/); }
});
