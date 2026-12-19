/*
 * moods/tired — Hooded, peering out.
 * Ported from esplink-mcp-robot src/faces/moods/tired.py (onboard twin: moods/tired.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { brow } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {   // hooded, peering out
    brow(d, x, y, w, h, 0.38, 0.52, ir);
  }

  return LC.mood('tired', { paint });
});
