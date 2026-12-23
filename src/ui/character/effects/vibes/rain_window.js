/*
 * vibes/rain_window — Rain on the window -- Pip gazes out through a wet pane.
 * Ported from esplink-mcp-robot src/faces/vibes/rain_window.py (onboard twin: vibes/rain_window.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pmod, frame, TAU } = LC.prim;
  const XOR = LC.XOR;

  // A small stochastic physics sim, seeded fresh on every activation, so no two showers look alike.
  // - Weather: wind is mean-reverting noise plus random gusts; the shower's intensity wanders too.
  // - Rain: every drop is a particle with a depth (near = faster, longer streaks; far = short and
  //   dotted). Most miss the pane and splash on the sill; a few near ones hit the glass and splat.
  // - Glass: beads come only from impacts and grow only by merging; surface tension holds a bead
  //   until its weight beats it; runners follow the wet tracks earlier runners left; d^2 evaporation.
  // - Sill: runners pour into a thin film that spreads, flows downhill and drains off the edge.
  // - A storm: lightning at random intervals, a random-walk bolt, one or two flashes.
  // Everything is XOR-ed onto the face (the canvas 'xor' composite), so water over a lit eye shows
  // dark -- you're looking through the glass.
  const W_ = 128;
  const H_ = 64;
  const G_GLASS = 180.0;                           // px/s^2 gravity on the glass
  const DRAG = 6.0;                                // 1/s viscous drag
  const G_AIR = 300.0;                             // px/s^2 for splash droplets in flight
  const R_PIN = 1.8;                               // surface tension holds a bead smaller than this
  const EVAP = 0.8;                                // px^2/s of area every bead loses (d^2 law)
  const RAIN_RATE = 20.0;                          // drops/s at full intensity
  const HIT_P = 0.25;                              // chance a near drop hits the pane
  const MAX = 40;                                  // beads on the pane at once
  const SILL_FLOW = [6.0, 12.0];                   // px/s downhill flow range
  const SILL_SPREAD = 18.0;                        // px^2/s spreading

  /**
   * Python's random.Random(seed): LC.PyRandom is bit-exact for random/uniform/gauss; randint /
   * choice go through CPython's _randbelow (getrandbits rejection sampling) to stay bit-exact.
   */
  function pyRng(seed) {
    const r = new LC.PyRandom(seed);
    r.randbelow = (n) => {
      const k = 32 - Math.clz32(n);
      let v = r.getrandbits32() >>> (32 - k);
      while (v >= n) v = r.getrandbits32() >>> (32 - k);
      return v;
    };
    r.randint = (a, b) => a + r.randbelow(b - a + 1);
    r.pick = (seq) => seq[r.randbelow(seq.length)];
    return r;
  }

  const bead = (x, y, r) => ({ x, y, r, vy: 0.0, pin: 0.0, trail: 0.0 });
  const impactSize = (rng) => 0.9 + 1.5 * rng.random() ** 2.5;   // mostly small; now and then a heavy one

  function reset(now) {
    const seed = now.seed >>> 0;                  // a fresh activation: a new seed, a new shower
    const rng = pyRng(seed);
    const dirtRng = LC.mulberry32(seed);          // np.random.default_rng(seed) (PCG64) -> mulberry32
    const dirt = new Uint8Array(W_ * H_);         // this pane's specks of dirt
    for (let i = 0; i < dirt.length; i++) dirt[i] = dirtRng() < 0.025 ? 1 : 0;
    const t = +now;
    const s = {
      rng, last: t, wind: rng.uniform(0.05, 0.4), gust: 0.0, gust_v: 0.0, rain: rng.uniform(0.35, 0.75),
      drops: [], splash: [], flying: [], beads: [], wet: new Float64Array(W_ * H_), dirt,
      sill: new Float64Array(W_), tilt: 0, ripple: 0.0, bolt: null, next_bolt: 0,
      stats: { splat: 0, sill: 0, run: 0 },
    };
    s.tilt = rng.pick([-1, 1]) * rng.uniform(SILL_FLOW[0], SILL_FLOW[1]);
    s.next_bolt = t + rng.uniform(5, 14);
    const n = rng.randint(6, 10);                 // it's been raining: a few recent impacts on the glass
    for (let i = 0; i < n; i++) {
      const x = rng.uniform(2, W_ - 3);
      const y = rng.uniform(2, H_ - 8);
      s.beads.push(bead(x, y, impactSize(rng)));
    }
    now.store.rain = s;
    return s;
  }

  /** Ornstein-Uhlenbeck wind + rain intensity, with Poisson gusts layered on top. */
  function weather(s, dt) {
    const rng = s.rng;
    const n = Math.sqrt(dt);
    s.wind += 0.5 * (0.22 - s.wind) * dt + 0.12 * n * rng.gauss(0, 1);
    s.rain += 0.15 * (0.55 - s.rain) * dt + 0.15 * n * rng.gauss(0, 1);
    s.rain = Math.min(1.0, Math.max(0.15, s.rain));
    if (rng.random() < dt / 9.0) s.gust_v = rng.uniform(0.25, 0.6);   // a gust arrives
    s.gust += (s.gust_v - s.gust) * Math.min(1.0, dt / 0.6);          // builds fast...
    s.gust_v *= Math.exp(-dt / 2.5);                                   // ...dies off slowly
    return [Math.min(1.0, Math.max(-0.1, s.wind + s.gust)), Math.min(1.0, s.rain + 0.3 * s.gust)];
  }

  function splat(s, x, y, wind) {
    const rng = s.rng;
    s.beads.push(bead(x, y, impactSize(rng)));     // a bead where it landed...
    s.stats.splat += 1;
    const n = rng.randint(1, 3);                    // ...and a crown of tiny droplets thrown out radially
    for (let i = 0; i < n; i++) {
      const a = rng.uniform(0, 2 * Math.PI);
      const sp = rng.uniform(25, 55);
      s.flying.push({ x, y, vx: Math.cos(a) * sp + wind * 20, vy: Math.sin(a) * sp, t: rng.uniform(0.08, 0.16) });
    }
  }

  function stepAir(s, dt, wind, rain) {
    const rng = s.rng;
    const want = dt * RAIN_RATE * rain;
    const count = Math.trunc(want) + (rng.random() < pmod(want, 1) ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const z = rng.random();                       // depth: 0 far .. 1 near
      const vy = (45 + 75 * z) * rng.uniform(0.9, 1.1);
      const hit = z > 0.7 && rng.random() < HIT_P;
      const x = rng.uniform(-wind * H_, W_ + 2);
      s.drops.push({ x, y: -6.0, z, vx: wind * vy, vy, hit_y: hit ? rng.uniform(3, H_ - 12) : null });
    }
    const keep = [];
    for (const d of s.drops) {
      d.vx += (wind * d.vy - d.vx) * Math.min(1.0, dt / (0.12 + 0.1 * d.z));   // wind, with inertia
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.hit_y !== null && d.y >= d.hit_y) {
        splat(s, d.x, d.y, wind);
      } else if (d.y >= H_ - 1) {                   // misses the pane: splashes on the sill
        s.stats.sill += 1;
        const n = rng.randint(1, 2);
        for (let k = 0; k < n; k++) {
          const vx = rng.uniform(-30, 30) + wind * 25;
          const vy = -rng.uniform(15, 40) * (0.5 + d.z);
          s.splash.push({ x: d.x, y: H_ - 1.0, vx, vy });
        }
      } else {
        keep.push(d);
      }
    }
    s.drops = keep;
    for (const p of s.splash) {                     // ballistic splash droplets
      p.vy += G_AIR * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    s.splash = s.splash.filter((p) => p.y < H_);
    for (const f of s.flying) {                     // crown droplets skid across the glass and stick
      f.t -= dt;
      f.vx *= Math.exp(-14 * dt);
      f.vy = f.vy * Math.exp(-14 * dt) + G_GLASS * 0.3 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (f.t <= 0) s.beads.push(bead(f.x, f.y, rng.uniform(0.5, 0.8)));
    }
    s.flying = s.flying.filter((f) => f.t > 0);
  }

  function wetAt(s, x, y) {
    const xi = Math.trunc(x);
    const yi = Math.trunc(y);
    return xi >= 0 && xi < W_ && yi >= 0 && yi < H_ ? s.wet[yi * W_ + xi] : 0.0;
  }

  function stepGlass(s, dt, wind) {
    const rng = s.rng;
    const dry = Math.exp(-dt / 20.0);               // old tracks dry over ~20 s
    for (let i = 0; i < s.wet.length; i++) s.wet[i] *= dry;
    for (const b of s.beads) {
      b.r = Math.sqrt(Math.max(0.0, b.r ** 2 - EVAP * dt));   // every bead evaporates: small ones go first
      if (b.r < R_PIN || b.pin > 0) {               // still: held by surface tension (or caught on dirt)
        b.pin = Math.max(0.0, b.pin - dt);
        b.vy = 0.0;
        continue;
      }
      const a = G_GLASS * (1 - (R_PIN / b.r) ** 2) - DRAG * b.vy;   // weight past surface tension, minus drag
      b.vy = Math.max(0.0, b.vy + a * dt);
      const dy = b.vy * dt;
      if (dy > 0.3) s.stats.run += 1;
      let xi = Math.trunc(b.x);
      const yi = Math.trunc(b.y);
      const onTrack = wetAt(s, b.x, b.y + 2) > 0.3;
      if (!onTrack && xi >= 0 && xi < W_ && yi >= 0 && yi < H_ && s.dirt[yi * W_ + xi] && rng.random() < 0.6) {
        b.pin = rng.uniform(0.1, 0.6);              // a speck of dirt; wet tracks are slick, so they skip this
      }
      let best = -1;                                // max over (-1, 0, 1): the wettest path, first max wins
      let bestV = -Infinity;
      for (const k of [-1, 0, 1]) {
        const v = wetAt(s, b.x + k, b.y + 2) + rng.random() * 0.15;
        if (v > bestV) { bestV = v; best = k; }
      }
      b.x += best * 0.6 * dy + rng.gauss(0, 0.25) * dy + wind * dt * 2.5;   // follow the wet, wobble, wind
      b.y += dy;
      for (const k of [-1, 0, 1]) {                 // leave a wet track behind
        const xk = Math.trunc(b.x) + k;
        const yk = Math.trunc(b.y);
        if (xk >= 0 && xk < W_ && yk >= 0 && yk < H_) s.wet[yk * W_ + xk] = 1.0;
      }
      b.trail += dy;
      if (b.trail > 2.5 && rng.random() < 0.7) {    // sheds a tiny bead behind it, losing a little mass
        b.trail = 0.0;
        b.r = Math.sqrt(Math.max(0.0, b.r ** 2 - 0.25));
        s.beads.push(bead(b.x, b.y - b.r - 1.2, 0.75));   // a short-lived trail dot
      }
      if (b.y > H_ - 3) {                           // pours into the sill's film
        xi = Math.trunc(b.x);
        const lo = Math.max(0, xi - 3);
        const hi = Math.min(W_, xi + 4);
        for (let x = lo; x < hi; x++) s.sill[x] += b.r ** 2 * 0.15;
        b.r = 0.0;
      }
    }
    const live = s.beads.filter((b) => b.r >= 0.4 && b.x > -2 && b.x < W_ + 1).sort((p, q) => q.r - p.r);
    const merged = [];
    for (const b of live) {                         // touching beads coalesce: areas add, a runner keeps going
      let absorbed = false;
      for (const q of merged) {
        if ((b.x - q.x) ** 2 + (b.y - q.y) ** 2 < (b.r + q.r) ** 2) {
          q.r = Math.hypot(q.r, b.r);
          q.vy = Math.max(q.vy, b.vy);
          absorbed = true;
          break;
        }
      }
      if (!absorbed) merged.push(b);
    }
    s.beads = merged.slice(0, MAX);
  }

  /** The film on the sill: spreads, flows downhill (upwind advection), drains off the low edge,
   * slowly evaporates. Sub-stepped so it stays stable at any frame rate. */
  function stepSill(s, dt) {
    const c = s.tilt;
    let h = s.sill;
    const n = Math.max(1, Math.ceil(Math.max((Math.abs(c) * dt) / 0.5, (SILL_SPREAD * dt) / 0.4)));
    const k = dt / n;
    for (let it = 0; it < n; it++) {
      const pad = new Float64Array(W_ + 2);         // open ends: water reaching an edge leaves the screen
      pad.set(h, 1);
      const nh = new Float64Array(W_);
      for (let x = 0; x < W_; x++) {
        let v = h[x] + SILL_SPREAD * k * (pad[x + 2] - 2 * h[x] + pad[x]);
        const up = c > 0 ? pad[x] : pad[x + 2];     // upwind neighbour (0 beyond the high edge)
        v -= Math.abs(c) * k * (v - up);            // the low edge's last cell pours off-screen
        nh[x] = Math.max(0.0, v * (1 - 0.05 * k));
      }
      h = nh;
    }
    s.sill = h;
    s.ripple += c * dt;
  }

  function stepStorm(s, now) {
    const rng = s.rng;
    if (now >= s.next_bolt) {                       // a strike: a random-walk bolt, maybe a fork
      let x = rng.uniform(16, W_ - 16);
      let y = 0.0;
      const pts = [];
      const depth = rng.uniform(12, 22);
      while (y < depth) {
        pts.push([x, y]);
        const nx = x + rng.uniform(-3, 3);
        const ny = y + rng.uniform(2, 4);
        x = nx;
        y = ny;
      }
      const mid = pts.length ? pts[Math.floor(pts.length / 2)] : [x, 0];
      const fork = [];
      if (rng.random() < 0.5) {
        for (let i = 0; i < 3; i++) fork.push([mid[0] + 3 * i * rng.pick([-1, 1]), mid[1] + 2 * i]);
      }
      s.bolt = { t0: now, pts, fork, double: rng.random() < 0.6 };
      s.next_bolt = now + rng.uniform(7, 22);
    }
  }

  // ---------------------------------------------------------------- drawing (all XOR onto the face)
  /** The original's _line(step): dots every `step` along the segment -- step 1 is a plain line. */
  function streak(d, x0, y0, x1, y1, step) {
    if (step === 1) {
      d.line([x0, y0, x1, y1], { fill: XOR });
      return;
    }
    const n = Math.trunc(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) + 1;
    const pts = [];
    for (let i = 0; i < n; i += step) {
      const t = i / Math.max(1, n - 1);
      pts.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    }
    d.point(pts, { fill: XOR });
  }

  function draw(d, s, now) {
    const dots = [];
    for (const p of s.drops) {                      // motion-blurred streaks along each drop's real velocity
      const x0 = p.x - p.vx * 0.045;
      const y0 = p.y - p.vy * 0.045;
      streak(d, x0, y0, p.x, p.y, p.z > 0.4 ? 1 : 2);
      if (p.hit_y !== null && p.hit_y - p.y < 10) streak(d, x0 + 1, y0, p.x + 1, p.y, 1);   // closing in: it thickens
    }
    for (const p of s.splash) dots.push([p.x, p.y]);
    for (const p of s.flying) dots.push([p.x, p.y]);
    for (const b of s.beads) {
      const { x, y, r } = b;
      if (r < 1.0) {
        dots.push([x, y]);
      } else if (r < 1.6) {
        d.rectangle([x, y, x + 1, y + 1], { fill: XOR });   // a 2x2 bead
      } else {                                      // a lens, stretched taller the faster it runs, with a glint
        const stretch = 0.7 + Math.min(1.5, b.vy * 0.06);
        const a = r + 0.2;
        const bb = r + stretch;
        d.ellipse([x - a, y - bb, x + a, y + bb], { fill: XOR });
        dots.push([x - r * 0.4, y - r * 0.5]);
      }
    }
    if (dots.length) d.point(dots, { fill: XOR }); // each speck XORs on its own, like the 1-bit mask
    const h = s.sill;                               // the film: a line where it's wet, thicker where deep,
    const runs = (row, lit) => {                    // with gaps that travel downhill as ripples
      let x = 0;
      while (x < W_) {
        if (!lit(x)) { x++; continue; }
        const x0 = x;
        while (x < W_ && lit(x)) x++;
        d.rectangle([x0, row, x - 1, row], { fill: XOR });
      }
    };
    runs(H_ - 1, (x) => h[x] > 0.25 && !(pmod(x - s.ripple, 7) < 1 && h[x] < 1.2));
    runs(H_ - 2, (x) => h[x] > 1.2);
    const bolt = s.bolt;
    let flash = false;
    if (bolt && now - bolt.t0 < 0.3) {
      const t = now - bolt.t0;
      for (const pts of [bolt.pts, bolt.fork]) if (pts.length > 1) d.line(pts, { fill: XOR });
      flash = t < 0.08 || (bolt.double && t > 0.15 && t < 0.19);
    }
    return flash;
  }

  function overlay(d, W, H, now) {
    const t = +now;
    let s = now.store.rain;
    if (!s || t - s.last > 0.5 || t < s.last) s = reset(now);   // a fresh activation: a new shower
    const dt = Math.max(0.0, Math.min(0.1, t - s.last));
    s.last = t;
    const [wind, rain] = weather(s, dt);
    stepAir(s, dt, wind, rain);
    stepGlass(s, dt, wind);
    stepSill(s, dt);
    stepStorm(s, t);
    const img = frame(d);
    if (!img) return;
    const flash = draw(d, s, t);
    if (flash) img.paste(img.invert(), [0, 0]);    // the whole pane lights up
  }

  const pose = (now) => [Math.sin(now * 0.4) * 7, -2.0, 1.0];   // gazing out, slowly looking along the window

  return LC.vibe('rain_window', { mood: 'chill', pose, overlay });
});
