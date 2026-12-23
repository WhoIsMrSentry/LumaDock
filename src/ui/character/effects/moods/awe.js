/*
 * moods/awe — Huge open eyes -- pure wonder.
 * Ported from esplink-mcp-robot src/faces/moods/awe.py (onboard twin: moods/awe.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.mood('awe', { dw: 4, dh: 14 });
});
