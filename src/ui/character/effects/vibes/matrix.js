/*
 * vibes/matrix — Code rain -- Pip jacked into the matrix: glyph columns stream down past the eyes.
 * Ported from esplink-mcp-robot src/faces/vibes/matrix.py (onboard twin: vibes/matrix.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod } = LC.prim;

  const CHARS = '01<>*+=$#%&8Z7XK';
  const STEP = 8;                     // column spacing (px)
  const CH = 9;                       // glyph cell height (px)
  const TAIL = 6;                     // glyphs per falling stream
  const FONT = LC.font(9);

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const span = H + TAIL * CH;
    const tick = Math.trunc(now * 5);
    for (let c = 0; c < Math.floor(W / STEP); c++) {
      const x = c * STEP + 1;
      const head = pmod(now * (16 + rand(c) * 34) + rand(c, 1) * span, span);   // per-column fall, wraps
      for (let k = 0; k < TAIL; k++) {
        const y = head - k * CH;
        if (-CH < y && y < H) {
          const ch = CHARS[Math.trunc(rand(c, k, tick) * CHARS.length)];       // glyphs flicker as they fall
          d.text([x, y], ch, { font: FONT, fill: 1 });
        }
      }
    }
  }

  return LC.vibe('matrix', { mood: 'focused', overlay });
});
