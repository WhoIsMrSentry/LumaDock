/*
 * reactions/shiver — Brrr... brrr -- two bursts of a hunched, narrowed side-to-side shake (~5 shakes/s).
 * Ported from esplink-mcp-robot src/faces/reactions/shiver.py (onboard twin: reactions/shiver.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep } = LC.prim;

  const DUR = 1.1;                        // s
  const HZ = 5.0;                         // shakes per second
  const AMP = 5.0;                        // px each way
  const BURSTS = [[0.04, 0.46], [0.56, 0.96]];

  function burst(p) {                     // 0..1 how hard it's shivering right now
    for (const [a, b] of BURSTS) {
      if (a <= p && p <= b) {
        const q = (p - a) / (b - a);
        return smoothstep(q / 0.2) * smoothstep((1 - q) / 0.2);
      }
    }
    return 0.0;
  }

  function motion(p, e) {
    const hunch = smoothstep(Math.min(p / 0.1, (1 - p) / 0.1, 1.0));
    const x = AMP * burst(p) * Math.sin(p * DUR * HZ * Math.PI * 2 + 0.8);
    return [x, 2.5 * hunch, 0.0, 1.0, 1.0 - 0.2 * hunch];
  }

  return LC.reaction('shiver', { dur: DUR, motion });
});
