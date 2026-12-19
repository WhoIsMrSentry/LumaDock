/*
 * reactions/laugh — Ha-ha-ha-ha -- four lower and lower hops with happy squinted slits, squash & stretch.
 * Ported from esplink-mcp-robot src/faces/reactions/laugh.py (onboard twin: reactions/laugh.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const HOPS = [10.0, 9.0, 7.0, 5.0];     // px each "ha" lifts
  const SLIT = 0.5;                       // laughing eyes: squinted to half height

  function hop(p) {                       // (height of this hop, contact 0..1 how hard it's landing)
    const i = Math.min(Math.trunc(p * HOPS.length), HOPS.length - 1);
    const q = p * HOPS.length - i;
    const air = 4 * q * (1 - q);
    return [HOPS[i] * air, Math.max(0.0, 1 - Math.min(q, 1 - q) / 0.12)];
  }

  function motion(p, e) {
    const [y, contact] = hop(p);
    const slit = 1.0 - (1.0 - SLIT) * Math.min(1.0, p / 0.08, (1 - p) / 0.08);   // squint in, laugh, open
    const stretch = (y / HOPS[0]) * 0.08 - contact * 0.15;
    return [0.0, -y, 0.0, 1.0 - 0.6 * stretch, slit * (1.0 + stretch)];
  }

  return LC.reaction('laugh', { dur: 1.3, motion });
});
