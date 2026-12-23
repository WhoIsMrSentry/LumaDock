/*
 * reactions/pop — Eyes pop wide -- a tiny squint, a snap wide with a jolt up, an elastic wobble back.
 * Ported from esplink-mcp-robot src/faces/reactions/pop.py (onboard twin: reactions/pop.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep } = LC.prim;

  const WIND = 0.12;                      // fraction: the squint wind-up
  const SNAP = 0.22;                      // fraction: the snap to full size
  const WIDE = 1.38;                      // peak size

  function size(p) {
    if (p < WIND) return 1.0 - 0.15 * smoothstep(p / WIND);
    if (p < SNAP) return 0.85 + (WIDE - 0.85) * smoothstep((p - WIND) / (SNAP - WIND));
    const q = (p - SNAP) / (1 - SNAP);
    return 1.0 + (WIDE - 1.0) * Math.exp(-4.5 * q) * Math.cos(q * Math.PI * 3);
  }

  function motion(p, e) {
    const s = size(p);
    const jolt = -4 * Math.max(0.0, (s - 1) / (WIDE - 1));   // the head jerks up as the eyes pop
    return [0.0, jolt, 0.0, s, s];
  }

  return LC.reaction('pop', { dur: 0.7, motion });
});
