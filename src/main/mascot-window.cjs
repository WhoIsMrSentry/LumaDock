'use strict';
// The window the island lives in: where it stands, when it hides, when it catches the mouse, and how it says goodbye.
const path = require('node:path');
const { app, BrowserWindow, ipcMain, screen, powerMonitor } = require('electron');
const { computeAlignedBounds, positionLinuxWindow } = require('./linux-window.cjs');
const {
  computeNotchLayout, computeMenuClearance, getDarwinNotchMetrics, positionDarwinWindow, setDarwinHitRegions, triggerDarwinHaptic
} = require('./darwin-helpers.cjs');
const { readJson, writeJson } = require('./json-store.cjs');

const ROOT = path.join(__dirname, '..', '..');
const PANEL_WIDTH = 860; // wide and low, like NotchNook
const PANEL_HEIGHT = 380; // fits 310px expanded drawer + macOS notch top safe band
const MAC = process.platform === 'darwin', LINUX = process.platform === 'linux';

let win = null;
const alive = () => Boolean(win) && !win.isDestroyed();

/** Sends something to the island's page; nothing happens while there is no island. */
function toIsland(channel, data) {
  if (!alive()) return;
  try { win.webContents.send(channel, data); } catch {}
}


// ---------- preferences ----------

const PREFS_FILE = () => path.join(app.getPath('userData'), 'window-prefs.json');

const cleanPrefs = p => ({
  fullscreenHide: Boolean(p.fullscreenHide),
  fullscreenQuiet: p.fullscreenQuiet !== false,
  menuBarFit: p.menuBarFit !== false,
  haptics: p.haptics !== false,
  displayIndex: Number.isInteger(p.displayIndex) ? p.displayIndex : -1,
  alignment: p.alignment === 'left' || p.alignment === 'right' ? p.alignment : 'center',
  topOffset: Math.max(0, Math.min(48, Math.round(Number(p.topOffset) || 0))),
  focusDnd: p.focusDnd !== false,
  headphones: p.headphones !== false
});
let prefs = cleanPrefs({});


// ---------- shown or hidden ----------

let fullscreenActive = false; // a game or a film fills the screen
let captureHides = false; // a screenshot is being taken: stay away until it is done
let userHiddenUntil = 0;
let hideTimer = null;
const hiddenByFullscreen = () => prefs.fullscreenHide && fullscreenActive;

function ensureVisible(reason = '') {
  if (!alive() || app.isQuitting || captureHides || userHiddenUntil > Date.now() || hiddenByFullscreen()) return;
  try {
    if ((LINUX || MAC) && reason.startsWith('blur') && win.isVisible() && !win.isMinimized()) return;
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.showInactive();
    if (!MAC) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.moveTop();
    }
    place();
  } catch {}
}
const ensureSoon = (reason, ms) => setTimeout(() => ensureVisible(reason), ms);

app.lumadockIslandSide = () => prefs.alignment; // where the small island is in its window (buddy-main.cjs)

app.lumadockEnsureVisible = reason => {
  clearTimeout(hideTimer);
  hideTimer = null;
  userHiddenUntil = 0;
  ensureVisible(reason);
};

app.lumadockHideTemporarily = (ms = 8000) => {
  const length = Math.max(1500, Math.min(60000, Number(ms) || 8000));
  clearTimeout(hideTimer);
  if (!alive()) return;
  if (userHiddenUntil > Date.now()) { // asked again while hidden: come back
    userHiddenUntil = 0;
    ensureVisible('hide-toggle-restore');
    return;
  }
  userHiddenUntil = Date.now() + length;
  try { win.hide(); } catch {}
  hideTimer = setTimeout(() => {
    userHiddenUntil = 0;
    hideTimer = null;
    ensureVisible('hide-temp-expire');
  }, length);
  hideTimer.unref?.();
};

app.lumadockFocusDnd = false;
app.on('lumadock-focus-dnd', on => { app.lumadockFocusDnd = Boolean(on); });

app.on('lumadock-temp-hide', hide => {
  captureHides = Boolean(hide);
  if (!alive()) return;
  if (captureHides) { try { win.hide(); } catch {} } else ensureVisible('temp-hide-restore');
});

app.on('lumadock-fullscreen', active => {
  fullscreenActive = Boolean(active);
  if (!alive()) return;
  if (hiddenByFullscreen()) {
    if (win.isVisible()) win.hide();
  } else if (!win.isVisible() && !app.isQuitting) {
    win.showInactive();
  }
});


// ---------- place on the screen ----------

function targetDisplay() {
  return (prefs.displayIndex >= 0 && screen.getAllDisplays()[prefs.displayIndex]) || screen.getPrimaryDisplay();
}

const notchMetrics = new Map();

