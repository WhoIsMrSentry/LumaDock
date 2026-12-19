/*
 * vibes/nuke — Nuke -- a thermonuclear (H-bomb) detonation on Pip's eyes.
 * Ported from esplink-mcp-robot src/faces/vibes/nuke.py (onboard twin: vibes/nuke.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound } = LC.prim;

  // Beats: Pip glances up, a radiation trefoil blooms in each eye, then a two-stage fusion device
  // fires -- the DOUBLE FLASH, a Sedov-Taylor shock, ballistic ejecta, and a MUSHROOM CLOUD that
  // rolls itself up out of the fireball (a real vorticity-streamfunction Boussinesq fluid + smoke
  // parcels; nothing about the shape is prescribed). After the dwell, TIME ACCELERATES (CFL-safe
  // substeps) and the cloud rises, spreads and dissipates; then the shaken eyes ease back. ~12.7 s,
  // one-shot. The cloud's column density is lit by the sun through its own gradient; the original's
  // 4x4 ordered dither of that light becomes real alpha (one 128x64 Grid blit, smooth).

  const LEYE = 41;                                    // eye centres (engine defaults)
  const REYE = 87;
  const EYE_CY = 32;
  const BX = 64;                                      // blast column x, ground line
  const GROUND = 63;
  const LOOK = 0.7;
  const ARM = 1.0;
  const BLAST = 11.0;
  const PERIOD = LOOK + ARM + BLAST;                  // ~12.7s, one-shot
  const GAZE_UP = -13.0;
  const T_DWELL = 5.5;                                // tau when real-time watching ends and the time-lapse begins
  const CLEAR = 8.8;                                  // tau when the cloud has dissipated enough for the eyes to return

  const done = (now) => now.t >= PERIOD;

  /** [name, fraction-or-tau]. 'blast' returns tau in SECONDS (for the physics); others a 0..1 frac. */
  function beat(now) {
    let t = now.t;
    if (t < LOOK) return ['look', t / LOOK];
    t -= LOOK;
    if (t < ARM) return ['arm', t / ARM];
    return ['blast', t - ARM];                        // tau, in seconds
  }

  // ----------------------------------------------------------------- closed-form blast equations
  /** Thermonuclear yield 0..1: fission spark, super-exponential fusion runaway, then saturation. */
  function yieldOf(tau) {
    const ign = 0.22;
    if (tau <= 0) return 0.0;
    if (tau < ign) return (Math.exp((tau / ign) * 3.2) - 1) / (Math.exp(3.2) - 1);   // fusion runaway
    return 1.0;
  }

  /** Sedov-Taylor strong blast wave: R = (E*tau^2 / rho)^(1/5). */
  const shockR = (tau) => 100.0 * (yieldOf(tau) * tau * tau) ** 0.2;

  /** The DOUBLE FLASH: a sharp fission pulse, an opacity dip, then the brighter thermonuclear pulse. */
  function flash(tau) {
    const a = tau / 0.045;
    const b = (tau - 0.30) / 0.085;
    return Math.max(Math.exp(-(a * a)), Math.exp(-(b * b)));
  }

  // ----------------------------------------------------------------- the fluid simulation
  // Vorticity-streamfunction Boussinesq flow on a 1-cell-per-pixel grid (see the file header).
  const NX = 128;                    // flow grid == display (1 px/cell)
  const NY = 64;
  const H = 1.0;
  const N = NX * NY;
  const GB = 26.0;                   // baroclinic gain: buoyancy (dT/dx) -> vorticity (the mushroom-maker)
  const EPS = 0.30;                  // vorticity-confinement strength: keeps the ring's swirl alive
  const TCOOL = 3.6;                 // heat cooling time-constant (sim-s)
  const WDECAY = 0.05;               // vorticity viscous decay (/sim-s)
  const CALM = 0.7;                  // extra vorticity decay once dispersing
  const ITERS = 24;                  // streamfunction relaxation sweeps (warm-started Jacobi)
  const VMAX = 55.0;                 // velocity clamp (px/sim-s, CFL safety)
  const WMAX = 75.0;                 // vorticity clamp (confinement guard)
  const INJECT_T = 9.0;              // heat injected per sim-second at the base
  const PRATE = 14000.0;             // smoke parcels spawned per sim-second
  const MAXP = 20000;                // live-parcel cap
  const PDIFF = 2.5;                 // turbulent-diffusion random walk (px / sqrt(sim-s))
  const SRC_FALL = 3.4;              // sim-seconds the base feeds heat + smoke
  const DISPERSE = 6.5;              // sim-time the cloud starts thinning
  const DISPERSE_TAU = 9.0;          // ...and its dispersal time-constant (sim-s)
  const OPACITY_K = 0.11;            // Beer-Lambert extinction: column density -> opacity 1-e^{-k*d}
  const BLUR = 2;                    // density-smoothing passes
  const LIGHT = [-0.55, -0.83];      // sun direction (x, y; screen y points down): upper left
  const HAZE_CUT = 0.14;             // opacity below this draws black
  const SHADOW_K = 0.003;            // sunlight extinction through the cloud above a point (self-shadow)
  const LAM_W = 0.2;                 // how strongly the sunward rim brightens / the far flank dims
  const TONE = [0.1, 0.4];           // tone curve: lit below lo -> black, above lo + width -> solid

  // time-warp: after the dwell, sim-time outruns wall-time, advanced in CFL-safe SUBSTEPS
  const SPEED_MAX = 3.5;             // peak sim-seconds per wall-second, reached at the very end
  const MAX_SUB = 8;                 // substep cap per frame
  const DT_SUB = 1.0 / 30.0;         // target substep size (each advect ~1-2 cells)

  const SRC = (() => {               // base hot-spot (np.exp over the cell-coordinate grid)
    const s = new Float64Array(N);
    for (let y = 0; y < NY; y++) {
      for (let x = 0; x < NX; x++) {
        const a = (x - BX / H) / 5.0;
        const b = (y - (GROUND / H - 3.0)) / 3.0;
        s[y * NX + x] = Math.exp(-(a * a + b * b));
      }
    }
    return s;
  })();

  /** The Python module-level `_sim`, per play (reset = a fresh play or a clock going backwards). */
  function reset(now) {
    return {
      rng: new LC.NpRandom(20240617),                 // np.random.seed(20240617): the same numbers as the original
      wall: +now, stime: 0.0, pacc: 0.0, geom: null,
      w: new Float64Array(N), T: new Float64Array(N), psi: new Float64Array(N),
      u: new Float64Array(N), v: new Float64Array(N),
      w2: new Float64Array(N), T2: new Float64Array(N), psi2: new Float64Array(N),
      fx: new Float64Array(N), fy: new Float64Array(N),
      px: new Float64Array(MAXP), py: new Float64Array(MAXP), pa: new Float64Array(MAXP), n: 0,
      buf: new Float64Array(N), tmp: new Float64Array(N), above: new Float64Array(NX),
      sel: new Float64Array(MAXP),
      grid: new LC.Grid(NX, NY),
    };
  }

  /**
   * Bilinear sampling at fractional grid coords (yy rows, xx cols), clipped like the original's
   * `_bilinear`. corners() locates a sample once (into BI) so two fields sharing the same
   * coordinates (w + T, u + v) reuse it; sample() then evaluates the original's weighted sum.
   */
  const BI = { i: 0, fx: 0, fy: 0 };
  function corners(yy, xx) {
    yy = yy < 0.0 ? 0.0 : yy > NY - 1.001 ? NY - 1.001 : yy;
    xx = xx < 0.0 ? 0.0 : xx > NX - 1.001 ? NX - 1.001 : xx;
    const x0 = Math.trunc(xx);
    const y0 = Math.trunc(yy);
    BI.fx = xx - x0;
    BI.fy = yy - y0;
    BI.i = y0 * NX + x0;
  }
  function sample(F) {
    const { i, fx, fy } = BI;
    return (F[i] * (1 - fx) * (1 - fy) + F[i + 1] * fx * (1 - fy)
      + F[i + NX] * (1 - fx) * fy + F[i + NX + 1] * fx * fy);
  }

  /** Vorticity confinement: N = grad|w| / |grad|w||; force f = eps*h*(N x w); add its curl to w. */
  function confine(S, w, dt) {
    const { fx, fy } = S;
    for (let y = 0; y < NY; y++) {
      for (let x = 0; x < NX; x++) {
        const i = y * NX + x;
        let nx = 0.0;
        let ny = 0.0;
        if (y >= 1 && y <= NY - 2 && x >= 1 && x <= NX - 2) {
          nx = (Math.abs(w[i + 1]) - Math.abs(w[i - 1])) / (2.0 * H);        // d|w|/dx
          ny = (Math.abs(w[i + NX]) - Math.abs(w[i - NX])) / (2.0 * H);      // d|w|/dy
        }
        const mag = Math.sqrt(nx * nx + ny * ny) + 1e-8;
        nx /= mag;
        ny /= mag;
        fx[i] = (EPS * H) * (ny * w[i]);                                     // f = N x w (2D: (Ny*w, -Nx*w))
        fy[i] = (EPS * H) * (-nx * w[i]);
      }
    }
    for (let y = 1; y < NY - 1; y++) {
      for (let x = 1; x < NX - 1; x++) {
        const i = y * NX + x;
        w[i] += dt * (((fy[i + 1] - fy[i - 1]) - (fx[i + NX] - fx[i - NX])) / (2.0 * H));   // dfy/dx - dfx/dy
      }
    }
  }

  /** Time-warp factor: 1x while we watch the mushroom, then accelerating into the dissipation. */
  function speed(tau) {
    if (tau < T_DWELL) return 1.0;
    const k = (tau - T_DWELL) / Math.max(1e-6, BLAST - T_DWELL);
    return 1.0 + (SPEED_MAX - 1.0) * smoothstep(Math.min(1.0, k));
  }

  /** Step the fluid from the last frame to now, warping wall-time into sim-time via CFL-safe substeps. */
  function advance(now, tau) {
    const st = now.store;
    if (!st.sim || now < st.sim.wall) st.sim = reset(now);
    const S = st.sim;
    let dtWall = now - S.wall;
    S.wall = +now;
    if (dtWall <= 0.0 || dtWall > 0.25) dtWall = 1.0 / 30.0;
    const dstime = speed(tau) * dtWall;               // sim-seconds to advance this frame
    const nsub = Math.trunc(Math.min(MAX_SUB, Math.max(1, pyRound(dstime / DT_SUB))));
    const dt = dstime / nsub;
    for (let k = 0; k < nsub; k++) {
      S.stime += dt;
      physics(S, dt, S.stime);
    }
    return S;
  }

  /** One CFL-safe sim substep (the five physical steps), keyed to sim-time. */
  function physics(S, dt, stime) {
    const w = S.w;
    const T = S.T;
    const rng = S.rng;

    // 1. inject heat at the base; multiplicative noise seeds the RT/KH instabilities that billow the cap
    const src = Math.max(0.0, 1.0 - stime / SRC_FALL);
    if (src > 0.0) {
      const k = INJECT_T * src * dt;
      for (let i = 0; i < N; i++) T[i] += (k * SRC[i]) * (1.0 + 0.5 * (rng.random() - 0.5));   // rand(NY, NX)
    }

    // 2. baroclinic vorticity generation  dw/dt = -g*beta * dT/dx
    const gdt = -GB * dt;
    for (let y = 1; y < NY - 1; y++) {
      for (let x = 1; x < NX - 1; x++) {
        const i = y * NX + x;
        w[i] += gdt * ((T[i + 1] - T[i - 1]) / (2.0 * H));
      }
    }
    confine(S, w, dt);                                // 2b. re-inject the swirl semi-Lagrange smears away
    for (let i = 0; i < N; i++) w[i] = w[i] < -WMAX ? -WMAX : w[i] > WMAX ? WMAX : w[i];

    // 3. solve laplacian(psi) = -w (warm-started Jacobi); psi=0 on all walls -> closed top = tropopause lid
    const h2 = H * H;
    let P = S.psi;
    let Q = S.psi2;
    for (let it = 0; it < ITERS; it++) {
      for (let y = 1; y < NY - 1; y++) {
        for (let x = 1; x < NX - 1; x++) {
          const i = y * NX + x;
          Q[i] = 0.25 * (P[i + 1] + P[i - 1] + P[i + NX] + P[i - NX] + w[i] * h2);
        }
      }
      const t = P; P = Q; Q = t;
    }
    S.psi = P;
    S.psi2 = Q;
    const u = S.u;
    const v = S.v;
    for (let y = 1; y < NY - 1; y++) {
      for (let x = 1; x < NX - 1; x++) {
        const i = y * NX + x;
        const uu = (P[i + NX] - P[i - NX]) / (2.0 * H);                     // u = dpsi/dy  (divergence-free)
        const vv = -(P[i + 1] - P[i - 1]) / (2.0 * H);                      // v = -dpsi/dx
        u[i] = uu < -VMAX ? -VMAX : uu > VMAX ? VMAX : uu;
        v[i] = vv < -VMAX ? -VMAX : vv > VMAX ? VMAX : vv;
      }
    }

    // 4. advect vorticity + heat (semi-Lagrangian backtrace) with viscous decay / radiative cooling
    const wdec = WDECAY + (stime > DISPERSE ? CALM : 0.0);
    const wk = 1.0 - wdec * dt;
    const tk = Math.exp(-dt / TCOOL);
    const s = dt / H;
    const w2 = S.w2;
    const T2 = S.T2;
    for (let y = 0; y < NY; y++) {
      for (let x = 0; x < NX; x++) {
        const i = y * NX + x;
        corners(y - v[i] * s, x - u[i] * s);         // backtrace (by, bx)
        w2[i] = sample(w) * wk;
        T2[i] = sample(T) * tk;
      }
    }
    S.w = w2; S.w2 = w;
    S.T = T2; S.T2 = T;

    // 5. smoke parcels -- passive tracers carried by the flow (the visible cloud)
    advectParticles(S, dt, stime, src, u, v);
  }

  /** Inject smoke at the base, carry every parcel by the flow + a turbulent random walk, then fade. */
  function advectParticles(S, dt, stime, src, u, v) {
    const { px, py, pa, rng } = S;
    S.pacc += PRATE * src * dt;
    let n = Math.trunc(S.pacc);
    S.pacc -= n;
    if (n > 0 && S.n < MAXP) {
      n = Math.min(n, MAXP - S.n);
      const b = S.n;
      for (let k = 0; k < n; k++) px[b + k] = BX + (rng.random() - 0.5) * 12.0;   // rand(n) -> x
      for (let k = 0; k < n; k++) py[b + k] = GROUND - rng.random() * 5.0;        // rand(n) -> y
      for (let k = 0; k < n; k++) pa[b + k] = 1.0;
      S.n += n;
    }
    const m = S.n;
    if (!m) return;
    for (let i = 0; i < m; i++) {                    // both velocities sampled at the old position
      corners(py[i] / H, px[i] / H);
      const du = sample(u) * dt;
      const dv = sample(v) * dt;
      px[i] += du;
      py[i] += dv;
    }
    if (PDIFF > 0.0) {                               // turbulent diffusion -> fills the hollow vortex core
      const s = PDIFF * Math.sqrt(dt);
      for (let i = 0; i < m; i++) px[i] += rng.gauss() * s;   // randn(len(p)) -> x, then -> y
      for (let i = 0; i < m; i++) py[i] += rng.gauss() * s;
    }
    let fade = Math.exp(-dt / TCOOL);                // radiative cooling
    if (stime > DISPERSE) fade *= Math.exp(-dt / DISPERSE_TAU);   // blast energy spent -> the cloud clears
    let keep = 0;
    for (let i = 0; i < m; i++) {
      const a = pa[i] * fade;
      const x = px[i];
      const y = py[i];
      if (a > 0.06 && x > -4 && x < 132 && y > -6 && y < 70) {
        px[keep] = x;
        py[keep] = y;
        pa[keep] = a;
        keep++;
      }
    }
    S.n = keep;
  }

  // ----------------------------------------------------------------- np.percentile / np.median
  function select(a, n, k) {                         // in-place quickselect: a[k] = k-th smallest, a[>k] >= a[k]
    let lo = 0;
    let hi = n - 1;
    while (hi > lo) {
      const pivot = a[(lo + hi) >> 1];
      let i = lo;
      let j = hi;
      while (i <= j) {
        while (a[i] < pivot) i++;
        while (a[j] > pivot) j--;
        if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; }
      }
      if (k <= j) hi = j;
      else if (k >= i) lo = i;
      else break;
    }
    return a[k];
  }
  function minFrom(a, n, i0) {
    let m = Infinity;
    for (let i = i0; i < n; i++) if (a[i] < m) m = a[i];
    return m;
  }
  function percentile(a, n, q) {                     // numpy 'linear' interpolation
    const at = (q / 100) * (n - 1);
    const lo = Math.floor(at);
    const v0 = select(a, n, lo);
    if (lo + 1 >= n) return v0;
    const v1 = minFrom(a, n, lo + 1);
    const t = at - lo;
    return t >= 0.5 ? v1 - (v1 - v0) * (1 - t) : v0 + (v1 - v0) * t;
  }
  function median(a, n) {
    const h = n >> 1;
    if (n % 2) return select(a, n, h);
    const v0 = select(a, n, h - 1);
    return (v0 + minFrom(a, n, h)) / 2;
  }
  /** Gather one column of the parcels with alpha > thr into S.sel: 'x', 'y' or '|x-cx|'. */
  function gather(S, thr, what, cx) {
    const { px, py, pa, sel } = S;
    let k = 0;
    for (let i = 0; i < S.n; i++) {
      if (pa[i] > thr) sel[k++] = what === 'x' ? px[i] : what === 'y' ? py[i] : Math.abs(px[i] - cx);
    }
    return k;
  }
  function countDense(S, thr) {
    let k = 0;
    for (let i = 0; i < S.n; i++) if (S.pa[i] > thr) k++;
    return k;
  }

  /**
   * Column density of the condensation ring, the base surge and the pileus cap (same units as the
   * smoke buffer), so they share its opacity, light and tone. Writes S.buf.
   */
  function features(S, tau) {
    const f = S.buf;
    f.fill(0);
    if (tau > 0.55 && tau < 1.9) {                   // Wilson ring: blooms, expands, evaporates
      const u = (tau - 0.55) / 1.35;
      const rx = 9 + 22 * u ** 0.6;
      const amp = 24 * Math.sin(Math.PI * u);
      for (let y = 0; y < NY; y++) {
        for (let x = 0; x < NX; x++) {
          const a = (x - BX) / rx;
          const b = (y - (GROUND - 16)) / (rx * 0.16);
          const e = (Math.sqrt(a * a + b * b) - 1) / 0.09;
          f[y * NX + x] += amp * Math.exp(-(e * e));
        }
      }
    }
    if (tau > 0.35 && tau < 6.5) {                   // base surge: a dust skirt rolling out, settling
      const rs = 10 + 34 * Math.min(1.0, (tau - 0.35) / 3.0) ** 0.5;
      const hh = 2.0 + 3.0 * Math.min(1.0, (tau - 0.35) / 1.5);
      const add = 26 * Math.exp(-Math.max(0.0, tau - 2.5) / 1.3);
      for (let x = 0; x < NX; x++) {
        const l = 1 - Math.abs(x - BX) / rs;
        const lump = (l < 0 ? 0 : l > 1 ? 1 : l) ** 0.5;
        const rough = 0.6 + 0.25 * Math.sin(x * 0.53 + 1.7 * tau) + 0.15 * Math.sin(x * 1.31 - 2.3 * tau);
        const h = hh * lump * rough;
        for (let y = 0; y < NY; y++) if (y > GROUND - h) f[y * NX + x] += add;
      }
    }
    const n = S.n;
    if (tau > 1.2 && n > 150) {                      // the stem + a filled cap: the column of dust
      if (countDense(S, 0.3) > 150) {                // track the head while it's dense; remember it after
        const sel = S.sel;
        let k = gather(S, 0.3, 'x');
        const cx = median(sel, k);
        k = gather(S, 0.3, 'y');
        const top = percentile(sel, k, 3);
        const bot = percentile(sel, k, 60);
        k = gather(S, 0.3, 'dx', cx);
        S.geom = [cx, top, bot, percentile(sel, k, 90)];
      }
      if (S.geom) {
        const [cx, top, bot, half] = S.geom;
        const keep = Math.exp(-Math.max(0.0, tau - 6.8) / 0.7);   // thins with the cloud as it disperses
        const span = Math.max(1.0, GROUND - bot);
        const h = Math.max(3.0, bot - top);          // fill the seam between the two vortex lobes
        const sx = Math.max(3.0, 0.75 * half);
        const cyc = top + 0.45 * h;
        const sy = 0.45 * h;
        for (let y = 0; y < NY; y++) {
          const fr = (y - bot) / span;
          const frac = fr < 0 ? 0 : fr > 1 ? 1 : fr;
          const w = 2.2 + 1.2 * Math.sin(y * 0.45 + tau) * 0.4 + 6.0 * frac ** 2.5;   // narrow, flaring at the ground
          const inStem = y > bot && y <= GROUND;
          for (let x = 0; x < NX; x++) {
            const i = y * NX + x;
            if (inStem) {
              const a = (x - cx) / w;
              f[i] += 26 * keep * Math.exp(-(a * a));
            }
            const qx = (x - cx) / sx;
            const qy = (y - cyc) / sy;
            f[i] += 18 * keep * Math.exp(-(qx * qx + qy * qy));   // soft, so it blends into the lobes
          }
        }
      }
    }
    if (tau > 2.4 && tau < 5.6 && n > 500) {         // pileus: a smooth cap just above the head
      if (countDense(S, 0.35) > 200) {
        const sel = S.sel;
        let k = gather(S, 0.35, 'y');
        const top = percentile(sel, k, 3);
        k = gather(S, 0.35, 'x');
        const cx = median(sel, k);
        k = gather(S, 0.35, 'dx', cx);
        const half = percentile(sel, k, 90) * 0.9;
        const fade = Math.sin((Math.PI * (tau - 2.4)) / 3.2);
        const sx = Math.max(half, 4);
        for (let y = 0; y < NY && y < top; y++) {
          for (let x = 0; x < NX; x++) {
            const a = (x - cx) / sx;
            const b = (y - (top - 1.5)) / 3.0;
            const e = (Math.sqrt(a * a + b * b) - 1) / 0.12;
            f[y * NX + x] += 40 * fade * Math.exp(-(e * e));
          }
        }
      }
    }
    return f;
  }

  /**
   * The visible cloud: parcels -> a column-density buffer -> Beer-Lambert opacity -> lit by the sun
   * through the density gradient -> tone curve. The ordered dither becomes the light as real alpha.
   */
  function drawCloud(d, S, tau) {
    let buf = features(S, tau);
    let tmp = S.tmp;
    const { px, py, pa } = S;
    tmp.fill(0);
    let any = false;
    for (let i = 0; i < S.n; i++) {                  // np.bincount of the in-frame parcels
      const x = px[i];
      const y = py[i];
      if (x >= 0 && x < NX && y >= 0 && y < NY) tmp[Math.trunc(y) * NX + Math.trunc(x)] += pa[i];
    }
    for (let i = 0; i < N; i++) {
      buf[i] += tmp[i];
      if (buf[i] !== 0) any = true;
    }
    if (!any) return;
    for (let pass = 0; pass < BLUR; pass++) {        // unit-gain separable smooth, no wrap-around
      for (let y = 0; y < NY; y++) {
        const r = y * NX;
        for (let x = 0; x < NX; x++) {
          const l = x > 0 ? buf[r + x - 1] : 0;
          const rr = x < NX - 1 ? buf[r + x + 1] : 0;
          tmp[r + x] = 0.25 * (2 * buf[r + x] + l + rr);
        }
      }
      for (let y = 0; y < NY; y++) {
        for (let x = 0; x < NX; x++) {
          const i = y * NX + x;
          const up = y > 0 ? tmp[i - NX] : 0;
          const dn = y < NY - 1 ? tmp[i + NX] : 0;
          buf[i] = 0.25 * (2 * tmp[i] + up + dn);
        }
      }
    }
    const lit = S.grid.data;
    const above = S.above;                           // cloud between this point and the sky (exclusive cumsum)
    above.fill(0);
    const kOp = -OPACITY_K * 1.6;
    for (let y = 0; y < NY; y++) {
      for (let x = 0; x < NX; x++) {
        const i = y * NX + x;
        const b = buf[i];
        const opacity = 1.0 - Math.exp(kOp * b);     // Beer-Lambert: thicker column -> more opaque
        const gx = x > 0 && x < NX - 1 ? buf[i + 1] - buf[i - 1] : 0;
        const gy = y > 0 && y < NY - 1 ? buf[i + NX] - buf[i - NX] : 0;
        const g = Math.sqrt(gx * gx + gy * gy) + 1e-6;
        const lam = -(gx * LIGHT[0] + gy * LIGHT[1]) / g;   // outward normal . sun
        const e = g / 6.0;
        const edge = e > 1 ? 1 : e;                  // flat interiors take the mean light
        const sun = 0.5 + 0.5 * Math.exp(-SHADOW_K * above[x]);   // self-shadow: the underside and stem dim
        above[x] += b;
        if (opacity < HAZE_CUT) { lit[i] = 0; continue; }
        let k = (opacity * (0.85 * sun + LAM_W * lam * edge) - TONE[0]) / TONE[1];
        k = k < 0 ? 0 : k > 1 ? 1 : k;
        lit[i] = k * k * (3 - 2 * k);                // steep tone curve: sunlit cloud solid, soft in the shadows
      }
    }
    S.grid.blit(d, { fill: 1 });
  }

  // ----------------------------------------------------------------- other blast layers
  /** Sedov-Taylor shock: a flattened (perspective) ground ring racing out and weakening. */
  function shock(d, tau) {
    const r = shockR(tau);
    for (let k = 0; k < 2; k++) {
      const ro = r - k * 14;
      if (ro > 6 && ro < 132 && rand(Math.trunc(tau * 40), k) < 1.4 - tau * 0.5) {
        d.ellipse([BX - ro, GROUND - ro * 0.2, BX + ro, GROUND + ro * 0.2], { outline: 1 });
      }
    }
  }

  /** Ejecta flung at detonation -- true parabolas under gravity, drawn as short glowing trails. */
  function debris(d, tau) {
    const g = 150.0;
    for (let i = 0; i < 24; i++) {
      const ang = -Math.PI * (0.12 + rand(i) * 0.76);
      const spd = 34 + rand(i, 1) * 72;
      const vx = Math.cos(ang) * spd;
      const vy = Math.sin(ang) * spd;
      const x = BX + vx * tau;
      const y = GROUND + vy * tau + 0.5 * g * tau * tau;
      if (x >= 0 && x <= 127 && y <= GROUND && rand(i, 2) > tau * 0.5) {
        d.line([x - vx * 0.03, y - (vy + g * tau) * 0.03, x, y], { fill: LC.ACCENT });
      }
    }
  }

  /** The thermonuclear fireball: a blinding plasma ball that blooms then is consumed into the smoke. */
  function fireball(d, tau) {
    const r = yieldOf(tau) * 22 * Math.max(0.0, 1.0 - tau / 0.55);
    if (r < 1) return;
    d.ellipse([BX - r, GROUND - r, BX + r, GROUND + r * 0.4], { fill: LC.ACCENT });
    const pts = [];
    for (let i = 0; i < Math.trunc(r); i++) {        // plasma flares
      const a = rand(i, Math.trunc(tau * 30)) * LC.TAU;
      const rr = r * (1.0 + rand(i, 1) * 0.5);
      pts.push([BX + Math.cos(a) * rr, GROUND + Math.sin(a) * rr * 0.6]);
    }
    d.point(pts, { fill: LC.ACCENT });
  }

  /** Erase the eyes' whole footprint so no leftover bar shows behind the cloud. */
  function carveEyes(d, ox, oy) {
    for (const cx of [LEYE + ox, REYE + ox]) d.rectangle([cx - 24, EYE_CY + oy - 24, cx + 24, EYE_CY + oy + 24], { fill: 0 });
  }

  function blast(d, tau, now, ox, oy) {
    if (flash(tau) > 0.5) {                          // inside one of the two flash pulses -> white-out
      d.rectangle([0, 0, 127, 63], { fill: 1 });
      advance(now, tau);                             // keep simulating under the flash
      return;
    }
    const S = advance(now, tau);
    if (tau < CLEAR) carveEyes(d, ox, oy);           // cloud owns the frame until the eyes return
    shock(d, tau);
    debris(d, tau);
    fireball(d, tau);
    drawCloud(d, S, tau);
  }

  // ----------------------------------------------------------------- arm: trefoil in the eyes
  /** The radiation symbol bitten black out of a glowing eye: three 60deg blades, a clear ring, a hub. */
  function trefoil(d, cx, cy, r) {
    const box = [cx - r, cy - r, cx + r, cy + r];
    for (const c of [90, 210, 330]) d.pieslice(box, c - 30, c + 30, { fill: 0 });
    const ir = r * 0.45;
    d.ellipse([cx - ir, cy - ir, cx + ir, cy + ir], { fill: 1 });
    const hr = r * 0.27;
    d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], { fill: 0 });
  }

  /** Symbol blooms in, then holds with a menacing throb + radiation warn-rings. */
  function arm(d, f, now, ox, oy) {
    const grow = smoothstep(Math.min(1.0, f / 0.6));
    const r = grow * 11 * (1.0 + 0.06 * Math.sin(now * 13));
    if (r < 1.5) return;
    const cy = EYE_CY + oy;
    for (const cx of [LEYE + ox, REYE + ox]) {
      trefoil(d, cx, cy, r);
      const rr = pmod(now * 0.9, 1.0) * 17;
      if (rr > 4) d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], { outline: LC.ACCENT });
    }
  }

  // ----------------------------------------------------------------- gaze + dispatch
  /** Eyes brace upward, vanish through the blast, then ease back once the cloud has dissipated. */
  function gaze(now) {
    const [name, x] = beat(now);
    if (name === 'look') return [0.0, GAZE_UP * smoothstep(x), 1.0];
    if (name === 'arm') return [0.0, GAZE_UP, 1.0];
    if (x < CLEAR) {                                 // blast: hidden, shaking hardest at detonation
      const amp = 7.0 * Math.exp(-x * 3.5) + 0.4;
      const k = Math.trunc(now * 50);
      return [(rand(k) - 0.5) * amp, (rand(k, 1) - 0.5) * amp, 0.05];
    }
    const e = smoothstep((x - CLEAR) / (BLAST - CLEAR));   // rattled recovery: gaze re-centres, eyes reopen
    return [GAZE_UP * (1 - e) * 0.4, 0.0, 0.05 + 0.95 * e];
  }

  function overlay(d, W, H_, now, ox = 0.0, oy = 0.0) {
    const [name, x] = beat(now);
    if (name === 'look') return;
    if (name === 'arm') { arm(d, x, now, ox, oy); return; }
    blast(d, x, now, ox, oy);
  }

  return LC.vibe('nuke', { mood: 'scared', pose: gaze, overlay, expired: done, still: true });
});
