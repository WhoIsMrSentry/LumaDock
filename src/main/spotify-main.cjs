'use strict';
// Spotify: signing in (PKCE, in the browser), the player, devices and playlists. What plays on the computer itself
// comes from media-watch-main.cjs and works without an account.
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { app, clipboard, ipcMain, shell } = require('electron');
const i18n = require('../shared/i18n.cjs');
const media = require('./media-watch-main.cjs');
const { toIsland } = require('./mascot-window.cjs');
const { writeJson, readJson, readResponse, encryptString, decryptString } = require('./json-store.cjs');
const {
  DEFAULT_SPOTIFY_CLIENT_ID, getDefaultSpotifyClientId, isValidSpotifyClientId, hasSpotifyPlaylistScope, normalizeTrackMeta,
  classifySpotifyPlaylistsError, describeSpotifyForbidden, renderSpotifyCallbackHtml, parseSpotifyPlaylistInput,
  collectPagedSpotifyTracks, collectPagedSpotifyPlaylists
} = require('./spotify-helpers.cjs');

const SPOTIFY_CALLBACK_PORT = 8888;

const SPOTIFY_REDIRECT_URI =
  `http://127.0.0.1:${SPOTIFY_CALLBACK_PORT}/callback`;


const SPOTIFY_SCOPES = [
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
  'user-read-playback-position',
  'playlist-read-private',
  'playlist-read-collaborative'
].join(' ');


const SPOTIFY_TOKEN_FILE = () =>
  path.join(
    app.getPath('userData'),
    'spotify-tokens.json'
  );

const SPOTIFY_CONFIG_FILE = () =>
  path.join(
    app.getPath('userData'),
    'spotify-config.json'
  );

function getSpotifyClientId() {
  const envId = String(process.env.LUMADOCK_SPOTIFY_CLIENT_ID || '').trim();
  if (isValidSpotifyClientId(envId)) return envId;
  const saved = readJson(SPOTIFY_CONFIG_FILE());
  const custom = String(saved?.clientId || '').trim();
  if (isValidSpotifyClientId(custom)) return custom;
  return getDefaultSpotifyClientId() || DEFAULT_SPOTIFY_CLIENT_ID;
}

function isCustomSpotifyClientId() {
  const saved = readJson(SPOTIFY_CONFIG_FILE());
  const custom = String(saved?.clientId || '').trim();
  const baseId = getDefaultSpotifyClientId() || DEFAULT_SPOTIFY_CLIENT_ID;
  return isValidSpotifyClientId(custom) && custom !== baseId;
}

function setSpotifyClientId(clientId) {
  const trimmed = String(clientId || '').trim();
  const baseId = getDefaultSpotifyClientId() || DEFAULT_SPOTIFY_CLIENT_ID;
  if (!trimmed) {
    try { fs.unlinkSync(SPOTIFY_CONFIG_FILE()); } catch {}
    clearSpotifyTokens();
    playlistsCache = null;
    toIsland('spotify:auth-updated', { connected: false, isCustom: false });
    return { ok: true, clientId: getSpotifyClientId(), isCustom: false };
  }
  if (!isValidSpotifyClientId(trimmed)) {
    return { ok: false, error: i18n.t('spotify.errors.invalidClientId') };
  }
  writeJson(SPOTIFY_CONFIG_FILE(), { clientId: trimmed });
  clearSpotifyTokens();
  playlistsCache = null;
  const isCustom = trimmed !== baseId;
  toIsland('spotify:auth-updated', { connected: false, isCustom });
  return { ok: true, clientId: trimmed, isCustom };
}


let spotifyAuthPromise = null;
let spotifyRefreshPromise = null;
let spotifyRateLimitedUntil = 0;


// ============================================================
// SPOTIFY STORAGE
// ============================================================

function base64Url(
  buffer
) {
  return buffer
    .toString(
      'base64'
    )
    .replace(
      /\+/g,
      '-'
    )
    .replace(
      /\//g,
      '_'
    )
    .replace(
      /=+$/g,
      ''
    );
}


