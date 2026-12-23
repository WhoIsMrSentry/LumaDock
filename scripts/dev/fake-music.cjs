'use strict';
// A made-up song, playlists and devices for the isolated app (island.cjs). Every Spotify and media channel is
// answered here, so neither the network nor the music that really plays on this computer is touched.
const cover = (a, b, shape) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/>${shape}</svg>`);
const COVERS = [
  cover('#ff7a3d', '#5b1a8f', '<circle cx="150" cy="160" r="70" fill="#ffd9a0"/><path d="M0 215q75-40 150 0t150 0v85H0z" fill="#2a0f4d"/>'),
  cover('#1fb6a6', '#0b2a4a', '<path d="M40 230 130 90l55 85 30-40 60 95z" fill="#d7fff4" opacity=".85"/>'),
  cover('#f7c948', '#d64550', '<rect x="80" y="80" width="140" height="140" rx="26" fill="#fff" opacity=".85" transform="rotate(18 150 150)"/>'),
  cover('#5b7cfa', '#1c1147', '<circle cx="110" cy="120" r="44" fill="#fff" opacity=".9"/><circle cx="190" cy="190" r="70" fill="#9db1ff" opacity=".6"/>')
];
const LINES = ['Lights come on along the quiet street', 'I count the windows, one by one', 'Your name is written in the morning steam', 'And I am almost, almost home', 'Hold on, hold on, the night is thin', 'We leave the door a little open', 'So all the little lights get in', 'So all the little lights get in', 'Paper boats across the kitchen floor', 'We sail them out before the rain'];
const lyrics = { ok: true, synced: true, lines: LINES.map((text, i) => ({ timeMs: 2000 + i * 3000, displayTime: '', text })) };
const song = (more = {}) => ({ connected: true, active: true, is_playing: true, progress_ms: 12000, duration_ms: 201000, track: { id: 't1', name: 'Little Lights', artist: 'Paper Harbour', image_url: COVERS[0] }, device: { name: 'Studio PC', here: true }, ...more });
const NAMES = ['Night drive', 'Focus', 'Sunday kitchen', 'Rain', 'Running', 'Old favourites', 'Piano', 'Road trip', 'Lo-fi', 'New finds', 'Acoustic', 'Party'];
const playlists = { ok: true, playlists: NAMES.map((name, i) => ({ id: 'p' + i, uri: 'spotify:playlist:p' + i, name, image_url: COVERS[i % COVERS.length], custom: i === 3 })) };
const tracks = { ok: true, tracks: Array.from({ length: 14 }, (_, i) => ({ uri: 'spotify:track:' + i, name: ['Little Lights', 'Harbour Road', 'Glass Garden', 'Slow Orbit'][i % 4], artist: ['Paper Harbour', 'Mira Vale'][i % 2], duration_ms: 150000 + i * 7000, image_url: COVERS[i % 4] })) };
const devices = { ok: true, devices: [{ id: 'local', name: 'Studio PC', type: 'Computer', active: true, here: true }, { id: 'phone01', name: 'Phone', type: 'Smartphone' }, { id: 'speaker1', name: 'Kitchen speaker', type: 'Speaker' }] };

async function fakeMusic(app, answers = {}) {
  await app.main("const { BrowserWindow } = require('electron'); for (const w of BrowserWindow.getAllWindows()) { const c = w.webContents, send = c.send.bind(c); c.send = (channel, ...a) => (channel.startsWith('media:') ? undefined : send(channel, ...a)); }");
  await app.stub({
    'spotify:get-state': song(), 'spotify:lyrics': lyrics, 'spotify:playlists': playlists, 'spotify:playlist-tracks': tracks, 'spotify:devices': devices,
    'spotify:control': { ok: true }, 'spotify:seek': { ok: true }, 'spotify:transfer': { ok: true }, 'spotify:play-playlist': { ok: true },
    'spotify:add-playlist-url': { ok: false, error: 'No link' }, 'spotify:remove-custom-playlist': { ok: true }, 'spotify:connect': { ok: true }, ...answers
  });
  await app.eval('await refreshSpotify()');
}
module.exports = { fakeMusic, song, lyrics, playlists, tracks, devices };
