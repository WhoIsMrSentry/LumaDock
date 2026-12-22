'use strict';
// Development / screenshot runs that must not touch the real installation:
//   LUMADOCK_USER_DATA=<dir>  → userData (settings, tokens, tray, hook token, single-instance lock) lives there
// Combine with LUMADOCK_HOOK_PORT=<port> and a USERPROFILE/HOME pointing at a temp folder so ~/.claude,
// ~/.codex and the hook port file are not the real ones (scripts/dev/snap.cjs does all of this).
// Must be required before anything reads app.getPath('userData') or takes the single-instance lock.
const path = require('node:path');
const { app, Notification } = require('electron');

const dir = String(process.env.LUMADOCK_USER_DATA || '').trim();
const isolated = Boolean(dir) && path.isAbsolute(dir);
if (isolated) {
  app.setPath('userData', dir);
  app.setPath('sessionData', path.join(dir, 'session'));
}
if (isolated) {
  // Whoever runs this is working on the same desktop: no Windows notifications (every run starts with an empty profile,
  // so it would announce the same things again and again) and no sounds.
  app.commandLine.appendSwitch('disable-notifications');
  app.commandLine.appendSwitch('mute-audio');
  app.commandLine.appendSwitch('use-fake-device-for-media-stream'); // never the real camera or microphone
  // Two test runs at once put their islands in the same place; Windows would count the lower one as covered and stop its drawing.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  Notification.isSupported = () => false;
  Notification.prototype.show = () => {};
}
// Isolated runs leave OS integration alone (Start menu shortcuts, start at login).
app.lumadockIsolated = isolated;

module.exports = { isolated };
