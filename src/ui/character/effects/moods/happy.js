/*
 * moods/happy — Cheeks-up smile.
 * Ported from esplink-mcp-robot src/faces/moods/happy.py (onboard twin: moods/happy.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  function paint(d, x, y, w, h, r, ir) {   // round-ended dome, soft upward curve below
    d.ellipse([x - w * 0.55, y + h * 0.5, x + w * 1.55, y + h * 2.1], { fill: 0 });
  }

  return LC.mood('happy', { paint });
});
