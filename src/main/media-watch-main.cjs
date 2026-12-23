'use strict';
// What is playing on this computer (any player, not only Spotify): the system's media session is watched,
// told to the island, and play / pause / next / seek go back the same way.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');
const { app } = require('electron');
const { readLinuxMedia, sendLinuxMediaCommand } = require('./linux-helpers.cjs');
const { readDarwinMedia, sendDarwinMediaCommand, parseNowPlaying, isNews } = require('./darwin-helpers.cjs');
const { normalizeTrackMeta } = require('./spotify-helpers.cjs');
const { sameSong } = require('./song-match.cjs');
const { toIsland } = require('./mascot-window.cjs');
const { nativeFile } = require('./bundled-runtime.cjs');

const SCRIPT = nativeFile('media-watch.ps1');
const COMMAND_FILE = path.join(os.tmpdir(), 'lumadock-media-cmd.txt');

let latest = null; // the last thing the player told us; at: when
let picture = ''; // what the player itself shows for it (Windows)
// Programs that play music and name it exactly. Everything else (browsers, video players) plays videos with a title someone typed.
const MUSIC_APPS = /spotify|apple.?music|itunes|tidal|deezer|amazon.?music|qobuz|foobar|musicbee|aimp|winamp|zunemusic|rhythmbox|clementine|strawberry|audacious|^music$/i;
const isVideo = media => { const who = `${media.source || ''}`; return Boolean(who) && !MUSIC_APPS.test(who); };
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
    const res = await fetch(`https://itunes.apple.com/search?term=${term}&entity=song&limit=5`, { signal: AbortSignal.timeout(3000) });
    const playing = { title: clean.title, artist: clean.artist, video: true };
    if (res.ok) cover = ((await res.json()).results || []).find(x => sameSong({ title: x.trackName, artist: x.artistName }, playing))?.artworkUrl100?.replace('100x100bb', '600x600bb') || '';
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

/** A video shows its own picture; a song the big cover when it is found. */
const imageOf = media => (media.video && process.platform === 'win32' ? media.thumb : coverOf(media.title, media.artist) || media.thumb) || '';

function addDetails(media) {
  if (!media.title) return media;
  const clean = normalizeTrackMeta(media.title, media.artist);
  media.cleanTitle = clean.title || media.title;
  media.cleanArtist = clean.artist || media.artist || '';
  media.video = isVideo(media);
  media.image_url = imageOf(media);
  return media;
}

/** Linux, and macOS before 15.4: ask the player again and again, tell the island only what changed. */
function watchByAsking(read, every) {
  if (timer) return;
  let lastKey = '';
  const ask = async () => {
    if (app.isQuitting) return;
    try {
      const media = await read();
      if (media.active) addDetails(media);
      latest = { ...media, at: Date.now() };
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

/** macOS: a script tells once a second what plays (darwin-media.js); the island hears about it when it is something new. */
function watchMac() {
  if (child || app.isQuitting) return;
  let answered = false, old = false, told = null; // told: what the island knows, and since when
  child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', nativeFile('darwin-media.js'), 'watch'], { stdio: ['ignore', 'pipe', 'ignore'] });
  readline.createInterface({ input: child.stdout }).on('line', line => {
    const media = parseNowPlaying(line);
    if (!media) return;
    if (media.unsupported) { old = true; return; }
    answered = true;
    latest = { ...media, at: Date.now() };
    if (media.active) addDetails(latest);
    if (told && !isNews(told, latest)) return;
    told = latest; toIsland('media:state-changed', latest);
  });
  const ended = () => {
    child = null;
    if (app.isQuitting) return;
    if (old || !answered) watchByAsking(readDarwinMedia, 1400); // an older macOS, or something Apple changed
    else setTimeout(watchMac, 1500);
  };
  child.once('error', () => {}); // (close comes too)
  child.once('close', ended);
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
        if (/^T( |$)/.test(line)) { picture = line.slice(2).trim(); continue; } // (the state it belongs to is the next line)
        if (line.startsWith('paused ')) { answerPaused(Number(line.slice(7)) || 0); continue; }
        if (!line.startsWith('{')) continue;
        try {
          latest = addDetails({ ...JSON.parse(line), thumb: picture, at: Date.now() });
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
  else if (process.platform === 'darwin') watchMac();
}

app.on('before-quit', () => { clearInterval(timer); timer = null; if (process.platform === 'darwin') child?.kill(); });


// ---------- control ----------

/** 'play', 'pause', 'next', 'previous' or 'seek <ms>' */
function command(cmd) {
  if (app.lumadockIsolated && !process.env.LUMADOCK_REAL_MEDIA) return; // a test run: not the player of whoever runs it
  if (process.platform === 'linux') { sendLinuxMediaCommand(cmd).catch(() => {}); return; }
  if (process.platform === 'darwin') { sendDarwinMediaCommand(cmd, latest?.source).catch(() => {}); return; }
  try { fs.writeFileSync(COMMAND_FILE, String(cmd).trim(), 'utf8'); } catch {}
  if (child?.stdin && !child.stdin.destroyed) { try { child.stdin.write(cmd + '\n'); } catch {} }
}

/** Where it is at this moment (ms): the player told us a while ago. */
function positionNow(now = Date.now()) {
  if (!latest?.active) return 0;
  const at = (Number(latest.position) || 0) + (latest.is_playing ? Math.max(0, now - (latest.at || now)) * (latest.rate ?? 1) : 0);
  return latest.duration > 0 ? Math.min(latest.duration, at) : at;
}

let answerPaused = () => {};
/** Everything that plays stops. → how many players there were */
function pauseAll() {
  if (process.platform !== 'win32') { const played = latest?.is_playing ? 1 : 0; command('pause'); return Promise.resolve(played); }
  if (!child) return Promise.resolve(0);
  return new Promise(resolve => {
    const done = n => { clearTimeout(late); answerPaused = () => {}; resolve(n); }, late = setTimeout(done, 1500, 0);
    answerPaused = done; command('pause-all');
  });
}

module.exports = { start, command, pauseAll, positionNow, coverOf, imageOf, latest: () => latest, setCoverSearch: search => { findElsewhere = search; } };
