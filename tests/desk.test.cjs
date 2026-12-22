'use strict';
// The character on the taskbar: what it decides to do (src/ui/desk/brain.js), and that it can be drawn doing it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createBrain, KIND } = require('../src/ui/desk/brain.js');
const LC = require('../src/ui/character/species.js');

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** Random numbers you can repeat. */
const dice = seed => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const run = (b, seconds, env = {}, each) => { for (let t = 0; t < seconds; t += 1 / 60) { b.step(1 / 60, env); each?.(b.pose(), t); } return b.pose(); };

test('every animal: ten minutes on its own never leave the screen, and it walks, rests and does its trick', () => {
  assert.deepEqual(Object.keys(KIND).sort(), [...LC.SPECIES_LIST].sort());
  for (const species of Object.keys(KIND)) for (const [size, width] of [[96, 1920], [192, 800]]) {
    const b = createBrain({ species, size, width, random: dice(7) }), seen = {}; let from = Infinity, to = -Infinity;
    run(b, 600, { roam: true }, p => {
      seen[p.act] = (seen[p.act] || 0) + 1; from = Math.min(from, p.x); to = Math.max(to, p.x);
      for (const v of [p.x, p.h, ...Object.values(p.fx)]) assert.ok(Number.isFinite(v), `${species} ${p.act}`);
      assert.ok(p.h >= 0 && p.fx.sx > 0.4 && p.fx.sy > 0.4 && p.fx.sx < 1.7 && p.fx.sy < 1.7, `${species} ${p.act} ${JSON.stringify(p.fx)}`);
    });
    assert.ok(from >= size * 0.62 - 0.01 && to <= width - size * 0.62 + 0.01, `${species}: ${from}…${to}`);
    assert.ok(to - from > size, `${species} gets around`);
    assert.ok(seen.walk && seen.trick && seen.stand > seen.walk * 0.4, `${species} ${JSON.stringify(seen)}`);
  }
});

test('told to stay, it stays', () => {
  const b = createBrain({ species: 'cat', width: 1500, x: 400, random: dice(3) });
  const p = run(b, 200, { roam: false }, q => assert.notEqual(q.act, 'walk')); assert.equal(p.x, 400);
});

test('sleep, music and work: they start at once, and it goes on with its life afterwards', () => {
  const b = createBrain({ width: 1500, random: dice(5) });
  assert.equal(run(b, 0.1, { roam: true, sleeping: true, music: true }).act, 'sleep'); const x = b.x;
  assert.equal(run(b, 30, { roam: true, sleeping: true }).x, x);
  assert.equal(run(b, 0.1, { roam: true, music: true, busy: true }).act, 'dance'); assert.equal(run(b, 0.1, { busy: true }).act, 'work'); assert.equal(run(b, 0.1).act, 'stand');
});

test('a click: it jumps and lands; many clicks make it dizzy; a stroke makes it purr', () => {
  const b = createBrain({ species: 'fox', random: dice(1) }); let top = 0;
  assert.equal(b.poke(), 'happy'); run(b, 0.9, {}, p => { top = Math.max(top, p.h); }); assert.ok(top > 30 && top < 80, String(top)); assert.equal(b.pose().h, 0); assert.equal(b.pose().mood, 'happy');
  run(b, 2); assert.equal(b.pose().mood, null);
  const answers = [1, 2, 3, 4, 5].map(() => { const a = b.poke(); run(b, 0.2); return a; }); assert.deepEqual(answers, ['happy', 'happy', 'happy', 'happy', 'dizzy']);
  run(b, 3); assert.equal(b.rub(40), false);
  let purred = false; for (let i = 0; i < 20 && !purred; i++) { run(b, 0.03); purred = b.rub(30); } assert.ok(purred); assert.equal(b.pose().mood, 'lovely'); assert.ok(run(b, 1).fx.hearts > 0);
  run(b, 2); for (let i = 0; i < 20; i++) { run(b, 0.03); assert.equal(b.rub(30), false, 'not again at once'); }
  run(b, 1, { sleeping: true }); assert.equal(b.act, 'sleep'); b.poke(); assert.equal(run(b, 0.1, { sleeping: true }).act, 'happy', 'a click wakes it');
});

