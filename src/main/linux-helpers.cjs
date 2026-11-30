'use strict';
// Linux system adapters across Debian/Ubuntu, Arch, Fedora and generic FHS/Wayland/X11 desktops.
// Uses standard CLI/procfs/sysfs interfaces with zero native addons and shallow fallbacks.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');

const binCache = new Map();

function execText(bin, args = [], timeout = 3500) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        err.stderrText = String(stderr || '');
        reject(err);
        return;
      }
      resolve(String(stdout || ''));
    });
  });
}

async function execOptional(bin, args = [], timeout = 3000) {
  try { return await execText(bin, args, timeout); } catch { return ''; }
}

async function hasBin(bin) {
  if (binCache.has(bin)) return binCache.get(bin);
  const res = await execOptional('which', [bin], 1200);
  const ok = Boolean(res.trim());
  binCache.set(bin, ok);
  return ok;
}

const clampPct = n => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

// ---------- 1. Network bytes via /proc/net/dev (zero-spawn) ----------
function parseProcNetDev(raw) {
  let rx = 0, tx = 0;
  for (const line of String(raw || '').split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const iface = line.slice(0, colon).trim();
    if (!iface || iface === 'lo') continue;
    const cols = line.slice(colon + 1).trim().split(/\s+/);
    if (cols.length >= 10) {
      rx += Number(cols[0]) || 0;
      tx += Number(cols[8]) || 0;
    }
  }
  return { rx, tx };
}

function readLinuxNetBytes() {
  try { return parseProcNetDev(fs.readFileSync('/proc/net/dev', 'utf8')); }
  catch { return { rx: 0, tx: 0 }; }
}

// ---------- 2. Volume & Per-App Mixer (wpctl -> pactl -> amixer) ----------
function parseWpctlVolume(out) {
  const m = /Volume:\s*([0-9.]+)/i.exec(String(out || ''));
  if (!m) return null;
  const muted = /\[MUTED\]/i.test(out);
  return { level: clampPct(parseFloat(m[1]) * 100), muted };
}

function parsePactlVolume(volOut, muteOut) {
  const m = /(\d+)%/.exec(String(volOut || ''));
  if (!m) return null;
  const muted = /yes|true/i.test(String(muteOut || ''));
  return { level: clampPct(m[1]), muted };
}

function parseAmixerVolume(out) {
  const m = /\[(\d+)%\](?:\s*\[(on|off)\])?/i.exec(String(out || ''));
  if (!m) return null;
  return { level: clampPct(m[1]), muted: String(m[2] || '').toLowerCase() === 'off' };
}

async function getSystemVolume() {
  if (await hasBin('wpctl')) {
    const parsed = parseWpctlVolume(await execOptional('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@']));
    if (parsed) return parsed;
  }
  if (await hasBin('pactl')) {
    const [v, mu] = await Promise.all([
      execOptional('pactl', ['get-sink-volume', '@DEFAULT_SINK@']),
      execOptional('pactl', ['get-sink-mute', '@DEFAULT_SINK@'])
    ]);
    const parsed = parsePactlVolume(v, mu);
    if (parsed) return parsed;
  }
  if (await hasBin('amixer')) {
    const parsed = parseAmixerVolume(await execOptional('amixer', ['sget', 'Master']));
    if (parsed) return parsed;
  }
  return null;
}

async function applyVolumeCommand(cmdLine) {
  const [action, rawVal] = String(cmdLine || '').trim().split(/\s+/);
  const num = Math.round(Number(rawVal) || 0);
  if (await hasBin('wpctl')) {
    if (action === 'mute') return execOptional('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle']);
    if (action === 'set') return execOptional('wpctl', ['set-volume', '-l', '1.0', '@DEFAULT_AUDIO_SINK@', `${clampPct(num)}%`]);
    if (action === 'step' && num) {
      const arg = `${Math.min(50, Math.abs(num))}%${num >= 0 ? '+' : '-'}`;
      return execOptional('wpctl', ['set-volume', '-l', '1.0', '@DEFAULT_AUDIO_SINK@', arg]);
    }
  }
  if (await hasBin('pactl')) {
    if (action === 'mute') return execOptional('pactl', ['set-sink-mute', '@DEFAULT_SINK@', 'toggle']);
    if (action === 'set') return execOptional('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${clampPct(num)}%`]);
    if (action === 'step' && num) {
      return execOptional('pactl', ['set-sink-volume', '@DEFAULT_SINK@', `${num >= 0 ? '+' : '-'}${Math.min(50, Math.abs(num))}%`]);
    }
  }
  if (await hasBin('amixer')) {
    if (action === 'mute') return execOptional('amixer', ['sset', 'Master', 'toggle']);
    if (action === 'set') return execOptional('amixer', ['sset', 'Master', `${clampPct(num)}%`]);
    if (action === 'step' && num) {
      return execOptional('amixer', ['sset', 'Master', `${Math.min(50, Math.abs(num))}%${num >= 0 ? '+' : '-'}`]);
    }
  }
  return '';
}

