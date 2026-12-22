'use strict';
// What is playing on this computer (any player, not only Spotify): the system's media session is watched,
// told to the island, and play / pause / next / seek go back the same way.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const { app } = require('electron');
const { readLinuxMedia, sendLinuxMediaCommand } = require('./linux-helpers.cjs');
const { readDarwinMedia, sendDarwinMediaCommand } = require('./darwin-helpers.cjs');
const { normalizeTrackMeta } = require('./spotify-helpers.cjs');
const { toIsland } = require('./mascot-window.cjs');
const { nativeFile } = require('./bundled-runtime.cjs');

const SCRIPT = nativeFile('media-watch.ps1');
const COMMAND_FILE = path.join(os.tmpdir(), 'lumadock-media-cmd.txt');

let latest = null; // the last thing the player told us
let child = null, timer = null;


// ---------- covers ----------

const covers = new Map(), coversOnTheWay = new Set();
let findElsewhere = async () => ''; // Spotify's own search, once spotify-main.cjs is there
const coverKey = (title, artist) => `${title}:::${artist || ''}`.toLowerCase();

async function fetchCover(title, artist) {
  const key = coverKey(title, artist);
  coversOnTheWay.add(key);
  const clean = normalizeTrackMeta(title, artist);
  let cover = '';
  // iTunes first: fast, 600x600 and no sign-in needed.
  try {
    const shortTitle = clean.title.replace(/\s*[\(\[].*$/, '').trim() || clean.title;
    const term = encodeURIComponent(`${shortTitle} ${clean.artist || ''}`.trim());
    const res = await fetch(`https://itunes.apple.com/search?term=${term}&entity=song&limit=1`, { signal: AbortSignal.timeout(3000) });
    if (res.ok) cover = (await res.json()).results?.[0]?.artworkUrl100?.replace('100x100bb', '600x600bb') || '';
  } catch {}
  if (!cover) { try { cover = await findElsewhere(clean); } catch {} }
  coversOnTheWay.delete(key);
  if (!cover) return;
  covers.set(key, cover);
  toIsland('media:artwork-loaded', { title, artist, cover });
}

/** The cover when it is known; otherwise '' and it is looked up, the island hears about it later. */
function coverOf(title, artist) {
  if (!title) return '';
  const key = coverKey(title, artist);
  if (!covers.has(key) && !coversOnTheWay.has(key)) fetchCover(title, artist).catch(() => {});
  return covers.get(key) || '';
}


// ---------- watching ----------

function addDetails(media) {
  if (!media.title) return media;
  const clean = normalizeTrackMeta(media.title, media.artist);
  media.cleanTitle = clean.title || media.title;
  media.cleanArtist = clean.artist || media.artist || '';
  media.image_url = coverOf(media.title, media.artist) || media.thumb || '';
  return media;
}

/** Linux and macOS: ask the player again and again, tell the island only what changed. */
function watchByAsking(read, every) {
  if (timer) return;
  let lastKey = '';
  const ask = async () => {
    if (app.isQuitting) return;
    try {
      const media = await read();
      if (media.active) addDetails(media);
      latest = media;
      const key = JSON.stringify([media.active, media.is_playing, media.title, media.artist, Math.round((media.position || 0) / 1000)]);
      if (key === lastKey) return;
      lastKey = key;
      toIsland('media:state-changed', media);
    } catch {}
  };
  ask();
  timer = setInterval(ask, every);
  timer.unref?.();
}

/** Windows: a small helper listens to the media session and prints one line of JSON per change. */
function watchWindows() {
  if (child || !fs.existsSync(SCRIPT)) return;
  try {
    child = spawn('powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Parent', String(process.pid)],
      { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'ignore'] });
    const decoder = new StringDecoder('utf8');
    let buffer = '';
    child.stdout.on('data', chunk => {
      buffer += decoder.write(chunk);
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (!line.startsWith('{')) continue;
        try {
          latest = addDetails(JSON.parse(line));
          toIsland('media:state-changed', latest);
        } catch {}
      }
    });
    child.on('exit', () => {
      child = null;
      if (!app.isQuitting) setTimeout(watchWindows, 2000);
    });
  } catch (error) {
    console.warn('[LumaDock MediaWatcher]', error.message);
  }
}

function start() {
  if (app.lumadockIsolated && !process.env.LUMADOCK_REAL_MEDIA) return; // a test run (dev-isolation.cjs): not the music of whoever runs it
  if (process.platform === 'win32') watchWindows();
  else if (process.platform === 'linux') watchByAsking(readLinuxMedia, 1200);
  else if (process.platform === 'darwin') watchByAsking(readDarwinMedia, 1400);
}

app.on('before-quit', () => { clearInterval(timer); timer = null; });


// ---------- control ----------

/** 'play', 'pause', 'next', 'previous' or 'seek <ms>' */
function command(cmd) {
  if (process.platform === 'linux') { sendLinuxMediaCommand(cmd).catch(() => {}); return; }
  if (process.platform === 'darwin') { sendDarwinMediaCommand(cmd).catch(() => {}); return; }
  try { fs.writeFileSync(COMMAND_FILE, String(cmd).trim(), 'utf8'); } catch {}
  if (child?.stdin && !child.stdin.destroyed) { try { child.stdin.write(cmd + '\n'); } catch {} }
}

module.exports = { start, command, coverOf, latest: () => latest, setCoverSearch: search => { findElsewhere = search; } };
