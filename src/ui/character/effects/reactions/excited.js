/*
 * reactions/excited — Eager bounce -- crouch, a big jump, fast rebound hops, with squash & stretch.
 * Ported from esplink-mcp-robot src/faces/reactions/excited.py (onboard twin: reactions/excited.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep } = LC.prim;

  const CROUCH = 0.14;                    // fraction of the move spent winding up
  const HOPS = [12.0, 7.0, 4.0];          // px each jump lifts after the crouch

  function jump(p) {                      // (height px, squash -1..1: + tall, - wide)
    if (p < CROUCH) {                     // anticipation: dip and squash
      const c = smoothstep(p / CROUCH);
      return [-2.5 * c, -0.6 * c];
    }
    const q = ((p - CROUCH) / (1 - CROUCH)) * HOPS.length;
    const i = Math.min(Math.trunc(q), HOPS.length - 1);
    const f = q - i;
    const air = 4 * f * (1 - f);
    const landing = Math.max(0.0, 1 - Math.min(f, 1 - f) / 0.12);
    return [HOPS[i] * air, (air * 0.6 * HOPS[i]) / HOPS[0] - (landing * 0.5 * HOPS[i]) / HOPS[0]];
  }

  function motion(p, e) {
    const [y, s] = jump(p);
    return [0.0, -y, 0.0, 1.0 - 0.12 * s, 1.0 + 0.15 * s];
  }

  return LC.reaction('excited', { dur: 1.0, motion });
});
