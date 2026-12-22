'use strict';
// Song texts from LRCLIB. The times are used when they belong to the recording that plays (song-match.cjs); of a concert or a
// longer video only the words, and nothing at all when it is another song. Found texts are kept on this computer (the last 200).
const path = require('node:path');
const { app, ipcMain } = require('electron');
const { readJson, writeJson } = require('./json-store.cjs');
const { buildLyricsQueries, parseLrcLines } = require('./spotify-helpers.cjs');
const { pickLyrics, guesses } = require('./song-match.cjs');

const AGENT = `LumaDock/${app.getVersion()} (https://github.com/WhoIsMrSentry/LumaDock)`; // LRCLIB asks apps to say who they are
const LYRICS_CACHE_FILE = () => path.join(app.getPath('userData'), 'lyrics-cache.json');
const lyricsCache = new Map();
const lyricsMissCache = new Map(); // key → ask again after
const VERSION = 2; // 1 kept the first song that was found, also a wrong one
const lyricsInFlight = new Map();
let lyricsDiskLoaded = false;

function loadLyricsDiskCache() {
  if (lyricsDiskLoaded) return;
  lyricsDiskLoaded = true;
  const saved = readJson(LYRICS_CACHE_FILE());
  if (saved?.version === VERSION) {
    for (const [k, v] of Object.entries(saved.songs || {})) {
      if (v && v.ok && Array.isArray(v.lines)) lyricsCache.set(k, v);
    }
  }
}

function saveLyricsDiskCache() {
  try {
    const entries = [...lyricsCache.entries()].filter(([, v]) => v?.ok).slice(-200);
    writeJson(LYRICS_CACHE_FILE(), { version: VERSION, songs: Object.fromEntries(entries) });
  } catch {}
}

let quietUntil = 0; // LRCLIB asked us to slow down
async function askLrcLib(what, params) {
  if (Date.now() < quietUntil) throw new Error('LRCLIB is busy');
  const res = await fetch(`https://lrclib.net/api/${what}?${new URLSearchParams(params)}`, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(5500) });
  if (res.ok) return res.json();
  if (res.status === 404) return null; // it is not there
  if (res.status === 429) quietUntil = Date.now() + Math.max(5, Math.min(60, Number(res.headers.get('retry-after')) || 15)) * 1000;
  throw new Error(`LRCLIB ${res.status}`); // this says nothing about the song
}

/** → { timed, text, failed }: a record whose times fit, one with the right words, or that the network did not answer. */
async function queryLrcLib(playing) {
  const queries = (playing.video ? guesses(playing.title, playing.artist) : buildLyricsQueries(playing.title, playing.artist)).slice(0, 3);
  let text = null, failed = false;
  const look = async (what, params, sure) => {
    try { const r = pickLyrics(await askLrcLib(what, params), playing, sure); text ||= r.text; return r.timed; } catch { failed = true; return null; }
  };
  for (const [i, q] of queries.entries()) {
    const names = { track_name: q.title, artist_name: q.artist };
    const timed = (i === 0 && q.artist && await look('get', playing.seconds ? { ...names, duration: playing.seconds } : names, true)) || await look('search', q.artist ? names : { track_name: q.title });
    if (timed || text) return { timed, text, failed }; // the song is found: other spellings of its name bring nothing new
  }
  const timed = await look('search', { q: `${queries[0].title} ${queries[0].artist}`.trim() });
  return { timed, text, failed };
}

async function fetchLyrics({ title, artist, duration, video } = {}) {
  if (!title) return { ok: false, error: 'No track title' };
  loadLyricsDiskCache();
  const playing = { title: String(title), artist: String(artist || ''), seconds: Math.round((Number(duration) || 0) / 1000), video: Boolean(video) };
  const cacheKey = `${playing.title}:::${playing.artist}:::${playing.seconds}`.toLowerCase();

  const hit = lyricsCache.get(cacheKey);
  if (hit?.ok) return hit;
  if ((lyricsMissCache.get(cacheKey) || 0) > Date.now()) return { ok: false, error: 'Lyrics not found' };
  if (lyricsInFlight.has(cacheKey)) return lyricsInFlight.get(cacheKey);

  const task = (async () => {
    const { timed, text, failed } = await queryLrcLib(playing);
    const lines = parseLrcLines(timed?.syncedLyrics);
    const plain = text?.plainLyrics || parseLrcLines(text?.syncedLyrics).map(l => l.text).join('\n');
    if (!lines.length && !plain) {
      if (lyricsMissCache.size > 300) lyricsMissCache.clear();
      lyricsMissCache.set(cacheKey, Date.now() + (failed ? 15000 : 30 * 60000)); // most videos are no songs: not asked over and over
      return { ok: false, error: 'Lyrics not found' };
    }
    const result = { ok: true, synced: lines.length > 0, lines, plain: lines.length ? timed.plainLyrics || '' : plain };
    if (failed && !lines.length) return result; // perhaps the right times were in the answer that did not come
    lyricsCache.set(cacheKey, result);
    saveLyricsDiskCache();
    return result;
  })().finally(() => { lyricsInFlight.delete(cacheKey); });

  lyricsInFlight.set(cacheKey, task);
  return task;
}

ipcMain.handle('spotify:lyrics', (_event, q) => fetchLyrics(q || {}));
