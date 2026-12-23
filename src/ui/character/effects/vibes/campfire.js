/*
 * vibes/campfire — Campfire -- one big fire: a tall central flame flanked by smaller tongues, each flickering on its own; embers rise, accelerate and sway as they cool, and the odd spark pops off the crown.
 * Ported from esplink-mcp-robot src/faces/vibes/campfire.py (onboard twin: vibes/campfire.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod } = LC.prim;

  const TONGUES = [   // (x-offset from centre, half-width, max height, seed) -- different spikes
    [-13, 5, 14, 0],
    [-7, 7, 24, 1],
    [0, 9, 36, 2],                    // the tall central spike
    [6, 7, 26, 3],
    [13, 5, 16, 4],
  ];
  const FIRE = LC.ACCENT;             // the fire is the one hot prop: flames, embers, sparks

  function pose(now) {
    return [0.0, 5.0, 1.0];           // eyes full-open, gazing down into the fire -- focused, not bored
  }

  function tongue(d, cx, base, w, h, sway) {
    const tip = cx + sway;                                       // the tip leans with the draught
    d.polygon([[cx - w, base], [cx + w, base], [tip + 1, base - h], [tip - 2, base - h * 0.7]], { fill: FIRE });
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const cx = Math.floor(W / 2);
    const base = H - 1;
    const t = Math.trunc(now * 14);                              // flicker tick
    for (const [dx, w, hmax, seed] of TONGUES) {
      const h = hmax * (0.55 + 0.45 * rand(seed, t));            // each tongue's height jitters on its own
      const sway = (rand(seed, t + 7) - 0.5) * 6;
      tongue(d, cx + dx, base, w, h, sway);
    }
    const specks = [];
    for (let k = 0; k < 8; k++) {                                // embers: rise, accelerate, sway, vary in size
      const life = pmod(now * (0.5 + 0.4 * rand(k, 3)) + rand(k, 9), 1.0);
      const ex = cx + (rand(k, 1) - 0.5) * 30 + Math.sin(now * 2 + k) * life * 7;   // turbulence widens as it rises
      const ey = base - 8 - life ** 0.8 * (H - 8);               // buoyancy fades near the top
      if (rand(k, 5) > 0.5) specks.push([ex, ey]);
      else d.rectangle([ex, ey, ex + 1, ey + 1], { fill: FIRE });   // a fatter, slower ember
    }
    if (rand(t) > 0.82) specks.push([cx + (rand(t, 2) - 0.5) * 18, base - 32 - rand(t, 4) * 8]);   // a spark off the crown
    d.point(specks, { fill: FIRE });
  }

  return LC.vibe('campfire', { mood: 'focused', pose, overlay });
});
