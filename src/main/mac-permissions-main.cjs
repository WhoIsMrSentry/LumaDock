'use strict';
// macOS asks before an app may record the screen, use the camera or steer another app. LumaDock never makes it ask out of
// the blue: nothing here runs at start. The first time you use something that needs a permission, the island says what
// it is for (src/ui/pages/permission-page.js), and only your "Continue" there opens the system's own window.
//
//   permissions.may(kind)          → allowed already? Never asks: for everything that runs in the background.
//   await permissions.need(kind)   → explains, asks, and says whether it may now: for what you started yourself.
//
// On Windows and Linux both always say yes.
const fs = require('node:fs');

const KINDS = ['screen', 'music', 'camera', 'microphone', 'downloads', 'clipboard'];
const PANE = 'x-apple.systempreferences:com.apple.preference.security?';
const PANES = { screen: 'Privacy_ScreenCapture', music: 'Privacy_Automation', camera: 'Privacy_Camera', microphone: 'Privacy_Microphone', downloads: 'Privacy_FilesAndFolders', clipboard: 'Privacy' };
const PLAYERS = ['com.spotify.client', 'com.apple.Music'];

// deps: platform, systemPreferences, shell, desktopCapturer, helper(cmd, args, timeout), clipboardAccess() → 'default' | 'ask' | 'allow' | 'deny',
//       downloadsDir(), readDir(dir), store { load(), save(value) }, show(request), restart()
function createPermissions(deps) {
  const mac = deps.platform === 'darwin', readDir = deps.readDir || (dir => fs.promises.readdir(dir));
  let memory = null, open = null, number = 0;
  const heard = new Set(); // those who want to know when something was allowed
  const known = () => (memory ||= { asked: {}, ...(deps.store?.load?.() || {}) });
  const remember = patch => { memory = { ...known(), ...patch }; deps.store?.save?.(memory); };

  /** 'granted' | 'denied' | 'ask' (nobody asked yet) — looked up, never asked */
  async function state(kind) {
    if (!mac) return 'granted';
    if (kind === 'camera' || kind === 'microphone') {
      const s = deps.systemPreferences.getMediaAccessStatus(kind);
      return s === 'granted' ? 'granted' : s === 'not-determined' ? 'ask' : 'denied';
    }
    // For the screen macOS only says yes or no: whether it was ever asked, we remember ourselves.
    if (kind === 'screen') return deps.systemPreferences.getMediaAccessStatus('screen') === 'granted' ? 'granted' : known().asked.screen ? 'denied' : 'ask';
    if (kind === 'downloads') return known().downloads ? 'granted' : known().asked.downloads ? 'denied' : 'ask'; // cannot be looked up without asking
    if (kind === 'clipboard') { const a = deps.clipboardAccess(); return a === 'ask' ? 'ask' : a === 'deny' ? 'denied' : 'granted'; }
    if (kind === 'music') {
      const all = await Promise.all(PLAYERS.map(id => deps.helper('automation', [id], 2000)));
      const states = all.map(r => r?.state);
      return states.includes('granted') ? 'granted' : states.includes('denied') ? 'denied' : 'ask';
    }
    return 'denied';
  }
  const may = async kind => (await state(kind)) === 'granted';

  /** Opens the system's own question. Only after you said "Continue". */
  async function request(kind) {
    if (!mac) return 'granted';
    try {
      if (kind === 'camera' || kind === 'microphone') await deps.systemPreferences.askForMediaAccess(kind);
      else if (kind === 'screen') await deps.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } });
      else if (kind === 'music') { for (const id of PLAYERS) await deps.helper('automation', [id, 'ask'], 120000); } // one after the other: two windows at once confuse
      else if (kind === 'downloads') { await readDir(deps.downloadsDir()); remember({ downloads: true }); }
    } catch { /* refused: the state says so */ }
    remember({ asked: { ...known().asked, [kind]: true } });
    const now = await state(kind);
    if (now === 'granted') for (const fn of heard) fn(kind);
    return now;
  }

  function settle(result) { const was = open; open = null; was?.done(result); }
  /** Shows the island's page and waits for what comes out of it. */
  async function need(kind) {
    const now = await state(kind);
    if (now === 'granted') return true;
    if (open?.kind === kind) return open.promise;
    settle(false);
    const id = ++number; let done;
    const promise = new Promise(resolve => { done = resolve; });
    open = { id, kind, promise, done };
    if (deps.show({ id, kind, state: now }) === false) settle(false); // no island to show it on
    return promise;
  }
  /** Your answer on that page. → the state now */
  async function answer(id, yes) {
    if (!open || open.id !== id) return { state: 'denied' };
    if (!yes) { settle(false); return { state: 'denied' }; }
    const mine = open, now = await request(mine.kind);
    if (open === mine) settle(now === 'granted');
    return { state: now };
  }
  function openSettings(kind) { if (mac && PANES[kind]) deps.shell.openExternal(PANE + PANES[kind]); }

  return {
    state, may, need, answer, request, openSettings,
    /** For the overview in Settings. */
    list: async () => (mac ? Promise.all(KINDS.map(async kind => ({ kind, state: await state(kind) }))) : []),
    restart: () => deps.restart?.(),
    onGranted: fn => { heard.add(fn); return () => heard.delete(fn); }
  };
}

let current = null;
/** Called once by extras-main.cjs, with its way of talking to our pages. */
function setup(electron, { handle, handleBoth, send, readJson, writeJson }) {
  const { app, systemPreferences, shell, desktopCapturer } = electron;
  const { runDarwinHelper, darwinPasteboard } = require('./darwin-helpers.cjs');
  current = createPermissions({
    platform: process.platform, systemPreferences, shell, desktopCapturer, helper: runDarwinHelper,
    clipboardAccess: () => darwinPasteboard()?.access || 'allow',
    downloadsDir: () => app.getPath('downloads'),
    store: { load: () => readJson('mac-permissions.json', {}), save: value => writeJson('mac-permissions.json', value) },
    show: ask => send('permissions:show', ask),
    restart: () => { app.emit('lumadock-restart'); } // tray-main.cjs
  });
  const kindOf = value => { if (!KINDS.includes(value)) throw new Error('unknown permission'); return value; };
  handle('permissions:need', async payload => ({ granted: await current.need(kindOf(payload?.kind)) }));
  handle('permissions:answer', async payload => current.answer(Number(payload?.id), payload?.yes === true));
  handleBoth('permissions:list', async () => ({ items: await current.list() }));
  handleBoth('permissions:request', async payload => ({ state: await current.request(kindOf(payload?.kind)) })); // Settings explains it itself
  handleBoth('permissions:settings', async payload => { current.openSettings(kindOf(payload?.kind)); return {}; });
  handleBoth('permissions:restart', async () => { current.restart(); return {}; });
  return current;
}

module.exports = {
  KINDS, createPermissions, setup,
  may: async kind => (process.platform === 'darwin' ? Boolean(await current?.may(kind)) : true),
  need: async kind => (process.platform === 'darwin' ? Boolean(await current?.need(kind)) : true)
};