async function refreshNotch(display = targetDisplay()) {
  if (!display || !MAC) return computeNotchLayout({ platform: process.platform, prefs });
  const key = `${display.id}:${display.bounds.width}x${display.bounds.height}`;
  const cached = notchMetrics.get(key);
  let nativeMetrics = cached && Date.now() - cached.at < 8000 ? cached.data : null;
  if (!nativeMetrics) {
    nativeMetrics = await getDarwinNotchMetrics(display).catch(() => null);
    if (nativeMetrics?.ok) notchMetrics.set(key, { at: Date.now(), data: nativeMetrics });
  }
  const clearance = computeMenuClearance(nativeMetrics);
  const layout = {
    ...computeNotchLayout({
      platform: 'darwin',
      displayBounds: display.bounds,
      workArea: display.workArea,
      nativeMetrics,
      windowY: alive() ? win.getBounds().y : display.bounds.y,
      prefs
    }),
    availLeft: clearance.availLeft,
    availRight: clearance.availRight,
    menuBarFit: prefs.menuBarFit !== false
  };
  toIsland('island:notch-info', layout);
  return layout;
}

function place() {
  if (!alive()) return;
  const display = targetDisplay();
  const { x, y } = computeAlignedBounds(display.bounds, PANEL_WIDTH, PANEL_HEIGHT, prefs);
  if (LINUX) {
    positionLinuxWindow({ win, x, y }).catch(() => {});
  } else if (MAC) {
    positionDarwinWindow({ win, x, y, width: PANEL_WIDTH, height: PANEL_HEIGHT, level: 'notch' });
    refreshNotch(display).catch(() => {});
  } else {
    win.setPosition(x, y, false);
  }
}


// ---------- the mouse ----------

let interactive = false; // the window catches clicks right now
let macRegions = false; // macOS lets only the island's own shape catch clicks
let lastShape = '';
// Safety net: the island repeats its choice at least once a second. If it goes quiet while the window
// still catches the mouse (a frozen or throttled page), let go after 2 s, so clicks reach the apps below.
let heardAt = 0;
let lastPoint = '', lastPointAt = 0;

function setInteractive(on) {
  const next = Boolean(on);
  if (!alive() || next === interactive) return;
  interactive = next;
  if (MAC && macRegions) return;
  win.setIgnoreMouseEvents(!next, { forward: true });
}

function sendPointer() {
  if (!alive() || !win.isVisible()) return;
  if (interactive && Date.now() - heardAt > 2000) setInteractive(false);
  const cursor = screen.getCursorScreenPoint(), b = win.getBounds();
  // Only tell the island when the mouse moved (or the island moved): this runs 50 times a second,
  // and sending the same point over and over kept the PC busy for nothing. A refresh every second stays.
  const key = `${cursor.x},${cursor.y},${b.x},${b.y}`, now = Date.now();
  if (key === lastPoint && now - lastPointAt < 1000) return;
  lastPoint = key;
  lastPointAt = now;
  const x = cursor.x - b.x, y = cursor.y - b.y;
  win.webContents.send('companion:pointer', { x, y, insideWindow: x >= 0 && x < b.width && y >= 0 && y < b.height });
}

function setShape(rects) {
  if ((!LINUX && !MAC) || !alive() || !Array.isArray(rects)) return;
  const clean = rects.map(r => ({
    x: Math.max(0, Math.round(Number(r?.x) || 0)),
    y: Math.max(0, Math.round(Number(r?.y) || 0)),
    width: Math.max(1, Math.min(PANEL_WIDTH, Math.round(Number(r?.width) || 0))),
    height: Math.max(1, Math.min(PANEL_HEIGHT, Math.round(Number(r?.height) || 0)))
  }));
  if (!clean.length) return;
  const key = clean.map(r => `${r.x},${r.y},${r.width},${r.height}`).join('|');
  if (key === lastShape) return;
  lastShape = key;
  if (MAC) { macRegions = setDarwinHitRegions(win, clean); return; }
  try { win.setShape(clean); } catch {}
}


// ---------- the window itself ----------

