/*
 * moods/lovely — Smitten -- two beating hearts, little hearts drifting up, sparkles twinkling.
 * Ported from esplink-mcp-robot src/faces/moods/lovely.py (onboard twin: moods/lovely.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { sparkle } = LC.painters;
  const { pmod } = LC.prim;

  function heart(d, cx, cy, s, fill = 1) {        // smooth parametric heart centred at (cx, cy), ~s px wide
    const sc = s / 33.0;
    const pts = [];
    for (let i = 0; i < 72; i++) {
      const t = (i * Math.PI) / 36;
      pts.push([cx + 16 * Math.sin(t) ** 3 * sc,
        cy - (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * sc + 2 * sc]);
    }
    d.polygon(pts, { fill });
  }

  function beat(now) {                            // lub-dub: two quick thumps then a rest, ~1 beat/sec
    const p = pmod(now * 1.1, 1.0);
    return Math.exp(-((p * 7) ** 2)) + 0.55 * Math.exp(-(((p - 0.24) * 7) ** 2));
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {
    const s = 30 * (1 + 0.16 * beat(now));        // the pair beats together
    for (const cx of [W * 0.32, W * 0.68]) heart(d, cx + ox, H * 0.5 + oy, s);
    for (let i = 0; i < 2; i++) {                 // a couple of hearts drifting up, looping
      const t = pmod(now * 0.3 + i * 0.5, 1.0);
      const fx = [0.12, 0.88][i] + 0.03 * Math.sin(now * 2 + i);
      heart(d, fx * W, H * (1.0 - t) - 2, 4 + 2 * (1 - t), LC.ACCENT);
    }
    for (let i = 0; i < 2; i++) {                 // a sparkle on each side, twinkling
      const [fx, fy] = [[0.07, 0.22], [0.93, 0.24]][i];
      sparkle(d, fx * W, fy * H, 1.5 + 2 * Math.abs(Math.sin(now * 3 + i * 1.6)));
    }
  }

  return LC.mood('lovely', { bare: true, decor });
});
