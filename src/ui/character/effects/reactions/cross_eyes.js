/*
 * reactions/cross_eyes — Cross-eyed -- derp: snap in toward the nose, hold, spring back apart (whole-pixel steps).
 * Ported from esplink-mcp-robot src/faces/reactions/cross_eyes.py (onboard twin: reactions/cross_eyes.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep, pyRound, floorDiv } = LC.prim;

  const GAP = 10;                         // the engine's resting gap between the eyes
  const EYE = 36;                         // eye width
  const TRIM = 3;                         // px each eye narrows by on each side while crossed
  const MIN_GAP = 2;                      // px left between the eyes at the tightest
  const IN = floorDiv(GAP + 2 * TRIM - MIN_GAP, 2);   // px each eye travels in
  const SNAP = 0.18;                      // fraction: the snap in ends
  const RELEASE = 0.74;                   // fraction: the spring back starts

  function cross(p) {                     // 0..1 in, held at 1, then springs apart and settles
    if (p < SNAP) return smoothstep(p / SNAP);
    if (p < RELEASE) return 1.0;
    const q = (p - RELEASE) / (1 - RELEASE);
    return Math.cos(q * Math.PI * 1.5) * (1 - q) ** 1.5;
  }

  function motion(p, e) {                 // whole px, mirrored, so both eyes always move together
    const c = cross(p);
    const conv = pyRound(IN * c);
    const trim = pyRound(TRIM * Math.max(0.0, c));
    return [0.0, 0.0, conv, (EYE - 2 * trim) / EYE, 1.0];
  }

  return LC.reaction('cross_eyes', { dur: 1.3, motion });
});
