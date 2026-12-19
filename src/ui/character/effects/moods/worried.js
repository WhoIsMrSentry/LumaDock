/*
 * moods/worried — Open eyes + concerned brow.
 * Ported from esplink-mcp-robot src/faces/moods/worried.py (onboard twin: moods/worried.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { brow } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {   // raised inner brow
    brow(d, x, y, w, h, 0.02, 0.26, ir);
  }

  return LC.mood('worried', { dh: 2, paint });
});
