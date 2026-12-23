/*
 * vibes/smoking — Leaned back, a lit cigarette at the lips with occasional drags -- smoking.
 * Ported from esplink-mcp-robot src/faces/vibes/smoking.py (onboard twin: vibes/smoking.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod } = LC.prim;

  const DRAG_CHANCE = 0.4;            // probability of a drag per 10s window (0..1)
  const DUR = 4.2;                    // one drag's length (s)
  // drag beats as fractions of DUR -- end of: draw | lower | hold breath | exhale | (raise back)
  const DRAW = 0.18;
  const LOWER = 0.38;
  const HOLD = 0.46;
  const EXHALE = 0.82;
  const PUFF_SOFT = 1.6;              // soft-puff radius vs the original's hard disc radius
  const PUFF_GAIN = 2.7;              // plume density (overlapping puffs sum, then saturate)

  /** Progress 0..1 through this 10s window's drag, or null when just chilling (shared by gaze + prop). */
  function drag(now) {
    const win = Math.trunc(now / 10);
    const tloc = pmod(now, 10);
    if (rand(win) < DRAG_CHANCE && tloc < DUR) return tloc / DUR;
    return null;
  }

  function pose(now) {   // the gaze tells the story: settle to draw, lift to exhale, else lazily look around
    const driftX = Math.sin(now * 0.5) * 3.5;
    const driftY = -2 + Math.sin(now * 0.31) * 2;
    const p = drag(now);
    if (p !== null) {
      if (p < HOLD) return [driftX * 0.4, driftY + 2, 0.8];                       // draw + lower + hold -> settle low
      if (p < EXHALE) return [driftX * 0.5, driftY - 6 * smoothstep((p - HOLD) / (EXHALE - HOLD)), 1.0];   // exhale -> lift
      return [driftX, driftY, 1.0];                                               // raising back -> ease to rest
    }
    // chilling: drift + the usual idle glances -- ease to a new spot every few seconds, often just resting
    const slot = Math.trunc(now / 3.4);                // hold each glance ~3.4s, like the resting idle
    let gx = 0.0;
    let gy = 0.0;
    if (rand(slot + 1, 0) > 0.35) {                    // ~2/3 of slots glance somewhere, the rest rest centred
      gx = (rand(slot + 1, 1) * 2 - 1) * 14;
      gy = (rand(slot + 1, 2) * 2 - 1) * 6;
    }
    return [driftX + gx, driftY + gy, 1.0];
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {     // a lit cigarette at the lips; occasional drags -- "chill"
    const p = drag(now);
    let away;
    let inhale;
    if (p === null) { away = 0.0; inhale = 0.0; }                                 // just holding it
    else if (p < DRAW) { away = 0.0; inhale = smoothstep(p / DRAW); }             // drawing the breath in
    else if (p < LOWER) { away = smoothstep((p - DRAW) / (LOWER - DRAW)); inhale = 0.0; }   // lowering the hand away
    else if (p < EXHALE) { away = 1.0; inhale = 0.0; }                            // held low -- breath held, exhaling
    else { away = 1.0 - smoothstep((p - EXHALE) / (1 - EXHALE)); inhale = 0.0; }  // raising it back home

    const dx = away * 16;                              // after a drag, lower it down-and-RIGHT, clear of the mouth
    const dy = away * 6;
    const hx = W * 0.58 + ox + dx;                     // filter end (at the lips when home)
    const hy = H - 10 + oy + dy;
    const tx = W * 0.74 + ox + dx;                     // burning ember tip
    const ty = H - 7 + oy + dy;
    d.line([hx, hy, tx, ty], { fill: 1, width: 4 });   // short, thick stick
    const glow = 2 + 2 * inhale + 0.4 * Math.sin(now * 6);   // ember flares on the draw, with a faint live flicker
    d.ellipse([tx - glow, ty - glow, tx + glow, ty + glow], { fill: LC.ACCENT });   // glowing ember tip

    const curl = (s) => {                              // one slow laminar curl off the ember, scaled 0..1
      if (s <= 0.03) return;
      const pts = [];
      for (let i = 0; i < 16; i++) {                   // shrinks toward the ember as s -> 0
        const f = i / 15;
        pts.push([tx + Math.sin(f * 4.5 - now * 0.9) * (f * f * 8) * s, ty - 2 - f * (ty - 4) * s]);
      }
      d.line(pts, { fill: 1, width: 2, joint: 'curve' });
    };

    if (p === null) curl(1.0);                         // at rest -> the full curl
    else if (p < DRAW) curl(1.0 - inhale);             // draw -> the curl thins away to nothing
    else if (p < EXHALE) {                             // lowered/held -> a thin smolder trails the ember
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const f = i / 9;
        pts.push([tx + Math.sin(f * 5 - now * 1.4) * (1 + f * 4), ty - 1 - f * 16]);
      }
      d.line(pts, { fill: 1, width: 1, joint: 'curve' });
    } else curl(1.0 - away);                           // raising it back -> the curl builds up again

    if (p !== null && p >= HOLD && p < EXHALE) {       // exhale -> a soft plume billows from the mouth, drifting up-left
      const mx = W * 0.58 + ox;                        // the mouth -- where the cig rests when held home
      const my = H - 10 + oy;
      const eq = (p - HOLD) / (EXHALE - HOLD);         // 0..1 across the exhale
      const rise = smoothstep(eq) * 1.7;
      const fade = eq < 0.4 ? 1.0 : smoothstep((1.0 - eq) / 0.6);   // dissipates gently over a long tail
      // the original stamps hard discs (fill=1); here each puff is a soft spot summed into a grid,
      // so the plume reads as smoke -- same puffs, positions, radii and timing.
      const g = now.store.plume || (now.store.plume = new LC.Grid(W, H));
      g.clear();
      for (let i = 0; i < 22; i++) {
        const f = i / 21.0;
        const front = rise - f * 0.9;
        if (front <= 0) continue;
        const cxl = mx - f * 6 + Math.sin(f * 3.4 + p * 4) * (2 + f * 10);   // drifts up-left, away from the cig
        const spread = 3 + f * 16;
        const base = (2.5 + f * 8) * Math.min(1.0, front * 2.4) * fade;      // fade shrinks every puff
        for (const j of [-1, 0, 1]) {                  // a few puffs across the width -> a full, soft plume
          const bx = cxl + j * spread * 0.5;
          const by = my - f * (my + 2) - rise * 3;
          const rad = base * (1.0 - 0.28 * Math.abs(j));
          if (rad > 0.5) LC.prim.softSpot(g, bx, by, rad * PUFF_SOFT, rad * PUFF_SOFT, 1.0, true);
        }
      }
      g.blit(d, { fill: 1, gain: PUFF_GAIN });
    }
  }

  return LC.vibe('smoking', { mood: 'chill', pose, overlay });
});
