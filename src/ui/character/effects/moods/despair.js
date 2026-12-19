/*
 * moods/despair — Drained slit -- hope gone.
 * Ported from esplink-mcp-robot src/faces/moods/despair.py (onboard twin: moods/despair.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { lids } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {   // drained slit
    lids(d, x, y, w, h, 0.42, 0.62);
  }

  return LC.mood('despair', { dw: -8, dh: -6, paint });
});
