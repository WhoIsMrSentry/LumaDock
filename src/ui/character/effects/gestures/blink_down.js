/*
 * gestures/blink_down — Glance down as the lids snap shut, then reopen.
 * Ported from esplink-mcp-robot src/faces/gestures/blink_down.py (onboard twin: gestures/blink_down.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  function motion(p, e) {
    return [0.0, 7 * e, 0.0, 1.0, 1.0 - 0.9 * e];
  }

  return LC.gesture('blink_down', { dur: 0.5, motion });
});