function parsePactlSinks(raw, defaultName = '') {
  const devices = [];
  const def = String(defaultName || '').trim();
  const blocks = String(raw || '').split(/\n(?=Sink #\d+)/i);
  for (const blk of blocks) {
    const idM = /Name:\s*(\S+)/i.exec(blk);
    const descM = /Description:\s*(.+)/i.exec(blk);
    if (!idM) continue;
    const id = idM[1].trim();
    const name = (descM ? descM[1].trim() : id).slice(0, 64);
    devices.push({ id, name, active: Boolean(def && id === def) });
  }
  if (devices.length && !devices.some(d => d.active)) devices[0].active = true;
  return devices;
}

function parsePactlSinkInputs(raw) {
  const sessions = [];
  const blocks = String(raw || '').split(/\n(?=Sink Input #\d+)/i);
  for (const blk of blocks) {
    const idxM = /Sink Input #(\d+)/i.exec(blk);
    if (!idxM) continue;
    const id = Number(idxM[1]);
    const volM = /Volume:[^\n]*?(\d+)%/i.exec(blk);
    const muteM = /Mute:\s*(yes|no)/i.exec(blk);
    const procM = /application\.process\.binary\s*=\s*"([^"]+)"/i.exec(blk);
    const pidM = /application\.process\.id\s*=\s*"(\d+)"/i.exec(blk);
    const appM = /application\.name\s*=\s*"([^"]+)"/i.exec(blk);
    const name = (appM?.[1] || procM?.[1] || `Stream ${id}`).slice(0, 48);
    const processName = path.basename(procM?.[1] || appM?.[1] || 'app').toLowerCase();
    sessions.push({
      pid: pidM ? Number(pidM[1]) : id,
      streamId: id,
      process: processName,
      name,
      volume: clampPct(volM ? volM[1] : 100),
      muted: muteM ? muteM[1].toLowerCase() === 'yes' : false
    });
  }
  return sessions.slice(0, 24);
}

async function listAudioMixer() {
  if (!(await hasBin('pactl'))) return { ok: true, unsupported: true, devices: [], sessions: [] };
  const [infoOut, sinksOut, inputsOut] = await Promise.all([
    execOptional('pactl', ['info']),
    execOptional('pactl', ['list', 'sinks']),
    execOptional('pactl', ['list', 'sink-inputs'])
  ]);
  const defM = /Default Sink:\s*(\S+)/i.exec(infoOut);
  const activeDeviceId = defM ? defM[1].trim() : '';
  const devices = parsePactlSinks(sinksOut, activeDeviceId);
  const sessions = parsePactlSinkInputs(inputsOut);
  return { ok: true, activeDeviceId, devices, sessions };
}

async function controlAudioApp(action, pidOrProc, value) {
  const snap = await listAudioMixer();
  if (snap.unsupported) return snap;
  const targetStr = String(pidOrProc || '').trim().toLowerCase();
  const matches = snap.sessions.filter(s => String(s.pid) === targetStr || s.process === targetStr || s.name.toLowerCase() === targetStr);
  for (const s of matches) {
    if (action === 'set-app') {
      await execOptional('pactl', ['set-sink-input-volume', String(s.streamId), `${clampPct(value)}%`]);
    } else if (action === 'mute-app') {
      await execOptional('pactl', ['set-sink-input-mute', String(s.streamId), Number(value) ? '1' : '0']);
    }
  }
  return listAudioMixer();
}

