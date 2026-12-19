/*
 * vibes/cylon — Cylon / Knight Rider eye -- a red-scanner sweep: a row of LED segments with a bright lens gliding back and forth across the bare panel (no visor frame).
 * Ported from esplink-mcp-robot src/faces/vibes/cylon.py (onboard twin: vibes/cylon.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';

  const MID = 32;                     // scanner centre line
  const HH = 9;                       // beam max half-height
  const X0 = 14;                      // first / last segment centre
  const X1 = 114;
  const STEP = 6;                     // LED segment spacing -> the segmented KITT look
  const REACH = 20.0;                 // glow half-width (px) at the turns
  const SHARP = 1.4;                  // how strongly the afterglow favours the trailing side
  const SHAPE = 0.92;                 // 0->pure sine (dwells at ends); ->1 rounded triangle (constant speed)

  const SEGS = [];
  for (let x = X0; x <= X1; x += STEP) SEGS.push(x);
  const MIDX = (X0 + X1) / 2;
  const SPAN = (X1 - X0) / 2;
  const ASIN_K = Math.asin(SHAPE);

  // The original thresholds each pixel's glow against a 4x4 Bayer matrix (ordered dither, so the
  // 1-bit panel shows a gradient). Here the glow IS the pixel's alpha: accumulate it in a grid and
  // blit it -- the same gradient, without the dot pattern.
  function overlay(d, W, H, now, ox = 0, oy = 0) {
    d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });          // the scanner owns the whole face

    const t = now * 1.7;                                       // ~3.7s round trip, loops on sin
    const u = Math.asin(SHAPE * Math.sin(t)) / ASIN_K;         // rounded triangle: near-constant speed
    const sweep = MIDX + u * SPAN;
    const vn = Math.cos(t);                                    // velocity direction, smooth through 0

    const g = now.store.glow || (now.store.glow = new LC.Grid(W, H));
    g.clear();
    for (const sx of SEGS) {
      const s = sx - sweep;
      const side = (s * vn) / REACH;                           // >0 ahead of travel, <0 trailing
      const reach = REACH * (0.55 + 0.95 / (1.0 + Math.exp(side * SHARP)));   // longer behind, smoothly
      const bloom = Math.exp(-((s / reach) ** 2));             // bloom of this segment, 0..1
      if (bloom < 0.06) continue;
      const hh = Math.trunc(HH * (0.4 + 0.6 * bloom));         // tall at the lit core, short at the ends
      for (let y = MID - hh; y <= MID + hh; y++) {
        const vy = 1.0 - Math.abs(y - MID) / (hh + 0.5);       // vertical taper -> rounded segment
        const lit = bloom * (0.5 + 0.5 * vy);
        for (let x = sx - 1; x <= sx + 1; x++) g.put(x, y, lit);   // 3px-wide LED bar
      }
    }
    g.blit(d, { fill: 1, smooth: false });

    const cx = Math.trunc(sweep);                              // blazing solid core
    d.rectangle([cx - 1, MID - HH, cx + 1, MID + HH], { fill: 1 });
  }

  return LC.vibe('cylon', { mood: 'alert', overlay, still: true });
});
