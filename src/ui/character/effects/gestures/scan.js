/*
 * gestures/scan — Eyes dart back and forth -- scanning.
 * Ported from esplink-mcp-robot src/faces/gestures/scan.py (onboard twin: gestures/scan.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  function motion(p, e) {   // darting back-and-forth
    return [Math.sin(p * Math.PI * 2) * 16 * e, 0.0, 0.0, 1.0, 1.0];
  }

  return LC.gesture('scan', { dur: 1.3, motion });
});
