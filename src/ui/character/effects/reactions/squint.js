/*
 * reactions/squint — A wary squint -- snap to a slit, a slow suspicious glance aside and back, ease open.
 * Ported from esplink-mcp-robot src/faces/reactions/squint.py (onboard twin: reactions/squint.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep } = LC.prim;

  const SLIT = 0.25;                      // eye height at the tightest
  const SNAP = 0.12;                      // fraction: the snap shut ends
  const OPEN = 0.78;                      // fraction: the easing open starts

  function lid(p) {
    if (p < SNAP) return smoothstep(p / SNAP);
    if (p < OPEN) return 1.0;
    return 1 - smoothstep((p - OPEN) / (1 - OPEN));
  }

  function motion(p, e) {
    const l = lid(p);
    const glance = Math.sin(Math.PI * Math.min(1.0, Math.max(0.0, (p - SNAP) / (OPEN - SNAP)))) * 7;
    return [glance, 0.0, 0.0, 1.0, 1.0 - (1.0 - SLIT) * l];
  }

  return LC.reaction('squint', { dur: 1.4, motion });
});
