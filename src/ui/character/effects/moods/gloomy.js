/*
 * moods/gloomy — Downcast + a little rain cloud.
 * Ported from esplink-mcp-robot src/faces/moods/gloomy.py (onboard twin: moods/gloomy.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { brow } = LC.painters;
  const { pmod } = LC.prim;

  function paint(d, x, y, w, h, r, ir) {   // downcast droop
    brow(d, x, y, w, h, 0.30, 0.66, ir);
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {   // a little rain cloud drizzles overhead
    const cx = Math.floor(W / 2) + Math.trunc(ox);
    const cy = 7;
    for (const [dx, r] of [[-7, 4], [0, 5], [7, 4]]) d.ellipse([cx + dx - r, cy - r, cx + dx + r, cy + r], { fill: 1 });
    d.rectangle([cx - 11, cy, cx + 11, cy + 3], { fill: 1 });
    for (let i = 0; i < 4; i++) {                 // falling rain streaks
      const t = pmod(now * 1.5 + i / 4, 1.0);
      const rx = cx - 9 + i * 6;
      const ry = cy + 5 + t * 12;
      d.line([rx, ry, rx - 1, ry + 3], { fill: LC.ACCENT, width: 1 });
    }
  }

  return LC.mood('gloomy', { dw: -2, dh: -4, paint, decor });
});
