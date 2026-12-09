'use strict';
// Cross-version macOS (Darwin) helpers: Notch geometry & unconstrained panel positioning,
// native Swift/AppKit helper bridge, AppleScript media/volume/ducking, Bluetooth battery,
// GUI PATH normalization, and PID tree resolution.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const NATIVE_ROOT = path.resolve(__dirname, '..', 'native');
const DARWIN_WINDOW_NODE = path.join(NATIVE_ROOT, 'bin', 'darwin-window.node');
const DARWIN_HELPER_BIN = path.join(NATIVE_ROOT, 'bin', 'lumadock-mac-helper');

const execFileText = (bin, args, timeout = 3500) => new Promise(resolve => {
  execFile(bin, args, { timeout, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
    resolve(err ? '' : String(stdout || ''));
  });
});

function resolveBinPath(relBin) {
  if (fs.existsSync(relBin)) return relBin;
  const unpacked = relBin.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`);
  if (unpacked !== relBin && fs.existsSync(unpacked)) return unpacked;
  return '';
}

let cachedWindowAddon;
function loadDarwinWindowAddon() {
  if (cachedWindowAddon !== undefined) return cachedWindowAddon;
  if (process.platform !== 'darwin') {
    cachedWindowAddon = null;
    return null;
  }
  const addonPath = resolveBinPath(DARWIN_WINDOW_NODE);
  if (!addonPath) {
    cachedWindowAddon = null;
    return null;
  }
  try {
    cachedWindowAddon = require(addonPath);
  } catch {
    cachedWindowAddon = null;
  }
  return cachedWindowAddon;
}

function getDarwinHelperBin() {
  if (process.platform !== 'darwin') return '';
  return resolveBinPath(DARWIN_HELPER_BIN);
}

async function runDarwinHelper(cmd, args = [], timeout = 3500) {
  const bin = getDarwinHelperBin();
  if (!bin) return null;
  const out = await execFileText(bin, [cmd, ...args.map(String)], timeout);
  const idx = out.indexOf('{');
  if (idx < 0) return null;
  try { return JSON.parse(out.slice(idx)); } catch { return null; }
}

/**
 * Normalizes PATH when launched from macOS Finder/Dock where Homebrew/local CLI bins are omitted.
 */
function enhanceMacPath(env = process.env) {
  if (process.platform !== 'darwin') return env.PATH || '';
  const home = os.homedir();
  const extra = [
    '/opt/homebrew/bin',
    '/opt/homebrew/sbin',
    '/usr/local/bin',
    path.join(home, '.local', 'bin'),
    '/Applications/Visual Studio Code.app/Contents/Resources/app/bin',
    '/Applications/Cursor.app/Contents/Resources/app/bin'
  ];
  const current = String(env.PATH || '').split(path.delimiter).filter(Boolean);
  const merged = [...new Set([...extra, ...current])];
  env.PATH = merged.join(path.delimiter);
  return env.PATH;
}

/**
 * Pure geometry calculator computing safe notch wrapping insets and ear-wing sizes.
 * If AppKit clamped window.y down below display.bounds.y, insetTop self-adjusts downward
 * so content is never pushed down twice.
 */
function computeNotchLayout({
  platform = 'darwin',
  displayBounds = { x: 0, y: 0, width: 1512, height: 982 },
  workArea = { x: 0, y: 38, width: 1512, height: 944 },
  nativeMetrics = null,
  windowY = 0,
  prefs = {}
} = {}) {
  if (platform !== 'darwin') {
    return {
      hasNotch: false,
      notchWidth: 0,
      notchHeight: 0,
      menuBarHeight: 0,
      attached: false,
      wrapNotch: false,
      insetTop: 0,
      clampedOffset: 0
    };
  }
  const bY = Number(displayBounds?.y || 0);
  const wY = Number(workArea?.y ?? bY);
  const inferredMenuBar = Math.max(0, Math.round(wY - bY));
  const menuBarHeight = Number.isFinite(nativeMetrics?.menuBarHeight)
    ? Math.max(0, Math.round(nativeMetrics.menuBarHeight))
    : inferredMenuBar;

  let notchHeight = 0;
  let notchWidth = 0;
  let hasNotch = false;

  if (nativeMetrics && nativeMetrics.ok) {
    hasNotch = Boolean(nativeMetrics.hasNotch);
    notchHeight = hasNotch ? Math.max(0, Math.round(Number(nativeMetrics.notchHeight) || menuBarHeight)) : 0;
    notchWidth = hasNotch ? Math.max(120, Math.min(340, Math.round(Number(nativeMetrics.notchWidth) || 200))) : 0;
  } else if (inferredMenuBar >= 30) {
    // Non-notched macOS menu bar is ~24-25 DIP; 30+ DIP indicates a physical notch on MacBook Pro/Air
    hasNotch = true;
    notchHeight = inferredMenuBar;
    notchWidth = 200;
  }

  const align = prefs?.alignment === 'left' || prefs?.alignment === 'right' ? prefs.alignment : 'center';
  const topOffset = Math.max(0, Math.round(Number(prefs?.topOffset) || 0));
  const attached = align === 'center' && topOffset === 0;
  const clampedOffset = Math.max(0, Math.round(Number(windowY) - bY));
  const wrapNotch = hasNotch && attached;
  const insetTop = wrapNotch ? Math.max(0, notchHeight - clampedOffset) : 0;

  return {
    hasNotch,
    notchWidth,
    notchHeight,
    menuBarHeight,
    attached,
    wrapNotch,
    insetTop,
    clampedOffset
  };
}

async function getDarwinNotchMetrics(display) {
  if (process.platform !== 'darwin' || !display?.bounds) {
    return { ok: false, hasNotch: false, notchWidth: 0, notchHeight: 0, menuBarHeight: 0 };
  }
  const b = display.bounds;
  const addon = loadDarwinWindowAddon();
  if (addon?.getNotchMetrics) {
    try {
      const m = addon.getNotchMetrics(b.x, b.y, b.width, b.height);
      if (m?.ok) return m;
    } catch {}
  }
  const helperRes = await runDarwinHelper('notch-info', [b.x, b.y, b.width, b.height], 1500);
  if (helperRes?.ok) return helperRes;

  // Lightweight JXA ObjC fallback so dev environments without Xcode still detect exact NSScreen notch
  const jxa = `
ObjC.import('AppKit');
var screens = $.NSScreen.screens;
var out = { ok: false, hasNotch: false, notchWidth: 0, notchHeight: 0, menuBarHeight: 0 };
if (screens.count > 0) {
  var pH = screens.objectAtIndex(0).frame.size.height;
  var tCx = ${Number(b.x) + Number(b.width) * 0.5};
  var tCy = pH - (${Number(b.y) + Number(b.height) * 0.5});
  var scr = screens.objectAtIndex(0);
  for (var i = 0; i < screens.count; i++) {
    var s = screens.objectAtIndex(i), f = s.frame;
    if (tCx >= f.origin.x && tCx <= f.origin.x + f.size.width && tCy >= f.origin.y && tCy <= f.origin.y + f.size.height) {
      scr = s; break;
    }
  }
  var sf = scr.frame, vf = scr.visibleFrame;
  var menuH = Math.max(0, (sf.origin.y + sf.size.height) - (vf.origin.y + vf.size.height));
  var topInset = 0, notchW = 0;
  if (typeof scr.safeAreaInsets === 'function') {
    var ins = scr.safeAreaInsets();
    topInset = ins.top || 0;
  } else if (scr.safeAreaInsets) {
    topInset = scr.safeAreaInsets.top || 0;
  }
  try {
    var l = scr.auxiliaryTopLeftArea, r = scr.auxiliaryTopRightArea;
    if (l && r && l.size && r.size && l.size.width > 0 && r.size.width > 0) {
      notchW = Math.max(0, sf.size.width - l.size.width - r.size.width);
    }
  } catch (e) {}
  var hasNotch = (topInset > 0.5 && notchW > 10) || topInset >= 30;
  if (hasNotch && notchW < 10) notchW = 200;
  out = { ok: true, hasNotch: hasNotch, notchWidth: Math.round(notchW), notchHeight: Math.round(hasNotch ? topInset : 0), menuBarHeight: Math.round(menuH) };
}
JSON.stringify(out);
`;
  const raw = await execFileText('osascript', ['-l', 'JavaScript', '-e', jxa], 2000);
  try {
    const parsed = JSON.parse(raw.trim());
    if (parsed?.ok) return parsed;
  } catch {}
  const menuBarHeight = Math.max(0, Math.round((display.workArea?.y ?? b.y) - b.y));
  const hasNotch = menuBarHeight >= 30;
  return { ok: false, hasNotch, notchWidth: hasNotch ? 200 : 0, notchHeight: hasNotch ? menuBarHeight : 0, menuBarHeight };
}

function computeMenuClearance(nativeMetrics, desiredWing = 196, minWing = 92) {
  if (!nativeMetrics || !nativeMetrics.ok || !nativeMetrics.hasNotch) {
    return { availLeft: null, availRight: null, maxWing: desiredWing };
  }
  const rawLeft = Number(nativeMetrics.availLeftWidth ?? nativeMetrics.leftWingWidth);
  const rawRight = Number(nativeMetrics.availRightWidth ?? nativeMetrics.rightWingWidth);
  const availLeft = Number.isFinite(rawLeft) && rawLeft > 0 ? Math.round(rawLeft) : null;
  const availRight = Number.isFinite(rawRight) && rawRight > 0 ? Math.round(rawRight) : null;
  let bound = desiredWing;
  if (availRight != null) bound = Math.min(bound, Math.max(minWing, availRight - 6));
  if (availLeft != null) bound = Math.min(bound, Math.max(minWing, availLeft - 6));
  return { availLeft, availRight, maxWing: Math.max(minWing, Math.round(bound)) };
}

function positionDarwinWindow({ win, x, y, width, height, level = 'notch' }) {
  if (!win || win.isDestroyed() || process.platform !== 'darwin') return { ok: false };
  const addon = loadDarwinWindowAddon();
  if (addon?.configureWindow) {
    try {
      const res = addon.configureWindow(win.getNativeWindowHandle(), x, y, width, height, level);
      if (res?.ok) return res;
    } catch {}
  }
  try {
    win.setAlwaysOnTop(true, level === 'screen-saver' ? 'screen-saver' : 'main-menu', 4);
    win.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }, false);
    const b = win.getBounds();
    return { ok: true, x: b.x, y: b.y, width: b.width, height: b.height };
  } catch {
    return { ok: false };
  }
}

function setDarwinHitRegions(win, rects) {
  if (!win || win.isDestroyed() || process.platform !== 'darwin') return false;
  const addon = loadDarwinWindowAddon();
  if (!addon?.setHitRegions) return false;
  try {
    return Boolean(addon.setHitRegions(win.getNativeWindowHandle(), Array.isArray(rects) ? rects : []));
  } catch {
    return false;
  }
}

function triggerDarwinHaptic(pattern = 'alignment') {
  if (process.platform !== 'darwin') return false;
  const addon = loadDarwinWindowAddon();
  if (!addon?.triggerHaptic) return false;
  try {
    return Boolean(addon.triggerHaptic(String(pattern || 'alignment')));
  } catch {
    return false;
  }
}

function parseAppleScriptMediaOutput(raw) {
  const s = String(raw || '').trim();
  if (!s) return { active: false, is_playing: false };
  const parts = s.split('\t');
  if (parts.length < 5) return { active: false, is_playing: false };
  const [appName, stateRaw, title, artist, album, posSecRaw, durSecRaw] = parts;
  const normState = String(stateRaw || '').toLowerCase();
  const isPlaying = normState === 'playing';
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return { active: false, is_playing: false };
  const posNum = Number(String(posSecRaw || '0').replace(',', '.'));
  const durNum = Number(String(durSecRaw || '0').replace(',', '.'));
  // Spotify AppleScript duration is often ms whereas player position is seconds; Music uses seconds for both
  const isSpotify = /spotify/i.test(appName);
  const position = Number.isFinite(posNum) ? Math.max(0, Math.round(posNum * 1000)) : 0;
  const duration = Number.isFinite(durNum)
    ? Math.max(0, Math.round(isSpotify && durNum > 5000 ? durNum : durNum * 1000))
    : 0;
  return {
    active: true,
    is_playing: isPlaying,
    title: cleanTitle,
    artist: String(artist || '').trim(),
    album: String(album || '').trim(),
    position,
    duration,
    app: appName.trim()
  };
}

async function readDarwinMedia() {
  if (process.platform !== 'darwin') return { active: false, is_playing: false };
  const script = `
if application "Spotify" is running then
  tell application "Spotify"
    set st to player state as string
    if st is "playing" or st is "paused" then
      set tr to current track
      return "Spotify" & tab & st & tab & (name of tr) & tab & (artist of tr) & tab & (album of tr) & tab & (player position as string) & tab & ((duration of tr) as string)
    end if
  end tell
end if
if application "Music" is running then
  tell application "Music"
    set st to player state as string
    if st is "playing" or st is "paused" then
      set tr to current track
      return "Music" & tab & st & tab & (name of tr) & tab & (artist of tr) & tab & (album of tr) & tab & (player position as string) & tab & ((duration of tr) as string)
    end if
  end tell
end if
return ""
`;
  const out = await execFileText('osascript', ['-e', script], 1600);
  const direct = parseAppleScriptMediaOutput(out);
  if (direct.active && direct.is_playing) return direct;

  // System-wide NowPlaying fallback (Safari, Chrome, Arc, Podcasts, VLC, etc.) via MediaRemote bridge
  const np = await runDarwinHelper('media-nowplaying', [], 900);
  if (np?.active && np.title && (np.is_playing || !direct.active)) {
    return {
      active: true,
      is_playing: Boolean(np.is_playing),
      title: String(np.title || '').trim(),
      artist: String(np.artist || '').trim(),
      album: String(np.album || '').trim(),
      position: Math.max(0, Number(np.position) || 0),
      duration: Math.max(0, Number(np.duration) || 0),
      app: String(np.app || 'NowPlaying')
    };
  }
  return direct;
}

async function sendDarwinMediaCommand(cmd) {
  if (process.platform !== 'darwin') return false;
  const parts = String(cmd || '').trim().split(/\s+/);
  const op = parts[0];
  let appOp = '';
  if (op === 'play') appOp = 'play';
  else if (op === 'pause') appOp = 'pause';
  else if (op === 'playpause' || op === 'toggle') appOp = 'playpause';
  else if (op === 'next') appOp = 'next track';
  else if (op === 'previous' || op === 'prev') appOp = 'previous track';
  else if (op === 'seek' && Number.isFinite(Number(parts[1]))) {
    const sec = Math.max(0, Number(parts[1]) / 1000).toFixed(2);
    const seekScript = `
if application "Spotify" is running then
  tell application "Spotify" to set player position to ${sec}
  return "ok"
else if application "Music" is running then
  tell application "Music" to set player position to ${sec}
  return "ok"
end if
return ""`;
    const r = await execFileText('osascript', ['-e', seekScript], 1600);
    return r.trim() === 'ok';
  }
  if (!appOp) return false;
  const script = `
if application "Spotify" is running then
  tell application "Spotify" to ${appOp}
  return "ok"
else if application "Music" is running then
  tell application "Music" to ${appOp}
  return "ok"
end if
return ""`;
  const directRes = await execFileText('osascript', ['-e', script], 1600);
  if (directRes.trim() === 'ok') return true;
  const mrRes = await runDarwinHelper('media-command', [op], 1000);
  return Boolean(mrRes?.ok);
}

function parseMacVolumeOutput(raw) {
  const s = String(raw || '');
  const volMatch = /output volume:(\d+)/i.exec(s);
  const muteMatch = /output muted:(true|false)/i.exec(s);
  const inMatch = /input volume:(\d+)/i.exec(s);
  if (!volMatch) return null;
  return {
    level: Math.max(0, Math.min(100, Number(volMatch[1]))),
    muted: muteMatch ? muteMatch[1].toLowerCase() === 'true' : false,
    inputLevel: inMatch ? Math.max(0, Math.min(100, Number(inMatch[1]))) : null
  };
}

async function getDarwinVolume() {
  if (process.platform !== 'darwin') return null;
  const out = await execFileText('osascript', ['-e', 'get volume settings'], 1500);
  return parseMacVolumeOutput(out);
}

async function applyDarwinVolumeCommand(cmd) {
  if (process.platform !== 'darwin') return false;
  const s = String(cmd || '').trim();
  const [op, rawArg] = s.split(/\s+/);
  if (op === 'set' && /^\d+$/.test(rawArg || '')) {
    const v = Math.max(0, Math.min(100, Number(rawArg)));
    await execFileText('osascript', ['-e', `set volume output volume ${v}`], 1500);
    return true;
  }
  if (op === 'step' && /^-?\d+$/.test(rawArg || '')) {
    const cur = await getDarwinVolume();
    const next = Math.max(0, Math.min(100, (cur?.level ?? 50) + Number(rawArg)));
    await execFileText('osascript', ['-e', `set volume output volume ${next}`], 1500);
    return true;
  }
  if (op === 'mute') {
    const cur = await getDarwinVolume();
    const nextMuted = !(cur?.muted);
    await execFileText('osascript', ['-e', `set volume output muted ${nextMuted ? 'true' : 'false'}`], 1500);
    return true;
  }
  return false;
}

let savedMicVolume = 80;
async function setDarwinMicMute(muted) {
  if (process.platform !== 'darwin') return false;
  const cur = await getDarwinVolume();
  if (muted) {
    if (Number.isFinite(cur?.inputLevel) && cur.inputLevel > 0) savedMicVolume = cur.inputLevel;
    await execFileText('osascript', ['-e', 'set volume input volume 0'], 1500);
  } else {
    await execFileText('osascript', ['-e', `set volume input volume ${Math.max(20, Math.min(100, savedMicVolume || 80))}`], 1500);
  }
  return true;
}

async function listDarwinAudioMixer() {
  const devRes = await runDarwinHelper('audio-devices', [], 2000);
  const devices = Array.isArray(devRes?.devices) ? devRes.devices : [];
  const activeDeviceId = devRes?.activeDeviceId || '';
  const sessions = [];
  // Expose Spotify & Apple Music live app volume sliders via AppleScript
  const playerVol = await execFileText('osascript', ['-e', `
set lines to ""
if application "Spotify" is running then
  tell application "Spotify" to set lines to lines & "Spotify" & tab & (sound volume as string) & linefeed
end if
if application "Music" is running then
  tell application "Music" to set lines to lines & "Music" & tab & (sound volume as string) & linefeed
end if
return lines
`], 1500);
  for (const row of playerVol.split(/\r?\n/)) {
    const [name, volRaw] = row.split('\t');
    const vol = Number(volRaw);
    if (name && Number.isFinite(vol)) {
      const pseudoPid = /spotify/i.test(name) ? 900001 : 900002;
      sessions.push({ pid: pseudoPid, process: name.toLowerCase(), name, volume: Math.max(0, Math.min(100, Math.round(vol))), muted: vol === 0 });
    }
  }
  return { ok: true, activeDeviceId, devices, sessions, macPartialMixer: true };
}

async function controlDarwinAudioApp(action, target, value) {
  const targetStr = String(target || '').toLowerCase();
  const appName = (targetStr === '900001' || targetStr.includes('spotify'))
    ? 'Spotify'
    : (targetStr === '900002' || targetStr.includes('music'))
      ? 'Music'
      : '';
  if (!appName) return { ok: false, unsupported: true };
  if (action === 'set-app') {
    const vol = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
    await execFileText('osascript', ['-e', `if application "${appName}" is running then tell application "${appName}" to set sound volume to ${vol}`], 1500);
  } else if (action === 'mute-app') {
    const vol = String(value) === '1' ? 0 : 75;
    await execFileText('osascript', ['-e', `if application "${appName}" is running then tell application "${appName}" to set sound volume to ${vol}`], 1500);
  }
  return listDarwinAudioMixer();
}

async function setDarwinAudioDevice(id) {
  const res = await runDarwinHelper('audio-set-device', [String(id || '')], 2000);
  if (res?.ok) return listDarwinAudioMixer();
  return { ok: false, unsupported: true };
}

function parseSystemProfilerBluetooth(jsonText) {
  let parsed;
  try { parsed = JSON.parse(String(jsonText || '{}')); } catch { return []; }
  const blocks = Array.isArray(parsed?.SPBluetoothDataType) ? parsed.SPBluetoothDataType : [];
  const devices = [];
  const seen = new Set();
  const addEntry = (name, battRaw) => {
    const cleanName = String(name || '').trim();
    const numMatch = /(\d{1,3})/.exec(String(battRaw ?? ''));
    if (!cleanName || !numMatch) return;
    const battery = Math.max(0, Math.min(100, Number(numMatch[1])));
    const k = cleanName.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      devices.push({ name: cleanName, battery });
    }
  };
  for (const blk of blocks) {
    const lists = [...(Array.isArray(blk?.device_connected) ? blk.device_connected : []),
      ...(Array.isArray(blk?.devices_list) ? blk.devices_list : [])];
    for (const entry of lists) {
      if (!entry || typeof entry !== 'object') continue;
      for (const [devName, info] of Object.entries(entry)) {
        if (!info || typeof info !== 'object') continue;
        const batt = info.device_batteryLevelMain ?? info.device_batteryLevelLeft ?? info.device_batteryLevelRight ?? info.device_batteryPercent;
        if (batt !== undefined) addEntry(devName, batt);
      }
    }
  }
  return devices.slice(0, 12);
}

async function readDarwinBluetooth() {
  if (process.platform !== 'darwin') return [];
  const json = await execFileText('system_profiler', ['SPBluetoothDataType', '-json'], 4500);
  return parseSystemProfilerBluetooth(json);
}

async function readDarwinTelemetrySnapshot() {
  const [helperFg, helperPriv] = await Promise.all([
    runDarwinHelper('foreground', [], 1500),
    runDarwinHelper('privacy', [], 1500)
  ]);
  if (helperFg?.ok) {
    return {
      fg: { hwnd: helperFg.hwnd, pid: helperFg.pid, process: helperFg.process, title: helperFg.title },
      fullscreen: Boolean(helperFg.fullscreen),
      privacy: helperPriv?.ok ? { mic: Boolean(helperPriv.mic), cam: Boolean(helperPriv.cam) } : { mic: false, cam: false }
    };
  }
  const proc = (await execFileText('osascript', ['-e', 'tell application "System Events" to get name of first application process whose frontmost is true'], 1200)).trim();
  return {
    fg: proc ? { hwnd: '', pid: 0, process: proc, title: proc } : null,
    fullscreen: false,
    privacy: { mic: false, cam: false }
  };
}

function parsePsParentTree(psText, pid) {
  const rows = new Map();
  for (const line of String(psText || '').split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!m) continue;
    rows.set(Number(m[1]), { ppid: Number(m[2]), comm: m[3].trim() });
  }
  const GUI_HOSTS = /(Terminal|iTerm2|iTerm|Visual Studio Code|Code|Cursor|Warp|WezTerm|alacritty|kitty|Ghostty|Windsurf|Zed|Hyper)/i;
  let cur = Number(pid);
  let matchedGui = null;
  for (let i = 0; i < 16 && cur > 1; i++) {
    const row = rows.get(cur);
    if (!row) break;
    if (GUI_HOSTS.test(row.comm)) matchedGui = cur;
    if (row.ppid <= 1) return matchedGui || cur;
    cur = row.ppid;
  }
  return matchedGui || (rows.has(Number(pid)) ? Number(pid) : null);
}

async function darwinFindWindowPid(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0 || process.platform !== 'darwin') return null;
  const out = await execFileText('ps', ['-axo', 'pid=,ppid=,comm='], 2000);
  return parsePsParentTree(out, pid);
}

async function darwinFocusPid(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0 || process.platform !== 'darwin') return false;
  const res = await runDarwinHelper('focus-pid', [pid], 2000);
  if (res?.ok) return true;
  const ok = await execFileText('osascript', ['-e', `tell application "System Events" to set frontmost of (first process whose unix id is ${Number(pid)}) to true`], 2000);
  return ok !== '';
}

async function darwinWindowAt(point) {
  const res = await runDarwinHelper('window-at', [Math.round(point.x), Math.round(point.y), process.pid], 1800);
  if (!res?.ok) return null;
  return {
    process: String(res.process || '').toLowerCase(),
    title: String(res.title || ''),
    rect: {
      x: Number(res.x) || 0,
      y: Number(res.y) || 0,
      width: Number(res.width) || 400,
      height: Number(res.height) || 300
    }
  };
}

async function darwinCaptureRect(area, outFile) {
  const helperRes = await runDarwinHelper('capture-rect', [
    Math.round(area.x),
    Math.round(area.y),
    Math.max(1, Math.round(area.width)),
    Math.max(1, Math.round(area.height)),
    outFile
  ], 5000);
  if (helperRes?.ok && fs.existsSync(outFile)) return true;
  await execFileText('/usr/sbin/screencapture', [
    '-x', '-R', `${Math.round(area.x)},${Math.round(area.y)},${Math.max(1, Math.round(area.width))},${Math.max(1, Math.round(area.height))}`, outFile
  ], 5000);
  return fs.existsSync(outFile);
}

async function listDarwinWindows() {
  const res = await runDarwinHelper('window-list', [process.pid], 2000);
  return res?.ok ? { ok: true, windows: res.windows || [], macBasicWindows: true } : { ok: true, windows: [], unsupported: true };
}

async function readDarwinBrightness() {
  const res = await runDarwinHelper('brightness-get', [], 2000);
  return res?.ok ? res : { ok: true, monitors: [], unsupported: true };
}

async function setDarwinBrightness(id, val) {
  const clamped = Math.max(5, Math.min(100, Math.round(Number(val) || 70)));
  const res = await runDarwinHelper('brightness-set', [id || 'all', clamped], 2000);
  return res?.ok ? { ok: true, id, value: clamped } : { ok: false, unsupported: true };
}

async function runDarwinOcr(filePath, lang = '') {
  const res = await runDarwinHelper('ocr', [filePath, lang || ''], 8000);
  if (res?.ok) return res;
  const swiftCode = `
import Foundation
import Vision
import ImageIO
guard CommandLine.arguments.count > 1 else { exit(1) }
let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
      let cgImg = CGImageSourceCreateImageAtIndex(src, 0, nil) else { exit(1) }
let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.usesLanguageCorrection = true
let handler = VNImageRequestHandler(cgImage: cgImg, options: [:])
try handler.perform([req])
let lines = (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }
for line in lines { print(line) }
`;
  const out = await execFileText('swift', ['-e', swiftCode, filePath], 12000);
  const lines = out.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (lines.length || out !== '') return { ok: true, text: lines.join('\n'), lines, lang: 'vision' };
  return { ok: false, error: 'macOS Vision OCR unavailable.' };
}

module.exports = {
  enhanceMacPath,
  loadDarwinWindowAddon,
  getDarwinHelperBin,
  computeNotchLayout,
  computeMenuClearance,
  getDarwinNotchMetrics,
  positionDarwinWindow,
  setDarwinHitRegions,
  triggerDarwinHaptic,
  parseAppleScriptMediaOutput,
  readDarwinMedia,
  sendDarwinMediaCommand,
  parseMacVolumeOutput,
  getDarwinVolume,
  applyDarwinVolumeCommand,
  setDarwinMicMute,
  listDarwinAudioMixer,
  controlDarwinAudioApp,
  setDarwinAudioDevice,
  parseSystemProfilerBluetooth,
  readDarwinBluetooth,
  readDarwinTelemetrySnapshot,
  parsePsParentTree,
  darwinFindWindowPid,
  darwinFocusPid,
  darwinWindowAt,
  darwinCaptureRect,
  listDarwinWindows,
  readDarwinBrightness,
  setDarwinBrightness,
  runDarwinOcr
};
