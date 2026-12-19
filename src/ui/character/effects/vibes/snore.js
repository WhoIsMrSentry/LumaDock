/*
 * vibes/snore — Deep snore -- eyes flat shut while the whole face slowly heaves with each breath and a big 'Z' swells out on every exhale.
 * Ported from esplink-mcp-robot src/faces/vibes/snore.py (onboard twin: vibes/snore.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pmod } = LC.prim;

  const BREATH = 2.6;                 // one inhale+snore cycle (s) -- slow, heavy sleep
  const FZ = [LC.font(8), LC.font(11), LC.font(15)];

  function pose(now) {
    const heave = Math.sin((now / BREATH) * 2 * Math.PI);   // chest rises on inhale, sinks on exhale
    return [0.0, 6.0 + heave * 2.0, 1 / 36];                // 1px lids, a touch low, gently heaving
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const b = pmod(now / BREATH, 1.0);
    if (b < 0.45) return;                                    // inhale -- quiet, nothing puffs out yet
    const e = (b - 0.45) / 0.55;                             // 0..1 snore/exhale progress
    for (let k = 0; k < 2; k++) {                            // a little burst of Z's pushed out on the snore
      const ek = e - k * 0.3;
      if (ek >= 0.0 && ek < 0.9) {
        const fi = Math.min(2, Math.trunc(ek * 3));          // the Z swells small -> big as it drifts up
        // accent like sleepy's z z Z (the same sleep motif across the port)
        d.text([W * 0.58 + ek * 12 + k * 4 + ox, H * 0.5 - ek * 26], 'Z', { font: FZ[fi], fill: LC.ACCENT });
      }
    }
  }

  return LC.vibe('snore', { mood: 'neutral', pose, overlay, still: true });
});
