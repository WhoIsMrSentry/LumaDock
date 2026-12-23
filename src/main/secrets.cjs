'use strict';
// Tokens, keys and 2FA codes are never written down as plain text. Windows and Linux: Electron's safeStorage (DPAPI,
// the keyring). macOS: a key of LumaDock's own, kept in the login keychain by Apple's "security" program.
//
// Why not safeStorage on a Mac? The keychain ties what an app stores there to Apple's team id of that app, or to that one
// build when it has none. LumaDock has none: after every update macOS would ask for your password again.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ACCOUNT = 'lumadock', SERVICE = 'com.lumadock.assistant.key', NOT_FOUND = 44; // exit code of "no such item"
const MARK = Buffer.from('LK1');

/** The same three functions as safeStorage. old: safeStorage itself, for what an older version wrote. */
function macVault({ security, old = null, random = crypto.randomBytes } = {}) {
  let known = null;
  const look = () => {
    try { return Buffer.from(security(['find-generic-password', '-a', ACCOUNT, '-s', SERVICE, '-w']).trim(), 'base64'); }
    catch (err) { if (err?.status === NOT_FOUND) return null; throw err; } // locked or refused is not "missing": never make a second key
  };
  function key() {
    if (known) return known;
    let found = look();
    if (!found) {
      // through its input and not as an argument: other programs can read the arguments
      security(['-i'], `add-generic-password -a ${ACCOUNT} -s ${SERVICE} -l LumaDock -w ${random(32).toString('base64')}\n`);
      found = look();
    }
    if (found?.length !== 32) throw new Error('no key');
    return (known = found);
  }
  return {
    isEncryptionAvailable() { try { key(); return true; } catch { return false; } },
    encryptString(text) {
      const iv = random(12), cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
      const body = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
      return Buffer.concat([MARK, iv, cipher.getAuthTag(), body]);
    },
    decryptString(data) {
      if (!data.subarray(0, 3).equals(MARK)) { if (!old) throw new Error('unknown format'); return old.decryptString(data); }
      const plain = crypto.createDecipheriv('aes-256-gcm', key(), data.subarray(3, 15));
      plain.setAuthTag(data.subarray(15, 31));
      return Buffer.concat([plain.update(data.subarray(31)), plain.final()]).toString('utf8');
    }
  };
}

/** What an older version kept with safeStorage (base64 of "v10…") is written again with the new key: macOS asks once, not at every update. */
const OLD = /"(dpapi:)?(djEw[A-Za-z0-9+/]{16,}={0,2})"/g;
function renewText(text, vault, old) {
  return text.replace(OLD, (all, mark = '', value) => {
    try { return `"${mark}${vault.encryptString(old.decryptString(Buffer.from(value, 'base64'))).toString('base64')}"`; } catch { return all; }
  });
}
function renewFiles(dir, vault, old) {
  let renewed = 0;
  for (const name of fs.readdirSync(dir).filter(n => n.endsWith('.json'))) {
    const file = path.join(dir, name);
    try {
      const before = fs.readFileSync(file, 'utf8'), after = renewText(before, vault, old);
      if (after === before) continue;
      fs.writeFileSync(file + '.new', after); fs.renameSync(file + '.new', file); renewed++;
    } catch {}
  }
  return renewed;
}

/** A keychain that forgets: for test runs, which must not touch the one of whoever runs them. */
function memoryKeychain() {
  let text = '';
  return (args, input) => {
    if (input) { text = /-w (\S+)/.exec(input)[1]; return ''; }
    if (!text) throw Object.assign(new Error('not there'), { status: NOT_FOUND });
    return text;
  };
}

let mac = null;
/** safeStorage, or on a Mac what takes its place. electron: the module, so that the tests can give their own. */
function vaultFor(electron) {
  if (process.platform !== 'darwin') return electron?.safeStorage;
  if (mac) return mac;
  const app = electron?.app;
  if (app?.lumadockIsolated || !app) return (mac = macVault({ security: memoryKeychain() }));
  mac = macVault({ old: electron.safeStorage, security: (args, input) => execFileSync('/usr/bin/security', args, { encoding: 'utf8', input, timeout: 60000, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'ignore'] }) });
  app.whenReady?.().then(() => { try { renewFiles(app.getPath('userData'), mac, electron.safeStorage); } catch {} });
  return mac;
}

module.exports = { vaultFor, macVault, memoryKeychain, renewText, renewFiles };
