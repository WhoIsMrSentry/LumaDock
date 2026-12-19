/*
 * vibes/boot_draw — Boot sequence -- a blinking cursor, then a scanline wipes down and the eyes 'draw in' row by row.
 * Ported from esplink-mcp-robot src/faces/vibes/boot_draw.py (onboard twin: vibes/boot_draw.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pmod } = LC.prim;

  const CURSOR = 1.0;                 // blinking-cursor beat
  const WIPE = 1.6;                   // scanline reveal
  const DONE = CURSOR + WIPE;         // fully drawn -> end

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const t = now.t;
    if (t < CURSOR) {                                  // blank screen + blinking block cursor
      d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });
      if (pmod(Math.trunc(now * 2), 2) === 0) d.rectangle([6, H - 12, 14, H - 6], { fill: LC.ACCENT });
    } else if (t < DONE) {                             // scanline wipe reveals the eyes top-down
      const y = Math.trunc(((t - CURSOR) / WIPE) * H);
      d.rectangle([0, y, W - 1, H - 1], { fill: 0 });  // everything below is still 'undrawn'
      d.line([0, y, W - 1, y], { fill: 1 });           // the bright scan line
    }
    // t >= DONE: fully drawn -> expired hands back to the normal face
  }

  function expired(now) {
    return now.t >= DONE;
  }

  return LC.vibe('boot_draw', { mood: 'neutral', overlay, expired });
});
