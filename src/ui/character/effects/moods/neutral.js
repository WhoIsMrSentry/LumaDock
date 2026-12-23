/*
 * moods/neutral — Resting baseline -- plain open eyes.
 * Ported from esplink-mcp-robot src/faces/moods/neutral.py (onboard twin: moods/neutral.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.mood('neutral');
});
