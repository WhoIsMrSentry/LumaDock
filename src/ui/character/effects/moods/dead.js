/*
 * moods/dead — KO -- inked X eyes rocking out of level under a tilted ring of comet-tailed sparkles.
 * Ported from esplink-mcp-robot src/faces/moods/dead.py (onboard twin: moods/dead.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pyRound } = LC.prim;

  const EYES = [[41, 34], [87, 34]];      // resting eye centres, a hair low: slumped
  const ARM = 13.0;                       // X half-span
  const FAT = 3.0;                        // stroke half-width at the cross
  const TIP = 1.8;                        // ... and at the tips
  const ORBIT = [64, 7, 34, 4.5];         // sparkle ring: centre x, y, radius x, y
  const N_STARS = 3;
  const SPIN = 2.2;                       // rad/s
  const TWITCH = 4.0;                     // s per twitch window

  function x(d, cx, cy, arm, rot) {       // four tapered half-strokes: an inked X
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2 + rot;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const px = -uy;
      const py = ux;
      const tx = cx + ux * arm;
      const ty = cy + uy * arm;
      d.polygon([[cx + px * FAT, cy + py * FAT], [tx + px * TIP, ty + py * TIP],
        [tx - px * TIP, ty - py * TIP], [cx - px * FAT, cy - py * FAT]], { fill: 1 });
      d.ellipse([tx - TIP, ty - TIP, tx + TIP, ty + TIP], { fill: 1 });
    }
  }

  function sparkle(d, x0, y0, r) {        // 4-point star: long cross arms, short diagonal glints
    if (r < 1.5) {
      d.point([[x0, y0]], { fill: LC.ACCENT });
      return;
    }
    r = pyRound(r);
    d.line([[x0 - r, y0], [x0 + r, y0]], { fill: LC.ACCENT });
    d.line([[x0, y0 - r], [x0, y0 + r]], { fill: LC.ACCENT });
    if (r >= 3) d.point([[x0 - 1, y0 - 1], [x0 + 1, y0 - 1], [x0 - 1, y0 + 1], [x0 + 1, y0 + 1]], { fill: LC.ACCENT });
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {
    const j = Math.trunc(now / TWITCH);
    const t0 = j * TWITCH + rand(j, 3) * (TWITCH - 0.4);
    const twEye = rand(j, 4) < 0.5 && t0 <= now && now < t0 + 0.35 ? Math.trunc(rand(j, 5) * 2) : -1;
    const rock = Math.sin(now * 0.9);     // the slumped seesaw, -1..1
    EYES.forEach(([cx, cy], i) => {
      const jerk = i === twEye ? 0.12 * Math.sin(now * 60) : 0.0;   // the twitch: a quick shudder
      x(d, cx + ox, cy + oy + (i ? 1.3 : -1.3) * rock, ARM - 2 * (i === twEye ? 1 : 0), 0.05 * rock + jerk);
    });
    const [mx, my, rx, ry] = ORBIT;
    for (let k = 0; k < N_STARS; k++) {
      const a0 = now * SPIN + (k * 2 * Math.PI) / N_STARS;
      for (let n = 4; n >= 0; n--) {      // comet tail first, the sparkle on top
        const a = a0 - n * 0.16;
        const depth = 0.5 + 0.5 * Math.sin(a);   // 1 = near side, 0 = far side
        const px = pyRound(mx + ox + rx * Math.cos(a));
        const py = pyRound(my + ry * Math.sin(a) + 2.2 * rock * Math.cos(a));
        if (n) {
          if (n <= 1 + 2 * depth) d.point([[px, py]], { fill: LC.ACCENT });
        } else {
          const twinkle = 0.8 + 0.2 * Math.sin(now * 11 + k * 2.1);
          sparkle(d, px, py, (1.4 + 3.6 * depth) * twinkle);
        }
      }
    }
  }

  return LC.mood('dead', { bare: true, still: true, decor });
});
