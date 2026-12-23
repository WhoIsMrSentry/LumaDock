/*
 * gestures/look_right — Glance right; the near eye parallax-swells.
 * Ported from esplink-mcp-robot src/faces/gestures/look_right.py (onboard twin: gestures/look_right.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.gesture('look_right', { dur: 1.2, motion: LC.prim.look(8, 0, 0.2) });
});
