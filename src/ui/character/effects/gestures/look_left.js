/*
 * gestures/look_left — Glance left; the near eye parallax-swells.
 * Ported from esplink-mcp-robot src/faces/gestures/look_left.py (onboard twin: gestures/look_left.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.gesture('look_left', { dur: 1.2, motion: LC.prim.look(-8, 0, -0.2) });
});
