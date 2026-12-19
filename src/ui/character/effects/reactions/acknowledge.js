/*
 * reactions/acknowledge — One crisp dip -- "on it": a firm drop that squashes, then a springy lift past level.
 * Ported from esplink-mcp-robot src/faces/reactions/acknowledge.py (onboard twin: reactions/acknowledge.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep } = LC.prim;

  const DEPTH = 13.0;                     // px down at the dip
  const OVERSHOOT = 2.5;                  // px above level on the rebound

  function y(p) {                         // head height: a fast drop, a springy lift past level, settle
    if (p < 0.3) return DEPTH * smoothstep(p / 0.3);
    if (p < 0.72) return DEPTH + (-OVERSHOOT - DEPTH) * smoothstep((p - 0.3) / 0.42);
    return -OVERSHOOT * (1 - smoothstep((p - 0.72) / 0.28));
  }

  function motion(p, e) {
    const yy = y(p);
    const d = Math.max(0.0, yy) / DEPTH;  // squash only on the way down
    return [0.0, yy, 0.0, 1.0 + 0.05 * d, 1.0 - 0.18 * d];
  }

  return LC.reaction('acknowledge', { dur: 0.6, motion });
});
