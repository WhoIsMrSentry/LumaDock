'use strict';
// Lyrics that belong to what plays, at the place where it plays: src/main/song-match.cjs, lyrics-main.cjs, src/ui/song-clock.js, media-watch.ps1.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');
const M = require('../src/main/song-match.cjs');
const S = require('../src/ui/song-clock.js');
const ROOT = path.join(__dirname, '..');

const video = (title, artist, seconds) => ({ title, artist, seconds, video: true });
const rec = (artistName, trackName, duration, more = {}) => ({ artistName, trackName, duration, syncedLyrics: '[00:01.00]la', plainLyrics: 'la', ...more });

test('a video title is recognised as its song, and only as its song', () => {
  const same = (a, t, playing) => M.sameSong({ artist: a, title: t }, playing);
  assert.ok(same('Tarkan', 'Kuzu Kuzu', video('Tarkan - Kuzu Kuzu', 'netd müzik')), 'the channel is somebody else');
  assert.ok(same('Rick Astley', 'Never Gonna Give You Up', video('Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)', 'Rick Astley')));
  assert.ok(same('Michael Jackson', 'Thriller', video('Michael Jackson - Thriller (Official 4K Video)', 'michaeljacksonVEVO')));
  assert.ok(same('Duman', 'Senden Daha Güzel', video('Senden Daha Guzel', 'Duman - Topic')), 'without Turkish letters');
  assert.ok(same('Queen', 'Bohemian Rhapsody - Remastered 2011', { title: 'Bohemian Rhapsody', artist: 'Queen' }));
  assert.ok(same('Müslüm Gürses', 'Nilüfer', video('Müslüm Gürses Nilüfer', 'Eski Plaklar')), 'nothing between the two');
  assert.ok(!same('Tarkan', 'Şımarık', video('Tarkan - Kuzu Kuzu', 'netd müzik')), 'another song of the same singer');
  assert.ok(!same('Somebody', 'Kuzu Kuzu', video('Tarkan - Kuzu Kuzu', 'netd müzik')), 'the same name by another singer');
  assert.ok(!same('Zoo', 'Me', video('Me at the zoo', 'jawed', 19)));
  assert.ok(!same('Elden', 'Ring', video('Elden Ring - Official Gameplay Reveal', 'IGN', 180)));
  assert.ok(!same('Lofi Girl', 'Snowman', video('Lofi hip hop radio - beats to relax/study to', 'Lofi Girl')));
});

test('times are only used for the same recording; another one shows the words', () => {
  const found = [rec('twenty one pilots', 'Paladin Strait', 389), rec('twenty one pilots', 'Paladin Strait', 410)];
  const concert = M.pickLyrics(found, video('Twenty One Pilots - Paladin Strait (Live in Columbus)', 'twenty one pilots', 389));
  assert.equal(concert.timed, null, 'a concert, although it is just as long'); assert.ok(concert.text);
  assert.equal(M.pickLyrics(found, video('Twenty One Pilots - Paladin Strait (Official Video)', 'twenty one pilots', 409)).timed.duration, 410, 'the nearest length');
  assert.equal(M.pickLyrics(found, video('Twenty One Pilots - Paladin Strait', 'twenty one pilots', 398)).timed, null, 'a video with a longer beginning');
  assert.equal(M.pickLyrics(found, video('Twenty One Pilots - Paladin Strait', 'twenty one pilots', 0)).timed, null, 'the length is not known yet');
  assert.equal(M.pickLyrics(found, { title: 'Paladin Strait', artist: 'Twenty One Pilots', seconds: 0 }).timed.duration, 389, 'a music program names it exactly');
  assert.deepEqual(M.pickLyrics([rec('Somebody', 'Else', 389)], video('Me at the zoo', 'jawed', 389)), { timed: null, text: null });
  assert.deepEqual(M.pickLyrics(null, video('x', 'y', 1)), { timed: null, text: null });
});

test('what is asked for a video: artist and song from the title first, then the channel', () => {
  assert.deepEqual(M.guesses('Tarkan - Kuzu Kuzu (Official Video)', 'netd müzik'), [{ title: 'Kuzu Kuzu', artist: 'Tarkan' }, { title: 'Tarkan', artist: 'Kuzu Kuzu' }, { title: 'Tarkan', artist: 'netd' }]);
  assert.deepEqual(M.guesses('Yağmurlar', 'Şebnem Ferah - Topic'), [{ title: 'Yağmurlar', artist: 'Şebnem Ferah' }]);
});

