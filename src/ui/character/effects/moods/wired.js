/*
 * moods/wired — Wired -- caffeine tremor, eyelid twitches with stress marks, a trembling mug with steam.
 * Ported from esplink-mcp-robot src/faces/moods/wired.py (onboard twin: moods/wired.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pyRound, radians } = LC.prim;

  const EYES = [[41, 32], [87, 32]];      // resting eye centres, before the gaze offset
  const HALF = 20;                        // eye half-size with dw=dh=3 (+ a pixel of margin)
  const TWITCH = 3.0;                     // s per twitch window

  function twitch(now) {                  // (strength 0..1, eye index) of the current twitch
    const j = Math.trunc(now / TWITCH);
    const t0 = j * TWITCH + rand(j, 8) * (TWITCH - 0.5);
    if (rand(j, 7) < 0.7 && t0 <= now && now < t0 + 0.45) return [1.0 - (now - t0) / 0.45, Math.trunc(rand(j, 9) * 2)];
    return [0.0, 0];
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {
    const [tw, side] = twitch(now);
    if (tw) {
      const ex = EYES[side][0] + ox;
      const ey = EYES[side][1] + oy;
      const lid = (2 + 5 * tw) * (0.5 + 0.5 * Math.sin(now * 70));   // the lid flutters down and back
      if (lid >= 1) d.rectangle([ex - HALF, ey - HALF - 2, ex + HALF, ey - HALF + lid], { fill: 0 });
      const sgn = side === 0 ? -1 : 1;              // stress marks at its outer corner
      const bx = ex + sgn * 22;
      const by = ey - 20;
      for (let k = 0; k < 3; k++) {
        const a = radians(-90 + sgn * (25 + 30 * k));
        const r0 = 2;
        const r1 = 2 + 3 * tw + (k === 1 ? 1 : 0);
        d.line([[bx + r0 * Math.cos(a), by + r0 * Math.sin(a)], [bx + r1 * Math.cos(a), by + r1 * Math.sin(a)]], { fill: LC.ACCENT });
      }
    }
    const sx = pyRound(0.6 * Math.sin(now * 41)); // the mug trembles with Pip
    const cx = W - 20 + sx;
    const cy = H - 10;
    d.rounded_rectangle([cx, cy, cx + 12, cy + 9], { radius: 2, fill: 1 });           // cup
    d.arc([cx + 11, cy + 1, cx + 17, cy + 8], -80, 80, { fill: 1, width: 2 });         // handle
    const slosh = Math.sin(now * 9) * 0.8;          // the coffee's surface, jiggling inside the rim
    d.line([[cx + 2, cy + 2 + slosh], [cx + 10, cy + 2 - slosh]], { fill: 0 });
    for (let i = 0; i < 2; i++) {                   // steam: two curls rising, widening, thinning at the top
      const x0 = cx + 3 + i * 6;
      const pts = [];
      for (let j = 0; j < 10; j++) {
        const f = j / 9;
        pts.push([x0 + Math.sin(f * 5.5 - now * 3.2 + i * 2) * (0.9 + 1.5 * f), cy - 1 - f * 12]);
      }
      d.line(pts.slice(0, 7), { fill: 1, joint: 'curve' });
      d.point([pts[7], pts[9]], { fill: 1 });
    }
  }

  return LC.mood('wired', { dw: 3, dh: 3, sway: [0.45, 31], decor });   // sway = a fine caffeine tremor
});
