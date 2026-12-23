/*
 * vibes/barcode_scan — Barcode scan -- a band of variable-width bars scrolls past while a bright sweep line tracks across it.
 * Ported from esplink-mcp-robot src/faces/vibes/barcode_scan.py (onboard twin: vibes/barcode_scan.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod } = LC.prim;

  function pose(now) {
    return [0.0, -7.0, 0.5];          // eyes lifted above the band
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const y0 = H - 24;
    const y1 = H - 10;
    const off = Math.trunc(now * 30);
    let x = 4;
    let k = 0;
    while (x < W - 4) {
      const w = 1 + Math.trunc(rand(Math.floor((x + off) / 3)) * 3);
      if (k % 2 === 0) d.rectangle([x, y0, x + w - 1, y1], { fill: 1 });
      x += w;
      k += 1;
    }
    const sx = pmod(now * 60, W);                      // sweep line (the scanner's laser)
    d.line([sx, y0 - 3, sx, y1 + 3], { fill: LC.ACCENT });
  }

  return LC.vibe('barcode_scan', { mood: 'focused', pose, overlay, still: true });
});
