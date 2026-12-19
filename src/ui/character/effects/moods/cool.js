/*
 * moods/cool — Pixel-art "deal-with-it" shades, no eyes -- wanders side to side like eyes.
 * Ported from esplink-mcp-robot src/faces/moods/cool.py (onboard twin: moods/cool.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pyRound } = LC.prim;

  // '#' = dark lens block, gaps inside a lens = the gleam
  const SHADES_ART = [
    '################################',   // connected top bar
    '###############  ###############',   // center bridge notch
    ' ## # ########    ## # ######## ',   // gleam streaks, lower-left of each lens
    '  ## # #######     ## # ######  ',
    '   ## # #####       ## # ####   ',
    '    ########         #######    ',   // angled lens bottoms
  ];
  const BLOCKS = [];
  SHADES_ART.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === '#') BLOCKS.push([c, r]); }));

  function decor(d, W, H, now) {          // pixel-art shades -- wander side to side like eyes
    const u = 3;
    const sway = pyRound(Math.sin(now * 0.7) * 9 + Math.sin(now * 1.7) * 4);
    const x0 = Math.floor((W - SHADES_ART[0].length * u) / 2) + sway;
    const y0 = Math.floor((H - SHADES_ART.length * u) / 2) + pyRound(Math.sin(now * 0.9) * 2);
    for (const [c, r] of BLOCKS) {
      const px = x0 + c * u;
      const py = y0 + r * u;
      d.rectangle([px, py, px + u - 1, py + u - 1], { fill: 1 });
    }
  }

  return LC.mood('cool', { bare: true, decor });
});
