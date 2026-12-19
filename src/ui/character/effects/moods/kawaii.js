/*
 * moods/kawaii — Round eyes + rosy blush hatch + twinkles -- kawaii.
 * Ported from esplink-mcp-robot src/faces/moods/kawaii.py (onboard twin: moods/kawaii.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { sparkle } = LC.painters;

  function decor(d, W, H, now, ox = 0, oy = 0) {
    for (const cx of [14, W - 24]) {              // a blush patch under each eye -- tracks the gaze
      for (let i = 0; i < 3; i++) {
        d.line([cx + i * 4 + ox, H - 12 + oy, cx + 3 + i * 4 + ox, H - 7 + oy], { fill: LC.ACCENT, width: 1 });
      }
    }
    for (const [fx, fy, s] of [[0.07, 0.16, 4], [0.93, 0.18, 4], [0.5, 0.06, 3]]) {
      sparkle(d, fx * W, fy * H, s);              // ambient twinkles stay put
    }
  }

  return LC.mood('kawaii', { dw: 2, dh: 0, decor });
});
