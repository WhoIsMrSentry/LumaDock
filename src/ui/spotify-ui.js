'use strict';
// Music: what plays, its lyrics, playlists and devices. The data and the actions live here; the page is
// src/ui/pages/media-page.js, the small island draws from the same state (ai-monitor-ui.js).
(function media() {
  const api = window.lumadock;
  const st = (key, params) => (window.__lumadockT ? window.__lumadockT('spotify.' + key, params) : key);
  /* global spotifyState:writable, spotifySyncAt:writable, spotifyConnected, refreshSpotify */

  // ---- position ----
  let seekingTo = null; // while the progress bar is dragged
  const position = () => {
    if (seekingTo != null) return seekingTo;
    const raw = window.LumaSong.position(spotifyState, spotifySyncAt, performance.now());
    return spotifyState.duration_ms > 0 ? Math.min(spotifyState.duration_ms, raw) : raw;
  };
  const stored = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
  const store = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  // Lyrics too early or too late: shifted in half seconds, remembered.
  let offset = Number(stored('lumadock:lrc-offset', 0)) || 0;
  const setOffset = next => { offset = Math.max(-10000, Math.min(10000, Math.round(next / 500) * 500)); store('lumadock:lrc-offset', String(offset)); };
  const lyricPosition = () => Math.max(0, position() + offset);

  // Vector media icons (crisper than text glyphs).
  function mediaIcon(kind, x, y, s, colour) {
    ctx.save(); ctx.fillStyle = colour; ctx.beginPath();
    const tri = (x0, dir) => { ctx.moveTo(x0, y - s / 2); ctx.lineTo(x0 + dir * s * 0.75, y); ctx.lineTo(x0, y + s / 2); ctx.closePath(); };
    if (kind === 'play') tri(x - s * 0.3, 1);
    else if (kind === 'pause') { ctx.roundRect(x - s * 0.4, y - s / 2, s * 0.28, s, 2); ctx.roundRect(x + s * 0.12, y - s / 2, s * 0.28, s, 2); }
    else { const d = kind === 'next' ? 1 : -1; tri(x - d * s * 0.6, d); tri(x - d * s * 0.05, d); ctx.roundRect(x + d * s * 0.7 - (d > 0 ? 0 : s * 0.16), y - s / 2, s * 0.16, s, 1); }
    ctx.fill(); ctx.restore();
  }
  window.__lumadockMediaIcon = mediaIcon;

  // ---- lyrics ----
  let lyrics = null, lyricsLoading = false, lastLyricsKey = '', lastLyricsAt = 0, lastLength = 0;
  let inIsland = stored('lumadock:lrc-enabled', '1') !== '0'; // the running line in the small island
  /** video: the title was typed by someone and the length may be another one (song-match.cjs decides what fits). */
  async function loadLyrics(trackName, artistName, dur, video) {
    if (!trackName) { lyrics = null; lastLyricsKey = ''; return; }
    const length = Number(dur) || 0; if (Math.abs(length - lastLength) >= 2000) lastLength = length; // a browser tells the length a moment after the title
    const key = `${trackName}:::${artistName || ''}:::${lastLength}`.toLowerCase();
    const now = Date.now();
    if (key === lastLyricsKey) {
      if (lyrics || lyricsLoading || (now - lastLyricsAt) < 4500) return;
    } else {
      lyrics = null;
      lastLyricsKey = key;
    }
    lastLyricsAt = now;
    lyricsLoading = true;
    try {
      const res = await api.spotifyLyrics?.({ title: trackName, artist: artistName, duration: dur, video: Boolean(video) });
      if (key !== lastLyricsKey) return;
      if (res?.ok && res.lines?.length) {
        lyrics = res;
      } else if (res?.plain) {
        lyrics = {
          synced: false,
          lines: res.plain.split('\n').filter(Boolean).map(t => ({ displayTime: '--:--', timeMs: 0, text: t.trim() }))
        };
      } else {
        lyrics = null;
      }
    } catch {
      if (key === lastLyricsKey) lyrics = null;
    } finally {
      lyricsLoading = false;
    }
  }

  /** Index of the line being sung, or -1. */
  function activeLine() {
    if (!lyrics?.synced) return -1;
    const at = lyricPosition();
    for (let i = lyrics.lines.length - 1; i >= 0; i--) if (lyrics.lines[i].timeMs <= at && lyrics.lines[i].text?.trim()) return i;
    return -1;
  }
  let lastLrcPlayAt = 0;
  window.__lumadockLoadLyrics = loadLyrics;
  window.__lumadockGetLyrics = () => lyrics;
  window.__lumadockGetActiveLyric = () => {
    if (!inIsland) return null;
    if (spotifyState.is_playing) lastLrcPlayAt = performance.now();
    const recent = spotifyState.is_playing || (spotifyState.active && (performance.now() - lastLrcPlayAt) < 3500);
    const i = recent ? activeLine() : -1; if (i < 0) return null;
    // The lyrics say when a line starts, not when it ends: until the next one, but no longer than it takes to sing it.
    const { timeMs, text } = lyrics.lines[i], gap = (lyrics.lines[i + 1]?.timeMs ?? Infinity) - timeMs, sung = Math.min(gap, Math.max(900, text.length * 85));
    return { text, key: `${i}:${text}`, part: Math.max(0, Math.min(1, (lyricPosition() - timeMs) / sung)) };
  };
  api?.onMediaStateChanged?.(data => {
    const name = data?.cleanTitle || data?.title;
    if (name && data.active) loadLyrics(name, data.cleanArtist || data.artist, data.duration, data.video);
  });
  setInterval(() => { if (spotifyState.track?.name && !lyricsLoading) loadLyrics(spotifyState.track.name, spotifyState.track.artist, spotifyState.duration_ms, spotifyState.track.video); }, 1200);

  // ---- playlists ----
  const lists = { items: [], loading: false, needsAuth: false, note: '', open: null, tracks: [], tracksLoading: false, tracksNote: '' };
  async function loadPlaylists(force = false) {
    if (lists.loading && !force) return;
    lists.loading = true; if (force) lists.note = '';
    try {
      const r = await api.spotifyPlaylists?.(force);
      lists.items = Array.isArray(r?.playlists) ? r.playlists : [];
      lists.needsAuth = Boolean(r?.needsAuth || r?.needsReauth);
      lists.note = r?.error || (!lists.items.length && !lists.needsAuth ? st('noPlaylistCovers') : '');
    } catch (error) { lists.note = String(error?.message || '') || st('couldNotLoadPlaylists'); } finally { lists.loading = false; }
  }
  async function openPlaylist(id, force = false) {
    const list = lists.items.find(p => p.id === id); if (!list) return;
    if (lists.open?.id !== id) lists.tracks = [];
    lists.open = list; lists.tracksNote = ''; lists.tracksLoading = true;
    try {
      const r = await api.spotifyPlaylistTracks?.(id, Boolean(force));
      if (lists.open?.id !== id) return; // another list was opened meanwhile
      lists.tracks = Array.isArray(r?.tracks) ? r.tracks : [];
      lists.tracksNote = !r?.ok && r?.error ? r.error : lists.tracks.length ? '' : st('noPlayableTracks');
    } catch (error) { lists.tracksNote = String(error?.message || '') || st('couldNotLoadTracks'); } finally { if (lists.open?.id === id) lists.tracksLoading = false; }
  }
  async function playPlaylist(trackUri) {
    const list = lists.open; if (!list?.uri) return;
    window.__lumadockChime?.('pop');
    await api.spotifyPlayPlaylist?.(list.uri, list.external_url, trackUri).catch(() => {});
    setTimeout(() => refreshSpotify(), 300);
  }
  async function addFromClipboard() {
    const r = await api.spotifyAddPlaylistUrl?.({ fromClipboard: true }).catch(error => ({ ok: false, error: error?.message }));
    if (!r?.ok) { lists.note = r?.error || st('noPlaylistUrlClip'); return false; }
    lists.needsAuth = false; lists.note = ''; window.__lumadockChime?.('pop');
    await loadPlaylists(true); return true;
  }
  async function removePlaylist(id) { await api.spotifyRemoveCustomPlaylist?.(id).catch(() => {}); await loadPlaylists(true); }
  async function authorize() {
    lists.note = st('waitBrowserApproval');
    try { await api.spotifyReconnect?.(); lists.needsAuth = false; lists.note = ''; refreshSpotify(); } catch (error) { lists.note = String(error?.message || error || st('authFailed')); return; }
    await loadPlaylists(true);
  }
  let listsWanted = false; // loaded once you looked at them
  api?.onSpotifyAuthUpdated?.(() => { lists.needsAuth = false; refreshSpotify(); if (listsWanted) loadPlaylists(true); });

  // ---- devices (Spotify Connect) ----
  const devices = { items: [], loading: false, note: '' };
  const premium = (error, key) => (/403|premium/i.test(error || '') ? st(key) : error || '');
  async function loadDevices() {
    devices.loading = true; devices.note = '';
    try {
      const r = await api.spotifyDevices?.();
      devices.items = r?.devices || [];
      devices.note = r?.error ? premium(r.error, 'premiumRequiredDevices') : devices.items.length > 1 ? '' : st('noOtherDevices');
    } catch { devices.note = st('couldNotRetrieveDevices'); } finally { devices.loading = false; }
  }
  async function moveTo(id) {
    const d = devices.items.find(x => x.id === id); if (!d || d.active || id === 'local') return;
    devices.note = st('switchingTo', { name: d.name });
    const r = await api.spotifyTransfer?.(id).catch(error => ({ ok: false, error: error.message }));
    if (!r?.ok) { devices.note = premium(r?.error, 'premiumRequiredTransfer') || st('actionFailed'); return; }
    window.__lumadockChime?.('pop');
    await loadDevices(); setTimeout(() => refreshSpotify(), 250);
  }

  // ---- play, pause, skip, seek ----
  async function control(action) {
    window.dispatchEvent(new CustomEvent('lumadock:badge', { detail: 'dj' }));
    // Spotify's web side has no "toggle": say what is meant, so it also works when another device plays.
    if (action === 'toggle') action = spotifyState.is_playing ? 'pause' : 'play';
    if (action === 'play' || action === 'pause') {
      const at = position();
      spotifyState.is_playing = action === 'play'; spotifyState.progress_ms = at; spotifySyncAt = performance.now();
    }
    api.spotifyControl(action).catch(() => {});
    setTimeout(() => refreshSpotify(), 50);
    setTimeout(() => refreshSpotify(), 300);
  }
  window.__lumadockSpotifyControl = control;
  function seek(ms) {
    seekingTo = null;
    spotifyState.progress_ms = Math.max(0, Math.min(spotifyState.duration_ms || Infinity, Math.round(ms))); spotifySyncAt = performance.now();
    api.spotifySeek(spotifyState.progress_ms).catch(() => {});
    setTimeout(() => refreshSpotify(), 80); setTimeout(() => refreshSpotify(), 300);
  }

  // ---- swiping sideways skips: on the small island and on the Media page ----
  let lastSwipe = 0;
  function swipe(dir) {
    if (performance.now() - lastSwipe < 700) return; lastSwipe = performance.now();
    if (mode === 'compact') window.__lumadockFlash?.(dir > 0 ? st('nextTrack') : st('prevTrack'), 900);
    window.__lumadockKick?.(dir > 0 ? -0.05 : 0.05);
    control(dir > 0 ? 'next' : 'previous');
  }
  let drag = null, swallowClick = false, wheelX = 0, wheelAt = 0;
  const canSwipe = (x, y) => mode === 'compact' && spotifyConnected && spotifyState.track && inside(x, y, islandBounds);
  function wheelSwipe(e) {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    const now = performance.now(); if (now - wheelAt > 250) wheelX = 0; wheelAt = now; wheelX += e.deltaX;
    if (Math.abs(wheelX) > 90) { swipe(wheelX > 0 ? 1 : -1); wheelX = 0; }
  }
  canvas.addEventListener('pointerdown', e => { drag = canSwipe(e.clientX, e.clientY) ? { x: e.clientX, y: e.clientY } : null; });
  window.addEventListener('pointerup', e => {
    if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag = null;
    if (Math.abs(dx) > 48 && Math.abs(dy) < 36) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 60); swipe(dx < 0 ? 1 : -1); }
  });
  window.addEventListener('click', e => { if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  canvas.addEventListener('wheel', e => { if (canSwipe(e.clientX, e.clientY)) wheelSwipe(e); }, { passive: true });

  // ---- for the page ----
  window.__lumadockMedia = {
    connected: () => spotifyConnected, state: () => spotifyState, position,
    lyrics: () => lyrics, lyricsLoading: () => lyricsLoading, activeLine, lyricPosition,
    offset: () => offset, setOffset, inIsland: () => inIsland,
    setInIsland(on) { inIsland = Boolean(on); store('lumadock:lrc-enabled', inIsland ? '1' : '0'); },
    previewSeek(ms) { seekingTo = ms; }, seek, seekToLine(i) { const line = lyrics?.synced && lyrics.lines[i]; if (line) seek(line.timeMs - offset); },
    control, swipe, wheelSwipe,
    async connect() { try { await api.spotifyConnect(); } catch (error) { return String(error?.message || error); } refreshSpotify(); return ''; },
    lists, loadPlaylists(force) { listsWanted = true; return loadPlaylists(force); }, openPlaylist, closePlaylist() { lists.open = null; lists.tracks = []; }, playPlaylist, addFromClipboard, removePlaylist, authorize,
    devices, loadDevices, moveTo
  };
})();
