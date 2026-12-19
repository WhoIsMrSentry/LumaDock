/*
 * moods/standby — Low dashes + dimmed panel -- low-power sleep.
 * Ported from esplink-mcp-robot src/faces/moods/standby.py (onboard twin: moods/standby.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.mood('standby', { dw: -2, dh: -24, bright: 1 });
});
