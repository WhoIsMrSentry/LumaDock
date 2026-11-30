'use strict';
// Linux window, XDG autostart, compositor IPC (X11 / Sway / Hyprland / Wayfire), and capture helpers.
// Kept strictly isolated so Windows & macOS window mechanics stay untouched.
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

function guardStdioStreams(streams = [process.stdout, process.stderr]) {
  for (const s of streams) {
    if (!s || typeof s.on !== 'function') continue;
    s.on('error', err => {
      if (err && (err.code === 'EPIPE' || err.code === 'ERR_STREAM_DESTROYED')) return;
      throw err;
    });
  }
}

function detectSessionEnv(env = process.env) {
  const sessionType = String(env.XDG_SESSION_TYPE || (env.WAYLAND_DISPLAY ? 'wayland' : 'x11')).toLowerCase();
  const isWayland = sessionType === 'wayland' || Boolean(env.WAYLAND_DISPLAY);
  const compositor = env.HYPRLAND_INSTANCE_SIGNATURE ? 'hyprland'
    : env.SWAYSOCK ? 'sway'
    : env.WAYFIRE_SOCKET ? 'wayfire'
    : /gnome/i.test(env.XDG_CURRENT_DESKTOP || '') ? 'gnome'
    : /kde|plasma/i.test(env.XDG_CURRENT_DESKTOP || '') ? 'kde'
    : 'other';
  return { sessionType, isWayland, compositor, isAppImage: Boolean(env.APPIMAGE) };
}

function applyLinuxLaunchSwitches(app, env = process.env) {
  if (!app?.commandLine) return;
  app.commandLine.appendSwitch('enable-transparent-visuals');
  const requested = String(env.LUMADOCK_OZONE_PLATFORM || '').trim().toLowerCase();
  if (requested === 'x11' || requested === 'wayland' || requested === 'auto') {
    app.commandLine.appendSwitch('ozone-platform-hint', requested);
  } else {
    app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  }
}

function linuxAutostartPath(env = process.env) {
  const base = env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'autostart', 'lumadock.desktop');
}

