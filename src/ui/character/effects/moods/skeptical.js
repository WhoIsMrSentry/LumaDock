/*
 * moods/skeptical — One eye narrowed + angled, the other barely lidded.
 * Ported from esplink-mcp-robot src/faces/moods/skeptical.py (onboard twin: moods/skeptical.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { brow, lids } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {
    if (ir) lids(d, x, y, w, h, 0.14);
    else brow(d, x, y, w, h, 0.5, 0.66, false);   // slanted top lid -- a wary angle
  }

  return LC.mood('skeptical', { paint });
});
