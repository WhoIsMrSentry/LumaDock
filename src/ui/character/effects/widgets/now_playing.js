/*
 * widgets/now_playing — Now playing -- a little equalizer bouncing to the beat, with a music note.
 * Ported from esplink-mcp-robot src/faces/widgets/now_playing.py (onboard twin: widgets/now_playing.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';

  const BARS = 15;

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const gap = (W - 8) / BARS;
    for (let i = 0; i < BARS; i++) {
      const h = 2 + (Math.sin(now * (4 + (i % 5) * 1.7) + i) * 0.5 + 0.5) * 12;   // per-bar bounce
      const x = 4 + i * gap;
      d.rectangle([x, H - h, x + 3, H - 1], { fill: 1 });
    }
    d.ellipse([6, 8, 11, 12], { fill: 1 });             // note head
    d.line([11, 10, 11, 2], { fill: 1 });               // stem
    d.line([11, 2, 15, 3], { fill: 1 });                // flag
  }

  return LC.widget('now_playing', { mood: 'happy', overlay });
});
