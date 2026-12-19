/*
 * reactions/refuse — Shakes -- no: four quick tapering swings, snapping between sides, back to centre.
 * Ported from esplink-mcp-robot src/faces/reactions/refuse.py (onboard twin: reactions/refuse.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep } = LC.prim;

  const KEYS = [[0.0, 0.0], [0.13, -16.0], [0.33, 16.0], [0.53, -12.0], [0.71, 7.0], [0.86, -2.0], [1.0, 0.0]];

  function x(p) {                         // snap between keyframes (smoothstep)
    for (let i = 0; i + 1 < KEYS.length; i++) {
      const [p0, x0] = KEYS[i];
      const [p1, x1] = KEYS[i + 1];
      if (p0 <= p && p <= p1) return x0 + (x1 - x0) * smoothstep((p - p0) / (p1 - p0));
    }
    return 0.0;
  }

  function motion(p, e) {
    return [x(p), 0.0, 0.0, 1.0, 1.0];
  }

  return LC.reaction('refuse', { dur: 1.1, motion });
});
