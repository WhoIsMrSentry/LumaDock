/*
 * moods/sad — Small + downcast.
 * Ported from esplink-mcp-robot src/faces/moods/sad.py (onboard twin: moods/sad.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { brow } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {   // downcast droop
    brow(d, x, y, w, h, 0.30, 0.66, ir);
  }

  return LC.mood('sad', { dw: -4, dh: -6, paint });
});
