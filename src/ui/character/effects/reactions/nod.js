/*
 * reactions/nod — Two nods -- yes: quick drop, slower lift, the second smaller; a squash at each dip.
 * Ported from esplink-mcp-robot src/faces/reactions/nod.py (onboard twin: reactions/nod.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep } = LC.prim;

  const NODS = [[0.0, 0.48, 16.0], [0.48, 0.92, 10.0]];   // (start, end, depth px) as fractions

  function dip(p) {                       // 0..1 how far down the head is
    for (const [a, b, depth] of NODS) {
      if (a <= p && p < b) {
        const q = (p - a) / (b - a);
        const down = q < 0.35 ? smoothstep(q / 0.35) : 1 - smoothstep((q - 0.35) / 0.65);
        return (down * depth) / NODS[0][2];
      }
    }
    return 0.0;
  }

  function motion(p, e) {
    const d = dip(p);
    return [0.0, NODS[0][2] * d, 0.0, 1.0 + 0.05 * d, 1.0 - 0.18 * d];
  }

  return LC.reaction('nod', { dur: 1.2, motion });
});
