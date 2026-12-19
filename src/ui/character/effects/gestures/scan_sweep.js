/*
 * gestures/scan_sweep — One smooth sensor sweep across.
 * Ported from esplink-mcp-robot src/faces/gestures/scan_sweep.py (onboard twin: gestures/scan_sweep.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  function motion(p, e) {   // one smooth sensor sweep
    return [-Math.sin(p * Math.PI * 2) * 15, 0.0, 0.0, 1.0, 1.0];
  }

  return LC.gesture('scan_sweep', { dur: 1.6, motion });
});
