/*
 * vibes/target_lock — Target lock -- a one-eyed aim, special to this lock (the eye look is drawn here in the overlay, not a registered mood).
 * Ported from esplink-mcp-robot src/faces/vibes/target_lock.py (onboard twin: vibes/target_lock.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep, pmod } = LC.prim;

  const LOCK = 0.55;                  // the converge-and-snap; past it the lock just HOLDS
  const L = 19;                       // lock-box frame -- a margin OUTSIDE the eyes
  const T = 10;
  const R = 109;
  const B = 53;
  const AX = 87;                      // the aiming (right) eye centre -- where the sight sits
  const AY = 32;
  const AR = 13;                      // round aiming eye, top trimmed flat by CUT = a focused lid
  const CUT = 10;

  function over(s) {                  // ease-out with a little overshoot -> a snappy slam
    s -= 1;
    return 1 + 2.7 * s ** 3 + 1.7 * s ** 2;
  }

  function aimEyes(d) {               // special to the lock: shut the left eye, round focused right
    d.rectangle([21, 12, 61, 31], { fill: 0 });     // LEFT eye -> covered down to a thin closed line
    d.rectangle([21, 34, 61, 52], { fill: 0 });
    d.rectangle([66, 11, 108, 53], { fill: 0 });    // wipe the engine's right eye...
    d.ellipse([AX - AR, AY - AR, AX + AR, AY + AR], { fill: 1 });       // ...redraw it round...
    d.rectangle([AX - AR - 1, 11, AX + AR + 1, AY - CUT], { fill: 0 }); // ...then trim the top flat = focused
  }

  function pupil(d, arm, gap = 2, center = false) {   // a bold crosshair carved (black) into the white aiming eye
    const w = 2;
    d.line([AX - gap - arm, AY, AX - gap, AY], { fill: 0, width: w });
    d.line([AX + gap, AY, AX + gap + arm, AY], { fill: 0, width: w });
    d.line([AX, AY - gap - arm, AX, AY - gap], { fill: 0, width: w });
    d.line([AX, AY + gap, AX, AY + gap + arm], { fill: 0, width: w });
    if (center) d.ellipse([AX - 2, AY - 2, AX + 2, AY + 2], { fill: 0 });
  }

  function corners(d, f, n = 8) {     // L-brackets lerp from screen corners (f=0) onto the frame (f=1)
    const lerp = (a, b) => a + (b - a) * f;
    for (const [ex, ey, bx, by, sx, sy] of [
      [1, 1, L, T, 1, 1], [126, 1, R, T, -1, 1],
      [1, 62, L, B, 1, -1], [126, 62, R, B, -1, -1]]) {
      const x = lerp(ex, bx);
      const y = lerp(ey, by);
      d.line([x, y, x + n * sx, y], { fill: 1 });
      d.line([x, y, x, y + n * sy], { fill: 1 });
    }
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const t = now.t;
    aimEyes(d);                                         // the one-eyed aim face, every frame
    if (t < LOCK) {                                     // LOCK: brackets slam in, pupil crosshair tightens
      const s = smoothstep(t / LOCK);
      corners(d, over(s));
      pupil(d, Math.trunc(9 - 5 * s));
    } else {                                            // HOLD: locked, the pupil's centre blinks
      if (t - LOCK < 0.16) d.rectangle([L, T, R, B], { outline: LC.ACCENT });   // a single confirm flash -- no rings
      corners(d, 1.0);
      pupil(d, 4, 2, pmod(Math.trunc(now * 3), 2) === 0);   // locked feeling -> centre blinks
    }
  }

  return LC.vibe('target_lock', { mood: 'neutral', overlay, still: true });
});
