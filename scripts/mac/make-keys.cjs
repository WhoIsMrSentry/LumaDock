#!/usr/bin/env node
'use strict';
// Makes the two keys LumaDock's releases for macOS need. You run it once, on your own computer (Windows, macOS or Linux):
//
//   npm run mac:keys                 makes them
//   npm run mac:keys -- --upload     hands them to GitHub as secrets of this repository (needs "gh auth login")
//
// 1. A certificate that signs LumaDock.app. It is self-signed, free, and has nothing to do with Apple. As long as every
//    version is signed with the same one, macOS keeps the permissions people gave LumaDock.
// 2. A key that signs the list of update files. Installed copies accept an update only with it.
//
// They land in a folder outside of the project. Keep a copy somewhere safe: with new keys, everybody has to install
// LumaDock by hand once more. Only the public half (src/main/mac-update-key.pem) belongs into the project.
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PUBLIC_KEY = path.resolve(__dirname, '../../src/main/mac-update-key.pem');
const SECRETS = { LUMADOCK_MAC_CERT: 'mac-certificate.base64.txt', LUMADOCK_MAC_CERT_PASSWORD: 'mac-certificate-password.txt', LUMADOCK_UPDATE_KEY: 'update-key.pem' };

/** openssl is there on macOS and Linux, and on Windows with Git. */
function findOpenssl() {
  const places = ['openssl', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe'];
  const found = places.find(p => { try { execFileSync(p, ['version'], { stdio: 'ignore' }); return true; } catch { return false; } });
  if (!found) throw new Error('openssl was not found. On Windows it comes with Git: https://git-scm.com');
  return found;
}

function makeKeys(dir, publicFile = PUBLIC_KEY) {
  const file = name => path.join(dir, name), taken = [...Object.values(SECRETS), 'mac-certificate.p12'].filter(n => fs.existsSync(file(n)));
  if (taken.length) throw new Error(`There are keys in ${dir} already. Use those: with new ones, installed copies could not update any more.`);
  const openssl = findOpenssl(), password = crypto.randomBytes(24).toString('base64url');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const key = file('certificate-key.tmp'), cert = file('certificate.tmp'), config = file('config.tmp'), secret = { mode: 0o600 };
  try {
    fs.writeFileSync(config, '[req]\ndistinguished_name=name\nx509_extensions=use\nprompt=no\n[name]\nCN=LumaDock\n[use]\nbasicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\nsubjectKeyIdentifier=hash\n');
    execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:3072', '-sha256', '-days', '9125', '-nodes', '-config', config, '-keyout', key, '-out', cert], { stdio: 'pipe' });
    // 3DES and SHA-1: the only wrapping that the keychain of macOS opens. The random password protects it, not the cipher.
    execFileSync(openssl, ['pkcs12', '-export', '-inkey', key, '-in', cert, '-name', 'LumaDock', '-certpbe', 'PBE-SHA1-3DES', '-keypbe', 'PBE-SHA1-3DES', '-macalg', 'sha1', '-passout', 'env:LUMADOCK_P12', '-out', file('mac-certificate.p12')],
      { stdio: 'pipe', env: { ...process.env, LUMADOCK_P12: password } });
  } finally { for (const f of [key, cert, config]) fs.rmSync(f, { force: true }); }
  fs.writeFileSync(file(SECRETS.LUMADOCK_MAC_CERT), fs.readFileSync(file('mac-certificate.p12')).toString('base64'), secret);
  fs.writeFileSync(file(SECRETS.LUMADOCK_MAC_CERT_PASSWORD), password, secret);
  const pair = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(file(SECRETS.LUMADOCK_UPDATE_KEY), pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), secret);
  fs.writeFileSync(publicFile, pair.publicKey.export({ type: 'spki', format: 'pem' }));
}

function upload(dir) {
  for (const [name, file] of Object.entries(SECRETS)) {
    execFileSync('gh', ['secret', 'set', name], { input: fs.readFileSync(path.join(dir, file)), stdio: ['pipe', 'inherit', 'inherit'], cwd: path.resolve(__dirname, '../..') });
  }
}

if (require.main === module) {
  const args = process.argv.slice(2), dir = path.resolve(args.find(a => !a.startsWith('--')) || path.join(os.homedir(), 'LumaDock-keys'));
  try {
    if (args.includes('--upload')) { upload(dir); console.log('\nDone: GitHub signs the next release for macOS with them.'); }
    else {
      makeKeys(dir);
      console.log(`Made in ${dir}\nKeep a copy of that folder somewhere safe and never put it into the project.\n\nNow: npm run mac:keys -- --upload\nThen commit src/main/mac-update-key.pem (it is the public half).`);
    }
  } catch (err) { console.error(String(err.stderr || err.message)); process.exit(1); }
}

module.exports = { makeKeys, SECRETS };