function create() {
  win = new BrowserWindow({
    icon: path.join(ROOT, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon-512.png'), // Robo under the island (Alt+Tab, Task Manager)
    width: PANEL_WIDTH,
    height: PANEL_HEIGHT,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true, // text fields in the island need the keyboard
    hasShadow: false,
    show: false,
    ...(MAC ? { type: 'panel', enableLargerThanScreen: true, roundedCorners: false } : {}),
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  });

  if (!MAC) win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // Clicks beside the island go to the apps below from the start. (The whole invisible window caught them until
  // the mouse had been on the island once.) macOS manages its own regions, see macRegions.
  interactive = false;
  if (!MAC) win.setIgnoreMouseEvents(true, { forward: true });

  place();
  win.loadFile(path.join(ROOT, 'mascot.html'));

  // Always normal size: Chromium remembers a zoom level per page, and a zoomed island looks broken.
  // (Ctrl + scroll or Ctrl + plus can't zoom it either.)
  win.webContents.on('did-finish-load', () => {
    win.webContents.setZoomFactor(1);
    win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
    if (MAC) refreshNotch().catch(() => {});
  });
  win.webContents.on('zoom-changed', () => win.webContents.setZoomFactor(1));

  win.once('ready-to-show', () => {
    win.showInactive();
    if (MAC) { place(); return; }
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
  });

  win.on('blur', () => { ensureSoon('blur-300', 300); ensureSoon('blur-1200', 1200); });
  win.on('hide', () => { if (!captureHides && !hiddenByFullscreen() && !app.isQuitting) ensureSoon('unexpected-hide', 180); });
  win.on('minimize', () => ensureSoon('minimize', 120));
  win.on('closed', () => { win = null; });
}


// ---------- what the island asks for ----------

ipcMain.on('island:set-interactive', (_event, on) => { heardAt = Date.now(); setInteractive(on); });
// The keyboard: handed to the island when you ask for it, and back to the app you came from when it closes.
ipcMain.on('island:focus', () => { if (alive()) { win.show(); win.focus(); } });
ipcMain.on('island:let-go', () => {
  if (!alive() || !win.isFocused()) return;
  // blur() gives it to the window right below. Below everything that is "always on top" that is the app you came from;
  // from up there it would be the taskbar.
  if (process.platform === 'win32') win.setAlwaysOnTop(false);
  win.blur();
  if (process.platform === 'win32') win.setAlwaysOnTop(true, 'screen-saver');
});
ipcMain.on('island:set-shape', (_event, rects) => setShape(rects));
ipcMain.handle('island:get-notch-info', () => refreshNotch());
ipcMain.on('island:haptic', (_event, pattern) => { if (prefs.haptics) triggerDarwinHaptic(pattern); });
ipcMain.on('island:hide-temp', (_event, ms) => app.lumadockHideTemporarily(ms));

ipcMain.handle('island:displays', () => {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    index: i,
    id: d.id,
    primary: d.id === primary,
    width: d.bounds.width,
    height: d.bounds.height,
    label: `${d.label || `Display ${i + 1}`} (${d.bounds.width}×${d.bounds.height})`
  }));
});

ipcMain.on('island:window-prefs', (_event, next) => {
  if (!next || typeof next !== 'object') return;
  prefs = cleanPrefs(next);
  try { writeJson(PREFS_FILE(), prefs); } catch {}
  app.emit('lumadock-window-prefs', prefs);
  place();
  if (!prefs.fullscreenHide && userHiddenUntil <= Date.now() && alive() && !win.isVisible() && !app.isQuitting) win.showInactive();
});


// ---------- start and goodbye ----------

let timers = [];

/** Once the app is ready: opens the island and keeps it in its place. */
function start() {
  const saved = readJson(PREFS_FILE());
  if (saved && typeof saved === 'object') prefs = cleanPrefs(saved);
  create();

  screen.on('display-metrics-changed', () => ensureSoon('display', 200));
  screen.on('display-added', () => ensureSoon('display-added', 200));
  screen.on('display-removed', () => ensureSoon('display-removed', 200));
  powerMonitor?.on?.('resume', () => ensureSoon('resume', 500));
  powerMonitor?.on?.('unlock-screen', () => ensureSoon('unlock', 500));

  timers.push(setInterval(sendPointer, 20));
  timers.push(setInterval(() => {
    if (!alive() || app.isQuitting) return;
    if (!win.isVisible() || win.isMinimized() || (!win.isAlwaysOnTop() && !MAC)) ensureVisible('watchdog');
  }, 2500));
  if (MAC) timers.push(setInterval(() => { if (!app.isQuitting && alive() && win.isVisible()) refreshNotch().catch(() => {}); }, 12000));
}

app.on('activate', () => { if (!win) create(); });

// Goodbye: before closing, LumaDock plays the farewell animation and the island
// closes smoothly (lumadock-fun.js), then the app exits.
let goodbyeShown = false;
app.on('before-quit', event => {
  app.isQuitting = true;
  if (goodbyeShown || !alive() || !win.isVisible()) return;
  goodbyeShown = true;
  event.preventDefault();
  win.webContents.send('lumadock:goodbye');
  setTimeout(() => app.quit(), 1700);
});
app.on('before-quit', () => { for (const timer of timers) clearInterval(timer); timers = []; });

module.exports = { start, toIsland, prefs: () => prefs, window: () => (alive() ? win : null) };
