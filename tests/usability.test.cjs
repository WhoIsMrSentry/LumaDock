'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const { parseSlashCommand, normalizeAccelerator } = require(path.join(ROOT, 'src/shared/slash-commands.cjs'));
const { setupPowerTools } = require(path.join(ROOT, 'src/main/power-tools-main.cjs'));
const { setupStickyNotes } = require(path.join(ROOT, 'src/main/sticky-notes-main.cjs'));

test('slash command parser and accelerator validator support productivity workflows safely', () => {
  assert.equal(parseSlashCommand('not a slash'), null);
  assert.equal(parseSlashCommand('/').action, 'help');
  assert.equal(parseSlashCommand('/2fa github').view, 'vault');
  assert.equal(parseSlashCommand('/port 3000').view, 'ports');
  assert.equal(parseSlashCommand('/focus 35').minutes, 35);
  assert.equal(parseSlashCommand('/snip').action, 'snip');
  assert.equal(parseSlashCommand('/sticky').action, 'sticky');
  assert.equal(parseSlashCommand('/hide').action, 'hide');

  const tr = parseSlashCommand('/tr tr good morning');
  assert.equal(tr.action, 'translate');
  assert.equal(tr.to, 'tr');
  assert.equal(tr.text, 'good morning');

  assert.deepEqual(normalizeAccelerator(''), { valid: true, value: '' });
  assert.deepEqual(normalizeAccelerator('ctrl+alt+space'), { valid: true, value: 'CommandOrControl+Alt+Space' });
  assert.deepEqual(normalizeAccelerator('CmdOrCtrl+Shift+k'), { valid: true, value: 'CommandOrControl+Shift+K' });
  assert.equal(normalizeAccelerator('Space').valid, false);
  assert.equal(normalizeAccelerator('Ctrl+BadKeyName').valid, false);
});

test('power-tools vault encrypts secrets with local AES-256-GCM when OS keyring is unavailable, and with its own key on a Mac', async () => {
  const mac = process.platform === 'darwin'; // there secrets.cjs has a key of LumaDock's own; isolated: not in the keychain of whoever runs this
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-aes-'));
  try {
    const handlers = new Map();
    const disk = new Map();
    const mockElectron = {
      app: { getPath: () => tmpDir, lumadockIsolated: true, lumadockMonitor: { projects: () => [] } },
      clipboard: { writeText: () => {}, readText: () => '', clear: () => {} },
      dialog: { showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true }) },
      safeStorage: { isEncryptionAvailable: () => false },
      shell: { openPath: async () => '', openExternal: async () => {} },
      net: { fetch: globalThis.fetch },
      BrowserWindow: { getAllWindows: () => [] }
    };
    const deps = {
      handle: (ch, fn) => handlers.set(ch, async p => ({ ok: true, ...(await fn(p)) })),
      handleBoth: (ch, fn) => handlers.set(ch, async p => ({ ok: true, ...(await fn(p)) })),
      send: () => {},
      readJson: (k, fb) => (disk.has(k) ? disk.get(k) : fb),
      writeJson: (k, v) => disk.set(k, v),
      devTools: { lanIpv4Address: () => '127.0.0.1' },
      suppressClipHistory: () => {},
      onAppQuit: () => {}
    };
    setupPowerTools(mockElectron, deps);

    await handlers.get('power:secret-add')({ name: 'API_SECRET', category: 'API', value: 'super-secret-token' });
    const rawVault = disk.get('secure-vault.json');
    assert.ok(rawVault.secrets[0].valueEnc.startsWith(mac ? 'dpapi:' : 'aes256gcm:'), 'Secrets must be encrypted instead of plain base64');
    assert.ok(!rawVault.secrets[0].valueEnc.includes('c3VwZXItc2VjcmV0LXRva2Vu'));

    let copied = '';
    mockElectron.clipboard.writeText = v => { copied = v; };
    await handlers.get('power:secret-copy')({ id: rawVault.secrets[0].id });
    assert.equal(copied, 'super-secret-token');

    const totpList = await handlers.get('power:totp-list')();
    assert.equal(totpList.encrypted, true);
    assert.equal(totpList.protection, mac ? 'Keychain' : 'AES-256');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('sticky-notes-main manages isolated desktop notes and sticky-note.html complies with UI rules', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/ui/sticky-note.html'), 'utf8');
  assert.ok(!/scrollbar-width\s*:\s*thin/i.test(html), 'sticky-note.html must not use scrollbar-width: thin');
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(html), 'sticky-note.html must not contain emojis');
  const scriptMatch = html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i);
  assert.ok(scriptMatch);
  new vm.Script(scriptMatch[1], { filename: 'sticky-note.html#script' });

  const handlers = new Map();
  const store = new Map();
  let createdWins = 0;
  class MockWin {
    constructor() {
      createdWins++;
      this.webContents = { id: createdWins, once: (_ev, fn) => fn(), send: () => {} };
      this._destroyed = false;
    }
    isDestroyed() { return this._destroyed; }
    loadFile() {}
    setAlwaysOnTop() {}
    setOpacity() {}
    show() {}
    focus() {}
    getBounds() { return { x: 100, y: 100, width: 256, height: 220 }; }
    on() {}
    close() { this._destroyed = true; }
  }
  const mockElectron = {
    app: { whenReady: () => Promise.resolve() },
    BrowserWindow: MockWin,
    ipcMain: { handle: () => {} },
    screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) }
  };
  setupStickyNotes(mockElectron, {
    handle: (ch, fn) => handlers.set(ch, async p => ({ ok: true, ...(await fn(p)) })),
    readJson: (k, fb) => (store.has(k) ? store.get(k) : fb),
    writeJson: (k, v) => store.set(k, v),
    onAppQuit: () => {}
  });

  const res = await handlers.get('extras:sticky-create')({ text: 'Deploy check', color: 'amber' });
  assert.equal(res.notes.length, 1);
  assert.equal(res.notes[0].text, 'Deploy check');
  assert.equal(createdWins, 1);
  const delRes = await handlers.get('extras:sticky-delete')({ id: res.notes[0].id });
  assert.equal(delRes.notes.length, 0);
});
