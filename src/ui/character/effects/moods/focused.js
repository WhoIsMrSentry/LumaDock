/*
 * moods/focused — Determined band across the eyes.
 * Ported from esplink-mcp-robot src/faces/moods/focused.py (onboard twin: moods/focused.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { lids } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {   // determined band
    lids(d, x, y, w, h, 0.24, 0.76);
  }

  return LC.mood('focused', { paint });
});
