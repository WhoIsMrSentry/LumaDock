/*
 * vibes/supernova_pulsar — Supernova + pulsar -- a massive star's core-collapse death, the real sequence end to end on Pip's eyes.
 * Ported from esplink-mcp-robot src/faces/vibes/supernova_pulsar.py (onboard twin: vibes/supernova_pulsar.cpp).
 *
 * 1D spherical Lagrangian hydro (von Neumann-Richtmyer): shells carry r, v, eps; self-gravity (star
 * only) + pressure; a soft-below / stiff-above-nuclear-density EoS collapses and BOUNCES; artificial
 * viscosity captures the shock; a delayed neutrino-like deposit revives it. Emission is optically thin
 * (rho^2), temperature gated and line-of-sight integrated (limb-brightened shell). Phases: intro (the
 * eyes fuse into a star) -> grow -> red-supergiant life -> collapse/bounce/explosion -> breakout flash,
 * ring pearls, light echoes -> Sedov-Taylor remnant around a glitching, lighthouse-beamed pulsar.
 *
 * Same shells, CFL, substep cap, pacing and seeded numpy stream as the original; the brightness field
 * (ordered-dithered in the original) is drawn as a smooth alpha grid; the neutron star is a vector disc.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep, pmod, pyRound, roundedRect } = LC.prim;

  // ---- panel / render geometry ----
  const W_ = 128;
  const H_ = 64;
  const NPX = W_ * H_;
  const CX = 64.0;
  const CY = 32.0;
  const SCALE = 22.0;                     // sim length unit -> px

  // ---- the star + its stellar-wind circumstellar medium ----
  const N_STAR = 90;
  const R_STAR = 1.0;
  const M_STAR = 1.0;
  const N_AMB = 110;
  const R_AMB = 5.5;
  const RHO_W = 0.05;
  const N = N_STAR + N_AMB;

  // ---- 1D Lagrangian hydro ----
  const G = 1.0;
  const GAM_SOFT = 1.20;                  // adiabatic index: <4/3 collapses, >4/3 (above rho_nuc) bounces
  const GAM_STIFF = 2.5;
  const RHO_NUC = 60.0;                   // nuclear density where the EoS stiffens; crossover sharpness
  const NUCP = 6.0;
  const CQ = 3.0;                         // von Neumann-Richtmyer artificial viscosity (quadratic, linear)
  const CL = 1.0;
  const P_FAC = 0.80;                     // start the star under-pressured + a whisper of infall
  const V_SEED = 0.07;
  const HEAT_RATE = 6.8;                  // delayed neutrino-driven revival: rate + window after bounce
  const HEAT_WIN = 0.78;
  const HEAT_LO = 0.3;                    // the gain region: rho in (HEAT_LO, HEAT_HI*rho_nuc)
  const HEAT_HI = 0.6;
  const EPS_FLOOR = 1e-8;
  const CFL = 0.30;
  const MAX_SUB = 110;
  const FOURPI = 4.0 * Math.PI;
  const FOURPI3 = FOURPI / 3.0;

  // ---- pacing ----
  const T_INTRO = 1.4;                    // the eyes round into two balls, drift together and fuse
  const T_EXPAND = 1.5;                   // the envelope swells into a supergiant
  const GROW_SEED = 12.0;                 // newborn-star sphere radius (px)
  const GROW_GAIN = 1.25;                 // limb-darkened sphere brightness (intro/grow hand-off)
  const SIM_RATE = 1.05;                  // base sim-seconds per wall-second
  const SIM_TAU = 0.20;                   // smooth wall-time jitter before it reaches the hydro clock
  const BULLET = 0.22;                    // slow to this fraction near the bounce
  const T_FREEZE = 10.0;                  // sim-seconds: freeze on the lone pulsar

  // ---- look ----
  const EM_REF = 0.012;                   // LOS emission column -> brightness (power-law, ^0.5)
  const EPS_HOT = 0.05;                   // temperature gate: only shock-heated gas emits
  const B_FLOOR = 0.34;                   // faint diffuse gas -> pure black space
  const NZ = 64;                          // line-of-sight samples through the sphere
  const RT_SIGMA = 2.1;                   // Rayleigh-Taylor ripple growth rate (/sim-s) and cap (px)
  const RT_MAX = 4.0;
  const RT_MODES = 9;
  const FLASH_DECAY = 1.9;
  const FLASH_R = 55.0;
  const LUMA_TAU = 0.085;                 // display persistence (low-pass of the rendered light)
  const SPACE_CUT = 0.055;                // below this, emit true black
  const FLASH_SPEED = 98.0;               // shock flash expands outward
  const FLASH_W = 3.6;

  // ---- pulsar remnant (beams are magnetospheric -> rendered, not simulated) ----
  const SPIN = (2.0 * Math.PI) / 2.8;     // one turn per ~2.8 s
  const OBLIQ = 1.18;                     // magnetic-axis tilt off the spin axis (rad)
  const COS_OBL = Math.cos(OBLIQ);
  const SIN_OBL = Math.sin(OBLIQ);
  const AXIS = (() => { const a = [0.33, -0.86, 0.40]; const n = Math.hypot(a[0], a[1], a[2]); return a.map((v) => v / n); })();
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const AXU = (() => { const u = cross(AXIS, [0.0, 0.0, 1.0]); const n = Math.hypot(u[0], u[1], u[2]); return u.map((v) => v / n); })();
  const AXW = cross(AXIS, AXU);
  const JET_LEN = 72.0;                   // beam reach (px) and cone half-angle (rad)
  const JET_HALF = 0.12;
  const JET_GAIN = 1.7;
  const JET_RAMP = 2.6;                   // wall-s: jets bloom in after bounce
  const JET_DELAY = 1.8;
  const NS_R = 2.3;                       // neutron-star core radius (px)

  // ---- supergiant life, camera, ring, echoes, remnant, pulsar timing ----
  const T_RSG = 3.2;
  const PULSE_P = 1.15;
  const PULSE_A = 0.035;
  const ZOOM_PX = 25.0;
  const ZOOM_TAU = 0.35;
  const RING_SIM = 1.7;
  const RING_INC = 0.42;
  const PEARLS = 22;
  const ECHO_DELAY = 2.6;
  const SEDOV_TAU = 20.0;
  const GLITCH = [9.0, 14.0];
  const REMNANT_FADE = 6.5;
  const REMNANT_LIFE = 16.0;
  const T_HANDOFF = 6.0;

  // ---------------------------------------------------------------- numpy helpers
  /** np.linspace(a, b, n): i * step + a, the last sample pinned to b. */
  function linspace(a, b, n) {
    const out = new Float64Array(n);
    const step = (b - a) / (n - 1);
    for (let i = 0; i < n; i++) out[i] = i * step + a;
    if (n > 1) out[n - 1] = b;
    return out;
  }
  /** np.sum's pairwise summation (float64, contiguous). */
  function pairwiseSum(a, off, n) {
    if (n < 8) {
      let res = 0.0;
      for (let i = 0; i < n; i++) res += a[off + i];
      return res;
    }
    if (n <= 128) {
      const r = [a[off], a[off + 1], a[off + 2], a[off + 3], a[off + 4], a[off + 5], a[off + 6], a[off + 7]];
      let i = 8;
      for (; i < n - (n % 8); i += 8) for (let k = 0; k < 8; k++) r[k] += a[off + i + k];
      let res = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
      for (; i < n; i++) res += a[off + i];
      return res;
    }
    let n2 = Math.floor(n / 2);
    n2 -= n2 % 8;
    return pairwiseSum(a, off, n2) + pairwiseSum(a, off + n2, n - n2);
  }
  /** np.interp(x, xp, fp, left, right) for one x (xp ascending). */
  function interp1(x, xp, fp, left, right) {
    const n = xp.length;
    if (x < xp[0]) return left === undefined ? fp[0] : left;
    if (x > xp[n - 1]) return right === undefined ? fp[n - 1] : right;
    if (x === xp[n - 1]) return fp[n - 1];
    let lo = 0;
    let hi = n - 1;                        // xp[lo] <= x < xp[hi]
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xp[mid] <= x) lo = mid; else hi = mid;
    }
    if (xp[lo] === x) return fp[lo];
    return ((fp[lo + 1] - fp[lo]) / (xp[lo + 1] - xp[lo])) * (x - xp[lo]) + fp[lo];
  }
  /** numpy legacy RandomState.randint(lo, hi) for a small range (masked rejection on 32-bit draws). */
  function randint(rs, lo, hi) {
    const rng = hi - lo - 1;
    let mask = rng;
    mask |= mask >>> 1; mask |= mask >>> 2; mask |= mask >>> 4; mask |= mask >>> 8; mask |= mask >>> 16;
    let v;
    do { v = (rs.g.u32() & mask) >>> 0; } while (v > rng);
    return lo + v;
  }

  const ZS = linspace(-R_AMB, R_AMB, NZ);  // line-of-sight depth samples (sim units)
  const Z2 = ZS.map((z) => z * z);
  const DZ = ZS[1] - ZS[0];

  /** Per-pixel impact parameter (px) and angle, plus sin/cos(n * angle) tables (built once). */
  const geom = LC.memoData(() => {
    const RAD = new Float64Array(NPX);
    const ANG = new Float64Array(NPX);
    for (let y = 0; y < H_; y++) {
      for (let x = 0; x < W_; x++) {
        RAD[y * W_ + x] = Math.hypot(x - CX, y - CY);
        ANG[y * W_ + x] = Math.atan2(y - CY, x - CX);
      }
    }
    return { RAD, ANG, harm: new Map() };
  });
  /** sin(n*ANG), cos(n*ANG) per pixel: sin(n*ANG + p) = s*cos(p) + c*sin(p). */
  function harmonic(n) {
    const g = geom();
    let h = g.harm.get(n);
    if (!h) {
      const s = new Float64Array(NPX);
      const c = new Float64Array(NPX);
      for (let i = 0; i < NPX; i++) { s[i] = Math.sin(n * g.ANG[i]); c[i] = Math.cos(n * g.ANG[i]); }
      h = { s, c };
      g.harm.set(n, h);
    }
    return h;
  }

  function gammaOf(rho) {                 // soft (<4/3, unstable) below nuclear density, stiff above
    const x = (rho / RHO_NUC) ** NUCP;
    return GAM_SOFT + ((GAM_STIFF - GAM_SOFT) * x) / (1.0 + x);
  }

  // ---------------------------------------------------------------- initial star + wind
  /** Build the progenitor: a near-hydrostatic, dynamically-unstable star inside a cold r^-2 wind. */
  function reset(S, now) {
    const rs = new LC.NpRandom(8675309);  // deterministic showcase
    const NF = 9000;
    const fine = linspace(0.0, R_AMB, NF);
    const star = new Float64Array(NF);
    for (let i = 0; i < NF; i++) { const q = fine[i] / R_STAR; star[i] = Math.max(1.0 - q * q, 0.0); }
    let dmdr = new Float64Array(NF);
    for (let i = 0; i < NF; i++) dmdr[i] = FOURPI * (fine[i] * fine[i]) * star[i];
    const trap = new Float64Array(NF - 1);
    for (let i = 0; i < NF - 1; i++) trap[i] = 0.5 * (dmdr[i + 1] + dmdr[i]) * (fine[i + 1] - fine[i]);
    const mstar = pairwiseSum(trap, 0, NF - 1);
    const k = M_STAR / mstar;
    for (let i = 0; i < NF; i++) star[i] *= k;
    dmdr = new Float64Array(NF);
    for (let i = 0; i < NF; i++) {
      const q = R_STAR / Math.max(fine[i], R_STAR);
      const prof = fine[i] < R_STAR ? star[i] : RHO_W * (q * q);   // clean surface, then the r^-2 wind
      dmdr[i] = FOURPI * (fine[i] * fine[i]) * prof;
    }
    const menc = new Float64Array(NF);
    for (let i = 0; i < NF - 1; i++) menc[i + 1] = menc[i] + 0.5 * (dmdr[i + 1] + dmdr[i]) * (fine[i + 1] - fine[i]);
    const Min = interp1(R_STAR, fine, menc);
    const r = new Float64Array(N + 1);
    const mq = linspace(0.0, Min, N_STAR + 1);
    for (let i = 0; i <= N_STAR; i++) r[i] = interp1(mq[i], menc, fine);   // equal-mass star shells
    const rw = linspace(R_STAR, R_AMB, N_AMB + 1);
    for (let i = 1; i <= N_AMB; i++) r[N_STAR + i] = rw[i];                // equal-radius wind shells
    r[0] = 0.0;
    const m = new Float64Array(N + 1);
    for (let i = 0; i <= N; i++) m[i] = interp1(r[i], fine, menc);
    const dm = new Float64Array(N);
    const rho = new Float64Array(N);
    for (let j = 0; j < N; j++) {
      dm[j] = m[j + 1] - m[j];
      rho[j] = dm[j] / Math.max(FOURPI3 * (r[j + 1] ** 3 - r[j] ** 3), 1e-12);
    }
    const P = new Float64Array(N);         // ISOLATED-star hydrostatic P (P=0 at the surface)
    for (let j = N_STAR - 2; j >= 0; j--) {
      const rr = Math.max(r[j + 1], 1e-6);
      const g = (G * m[j + 1]) / (rr * rr);
      P[j] = P[j + 1] + g * rho[j] * (r[j + 1] - r[j]);
    }
    const eps = new Float64Array(N);
    for (let j = 0; j < N; j++) {
      const e = r[j + 1] < R_STAR ? (P_FAC * P[j]) / Math.max((gammaOf(rho[j]) - 1.0) * rho[j], 1e-12) : EPS_FLOOR;
      eps[j] = Math.max(e, EPS_FLOOR);     // the wind is COLD -> dark until shock-heated
    }
    const v = new Float64Array(N + 1);
    for (let j = 0; j <= N; j++) v[j] = r[j] < R_STAR ? (-V_SEED * r[j]) / R_STAR : 0.0;   // gentle infall
    v[0] = 0.0;
    const ns = [];                          // RT seed: broad angular modes; phases advect after bounce
    for (let i = 0; i < RT_MODES; i++) ns.push(randint(rs, 2, 16));
    const ph = Array.from(rs.rand(RT_MODES), (x) => x * 2 * Math.PI);
    const bk = Array.from(rs.rand(RT_MODES));
    const bsum = pairwiseSum(bk, 0, RT_MODES);
    for (let i = 0; i < RT_MODES; i++) bk[i] /= bsum;
    const lin = linspace(0.025, 0.16, RT_MODES);
    const drift = Array.from(rs.rand(RT_MODES), (x, i) => (x * 2.0 - 1.0) * lin[i]);
    const cells = [];                       // giant convection cells (angle, r, size, phase)
    for (let i = 0; i < 4; i++) {
      const a = rs.random() * 2 * Math.PI;
      const rf = 0.25 + 0.5 * rs.random();
      const size = 0.2 + 0.1 * rs.random();
      cells.push([a, rf, size, rs.random() * 6.3]);
    }
    const r3 = new Float64Array(N + 1);
    for (let j = 0; j <= N; j++) r3[j] = r[j] ** 3;
    Object.assign(S, {
      born: +now, wall: +now, t_sim: 0.0, r, r3, v, eps, dm, m,
      rho_c: rho[0], rho_c0: rho[0], t_bounce: 0.0, t_bounce_wall: null, flash: 0.0, flash_age: 0.0,
      bounced: false, broke: false, rt: 0.0, rt_modes: ns, rt_phase: ph, rt_weight: bk, rt_drift: drift,
      sim_rate: SIM_RATE, luma: null, draw_wall: +now, cells, scale: SCALE, r_peak: 0.0, t_break_wall: null,
      ring_hit: null, t_freeze_wall: null, r_freeze: ZOOM_PX, spin: SPIN, spin_base: SPIN, spin_phase: 0.0,
      glitch_next: null, glitch: 0.0,
    });
    if (!S.w) {                             // scratch (reused every substep / frame)
      S.w = {
        V: new Float64Array(N), rho: new Float64Array(N), gam: new Float64Array(N), P: new Float64Array(N),
        cs: new Float64Array(N), Pt: new Float64Array(N), rc: new Float64Array(N), em: new Float64Array(N),
        slope: new Float64Array(N), b: new Float64Array(NPX), tmp: new Float64Array(NPX), rsg: new Float64Array(NPX), grid: new LC.Grid(W_, H_),
      };
    }
  }

  // ---------------------------------------------------------------- the integrator
  /** Live (V, rho, gamma, P, c_s) from the shell geometry + EoS, into the scratch arrays. */
  function liveState(S) {
    const { r3, eps, dm } = S;
    const { V, rho, gam, P, cs } = S.w;
    for (let j = 0; j < N; j++) {
      V[j] = Math.max(FOURPI3 * (r3[j + 1] - r3[j]), 1e-12);
      rho[j] = dm[j] / V[j];
      gam[j] = gammaOf(rho[j]);
      P[j] = (gam[j] - 1.0) * rho[j] * eps[j];
      cs[j] = Math.sqrt(Math.max((gam[j] * P[j]) / rho[j], 0.0));
    }
  }

  /** Largest CFL-safe step from the current state (sound speed + bulk motion across a shell). */
  function cflDt(S) {
    const { r, v } = S;
    liveState(S);
    const cs = S.w.cs;
    let lo = Infinity;
    for (let j = 0; j < N; j++) {
      const dr = Math.max(r[j + 1] - r[j], 1e-4);
      const sp = cs[j] + Math.abs(0.5 * (v[j + 1] + v[j]));
      const q = dr / (sp + 1e-9);
      if (q < lo) lo = q;
    }
    return Math.max(1e-6, CFL * lo);
  }

  /** One hydro step: gravity (star only) + pressure + artificial-viscosity shock, then the energy
   *  update. Uses the live state cflDt() just computed (r and eps are unchanged in between). */
  function step(S, dt) {
    const { r, r3, v, eps, dm, m } = S;
    const { V, rho, P, cs, Pt } = S.w;
    for (let j = 0; j < N; j++) {
      const dvz = v[j + 1] - v[j];          // shock viscosity (compression only)
      const Q = dvz < 0.0 ? CQ * rho[j] * (dvz * dvz) + CL * rho[j] * cs[j] * -dvz : 0.0;
      Pt[j] = P[j] + Q;
    }
    let prev = r[0];                        // r_new[0] = r[0]; maximum.accumulate forbids shell crossing
    for (let j = 0; j < N; j++) {
      const dP = (j < N - 1 ? Pt[j + 1] : 0.0) - Pt[j];
      const dmf = j < N - 1 ? 0.5 * (dm[j + 1] + dm[j]) : 0.5 * dm[j];
      const ri = r[j + 1];
      const ri2 = ri * ri;
      const a = (-G * (j < N_STAR ? 1.0 : 0.0) * m[j + 1]) / ri2 - (FOURPI * ri2 * dP) / dmf;
      v[j + 1] = v[j + 1] + a * dt;
      const rn = r[j + 1] + v[j + 1] * dt;
      prev = rn > prev ? rn : prev;
      r[j + 1] = prev;
    }
    v[0] = 0.0;
    for (let j = 0; j <= N; j++) r3[j] = r[j] ** 3;
    for (let j = 0; j < N; j++) {
      const Vn = Math.max(FOURPI3 * (r3[j + 1] - r3[j]), 1e-12);
      eps[j] = Math.max(eps[j] - (Pt[j] * (Vn - V[j])) / dm[j], EPS_FLOOR);   // PdV work + shock heating
    }
  }

  /** Delayed neutrino-driven revival: heating ramps up and down in the gain region. */
  function heat(S, dt) {
    const { r3, dm, eps } = S;
    const u = (S.t_sim - S.t_bounce) / HEAT_WIN;
    const pulse = smoothstep(u / 0.22) * (1.0 - smoothstep((u - 0.58) / 0.42));
    const top = RHO_NUC * HEAT_HI;
    for (let j = 0; j < N; j++) {
      const rho = dm[j] / Math.max(FOURPI3 * (r3[j + 1] - r3[j]), 1e-12);
      if (rho > HEAT_LO && rho < top) {
        const lo = Math.min(1, Math.max(0, (rho - HEAT_LO) / Math.max(HEAT_LO, 1e-9)));
        const hi = Math.min(1, Math.max(0, (top - rho) / top));
        eps[j] += HEAT_RATE * pulse * (lo * hi) * dt;
      }
    }
  }

  /** Collapse landmarks off the live state: core bounce, shock breakout, RT shell growth. */
  function events(S, dt) {
    const { r3, v } = S;
    const rhoC = S.dm[0] / Math.max(FOURPI3 * r3[1], 1e-12);   // central-shell density
    if (!S.bounced && rhoC > 10.0 * S.rho_c0 && v[1] > 0.0) {  // core slammed nuclear + rebounding
      S.bounced = true;
      S.flash = 1.0;
      S.rt = 0.5;
      S.t_bounce = S.t_sim;
      S.flash_age = 0.0;
    }
    S.rho_c = rhoC;
    if (S.bounced) {
      let idx = 0;                          // the out-running shock = peak outward velocity
      for (let j = 1; j <= N; j++) if (v[j] > v[idx]) idx = j;
      if (!S.broke && v[idx] > 0.0 && idx >= N_STAR) {      // shock reaches the surface -> breakout flash
        S.broke = true;
        S.flash = 1.0;
        S.flash_age = 0.0;
      }
      S.rt = Math.min(RT_MAX, S.rt * Math.exp(RT_SIGMA * dt));
    }
  }

  /** Per-shell temperature-gated rho^2 emission -> S.w.rc (zone-centre radii), S.w.em. */
  function emission(S) {
    const { r, r3, dm, eps } = S;
    const { rc, em } = S.w;
    let run = -Infinity;
    for (let j = 0; j < N; j++) {
      const rho = dm[j] / Math.max(FOURPI3 * (r3[j + 1] - r3[j]), 1e-12);
      const mid = 0.5 * (r[j + 1] + r[j]);
      run = mid > run ? mid : run;
      rc[j] = run + 1e-6 * j;
      em[j] = rho * rho * Math.min(1, Math.max(0, eps[j] / EPS_HOT - 1.0));
    }
  }

  /** Warp wall-time into sim-time and integrate in CFL-safe substeps (slow-mo through the bounce). */
  function advance(S, now) {
    let dtWall = now - S.wall;
    S.wall = +now;
    if (dtWall <= 0.0 || dtWall > 0.25) dtWall = 1.0 / 30.0;
    if (S.t_sim < T_FREEZE && S.t_freeze_wall == null) {
      const near = smoothstep((S.rho_c / RHO_NUC - 0.3) / 0.7);   // ramp into bullet-time
      const target = SIM_RATE * (1.0 - (1.0 - BULLET) * near);
      const a = 1.0 - Math.exp(-dtWall / SIM_TAU);
      S.sim_rate += (target - S.sim_rate) * a;
      let want = S.sim_rate * dtWall;
      let nsub = 0;
      while (want > 1e-9 && nsub < MAX_SUB) {
        const dt = Math.min(cflDt(S), want);
        step(S, dt);
        if (S.bounced && S.t_sim - S.t_bounce < HEAT_WIN) heat(S, dt);   // revive the stalled shock
        events(S, dt);
        S.t_sim += dt;
        want -= dt;
        nsub += 1;
      }
      if (S.flash > 0.0) {
        S.flash_age += dtWall;
        S.flash = Math.max(0.0, S.flash - FLASH_DECAY * dtWall);
      }
    }
    if (S.bounced && S.t_bounce_wall == null) {   // pulsar's birth -> anchor the beam fade-in
      S.t_bounce_wall = +now;
      S.glitch_next = now + GLITCH[0];
    }
    if (S.broke && S.t_break_wall == null) S.t_break_wall = +now;
    if (S.bounced && S.t_freeze_wall == null) {  // camera pulls back to keep the shell in frame
      emission(S);
      const { rc, em } = S.w;
      let im = 0;
      for (let j = 1; j < N; j++) if (em[j] > em[im]) im = j;
      S.r_peak = rc[im];
      const target = Math.min(SCALE, ZOOM_PX / Math.max(S.r_peak, 1e-3));
      S.scale = Math.min(S.scale, S.scale + (target - S.scale) * (1 - Math.exp(-dtWall / ZOOM_TAU)));
      if (S.ring_hit == null && S.r_peak >= RING_SIM) S.ring_hit = +now;   // the ejecta reach the old ring
      if (S.t_sim >= T_HANDOFF) {           // hand over to the analytic remnant
        S.t_freeze_wall = +now;
        S.r_freeze = S.r_peak * S.scale;
      }
    }
    if (S.bounced) {                        // pulsar: slow spin-down, occasional glitches
      S.spin_base *= Math.exp(-dtWall / 600.0);
      S.spin += (S.spin_base - S.spin) * (1 - Math.exp(-dtWall / 3.0));
      if (now >= S.glitch_next) {
        S.spin *= 1.35;
        S.glitch = 1.0;
        S.glitch_next = now + GLITCH[0] + (GLITCH[1] - GLITCH[0]) * (0.5 + 0.5 * Math.sin(now * 7.1));
      }
      S.glitch = Math.max(0.0, S.glitch - dtWall / 1.2);
      S.spin_phase += S.spin * dtWall;
    }
  }

  // ---------------------------------------------------------------- brightness fields (per pixel)
  /** Line-of-sight integral of the emission through the sphere at impact parameter b (sim units).
   *  np.interp(sqrt(b^2+z^2), rc, em, left=em[0], right=0) * dz summed over z in the original order. */
  function column(rc, em, slope, rcut, b) {
    if (b >= rcut) return 0.0;
    const b2 = b * b;
    let col = 0.0;
    let j = -1;
    for (let k = 0; k < NZ; k++) {
      const x = Math.sqrt(b2 + Z2[k]);
      if (x >= rcut) continue;              // past the last emitting zone: 0
      let val;
      if (x < rc[0]) {
        val = em[0];
      } else {
        if (j < 0) {                        // first sample in range: binary search, then walk
          let lo = 0;
          let hi = N - 1;
          while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (rc[mid] <= x) lo = mid; else hi = mid; }
          j = rc[hi] <= x ? hi : lo;
        }
        while (j > 0 && rc[j] > x) j--;
        while (j + 1 < N && rc[j + 1] <= x) j++;
        if (j === N - 1) val = x === rc[N - 1] ? em[N - 1] : 0.0;
        else if (x === rc[j]) val = em[j];
        else val = slope[j] * (x - rc[j]) + em[j];
      }
      col += val * DZ;
    }
    return col;
  }

  /** The live hydro emission (LOS-projected, RT-rippled, floored) into out[]. */
  function hydroB(S, out) {
    const g = geom();
    const { RAD } = g;
    emission(S);
    const { rc, em, slope } = S.w;
    for (let j = 0; j < N - 1; j++) slope[j] = (em[j + 1] - em[j]) / (rc[j + 1] - rc[j]);
    let last = -1;
    for (let j = 0; j < N; j++) if (em[j] !== 0) last = j;
    const rcut = last < 0 ? -1.0 : last + 1 < N ? rc[last + 1] : Infinity;
    const rtAge = S.bounced ? Math.max(0.0, S.t_sim - S.t_bounce) : 0.0;
    const rt = S.rt;
    let fing = null;
    if (rt !== 0) {                          // Rayleigh-Taylor fingers: seeded modes advecting slowly
      fing = S.w.tmp;
      fing.fill(0);
      for (let k = 0; k < RT_MODES; k++) {
        const h = harmonic(S.rt_modes[k]);
        const p = S.rt_phase[k] + S.rt_drift[k] * rtAge;
        const cp = Math.cos(p);
        const sp = Math.sin(p);
        const wgt = S.rt_weight[k];
        for (let i = 0; i < NPX; i++) fing[i] += wgt * (h.s[i] * cp + h.c[i] * sp);
      }
    }
    const scale = S.scale;
    for (let i = 0; i < NPX; i++) {
      const bimp = Math.max((fing ? RAD[i] - rt * fing[i] : RAD[i]) / scale, 0.0);
      let b = Math.min(1, Math.max(0, Math.sqrt(column(rc, em, slope, rcut, bimp) / EM_REF)));
      b = Math.min(1, Math.max(0, (b - B_FLOOR) / (1.0 - B_FLOOR)));   // faint diffuse gas -> black
      out[i] = b;
    }
  }

  /** LOS chord through a thin spherical shell (radius R, thickness w), normalised to its limb peak. */
  function shell(R, w, bimp) {
    const outer = Math.sqrt(Math.max(R * R - bimp * bimp, 0.0));
    const inner = Math.sqrt(Math.max((R - w) * (R - w) - bimp * bimp, 0.0));
    return (outer - inner) / Math.max(Math.sqrt(R * R - (R - w) * (R - w)), 1e-6);
  }

  /** Sedov-Taylor blast wave, R ~ (1 + t/tau)^0.4: knotty limb-brightened forward shock, patchy reverse
   *  shock, near-dark interior; fades into the ISM. Writes out[i] (mix: out = (1-x)*out + x*remnant). */
  function remnantB(S, now, out, x) {
    const age = now - S.t_freeze_wall;
    if (age > REMNANT_LIFE) {               // dissipated: nothing left to render
      for (let i = 0; i < NPX; i++) out[i] = (1 - x) * out[i];
      return;
    }
    const { RAD } = geom();
    const grow = 1 + age / SEDOV_TAU;
    const R = S.r_freeze * grow ** 0.4;
    const fade = grow ** -0.5 * Math.exp(-age / REMNANT_FADE);
    const p = S.rt_phase;
    const H = (n, ph) => ({ h: harmonic(n), c: Math.cos(ph), s: Math.sin(ph) });
    const h2 = H(2, p[0]);
    const h3 = H(3, p[1]);
    const h11 = H(11, p[2] + 0.05 * age);
    const h17 = H(17, p[3] - 0.04 * age);
    const h23 = H(23, p[4] + 0.03 * age);
    const h13 = H(13, p[5] + 0.2 * age);
    const h7 = H(7, p[6] - 0.1 * age);
    const h4 = H(4, p[7] + 0.15 * age);
    const sn = (q, i) => q.h.s[i] * q.c + q.h.c[i] * q.s;   // sin(n*ANG + phase)
    for (let i = 0; i < NPX; i++) {
      const lop = 1 + 0.06 * sn(h2, i) + 0.035 * sn(h3, i);
      const fil = (sn(h11, i) + 0.7 * sn(h17, i) + 0.5 * sn(h23, i)) / 2.2;
      const bimp = Math.max(RAD[i] / lop - 0.9 * fil, 0.0);
      const knots = 0.72 + 0.28 * sn(h13, i) * sn(h7, i);
      const fwd = shell(R, 1.8, bimp) * knots;
      const arcs = Math.min(1, Math.max(0, 1.4 * sn(h4, i)));   // the reverse shock is patchy
      const rev = shell(0.6 * R, 1.4, bimp) * arcs;
      const b = fade * Math.max(2.2 * fwd, 0.9 * rev);
      const v = Math.min(1, Math.max(0, (b - 0.36) / 0.64));   // faint interior chords -> dark
      out[i] = x === 1 ? v : (1 - x) * out[i] + x * v;
    }
  }

  /** Everything around the explosion the 1D hydro can't hold (ring + pearls, light echoes, pulsar
   *  wind nebula), max-ed into out[]. */
  function extras(S, now, out) {
    const { RAD, ANG } = geom();
    const rx = RING_SIM * S.scale;          // the old equatorial ring, in the current zoom
    const ry = rx * RING_INC;
    if (S.t_break_wall != null) {           // the flash ionises it: a faint glow, fading
      const amp = 0.3 * Math.exp(-(now - S.t_break_wall) / 2.5);
      for (let y = 0; y < H_; y++) {
        for (let x = 0; x < W_; x++) {
          const a = (x - CX) / rx;
          const b = (y - CY) / ry;
          const u = ((Math.sqrt(a * a + b * b) - 1) * rx) / 0.9;
          const v = amp * Math.exp(-(u * u));
          const i = y * W_ + x;
          if (v > out[i]) out[i] = v;
        }
      }
    }
    if (S.ring_hit != null) {               // the ejecta hit it: hot spots light up, nearest first
      for (let i = 0; i < PEARLS; i++) {
        const a = (2 * Math.PI * i) / PEARLS + 0.13;
        const age = now - S.ring_hit - 1.6 * (0.5 - 0.5 * Math.sin(a));
        if (age <= 0) continue;
        const br = Math.min(1.0, age / 0.25) * Math.exp(-age / 14.0);
        const x = pyRound(CX + rx * Math.cos(a));
        const y = pyRound(CY + ry * Math.sin(a));
        for (const [dx, dy, k] of [[0, 0, 1.0], [1, 0, 0.55], [-1, 0, 0.55], [0, 1, 0.45], [0, -1, 0.45]]) {
          if (x + dx >= 0 && x + dx < W_ && y + dy >= 0 && y + dy < H_) {
            const j = (y + dy) * W_ + x + dx;
            out[j] = Math.max(out[j], br * k);
          }
        }
      }
    }
    if (S.t_break_wall != null) {           // light echoes off two distant dust sheets
      const e = now - S.t_break_wall - ECHO_DELAY;
      if (e > 0 && e < 4.0) {
        const r0 = 16 + 24 * e;
        const amp = 0.6 * Math.exp(-e / 1.5);
        for (let i = 0; i < NPX; i++) {
          const u = (RAD[i] - r0) / 1.3;
          if (u * u >= 40) continue;          // exp(-40): nothing
          const band = Math.exp(-(u * u)) * amp;
          for (const [a0, a1] of [[-2.5, -1.5], [0.35, 1.25]]) {   // soft-edged arcs
            const mk = Math.min(1, Math.max(0, (ANG[i] - a0) / 0.2)) * Math.min(1, Math.max(0, (a1 - ANG[i]) / 0.2));
            const v = band * mk;
            if (v > out[i]) out[i] = v;
          }
        }
      }
    }
    if (S.t_bounce_wall != null) {          // Crab-like pulsar wind nebula: torus + wisps
      const t = now - S.t_bounce_wall;
      const amp = smoothstep((t - 4.0) / 3.0);
      if (amp > 0) {
        const k = 1 + 0.015 * t;
        const kx = 6.0 * k;
        const ky = 2.4 * k;
        const wph = [pmod(now * 0.5, 1.0), pmod(now * 0.5 + 0.5, 1.0)];
        for (let y = 0; y < H_; y++) {
          for (let x = 0; x < W_; x++) {
            const a = (x - CX) / kx;
            const b = (y - CY) / ky;
            const q = Math.sqrt(a * a + b * b);
            if (q > 4) continue;              // beyond: < 1e-27
            const u = (q - 1) / 0.13;
            const h = q / 0.5;
            let neb = Math.max(0.95 * Math.exp(-(u * u)), 0.55 * Math.exp(-(h * h)));   // torus + heart
            for (let jj = 0; jj < 2; jj++) {   // wisps rippling outward
              const ph = wph[jj];
              const w = (q - 1.15 - 1.1 * ph) / 0.09;
              neb = Math.max(neb, 0.5 * (1 - ph) * Math.exp(-(w * w)));
            }
            const v = amp * neb;
            const i = y * W_ + x;
            if (v > out[i]) out[i] = v;
          }
        }
      }
    }
  }

  /** The pulsar's two opposing beams as a true lighthouse (the magnetic axis cones round the spin
   *  axis), projected, foreshortened, brighter toward the viewer; max-ed into out[]. */
  function jets(S, now, out) {
    const amp = smoothstep((now - S.t_bounce_wall - JET_DELAY) / JET_RAMP);
    if (amp <= 0.0) return;
    const { RAD, ANG } = geom();
    const phi = S.spin_phase;
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    const beam = [0, 1, 2].map((k) => COS_OBL * AXIS[k] + SIN_OBL * (cp * AXU[k] + sp * AXW[k]));
    const gain = amp * JET_GAIN;
    let pulse = 0.0;
    for (const sg of [1, -1]) {             // the two opposing poles
      const e = [sg * beam[0], sg * beam[1], sg * beam[2]];
      const f = Math.hypot(e[0], e[1]);     // in-plane fraction -> the projected beam foreshortens
      const reach = JET_LEN * f;
      if (reach >= 1.0) {
        const ba = Math.atan2(e[1], e[0]);
        const bright = 0.35 + 0.65 * Math.max(e[2], 0.0);   // toward the viewer -> brighter
        for (let i = 0; i < NPX; i++) {
          const dang = Math.abs(pmod(ANG[i] - ba + Math.PI, 2 * Math.PI) - Math.PI);
          if (dang >= JET_HALF) continue;
          const c = 1.0 - dang / JET_HALF;
          const radial = Math.min(1, Math.max(0, 1.0 - RAD[i] / reach));
          const v = c * c * radial * bright * gain;
          if (v > out[i]) out[i] = v;
        }
      }
      pulse = Math.max(pulse, smoothstep((e[2] - 0.80) / 0.20));   // swung onto the line of sight
    }
    if (pulse > 0.0) {
      for (let i = 0; i < NPX; i++) {
        const u = RAD[i] / 3.2;
        const v = pulse * Math.exp(-0.5 * u * u) * gain;
        if (v > out[i]) out[i] = v;
      }
    }
  }

  /** Low-pass only the rendered light, not the hydro (the original's dither-chatter smoothing). */
  function smoothLuma(S, b, now) {
    if (!S.luma) {
      S.luma = Float64Array.from(b);
      S.draw_wall = +now;
      return S.luma;
    }
    const dt = Math.max(1.0 / 240.0, Math.min(now - S.draw_wall, 0.2));
    S.draw_wall = +now;
    const rise = 1.0 - Math.exp(-dt / (LUMA_TAU * 0.55));
    const fall = 1.0 - Math.exp(-dt / LUMA_TAU);
    const L = S.luma;
    for (let i = 0; i < NPX; i++) L[i] = L[i] + (b[i] - L[i]) * (b[i] > L[i] ? rise : fall);
    return L;
  }

  /** The live picture as a brightness field (pre-display): hydro or remnant, + extras + beams. */
  function fieldB(S, now) {
    const b = S.w.b;
    if (S.t_freeze_wall != null && now - S.t_freeze_wall > 1.2) {
      remnantB(S, now, b, 1);               // the hydro has handed over to the remnant
    } else {
      hydroB(S, b);
      if (S.t_freeze_wall != null) remnantB(S, now, b, smoothstep((now - S.t_freeze_wall) / 1.2));   // crossfade
    }
    if (S.bounced) {
      extras(S, now, b);                    // ring + pearls, light echoes, pulsar wind nebula
      jets(S, now, b);                      // beams emerge from the explosion
    }
    return smoothLuma(S, b, now);
  }

  /** A near-solid star disc of radius R (px) with a soft limb (flat-topped, power 6). */
  function sphereB(out, R, gain = GROW_GAIN) {
    const { RAD } = geom();
    const Rm = Math.max(R, 1e-6);
    for (let i = 0; i < NPX; i++) out[i] = Math.min(1, Math.max(0, gain * (1.0 - (RAD[i] / Rm) ** 6)));
    return out;
  }

  /** The supergiant's last years: pulsation, boiling convection cells, mass-loss puffs. */
  function rsgB(S, a, out) {
    const { RAD } = geom();
    const R = R_STAR * SCALE * (1 + PULSE_A * Math.sin((2 * Math.PI * a) / PULSE_P) * (0.7 + 0.3 * Math.sin(a * 1.7)));
    sphereB(out, R);
    for (const [ang, rf, size, ph] of S.cells) {
      const cx = CX + R * rf * Math.cos(ang + 0.12 * a);
      const cy = CY + R * rf * 0.9 * Math.sin(ang + 0.12 * a);
      const depth = 0.45 * (0.6 + 0.4 * Math.sin(a * 1.3 + ph));
      const s2 = 2 * (size * R) * (size * R);
      for (let y = 0; y < H_; y++) {
        for (let x = 0; x < W_; x++) {
          const i = y * W_ + x;
          out[i] = out[i] * (1 - depth * Math.exp(-((x - cx) * (x - cx) + (y - cy) * (y - cy)) / s2));
        }
      }
    }
    for (const t0 of [0.5, 1.8]) {          // mass-loss puffs
      const p = a - t0;
      if (p > 0 && p < 2.2) {
        const h = harmonic(5);
        const c = Math.cos(t0 * 3);
        const s = Math.sin(t0 * 3);
        const amp = 0.42 * (1 - p / 2.2);
        const r0 = R + 2 + 14 * p;
        for (let i = 0; i < NPX; i++) {
          const lump = 0.65 + 0.35 * (h.s[i] * c + h.c[i] * s);
          const u = (RAD[i] - r0) / 1.2;
          const v = amp * lump * Math.exp(-(u * u));
          if (v > out[i]) out[i] = v;
        }
      }
    }
    return out;
  }

  /** One brightness field (+ the outgoing shock flash) -> the smooth alpha grid. SPACE_CUT keeps
   *  faint gas true black; the original then ordered-dithered it (mean coverage == brightness). */
  function blit(S, d, b, withFlash) {
    const grid = S.w.grid;
    const g = grid.data;
    for (let i = 0; i < NPX; i++) g[i] = b[i] >= SPACE_CUT ? b[i] : 0;
    if (withFlash) {                        // an outgoing shock front: expands and fades, never contracts
      const { RAD } = geom();
      const rf = Math.min(FLASH_R, 5.0 + FLASH_SPEED * S.flash_age);
      const width = FLASH_W + 9.0 * (1.0 - S.flash);
      for (let i = 0; i < NPX; i++) {
        const u = (RAD[i] - rf) / width;
        const ring = S.flash * Math.exp(-0.5 * u * u);
        if (ring >= SPACE_CUT && ring > g[i]) g[i] = ring;
      }
    }
    grid.blit(d);
  }

  /** The neutron star itself: a tiny brilliant core at the heart of the nebula. */
  function drawNs(S, d, now) {
    const amp = smoothstep((now - S.t_bounce_wall) / 0.8);
    const rns = NS_R * amp * (1 + 0.6 * S.glitch);
    if (rns > 0.4) d.ellipse([CX - rns, CY - rns, CX + rns, CY + rns], { fill: 1 });
  }

  /** Phase 1: Pip's eyes round off into two balls, drift together and fuse (area kept, with a waist). */
  function drawIntro(d, u) {
    const m = smoothstep(u / 0.45);         // the eyes round off into balls
    const f = smoothstep((u - 0.35) / 0.65);   // ...then drift together and fuse
    const r1 = GROW_SEED / Math.sqrt(2);
    const ball = 36 + (2 * r1 - 36) * m;
    const w = ball + (2 * GROW_SEED - ball) * f;
    const rad = 12 + (w / 2 - 12) * m;
    const dx = 23.0 * (1 - f);
    for (const sgn of [1, -1]) roundedRect(d, CX + sgn * dx - w / 2, CY - w / 2, w, w, rad, 1);
    if (f > 0 && dx < w * 0.6) {            // the waist where the two surfaces join
      const h = w * (0.55 + 0.45 * f);
      d.ellipse([CX - dx, CY - h / 2, CX + dx, CY + h / 2], { fill: 1 });
    }
  }

  function overlay(d, W, H, now) {
    d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });   // the star / remnant owns the whole frame
    const S = now.store;
    if (S.born == null || S.wall == null || now < S.wall || now - S.wall > 0.5) reset(S, now);
    const age = now - S.born;
    if (age < T_INTRO) {                    // eyes -> newborn star
      drawIntro(d, age / T_INTRO);
      S.wall = +now;                        // pin the sim clock until the collapse begins
      return;
    }
    if (age < T_INTRO + T_EXPAND) {         // the envelope swells to a supergiant
      const u = (age - T_INTRO) / T_EXPAND;
      blit(S, d, sphereB(S.w.tmp, GROW_SEED + (R_STAR * SCALE - GROW_SEED) * smoothstep(u)), false);
      S.wall = +now;
      return;
    }
    if (age < T_INTRO + T_EXPAND + T_RSG) { // the supergiant's last years
      const a = age - T_INTRO - T_EXPAND;
      const out = rsgB(S, a, S.w.rsg);
      const x = smoothstep((a - (T_RSG - 0.7)) / 0.7);   // crossfade into the live emission
      if (x > 0) {
        const f = fieldB(S, now);
        for (let i = 0; i < NPX; i++) out[i] = (1.0 - x) * out[i] + x * f[i];
      }
      blit(S, d, out, false);
      S.wall = +now;
      return;
    }
    advance(S, now);
    for (let j = 0; j <= N; j++) {
      if (!Number.isFinite(S.r[j])) {       // numerical safety -> start over (rare)
        reset(S, now);
        return;
      }
    }
    blit(S, d, fieldB(S, now), S.flash > 0.02);
    if (S.bounced) drawNs(S, d, now);       // the persistent neutron star core
  }

  return LC.vibe('supernova_pulsar', { mood: 'awe', overlay, still: true });
});
