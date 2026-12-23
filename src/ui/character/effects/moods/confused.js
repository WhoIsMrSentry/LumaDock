/*
 * moods/confused — Only the lower (right) eye squints.
 * Ported from esplink-mcp-robot src/faces/moods/confused.py (onboard twin: moods/confused.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { lids } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {   // only the lower (right) eye squints
    if (ir) lids(d, x, y, w, h, 0.28);
  }

  return LC.mood('confused', { tilt: 4, paint });
});
