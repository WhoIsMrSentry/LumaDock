/*
 * moods/frozen — Frozen -- ice eyes with one glint; icicles grow, drip, a light sweeps the ice, snow drifts.
 * Ported from esplink-mcp-robot src/faces/moods/frozen.py (onboard twin: moods/frozen.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { flip, rand, smoothstep, pmod } = LC.prim;

  const EYES = [[41, 32], [87, 32]];      // resting eye centres, before the gaze offset
  const HALF_W = 17;
  const HALF_H = 15;                      // eye half-size with dw=-2, dh=-6
  const FREEZE_S = 4.0;                   // seconds for the icicles to grow in
  const G = 140;                          // px/s^2 -- a falling drip
  const ICICLES = [[[-9, 8, 4], [0, 13, 5], [9, 6, 3]],   // per eye: (x offset, length, width)
    [[-8, 6, 3], [2, 12, 5], [10, 9, 4]]];
  const DRIP = 2.8;                       // s per drip, from each eye's longest icicle

  function paint(d, x, y, w, h, r, ir) {  // one cold glint: two short parallel slashes
    if (h < 10) return;
    const gx = x + w * (ir ? 0.22 : 0.6);
    const gy = y + h * 0.18;
    for (const k of [0, 3]) d.line([[gx + k, gy + 6], [gx + 5 + k, gy]], { fill: 0 });
  }

  function icicle(d, x, top, ln, wd) {    // tapered to a needle tip, with a carved glassy streak
    const n = Math.max(2, Math.trunc(ln));
    const left = [];
    for (let i = 0; i <= n; i++) left.push([x - (wd / 2) * (1 - i / n) ** 0.85, top + (i / n) * ln]);
    const right = left.map(([px, py]) => [2 * x - px, py]);
    d.polygon(left.concat(right.reverse()), { fill: 1 });
    if (wd >= 5 && ln > 6) d.line([[x - 1, top + 1], [x - 0.5, top + ln * 0.5]], { fill: 0 });
  }

  function drip(d, x, tip, phase, H) {    // swell into a teardrop, let go, stretch as it falls
    const u = pmod(phase / DRIP, 1.0);
    if (u < 0.62) {
      const k = u / 0.62;
      const r = 1.5 * smoothstep(k);
      if (r > 0.3) d.ellipse([x - r, tip + 1, x + r, tip + 1 + 2 * r * (1 + 1.3 * k ** 3)], { fill: 1 });
      return;
    }
    const t = (u - 0.62) * DRIP;
    const y = tip + 4 + 0.5 * G * t * t;
    if (y < H) d.line([[x, y], [x, y + 1 + G * t * 0.03]], { fill: 1 });
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {
    const f = smoothstep(now.t / FREEZE_S);   // icicles grow in from each fresh freeze
    EYES.forEach(([ex, ey], e) => {
      const cx = ex + ox;
      const top = ey + oy - HALF_H;
      const base = ey + oy + HALF_H;
      for (let xx = Math.trunc(cx) - 15; xx < Math.trunc(cx) + 16; xx++) {   // a thin wavy ice drape
        d.line([[xx, base - 1], [xx, base + f * (1 + 0.8 * Math.sin(xx * 0.7 + cx))]], { fill: 1 });
      }
      for (const [dx, ln, wd] of ICICLES[e]) icicle(d, cx + dx, base + 1, ln * f, wd);
      if (f > 0.95) {
        const [dx, ln] = ICICLES[e].reduce((m, i) => (i[1] > m[1] ? i : m));
        drip(d, cx + dx, base + 1 + ln, now + e * 1.4, H);
      }
      const sweep = pmod(now, 6.0) / 0.7;  // every 6 s a soft light sweeps across the ice
      if (sweep < 1) {
        const gx = cx - HALF_W - 10 + sweep * (2 * HALF_W + 20);
        d.line([[gx, top + 2], [gx - 9, base - 2]], { fill: 0 });
      }
    });
    for (let i = 0; i < 7; i++) {         // a little slow snow, flipped so it shows over the eyes
      const y = pmod(now * (4 + 3 * rand(i, 4)) + rand(i, 5) * 72, 72) - 4;
      flip(d, rand(i, 6) * W + Math.sin(now * 0.8 + i) * 2, y);
    }
  }

  return LC.mood('frozen', { dw: -2, dh: -6, sway: [0.35, 28], still: true, paint, decor });   // sway = a shiver
});
