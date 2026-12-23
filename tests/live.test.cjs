'use strict';
// The live cards of the small island: which one is shown, for how long, and which ones wait (src/ui/live-logic.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/ui/live-logic.js');

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const card = (id, kind, more = {}) => ({ id, kind, ms: L.time(kind), ...more });
const shown = q => q.current?.id || '';

test('one card at a time: it goes by itself, and the mouse keeps it', () => {
  const q = L.createQueue();
  q.push(card('a', 'note'), 0); q.tick(0); assert.equal(shown(q), 'a');
  q.tick(4499); assert.equal(shown(q), 'a'); q.tick(4500); assert.equal(shown(q), '');
  q.push(card('b', 'note'), 5000); q.tick(5000);
  q.tick(9400, { held: true }); q.tick(30000, { held: true }); assert.equal(shown(q), 'b', 'as long as the mouse is on it');
  q.tick(31000); assert.equal(shown(q), 'b', 'and a moment longer'); q.tick(31300); assert.equal(shown(q), '');
});

test('more important news comes first, and what it pushed away comes back', () => {
  const q = L.createQueue();
  q.push(card('done', 'done'), 0); q.tick(0); q.push(card('ask', 'ask'), 1000); q.tick(1000); assert.equal(shown(q), 'ask');
  q.push(card('mail', 'note'), 1100); q.push(card('timer', 'timer'), 1200); q.tick(1300); assert.equal(shown(q), 'ask');
  q.drop('ask'); q.tick(1400); assert.equal(shown(q), 'timer'); q.drop('timer'); q.tick(1500);
  assert.equal(shown(q), 'done'); q.tick(1500 + 3999); assert.equal(shown(q), 'done', 'for the time it had left'); q.tick(1500 + 4001); assert.equal(shown(q), 'mail');
  q.push(card('ask2', 'ask'), 6000); q.tick(6000, { held: true }); assert.equal(shown(q), 'mail', 'never changes under your mouse');
  q.tick(6001); assert.equal(shown(q), 'ask2');
});

test('the same thing again replaces its card; it does not queue up', () => {
  const q = L.createQueue();
  q.push(card('dl', 'file', { title: 1 }), 0); q.tick(0); q.push(card('dl', 'file', { title: 2 }), 100); q.tick(100);
  assert.equal(q.current.title, 2); assert.equal(q.waiting.length, 0);
  q.push(card('x', 'note', { title: 1 }), 200); q.push(card('x', 'note', { title: 2 }), 300); assert.deepEqual(q.waiting.map(w => w.title), [2]);
  for (let i = 0; i < 9; i++) q.push(card('n' + i, 'note'), 400 + i); assert.equal(q.waiting.length, 4, 'a flood is cut off');
});

test('old news is dropped: answered questions, songs that had to wait, anything after half a minute', () => {
  const q = L.createQueue(); let open = true;
  q.push(card('ask', 'ask', { valid: () => open }), 0); q.tick(0); open = false; q.tick(100); assert.equal(shown(q), '', 'answered somewhere else');
  q.push(card('ask', 'ask', { valid: () => { throw new Error('gone'); } }), 200); q.tick(200); assert.equal(shown(q), '');
  q.push(card('a', 'timer'), 300); q.tick(300); q.push(card('song', 'song'), 400); assert.equal(q.waiting.length, 0);
  q.drop('a'); q.push(card('late', 'done'), 1000); q.tick(1000, { free: false }); assert.equal(shown(q), '', 'the island is open');
  q.tick(20000, { free: false }); q.tick(20001); assert.equal(shown(q), 'late'); q.drop('late');
  q.push(card('later', 'done'), 30000); q.tick(60001, { free: true }); assert.equal(shown(q), '');
  q.push(card('b', 'note'), 70000); q.tick(70000); q.tick(70100, { free: false }); q.tick(70200); assert.equal(shown(q), '', 'opening the island ends it');
});

test('quiet times', () => {
  const kinds = Object.keys(L.KINDS), may = o => kinds.filter(k => L.allowed(k, o));
  assert.deepEqual(may({}), kinds); assert.deepEqual(may({ on: false }), []); assert.deepEqual(may({ fullscreen: true }), []);
  assert.deepEqual(may({ focusing: true }), ['ask', 'timer', 'meeting', 'battery', 'warn']);
  assert.deepEqual(kinds.filter(k => !L.allowed(k, { song: false })), ['song']); assert.deepEqual(kinds.filter(k => !L.allowed(k, { ai: false })), ['ask', 'error', 'done']);
  assert.ok(L.time('ask', 'short') < L.time('ask') && L.time('ask') < L.time('ask', 'long')); assert.equal(L.time('nonsense', 'nonsense'), L.time('note'));
});

test('a song from two sources is one song', () => {
  assert.equal(L.songKey({ name: 'Song (feat. X) [Live]' }), L.songKey({ name: 'song' })); assert.equal(L.songKey({ name: 'Song - 2011 Remaster' }), 'song');
  assert.notEqual(L.songKey({ name: 'Song' }), L.songKey({ name: 'Song 2' })); assert.equal(L.songKey(null), '');
});

test('several activities: one in the island, one beside it, and you can swap them', () => {
  assert.deepEqual(L.activities({}), { list: [], main: '', other: '' });
  assert.deepEqual(L.activities({ media: true, timer: true }), { list: ['media', 'timer'], main: 'media', other: 'timer' });
  assert.deepEqual(L.activities({ media: true, timer: true }, 'timer'), { list: ['media', 'timer'], main: 'timer', other: 'media' });
  assert.equal(L.activities({ media: true }, 'timer').main, 'media', 'what you picked is over');
});

test('every text and icon of the cards exists, in both languages, and none is left over', () => {
  const code = read('src/ui/live-ui.js') + read('src/ui/ai-monitor-ui.js'), icons = read('src/ui/ds/icons.js');
  const used = new Set([...code.matchAll(/'((?:live|common|monitor|header|fun|notifications|focus|studio)\.[\w.]+)'/g)].map(m => m[1]));
  for (const lang of ['en', 'tr']) {
    const texts = JSON.parse(read(`src/locales/${lang}.json`)), get = key => key.split('.').reduce((o, k) => o?.[k], texts);
    for (const key of used) assert.equal(typeof get(key), 'string', `${lang}: ${key}`);
    for (const key of Object.keys(texts.live)) assert.ok(used.has('live.' + key), `live.${key} is not used`);
  }
  for (const [, name] of code.matchAll(/icon: '([\w]+)'/g)) assert.match(icons, new RegExp(`\\b${name}\\b['"]?:`), name);
});
