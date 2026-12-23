'use strict';
// The heartbeat of the island: one loop that draws, instead of one per file, and only as often as there is something to see.
//
//   ld.frame.draw(fn)    the picture itself (mascot.html)
//   ld.frame.each(fn)    runs after every picture: pages that follow the island
//   ld.frame.pace(fn)    says how much is moving: 'fast' | 'smooth' | 'lively' | 'calm'
//   ld.frame.hurry(ms)   something starts now: draw at once, and as fast as useful for a while
//
// A hidden window gets no pictures at all: the browser stops requestAnimationFrame there by itself.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    (root.ld ||= {}).frame = api.createFrame({
      raf: fn => root.requestAnimationFrame(fn), later: (fn, ms) => root.setTimeout(fn, ms), cancel: id => root.clearTimeout(id), clock: () => root.performance.now()
    });
  }
})(typeof window !== 'undefined' ? window : globalThis, () => {
  // At least this many ms between two pictures. (The screen decides the rest: 13 is every picture at 60 Hz, 7 at most ~120 a second.)
  const GAP = { fast: 7, smooth: 13, lively: 30, calm: 80 };

  function createFrame({ raf, later, cancel, clock }) {
    const after = [], failedAt = new Map();
    let draw = null, pace = () => 'smooth';
    let queued = false, timer = 0, last = -Infinity, fastUntil = -Infinity, count = 0;

    const gap = now => (now < fastUntil ? GAP.fast : GAP[pace(now)] || GAP.smooth);
    const ask = () => { if (!queued) { queued = true; raf(tick); } };
    function plan(ms) {
      if (ms <= 20) { ask(); return; }
      timer = later(() => { timer = 0; ask(); }, ms - 8); // a little early: the screen's next picture is the moment
    }
    function run(fn, now) {
      try { fn(now); } catch (error) { // one broken part must not stop the others; told once a second
        if (now - (failedAt.get(fn) ?? -Infinity) >= 1000) { failedAt.set(fn, now); console.error('[LumaDock frame]', error?.stack || String(error)); }
      }
    }
    function tick(now) {
      queued = false;
      const wait = gap(now) - (now - last);
      if (wait > 0) { plan(wait); return; }
      last = now; count++;
      if (draw) run(draw, now);
      for (const fn of after) run(fn, now);
      plan(gap(now));
    }

    return {
      GAP,
      draw(fn) { draw = fn; ask(); },
      each(fn) { after.push(fn); ask(); },
      pace(fn) { pace = fn; },
      hurry(ms = 0) {
        fastUntil = Math.max(fastUntil, clock() + ms);
        if (timer) { cancel(timer); timer = 0; }
        ask();
      },
      get count() { return count; },
      get now() { return pace(clock()); }
    };
  }
  return { createFrame, GAP };
});
