/*
 * gestures/blink — Both eyes blink once.
 * Ported from esplink-mcp-robot src/faces/gestures/blink.py (onboard twin: gestures/blink.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.gesture('blink', { dur: 0.20, blink: [['left', 'right'], 1] });
});