// lyrics-main.cjs with a pretended LRCLIB
function lyricsApp(answer, saved) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-lyrics-')), file = path.join(dir, 'lyrics-cache.json'), asked = []; let handler;
  if (saved) fs.writeFileSync(file, JSON.stringify(saved));
  const load = Module._load, main = path.join(ROOT, 'src', 'main', 'lyrics-main.cjs'), real = globalThis.fetch;
  Module._load = function (id, ...rest) { return id === 'electron' ? { app: { getVersion: () => '0', getPath: () => dir, on() {} }, ipcMain: { handle: (_n, f) => { handler = f; } } } : load.call(this, id, ...rest); };
  delete require.cache[require.resolve(main)];
  try { require(main); } finally { Module._load = load; delete require.cache[require.resolve(main)]; }
  globalThis.fetch = async url => { const u = new URL(url); asked.push(u.pathname.split('/').pop()); const a = answer(u); return new Response(JSON.stringify(a.body ?? null), { status: a.status || 200 }); };
  return { ask: q => handler(null, q), asked, file, close() { globalThis.fetch = real; fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('wrong lyrics that older versions kept are gone, right ones are kept with their length', async t => {
  const old = { 'live in columbus:::twenty one pilots': { ok: true, synced: true, lines: [{ timeMs: 1, text: 'wrong' }] } };
  const app = lyricsApp(u => ({ body: u.pathname.endsWith('/get') ? null : [rec('Paper Harbour', 'Little Lights', 201)], status: u.pathname.endsWith('/get') ? 404 : 200 }), old);
  t.after(app.close);
  assert.equal((await app.ask({ title: 'Live in Columbus', artist: 'twenty one pilots', duration: 1000, video: true })).ok, false);
  const good = { title: 'Paper Harbour - Little Lights', artist: 'Some Channel', duration: 201000, video: true };
  assert.equal((await app.ask(good)).synced, true);
  const n = app.asked.length; await app.ask(good); assert.equal(app.asked.length, n, 'not asked twice');
  const longer = await app.ask({ ...good, duration: 260000 });
  assert.deepEqual([longer.ok, longer.synced, longer.lines, longer.plain], [true, false, [], 'la'], 'the same title with another length: only the words');
  const kept = JSON.parse(fs.readFileSync(app.file, 'utf8'));
  assert.equal(kept.version, 2); assert.equal(Object.keys(kept.songs).length, 2);
});

test('a service that is too busy is left alone, and is not taken for "no lyrics"', async t => {
  const app = lyricsApp(() => ({ status: 429 })); t.after(app.close);
  assert.equal((await app.ask({ title: 'Little Lights', artist: 'Paper Harbour', duration: 201000 })).ok, false);
  assert.equal(app.asked.length, 1, 'it stops asking at once');
  await app.ask({ title: 'Harbour Road', artist: 'Paper Harbour', duration: 201000 });
  assert.equal(app.asked.length, 1);
});

test('the place in the song: at the speed it plays, and corrected when the video stood still', () => {
  assert.equal(S.position({ progress_ms: 1000, is_playing: true }, 0, 500), 1500);
  assert.equal(S.position({ progress_ms: 1000, is_playing: true, rate: 1.5 }, 0, 1000), 2500);
  assert.equal(S.position({ progress_ms: 1000, is_playing: true, rate: 0 }, 0, 1000), 1000, 'loading');
  assert.equal(S.position({ progress_ms: 1000, is_playing: false }, 0, 1000), 1000);
  const c = S.createClock();
  assert.equal(c.settle(5000, 4900, true), 5000, 'a little late: the lyrics do not hop back');
  assert.equal(c.settle(5000, 4200, true), 5000, 'once may be a slow message');
  assert.equal(c.settle(6000, 5200, true), 5200, 'twice is the truth');
  assert.equal(c.settle(9000, 6000, true), 6000, 'three seconds back at once');
  assert.equal(c.settle(5000, 5300, true), 5300, 'ahead is always right');
  assert.equal(c.settle(5000, 4900, false), 4900, 'another song');
});

test('what the Windows watcher prints: the picture once, a video is a video, the place goes on, and "everything stops" is answered', async t => {
  const { EventEmitter } = require('node:events');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-media-')), main = path.join(ROOT, 'src', 'main', 'media-watch-main.cjs'), sent = [], load = Module._load, temp = [process.env.TEMP, process.env.TMP, process.env.TMPDIR], platform = Object.getOwnPropertyDescriptor(process, 'platform');
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stdin: null }), clear = () => { delete require.cache[require.resolve(main)]; };
  t.after(() => { Module._load = load; clear(); ['TEMP', 'TMP', 'TMPDIR'].forEach((k, i) => { if (temp[i] === undefined) delete process.env[k]; else process.env[k] = temp[i]; }); Object.defineProperty(process, 'platform', platform); fs.rmSync(dir, { recursive: true, force: true }); });
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = dir; Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  Module._load = function (id, ...rest) {
    if (id === 'electron') return { app: { on() {} } };
    if (id === './mascot-window.cjs') return { toIsland: (channel, data) => sent.push([channel, data]) };
    if (id === 'node:child_process') return { ...load.call(this, id, ...rest), spawn: () => child };
    return load.call(this, id, ...rest);
  };
  clear(); const media = require(main); media.start();
  const print = lines => child.stdout.emit('data', Buffer.from(lines.map(l => (typeof l === 'string' ? l : JSON.stringify(l))).join('\r\n') + '\r\n'));
  const film = { active: true, is_playing: true, title: 'Tarkan - Kuzu Kuzu', artist: 'netd müzik', source: 'chrome.exe', appLabel: 'Chrome', position: 5000, duration: 240000, rate: 2 };
  print(['T data:image/png;base64,AAAA', film, { ...film, position: 7000 }]);
  assert.deepEqual(sent.map(([, d]) => [d.video, d.image_url, d.position]), [[true, 'data:image/png;base64,AAAA', 5000], [true, 'data:image/png;base64,AAAA', 7000]]);
  assert.equal(media.positionNow(media.latest().at + 3000), 13000, 'twice as fast'); assert.equal(media.positionNow(media.latest().at + 9e6), 240000, 'not beyond the end');
  const paused = media.pauseAll(); assert.equal(fs.readFileSync(path.join(dir, 'lumadock-media-cmd.txt'), 'utf8'), 'pause-all'); print(['paused 2']); assert.equal(await paused, 2);
  print(['T', { active: false }]); assert.equal(media.positionNow(), 0);
});

