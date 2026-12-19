/*
 * actions/working — At the forge -- working, Tony-Stark-in-the-cave style.
 * Ported from esplink-mcp-robot src/faces/actions/working.py (onboard twin: actions/working.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pyRound, flip, frame, softSpot, radians, divmod } = LC.prim;
  const PI = Math.PI;
  const TAU = LC.TAU;

  // A dark shop lit only by the white-hot bar, whose glow pools round the anvil as a halo that breathes
  // with the heat and flares on every blow.
  //
  // Each piece: the bar is swung in glowing from the fire off to the right and onto the anvil, then
  // worked in a fresh rhythm -- steady blows with ringing taps on the anvil between, tap-tap-BANG, a
  // flurry, two heavy hits, or a long job where it cools, goes back in the fire to reheat, and comes
  // back for more. The cross-peen hammer lifts, hangs, and SMASHES down trailing a swoosh -- a star
  // flash, a shower of streaking sparks, embers drifting up, the bar flattening and stretching. Then the
  // hammer goes up on the shoulder while Pip looks the bar over as it cools to grey under rising steam,
  // a glint runs along the finished piece, and it's set aside for the next.
  //
  // Every piece gets up to two random moments on top:
  //   ping     a glancing blow rings off the bar and bounces the hammer high (tink!)
  //   spark    a stray spark flies straight at Pip's eye -- a flinch
  //   scale    a heavy blow knocks a flake of scale spinning off the bar
  //   ember    a big ember floats up past Pip's eyes, which follow it up until it winks out
  //   flip     between blows Pip flips the bar over -- it hops, turns, lands
  //   inspect  between blows Pip leans in close for a squint at the work
  // A heavy piece leaves a bead of sweat, which slides down and dries off.
  //
  // The original painted everything in greys (supersampled 4x), then halftoned it with an ordered
  // dither. Here the props are vector shapes at 1x (anti-aliasing replaces the supersampling), the greys
  // are real alpha, and the halo / steam are soft grids -- the halo in the accent colour (forge light).

  const PIECE = 6.8;                   // s per piece: fetch, the blows, the look-over, set it aside
  const FETCH = 0.6;                   // s to swing the bar from the fire to the anvil
  const TRIP = 0.45;                   // s each way on a reheat trip
  const ASIDE = 0.4;                   // s at the end to set the finished piece aside
  const SWING = 0.08;                  // s: smash down / bounce off the bar
  const RECOIL = 0.16;
  const PING = 0.45;                   // s a glancing blow's high bounce takes
  const TAP = 0.2;                     // blows this light are ringing taps: a 'ting', no sparks
  const GX = 2;                        // the grip (off-screen, lower left) and its reach to the head's centre
  const GY = 68;
  const L = 62;
  const REST = 25.0;                   // handle angle (deg, y-up) with the head on the bar
  const HOVER = REST + 4;              // ...and held just above it between blows
  const HEAD = [7.0, 2.8];             // head half-length (across the handle) / half-thickness
  const FIRE = [142, 50];              // the fire, off-screen right: where the bar comes from and reheats
  const EYE = [41, 32];                // the left eye's centre at rest (the stray spark's target)
  const LONG = { flip: 0.5, inspect: 0.8, ember: 2.2, ping: PING, spark: 0.8, scale: 0.8 };   // s each lasts
  const MOMENTS = ['flip', 'inspect', 'ember', 'ping', 'spark', 'scale'];                     // (dict order)
  const STEAM = 1.3;                   // s a puff of steam lives
  const CLEAR = ['ping', 'flip', 'inspect'];   // moments that need the hammer to themselves
  // The halo / steam were halftoned: a dither lights a fraction p of the pixels, which the eye averages
  // in linear light; plain alpha p reads far dimmer on an sRGB screen, so the grey goes out as p^0.5.
  const HAZE_GAMMA = 0.5;

  /** [head centre, handle direction, across-the-handle direction] at a handle angle. */
  function hammerAt(ang) {
    const a = radians(ang);
    const ux = Math.cos(a);
    const uy = -Math.sin(a);
    return [[GX + L * ux, GY + L * uy], [ux, uy], [-uy, ux]];
  }

  const [[HX0, HY0], , [PX0, PY0]] = hammerAt(REST);
  const AX = HX0 + HEAD[0] * PX0;      // the striking face lands here: the bar's top
  const AY = HY0 + HEAD[0] * PY0;

  // -- the plan: one piece's rhythm, reheat trip and random moments ----------------------------------
  /** [raised angle deg, lift s, hold s] -- the harder the blow, the higher and longer the wind-up. */
  const windup = (p) => [HOVER + 13 + 38 * p, 0.1 + 0.2 * p, 0.04 + 0.3 * p * p];

  /** -> [blows [[time s, power 0..1]], reheat trip [out, back] | null]. */
  function rhythm(seed) {
    const j = (i) => (rand(seed, i) - 0.5) * 0.1;
    const kind = Math.trunc(rand(seed) * 5);
    if (kind === 0) {                                  // steady blows, a ringing tap after each
      const blows = [];
      for (let i = 0; i < 3; i++) blows.push([1.15 + 0.85 * i + j(i), 0.6], [1.45 + 0.85 * i + j(i), 0.15]);
      blows.push([3.75, 0.7]);
      return [blows, null];
    }
    if (kind === 1) return [[[1.0, 0.35], [1.45 + j(1), 0.35], [2.5 + j(2), 1.0]], null];   // tap, tap, BANG
    if (kind === 2) {                                  // a flurry of taps, then a firm one
      const blows = [];
      for (let i = 0; i < 5; i++) blows.push([1.0 + 0.36 * i, 0.3]);
      blows.push([3.15 + j(1), 0.8]);
      return [blows, null];
    }
    if (kind === 3) return [[[1.45 + j(1), 1.0], [2.75 + j(2), 1.0]], null];   // two heavy hits
    return [[[1.1, 0.6], [1.8 + j(1), 0.6], [3.8, 0.7], [4.4, 0.8]], [2.1, 3.3]];   // cools, reheats, more
  }

  /** Open a pause in the rhythm long enough for a between-blows moment (a flip, a squint):
   * -> [blows with the later ones pushed back, when the pause starts] -- or [blows, null] if no fit. */
  function makeRoom(blows, trip, need, seed) {
    if (trip) return [blows, null];
    const n = blows.length;
    for (let k = 0; k < n; k++) {
      const i = (Math.trunc(rand(seed, 70) * n) + k) % n;   // a random spot, else the next that fits
      const start = i ? blows[i - 1][0] + RECOIL + 0.1 : FETCH + 0.15;
      const [, lift, hold] = windup(blows[i][1]);
      const room = blows[i][0] - SWING - lift - hold - 0.1 - start;
      const push = Math.max(0.0, need + 0.1 - room);
      if (blows[n - 1][0] + push + 1.8 <= PIECE - ASIDE) {
        return [blows.slice(0, i).concat(blows.slice(i).map(([at, p]) => [at + push, p])), start];
      }
    }
    return [blows, null];
  }

  /** -> [blows, trip, moments [[kind, time s], ...]] for one piece: up to two random moments. A
   * glancing blow's high bounce, a flip and a squint each need the hammer clear -- at most one of them. */
  const plan = LC.memoData((seed) => {
    let [blows, trip] = rhythm(seed);
    let pool = MOMENTS.slice();
    const chosen = [];
    const count = [0, 1, 1, 2, 2][Math.trunc(rand(seed, 50) * 5)];
    for (let i = 0; i < count; i++) {
      const k = pool[Math.trunc(rand(seed, 51 + i) * pool.length)];
      chosen.push(k);
      pool = pool.filter((x) => x !== k && !(CLEAR.includes(k) && CLEAR.includes(x)));
    }
    const moments = [];
    for (const k of chosen) {                          // the pause first: it moves the blows
      if (k === 'flip' || k === 'inspect') {
        const [b, at] = makeRoom(blows, trip, LONG[k], seed);
        blows = b;
        if (at !== null) moments.push([k, at]);
      }
    }
    const gaps = blows.map((b, i) => [b, (i + 1 < blows.length ? blows[i + 1][0] : 9.9) - b[0]]);
    const options = {                                  // each other moment's possible times
      ping: gaps.filter(([b, gap]) => b[1] >= 0.5 && gap > 0.7).map(([b]) => b[0]),
      spark: blows.filter((b) => b[1] >= 0.5).map((b) => b[0]),
      scale: blows.filter((b) => b[1] >= 0.8).map((b) => b[0]),
      ember: blows.filter((b) => b[1] >= 0.5 && b[0] + 0.15 + LONG.ember < PIECE - ASIDE).map((b) => b[0] + 0.15),
    };
    chosen.forEach((k, i) => {
      const o = options[k];
      if (o && o.length) moments.push([k, o[Math.trunc(rand(seed, 60 + i) * o.length)]]);
    });
    return [blows, trip, moments];
  });

  /** [seconds into this piece, its plan, 0..1 how far into the cooling look-over]. */
  function piece(now) {
    const [k, t] = divmod(now.t, PIECE);
    const pl = plan(Math.trunc(rand(now.seed, k) * 1e6));
    const start = pl[0][pl[0].length - 1][0] + 0.6;
    const end = PIECE - ASIDE;
    return [t, pl, t > start ? smoothstep((t - start) / (end - start)) : 0.0];
  }

  /** [since last blow, last blow|null, until next blow, next blow|null]. */
  function beat(t, blows) {
    let last = null;
    let nxt = null;
    for (const b of blows) {
      if (b[0] <= t) {
        if (!last || b[0] > last[0] || (b[0] === last[0] && b[1] > last[1])) last = b;
      } else if (!nxt || b[0] < nxt[0] || (b[0] === nxt[0] && b[1] < nxt[1])) {
        nxt = b;
      }
    }
    return [last ? t - last[0] : 9.9, last, nxt ? nxt[0] - t : 9.9, nxt];
  }

  /** Seconds into this piece's moment of `kind` while it lasts, else null. */
  function since(t, pl, kind) {
    for (const [k, at] of pl[2]) {
      if (k === kind && at <= t && t < at + LONG[k]) return t - at;
    }
    return null;
  }

  /** 0 -> 1 -> 0 over dur seconds (0 outside). */
  const bump = (x, dur) => (x !== null && x >= 0 && x < dur ? Math.sin((PI * x) / dur) : 0.0);

  // -- motion ----------------------------------------------------------------------------------------
  function angle(t, pl, cool = 0.0) {
    const [s, last, n, nxt] = beat(t, pl[0]);
    let rest = HOVER + 56 * smoothstep(Math.min(cool / 0.2, 1.0, (1 - cool) / 0.1));   // shouldered through the look-over
    for (const k of ['flip', 'inspect']) {             // lifted clear for a flip or a close look
      const u = since(t, pl, k);
      if (u !== null) rest += 18 * smoothstep(Math.min(u / 0.15, 1.0, (LONG[k] - u) / 0.15));
    }
    const ping = !!last && since(t, pl, 'ping') === s;
    const recoil = ping ? PING : RECOIL;
    if (last && s < recoil) {                          // bounce off the bar back up to the hover
      const bounce = ping ? 34 : 6 * last[1];          // a glancing blow kicks it way up
      rest = REST + (HOVER - REST) * smoothstep(s / recoil) + bounce * Math.sin((PI * s) / recoil);
    }
    if (nxt === null) return rest;
    const [top, lift, hold] = windup(nxt[1]);
    if (n < SWING) return top + (REST - top) * (1 - n / SWING) ** 2;   // smash: accelerates into the bar
    if (n < SWING + hold) return top + nxt[1] ** 3 * 1.2 * Math.sin(t * 60);   // hangs up top, a heavy one trembling
    if (n < SWING + hold + lift) return rest + (top - rest) * smoothstep(1 - (n - SWING - hold) / lift);   // lifting
    return rest;
  }

  /** Swinging the bar from a to b, 0..1: an arc up and over. */
  function carry(f, a, b) {
    const e = smoothstep(f);
    return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e - 10 * Math.sin(PI * e)];
  }

  /** [x, bottom y, heat 0..1, visible 0..1] of the workpiece: fetched from the fire (its light fading
   * up as it comes), maybe sent back to reheat (dulling on the way there), cooling at the end, then
   * set aside. */
  function barAt(t, pl, cool) {
    const trip = pl[1];
    const anvil = [AX, AY + 3];
    if (t < FETCH) return [...carry(t / FETCH, FIRE, anvil), 1.0, smoothstep(t / 0.3)];
    if (trip) {
      const [a, b] = trip;
      if (t < a) return [...anvil, 1 - 0.5 * smoothstep((t - FETCH) / (a - FETCH)), 1.0];   // dulling as it's worked
      if (t < a + TRIP) return [...carry((t - a) / TRIP, anvil, FIRE), 0.5 + (0.2 * (t - a)) / TRIP, 1.0];
      if (t < b - TRIP) return [...FIRE, 0.7 + 0.3 * smoothstep((t - a - TRIP) / (b - a - 2 * TRIP)), 1.0];
      if (t < b) return [...carry((t - b + TRIP) / TRIP, FIRE, anvil), 1.0, 1.0];
    }
    return [...anvil, 1 - cool, 1 - smoothstep((t - PIECE + ASIDE) / ASIDE)];
  }

  /** [hop px, how flat it looks 0..1] while the bar's being flipped over. */
  function flipping(t, pl) {
    const u = since(t, pl, 'flip');
    if (u === null) return [0.0, 1.0];
    const f = u / LONG.flip;
    return [9 * Math.sin(PI * f), Math.abs(Math.cos(PI * smoothstep(f)))];
  }

  /** Where the big floating ember is, u s into its rise -- drifting up and swaying. */
  function ember(u) {
    const f = u / LONG.ember;
    return [AX + 4 + 9 * Math.sin(f * 7) * f, AY - 4 - 70 * f ** 1.3];
  }

  /** [hit 0..1 fading after a blow, brace 0..1 building through a heavy wind-up]. */
  function jolt(t, pl) {
    const [s, last, n, nxt] = beat(t, pl[0]);
    const hit = last && s < 0.3 && last[1] > TAP ? last[1] * (1 - s / 0.3) : 0.0;
    let brace = 0.0;
    if (nxt) {
      const [, lift, hold] = windup(nxt[1]);
      if (SWING < n && n < SWING + hold + lift) brace = nxt[1] * smoothstep(1 - (n - SWING) / (hold + lift));
    }
    return [hit, brace];
  }

  function pose(now) {   // eyes on the bar wherever it goes; widen on the wind-up, flinch on the hit
    const [t, pl, cool] = piece(now);
    const [hit, brace] = jolt(t, pl);
    const [bx, , , shown] = barAt(t, pl, cool);
    const over = Math.sin(PI * cool);                  // the look-over swells in and out
    const track = Math.min(9.0, (bx - AX) * 0.17) * shown;   // follow the bar in (gently, as it appears)
    const stray = since(t, pl, 'spark');
    const flinch = bump(stray !== null ? stray - 0.28 : null, 0.45);
    const ping = bump(since(t, pl, 'ping'), 0.6);
    const lean = bump(since(t, pl, 'inspect'), LONG.inspect);
    const [hop] = flipping(t, pl);
    let gx = Math.sin(now * 0.8) * 2 + over * 7 * Math.sin(cool * TAU * 1.5) + track - 3 * flinch;
    let gy = -5 + 2 * hit + over + 5 * lean - 0.25 * hop;
    const u = since(t, pl, 'ember');
    if (u !== null) {                                  // watch the ember float up past
      const [ex, ey] = ember(u);
      const k = bump(u, LONG.ember) ** 0.5;
      gx += (ex - 64) * 0.12 * k;
      gy += Math.max(-6.0, (ey - 34) * 0.15) * k;
    }
    const h = 0.75 + 0.12 * brace - 0.3 * hit - 0.15 * over + 0.18 * ping - 0.45 * flinch - 0.3 * lean;
    return [gx, gy, h];                                // eyes up: the stage is below
  }

  // -- painting --------------------------------------------------------------------------------------
  /** A per-play scratch surface the size/scale of the frame, cleared. */
  function layer(st, key, img) {
    let s = st[key];
    if (!s || s.scale !== img.scale || s.w !== img.w || s.h !== img.h) s = st[key] = img.blank();
    else s.clear();
    return s;
  }

  /** A path in virtual edge coordinates (the supersampled art's geometry: no pixel-centre shift). */
  function path(s, pts, close) {
    const c = s.ctx;
    c.setTransform(s.scale, 0, 0, s.scale, 0, 0);
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    if (close) c.closePath();
    return c;
  }

  /** Paint a path, replacing what's under it (a PIL 'L' fill): a = 0..1 grey, 0 carves. */
  function paint(s, c, how, a, width) {
    const go = () => {
      if (how === 'fill') c.fill();
      else { c.lineWidth = width; c.lineJoin = 'round'; c.lineCap = 'butt'; c.stroke(); }
    };
    c.globalAlpha = 1;
    c.fillStyle = c.strokeStyle = '#000';
    c.globalCompositeOperation = 'destination-out';
    go();
    if (a > 0) {
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = a;
      c.fillStyle = c.strokeStyle = LC.FRAME.palette.eye;
      go();
    }
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }

  /** The original's _Canvas: the grey art plus its coverage mask -- what's a prop (gets a black rim)
   * vs open air. Greys are alpha; the original's `point(v >= 150 -> 255)` (crisp lines) is kept per shape. */
  function forge(art, mask) {
    const grey = (g) => (g >= 150 ? 1 : g / 255);
    return {
      poly(pts, g, edge) {
        paint(art, path(art, pts, true), 'fill', grey(g));
        paint(mask, path(mask, pts, true), 'fill', 1);
        if (edge != null) paint(art, path(art, pts, true), 'stroke', grey(edge), 1.5);   // a lit rim round a dark body
      },
      line(pts, g, width) {
        paint(art, path(art, pts, false), 'stroke', grey(g), width);
        paint(mask, path(mask, pts, false), 'stroke', 1, width);
      },
    };
  }

  /** A dark anvil caught by the glow: lit face, dim body edged in light, curved horn, flared feet. */
  function anvil(c) {
    const top = AY + 4;                                // a dark hairline under the bar
    const horn = [[AX - 13, top], [AX - 25, top]];
    for (let i = 0; i < 9; i++) {
      const f = i / 8;
      horn.push([AX - 25 + 12 * f, top + 1.3 + 1.7 * f ** 1.5]);
    }
    c.poly(horn, 255);                                 // horn
    c.poly([[AX - 13, top], [AX + 16, top], [AX + 16, top + 3], [AX - 13, top + 3]], 255);   // face
    c.poly([[AX - 9, top + 3], [AX + 10, top + 3], [AX + 5, top + 7], [AX + 14, 64],
      [AX - 13, 64], [AX - 4, top + 7]], 0, 255);     // body
  }

  /** The workpiece: stretches with every blow, flattens on a hit, hops and turns when flipped;
   * white-hot, dimming as it cools. -> [left x, right x, top y, heat] for the light, steam and glint. */
  function bar(c, t, pl, cool) {
    const blows = pl[0];
    let [x, y, heat, shown] = barAt(t, pl, cool);
    let done = 0;
    for (const b of blows) if (b[0] <= t && b[1] > TAP) done += 1;
    const [s, last] = beat(t, blows);
    const squash = last && s < 0.14 && last[1] > TAP ? last[1] * (1 - s / 0.14) : 0.0;
    const [hop, flat] = flipping(t, pl);
    let half = 6 + 1.5 * done + 3 * squash;
    const th = (3 - 1.2 * squash) * flat + 6 * (1 - flat);   // edge-on: taller, narrower
    half -= 2 * (1 - flat);
    y -= hop;
    if (shown > 0.05) {
      c.poly([[x - half, y - th], [x + half, y - th], [x + half, y], [x - half, y]], pyRound((105 + 150 * heat) * shown));
    }
    return [x - half, x + half, y - th, heat * shown];
  }

  /** A cross-peen hammer in profile: a slim handle swelling toward the grip, its tip just poking
   * through the head; a square head with a bevelled striking face, tapering to a wedge peen. */
  function hammer(c, ang) {
    const [[hx, hy], [ux, uy], [px, py]] = hammerAt(ang);
    const pt = (u, v) => [hx + px * u + ux * v, hy + py * u + uy * v];
    const [Lh, T] = HEAD;
    c.poly([pt(0.9, T + 1.2), pt(-0.9, T + 1.2), pt(-1.1, -16), pt(-1.8, -46),
      pt(1.8, -46), pt(1.1, -16)], 255);               // handle, through the head
    c.poly([pt(Lh, -T + 0.9), pt(Lh - 0.9, -T), pt(-1.5, -T), pt(-Lh + 0.6, -0.7), pt(-Lh, 0),
      pt(-Lh + 0.6, 0.7), pt(-1.5, T), pt(Lh - 0.9, T), pt(Lh, T - 0.9)], 255);   // head: face .. peen
  }

  /** Speed lines trailing the head through a smash. */
  function swoosh(c, t, pl) {
    const [, , n, nxt] = beat(t, pl[0]);
    if (!nxt || n >= SWING || nxt[1] < 0.5) return;
    const top = windup(nxt[1])[0];
    const ang = angle(t, pl);
    for (const r of [L - 2, L + 6]) {
      const pts = [];
      for (let i = 0; i < 7; i++) {
        const a = radians(ang + ((top - ang) * i) / 6 * 0.7);
        pts.push([GX + r * Math.cos(a), GY - r * Math.sin(a)]);
      }
      c.line(pts, 255, 1);
    }
  }

  /** Steam off the cooling bar, summed into the haze: puffs leave the hot metal, rise ever faster as
   * they warm the air, swell, sway and thin away -- stopping in time to clear before the next piece. */
  function steam(g, t, pl, cool, br, seed) {
    const start = pl[0][pl[0].length - 1][0] + 0.6;
    const t0 = start + 0.1;
    const t1 = PIECE - STEAM - 0.05;
    const rate = 14;
    const n1 = Math.floor((Math.min(t, t1) - t0) * rate);
    for (let n = Math.max(0, Math.ceil((t - STEAM - t0) * rate)); n <= n1; n++) {
      const born = t0 + n / rate;
      const a = t - born;
      if (a < 0 || a >= STEAM) continue;
      const x0 = br[0] + (br[1] - br[0]) * rand(seed, n, 1);
      const heat = 1 - smoothstep((born - start) / (PIECE - ASIDE - start));   // less steam as it cools
      const x = x0 + 4 * a * Math.sin(3 * a + rand(seed, n, 2) * 6);
      const y = br[2] - 1 - 10 * a - 9 * a * a;
      const r = 1.5 + 6 * (1 - Math.exp(-1.6 * a));
      softSpot(g, x, y, r, r * 0.85, 0.5 * heat * smoothstep(a / 0.08) * (1 - a / STEAM) ** 1.5, true);
    }
  }

  /** The light and the haze: a halo round the hot bar (breathing, flaring on a blow) and the steam
   * rising off it -- held back from the eyes and the props' rims. -> a lit surface. */
  function glow(st, img, W, H, now, t, pl, cool, br, flare, rim, seed) {
    const halo = st.halo || (st.halo = new LC.Grid(W, H));
    const haze = st.steam || (st.steam = new LC.Grid(W, H));
    halo.clear();
    const heat = br[3];
    const breath = 2 * Math.sin(now * 7) + Math.sin(now * 17);
    const r = (27 + 12 * flare + breath) * (0.4 + 0.6 * heat);
    softSpot(halo, (br[0] + br[1]) / 2, br[2] + 2, r, 0.8 * r, (0.4 + 0.35 * flare) * heat);
    if (cool) {
      haze.clear();
      steam(haze, t, pl, cool, br, seed);
    }
    const u = since(t, pl, 'ember');
    if (u !== null) {                                  // the ember lights its own little halo
      const [ex, ey] = ember(u);
      softSpot(halo, ex, ey, 6, 6, 0.55 * (1 - smoothstep((u / LONG.ember - 0.7) / 0.3)));
    }
    const g = layer(st, 'glow', img);
    halo.blit(g.draw, { fill: LC.ACCENT, gamma: HAZE_GAMMA });
    if (cool) haze.blit(g.draw, { fill: 1, gamma: HAZE_GAMMA });
    // ImageChops.subtract(g, keep): keep = the eyes grown 2 px (MaxFilter(5)) + the props' rims
    g._blit(img, 0, 0, W, H, 'destination-out');
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      g._blit(img, 2 * Math.cos(a), 2 * Math.sin(a), W, H, 'destination-out');
    }
    g._blit(rim, 0, 0, W, H, 'destination-out');
    return g;
  }

  // -- effects drawn straight onto the frame ---------------------------------------------------------
  /** A star flash, then a shower of streaking sparks arcing out and flickering out, and embers
   * floating up. Drawn by flipping pixels (XOR), so they show over the eyes too. */
  function sparks(d, s, blow) {
    const p = blow[1];
    if (s < 0.07) {                                    // the flash: rays of flipped pixels -> XOR strokes
      for (let deg = 0; deg < 360; deg += 30) {
        const reach = 5 + s * 160 * p * (deg % 90 === 0 ? 1.6 : 1);
        const c = Math.cos(radians(deg));
        const sn = Math.sin(radians(deg)) * 0.6;
        const r1 = pyRound(reach) - 1;
        if (r1 >= 4) d.line([AX + c * 4, AY - 1 + sn * 4, AX + c * r1, AY - 1 + sn * r1], { fill: LC.XOR });
      }
    }
    const seed = Math.trunc(blow[0] * 100);
    const count = 6 + pyRound(14 * p);
    for (let i = 0; i < count; i++) {
      const a = radians(10 + rand(seed, i, 1) * 160);
      const spd = 45 + rand(seed, i, 2) * 110 * p;
      const vx = Math.cos(a) * spd;
      const vy = -Math.sin(a) * spd;
      const x = AX + vx * s;
      const y = AY + vy * s + 170 * s * s;
      const life = 0.6 - rand(seed, i, 3) * 0.25;
      if (y < 63 && s < life && (s < life - 0.12 || Math.trunc(s * 40 + i) % 2)) {   // flicker as it dies
        flip(d, x, y);
        if (s < 0.3) flip(d, x - vx * 0.015, y - (vy + 340 * s) * 0.015);   // streaks while they're fast
      }
    }
    const embers = pyRound(4 * p);
    for (let i = 0; i < embers; i++) {                 // embers drifting up, flickering out
      const e = s - 0.1;
      if (e > 0 && e < 1.3 && Math.trunc(e * 10 + i) % 4 && (e < 1.0 || Math.trunc(e * 30) % 2)) {
        flip(d, AX + (rand(seed, i, 9) - 0.5) * 18 + Math.sin(e * 5 + i) * 2, AY - 4 - e * 14);
      }
    }
  }

  /** Ringing sound arcs off the anvil -- a tap's 'ting', or a glancing blow's sharp 'tink' -- the
   * rings breaking into dashes as they fade. */
  function ting(d, s, loud) {
    const end = loud ? 0.45 : 0.3;
    for (let k = 0; k < (loud ? 2 : 1); k++) {
      const r = 4 + k * 4 + s * (loud ? 40 : 25);
      if (s < end) {
        const dash = s > end * 0.6;
        for (const side of [-1, 1]) {
          const [a0, a1] = side > 0 ? [-35, 35] : [145, 215];
          const step = dash ? 10 : a1 - a0;
          for (let a = a0; a < a1; a += dash ? step * 2 : step) {
            d.arc([AX + side * 4 - r, AY - 2 - r * 0.7, AX + side * 4 + r, AY - 2 + r * 0.7], a, Math.min(a1, a + step), { fill: 1 });
          }
        }
      }
    }
  }

  /** A spark that flies straight at Pip's left eye -- and fizzles out in a tiny star on arrival. */
  function stray(d, s, ox, oy) {
    const f = s / 0.28;
    const tx = EYE[0] + ox;
    const ty = EYE[1] + oy;
    if (f >= 0 && f < 1) {
      const x = AX + (tx - AX) * f;
      const y = AY + (ty - AY) * f - 8 * Math.sin(PI * f);
      flip(d, x, y);
      flip(d, x + 1, y);
    } else if (f < 1.8) {
      const k = pyRound((2 * (1.8 - f)) / 0.8 + 0.4);  // the fizzle shrinks away
      for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k]]) flip(d, tx + 6 + dx, ty + 4 + dy);
    }
  }

  /** A flake of scale knocked off by a heavy blow: spinning off to one side and falling away. */
  function flake(d, u, seed) {
    const side = rand(seed, 77) < 0.5 ? 1 : -1;
    const x = AX + side * (10 + 55 * u);
    const y = AY - 2 - 38 * u + 120 * u * u;
    const a = u * 25;
    if (y < 66) {
      d.line([x - 2.5 * Math.cos(a), y - 2.5 * Math.sin(a), x + 2.5 * Math.cos(a), y + 2.5 * Math.sin(a)], { fill: 1, width: 2 });
    }
  }

  /** The big ember: a glowing mote drifting up, pulsing, winking out near the top. */
  function drift(d, u) {
    const [x, y] = ember(u);
    const f = u / LONG.ember;
    if (f < 0.85 || Math.trunc(u * 20) % 2) {
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) flip(d, x + dx, y + dy);   // a 2x2 mote...
      if (Math.trunc(u * 5) % 2) {                     // ...pulsing brighter: a little cross
        for (const [dx, dy] of [[-1, 0], [2, 0], [0, -1], [1, 2]]) flip(d, x + dx, y + dy);
      }
    }
  }

  /** A star of light running along the finished piece. */
  function glint(d, cool, br) {
    const f = (cool - 0.55) / 0.3;
    if (f >= 0 && f < 1) {
      const x = br[0] + (br[1] - br[0]) * smoothstep(f);
      const y = br[2] + 1;
      const n = pyRound(3 * Math.sin(PI * f));
      for (let k = 1; k <= n; k++) {
        for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k]]) flip(d, x + dx, y + dy);
      }
      flip(d, x, y);
    }
  }

  /** A bead of sweat sliding down beside the right eye after a heavy piece, drying to nothing. */
  function sweat(d, cool, ox, oy) {
    const f = Math.min(1.0, cool * 1.3);
    if (f > 0.05 && f < 1) {
      const k = 1 - smoothstep((f - 0.55) / 0.45);     // shrinks away as it dries
      const x = 108 + ox;
      const y = 22 + oy + 12 * smoothstep(f);
      if (k > 0.2) {
        d.polygon([[x, y - 3 * k], [x - 2 * k, y + k], [x + 2 * k, y + k]], { fill: 1 });
        d.ellipse([x - 2 * k, y - k, x + 2 * k, y + 2 * k], { fill: 1 });
      }
    }
  }

  function overlay(d, W, H, now, ox = 0.0, oy = 0.0) {
    const img = frame(d);
    if (!img) return;
    const st = now.store;
    const [t, pl, cool] = piece(now);
    const seed = Math.trunc(rand(now.seed, Math.floor(now.t / PIECE)) * 1e6);
    const blows = pl[0];
    const [s, last] = beat(t, blows);
    const art = layer(st, 'art', img);
    const mask = layer(st, 'mask', img);
    const c = forge(art, mask);
    anvil(c);
    const br = bar(c, t, pl, cool);
    swoosh(c, t, pl);
    hammer(c, angle(t, pl, cool));
    const rim = layer(st, 'rim', img);                 // the cover grown a pixel (MaxFilter(3))
    rim._blit(mask, 0, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      rim._blit(mask, Math.cos(a), Math.sin(a));
    }
    const struck = !!last && last[1] > TAP;
    const flare = struck && s < 0.25 ? last[1] * (1 - s / 0.25) : 0.0;
    const light = glow(st, img, W, H, now, t, pl, cool, br, flare, rim, seed);   // no light on the eyes / rims
    art._blit(mask, 0, 0, W, H, 'destination-in');    // Image.composite(art, light, cover): the art where cover,
    img.paste(0, [0, 0], rim);                         // a black moat round the props
    img._blit(light, 0, 0);                            // the light elsewhere (it's already dark under the rims)
    img._blit(art, 0, 0);
    if (br[3] > 0.65 && Math.trunc(now * 12) % 2) {   // heat shimmer over the hot bar
      const k = Math.trunc(now * 12);
      flip(d, (br[0] + br[1]) / 2 + (rand(k) - 0.5) * 14, br[2] - 2 - rand(k, 1) * 5);
    }
    if (struck && s < 1.4) sparks(d, s, last);
    else if (last && s < 0.3) ting(d, s, false);
    let u = since(t, pl, 'ping');
    if (u !== null) ting(d, u, true);
    u = since(t, pl, 'spark');
    if (u !== null) stray(d, u, ox, oy);
    u = since(t, pl, 'scale');
    if (u !== null) flake(d, u, seed);
    u = since(t, pl, 'ember');
    if (u !== null) drift(d, u);
    if (cool) {
      glint(d, cool, br);
      if (Math.max(...blows.map((b) => b[1])) >= 1.0) sweat(d, cool, ox, oy);
    }
    if (struck && last[1] >= 0.8 && s < 0.12) {        // a heavy blow shakes the screen
      const amp = 3 * last[1] * (1 - s / 0.12);
      const sx = pyRound(amp * Math.sin(t * 90));
      const sy = pyRound(amp * Math.cos(t * 70));
      if (sx || sy) {
        const snap = img.copy();
        d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });
        img.paste(snap, [sx, sy]);
      }
    }
  }

  return LC.action('working', { mood: 'focused', pose, overlay });
});
