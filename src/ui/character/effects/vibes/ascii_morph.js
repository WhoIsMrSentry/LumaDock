/*
 * vibes/ascii_morph — Eyes dissolve, then reassemble as Pip himself drawn in ASCII art -- a little bot head whose two `[o]` eyes land where the real eyes sit (Pip has no mouth, so neither does his portrait) -- hold, then scatter back to natural.
 * Ported from esplink-mcp-robot src/faces/vibes/ascii_morph.py (onboard twin: vibes/ascii_morph.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep } = LC.prim;

  // the character, monospace grid -- two bracket eyes on a framed head, no mouth (the eyes ARE Pip)
  const ART = [
    '.------------.',
    '|            |',
    '| [o]    [o] |',
    '|            |',
    "'------------'",
  ];
  const CELL_W = 7;                   // px per glyph cell (tuned so the [o] eyes line up with real eyes)
  const CELL_H = 11;
  const ARTW = ART[0].length * CELL_W;
  const ARTH = ART.length * CELL_H;
  const GLYPHS = [];                  // (char, x, y) of every non-blank cell
  ART.forEach((line, r) => {
    for (let c = 0; c < line.length; c++) if (line[c] !== ' ') GLYPHS.push([line[c], c * CELL_W, r * CELL_H]);
  });

  const IN = 1.0;                     // s: assemble / hold the face / scatter -- 3s total
  const HOLD = 1.0;
  const OUT = 1.0;
  const DUR = IN + HOLD + OUT;
  const FLY = 30.0;                   // px a glyph flies in from while assembling
  const F = LC.font(10);

  function done(now) {
    return now.t >= DUR;
  }

  /** 0 = solid eyes, 1 = full ASCII face; ramps up, plateaus through the hold, ramps back. */
  function phase(now) {
    let t = now.t;
    if (t < IN) return smoothstep(t / IN);
    t -= IN;
    if (t < HOLD) return 1.0;
    t -= HOLD;
    return 1.0 - smoothstep(t / OUT);
  }

  function pose(now) {
    return [0.0, 0.0, 1.0 - 0.92 * phase(now)];      // real eyes melt down as the glyphs take over
  }

  /** Erase the real eyes' outer wings, narrowing them to nothing as m->1 (pose melts height, this width). */
  function collapseEyes(d, m, ox, oy) {
    const keep = 18.0 * (1.0 - m);                   // visible half-width per eye -> 0 as glyphs win
    for (const cx of [41 + ox, 87 + ox]) {           // the two resting eye centres
      d.rectangle([cx - 19, 13 + oy, cx - keep, 51 + oy], { fill: 0 });
      d.rectangle([cx + keep, 13 + oy, cx + 19, 51 + oy], { fill: 0 });
    }
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const m = phase(now);
    if (m < 0.02) return;
    collapseEyes(d, m, ox, oy);
    const x0 = (W - ARTW) / 2 + ox;
    const y0 = (H - ARTH) / 2 + oy;
    for (const [ch, gx, gy] of GLYPHS) {
      const a = rand(gx, gy);                        // staggered arrival: each glyph settles at its own m
      const local = smoothstep((m - a * 0.5) / 0.5);
      if (local < 0.02) continue;
      const ang = rand(gx, gy, 7) * LC.TAU;
      const dist = (1.0 - local) * FLY;              // fly in from a random direction, home in as it settles
      d.text([x0 + gx + Math.cos(ang) * dist, y0 + gy + Math.sin(ang) * dist], ch, { font: F, fill: 1 });
    }
  }

  return LC.vibe('ascii_morph', { mood: 'neutral', pose, overlay, expired: done, still: true });
});
