/*
 * moods/dumb — A vacant glint punched out of each eye.
 * Ported from esplink-mcp-robot src/faces/moods/dumb.py (onboard twin: moods/dumb.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  function paint(d, x, y, w, h, r, ir) {   // punch a glint out of each eye
    const g = Math.max(2.0, w * 0.2);
    d.ellipse([x + w * 0.22, y + h * 0.2, x + w * 0.22 + g, y + h * 0.2 + g], { fill: 0 });
  }

  return LC.mood('dumb', { dw: 4, dh: 4, paint });
});
