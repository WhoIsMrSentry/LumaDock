/*
 * moods/attentive — Leaned in, locked on -- "go ahead".
 * Ported from esplink-mcp-robot src/faces/moods/attentive.py (onboard twin: moods/attentive.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { lids } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {   // crisp top lid -- locked on
    lids(d, x, y, w, h, 0.12);
  }

  return LC.mood('attentive', { dw: 2, dh: 2, paint });
});