function quoteDesktopArg(s) {
  const raw = String(s || '');
  return /[\s"$`\\]/.test(raw) ? `"${raw.replace(/(["\\$`])/g, '\\$1')}"` : raw;
}

function buildAutostartDesktop(execPath, appPath, isPackaged, env = process.env) {
  const cmd = env.APPIMAGE
    ? quoteDesktopArg(env.APPIMAGE)
    : isPackaged
      ? quoteDesktopArg(execPath)
      : `${quoteDesktopArg(execPath)} ${quoteDesktopArg(path.resolve(appPath || '.'))}`;
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=LumaDock',
    'Comment=LumaDock Dynamic Island Assistant',
    `Exec=${cmd}`,
    'Terminal=false',
    'Categories=Utility;Development;',
    'X-GNOME-Autostart-enabled=true'
  ].join('\n') + '\n';
}

function isAutostartEnabled(env = process.env) {
  try { return fs.existsSync(linuxAutostartPath(env)); }
  catch { return false; }
}

function setAutostartEnabled(on, opts = {}, env = process.env) {
  const desktopFile = linuxAutostartPath(env);
  if (on) {
    fs.mkdirSync(path.dirname(desktopFile), { recursive: true });
    fs.writeFileSync(desktopFile, buildAutostartDesktop(opts.execPath, opts.appPath, opts.isPackaged, env), 'utf8');
  } else {
    fs.rmSync(desktopFile, { force: true });
  }
}

function computeAlignedBounds(displayBounds, width, height, prefs = {}) {
  const align = prefs.alignment === 'left' || prefs.alignment === 'right' ? prefs.alignment : 'center';
  const offset = Math.max(0, Math.min(48, Math.round(Number(prefs.topOffset) || 0)));
  const x = align === 'left'
    ? Math.round(displayBounds.x + 16)
    : align === 'right'
      ? Math.round(displayBounds.x + displayBounds.width - width - 16)
      : Math.round(displayBounds.x + (displayBounds.width - width) / 2);
  const y = Math.round(displayBounds.y + offset);
  return { x, y };
}

function execAsync(bin, args, timeout = 1500) {
  return new Promise(resolve => {
    execFile(bin, args, { timeout }, () => resolve());
  });
}

// Wayfire socket IPC helper (4-byte LE JSON length + JSON body)
function wayfireIpc(method, data = {}, socketPath = process.env.WAYFIRE_SOCKET) {
  if (!socketPath) return Promise.resolve(null);
  return new Promise(resolve => {
    const client = net.createConnection(socketPath);
    const body = Buffer.from(JSON.stringify({ method, data }), 'utf8');
    const hdr = Buffer.alloc(4);
    hdr.writeUInt32LE(body.length, 0);
    const timer = setTimeout(() => { try { client.destroy(); } catch {} resolve(null); }, 900);
    let buf = Buffer.alloc(0);
    client.on('connect', () => client.write(Buffer.concat([hdr, body])));
    client.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length >= 4) {
        const len = buf.readUInt32LE(0);
        if (buf.length >= 4 + len) {
          clearTimeout(timer);
          try { resolve(JSON.parse(buf.subarray(4, 4 + len).toString('utf8'))); } catch { resolve(null); }
          client.end();
        }
      }
    });
    client.on('error', () => { clearTimeout(timer); resolve(null); });
  });
}

async function positionLinuxWindow({ win, x, y, pid = process.pid, env = process.env } = {}) {
  if (win && !win.isDestroyed()) {
    try { win.setPosition(x, y, false); } catch {}
  }
  const { compositor } = detectSessionEnv(env);
  if (compositor === 'sway') {
    await execAsync('swaymsg', [`[pid=${pid}] floating enable, sticky enable, move position ${x} ${y}`]);
  } else if (compositor === 'hyprland') {
    await execAsync('hyprctl', ['dispatch', 'movewindowpixel', `exact ${x} ${y},pid:${pid}`]);
  } else if (compositor === 'wayfire') {
    const views = await wayfireIpc('window-rules/list-views', {}, env.WAYFIRE_SOCKET);
    const hit = Array.isArray(views) ? views.find(v => Number(v.pid) === Number(pid) && /LumaDock/i.test(v.title || '')) : null;
    if (hit?.id != null) {
      await wayfireIpc('window-rules/configure-view', { id: hit.id, geometry: { x, y, width: win?.getBounds?.()?.width || 320, height: win?.getBounds?.()?.height || 52 } }, env.WAYFIRE_SOCKET);
    }
  }
}

async function readLinuxFullscreenState(env = process.env) {
  const { isWayland, compositor } = detectSessionEnv(env);
  if (!isWayland) {
    return new Promise(resolve => {
      execFile('xprop', ['-root', '_NET_ACTIVE_WINDOW'], { timeout: 1000 }, (err, out) => {
        const id = !err && /(0x[0-9a-f]+)/i.exec(String(out || ''))?.[1];
        if (!id || id === '0x0') { resolve(false); return; }
        execFile('xprop', ['-id', id, '_NET_WM_STATE'], { timeout: 1000 }, (e2, stOut) => {
          resolve(!e2 && /_NET_WM_STATE_FULLSCREEN/.test(String(stOut || '')));
        });
      });
    });
  }
  if (compositor === 'hyprland') {
    return new Promise(resolve => {
      execFile('hyprctl', ['activewindow', '-j'], { timeout: 1000 }, (err, out) => {
        try { resolve(!err && Boolean(JSON.parse(out)?.fullscreen)); } catch { resolve(false); }
      });
    });
  }
  return false;
}

async function captureLinuxDisplay({ desktopCapturer, nativeImage }, disp) {
  try {
    const sf = Math.max(1, Number(disp.scaleFactor) || 1);
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: Math.round(disp.bounds.width * sf), height: Math.round(disp.bounds.height * sf) }
    });
    const match = sources.find(s => String(s.display_id) === String(disp.id)) || sources[0];
    if (match && !match.thumbnail.isEmpty()) return match.thumbnail;
  } catch {}
  if (process.env.WAYLAND_DISPLAY) {
    const tmp = path.join(os.tmpdir(), `lumadock-grim-${process.pid}-${Date.now()}.png`);
    try {
      await execAsync('grim', [tmp], 4000);
      if (fs.existsSync(tmp)) {
        const img = nativeImage.createFromPath(tmp);
        if (!img.isEmpty()) return img;
      }
    } finally {
      try { fs.rmSync(tmp, { force: true }); } catch {}
    }
  }
  return null;
}

module.exports = {
  guardStdioStreams,
  detectSessionEnv,
  applyLinuxLaunchSwitches,
  linuxAutostartPath,
  buildAutostartDesktop,
  isAutostartEnabled,
  setAutostartEnabled,
  computeAlignedBounds,
  wayfireIpc,
  positionLinuxWindow,
  readLinuxFullscreenState,
  captureLinuxDisplay
};