function saveSpotifyTokens(
  tokens
) {
  writeJson(
    SPOTIFY_TOKEN_FILE(),
    {
      encrypted:
        encryptString(
          JSON.stringify(
            tokens
          )
        )
    }
  );
}


function loadSpotifyTokens() {
  const saved =
    readJson(
      SPOTIFY_TOKEN_FILE()
    );


  if (
    !saved?.encrypted
  ) {
    return null;
  }


  const raw =
    decryptString(
      saved.encrypted
    );


  if (!raw) {
    return null;
  }


  try {
    const parsed = JSON.parse(
      raw
    );
    const activeId = getSpotifyClientId();
    if (!parsed || !activeId || parsed.clientId !== activeId) {
      if (activeId) clearSpotifyTokens();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}


function clearSpotifyTokens() {
  try {
    fs.unlinkSync(
      SPOTIFY_TOKEN_FILE()
    );

  } catch {}
}


// ============================================================
// SPOTIFY TOKEN
// ============================================================

async function exchangeSpotifyCode(
  code,
  verifier
) {
  const response =
    await fetch(
      'https://accounts.spotify.com/api/token',
      {
        method:
          'POST',

        headers: {
          'Content-Type':
            'application/x-www-form-urlencoded'
        },

        body:
          new URLSearchParams({
            client_id:
              getSpotifyClientId(),

            grant_type:
              'authorization_code',

            code,

            redirect_uri:
              SPOTIFY_REDIRECT_URI,

            code_verifier:
              verifier
          })
      }
    );


  const data =
    await readResponse(
      response
    );


  if (
    !response.ok
  ) {
    const detail = String(data?.error_description || data?.error || '');
    throw new Error(
      /redirect/i.test(detail)
        ? i18n.t('spotify.errors.redirectUriMismatch', { uri: SPOTIFY_REDIRECT_URI })
        : detail || i18n.t('spotify.errors.connectFailed')
    );
  }


  const tokens = {
    access_token:
      data.access_token,

    refresh_token:
      data.refresh_token,

    scope:
      String(data.scope || SPOTIFY_SCOPES),

    clientId:
      getSpotifyClientId(),

    expires_at:
      Date.now() +
      Number(
        data.expires_in ||
        3600
      ) *
      1000
  };


  saveSpotifyTokens(
    tokens
  );
  playlistsCache = null;

  toIsland('spotify:auth-updated', { connected: true, scope: tokens.scope });

  return tokens;
}


async function refreshSpotifyToken(
  current
) {
  if (
    !current?.refresh_token
  ) {
    clearSpotifyTokens();


    throw new Error(
      i18n.t('spotify.errors.sessionNeedsRefresh')
    );
  }


  const response =
    await fetch(
      'https://accounts.spotify.com/api/token',
      {
        method:
          'POST',

        headers: {
          'Content-Type':
            'application/x-www-form-urlencoded'
        },

        body:
          new URLSearchParams({
            client_id:
              getSpotifyClientId(),

            grant_type:
              'refresh_token',

            refresh_token:
              current.refresh_token
          })
      }
    );


  const data =
    await readResponse(
      response
    );


  if (
    !response.ok
  ) {
    if (
      data?.error ===
      'invalid_grant'
    ) {
      clearSpotifyTokens();
    }


    throw new Error(
      data?.error_description ||
      data?.error ||
      i18n.t('spotify.errors.refreshFailed')
    );
  }


  const next = {
    ...current,

    access_token:
      data.access_token,

    refresh_token:
      data.refresh_token ||
      current.refresh_token,

    scope:
      data.scope ||
      current.scope ||
      SPOTIFY_SCOPES,

    clientId:
      getSpotifyClientId(),

    expires_at:
      Date.now() +
      Number(
        data.expires_in ||
        3600
      ) *
      1000
  };


  saveSpotifyTokens(
    next
  );


  return next;
}


async function spotifyToken(
  forceRefresh =
    false
) {
  let current =
    loadSpotifyTokens();


  if (!current) {
    return null;
  }


  if (
    forceRefresh ||
    !current.access_token ||
    Date.now() >=
      Number(
        current.expires_at ||
        0
      ) -
      60000
  ) {
    if (
      !spotifyRefreshPromise
    ) {
      spotifyRefreshPromise =
        refreshSpotifyToken(
          current
        );
    }


    try {
      current =
        await spotifyRefreshPromise;

    } finally {
      spotifyRefreshPromise =
        null;
    }
  }


  return (
    current?.access_token ||
    null
  );
}


// ============================================================
// SPOTIFY CONNECT
// ============================================================

async function spotifyConnect(options = {}) {
  const clientId = getSpotifyClientId();
  if (!isValidSpotifyClientId(clientId)) {
    throw new Error(i18n.t('spotify.errors.setClientIdFirst'));
  }
  const existing = loadSpotifyTokens();
  const force = Boolean(options?.force) || (Boolean(existing?.refresh_token) && !hasSpotifyPlaylistScope(existing));
  if (
    !force &&
    existing?.refresh_token
  ) {
    return {
      ok: true,
      connected: true,
      scope: existing.scope || ''
    };
  }


  if (
    spotifyAuthPromise
  ) {
    return spotifyAuthPromise;
  }


  spotifyAuthPromise =
    new Promise(
      (
        resolve,
        reject
      ) => {
        const verifier =
          base64Url(
            crypto.randomBytes(
              64
            )
          );


        const challenge =
          base64Url(
            crypto
              .createHash(
                'sha256'
              )
              .update(
                verifier
              )
              .digest()
          );


        const state =
          base64Url(
            crypto.randomBytes(
              24
            )
          );


        let finished =
          false;


        const finish = (
          fn,
          value
        ) => {
          if (
            finished
          ) {
            return;
          }


          finished =
            true;


          clearTimeout(
            timeout
          );


          try {
            server.close();
          } catch {}


          fn(
            value
          );
        };


        const server =
          http.createServer(
            async (
              req,
              res
            ) => {
              try {
                const url =
                  new URL(
                    req.url,
                    SPOTIFY_REDIRECT_URI
                  );


                if (url.pathname === '/favicon.ico') {
                  res.writeHead(204);
                  res.end();
                  return;
                }

                if (
                  url.pathname !== '/callback' &&
                  url.pathname !== '/callback/'
                ) {
                  res.writeHead(
                    404
                  );

                  res.end();

                  return;
                }


                if (
                  url.searchParams.get(
                    'state'
                  ) !==
                    state
                ) {
                  throw new Error(
                    i18n.t('spotify.errors.invalidCallback')
                  );
                }


                const oauthError =
                  url.searchParams.get(
                    'error'
                  );


                if (
                  oauthError
                ) {
                  throw new Error(
                    i18n.t('spotify.errors.authCancelled')
                  );
                }


                const code =
                  url.searchParams.get(
                    'code'
                  );


                if (!code) {
                  throw new Error(
                    i18n.t('spotify.errors.noAuthCode')
                  );
                }


                await exchangeSpotifyCode(
                  code,
                  verifier
                );


                res.writeHead(
                  200,
                  {
                    'Content-Type':
                      'text/html; charset=utf-8'
                  }
                );


                res.end(renderSpotifyCallbackHtml(true));


                finish(
                  resolve,
                  {
                    ok: true,
                    connected: true
                  }
                );

              } catch (error) {
                try {
                  res.writeHead(
                    400,
                    {
                      'Content-Type':
                        'text/html; charset=utf-8'
                    }
                  );


                  res.end(renderSpotifyCallbackHtml(false, error?.message));

                } catch {}


                finish(
                  reject,
                  error
                );
              }
            }
          );


        const timeout =
          setTimeout(
            () => {
              finish(
                reject,

                new Error(
                  i18n.t('spotify.errors.authTimedOut', { uri: SPOTIFY_REDIRECT_URI })
                )
              );
            },

            180000
          );


        server.on(
          'error',

          error => {
            // The redirect URI registered at Spotify names this exact port, so another port cannot be used.
            finish(
              reject,
              error?.code === 'EADDRINUSE' || error?.code === 'EACCES'
                ? new Error(i18n.t('spotify.errors.callbackPortInUse', { port: SPOTIFY_CALLBACK_PORT }))
                : error
            );
          }
        );


        server.listen(
          SPOTIFY_CALLBACK_PORT,
          '127.0.0.1',

          async () => {
            const url =
              new URL(
                'https://accounts.spotify.com/authorize'
              );


            url.search =
              new URLSearchParams({
                client_id:
                  getSpotifyClientId(),

                response_type:
                  'code',

                redirect_uri:
                  SPOTIFY_REDIRECT_URI,

                scope:
                  SPOTIFY_SCOPES,

                code_challenge_method:
                  'S256',

                code_challenge:
                  challenge,

                state,

                ...(force ? { show_dialog: 'true' } : {})
              }).toString();


            try {
              await shell.openExternal(
                url.toString()
              );

            } catch (error) {
              finish(
                reject,
                error
              );
            }
          }
        );
      }
    );


  try {
    return await spotifyAuthPromise;

  } finally {
    spotifyAuthPromise =
      null;
  }
}


// ============================================================
// SPOTIFY API
// ============================================================

async function spotifyApi(
  route,
  options = {},
  retried = false
) {
  if (
    Date.now() <
    spotifyRateLimitedUntil
  ) {
    throw new Error(
      i18n.t('spotify.errors.rateLimited')
    );
  }


  const token =
    await spotifyToken(
      retried
    );


  if (!token) {
    throw new Error(
      i18n.t('spotify.errors.notConnected')
    );
  }


  const response =
    await fetch(
      `https://api.spotify.com${route}`,
      {
        ...options,

        signal: options.signal || AbortSignal.timeout(1800),

        headers: {
          Authorization:
            `Bearer ${token}`,

          ...(
            options.headers ||
            {}
          )
        }
      }
    );


  if (
    response.status ===
      401 &&
    !retried
  ) {
    await spotifyToken(
      true
    );


    return spotifyApi(
      route,
      options,
      true
    );
  }


  if (
    response.status ===
    429
  ) {
    const seconds =
      Number(
        response.headers.get(
          'retry-after'
        ) ||
        2
      );


    spotifyRateLimitedUntil =
      Date.now() +
      seconds *
      1000;


    throw new Error(
      i18n.t('spotify.errors.rateLimited')
    );
  }


  if (
    response.status ===
    204
  ) {
    return null;
  }


  const data =
    await readResponse(
      response
    );


  if (
    !response.ok
  ) {
    const plainErr = typeof data === 'string' ? data.trim().slice(0, 140) : '';
    const rawMessage =
      data?.error?.message ||
      plainErr ||
      `Spotify HTTP ${response.status}`;
    const friendly = response.status === 403
      ? describeSpotifyForbidden(
          `${rawMessage} ${data?.error?.reason || ''}`,
          { isCustom: isCustomSpotifyClientId(), redirectUri: SPOTIFY_REDIRECT_URI }
        )
      : '';
    const err = new Error(friendly || rawMessage);
    err.status = response.status;
    if (friendly) err.friendly = true;
    throw err;
  }


  return data;
}


// ============================================================
// SPOTIFY STATE
// ============================================================

async function getSpotifyState() {
  const playing = media.latest();
  const localMedia = playing?.active && playing.title ? playing : null;

  // 1. Instant local Windows GSMTC session (0ms latency, zero rate limits, no hangs)
  if (localMedia) {
    const clean = normalizeTrackMeta(localMedia.title, localMedia.artist);
    return {
      ok: true,
      connected: true,
      active: true,
      is_playing: Boolean(localMedia.is_playing),
      progress_ms: media.positionNow(),
      duration_ms: Number(localMedia.duration || 0),
      rate: localMedia.rate ?? 1,
      track: {
        id: 'local-' + Buffer.from(localMedia.title).toString('hex').slice(0, 12),
        uri: '',
        video: Boolean(localMedia.video),
        name: clean.title || localMedia.title,
        artist: clean.artist || localMedia.artist || i18n.t('spotify.fallbackArtist'),
        image_url: media.imageOf(localMedia),
        source: localMedia.appLabel || localMedia.source || 'Spotify'
      },
      device: {
        id: 'local',
        name: os.hostname(),
        type: 'Computer',
        active: true,
        volume: null,
        here: true
      }
    };
  }

  const hasTokens = Boolean(loadSpotifyTokens());
  if (!hasTokens) {
    return {
      ok: true,
      connected: false,
      active: false
    };
  }

  try {
    let data = null;
    try {
      data = await spotifyApi('/v1/me/player?additional_types=track,episode');
    } catch {}

    // Fallback: if /v1/me/player returns 204 or no item, try /v1/me/player/currently-playing
    if (!data || !data.item) {
      try {
        const cp = await spotifyApi('/v1/me/player/currently-playing?additional_types=track,episode');
        if (cp && cp.item) {
          data = cp;
        }
      } catch {}
    }

    // Fallback to local Windows media session if Spotify Web API has no track
    if ((!data || !data.item) && localMedia) {
      const cover = media.coverOf(localMedia.title, localMedia.artist);
      return {
        ok: true,
        connected: true,
        active: true,
        is_playing: Boolean(localMedia.is_playing),
        progress_ms: Number(localMedia.position || 0),
        duration_ms: Number(localMedia.duration || 0),
        track: {
          id: 'local-' + Buffer.from(localMedia.title).toString('hex').slice(0, 12),
          uri: '',
          name: localMedia.title,
          artist: localMedia.artist || 'Spotify',
          image_url: cover || ''
        },
        device: {
          id: 'local',
          name: os.hostname(),
          type: 'Computer',
          active: true,
          volume: null,
          here: true
        }
      };
    }

    if (!data || !data.item) {
      return {
        ok: true,
        connected: true,
        active: false,
        is_playing: false,
        progress_ms: 0,
        duration_ms: 0,
        track: null
      };
    }

    const item = data.item;
    const images = item.album?.images || item.images || item.show?.images || [];

    return {
      ok: true,
      connected: true,
      active: true,
      is_playing: Boolean(data.is_playing),
      progress_ms: Number(data.progress_ms || 0),
      duration_ms: Number(item.duration_ms || 0),
      track: {
        id: item.id || '',
        uri: item.uri || '',
        name: item.name || 'Spotify',
        artist: item.artists?.map(a => a.name).join(', ') || item.show?.name || '',
        image_url: images?.[0]?.url || ''
      },
      device: spotifyDevice(data.device)
    };
  } catch (error) {
    if (localMedia) {
      const cover = media.coverOf(localMedia.title, localMedia.artist);
      return {
        ok: true,
        connected: true,
        active: true,
        is_playing: Boolean(localMedia.is_playing),
        progress_ms: Number(localMedia.position || 0),
        duration_ms: Number(localMedia.duration || 0),
        track: {
          id: 'local-' + Buffer.from(localMedia.title).toString('hex').slice(0, 12),
          uri: '',
          name: localMedia.title,
          artist: localMedia.artist || 'Spotify',
          image_url: cover || ''
        },
        device: {
          id: 'local',
          name: os.hostname(),
          type: 'Computer',
          active: true,
          volume: null,
          here: true
        }
      };
    }
    return {
      ok: false,
      connected: true,
      active: false,
      error: error.message
    };
  }
}

// One Spotify Connect device, and whether it is this PC (the Spotify app here, or a web player here).
function spotifyDevice(device) {
  if (!device) return null;
  const name = String(device.name || ''), type = String(device.type || '');
  const here = type === 'Computer' && (name.toLowerCase() === os.hostname().toLowerCase() || /^web player/i.test(name));
  return { id: String(device.id || ''), name, type, active: Boolean(device.is_active), volume: Number.isFinite(device.volume_percent) ? device.volume_percent : null, here };
}

// Spotify Connect: your devices, and moving the music to another one (like the speaker button in Spotify).
async function spotifyDevices() {
  const localDev = {
    id: 'local',
    name: os.hostname(),
    type: 'Computer',
    active: true,
    volume: 100,
    here: true
  };
  try {
    const data = await spotifyApi('/v1/me/player/devices');
    const devs = (data?.devices || []).filter(d => d.id && !d.is_restricted).map(spotifyDevice);
    if (!devs.some(d => d.here)) {
      devs.unshift(localDev);
    }
    return { ok: true, devices: devs };
  } catch (error) {
    return {
      ok: true,
      devices: [localDev],
      error: /403|premium/i.test(error.message)
        ? i18n.t('spotify.premiumRequiredDevices')
        : error.message
    };
  }
}

async function spotifyTransfer(id) {
  if (id === 'local') return { ok: true };
  if (typeof id !== 'string' || !/^[\w-]{6,80}$/.test(id)) return { ok: false, error: i18n.t('status.unknown') };
  try {
    await spotifyApi('/v1/me/player', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device_ids: [id], play: true }) });
    return { ok: true };
  } catch (error) {
    const isPremium = /premium|403/i.test(error.message);
    return { ok: false, error: isPremium ? i18n.t('spotify.premiumRequiredTransfer') : error.message };
  }
}


