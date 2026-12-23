/*
 * gestures/double_blink — Both eyes blink twice.
 * Ported from esplink-mcp-robot src/faces/gestures/double_blink.py (onboard twin: gestures/double_blink.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.gesture('double_blink', { dur: 0.44, blink: [['left', 'right'], 2] });
});
