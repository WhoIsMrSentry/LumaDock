/*
 * moods/chill — Heavy-lidded, mellow -- at ease.
 * Ported from esplink-mcp-robot src/faces/moods/chill.py (onboard twin: moods/chill.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { lids } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {   // heavy-lidded, mellow
    lids(d, x, y, w, h, 0.45);
  }

  return LC.mood('chill', { dh: -4, paint });
});
