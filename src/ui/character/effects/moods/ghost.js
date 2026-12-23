/*
 * moods/ghost — Ghost -- see-through eyes with a solid rim and a wavy sheet hem, wisps curling up off them.
 * Ported from esplink-mcp-robot src/faces/moods/ghost.py (onboard twin: moods/ghost.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod } = LC.prim;

  const EYES = [[41, 32], [87, 32]];      // resting eye centres, before the gaze offset

  // translucent body: the original punched a 1px checkerboard inside the rim (a 50% dither) --
  // here the inside is carved to real 50% alpha, keeping a solid 3px rim.
  function paint(d, x, y, w, h, r, ir) {
    const x0 = Math.trunc(x + 3);
    const y0 = Math.trunc(y + 3);
    const x1 = Math.trunc(x + w - 2) - 1;
    const y1 = Math.trunc(y + h - 2) - 1;
    if (x1 > x0 && y1 > y0) d.rounded_rectangle([x0, y0, x1, y1], { radius: Math.max(0, r - 3), fill: LC.alpha(0, 0.5) });
    for (let k = 0; k < 3; k++) {         // three bites out of the bottom edge -> the sheet's hem
      const bx = x + (w * (k + 0.5)) / 3;
      d.ellipse([bx - w / 7, y + h - 5, bx + w / 7, y + h + 6], { fill: 0 });
    }
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {   // wisps rising off the eyes, swaying as they go
    for (let i = 0; i < 6; i++) {
      const u = pmod(now * 0.3 + rand(i), 1.0);
      const [cx, cy] = EYES[i % 2];
      const x = cx + ox + (rand(i, 3) - 0.5) * 28 + Math.sin(now * 2 + i) * 2;
      if (u < 0.8) d.point([[x, cy + oy - 18 - u * 14]], { fill: 1 });
    }
  }

  return LC.mood('ghost', { dw: -4, dh: 4, sway: [1.0, 1.1], paint, decor });
});
