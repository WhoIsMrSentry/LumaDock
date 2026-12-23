/*
 * gestures/wink_left — A left-eye wink.
 * Ported from esplink-mcp-robot src/faces/gestures/wink_left.py (onboard twin: gestures/wink_left.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.gesture('wink_left', { dur: 0.6, blink: [['left'], 1] });
});
