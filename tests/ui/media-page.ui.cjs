'use strict';
// The Media page in the real app with a made-up song (scripts/dev/fake-music.cjs): npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');
const { fakeMusic, song, lyrics } = require('../../scripts/dev/fake-music.cjs');

test('lyrics, seeking, playlists and devices on the Media page', { timeout: 120000 }, async t => {
  const app = await launch({ boot: 4500 });
  t.after(() => app.close());
  await app.eval("setInterval(() => { pointer.known = true; pointer.x = islandBounds.x + islandBounds.width / 2; pointer.y = 20; }, 40)");
  await fakeMusic(app);
  await app.eval("ld.pages.open('spotify')");
  await app.until(() => app.eval("return !!document.querySelector('.md-lyrics.is-synced')"), 6000, 'lyrics');
  await app.sleep(700); // opening animation
  const last = async channel => (await app.calls(channel)).at(-1);
  const now = () => app.eval("const e = document.querySelector('.md-lyrics .is-now'); if (!e) return null; const b = e.parentElement.getBoundingClientRect(), r = e.getBoundingClientRect(); return { i: Number(e.dataset.id), off: Math.abs((r.top + r.bottom) / 2 - (b.top + b.bottom) / 2) }");

  await t.test('the line being sung is marked, in the middle, and a click on a line jumps there', async () => {
    const at = await app.eval('return __lumadockMedia.lyricPosition()'), line = await now();
    const want = lyrics.lines.findLastIndex(l => l.timeMs <= at);
    assert.ok(line && Math.abs(line.i - want) <= 1, JSON.stringify({ line, want }));
    await app.until(async () => (await now()).off < 14, 3000, 'the line in the middle');
    await app.click(`.md-lyrics [data-id="${line.i + 1}"]`);
    await app.until(async () => (await last('spotify:seek'))?.[0] === lyrics.lines[line.i + 1].timeMs, 2000, 'seek to the line');
  });

  await t.test('shifting the lyrics moves them, also for the jump', async () => {
    await app.click('[data-act=offset][data-id="500"]'); await app.click('[data-act=offset][data-id="500"]');
    assert.equal(await app.eval('return __lumadockMedia.offset()'), 1000);
    await app.click('.md-lyrics [data-id="4"]');
    await app.until(async () => (await last('spotify:seek'))?.[0] === lyrics.lines[4].timeMs - 1000, 2000, 'seek with offset');
    await app.click('[data-act=offset][data-id="0"]');
    assert.equal(await app.eval('return __lumadockMedia.offset()'), 0);
  });

  await t.test('dragging the bar seeks once, when you let go, and the bar runs on afterwards', async () => {
    const before = (await app.calls('spotify:seek')).length;
    const bar = await app.eval("const r = document.querySelector('[data-seek] input').getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2, w: r.width }");
    await app.mouse('down', bar.x + bar.w * 0.3, bar.y);
    for (const k of [0.4, 0.5, 0.6]) { await app.mouse('move', bar.x + bar.w * k, bar.y); await app.sleep(80); }
    assert.equal((await app.calls('spotify:seek')).length, before, 'nothing sent while dragging');
    await app.mouse('up', bar.x + bar.w * 0.6, bar.y);
    await app.until(async () => (await app.calls('spotify:seek')).length === before + 1, 2000, 'one seek');
    const ms = (await last('spotify:seek'))[0];
    assert.ok(Math.abs(ms / 201000 - 0.6) < 0.03, `at ${ms}`);
    await app.sleep(500); // Spotify answers again (12 s into the song)
    const bars = await app.eval("return { bar: document.querySelector('[data-seek]').value, song: __lumadockMedia.position() / 201, focus: document.activeElement === document.querySelector('[data-seek] input') }");
    assert.ok(bars.focus && bars.song < 200 && Math.abs(bars.bar - bars.song) < 8, 'the bar follows the song again although it still has the focus: ' + JSON.stringify(bars));
    // Away and back to the start: the song must not stay frozen there.
    await app.mouse('down', bar.x + bar.w * 0.5, bar.y); await app.mouse('move', bar.x + bar.w * 0.7, bar.y); await app.mouse('move', bar.x + bar.w * 0.5, bar.y); await app.mouse('up', bar.x + bar.w * 0.5, bar.y); await app.sleep(150);
    const a = await app.eval('return __lumadockMedia.position()'); await app.sleep(300);
    assert.ok(await app.eval('return __lumadockMedia.position()') > a + 150, 'the song runs on');
  });

  await t.test('play / pause says what is meant', async () => {
    await app.stub({ 'spotify:get-state': song({ is_playing: false }) });
    await app.click('[data-act=toggle]');
    await app.until(async () => (await last('spotify:control'))?.[0] === 'pause', 2000, 'pause');
    await app.until(() => app.eval("return document.querySelector('[data-playicon]').getAttribute('name') === 'play'"), 2000, 'play icon');
    await app.stub({ 'spotify:get-state': song() });
    await app.click('[data-act=toggle]');
    await app.until(async () => (await last('spotify:control'))?.[0] === 'play', 2000, 'play');
  });

  await t.test('playlists: open, play one song, back; devices: move the music', async () => {
    await app.click('[data-panels] button[value=playlists]');
    await app.click('.md-tile button[data-id=p1]');
    await app.click('.md-tracks button:nth-child(2)');
    await app.until(async () => (await last('spotify:play-playlist'))?.[0]?.offsetUri === 'spotify:track:1', 2000, 'song started');
    assert.equal((await last('spotify:play-playlist'))[0].uri, 'spotify:playlist:p1');
    await app.click('[data-act=back]');
    await app.until(() => app.eval("return document.querySelectorAll('.md-tile').length === 12"), 2000, 'all playlists');
    await app.click('[data-panels] button[value=devices]');
    await app.click('ld-row[data-id=phone01]');
    await app.until(async () => (await last('spotify:transfer'))?.[0] === 'phone01', 2000, 'moved');
  });

  await t.test('a video: only the words when the times do not fit, at its own speed, with its own picture', async () => {
    const plain = 'First line\nSecond line', state = { active: true, is_playing: true, title: 'Paper Harbour - Little Lights (Live)', artist: 'Some Channel', cleanTitle: 'Little Lights (Live)', cleanArtist: 'Paper Harbour', video: true, rate: 2, duration: 900000, position: 100000, source: 'chrome.exe', appLabel: 'Chrome', image_url: 'data:image/png;base64,iVBORw0KGgo=' };
    await app.stub({ 'spotify:get-state': song({ progress_ms: 100000, duration_ms: 900000, rate: 2, track: { id: 'v', name: 'Little Lights (Live)', artist: 'Paper Harbour', video: true, image_url: state.image_url } }), 'spotify:lyrics': { ok: true, synced: false, lines: [], plain } });
    await app.main(`const { BrowserWindow, webContents } = require('electron'); for (const w of BrowserWindow.getAllWindows()) if (w.webContents.getURL().includes('/mascot.html')) Object.getPrototypeOf(w.webContents).send.call(w.webContents, 'media:state-changed', ${JSON.stringify(state)})`);
    await app.click('[data-panels] button[value=lyrics]');
    await app.until(() => app.eval("return [...document.querySelectorAll('.md-lyrics p')].map(p => p.textContent).join('|') === 'First line|Second line' && !document.querySelector('.md-lyrics.is-synced')"), 6000, 'the words');
    const asked = (await last('spotify:lyrics'))[0]; assert.deepEqual([asked.title, asked.artist, asked.video, asked.duration], ['Little Lights (Live)', 'Paper Harbour', true, 900000]);
    const s = await app.eval('const a = __lumadockMedia.position(), t = performance.now(); await new Promise(r => setTimeout(r, 200)); return (__lumadockMedia.position() - a) / (performance.now() - t)');
    assert.ok(s > 1.7 && s < 2.3, `twice as fast: ${s}`);
    assert.equal(await app.eval('return window.__lumadockGetActiveLyric?.() || ""'), '', 'nothing runs along in the small island');
  });

  await t.test('names from outside are text, not markup', async () => {
    const evil = '<img src=x onerror="window.__pwned=1">';
    await app.stub({ 'spotify:get-state': song({ track: { id: 'x', name: evil, artist: evil, image_url: '"><script>window.__pwned=1</script>' } }), 'spotify:lyrics': { ok: true, synced: true, lines: [{ timeMs: 0, text: evil }] } });
    await app.eval('await refreshSpotify()'); await app.click('[data-panels] button[value=lyrics]');
    await app.until(() => app.eval("return document.querySelector('.md-lyrics button')?.textContent.startsWith('<img')"), 5000, 'the text');
    assert.equal(await app.eval('return window.__pwned || 0'), 0);
  });
  assert.deepEqual(app.errors, []);
});
