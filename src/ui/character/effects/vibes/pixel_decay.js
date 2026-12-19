/*
 * vibes/pixel_decay — Pixel decay -- the eyes crumble to sand, once, and stay.
 * Ported from esplink-mcp-robot src/faces/vibes/pixel_decay.py (onboard twin: vibes/pixel_decay.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod } = LC.prim;

  // Pixels flake off ONE AT A TIME (random order, not in rows), fall under gravity, and the wind
  // carries them across the full-width ground into drifting dunes. The sand is then conserved and
  // endlessly reshaped: the wind keeps lifting grains off the dune crests and dropping them
  // downwind. Plays ONCE: it does not loop or reform; re-firing the activity (a >0.5s gap) restarts.
  // Pixel sand is the design here, so grains, holes and dunes stay crisp whole pixels.
  const EYE_TOP = 14;
  const EYE_BOT = 50;
  const L0 = 23;                                    // the two eye x-spans (engine defaults)
  const L1 = 59;
  const R0 = 69;
  const R1 = 105;
  const GROUND = 63;                                // ground line / top row sand rests on
  const FLOOR = 62;
  const G = 48.0;          // gravity px/s^2 -- gentle, the fall is watchable
  const DRAG = 1.8;        // air drag on flying grains
  const SLOPE = 1;         // angle of repose (max stable neighbour step) -> low, wide dunes
  const DISS = 8.0;        // s to fully crumble the eyes
  const GRAIN_P = 0.22;    // fraction of flaked pixels that become real sand (keeps the dunes low)
  const SALT = 2;          // grains the wind lifts off the crests per frame (saltation -> migration)

  /** Every eye pixel, in a fixed shuffled order -- the order they flake off. */
  const EYEPIX = (() => {
    const px = [];
    for (const [a, b] of [[L0, L1], [R0, R1]]) {
      for (let x = a; x <= b; x++) for (let y = EYE_TOP; y <= EYE_BOT; y++) px.push([x, y, rand(x, y)]);
    }
    px.sort((p, q) => p[2] - q[2]);               // stable, like Python's sort(key=...)
    return px.map((p) => [p[0], p[1]]);
  })();
  const NPIX = EYEPIX.length;

  const wind = (now) => 22.0 * Math.sin(now * 0.13) + 9.0 * Math.sin(now * 0.47 + 1.3);   // slow reverse + gusts

  function state(now) {                           // the Python module globals, per play
    const s = now.store;
    if (!s.decay) s.decay = { grains: [], pile: new Int32Array(128), removed: 0, t0: null, last: null, holes: null };
    return s.decay;
  }

  function reset(s, now) {
    s.removed = 0;
    s.grains = [];
    s.pile.fill(0);
    s.t0 = now;
    if (s.holes) s.holes.clear();
  }

  /** Drop a grain on column gx, rolling it downhill until the slope is stable (angle of repose). */
  function settle(pile, gx) {
    let guard = 0;
    while (guard < 60) {
      guard += 1;
      let best = null;                            // min((height, column)) over the downhill options
      if (gx > 0 && pile[gx] - pile[gx - 1] > SLOPE) best = [pile[gx - 1], gx - 1];
      if (gx < 127 && pile[gx] - pile[gx + 1] > SLOPE) {
        const o = [pile[gx + 1], gx + 1];
        if (best === null || o[0] < best[0] || (o[0] === best[0] && o[1] < best[1])) best = o;
      }
      if (best === null) break;
      gx = best[1];
    }
    pile[gx] += 1;
  }

  function overlay(d, W, H, now) {
    const s = state(now);
    const t = +now;
    let prev = s.last;
    if (prev === null || t - prev > 0.5 || t < prev) {   // first frame / re-fire -> restart
      reset(s, t);
      prev = t;
    }
    s.last = t;
    const dt = Math.min(0.1, t - prev);
    const w = wind(t);
    const pile = s.pile;
    if (!s.holes) s.holes = new LC.Grid(128, 64);

    const target = Math.min(NPIX, Math.trunc(((t - s.t0) / DISS) * NPIX));   // crumble up to the time budget
    while (s.removed < target) {
      const [x, y] = EYEPIX[s.removed];
      s.removed += 1;
      s.holes.set(x, y, 1);
      if (y === EYE_TOP) s.holes.set(x, y - 1, 1);   // + the sub-pixel sliver the vector eye's breath bob lifts above row 14
      if (rand(x, y, 9) < GRAIN_P) s.grains.push([x, y, 0.0, 5.0]);
    }

    if (s.removed > NPIX * 0.12) {                // saltation: wind lifts crests, drops downwind
      for (let k = 0; k < SALT; k++) {
        let x = -1;
        for (let i = 0; i < 4; i++) {             // erode the tallest of a few random columns (first max wins)
          const c = Math.trunc(rand(Math.trunc(t * 90), k, i) * 128);
          if (x < 0 || pile[c] > pile[x]) x = c;
        }
        if (pile[x] > 0) {
          pile[x] -= 1;
          s.grains.push([x, FLOOR - pile[x], w * 0.25, -8.0]);   // hop into the wind
        }
      }
    }

    const keep = [];                              // physics: gravity + wind + drag, wrap at edges
    for (const g of s.grains) {
      g[3] += G * dt;
      g[2] += w * dt;
      g[2] -= g[2] * DRAG * dt;
      g[0] = pmod(g[0] + g[2] * dt, 128);
      g[1] += g[3] * dt;
      const xi = Math.min(127, Math.trunc(g[0]));
      if (g[1] >= FLOOR - pile[xi]) settle(pile, xi);
      else keep.push(g);
    }
    s.grains = keep;

    if (s.removed >= NPIX) {                      // erase what's gone to sand
      d.rectangle([L0, EYE_TOP - 1, L1, EYE_BOT], { fill: 0 });   // (one row higher: the breath-bob sliver)
      d.rectangle([R0, EYE_TOP - 1, R1, EYE_BOT], { fill: 0 });
    } else if (s.removed > 0) {
      s.holes.blit(d, { fill: 0, smooth: false });   // the flaked pixels, crisp
    }

    d.line([0, GROUND, 127, GROUND], { fill: 1 });   // the full-width ground
    if (s.grains.length) d.point(s.grains.map((g) => [g[0], g[1]]), { fill: 1 });   // grains in flight
    const c = d._begin();                         // the dunes: one column per x, one fill
    let any = false;
    for (let x = 0; x < 128; x++) {
      if (pile[x] > 0) {
        c.rect(x, FLOOR - pile[x] + 1, 1, pile[x]);
        any = true;
      }
    }
    if (any) d._paint(1, 'fill');
  }

  return LC.vibe('pixel_decay', { mood: 'neutral', overlay, still: true });
});