async function setAudioDevice(sinkName) {
  if (!(await hasBin('pactl'))) return { ok: false, unsupported: true };
  await execOptional('pactl', ['set-default-sink', String(sinkName || '').trim()]);
  return listAudioMixer();
}

// ---------- 3. Media Playback via D-Bus MPRIS (playerctl -> gdbus) ----------
const SEP = '\u001f';

function parsePlayerctlLine(line) {
  const parts = String(line || '').split(SEP);
  if (parts.length < 5) return { active: false };
  const [status, title, artist, playerName, posUs, lenUs] = parts;
  if (!status && !title) return { active: false };
  const st = String(status || '').trim().toLowerCase();
  return {
    active: st === 'playing' || st === 'paused' || Boolean(title),
    is_playing: st === 'playing',
    title: String(title || '').trim(),
    artist: String(artist || '').trim(),
    source: String(playerName || 'mpris').trim(),
    position: Math.max(0, Math.round((Number(posUs) || 0) / 1000)),
    duration: Math.max(0, Math.round((Number(lenUs) || 0) / 1000))
  };
}

function parseGdbusMpris(playbackOut, metaOut, playerName = 'mpris') {
  const statusM = /'([^']+)'/.exec(String(playbackOut || ''));
  const st = statusM ? statusM[1].toLowerCase() : '';
  const metaStr = String(metaOut || '');
  const titleM = /'xesam:title':\s*<(?:string\s+)?'([^']*)'>/.exec(metaStr);
  const artistM = /'xesam:artist':\s*<\[([^\]]+)\]>/.exec(metaStr);
  const lenM = /'mpris:length':\s*<(?:int64|uint64)?\s*(\d+)>/.exec(metaStr);
  const artists = artistM
    ? [...artistM[1].matchAll(/'([^']+)'/g)].map(m => m[1]).join(', ')
    : '';
  const title = titleM ? titleM[1].trim() : '';
  if (!st && !title) return { active: false };
  return {
    active: st === 'playing' || st === 'paused' || Boolean(title),
    is_playing: st === 'playing',
    title,
    artist: artists,
    source: playerName.replace(/^org\.mpris\.MediaPlayer2\./, ''),
    position: 0,
    duration: lenM ? Math.round(Number(lenM[1]) / 1000) : 0
  };
}

async function readLinuxMedia() {
  if (await hasBin('playerctl')) {
    const fmt = `{{status}}${SEP}{{title}}${SEP}{{artist}}${SEP}{{playerName}}${SEP}{{position}}${SEP}{{mpris:length}}`;
    const out = await execOptional('playerctl', ['metadata', '--format', fmt], 1800);
    const parsed = parsePlayerctlLine(out);
    if (parsed.active) return parsed;
  }
  if (await hasBin('gdbus')) {
    const namesOut = await execOptional('gdbus', ['call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.ListNames'], 1800);
    const players = [...namesOut.matchAll(/'(org\.mpris\.MediaPlayer2\.[^']+)'/g)].map(m => m[1]);
    for (const dest of players.slice(0, 4)) {
      const [stOut, metaOut] = await Promise.all([
        execOptional('gdbus', ['call', '--session', '--dest', dest, '--object-path', '/org/mpris/MediaPlayer2', '--method', 'org.freedesktop.DBus.Properties.Get', 'org.mpris.MediaPlayer2.Player', 'PlaybackStatus'], 1200),
        execOptional('gdbus', ['call', '--session', '--dest', dest, '--object-path', '/org/mpris/MediaPlayer2', '--method', 'org.freedesktop.DBus.Properties.Get', 'org.mpris.MediaPlayer2.Player', 'Metadata'], 1200)
      ]);
      const parsed = parseGdbusMpris(stOut, metaOut, dest);
      if (parsed.active) return parsed;
    }
  }
  return { active: false, is_playing: false, title: '', artist: '', source: '', position: 0, duration: 0 };
}

