'use strict';
// On a real Mac, for LumaDock's CI: signatures, the change of the app, and the system's own answers.
// It adds a keychain for a moment, so on your own Mac it only runs with LUMADOCK_MAC_REAL=1.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const at = rel => path.resolve(__dirname, '..', rel);
const skip = process.platform !== 'darwin' ? 'only on macOS' : !(process.env.CI || process.env.LUMADOCK_MAC_REAL) && 'set LUMADOCK_MAC_REAL=1';
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

test('macOS itself', { skip, timeout: 240000 }, async t => {
  const { sign } = require(at('scripts/ci/sign-mac-app.cjs')), { makeKeys, SECRETS } = require(at('scripts/mac/make-keys.cjs'));
  const { MacUpdater, APP_ID } = require(at('src/main/mac-updater.cjs')), { makeManifest } = require(at('scripts/ci/mac-update-manifest.cjs'));
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-real-'))); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const keys = path.join(dir, 'keys'), publicFile = path.join(dir, 'public.pem'); makeKeys(keys, publicFile);
  const secret = name => fs.readFileSync(path.join(keys, SECRETS[name]), 'utf8'), own = { cert: secret('LUMADOCK_MAC_CERT'), password: secret('LUMADOCK_MAC_CERT_PASSWORD'), log() {} };

  /** A tiny LumaDock.app that prints its version. */
  const build = (folder, version) => {
    const app = path.join(dir, folder, 'LumaDock.app'), macOS = path.join(app, 'Contents/MacOS'), bin = path.join(app, 'Contents/Resources/bin');
    fs.mkdirSync(macOS, { recursive: true }); fs.mkdirSync(bin, { recursive: true });
    const source = path.join(dir, `${folder}.c`); fs.writeFileSync(source, `#include <stdio.h>\nint main(void) { puts("${version}"); return 0; }\n`);
    run('/usr/bin/clang', source, '-o', path.join(macOS, 'LumaDock')); fs.copyFileSync(path.join(macOS, 'LumaDock'), path.join(bin, 'helper'));
    fs.writeFileSync(path.join(app, 'Contents/Info.plist'), `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${APP_ID}</string><key>CFBundleShortVersionString</key><string>${version}</string><key>CFBundleExecutable</key><string>LumaDock</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>`);
    return app;
  };
  const says = app => run(path.join(app, 'Contents/MacOS/LumaDock')).trim();
  const one = build('one', '2.0.0'), two = build('two', '2.1.0');

  await t.test('two versions signed with our certificate are the same app to macOS', () => {
    const before = run('/usr/bin/security', 'list-keychains', '-d', 'user'), a = sign(one, own), b = sign(two, own);
    assert.equal(a.requirement, b.requirement); assert.match(a.requirement, /certificate (leaf|root) = H"/);
    run('/usr/bin/codesign', '--verify', '--strict', `-R=${a.requirement.replace(/^designated => /, '')}`, two);
    assert.equal(says(two), '2.1.0'); assert.equal(run('/usr/bin/security', 'list-keychains', '-d', 'user'), before, 'your keychains are as before');
    const adhoc = sign(build('adhoc', '1.0.0'), { cert: '', log() {} }); assert.match(adhoc.requirement, /cdhash/); assert.equal(adhoc.own, false);
  });

  await t.test('an update from beginning to end', async () => {
    const zips = path.join(dir, 'zips'); fs.mkdirSync(zips);
    for (const arch of ['arm64', 'x64']) run('/usr/bin/ditto', '-c', '-k', '--keepParent', two, path.join(zips, `LumaDock-2.1.0-mac-${arch}.zip`));
    const { text, signature } = makeManifest(zips, '2.1.0', secret('LUMADOCK_UPDATE_KEY')); fs.writeFileSync(path.join(zips, 'latest-mac.json'), text); fs.writeFileSync(path.join(zips, 'latest-mac.json.sig'), signature);
    const app = new EventEmitter(), workDir = path.join(dir, 'work'), other = spawn('/bin/sleep', ['1']); app.getVersion = () => '2.0.0';
    const u = new MacUpdater({
      app, appPath: one, workDir, key: crypto.createPublicKey(fs.readFileSync(publicFile, 'utf8')), swapScript: at('src/native/darwin-swap.sh'),
      fetch: async name => new Response(fs.readFileSync(path.join(zips, name))), findRelease: async () => ({ version: '2.1.0', notes: '', assets: fs.readdirSync(zips).map(name => ({ name, browser_download_url: name })) }),
      spawn: (cmd, [script, , ...rest], options) => spawn(cmd, [script, String(other.pid), ...rest], options) // this test goes on: another program ends in its place
    });
    u.on('error', () => {}); await (await u.checkForUpdates()).downloadPromise; assert.equal(says(one), '2.0.0'); app.emit('quit');
    const result = path.join(workDir, 'result.txt'); for (let i = 0; i < 100 && /started/.test(fs.readFileSync(result, 'utf8')); i++) await new Promise(r => setTimeout(r, 100));
    assert.equal(fs.readFileSync(result, 'utf8'), '2.1.0\nok\n'); assert.equal(says(one), '2.1.0'); run('/usr/bin/codesign', '--verify', '--deep', '--strict', one);
  });

  await t.test('what is playing: the script answers without a permission', () => {
    const line = run('/usr/bin/osascript', '-l', 'JavaScript', at('src/native/darwin-media.js'), 'once').trim(), state = JSON.parse(line);
    assert.ok(state.unsupported || typeof state.active === 'boolean', line); assert.ok(!state.error, line);
  });

  await t.test('our helpers: the clipboard is counted, not read, and automation is looked up', { skip: !fs.existsSync(at('src/native/bin/darwin-window.node')) && 'not built' }, () => {
    const state = require(at('src/native/bin/darwin-window.node')).pasteboardState(); assert.equal(typeof state.count, 'number'); assert.equal(typeof state.access, 'string');
    const r = JSON.parse(run(at('src/native/bin/lumadock-mac-helper'), 'automation', 'com.spotify.client')); assert.equal(r.state, 'closed');
  });
});
