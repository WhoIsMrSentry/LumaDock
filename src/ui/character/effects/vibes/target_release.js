/*
 * vibes/target_release — Target release -- break lock: still one-eyed, the corner brackets fly back out to the screen corners, then it self-ends to the natural face (both eyes open).
 * Ported from esplink-mcp-robot src/faces/vibes/target_release.py (onboard twin: vibes/target_release.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep } = LC.prim;

  const REL = 0.4;                    // how long the break-lock takes

  // release keeps lock's one-eyed face + frame. The Python imports these two from target_lock;
  // they are repeated here (verbatim) so this file loads on its own in any order.
  const L = 19;
  const T = 10;
  const R = 109;
  const B = 53;
  const AX = 87;
  const AY = 32;
  const AR = 13;
  const CUT = 10;

  function aimEyes(d) {               // shut the left eye, round focused right
    d.rectangle([21, 12, 61, 31], { fill: 0 });
    d.rectangle([21, 34, 61, 52], { fill: 0 });
    d.rectangle([66, 11, 108, 53], { fill: 0 });
    d.ellipse([AX - AR, AY - AR, AX + AR, AY + AR], { fill: 1 });
    d.rectangle([AX - AR - 1, 11, AX + AR + 1, AY - CUT], { fill: 0 });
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
    aimEyes(d);                                                  // still squinting as the lock drops
    corners(d, 1.0 - smoothstep(Math.min(1.0, t / REL)));        // brackets fly back out to the corners
  }

  function expired(now) {
    return now.t >= REL;
  }

  return LC.vibe('target_release', { mood: 'neutral', overlay, expired });
});