async function sendLinuxMediaCommand(action) {
  const clean = String(action || '').trim().toLowerCase();
  const map = { play: 'play', pause: 'pause', toggle: 'play-pause', playpause: 'play-pause', next: 'next', prev: 'previous', previous: 'previous', stop: 'stop' };
  const pAction = map[clean];
  if (!pAction) return;
  if (await hasBin('playerctl')) {
    await execOptional('playerctl', [pAction], 2000);
    return;
  }
  if (await hasBin('gdbus')) {
    const mprisMap = { play: 'Play', pause: 'Pause', 'play-pause': 'PlayPause', next: 'Next', previous: 'Previous', stop: 'Stop' };
    const namesOut = await execOptional('gdbus', ['call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.ListNames'], 1500);
    const dest = /'(org\.mpris\.MediaPlayer2\.[^']+)'/.exec(namesOut)?.[1];
    if (dest) {
      await execOptional('gdbus', ['call', '--session', '--dest', dest, '--object-path', '/org/mpris/MediaPlayer2', '--method', `org.mpris.MediaPlayer2.Player.${mprisMap[pAction]}`], 1500);
    }
  }
}

// ---------- 4. Backlight Brightness (brightnessctl -> /sys/class/backlight) ----------
function parseBrightnessSysfs(curRaw, maxRaw) {
  const cur = Number(String(curRaw || '').trim());
  const max = Number(String(maxRaw || '').trim());
  if (!Number.isFinite(cur) || !Number.isFinite(max) || max <= 0) return null;
  return clampPct((cur / max) * 100);
}

async function readLinuxBrightness() {
  const monitors = [];
  if (await hasBin('brightnessctl')) {
    const out = await execOptional('brightnessctl', ['-m', '-c', 'backlight', '-l'], 1500);
    for (const line of out.split(/\r?\n/)) {
      const cols = line.split(',');
      if (cols.length >= 4 && cols[1] === 'backlight') {
        const val = clampPct(cols[3].replace('%', ''));
        monitors.push({ id: cols[0], name: cols[0], value: val, brightness: val });
      }
    }
  }
  if (!monitors.length) {
    try {
      const base = '/sys/class/backlight';
      for (const dev of fs.readdirSync(base)) {
        const dir = path.join(base, dev);
        const val = parseBrightnessSysfs(
          fs.readFileSync(path.join(dir, 'brightness'), 'utf8'),
          fs.readFileSync(path.join(dir, 'max_brightness'), 'utf8')
        );
        if (val !== null) monitors.push({ id: dev, name: dev, value: val, brightness: val });
      }
    } catch {}
  }
  return { ok: true, monitors, unsupported: monitors.length === 0 };
}

async function setLinuxBrightness(targetId, value) {
  const pct = clampPct(value);
  if (await hasBin('brightnessctl')) {
    const args = targetId && targetId !== 'all' ? ['-d', String(targetId), 'set', `${pct}%`] : ['set', `${pct}%`];
    await execOptional('brightnessctl', args, 2000);
    return readLinuxBrightness();
  }
  try {
    const base = '/sys/class/backlight';
    for (const dev of fs.readdirSync(base)) {
      if (targetId && targetId !== 'all' && dev !== targetId) continue;
      const dir = path.join(base, dev);
      const max = Number(fs.readFileSync(path.join(dir, 'max_brightness'), 'utf8').trim());
      if (Number.isFinite(max) && max > 0) {
        fs.writeFileSync(path.join(dir, 'brightness'), String(Math.max(1, Math.round((pct / 100) * max))));
      }
    }
  } catch {}
  return readLinuxBrightness();
}

// ---------- 5. Ports, Processes, File Locks, Bluetooth, Fullscreen, OCR ----------
function parseSsPorts(ssOut, ownPid = process.pid, commonPorts = new Set()) {
  const seen = new Map();
  for (const line of String(ssOut || '').split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5) continue;
    const localAddr = cols[3] || '';
    const pm = /:(\d+)$/.exec(localAddr);
    if (!pm) continue;
    const port = Number(pm[1]);
    const procCol = cols.slice(5).join(' ');
    const pidM = /pid=(\d+)/.exec(procCol);
    const nameM = /\("([^"]+)"/.exec(procCol);
    const pid = pidM ? Number(pidM[1]) : 0;
    if (pid === ownPid) continue;
    const likelyDev = commonPorts.has(port) || (port >= 3000 && port <= 9999) || /node|python|uvicorn|ruby|go|vite|next|bun|deno|java|dotnet|php|nginx|caddy|postgres|redis/i.test(nameM?.[1] || '');
    if (!likelyDev || seen.has(port)) continue;
    seen.set(port, {
      port,
      pid,
      process: (nameM?.[1] || (pid ? `PID ${pid}` : 'listen')).slice(0, 32),
      localOnly: /^(127\.0\.0\.1|::1|\[::1\])/.test(localAddr),
      url: `http://127.0.0.1:${port}`
    });
  }
  return [...seen.values()].sort((a, b) => a.port - b.port).slice(0, 16);
}

