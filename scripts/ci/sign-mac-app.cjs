'use strict';
// Signs LumaDock.app without an Apple Developer membership. electron-builder calls it right after packing (package.json
// "afterPack") and builds the dmg and the zip from the signed app; "identity": null keeps its own signing out of the way.
//
// - With LUMADOCK_MAC_CERT (a base64 .p12) and LUMADOCK_MAC_CERT_PASSWORD: LumaDock's own certificate. Every version signed
//   with it is the same app to macOS, so Screen Recording, Automation and the rest stay allowed after an update.
// - Without them: "ad-hoc", a valid signature that names nobody. The app opens, but macOS asks again after every update.
// An app with no valid signature at all is what macOS calls "damaged" on Apple Silicon.
//
// No hardened runtime: it is only needed for Apple's notarization, and without it no entitlements are needed either.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const MACHO = new Set(['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe', 'bebafeca', 'cafebabf', 'bfbafeca']);

/** A program or library file of macOS? (four bytes at the start say so) */
function isMachO(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(4);
    return fs.readSync(fd, head, 0, 4, 0) === 4 && MACHO.has(head.toString('hex'));
  } catch { return false; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

/** Everything inside the app that needs a signature of its own, the deepest first: whatever is around it seals it. */
function signTargets(app) {
  const found = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(full);
        if (/\.(app|framework|xpc|bundle)$/.test(entry.name)) found.push(full);
      } else if (entry.isFile() && !isMainProgram(full) && isMachO(full)) found.push(full);
    }
  };
  walk(path.join(app, 'Contents'));
  const depth = p => p.split(path.sep).length;
  return found.sort((a, b) => depth(b) - depth(a) || a.localeCompare(b));
}

/** The program a bundle is named after is signed together with its bundle. */
function isMainProgram(file) {
  const parts = file.split(path.sep), name = parts.at(-1);
  if (parts.at(-2) === 'MacOS' && parts.at(-3) === 'Contents') return parts.at(-4) === `${name}.app`;
  return parts.at(-3) === 'Versions' && parts.at(-4) === `${name}.framework`;
}

/** The names codesign gives: { team, adhoc } of a file that is signed already. */
function parseSignature(text) {
  const team = /^TeamIdentifier=(.+)$/m.exec(text)?.[1]?.trim() || '';
  return { team: team === 'not set' ? '' : team, adhoc: /^Signature=adhoc$/m.test(text) };
}
/** "security find-identity" also lists a certificate nobody trusts yet: ours. */
const parseIdentity = text => /^\s*\d+\)\s+([0-9A-F]{40})\s+"/mi.exec(text)?.[1] || '';

const run = (cmd, args, options = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });

/** Its own signature by a real company (the Codex program from OpenAI) says more than ours: it stays. */
function signedByCompany(file) {
  try {
    run('/usr/bin/codesign', ['--verify', '--strict', file]);
    const info = execFileSync('/bin/sh', ['-c', '/usr/bin/codesign -dv "$1" 2>&1', 'sh', file], { encoding: 'utf8' });
    return Boolean(parseSignature(info).team);
  } catch { return false; }
}

/** Puts the certificate in a keychain of its own; close() removes it again. */
function openKeychain(cert, password) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-sign-')), keychain = path.join(dir, 'sign.keychain-db'), p12 = path.join(dir, 'cert.p12');
  const lock = crypto.randomBytes(24).toString('hex'), security = (...args) => run('/usr/bin/security', args);
  const listed = security('list-keychains', '-d', 'user').split('\n').map(l => l.trim().replace(/^"|"$/g, '')).filter(Boolean);
  const close = () => {
    try { security('list-keychains', '-d', 'user', '-s', ...listed); } catch {}
    try { security('delete-keychain', keychain); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  };
  try {
    fs.writeFileSync(p12, Buffer.from(cert, 'base64'), { mode: 0o600 });
    security('create-keychain', '-p', lock, keychain);
    security('set-keychain-settings', '-lut', '21600', keychain);
    security('unlock-keychain', '-p', lock, keychain);
    security('import', p12, '-k', keychain, '-f', 'pkcs12', '-P', password, '-T', '/usr/bin/codesign');
    fs.rmSync(p12, { force: true });
    security('set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', lock, keychain);
    security('list-keychains', '-d', 'user', '-s', keychain, ...listed);
    const identity = parseIdentity(security('find-identity', '-p', 'codesigning', keychain));
    if (!identity) throw new Error('the certificate in LUMADOCK_MAC_CERT cannot sign programs');
    return { identity, keychain, close };
  } catch (err) {
    close();
    // execFileSync puts the whole command line, with the passwords, in its message
    throw new Error(`[sign] the signing certificate could not be used: ${String(err.stderr || (err.cmd ? '' : err.message) || err.status || 'error').trim()}`);
  }
}

function sign(app, { cert = process.env.LUMADOCK_MAC_CERT || '', password = process.env.LUMADOCK_MAC_CERT_PASSWORD || '', log = console.log } = {}) {
  const own = cert.trim() ? openKeychain(cert.trim(), password) : null;
  try {
    const flags = ['--force', '--timestamp=none', '--sign', own?.identity || '-', ...(own ? ['--keychain', own.keychain] : [])];
    run('/usr/bin/xattr', ['-cr', app]); // Finder's own marks on a file make codesign refuse it
    let kept = 0, signed = 0;
    for (const target of signTargets(app)) {
      if (!/\.(app|framework|xpc|bundle)$/.test(target) && signedByCompany(target)) { kept++; continue; }
      // our helper is LumaDock, not "lumadock-mac-helper"
      run('/usr/bin/codesign', [...flags, ...(/src[\\/]native[\\/]bin[\\/]/.test(target) ? ['--identifier', `com.lumadock.assistant.${path.basename(target).replace(/\W+/g, '-')}`] : []), target]);
      signed++;
    }
    run('/usr/bin/codesign', [...flags, app]);
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
    const requirement = run('/usr/bin/codesign', ['-d', '-r-', app]);
    // What macOS remembers a permission by. "cdhash" would be this one build only.
    if (own && /cdhash/.test(requirement)) throw new Error(`[sign] macOS would not know the next version again: ${requirement.trim()}`);
    log(`[sign] ${path.basename(app)}: ${own ? 'LumaDock certificate' : 'ad-hoc (no certificate)'}, ${signed + 1} signed, ${kept} kept`);
    return { own: Boolean(own), requirement: requirement.trim() };
  } finally { own?.close(); }
}

/** electron-builder's hook. */
async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  if (process.platform !== 'darwin') throw new Error('[sign] LumaDock.app can only be signed on a Mac');
  sign(path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`));
}

module.exports = afterPack;
module.exports.default = afterPack;
Object.assign(module.exports, { sign, signTargets, isMachO, isMainProgram, parseSignature, parseIdentity, openKeychain });

if (require.main === module) sign(path.resolve(process.argv[2] || ''));
