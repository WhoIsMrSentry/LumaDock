/*
 * moods/cat — Cat -- almond slit-pupil eyes, twitching ears, shimmering whiskers and a tiny :3 nose+mouth.
 * Ported from esplink-mcp-robot src/faces/moods/cat.py (onboard twin: moods/cat.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod } = LC.prim;
  const { brow } = LC.painters;

  // almond cat eye -- a slanted top lid, a vertical slit pupil, a glint
  function paint(d, x, y, w, h, r, ir) {
    brow(d, x, y, w, h, 0.14, 0.0, ir);                        // top slants gently up-and-out
    const cx = x + w / 2;
    const top = y + h * 0.24;
    const bot = y + h * 0.9;
    const midy = (top + bot) / 2;
    const half = Math.max(2.0, w * 0.105);
    d.polygon([[cx, top], [cx + half, midy], [cx, bot], [cx - half, midy]], { fill: 0 });   // tall slit pupil
    const g = top + (bot - top) * 0.36;
    d.ellipse([cx - 2, g - 2, cx + 2, g + 2], { fill: 1 });                                // bright catchlight
  }

  // A quick ear twitch: 0 at rest, a brief 0->1->0 burst every ~4s, staggered per ear by seed.
  function flick(now, seed) {
    const p = pmod(now / 4.0 + rand(seed), 1.0);
    return p < 0.09 ? Math.sin((p / 0.09) * Math.PI) : 0.0;
  }

  // One slim cat ear drawn as an open V -- two 2px strokes meeting at a soft tip, base left open.
  function ear(d, a, b, tip, now, side) {
    const f = flick(now, side);
    const tx = tip[0] + f * 3 * side;
    const ty = tip[1] - f * 1.5;
    d.line([a, [tx, ty], b], { fill: 1, width: 2, joint: 'curve' });
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {
    ear(d, [28 + ox, 15 + oy], [45 + ox, 12 + oy], [35 + ox, 1 + oy], now, -1);                // left
    ear(d, [W - 28 + ox, 15 + oy], [W - 45 + ox, 12 + oy], [W - 35 + ox, 1 + oy], now, 1);     // right
    [-6, 0, 6].forEach((dy, i) => {                    // whiskers: three a side, tips shimmering
      const wob = Math.sin(now * 2.0 + i) * 1.2;
      d.line([[25 + ox, 40 + oy], [3 + ox, 36 + dy + oy + wob]], { fill: 1 });
      d.line([[W - 25 + ox, 40 + oy], [W - 3 + ox, 36 + dy + oy + wob]], { fill: 1 });
    });
    const nx = W / 2 + ox;                             // nose + a soft :3 mouth below the eyes
    const ny = 47 + oy;
    d.polygon([[nx - 3, ny - 1], [nx + 3, ny - 1], [nx, ny + 2]], { fill: LC.ACCENT });
    d.arc([nx - 6, ny + 1, nx, ny + 6], 0, 180, { fill: 1 });
    d.arc([nx, ny + 1, nx + 6, ny + 6], 0, 180, { fill: 1 });
  }

  return LC.mood('cat', { dw: -6, dh: -8, paint, decor });   // smaller eyes -> room for ears
});