async function scanLinuxPorts(ownPid = process.pid, commonPorts = new Set()) {
  if (await hasBin('ss')) {
    const out = await execOptional('ss', ['-tlpnH'], 2500);
    return parseSsPorts(out, ownPid, commonPorts);
  }
  return null;
}

function parsePsTopProcesses(raw) {
  return String(raw || '')
    .split(/\r?\n/)
    .map(line => {
      const m = /^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(.+)$/.exec(line);
      if (!m) return null;
      return {
        pid: Number(m[1]),
        memMb: Math.round(Number(m[2]) / 1024),
        cpuSec: Number(m[3]) || 0,
        name: path.basename(m[4].trim()).slice(0, 40),
        title: ''
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.memMb - a.memMb)
    .slice(0, 10);
}

async function readLinuxTopProcesses() {
  const out = await execOptional('ps', ['-eo', 'pid=,rss=,pcpu=,comm='], 3000);
  return { ok: true, processes: parsePsTopProcesses(out), procs: parsePsTopProcesses(out) };
}

async function readLinuxFileLocks(targetPath) {
  if (!targetPath) return { ok: true, target: '', locks: [] };
  if (await hasBin('lsof')) {
    const out = await execOptional('lsof', ['-F', 'pcn', '--', targetPath], 3000);
    const locks = [];
    let cur = null;
    for (const line of out.split(/\r?\n/)) {
      if (line.startsWith('p')) { if (cur) locks.push(cur); cur = { pid: Number(line.slice(1)), name: 'Process' }; }
      else if (cur && line.startsWith('c')) cur.name = line.slice(1);
    }
    if (cur) locks.push(cur);
    return { ok: true, target: targetPath, locks: locks.slice(0, 20) };
  }
  if (await hasBin('fuser')) {
    const out = await execOptional('fuser', [targetPath], 2500);
    const locks = [...out.matchAll(/(\d+)/g)].map(m => ({ pid: Number(m[1]), name: `PID ${m[1]}` })).slice(0, 20);
    return { ok: true, target: targetPath, locks };
  }
  return { ok: true, target: targetPath, locks: [], unsupported: true };
}

function parseUpowerDevices(raw) {
  const devices = [];
  for (const blk of String(raw || '').split(/\n(?=Device:\s+)/)) {
    const modelM = /model:\s*(.+)/i.exec(blk);
    const pctM = /percentage:\s*(\d+)%/i.exec(blk);
    if (!modelM || !pctM) continue;
    if (/DisplayDevice|line_power|BAT0/i.test(blk)) continue;
    devices.push({ name: modelM[1].trim().slice(0, 48), battery: clampPct(pctM[1]) });
  }
  return devices;
}

async function readLinuxBluetooth() {
  if (!(await hasBin('upower'))) return [];
  const out = await execOptional('upower', ['-d'], 2500);
  return parseUpowerDevices(out);
}

async function runLinuxOcr(filePath, lang = '') {
  if (!(await hasBin('tesseract'))) {
    return { ok: false, error: 'Install "tesseract-ocr" for offline OCR on Linux.' };
  }
  const tessLang = lang === 'tr' ? 'tur+eng' : 'eng+tur';
  try {
    let text = await execText('tesseract', [filePath, 'stdout', '-l', tessLang, '--psm', '6'], 12000).catch(async () =>
      execText('tesseract', [filePath, 'stdout', '-l', 'eng', '--psm', '6'], 12000)
    );
    const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    return { ok: true, text: lines.join('\n'), lines, lang: tessLang };
  } catch (err) {
    return { ok: false, error: err?.message || 'tesseract OCR failed.' };
  }
}

// ---------- 6. XDG .desktop App Launcher & Terminal SSH ----------
function parseDesktopEntry(raw, filePath = '') {
  let inMain = false;
  let name = '', execCmd = '', noDisplay = false, hidden = false, type = '', terminal = false;
  for (const rawLine of String(raw || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[')) { inMain = line === '[Desktop Entry]'; continue; }
    if (!inMain) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim(), val = line.slice(eq + 1).trim();
    if (key === 'Type') type = val;
    else if (key === 'Name' && !name) name = val;
    else if (key === 'Exec' && !execCmd) execCmd = val;
    else if (key === 'NoDisplay') noDisplay = val === 'true';
    else if (key === 'Hidden') hidden = val === 'true';
    else if (key === 'Terminal') terminal = val === 'true';
  }
  if (type && type !== 'Application') return null;
  if (!name || !execCmd || noDisplay || hidden) return null;
  return { name: name.slice(0, 64), exec: execCmd, terminal, filePath, desktopId: filePath ? path.basename(filePath) : '' };
}

function scanLinuxApps() {
  const dirs = [
    path.join(os.homedir(), '.local', 'share', 'applications'),
    '/usr/local/share/applications',
    '/usr/share/applications',
    '/var/lib/flatpak/exports/share/applications',
    '/var/lib/snapd/desktop/applications'
  ];
  const items = [];
  const seen = new Set();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!e.name.endsWith('.desktop') || (!e.isFile() && !e.isSymbolicLink())) continue;
        const full = path.join(dir, e.name);
        let parsed = null;
        try { parsed = parseDesktopEntry(fs.readFileSync(full, 'utf8'), full); } catch {}
        if (!parsed || /uninstall/i.test(parsed.name) || seen.has(parsed.name.toLowerCase())) continue;
        seen.add(parsed.name.toLowerCase());
        items.push({ id: 'app-' + items.length, kind: 'app', name: parsed.name, target: full, sub: 'App' });
        if (items.length >= 80) return items;
      }
    } catch {}
  }
  return items;
}

