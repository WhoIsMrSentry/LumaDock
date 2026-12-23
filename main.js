delete process.env.ELECTRON_RUN_AS_NODE;
const { guardStdioStreams, applyLinuxLaunchSwitches } = require('./src/main/linux-window.cjs');
const { enhanceMacPath } = require('./src/main/darwin-helpers.cjs');
if (process.platform === 'linux') guardStdioStreams();
if (process.platform === 'darwin') enhanceMacPath();
require('./src/main/dev-isolation.cjs'); // LUMADOCK_USER_DATA: a separate userData for dev/screenshot runs
require('./src/main/tray-main.cjs'); // first: tray icon + only one LumaDock at a time
require('./src/main/island-window-main');
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const i18n = require('./src/shared/i18n.cjs');
const { isSafeLink } = require('./src/shared/safe-link.cjs');

require('./src/main/project-mode-main');
require('./src/main/ai-monitor-main.cjs');
require('./src/main/extras-main.cjs');
require('./src/main/settings-app-main.cjs'); // LumaDock Settings: settings as their own app
require('./src/main/updater.cjs').start(); // updates from GitHub releases (electron-updater; old updater on macOS)
require('./src/main/guide-main.cjs'); // the tour for someone who just installed it
require('./src/main/license-main.cjs'); // which extra apps are open (all of them)

if (process.platform === 'win32') app.setAppUserModelId('com.lumadock.assistant');
else if (process.platform === 'linux') applyLinuxLaunchSwitches(app);

const island = require('./src/main/mascot-window.cjs'); // the window the island lives in
const media = require('./src/main/media-watch-main.cjs'); // what plays on this computer
require('./src/main/spotify-main.cjs');
require('./src/main/lyrics-main.cjs');
require('./src/main/website-main.cjs');

// Links in the island open in the browser.
ipcMain.handle('lumadock:open-external', async (_event, url) => {
  const link = String(url || '').trim();
  if (!isSafeLink(link)) return { ok: false };
  await shell.openExternal(link);
  return { ok: true };
});

ipcMain.on('window:close', () => app.quit());

app.whenReady().then(() => {
  i18n.initI18n({ userData: app.getPath('userData') });
  i18n.registerI18nIpc(ipcMain, { BrowserWindow });
  island.start();
  media.start();
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