test('Windows: the position is counted on after a browser told it once, and the browser is named', { skip: process.platform !== 'win32' }, () => {
  const file = path.join(ROOT, 'src', 'native', 'media-watch.ps1');
  const script = `[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media, ContentType = WindowsRuntime] | Out-Null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($env:WATCHER, [ref]$null, [ref]$null)
foreach ($f in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -in 'ReadSessionInfo','FormatSourceLabel','PositionOf' }, $true)) { . ([scriptblock]::Create($f.Extent.Text)) }
function AwaitOp { [pscustomobject]@{ Title = 'Video'; Artist = 'Channel'; AlbumTitle = '' } }
function TryReadThumb { 'picture' }
function GetActiveSession {
  $s = [pscustomobject]@{ SourceAppUserModelId = $script:who }
  $s | Add-Member ScriptMethod TryGetMediaPropertiesAsync { 1 }
  $s | Add-Member ScriptMethod GetPlaybackInfo { [pscustomobject]@{ PlaybackStatus = 'Playing'; PlaybackRate = $script:rate } }
  $s | Add-Member ScriptMethod GetTimelineProperties { [pscustomobject]@{ Position = [TimeSpan]::Zero; EndTime = [TimeSpan]::FromMinutes(20); LastUpdatedTime = [DateTimeOffset]::UtcNow.AddSeconds(-$script:ago) } }
  $s }
$out = foreach ($c in @(@('chrome.exe',60,0),@('MSEdge',900,1),@('308046B0AF4A39CB',60,1.5),@('Spotify.exe',5000,1))) { $script:who = $c[0]; $script:ago = $c[1]; $script:rate = $c[2]; $r = ReadSessionInfo; @{ who = $r.appLabel; at = [Math]::Round($r.position / 1000); rate = $r.rate; picture = $r.thumb } }
ConvertTo-Json -Compress @($out)`;
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const out = JSON.parse(execFileSync(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', env: { ...process.env, WATCHER: file }, stdio: ['ignore', 'pipe', 'ignore'] }));
  assert.deepEqual(out.map(x => [x.who, x.at, x.rate]), [['Chrome', 60, 1], ['Edge', 900, 1], ['Firefox', 90, 1.5], ['Spotify', 1200, 1]], 'the last one is at its end');
});
