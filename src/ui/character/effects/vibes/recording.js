/*
 * vibes/recording — Recording -- a blinking REC dot and a running mm:ss timer.
 * Ported from esplink-mcp-robot src/faces/vibes/recording.py (onboard twin: vibes/recording.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pmod } = LC.prim;

  const F = LC.font(9);
  const FT = LC.font(13);
  const two = (n) => String(n).padStart(2, '0');

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    if (pmod(now * 1.4, 1.0) < 0.6) d.ellipse([6, 4, 14, 12], { fill: LC.ACCENT });   // ~1.4 Hz blink
    d.text([18, 3], 'REC', { font: F, fill: 1 });
    const t = Math.trunc(now.t);                       // the take's own running time (since this play began)
    const ts = `${two(Math.floor(t / 60))}:${two(t % 60)}`;
    d.text([(W - d.textlength(ts, { font: FT })) / 2, H - 15], ts, { font: FT, fill: 1 });
  }

  return LC.vibe('recording', { mood: 'alert', overlay });
});
