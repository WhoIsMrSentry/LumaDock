/*
 * moods/bored — Flat half-lids.
 * Ported from esplink-mcp-robot src/faces/moods/bored.py (onboard twin: moods/bored.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { lids } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {   // flat half-lids
    lids(d, x, y, w, h, 0.5);
  }

  return LC.mood('bored', { paint });
});
