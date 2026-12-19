/*
 * moods/disoriented — Mismatched sizes + a slow woozy seesaw rock.
 * Ported from esplink-mcp-robot src/faces/moods/disoriented.py (onboard twin: moods/disoriented.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.mood('disoriented', { tilt: 4, bias: 0.3, sway: [3.0, 2.2] });
});