// ============================================================
// SPOTIFY CONTROL
// ============================================================

async function spotifyControl(action) {
  if (action === 'open') {
    try {
      await shell.openExternal('spotify:');
    } catch {
      await shell.openExternal('https://open.spotify.com/');
    }
    return { ok: true };
  }

  const playing = media.latest();
  if (playing && (action === 'play' || action === 'pause')) Object.assign(playing, { position: media.positionNow(), at: Date.now(), is_playing: action === 'play' });

  // 1. Instant local Windows session control via command file
  media.command(action);

  // 2. Background sync to Spotify Web API
  const commands = {
    play: ['/v1/me/player/play', 'PUT'],
    pause: ['/v1/me/player/pause', 'PUT'],
    next: ['/v1/me/player/next', 'POST'],
    previous: ['/v1/me/player/previous', 'POST']
  };

  const command = commands[action];
  if (command && !videoHere()) {
    spotifyApi(command[0], { method: command[1] }).catch(() => {});
  }

  return { ok: true };
}

/** A video on this computer is what the buttons are for: Spotify on your phone does not start with it. */
const videoHere = () => Boolean(media.latest()?.active && media.latest().video);

async function spotifySeek(positionMs) {
  const safePosition = Math.max(0, Math.round(Number(positionMs) || 0));
  const playing = media.latest();
  if (playing) Object.assign(playing, { position: safePosition, at: Date.now() });
  // 1. Instant local Windows session seek
  media.command('seek ' + safePosition);
  // 2. Background sync to Spotify Web API
  if (!videoHere()) spotifyApi(`/v1/me/player/seek?position_ms=${safePosition}`, { method: 'PUT' }).catch(() => {});
  return { ok: true };
}