test('it looks at your mouse, but not for ever, and at the way it goes while it walks', () => {
  const b = createBrain({ width: 2000, x: 1000, random: dice(2) });
  const left = run(b, 0.2, { cursor: { x: 200, h: 700 } }).look; assert.ok(left[0] === -1 && left[1] === -1, JSON.stringify(left)); // left and up
  assert.equal(run(b, 2, { cursor: { x: 200, h: 700 } }).look != null, true); assert.equal(run(b, 1, { cursor: { x: 200, h: 700 } }).look, null, 'the mouse lies still');
  b.start('walk'); const p = run(b, 0.2, { roam: true }); assert.equal(Math.sign(p.look[0]), p.dir);
});

test('put down: from a fall it lands with a squash, always on the screen, also after a change of size or screen', () => {
  const b = createBrain({ size: 128, width: 1000 });
  b.place(5000, 0, 1200); let low = 1; run(b, 0.3, {}, p => { low = Math.min(low, p.fx.sy); }); assert.ok(low < 0.9, String(low)); assert.ok(b.x < 1000);
  b.set({ size: 192, width: 500 }); assert.ok(b.x <= 500 - 192 * 0.62 + 0.01); b.set({ width: 100 }); assert.ok(Number.isFinite(b.x) && b.x >= 0 && b.x <= 100);
});

test('its movements reach the drawing: feet, wings, tail, head and paw', () => {
  const draw = (species, fx) => {
    const calls = []; const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : (...a) => { calls.push(k + a.map(v => (typeof v === 'number' ? v.toFixed(2) : '')).join()); }), set: (o, k, v) => { o[k] = v; return true; } });
    LC.drawCharacter(ctx, { species, size: 84, nowSec: 1, fx }); return calls.join(' ');
  };
  for (const [species, fx] of [['cat', { step: 1 }], ['fox', { step: -1 }], ['penguin', { step: 1 }], ['owl', { step: 1 }], ['owl', { turn: 1 }], ['owl', { flap: 0.5 }], ['penguin', { flap: 0.5 }], ['cat', { tail: 0.3 }], ['cat', { paw: 1 }]]) {
    assert.notEqual(draw(species, { turn: 0, ...fx }), draw(species, { turn: 0 }), `${species} ${JSON.stringify(fx)}`);
  }
});

test('the pages of the desktop load only files that exist, and every text is there in both languages', () => {
  for (const page of ['desk.html', 'buddy.html']) for (const [, f] of read(page).matchAll(/(?:src|href)="\.\/([^"]+)"/g)) assert.ok(fs.existsSync(path.join(ROOT, f)), `${page}: ${f}`);
  const stage = read('src/ui/desk/stage.js'), used = new Set([...stage.matchAll(/[^a-z]t\('(\w+)'\)/g), ...stage.matchAll(/\? '(stay)' : '(roam)'/g)].flatMap(m => m.slice(1)));
  const lens = new Set([...read('buddy.html').matchAll(/t\('(lens\w+)'\)/g)].map(m => m[1]));
  for (const lang of ['en', 'tr']) {
    const texts = JSON.parse(read(`src/locales/${lang}.json`));
    assert.deepEqual(Object.keys(texts.desk).sort(), [...used].sort(), lang); assert.deepEqual(Object.keys(texts.buddy.overlay).sort(), [...lens].sort(), lang);
  }
  const sizes = require('../src/ui/character/look.js').SIZE; assert.deepEqual(['S', 'M', 'L', 'XL'].map(s => sizes[s].buddy), [96, 128, 160, 192]);
});

test('no window of LumaDock asks Windows for a place behind the taskbar', () => {
  // Electron's levels below 'pop-up-menu' tie a window to the taskbar; when that loses its place, the window ends up behind everything.
  const dir = path.join(__dirname, '..', 'src', 'main');
  for (const file of fs.readdirSync(dir).filter(f => /\.c?js$/.test(f) && !f.startsWith('darwin-'))) {
    const code = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const [, how] of code.matchAll(/setAlwaysOnTop\(([^)]*)\)/g)) assert.doesNotMatch(how, /floating|torn-off-menu|modal-panel|main-menu|status/, `${file}: ${how}`);
  }
});
