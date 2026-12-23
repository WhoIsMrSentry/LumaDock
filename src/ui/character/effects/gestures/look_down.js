/*
 * gestures/look_down — Glance down and hold, then return.
 * Ported from esplink-mcp-robot src/faces/gestures/look_down.py (onboard twin: gestures/look_down.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.gesture('look_down', { dur: 1.2, motion: LC.prim.look(0, 10) });
});
