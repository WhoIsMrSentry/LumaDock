'use strict';
// Song texts from LRCLIB, with times when there are any. Found texts are kept on this computer (the last 200).
const path = require('node:path');
const { app, ipcMain } = require('electron');
const { readJson, writeJson } = require('./json-store.cjs');
const { buildLyricsQueries, parseLrcLines } = require('./spotify-helpers.cjs');

const AGENT = `LumaDock/${app.getVersion()} (https://github.com/WhoIsMrSentry/LumaDock)`; // LRCLIB asks apps to say who they are
const LYRICS_CACHE_FILE = () => path.join(app.getPath('userData'), 'lyrics-cache.json');
const lyricsCache = new Map();
const lyricsMissCache = new Map();
const lyricsInFlight = new Map();
let lyricsDiskLoaded = false;

function loadLyricsDiskCache() {
  if (lyricsDiskLoaded) return;
  lyricsDiskLoaded = true;
  const saved = readJson(LYRICS_CACHE_FILE());
  if (saved && typeof saved === 'object') {
    for (const [k, v] of Object.entries(saved)) {
      if (v && v.ok && Array.isArray(v.lines)) lyricsCache.set(k, v);
    }
  }
}

function saveLyricsDiskCache() {
  try {
    const entries = [...lyricsCache.entries()].filter(([, v]) => v?.ok).slice(-200);
    writeJson(LYRICS_CACHE_FILE(), Object.fromEntries(entries));
  } catch {}
}

async function queryLrcLib(queries, durationMs) {
  let fallbackPlain = null;
  const durSec = durationMs ? Math.round(durationMs / 1000) : 0;
  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    try {
      const params = new URLSearchParams({ track_name: q.title, artist_name: q.artist || '' });
      if (durSec && i === 0) params.append('duration', String(durSec));
      const res = await fetch(`https://lrclib.net/api/get?${params}`, {
        headers: { 'User-Agent': AGENT },
        signal: AbortSignal.timeout(5500)
      });
      if (res.ok) {
        const direct = await res.json();
        if (direct?.syncedLyrics) return direct;
        if (direct?.plainLyrics && !fallbackPlain) fallbackPlain = direct;
      }
    } catch {}

    try {
      const qStr = encodeURIComponent(`${q.title} ${q.artist || ''}`.trim());
      const res = await fetch(`https://lrclib.net/api/search?q=${qStr}`, {
        headers: { 'User-Agent': AGENT },
        signal: AbortSignal.timeout(5500)
      });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list) && list.length) {
          const synced = list.find(x => x?.syncedLyrics);
          if (synced) return synced;
          if (!fallbackPlain) fallbackPlain = list.find(x => x?.plainLyrics) || null;
        }
      }
    } catch {}
  }
  return fallbackPlain;
}

async function fetchLyrics(title, artist, durationMs) {
  if (!title) return { ok: false, error: 'No track title' };
  loadLyricsDiskCache();
  const queries = buildLyricsQueries(title, artist);
  if (!queries.length) return { ok: false, error: 'No track title' };
  const cacheKey = `${queries[0].title}:::${queries[0].artist}`.toLowerCase();

  const hit = lyricsCache.get(cacheKey);
  if (hit?.ok) return hit;

  const missAt = lyricsMissCache.get(cacheKey);
  if (missAt && Date.now() - missAt < 15000) {
    return { ok: false, error: 'Lyrics not found' };
  }
  if (lyricsInFlight.has(cacheKey)) {
    return lyricsInFlight.get(cacheKey);
  }

  const task = (async () => {
    const lrcData = await queryLrcLib(queries, durationMs);
    if (!lrcData || (!lrcData.syncedLyrics && !lrcData.plainLyrics)) {
      lyricsMissCache.set(cacheKey, Date.now());
      return { ok: false, error: 'Lyrics not found' };
    }
    const lines = parseLrcLines(lrcData.syncedLyrics);
    const result = {
      ok: true,
      synced: lines.length > 0,
      lines,
      plain: lrcData.plainLyrics || ''
    };
    lyricsMissCache.delete(cacheKey);
    lyricsCache.set(cacheKey, result);
    saveLyricsDiskCache();
    return result;
  })().finally(() => {
    lyricsInFlight.delete(cacheKey);
  });

  lyricsInFlight.set(cacheKey, task);
  return task;
}

ipcMain.handle('spotify:lyrics', (_event, q) => fetchLyrics(q?.title, q?.artist, q?.duration));
