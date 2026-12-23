/*
 * vibes/defrag_blocks — Defrag -- a grid of cells packs in left-to-right (with a little shuffle noise running ahead of the front), wraps, repeats.
 * Ported from esplink-mcp-robot src/faces/vibes/defrag_blocks.py (onboard twin: vibes/defrag_blocks.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod } = LC.prim;

  const COLS = 16;
  const ROWS = 2;
  const CELL = 6;

  function pose(now) {
    return [0.0, -6.0, 0.6];          // glance up off the disk
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const x0 = Math.floor((W - COLS * CELL) / 2);
    const y0 = H - ROWS * CELL - 2;
    const front = pmod(Math.trunc(now * 4), COLS * ROWS + 8);   // progress, with a pause each wrap
    const ticks = [];
    for (let i = 0; i < COLS * ROWS; i++) {
      const cx = x0 + (i % COLS) * CELL;
      const cy = y0 + Math.floor(i / COLS) * CELL;
      if (i < front || rand(i, Math.trunc(now * 3)) < 0.15) {    // packed, plus a shuffle ahead
        d.rectangle([cx, cy, cx + CELL - 2, cy + CELL - 2], { fill: 1 });
      } else {
        ticks.push([cx, cy]);                                     // empty-cell tick
      }
    }
    d.point(ticks, { fill: 1 });
  }

  return LC.vibe('defrag_blocks', { mood: 'focused', pose, overlay });
});
