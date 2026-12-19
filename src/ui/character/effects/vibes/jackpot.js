/*
 * vibes/jackpot — Pip's eyes become slot reels: pull the arm, spin ~3s, a match rains coins -- "jackpot".
 * Ported from esplink-mcp-robot src/faces/vibes/jackpot.py (onboard twin: vibes/jackpot.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pyRound, frame, radians } = LC.prim;
  const { sparkle } = LC.painters;

  // Self-ending. The engine still draws the eyes; the overlay cuts dark symbols into them (black on
  // black off-eye is invisible, so each eye is its own reel window). Each eye is a little spinning
  // drum -- symbols sit at equal angles around it and foreshorten as they roll over the edge, so only
  // one is full-size at a time. ALWAYS_WIN forces a match every spin, for testing.

  const ALWAYS_WIN = false;               // true = force a match every spin (testing)

  // timeline, seconds since the pull
  const SPIN_START = 0.22;                // arm bottoms out -> reels start
  const STOP_L = 2.7;
  const STOP_R = 3.2;                     // eyes stop one at a time (~3 s spin)
  const RESULT = STOP_R;                  // both home -> read the win
  const SPAWN_DUR = 1.0;                  // coins keep launching this long after a win
  const COIN_LIFE = 2.6;                  // a coin's airtime
  const END_WIN = RESULT + 3.0;           // rain the coins, then self-end
  const END_LOSE = RESULT + 0.9;          // near miss -> short beat, then self-end

  const STRIP = '3$A5#9K2@8B4*6%J1&Z';    // the reel tape (no 7 -> only the win lands one)
  const WIN_CHAR = '7';
  const WIN_ODDS = 0.20;                  // chance a spin lands a match
  const FINAL_K = [33, 38];               // glyphs each reel scrolls before stopping
  const SLIDE = 0.07;                     // slip time between detents; the rest of a step is a held pause
  const SETTLE = 0.35;                    // post-stop rock-and-settle
  const DRUM_R = 17.0;                    // drum radius (px) -> a symbol vanishes ~the eye edge
  const DRUM_DPHI = radians(140);         // angle between symbols -> ~one in view at a time

  const EYE_W = 36;
  const EYE_H = 36;
  const GAP = 10;                         // engine defaults -> reel centres
  const PX = 111;
  const PY = 45;
  const L = 13;
  const KN = 4;                           // lever pivot, arm length, knob radius
  const G = 230.0;
  const FLOOR = 62;                       // coin gravity (px/s^2), bounce floor
  const N_COINS = 20;
  const SPIN_SPD = 9.0;                   // coins per burst, flip rate (rad/s)

  const FONT = LC.font(28);

  /** One glyph sprite (lit on clear), trimmed to its ink. */
  function buildGlyph(ch, probe) {
    probe.font = FONT.css;
    const m = probe.measureText(ch) || {};
    const adv = Number.isFinite(m.width) ? m.width : FONT.size * 0.55;
    const left = Number.isFinite(m.actualBoundingBoxLeft) ? -m.actualBoundingBoxLeft : 0;
    const right = Number.isFinite(m.actualBoundingBoxRight) ? m.actualBoundingBoxRight : adv;
    const asc = Number.isFinite(m.actualBoundingBoxAscent) ? m.actualBoundingBoxAscent : FONT.size * 0.68;
    const desc = Number.isFinite(m.actualBoundingBoxDescent) ? m.actualBoundingBoxDescent : 0;
    const w = Math.max(1, Math.ceil(right - left));
    const h = Math.max(1, Math.ceil(asc + desc));
    const g = LC.newImage('1', [w, h], 0);
    g.draw.text([-left, asc], ch, { font: FONT, fill: 1, anchor: 'ls' });   // baseline at the ink top + ascent
    return g;
  }

  /** The sprite cache lives in the play's store (rebuilt if the scale/palette changes), so a seeded
   *  run renders the same calls every time. */
  function glyphImg(store, ch) {
    if (!store.glyphs || store.glyphs.key !== LC.FRAME.key) {
      store.glyphs = { key: LC.FRAME.key, map: {}, probe: LC.makeCanvas(1, 1).getContext('2d') };
    }
    const m = store.glyphs.map;
    if (!m[ch]) m[ch] = buildGlyph(ch, store.glyphs.probe);
    return m[ch];
  }

  const won = (seed) => ALWAYS_WIN || rand(seed, 0, 1) < WIN_ODDS;   // a fresh spin wins with WIN_ODDS odds

  /** Where an eye settles: matched 7s on a win, else two clear misses. */
  function finalChar(reel, seed) {
    if (won(seed)) return WIN_CHAR;
    const n = STRIP.length;
    let i = Math.trunc(rand(seed, 0, 9) * n);
    if (reel === 1) i = (i + 1 + Math.trunc(rand(seed, 1, 9) * (n - 1))) % n;   // never a fake match
    return STRIP[i];
  }

  /** Detent times under constant deceleration (fast early, slow late). */
  function ticks(N, span) {
    const v0 = (2 * N) / span;
    const a = (2 * N) / (span * span);
    const out = [];
    for (let k = 0; k <= N; k++) out.push((v0 - Math.sqrt(Math.max(0.0, v0 * v0 - 2 * a * k))) / a);
    return out;
  }

  const SPAN = [STOP_L - SPIN_START, STOP_R - SPIN_START];
  const TICKS = [ticks(FINAL_K[0], SPAN[0]), ticks(FINAL_K[1], SPAN[1])];

  /** A slip that overshoots the detent a touch, then settles -- a clunk. */
  function click(x) {
    x -= 1;
    return 1 + 2.7 * x ** 3 + 1.7 * x ** 2;
  }

  /** Python bisect.bisect_right. */
  function bisectRight(arr, v) {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (v < arr[mid]) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  /** Reel position in symbols: slips detent->detent then HOLDS -> a real reel's stutter. */
  function reelPos(reel, t) {
    const tau = t - SPIN_START;
    if (tau <= 0) return 0.0;
    const tk = TICKS[reel];
    const N = FINAL_K[reel];
    if (tau >= tk[tk.length - 1]) {                       // stopped -> a damped rock into place
      const dt = tau - tk[tk.length - 1];
      if (dt >= SETTLE) return N;
      return N + Math.sin((dt / SETTLE) * 2 * Math.PI) * 0.18 * (1 - dt / SETTLE);
    }
    const k = bisectRight(tk, tau) - 1;
    const local = tau - tk[k];
    const dur = tk[k + 1] - tk[k];
    const slide = Math.min(SLIDE, dur);
    return local >= slide ? k + 1 : k + click(local / slide);   // slip, then hold
  }

  /** Cell k's glyph; the landing cell is the result. */
  function glyphAt(reel, k, seed) {
    if (k >= FINAL_K[reel]) return finalChar(reel, seed);
    return STRIP[Math.trunc(rand(reel * 211 + k, 5, 2) * STRIP.length)];
  }

  /** Cut one drum symbol (squashed vertically by sy) out of the lit eye on the frame. */
  function cutGlyph(store, img, cx, cy, ch, sy) {
    const g = glyphImg(store, ch);
    const h = Math.max(1, g.h * sy);                      // the squash scales the sprite on paste
    const x = cx - g.w / 2;
    const y = cy - h / 2;
    img.paste(0, [x, y, x + g.w, y + h], g);
  }

  /** Each eye is a spinning drum: symbols at equal angles, foreshortened over the curve. */
  function reelSymbols(store, img, cx, cy, reel, t, seed) {
    const pos = reelPos(reel, t);
    const k0 = pyRound(pos);
    for (const n of [k0 - 1, k0, k0 + 1]) {
      const ang = (pos - n) * DRUM_DPHI;                  // 0 = dead front; +/-90deg = the rim
      const depth = Math.cos(ang);
      if (depth <= 0.05) continue;                        // rolled past the rim / onto the back
      cutGlyph(store, img, cx, cy - DRUM_R * Math.sin(ang), glyphAt(reel, n, seed), depth);
    }
  }

  /** Lever angle: rests up, yanks down, springs back. */
  function armAngle(t) {
    const up = -1.45;
    const down = 0.2;
    if (t < 0.05) return up;
    if (t < 0.20) return up + (down - up) * ((t - 0.05) / 0.15) ** 2;   // yank down
    if (t < 0.24) return down;                                         // bottom -> trigger
    if (t < 0.55) {                                                    // spring back with overshoot
      const u = (t - 0.24) / 0.31;
      return down + (up - down) * (u * u * (3 - 2 * u)) - Math.sin(u * Math.PI) * 0.12 * (1 - u);
    }
    return up;
  }

  function drawLever(d, t) {
    const th = armAngle(t);
    const kx = PX + L * Math.cos(th);
    const ky = PY + L * Math.sin(th);
    d.line([PX, PY, kx, ky], { fill: 1, width: 3 });                              // rod
    d.ellipse([PX - 3, PY - 3, PX + 3, PY + 3], { fill: 1 });                     // mount
    d.ellipse([kx - KN, ky - KN, kx + KN, ky + KN], { fill: 1 });                 // knob
    d.ellipse([kx - KN + 1, ky - KN + 1, kx + KN - 2, ky + KN - 2], { fill: 0 }); // shine
    d.ellipse([kx - 1, ky - 1, kx + 1, ky + 1], { fill: 1 });                     // centre
  }

  /** Ballistic coin at age `a`, with one floor bounce. */
  function coinPos(seed, c, a) {
    const ox = 64 + (rand(seed, c, 4) * 2 - 1) * 18;
    const vx = (rand(seed, c, 2) * 2 - 1) * 70;
    const vy = -55 - rand(seed, c, 3) * 85;
    const oy = 28.0;
    const af = (-vy + Math.sqrt(vy * vy + 2 * G * (FLOOR - oy))) / G;              // time to the floor
    if (a <= af) return [ox + vx * a, oy + vy * a + 0.5 * G * a * a];
    const a2 = a - af;
    const vx2 = vx * 0.7;                                                          // after the bounce
    return [ox + vx * af + vx2 * a2, FLOOR + -(vy + G * af) * 0.5 * a2 + 0.5 * G * a2 * a2];
  }

  /** Gold coins scatter from the win, each flipping edge-to-face as it flies. */
  function drawCoins(d, W, H, ct, seed) {
    for (let c = 0; c < N_COINS; c++) {
      const a = ct - (c / N_COINS) * SPAWN_DUR;
      if (a < 0 || a > COIN_LIFE) continue;
      const [x, y] = coinPos(seed, c, a);
      if (y > H + 6 || x < -6 || x > W + 6) continue;
      const r = rand(seed, c, 6) > 0.5 ? 4 : 3;
      const face = Math.abs(Math.cos(a * SPIN_SPD + c * 1.3));                     // 0 edge-on .. 1 face-on
      const rw = Math.max(0.18, face) * r;
      d.ellipse([x - rw, y - r, x + rw, y + r], { fill: LC.ACCENT });
      if (face > 0.55) {                                                           // face-on -> emboss + glint
        d.ellipse([x - rw * 0.5, y - r * 0.5, x + rw * 0.5, y + r * 0.5], { fill: 0 });
        d.point([Math.trunc(x - rw * 0.3), Math.trunc(y - r * 0.4)], { fill: LC.ACCENT });
      }
      if (face > 0.85 && rand(seed, c, 7) > 0.55) sparkle(d, x, y, 2);
    }
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const t = now.t;
    const seed = now.seed;
    const img = frame(d);
    const lx = Math.floor((W - (2 * EYE_W + GAP)) / 2);       // left-eye slot origin
    const cy = Math.floor((H - EYE_H) / 2) + EYE_H / 2 + oy;  // eye centre (rides the gaze)
    if (img) {
      reelSymbols(now.store, img, lx + EYE_W / 2 + ox, cy, 0, t, seed);
      reelSymbols(now.store, img, lx + EYE_W * 1.5 + GAP + ox, cy, 1, t, seed);
    }
    drawLever(d, t);
    if (won(seed) && t >= RESULT) drawCoins(d, W, H, t - RESULT, seed);
  }

  /** Self-end after the coins rain (win) or a short miss. */
  const expired = (now) => now.t >= (won(now.seed) ? END_WIN : END_LOSE);

  return LC.vibe('jackpot', { mood: 'neutral', overlay, expired, still: true });
});
