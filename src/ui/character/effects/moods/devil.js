/*
 * moods/devil — Devil -- a sharp glare with slit pupils under curved horns, embers drifting up past them.
 * Ported from esplink-mcp-robot src/faces/moods/devil.py (onboard twin: moods/devil.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod } = LC.prim;
  const { glare } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {  // wicked glare + a tall slit pupil, nudged toward the nose
    glare(d, x, y, w, h, 0.6, ir);
    const cx = x + w * (ir ? 0.44 : 0.56);
    const top = y + h * 0.44;
    const bot = y + h * 0.9;
    const half = Math.max(2.0, w * 0.08);
    d.polygon([[cx, top], [cx + half, (top + bot) / 2], [cx, bot], [cx - half, (top + bot) / 2]], { fill: 0 });
  }

  const HORN = [[-8, 15], [-12, 10], [-12, 4], [-8, 0], [-6, 5], [-5, 9], [2, 15]];

  function horn(d, ox, oy, side, W) {     // one crescent horn above an eye's outer corner, curling outward
    const cx = W / 2 + side * 31 + ox;
    d.polygon(HORN.map(([px, py]) => [cx + side * -px, py + oy]), { fill: 1 });
  }

  function embers(d, W, now, ox, oy) {    // a few sparks rising past the horns, flickering as they climb
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? -1 : 1;
      const u = pmod(now * 0.35 + rand(i), 1.0);
      const x = W / 2 + side * (44 + 6 * rand(i, 1)) + 2 * (rand(i, Math.trunc(now * 6)) - 0.5) + ox;
      const y = 16 - u * 17 + oy;
      if (rand(i, Math.trunc(now * 10)) > 0.25) {
        d.point([[x, y]], { fill: LC.ACCENT });
        if (u < 0.4) d.point([[x, y + 1]], { fill: LC.ACCENT });   // fresh sparks are a touch bigger
      }
    }
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {
    horn(d, ox, oy, -1, W);
    horn(d, ox, oy, 1, W);
    embers(d, W, now, ox, oy);
  }

  return LC.mood('devil', { dw: -4, dh: -8, paint, decor });
});
