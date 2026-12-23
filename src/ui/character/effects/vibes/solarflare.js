/*
 * vibes/solarflare — Solar flare -- a coronal mass ejection hits Pip and fries it, in a long staged sequence.
 * Ported from esplink-mcp-robot src/faces/vibes/solarflare.py (onboard twin: vibes/solarflare.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound, frame } = LC.prim;

  //   calm     quiet scared eyes; a glow brews on the horizon
  //   wave     a viscous wall of plasma oozes across (advection + diffusion), throwing lightning tendrils
  //   surge    impact -- overvoltage floods the panel, sparks crawl in from the edges
  //   short    the supply collapses on an RC discharge V(t)=V_surge*e^(-t/tau); the display browns out
  //            in stages -- bit errors, sync tearing, a stuttering rail -- then dies
  //   dead     black; a blinking POWER-LOSS / SYSTEM-FAILURE / error-code screen with a flatline; every
  //            5 s a boot attempt -- 40% wakes (-> reboot), else it glitches out (-> wakefail)
  //   wakefail the raster claws partway up, tears apart in a glitch and collapses back to dead
  //   reboot   power-on: V(t)=1-e^(-t/tau); backlight flicker -> raster fill -> BOOT bar -> eyes wipe in
  // Plays once, then self-ends. The original's numpy frame surgery (np.frombuffer / frombytes) maps to
  // frame read-back on the live surface: the plasma field is a Grid blit (its 4x4 ordered dither ->
  // real alpha), sync tearing re-draws row bands of a frame snapshot with wrap-around, and the random
  // per-pixel bit errors / brown-out / overvoltage specks stay per-pixel (masks blitted crisp, as XOR,
  // carve and light) -- the same numpy MT19937 stream, reseeded per frame exactly like the original.
  // Each `_put(x, y, v)` against the Bayer threshold draws the pixel at alpha v.
  //
  // The original's `watch(trigger)` (yesterday's NOAA M+/X flares replayed as a time-of-day schedule
  // that fires this face) lives outside the face and never changes what it draws. Its data source is
  // the `solarFlares` provider (no network here); the default is the original's offline result: none.

  const T_CALM = 2.0;                    // quiet; the shock crawls in; the overvoltage strike
  const T_WAVE = 2.8;
  const T_SURGE = 0.5;
  const T_DEAD = 3.2;                    // dark with the error; the boot
  const T_REBOOT = 3.4;
  const WAVE_C = (70.0 + 14.0) / T_WAVE; // front speed (px/s) -- reaches the eyes as the wave ends
  const V_SURGE = 1.5;                   // overvoltage spike (x nominal)
  const TAU_DIS = 2.3;                   // RC discharge / recharge time constants (s)
  const TAU_CHG = 1.0;
  const V_TH = 0.45;                     // logic dies below V_TH; raster returns above V_ON
  const V_ON = 0.55;
  const T_ROLL = 5.0;                    // while dead: every 5s a boot attempt -- 40% wakes for real
  const P_REBOOT = 0.4;
  const T_WAKEFAIL = 1.4;                // a failed boot: raster tries to lock, glitches out, drops back to dead

  const GW = 128;
  const GH = 64;
  const ENV = Array.from({ length: GH }, (_, y) => Math.sin((Math.PI * y) / 63));   // bright-cored bulge
  const VISC = 9.0;                      // diffusion rate -- the gooeyness
  const TAU_TAIL = 0.45;                 // trailing plasma bleeds away over ~0.45s
  const FONT = LC.font(11);
  const FONT_S = LC.font(8);
  const CLASSES = ['M', 'X'];            // what counts as a real solar storm (C and below are ignored)

  // ---------------------------------------------------------------- numpy legacy helpers
  /** np.random.seed(int(now * 30) % 99991) on the per-play numpy stream. */
  function reseed(st, now) { st.rng.seed(pmod(Math.trunc(now * 30), 99991)); }

  /** np.random.randint(lo, hi) of the legacy RandomState: masked rejection on 32-bit draws. */
  function randint(rng, lo, hi) {
    const span = hi - 1 - lo;
    if (span <= 0) return lo;
    let mask = span;
    mask |= mask >>> 1;
    mask |= mask >>> 2;
    mask |= mask >>> 4;
    mask |= mask >>> 8;
    mask |= mask >>> 16;
    mask >>>= 0;
    let v;
    do { v = (rng.g.u32() & mask) >>> 0; } while (v > span);
    return lo + v;
  }

  // ---------------------------------------------------------------- small drawing helpers
  /**
   * `_put` batches: the original lit (x, y) when v beat the 4x4 Bayer threshold there; here every
   * point of one call draws at alpha v (rounded coords, the same bounds check).
   */
  function puts(d, pts, v, fill = 1) {
    if (!(v > 0)) return;
    const out = [];
    for (const [x0, y0] of pts) {
      const x = pyRound(x0);
      const y = pyRound(y0);
      if (x >= 0 && x < 128 && y >= 0 && y < 64) out.push([x, y]);
    }
    if (out.length) d.point(out, { fill: LC.alpha(fill, Math.min(1, v)) });
  }

  /** A jagged lightning segment from (x0,y0)->(x1,y1) by midpoint displacement. */
  function bolt(d, x0, y0, x1, y1, seed, jag = 4.0, fill = LC.ACCENT) {
    let pts = [[x0, y0], [x1, y1]];
    for (let it = 0; it < 4; it++) {
      const nxt = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        const r = pmod(Math.sin((seed + i + it * 7) * 12.9898) * 43758.5453, 1.0) - 0.5;
        const nx = -(by - ay);
        const ny = bx - ax;
        const nl = Math.hypot(nx, ny) + 1e-6;
        nxt.push([ax, ay], [mx + (nx / nl) * r * jag, my + (ny / nl) * r * jag]);
      }
      nxt.push(pts[pts.length - 1]);
      pts = nxt;
    }
    d.line(pts, { fill });
  }

  const frontX = (pt) => -14.0 + WAVE_C * pt;
  const vDischarge = (pt) => V_SURGE * Math.exp(-pt / TAU_DIS);
  const vRecharge = (pt) => 1.0 - Math.exp(-pt / TAU_CHG);
  const ber = (v) => Math.max(0.0, 1.0 - v) * 0.28;

  // ---------------------------------------------------------------- live flare data (provider)
  /** The M+/X flares from the `solarFlares` provider (NOAA rows: {max_time, max_class}); null = none. */
  function flares(now) {
    try {
      const rows = LC.provider(now, 'solarFlares', () => null)();   // offline default: no schedule
      if (!Array.isArray(rows)) return null;
      return rows.filter((f) => f && f.max_time && CLASSES.includes(String(f.max_class || '?')[0]));
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------- the state machine
  function reset(st, now) {
    Object.assign(st, { on: true, last: +now, phase: 'calm', pt: 0.0, fluid: null, carry: 0.0, dt: 1 / 30.0 });
    if (!st.rng) st.rng = new LC.NpRandom(0);       // numpy's global stream (reseeded per frame below)
    if (!st.grid) st.grid = new LC.Grid(GW, GH);
    if (!st.mask) st.mask = new LC.Grid(GW, GH);
    st.flares = flares(now);
  }

  function step(st, now) {
    if (!st.on || st.last == null || now < st.last || now - st.last > 0.5) {
      reset(st, now);
      return;
    }
    const dt = now - st.last;
    st.last = +now;
    st.dt = dt;
    st.pt += dt;
    const ph = st.phase;
    const nxt = { calm: ['wave', T_CALM], wave: ['surge', T_WAVE], surge: ['short', T_SURGE] };
    if (ph === 'short') {
      if (vDischarge(st.pt) < V_TH) Object.assign(st, { phase: 'dead', pt: 0.0, deadT0: +now, attempt: 0 });   // rail's gone
    } else if (ph === 'dead') {                     // sit on the error, then attempt a boot every T_ROLL s
      if (st.pt >= T_ROLL) {
        st.attempt += 1;                            // an independent roll per attempt
        const woke = rand(st.deadT0 + st.attempt * 7.31) < P_REBOOT;
        st.phase = woke ? 'reboot' : 'wakefail';    // 40% wakes; else it'll glitch out
        st.pt = 0.0;
      }
    } else if (ph === 'wakefail') {                 // tried to boot, glitched -> back to the error screen
      if (st.pt >= T_WAKEFAIL) { st.phase = 'dead'; st.pt = 0.0; }
    } else if (ph === 'reboot') {
      if (st.pt >= T_REBOOT) st.phase = 'done';     // played once -> expired ends it
    } else if (nxt[ph] && st.pt >= nxt[ph][1]) {
      st.phase = nxt[ph][0];
      st.pt = 0.0;
      if (st.phase === 'wave') st.fluid = null;     // fresh plasma field each run
    }
  }

  // ---------------------------------------------------------------- frame surgery (np array <-> image)
  /** A wrap-around horizontal roll of the 8-row band at b (np.roll(a[b:b+8], k, axis=1)), from a snapshot. */
  function rollBand(img, snap, b, k) {
    const s = img.scale;
    const c = img.ctx;
    const W = GW * s;
    const y0 = b * s;
    const h = 8 * s;
    const ox = pmod(k, GW) * s;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.clearRect(0, y0, W, h);
    if (ox) {
      c.drawImage(snap.canvas, 0, y0, W - ox, h, ox, y0, W - ox, h);
      c.drawImage(snap.canvas, W - ox, y0, ox, h, 0, y0, ox, h);
    } else {
      c.drawImage(snap.canvas, 0, y0, W, h, 0, y0, W, h);
    }
  }
  function snapshot(st, img) {
    if (!st.snap || st.snap.scale !== img.scale || st.snap.pw !== img.pw || st.snap.ph !== img.ph) {
      st.snap = new LC.Surface(img.w, img.h, { mode: img.mode, scale: img.scale, persistent: true });
    }
    const c = st.snap.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
    c.clearRect(0, 0, st.snap.pw, st.snap.ph);
    c.drawImage(img.canvas, 0, 0);
    return st.snap;
  }
  /** A per-pixel random mask (np.random.random((64, 128)) < p, or >= p with inv) blitted crisp as `fill`. */
  function noise(d, st, p, fill, inv = false) {
    const m = st.mask.data;
    const rng = st.rng;
    let any = false;
    for (let i = 0; i < GW * GH; i++) {
      const hit = (rng.random() < p) !== inv;
      m[i] = hit ? 1 : 0;
      if (hit) any = true;
    }
    if (any) st.mask.blit(d, { fill, smooth: false });
  }

  // ---------------------------------------------------------------- drawing
  function drawCalm(d, st) {
    const glow = smoothstep(st.pt / T_CALM);        // the flare brightens the horizon
    for (const [x, k] of [[1, 0.8], [3, 0.45], [5, 0.2]]) {
      const pts = [];
      for (let y = 0; y < 64; y += 2) pts.push([x, y]);
      puts(d, pts, glow * k, LC.ACCENT);
    }
  }

  /**
   * One step of a real plasma transport: inject a turbulent wall at the left, advect it right at
   * the front speed, diffuse it (viscosity -> the goo), bleed the tail. Emergent, not a drawn curve.
   */
  function advanceFluid(st, now) {
    let F = st.fluid;
    if (F == null) {
      F = st.fluid = new Float64Array(GW * GH);
      st.fluid2 = new Float64Array(GW * GH);
    }
    const dt = Math.min(0.1, st.dt == null ? 1 / 30.0 : st.dt);   // cap the first big frame after a phase switch
    const carry = (st.carry || 0.0) + WAVE_C * dt;  // advect right, sub-pixel carried between frames
    const n = Math.trunc(carry);
    st.carry = carry - n;
    if (n) {
      for (let y = 0; y < GH; y++) {                // np.roll(F, n, axis=1); F[:, :n] = 0
        const r = y * GW;
        for (let x = GW - 1; x >= 0; x--) F[r + x] = x >= n ? F[r + x - n] : 0.0;
      }
    }
    const a = Math.min(1.0, VISC * dt);             // viscous diffusion: a 3-tap separable blur (wrapping), mixed in
    const h = st.fluid2;
    for (let y = 0; y < GH; y++) {
      const r = y * GW;
      for (let x = 0; x < GW; x++) h[r + x] = (F[r + ((x + GW - 1) % GW)] + 2 * F[r + x] + F[r + ((x + 1) % GW)]) * 0.25;
    }
    const bleed = Math.exp(-dt / TAU_TAIL);         // the trailing plasma bleeds to a gooey tail
    for (let y = 0; y < GH; y++) {
      const up = ((y + GH - 1) % GH) * GW;
      const dn = ((y + 1) % GH) * GW;
      const r = y * GW;
      for (let x = 0; x < GW; x++) {
        const hv = (h[up + x] + 2 * h[r + x] + h[dn + x]) * 0.25;
        F[r + x] = ((1.0 - a) * F[r + x] + a * hv) * bleed;
      }
    }
    reseed(st, now);
    for (let y = 0; y < GH; y++) {                  // keep feeding the bright-cored wall
      const fil = 0.55 + 0.45 * Math.sin(y * 0.5 + now * 7);   // filaments writhe down the wall
      const src = (0.7 + 1.1 * ENV[y]) * fil * (0.7 + 0.6 * st.rng.random());
      for (let x = 0; x < 3; x++) if (src > F[y * GW + x]) F[y * GW + x] = src;
    }
    return F;
  }

  function drawWave(d, st, now) {
    const F = advanceFluid(st, now);
    st.grid.data.set(F);                            // the gooey plasma over the live eyes (alpha = density)
    st.grid.blit(d, { fill: LC.ACCENT });
    const u = st.pt / T_WAVE;
    if (u > 0.55) {                                 // precursor tendrils reach toward Pip
      const fx = frontX(st.pt);
      for (let k = 0; k < 3; k++) {
        const ty = 20 + k * 12;
        bolt(d, fx, ty, fx + ((64 - fx) * (u - 0.55)) / 0.45, ty + (k - 1) * 6, k + Math.trunc(st.pt * 8), 5);
      }
    }
  }

  function drawSurge(d, st, now) {
    reseed(st, now);
    const f = 1.0 - st.pt / T_SURGE;
    noise(d, st, 0.6 * f, 1);                       // overvoltage floods every cell
    for (let k = 0; k < 4; k++) {                   // sparks crawling in from the edges
      const ex = k % 2 ? 0 : 127;
      bolt(d, ex, randint(st.rng, 0, 64), 64, 32, k + Math.trunc(now * 20), 7);
    }
  }

  function corrupt(d, st, v, now) {
    const img = frame(d);
    if (!img) return;
    reseed(st, now);
    const amp = Math.trunc((1.0 - v) * 34);
    let snap = null;
    for (let b = 0; b < 64; b += 8) {               // loss of sync -> horizontal tearing
      if (amp > 0) {
        const k = randint(st.rng, -amp, amp + 1);
        if (k) {
          if (!snap) snap = snapshot(st, img);
          rollBand(img, snap, b, k);
        }
      }
    }
    noise(d, st, ber(v), LC.XOR);                   // bit errors
    noise(d, st, Math.max(0.04, v), 0, true);       // brightness browns out (unkept pixels go dark)
  }

  function drawShort(d, st, now) {
    const v = vDischarge(st.pt);
    const stutter = 0.55 + 0.45 * (Math.sin(st.pt * 22) > -0.3 ? 1 : 0);   // the rail stutters
    corrupt(d, st, v * stutter, now);
  }

  function text(d, msg, font, y, fill = 1) {
    d.text([(128 - d.textlength(msg, { font })) / 2, y], msg, { font, fill });
  }

  function drawDead(d, st) {
    d.rectangle([0, 0, 127, 63], { fill: 0 });
    if (st.pt < 0.4) {                              // the panel's last charge bleeds away
      const pts = [];
      for (let i = 0, n = Math.trunc(((0.4 - st.pt) / 0.4) * 120); i < n; i++) {
        const x = randint(st.rng, 0, 128);          // the numpy stream carries on from the last frame
        pts.push([x, randint(st.rng, 0, 64)]);
      }
      puts(d, pts, 0.6);
    }
    const blink = pmod(Math.trunc(st.pt * 1.8), 2) === 0;
    const msg = ['POWER LOSS', 'SYSTEM FAILURE', 'ERR 0x5F'][pmod(Math.trunc((st.pt / T_DEAD) * 3), 3)];
    if (blink) text(d, msg, FONT, 20, LC.ACCENT);
    const fl = pmod(Math.trunc(st.pt * 10), 128);   // a dead-flat diagnostic line with a stray blip
    const line = [];
    for (let x = 0; x < 128; x += 4) line.push([x, 44]);
    puts(d, line, 0.5);
    puts(d, [[fl, 44 - (pmod(fl, 40) < 4 ? 4 : 0)]], 0.9);
  }

  /** A failed wake: the raster claws partway up, then tears itself apart and collapses back to dark. */
  function drawWakefail(d, st, now) {
    const p = st.pt / T_WAKEFAIL;
    reseed(st, now);
    d.rectangle([0, 0, 127, 63], { fill: 0 });
    const sweep = Math.trunc(Math.min(1.0, p / 0.55) * 64);   // the scanline rises, trying to lock...
    const scan = [];
    for (let x = 0; x < 128; x += 2) scan.push([x, sweep]);
    puts(d, scan, 0.9);
    const fill = [];
    for (let yy = 0; yy < sweep; yy += 3) for (let x = 0; x < 128; x += 4) fill.push([x, yy]);
    puts(d, fill, 0.4);
    text(d, 'BOOT', FONT_S, 2);
    if (p > 0.55) corrupt(d, st, 1.0 - (p - 0.55) / 0.45, now);   // ...then it glitches out
  }

  function drawReboot(d, st, now) {
    const v = vRecharge(st.pt);
    const img = frame(d);
    reseed(st, now);
    if (v < 0.30) {                                 // backlight flicker, nothing locked yet
      d.rectangle([0, 0, 127, 63], { fill: 0 });
      if (st.rng.random() < v / 0.30) {
        const pts = [];
        for (let k = 0; k < 40; k++) {
          const x = randint(st.rng, 0, 128);
          pts.push([x, randint(st.rng, 0, 64)]);
        }
        puts(d, pts, 0.5);
      }
    } else if (v < V_ON) {                          // raster: a scanline sweeps the screen up
      d.rectangle([0, 0, 127, 63], { fill: 0 });
      const sweep = Math.trunc(((v - 0.30) / (V_ON - 0.30)) * 64);
      const scan = [];
      for (let x = 0; x < 128; x += 2) scan.push([x, sweep]);
      d.point(scan, { fill: 1 });
      const fill = [];
      for (let yy = sweep; yy < 64; yy += 3) for (let x = 0; x < 128; x += 4) fill.push([x, yy]);
      puts(d, fill, 0.4);
      text(d, 'BOOT', FONT_S, 2);
    } else if (v < 0.82) {                          // POST: progress bar fills + eyes wipe back in
      const prog = (v - V_ON) / (0.82 - V_ON);
      if (img) {
        const x0 = Math.ceil(prog * 150);           // reveal the eyes column by column (x < prog*150)
        if (x0 <= 127) d.rectangle([x0, 0, 127, 63], { fill: 0 });
        noise(d, st, 0.05, LC.XOR);
      }
      d.rectangle([14, 58, 114, 61], { outline: 1 });
      d.rectangle([15, 59, 15 + Math.trunc(prog * 98), 60], { fill: LC.ACCENT });
      text(d, 'BOOTING', FONT_S, 1);
    } else {                                        // alive: the last glitch settles out
      corrupt(d, st, 1.0 - (1.0 - v) * 0.6, now);
    }
  }

  function overlay(d, W, H, now) {
    const st = now.store;
    step(st, now);                                  // NB: don't clear -- the worn eyes are the live display
    switch (st.phase) {
      case 'calm': drawCalm(d, st); break;
      case 'wave': drawWave(d, st, now); break;
      case 'surge': drawSurge(d, st, now); break;
      case 'short': drawShort(d, st, now); break;
      case 'dead': drawDead(d, st); break;
      case 'wakefail': drawWakefail(d, st, now); break;
      case 'reboot': drawReboot(d, st, now); break;
      default: break;                               // 'done' -> draw nothing, expired clears it
    }
  }

  const expired = (now) => now.store.phase === 'done';   // one full run then back to the normal face

  return LC.vibe('solarflare', { mood: 'scared', overlay, expired, still: true });
});
