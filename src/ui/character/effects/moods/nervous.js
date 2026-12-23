/*
 * moods/nervous — Anxious brow + a sweat bead.
 * Ported from esplink-mcp-robot src/faces/moods/nervous.py (onboard twin: moods/nervous.cpp).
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

  function paint(d, x, y, w, h, r, ir) {   // raised inner brow
    brow(d, x, y, w, h, 0.02, 0.26, ir);
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {   // a nervous bead wells up by the brow then slides
    const t = pmod(now * 0.8, 1.0);
    const x = W - 16 + Math.trunc(ox);
    const y = 8 + t * 11;
    const s = 3;
    d.ellipse([x - s * 0.7, y - s * 0.3, x + s * 0.7, y + s], { fill: 1 });                           // rounded body
    d.polygon([[x, y - s - 3], [x - s * 0.6, y - s * 0.2], [x + s * 0.6, y - s * 0.2]], { fill: 1 });   // pointed top
  }

  return LC.mood('nervous', { dw: -2, paint, decor });
});
