/*
 * moods/scared — Small, shrunk-back eyes -- fear.
 * Ported from esplink-mcp-robot src/faces/moods/scared.py (onboard twin: moods/scared.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.mood('scared', { dw: -10, dh: -4 });
});
