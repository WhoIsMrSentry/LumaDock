/*
 * vibes/dice_roll — A d20 -- rolls once: the hex die tumbles for a beat, settles on a number it holds for five seconds, then hands the face back to normal.
 * Ported from esplink-mcp-robot src/faces/vibes/dice_roll.py (onboard twin: vibes/dice_roll.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand } = LC.prim;

  const ROLL = 1.4;                   // s of tumbling before it settles
  const SHOW = 5.0;                   // s holding the result
  const DONE = ROLL + SHOW;
  const F = LC.font(11);

  function pose(now) {
    return [0.0, 9.0, 0.55];          // small eyes, low, looking up at the die
  }

  function hexagon(d, cx, cy, r) {
    const pts = [];
    for (let k = 0; k < 6; k++) {
      pts.push([cx + r * Math.cos(Math.PI / 6 + (k * Math.PI) / 3), cy + r * Math.sin(Math.PI / 6 + (k * Math.PI) / 3)]);
    }
    d.polygon(pts, { outline: 1 });
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const t = now.t;
    const cx = Math.floor(W / 2);
    const cy = 12;
    let n;
    let jx;
    let jy;
    if (t < ROLL) {                                    // tumbling: number + position flicker
      const k = Math.trunc(now * 18);
      n = 1 + Math.trunc(rand(k) * 20);
      jx = (rand(k, 1) - 0.5) * 3;
      jy = (rand(k, 2) - 0.5) * 3;
    } else {                                           // settled, held for SHOW
      n = 1 + Math.trunc(rand(now.seed) * 20);         // rolled once per play
      jx = 0.0;
      jy = 0.0;
    }
    hexagon(d, cx + jx, cy + jy, 10);
    const s = String(n);
    d.text([cx + jx - d.textlength(s, { font: F }) / 2, cy + jy - 6], s, { font: F, fill: 1 });
  }

  function expired(now) {
    return now.t >= DONE;             // roll + show done -> back to natural
  }

  return LC.vibe('dice_roll', { mood: 'neutral', pose, overlay, expired, still: true });
});
