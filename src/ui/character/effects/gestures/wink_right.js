/*
 * gestures/wink_right — A right-eye wink.
 * Ported from esplink-mcp-robot src/faces/gestures/wink_right.py (onboard twin: gestures/wink_right.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.gesture('wink_right', { dur: 0.6, blink: [['right'], 1] });
});
