'use strict';
// Music goes quieter in a call and comes back (src/main/ducking.cjs). No real sound is touched here.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDucker } = require('../src/main/ducking.cjs');

function computer(programs) {
  const disk = {}, said = [];
  let time = 1e12;
  const make = () => createDucker({
    sessions: async () => programs.map(p => ({ ...p })), setVolume: async (pid, v) => { const p = programs.find(x => x.pid === pid); if (!p) throw new Error('not there'); p.volume = v; },
    readJson: (name, fallback) => (disk[name] ? JSON.parse(disk[name]) : fallback), writeJson: (name, v) => { disk[name] = JSON.stringify(v); }, toast: key => said.push(key), clock: () => time
  });
  return { make, programs, said, disk, volume: name => programs.find(p => p.process === name)?.volume, later: ms => { time += ms; } };
}
const start = () => computer([{ pid: 1, process: 'Spotify', volume: 80 }, { pid: 2, process: 'Discord', volume: 100 }, { pid: 3, process: 'chrome', volume: 20 }]);

test('only loud music gets quieter, and comes back to exactly where it was', async () => {
  const c = start(), d = c.make();
  await d.set(true); assert.deepEqual([c.volume('Spotify'), c.volume('Discord'), c.volume('chrome')], [28, 100, 20]);
  await d.set(false); assert.equal(c.volume('Spotify'), 80); assert.deepEqual(c.said, ['studio.duckedToast', 'studio.restoredAudioToast']);
  await d.set(false); assert.equal(c.said.length, 2);
});
test('quieter and louder in one breath end loud', async () => {
  const c = start(), d = c.make(); await Promise.all([d.set(true), d.set(false)]); assert.equal(c.volume('Spotify'), 80);
});
test('when you turn it yourself meanwhile, it stays the way you want it', async () => {
  const c = start(), d = c.make(); await d.set(true); c.programs[0].volume = 55; await d.set(false); assert.equal(c.volume('Spotify'), 55); assert.equal(d.left, false);
});
test('LumaDock stopped in the middle: the next start puts it back', async () => {
  const c = start(); await c.make().set(true); assert.equal(c.volume('Spotify'), 28);
  const next = c.make(); assert.equal(next.left, true); await next.set(false, true); assert.equal(c.volume('Spotify'), 80); assert.equal(c.make().left, false);
});
test('the program is closed: it waits for it, but not for ever', async () => {
  const c = start(), d = c.make(); await d.set(true); const [spotify] = c.programs.splice(0, 1);
  await d.set(false); assert.equal(d.left, true); c.programs.push(spotify); await c.make().set(false); assert.equal(spotify.volume, 80);
  await d.set(true); c.programs.pop(); c.later(8 * 86400000); assert.equal(c.make().left, false);
});
test('a broken file does no harm', async () => {
  for (const bad of ['[]', '{"Spotify":80}', '{"Spotify":{"was":900,"now":1,"at":1}}', 'null']) { const c = start(); c.disk['ducked-levels.json'] = bad; const d = c.make(); assert.equal(d.left, false); await d.set(false); assert.equal(c.volume('Spotify'), 80); }
});
