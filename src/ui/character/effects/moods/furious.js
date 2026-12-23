/*
 * moods/furious — Rage + a popping vein.
 * Ported from esplink-mcp-robot src/faces/moods/furious.py (onboard twin: moods/furious.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { glare } = LC.painters;
  const { radians } = LC.prim;

  function paint(d, x, y, w, h, r, ir) {   // rage (angry++)
    glare(d, x, y, w, h, 0.78, ir);
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {   // a cross-shaped anger vein throbs by the brow
    const cx = 16 + Math.trunc(ox);
    const cy = 8;
    const s = 5 + (Math.sin(now * 9) + 1);         // throb 5..7
    for (const a of [45, 135, 225, 315]) {        // four inward chevrons (the cross)
      const ax = Math.cos(radians(a));
      const ay = Math.sin(radians(a));
      const ex = cx + ax * s;
      const ey = cy + ay * s;
      d.line([ex, ey, ex - ax * 3 - ay * 2, ey - ay * 3 + ax * 2], { fill: LC.ACCENT, width: 1 });
      d.line([ex, ey, ex - ax * 3 + ay * 2, ey - ay * 3 - ax * 2], { fill: LC.ACCENT, width: 1 });
    }
  }

  return LC.mood('furious', { dw: 2, dh: 2, paint, decor });
});