// ============================================================
// SPOTIFY PLAYLISTS (Cover-Only Browser & Player)
// ============================================================

let playlistsCache = null;

const SPOTIFY_CUSTOM_PLAYLISTS_FILE = () =>
  path.join(app.getPath('userData'), 'spotify-custom-playlists.json');

function loadCustomPlaylists() {
  const saved = readJson(SPOTIFY_CUSTOM_PLAYLISTS_FILE());
  return Array.isArray(saved) ? saved.filter(p => p && p.id && p.uri && p.image_url) : [];
}

function saveCustomPlaylists(list) {
  try {
    writeJson(SPOTIFY_CUSTOM_PLAYLISTS_FILE(), Array.isArray(list) ? list.slice(0, 32) : []);
  } catch {}
}

function mergePlaylists(customList, apiList = []) {
  const seen = new Set();
  const out = [];
  for (const item of [...customList, ...apiList]) {
    if (!item?.uri || seen.has(item.uri)) continue;
    seen.add(item.uri);
    out.push(item);
  }
  return out;
}

async function addCustomSpotifyPlaylist(payload = {}) {
  const rawInput = payload?.fromClipboard ? clipboard.readText() : payload?.url;
  const parsed = parseSpotifyPlaylistInput(rawInput);
  if (!parsed) {
    return {
      ok: false,
      error: payload?.fromClipboard
        ? i18n.t('spotify.errors.invalidPlaylistClip')
        : i18n.t('spotify.errors.invalidPlaylistUrl')
    };
  }
  try {
    const oembedRes = await fetch(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(parsed.url)}`,
      { signal: AbortSignal.timeout(4500), headers: { 'User-Agent': 'LumaDock/1.2.0' } }
    );
    if (!oembedRes.ok) {
      return { ok: false, error: i18n.t('spotify.errors.oembedHttpError', { status: oembedRes.status }) };
    }
    const meta = await oembedRes.json();
    const imageUrl = String(meta?.thumbnail_url || '').trim();
    if (!imageUrl) {
      return { ok: false, error: i18n.t('spotify.errors.noPlaylistCoverFound') };
    }
    const item = {
      id: parsed.id,
      name: String(meta?.title || 'Spotify Playlist').trim(),
      uri: parsed.uri,
      image_url: imageUrl,
      external_url: parsed.url,
      tracks_total: 0,
      custom: true
    };
    const next = [item, ...loadCustomPlaylists().filter(p => p.id !== parsed.id)];
    saveCustomPlaylists(next);
    playlistsCache = null;
    return { ok: true, playlist: item, customPlaylists: next };
  } catch (err) {
    return { ok: false, error: err?.message || i18n.t('spotify.errors.coverLoadFailed') };
  }
}

function removeCustomSpotifyPlaylist(id) {
  const cleanId = String(id || '').trim();
  const next = loadCustomPlaylists().filter(p => p.id !== cleanId);
  saveCustomPlaylists(next);
  playlistsCache = null;
  return { ok: true, customPlaylists: next };
}

async function spotifyPlaylists(force = false) {
  const custom = loadCustomPlaylists();
  const tokens = loadSpotifyTokens();
  if (!tokens?.access_token && !tokens?.refresh_token) {
    if (custom.length) {
      return { ok: true, playlists: custom, customOnly: true };
    }
    return { ok: false, needsAuth: true, playlists: [] };
  }
  if (!hasSpotifyPlaylistScope(tokens)) {
    if (custom.length) {
      return { ok: true, playlists: custom, partialError: i18n.t('spotify.errors.missingPlaylistScope') };
    }
    return { ok: false, needsReauth: true, playlists: [], error: i18n.t('spotify.errors.missingPlaylistScopeReauth') };
  }
  if (!force && playlistsCache && Date.now() - playlistsCache.at < 60000) {
    return { ok: true, playlists: mergePlaylists(custom, playlistsCache.items) };
  }
  try {
    const items = await collectPagedSpotifyPlaylists(
      route => spotifyApi(route, { signal: AbortSignal.timeout(5000) }),
      { pageLimit: 50, maxPlaylists: 250 }
    );
    playlistsCache = { at: Date.now(), items };
    return { ok: true, playlists: mergePlaylists(custom, items) };
  } catch (error) {
    const classified = classifySpotifyPlaylistsError(error, playlistsCache?.items || []);
    if (custom.length) {
      return { ok: true, playlists: mergePlaylists(custom, playlistsCache?.items || []), partialError: classified.error };
    }
    return classified;
  }
}

const playlistTracksCache = new Map();

async function spotifyPlaylistTracks(playlistId, force = false) {
  const id = String(typeof playlistId === 'object' ? playlistId?.id : playlistId || '').trim();
  const bypassCache = Boolean(force || (typeof playlistId === 'object' && playlistId?.force));
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) {
    return { ok: false, tracks: [], total: 0, error: i18n.t('spotify.errors.invalidPlaylistId') };
  }
  const cached = playlistTracksCache.get(id);
  if (!bypassCache && cached && Date.now() - cached.at < 60000) {
    return {
      ok: true,
      tracks: cached.items,
      total: cached.total || cached.items.length,
      partial: Boolean(cached.partial),
      truncated: Boolean(cached.truncated)
    };
  }
  try {
    const result = await collectPagedSpotifyTracks(
      route => spotifyApi(route, { signal: AbortSignal.timeout(6000) }),
      id,
      { pageLimit: 100, maxTracks: 2000 }
    );
    playlistTracksCache.set(id, {
      at: Date.now(),
      items: result.tracks,
      total: result.total,
      partial: result.partial,
      truncated: result.truncated
    });
    return {
      ok: true,
      tracks: result.tracks,
      total: result.total,
      partial: result.partial,
      truncated: result.truncated
    };
  } catch (error) {
    return {
      ok: false,
      tracks: cached?.items || [],
      total: cached?.total || cached?.items?.length || 0,
      error: error?.message || i18n.t('spotify.errors.tracksFetchFailed')
    };
  }
}

async function spotifyPlayPlaylist(payload) {
  const uri = String(payload?.uri || '').trim();
  const extUrl = String(payload?.url || '').trim();
  const offsetUri = String(payload?.offsetUri || '').trim();
  const validOffset = /^spotify:(?:track|episode):[A-Za-z0-9]+$/.test(offsetUri) ? offsetUri : '';
  if (!/^spotify:playlist:[A-Za-z0-9]+$/.test(uri)) {
    return { ok: false, error: i18n.t('spotify.errors.invalidPlaylistUri') };
  }
  try {
    const body = validOffset
      ? { context_uri: uri, offset: { uri: validOffset } }
      : { context_uri: uri };
    await spotifyApi('/v1/me/player/play', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return { ok: true, method: 'api' };
  } catch (error) {
    // Open in desktop Spotify app when Spotify Free or no remote active device is available.
    try {
      await shell.openExternal(validOffset || uri);
      return { ok: true, method: 'uri', fallback: true, note: error?.message };
    } catch {
      if (/^https:\/\/open\.spotify\.com\/playlist\//.test(extUrl)) {
        await shell.openExternal(extUrl).catch(() => {});
        return { ok: true, method: 'web', fallback: true };
      }
      return { ok: false, error: error?.message || i18n.t('spotify.errors.playlistOpenFailed') };
    }
  }
}


// A cover iTunes does not know: ask Spotify, when signed in.
media.setCoverSearch(async track => {
  if (!loadSpotifyTokens()) return '';
  const q = encodeURIComponent(`track:${track.title} artist:${track.artist || ''}`);
  const data = await spotifyApi(`/v1/search?type=track&q=${q}&limit=1`);
  return data?.tracks?.items?.[0]?.album?.images?.[0]?.url || '';
});


// ============================================================
// SPOTIFY IPC
// ============================================================

ipcMain.handle('spotify:connect', (_event, options) => spotifyConnect(options));
ipcMain.handle('spotify:disconnect', () => {
  clearSpotifyTokens();
  playlistsCache = null;
  return { ok: true };
});
ipcMain.handle('spotify:get-state', () => getSpotifyState());
ipcMain.handle('spotify:control', (_event, action) => spotifyControl(action));
ipcMain.handle('spotify:seek', (_event, positionMs) => spotifySeek(positionMs));
ipcMain.handle('spotify:devices', () => spotifyDevices()); // Spotify Connect: where it can play
ipcMain.handle('spotify:transfer', (_event, id) => spotifyTransfer(id));
ipcMain.handle('spotify:playlists', (_event, force) => spotifyPlaylists(Boolean(force)));
ipcMain.handle('spotify:playlist-tracks', (_event, id, force) => spotifyPlaylistTracks(id, Boolean(force)));
ipcMain.handle('spotify:play-playlist', (_event, payload) => spotifyPlayPlaylist(payload));
ipcMain.handle('spotify:add-playlist-url', (_event, payload) => addCustomSpotifyPlaylist(payload));
ipcMain.handle('spotify:remove-custom-playlist', (_event, id) => removeCustomSpotifyPlaylist(id));
ipcMain.handle('spotify:get-config', () => {
  const tokens = loadSpotifyTokens();
  const activeId = getSpotifyClientId();
  return {
    clientId: activeId,
    hasClientId: isValidSpotifyClientId(activeId),
    isCustom: isCustomSpotifyClientId(),
    connected: Boolean(tokens?.refresh_token),
    scope: tokens?.scope || '',
    hasPlaylistScope: Boolean(tokens?.refresh_token && hasSpotifyPlaylistScope(tokens)),
    customPlaylists: loadCustomPlaylists()
  };
});
ipcMain.handle('spotify:set-client-id', (_event, clientId) => setSpotifyClientId(clientId));
