'use strict';
// The one drawing loop of the island (src/ui/frame.js), with a made-up screen and clock.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createFrame } = require('../src/ui/frame.js');

function screen(hz = 60) {
  let time = 0, seq = 0, hidden = false;
  const frames = [], timers = new Map();
  const frame = createFrame({
    raf: fn => frames.push(fn), later: (fn, ms) => { timers.set(++seq, { fn, at: time + ms }); return seq; }, cancel: id => timers.delete(id), clock: () => time
  });
  const run = ms => { // the screen shows a picture every 1000 / hz ms; timers in between
    const end = time + ms, step = 1000 / hz;
    while (time + step <= end + 1e-6) {
      time += step;
      for (const [id, t] of [...timers]) if (t.at <= time) { timers.delete(id); t.fn(); }
      if (!hidden) for (const fn of frames.splice(0)) fn(time);
    }
  };
  return { frame, run, hide: on => { hidden = on; }, get time() { return time; } };
}
const rate = (s, ms = 2000) => { const before = s.frame.count; s.run(ms); return (s.frame.count - before) / (ms / 1000); };

test('it draws as often as something moves, on slow and on fast screens', () => {
  for (const [hz, fast, smooth] of [[60, 60, 60], [144, 72, 72], [240, 120, 60]]) {
    const s = screen(hz); let pace = 'calm';
    s.frame.pace(() => pace); s.frame.draw(() => {}); s.run(500);
    const near = (got, want, what) => assert.ok(Math.abs(got - want) <= want * 0.15 + 1, `${hz} Hz ${what}: ${got} pictures a second, not about ${want}`);
    near(rate(s), 12, 'calm');
    pace = 'lively'; near(rate(s), 30, 'lively');
    pace = 'smooth'; near(rate(s), smooth, 'smooth');
    pace = 'fast'; near(rate(s), fast, 'fast');
  }
});

test('something new is drawn with the next picture of the screen, and quickly for a while', () => {
  const s = screen(60); s.frame.pace(() => 'calm'); s.frame.draw(() => {}); s.run(1000);
  s.run(20); const before = s.frame.count;
  s.frame.hurry(500); s.run(34); assert.ok(s.frame.count > before, 'no waiting for the calm rhythm');
  assert.ok(rate(s, 400) > 50, 'fast while it moves'); s.run(200);
  assert.ok(rate(s) < 14, 'and calm again');
});

test('waking up a hundred times does not draw a hundred times', () => {
  const s = screen(60); s.frame.pace(() => 'lively'); s.frame.draw(() => {}); s.run(500);
  const before = s.frame.count;
  for (let i = 0; i < 100; i++) { s.frame.hurry(); s.run(1000 / 60); }
  assert.ok(s.frame.count - before <= 52, `${s.frame.count - before} pictures in 1.7 s`);
});

test('a hidden window gets no pictures, and goes on when it is back', () => {
  const s = screen(60); s.frame.pace(() => 'lively'); s.frame.draw(() => {}); s.run(500);
  s.hide(true); assert.equal(rate(s), 0); s.frame.hurry(100); assert.equal(rate(s), 0);
  s.hide(false); assert.ok(rate(s) > 25);
});

test('the pages follow after the picture, and one that breaks does not stop the rest', t => {
  const s = screen(60), order = [], said = t.mock.method(console, 'error', () => {});
  s.frame.pace(() => 'smooth'); s.frame.each(() => { throw new Error('broken'); }); s.frame.each(() => order.push('page')); s.frame.draw(() => order.push('picture'));
  s.run(1500);
  assert.deepEqual(order.slice(0, 4), ['picture', 'page', 'picture', 'page']);
  assert.equal(said.mock.callCount(), 2, 'told once a second, not with every picture');
});

test('no file of the island has a loop of its own', () => {
  const ui = path.join(__dirname, '..', 'src', 'ui');
  const own = { 'lumadock-fun.js': 'confetti, only while it falls', 'project-mode-ui.js': 'once, to scroll', 'live-ui.js': 'once, to slide in', 'frame.js': 'this is the loop' };
  for (const file of fs.readdirSync(ui).filter(f => f.endsWith('.js') && !own[f])) assert.doesNotMatch(fs.readFileSync(path.join(ui, file), 'utf8'), /requestAnimationFrame/, `${file}: use ld.frame.each()`);
});