async function launchLinuxApp(desktopFilePath) {
  const desktopName = path.basename(desktopFilePath);
  if (await hasBin('gtk-launch')) {
    const child = spawn('gtk-launch', [desktopName], { detached: true, stdio: 'ignore' });
    child.unref();
    return true;
  }
  if (await hasBin('gio')) {
    const child = spawn('gio', ['launch', desktopFilePath], { detached: true, stdio: 'ignore' });
    child.unref();
    return true;
  }
  return false;
}

async function launchLinuxSsh(target) {
  const candidates = [
    process.env.TERMINAL,
    'x-terminal-emulator',
    'kitty',
    'alacritty',
    'wezterm',
    'gnome-terminal',
    'konsole',
    'xfce4-terminal',
    'xterm'
  ].filter(Boolean);
  for (const bin of candidates) {
    if (!(await hasBin(bin))) continue;
    const args = bin === 'gnome-terminal' ? ['--', 'ssh', target]
      : bin === 'wezterm' ? ['start', '--', 'ssh', target]
      : ['-e', 'ssh', target];
    const child = spawn(bin, args, { detached: true, stdio: 'ignore' });
    child.unref();
    return true;
  }
  return false;
}

module.exports = {
  parseProcNetDev,
  readLinuxNetBytes,
  parseWpctlVolume,
  parsePactlVolume,
  parseAmixerVolume,
  getSystemVolume,
  applyVolumeCommand,
  parsePactlSinks,
  parsePactlSinkInputs,
  listAudioMixer,
  controlAudioApp,
  setAudioDevice,
  parsePlayerctlLine,
  parseGdbusMpris,
  readLinuxMedia,
  sendLinuxMediaCommand,
  parseBrightnessSysfs,
  readLinuxBrightness,
  setLinuxBrightness,
  parseSsPorts,
  scanLinuxPorts,
  parsePsTopProcesses,
  readLinuxTopProcesses,
  readLinuxFileLocks,
  parseUpowerDevices,
  readLinuxBluetooth,
  runLinuxOcr,
  parseDesktopEntry,
  scanLinuxApps,
  launchLinuxApp,
  launchLinuxSsh
};
