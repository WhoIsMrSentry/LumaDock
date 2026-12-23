/*
 * reactions/roll — An eye-roll -- ugh: one slow fluid loop out left, over the top (lingering), down the right.
 * Ported from esplink-mcp-robot src/faces/reactions/roll.py (onboard twin: reactions/roll.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const RX = 14.0;                        // the loop's half-width
  const RY = 7.0;                         // ... half-height (it peaks 2*RY above home)
  const DWELL = 0.3;                      // how much the roll slows at the top
  const TAU = Math.PI * 2;

  function ease(k) {                      // smootherstep: no jerk at either end
    k = Math.max(0.0, Math.min(1.0, k));
    return k * k * k * (k * (6 * k - 15) + 10);
  }

  function loop(s) {                      // s=0 home, .25 left, .5 the top, .75 right, 1 home
    const a = TAU * s;
    return [-RX * Math.sin(a), -RY * (1 - Math.cos(a))];
  }

  function motion(p, e) {
    const k = ease(p);
    const [x, y] = loop(k + (DWELL / TAU) * Math.sin(TAU * k));
    return [x, y, 0.0, 1.0, 1.0];
  }

  return LC.reaction('roll', { dur: 1.8, motion });
});
