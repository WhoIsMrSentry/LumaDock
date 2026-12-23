/*
 * moods/surprised — Tall, startled eyes.
 * Ported from esplink-mcp-robot src/faces/moods/surprised.py (onboard twin: moods/surprised.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  return LC.mood('surprised', { dw: -4, dh: 10 });
});
