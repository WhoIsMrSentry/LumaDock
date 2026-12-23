/*
 * actions/connecting — Expectant gaze + three pulsing link dots -- connecting.
 * Ported from esplink-mcp-robot src/faces/actions/connecting.py (onboard twin: actions/connecting.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';

  function pose(now) {   // expectant, waiting on the link
    return [Math.sin(now * 1.5) * 3, Math.sin(now * 2.0) * 2, 1.0];
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {   // three dots pulse in sequence -- "connecting"
    const cy = H - 11;
    for (let i = 0; i < 3; i++) {
      const t = (Math.sin(now * 4 - i * 1.1) + 1) / 2;   // staggered 0..1 pulse
      const s = 1.5 + 2.5 * t;
      const x = W / 2 - 10 + i * 10;
      d.ellipse([x - s / 2, cy - s / 2, x + s / 2, cy + s / 2], { fill: 1 });
    }
  }

  return LC.action('connecting', { mood: 'attentive', pose, overlay });
});
