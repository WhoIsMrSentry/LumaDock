/*
 * actions/judge — Order in the court (Higuruma's gavel) -- judging, as a looping status.
 * Ported from esplink-mcp-robot src/faces/actions/judge.py (onboard twin: actions/judge.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound, frame, radians } = LC.prim;

  const DUR = 3.8;               // s per round; every scene fits inside one
  const SWING = 0.13;            // s: slam down
  const REBOUND = 0.1;           // s: bounce off the block
  const STRIKE = 180.0;          // handle angle (deg, y-up) flat on the block
  const GX = 124;                // grip at the right edge
  const GY = 44;
  const L = 22;                  // handle length
  const BX = 102;                // strike point on the block top
  const BY = 52;
  const SLIDE = 0.4;             // s the bench takes to slide in
  const SHIFT = -12.0;           // eyes' x while the bench is on screen

  /** One scene per trigger -> its hits. A hit = [time s, raised angle deg, raise s, hold s, power 0..1];
   *  power scales the wind-up and the impact. */
  const plan = LC.memoData((seed) => {
    const j = (i, amt) => (rand(seed, i) - 0.5) * amt;     // per-trigger timing/height jitter
    const kind = Math.trunc(rand(seed) * 5);
    if (kind === 0) {                                       // a long stare, then a single firm rap
      return [[1.6 + j(1, 0.2), 115 + j(2, 10), 0.3, 0.15, 0.55]];
    }
    if (kind === 1) {                                       // double tap
      return [[1.5, 120, 0.25, 0.08, 0.5], [1.85, 140 + j(2, 10), 0.1, 0.0, 0.6]];
    }
    if (kind === 2) {                                       // order, order, ORDER
      return [[0.9, 115, 0.25, 0.08, 0.45], [1.5 + j(1, 0.1), 105, 0.25, 0.1, 0.65],
        [2.6, 100, 0.45, 0.4, 1.0]];
    }
    if (kind === 3) {                                       // the verdict: one slow, trembling, heavy blow
      return [[2.1 + j(1, 0.3), 98, 0.6, 0.7, 1.0]];
    }
    const hits = [];                                        // frenzy: a flurry of short blows...
    for (let i = 0; i < 5; i++) {
      hits.push([0.8 + i * 0.26 + j(10 + i, 0.02), 140 + j(20 + i, 15), 0.1, 0.0, 0.5 + rand(seed, 30 + i) * 0.2]);
    }
    return hits.concat([[hits[hits.length - 1][0] + 0.75, 102, 0.3, 0.15, 0.9]]);   // ...then one more for good measure
  }, 64);

  /** [since last impact, last hit|null, until next impact, next hit|null] at t s into the play. */
  function beat(t, seed) {
    const hits = plan(seed);
    let last = null;
    let nxt = null;
    for (const h of hits) {
      if (h[0] <= t && (last === null || h[0] > last[0])) last = h;
      if (h[0] > t && (nxt === null || h[0] < nxt[0])) nxt = h;
    }
    return [last ? t - last[0] : 9.9, last, nxt ? nxt[0] - t : 9.9, nxt];
  }

  function angle(t, seed) {
    const [s, , n, nxt] = beat(t, seed);
    const rest = s < REBOUND ? STRIKE - 14 * Math.sin((Math.PI * s) / REBOUND) : STRIKE;
    if (nxt === null) return rest;
    const [, top, rise, hold, power] = nxt;
    if (n < SWING) return top + (STRIKE - top) * (1 - n / SWING) ** 2;   // slam: accelerates into the block
    if (n < SWING + hold) return top + power ** 3 * 1.5 * Math.sin(t * 70);   // poised overhead, trembling
    if (n < SWING + hold + rise) {                          // lifting (out of any rebound)
      return rest + (top - rest) * smoothstep(1 - (n - SWING - hold) / rise);
    }
    return rest;
  }

  /** [seconds into this round, this round's scene seed, 0..1 how far the bench has slid in]. */
  function round(now) {
    const T = now.t;
    const seed = now.seed;
    const k = Math.floor(T / DUR);
    const t = pmod(T, DUR);
    return [t, Math.trunc(rand(seed, k) * 1e6), smoothstep(T / SLIDE)];
  }

  /** [impact jolt, wind-up lean] -- what the eyes and props key off. */
  function moods(t, seed) {
    const [s, last, n, nxt] = beat(t, seed);
    const span = last ? 0.15 + 0.25 * last[4] : 1.0;
    const k = last && s < span ? (1 - s / span) * last[4] : 0.0;
    let lean = 0.0;
    if (nxt && SWING < n && n < SWING + nxt[2] + nxt[3]) {   // building up through raise + hold
      lean = nxt[4] * smoothstep(1 - (n - SWING) / (nxt[2] + nxt[3]));
    }
    return [k, lean];
  }

  function pose(now) {   // face the bench; lean up on the wind-up, jolt + flinch on the hit
    const [t, seed, pres] = round(now);
    const [k, lean] = moods(t, seed);
    return [SHIFT * pres, 3 * k - 2 * lean, 1.0 + 0.04 * lean - 0.12 * k];
  }

  function gavel(d, ang, dx) {
    const a = radians(ang);
    const ux = Math.cos(a);
    const uy = -Math.sin(a);                                // handle direction (screen y-down)
    const gx = GX + dx;
    const hx = gx + L * ux;                                 // head centre
    const hy = GY + L * uy;
    const px = -uy;                                         // head's long axis, across the handle
    const py = ux;
    const pt = (u, v) => [hx + px * u + ux * v, hy + py * u + uy * v];
    d.line([gx, GY, hx, hy], { fill: 1, width: 3 });        // handle
    d.polygon([pt(-7, -5), pt(7, -5), pt(7, 5), pt(-7, 5)], { fill: 1 });   // head
    for (const u of [-4, 4]) d.line([pt(u, -5), pt(u, 5)], { fill: 0 });   // dark bands by each striking face
    d.line([pt(-2, -5), pt(2, -5)], { fill: 0, width: 2 }); // collar where the handle seats
    d.ellipse([gx - 4, GY - 4, gx + 5, GY + 4], { fill: 1 });   // fist
  }

  /** Burst lines, a ground shockwave ring, dust puffs and splinters -- all scaled by the hit's power. */
  function impact(d, s, hit, k, dx) {
    const p = hit[4];
    const q = 1 - k / hit[4];                               // power, 0..1 progress through the impact
    const bx = BX + dx;
    const r = 4 + (6 + 10 * p) * q;
    const ln = 3 + 4 * p;
    for (const deg of [140, 160, 175, 5, 20, 40].slice(0, 2 + pyRound(4 * p))) {
      const c = Math.cos(radians(deg));
      const sn = -Math.sin(radians(deg));
      d.line([bx + c * r, BY - 2 + sn * r, bx + c * (r + ln), BY - 2 + sn * (r + ln)],
        { fill: 1, width: p > 0.8 ? 2 : 1 });
    }
    if (p > 0.6) {                                          // shockwave rolling along the bench
      const rx = 6 + 30 * q;
      d.ellipse([bx - rx, 60 - rx / 5, bx + rx, 60 + rx / 5], { outline: 1 });
    }
    if (p > 0.75) {                                         // dust kicked up both sides of the block
      for (const side of [-1, 1]) {
        const cx = bx + side * (13 + 14 * q);
        const cy = 57 - 5 * q;
        const pr = 1 + 3 * q;
        d.ellipse([cx - pr, cy - pr, cx + pr, cy + pr], { outline: 1 });
      }
    }
    const seed = Math.trunc(hit[0] * 100);                  // same splinters through one hit
    for (let i = 0; i < 2 + pyRound(8 * p); i++) {
      const vx = (rand(seed, i, 1) - 0.5) * 70;
      const vy = 20 + rand(seed, i, 2) * 50 * p;
      const x = bx + vx * s;
      const y = BY - vy * s + 120 * s * s;
      if (y < BY) d.rectangle([x, y, x + 1, y + 1], { fill: 1 });
    }
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const [t, seed, pres] = round(now);
    const [s, last, n, nxt] = beat(t, seed);
    const [k] = moods(t, seed);
    const dx = (1 - pres) * 44;                             // the bench slides in from the right
    d.rectangle([Math.min(86 + dx, W - 1), 61, W - 1, H - 1], { fill: 1 });   // the bench
    d.rounded_rectangle([91 + dx, 56, 113 + dx, 59], { radius: 1, fill: 1 });   // sound block base
    d.rounded_rectangle([94 + dx, BY, 110 + dx, 55], { radius: 1, fill: 1 });   // ...and its top plate
    const ang = angle(t, seed);
    if (nxt && n < SWING && nxt[4] > 0.6) {                 // swoosh trailing a heavy blow
      for (const r of [L + 8, L + 2]) {
        const pts = [];
        for (let i = 0; i < 9; i++) {
          const a = nxt[1] + ((ang - nxt[1]) * i) / 8;
          pts.push([GX + dx + r * Math.cos(radians(a)), GY - r * Math.sin(radians(a))]);
        }
        d.line(pts, { fill: 1 });
      }
    }
    gavel(d, ang, dx);
    if (k) impact(d, s, last, k, dx);
    const img = frame(d);
    if (img !== null && k && last[4] > 0.5) {               // screen shake, harder for heavier blows
      const amp = 3 * last[4] * k;
      const sx = pyRound(amp * Math.sin(t * 90));
      const sy = pyRound(amp * Math.cos(t * 73));
      if (sx || sy) {
        const snap = img.copy();
        d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });
        img.paste(snap, [sx, sy]);
      }
    }
    if (img !== null && last && last[4] >= 1.0 && s < 0.05) {   // white-out flash on a full-power blow
      img.paste(img.invert(), [0, 0]);
    }
  }

  return LC.action('judge', { mood: 'neutral', pose, overlay });
});
