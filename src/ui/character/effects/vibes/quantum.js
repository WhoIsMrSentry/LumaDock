/*
 * vibes/quantum — Quantum -- Pip's eyes literally become a wavefunction.
 * Ported from esplink-mcp-robot src/faces/vibes/quantum.py (onboard twin: vibes/quantum.cpp).
 *
 * The time-dependent Schrodinger equation  i dpsi/dt = -1/2 nabla^2 psi + V psi  (hbar=m=1) is
 * integrated by the SPLIT-STEP FOURIER method on the 128x64 panel grid: a half potential kick, an exact
 * kinetic drift in k-space (psi_hat *= e^{-i k^2 dt/2}), another half kick. Unitary and spectrally exact.
 * The eye fill IS the initial amplitude (captured once from the frame), each eye is a soft-walled well
 * (the footprint grown 5 px) and a momentum kick sends each cloud sloshing. |psi|^2 is averaged to the
 * original's 2px display cells and drawn as a smooth alpha grid (the original ordered-dithered it).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pyRound, frame } = LC.prim;

  const NX = 128;                         // wavefunction grid == panel
  const NY = 64;
  const NN = NX * NY;
  const PX = 2;                           // display cell -> a 2x2 block
  const CW = NX / PX;
  const CH = NY / PX;
  const DT = 0.15;                        // split-step time step (sim-s) -- both phases stay < pi
  const SPEED = 10.0;                     // sim-seconds per wall-second
  const MAX_SUB = 12;                     // substep cap per frame (slow frame -> don't spiral)
  const V0 = 20.0;                        // well-wall height (>> packet KE -> confinement)
  const K0 = 1.2;                         // initial momentum kick -> the eye-cloud sloshes
  const GROW = 5;                         // px the well extends past the eye
  const GAMMA = 0.75;                     // brighten faint probability before display
  const MIN_EYE = 80;                     // px: capture only once the eyes are open -> smooth hand-off

  // ---------------------------------------------------------------- FFT (iterative radix-2, numpy sign)
  function fftPlan(n) {
    const bits = Math.round(Math.log2(n));
    const rev = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      rev[i] = r;
    }
    const twr = new Float64Array(n / 2);
    const twi = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k++) {     // exp(-2 pi i k / n)
      twr[k] = Math.cos((-2 * Math.PI * k) / n);
      twi[k] = Math.sin((-2 * Math.PI * k) / n);
    }
    return { n, rev, twr, twi };
  }

  /** In-place complex FFT of n points at re/im[off + i*stride]; inv flips the twiddle sign (no 1/n). */
  function fft1(re, im, off, stride, plan, inv) {
    const n = plan.n | 0;
    const rev = plan.rev;
    const twr = plan.twr;
    const twi = plan.twi;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (i < j) {
        const a = off + i * stride;
        const b = off + j * stride;
        let t = re[a]; re[a] = re[b]; re[b] = t;
        t = im[a]; im[a] = im[b]; im[b] = t;
      }
    }
    const sg = inv ? -1 : 1;
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = (n / len) | 0;
      const hs = half * stride;
      for (let s = 0; s < n; s += len) {
        let u = off + s * stride;
        for (let k = 0; k < half; k++, u += stride) {
          const tw = k * step;
          const wr = twr[tw];
          const wi = sg * twi[tw];
          const v = u + hs;
          const vr = re[v];
          const vi = im[v];
          const tr = vr * wr - vi * wi;
          const ti = vr * wi + vi * wr;
          const ur = re[u];
          const ui = im[u];
          re[v] = ur - tr;
          im[v] = ui - ti;
          re[u] = ur + tr;
          im[u] = ui + ti;
        }
      }
    }
  }

  const tables = LC.memoData(() => {
    const px = fftPlan(NX);
    const py = fftPlan(NY);
    const freq = (k, n) => (2 * Math.PI * (k < n / 2 ? k : k - n)) / n;   // 2 pi fftfreq
    const ekr = new Float64Array(NN);    // exact kinetic propagator exp(-i k^2/2 dt), with ifft's 1/N folded in
    const eki = new Float64Array(NN);
    for (let y = 0; y < NY; y++) {
      const ky = freq(y, NY);
      for (let x = 0; x < NX; x++) {
        const kx = freq(x, NX);
        const ph = -0.5 * (kx * kx + ky * ky) * DT;
        ekr[y * NX + x] = Math.cos(ph) / NN;
        eki[y * NX + x] = Math.sin(ph) / NN;
      }
    }
    return { px, py, ekr, eki };
  });

  function fft2(re, im, inv) {
    const T = tables();
    for (let y = 0; y < NY; y++) fft1(re, im, y * NX, 1, T.px, inv);
    for (let x = 0; x < NX; x++) fft1(re, im, x, NX, T.py, inv);
  }

  // ---------------------------------------------------------------- the well + seed (np.roll wraps)
  const wrapY = (y) => (y + NY) % NY;
  const wrapX = (x) => (x + NX) % NX;

  function dilate(a, n) {                 // grow a boolean mask by n px (4-neighbour)
    for (let k = 0; k < n; k++) {
      const b = a.slice();
      for (let y = 0; y < NY; y++) {
        for (let x = 0; x < NX; x++) {
          a[y * NX + x] = b[y * NX + x] | b[wrapY(y - 1) * NX + x] | b[wrapY(y + 1) * NX + x] |
            b[y * NX + wrapX(x - 1)] | b[y * NX + wrapX(x + 1)];
        }
      }
    }
    return a;
  }

  function blur(a, n) {                   // box-smooth a field n times
    for (let k = 0; k < n; k++) {
      const b = a.slice();
      for (let y = 0; y < NY; y++) {
        for (let x = 0; x < NX; x++) {
          a[y * NX + x] = (b[y * NX + x] + b[wrapY(y - 1) * NX + x] + b[wrapY(y + 1) * NX + x] +
            b[y * NX + wrapX(x - 1)] + b[y * NX + wrapX(x + 1)]) / 5.0;
        }
      }
    }
    return a;
  }

  /** Seed the wavefunction FROM the eyes: amplitude = the eye fill (t=0 density == the solid eye),
   *  times a per-eye momentum phase that sends each cloud sloshing. */
  function launch(q, now) {
    const rs = new LC.NpRandom(777);     // deterministic headings -> stable showcase
    const amp = new Float64Array(NN);
    for (let i = 0; i < NN; i++) amp[i] = q.eye[i];
    blur(amp, 1);                         // softened eye edge -> less high-k reflection ringing
    const re = new Float64Array(NN);
    const im = new Float64Array(NN);
    for (let half = 0; half < 2; half++) { // left eye, right eye -- own heading each
      const ang = rs.uniform(0, 2 * Math.PI);
      const kx = K0 * Math.cos(ang);
      const ky = K0 * Math.sin(ang);
      for (let y = 0; y < NY; y++) {
        for (let x = half ? NX / 2 : 0; x < (half ? NX : NX / 2); x++) {
          const a = amp[y * NX + x];
          const ph = kx * x + ky * y;
          re[y * NX + x] += a * Math.cos(ph);
          im[y * NX + x] += a * Math.sin(ph);
        }
      }
    }
    let norm = 0;
    for (let i = 0; i < NN; i++) norm += re[i] * re[i] + im[i] * im[i];
    norm = Math.sqrt(norm);
    if (norm > 0) for (let i = 0; i < NN; i++) { re[i] /= norm; im[i] /= norm; }
    q.re = re;
    q.im = im;
    q.wall = +now;
  }

  /** Lock the well to the resting eyes (grown by GROW), build the soft wall, seed from the eyes. */
  function capture(q, eye, now) {
    q.eye = eye;
    const area = dilate(eye.slice(), GROW);
    q.areaCells = new Uint8Array(CW * CH);
    for (let cy = 0; cy < CH; cy++) {
      for (let cx = 0; cx < CW; cx++) {
        const i = cy * PX * NX + cx * PX;
        q.areaCells[cy * CW + cx] = area[i] | area[i + 1] | area[i + NX] | area[i + NX + 1];
      }
    }
    const wall = new Float64Array(NN);
    for (let i = 0; i < NN; i++) wall[i] = area[i] ? 0 : 1;
    blur(wall, 2);                        // 0 inside, ramps to 1 just outside -> soft well wall
    q.evr = new Float64Array(NN);         // half-step potential propagator exp(-i V0 wall dt/2)
    q.evi = new Float64Array(NN);
    for (let i = 0; i < NN; i++) {
      const ph = -V0 * wall[i] * (DT / 2);
      q.evr[i] = Math.cos(ph);
      q.evi[i] = Math.sin(ph);
    }
    launch(q, now);
  }

  function kick(q) {
    const { re, im, evr, evi } = q;
    for (let i = 0; i < NN; i++) {
      const r = re[i];
      const m = im[i];
      re[i] = r * evr[i] - m * evi[i];
      im[i] = r * evi[i] + m * evr[i];
    }
  }

  function splitStep(q) {                 // one unitary split-step: half kick, exact kinetic drift, half kick
    const T = tables();
    const { re, im } = q;
    kick(q);
    fft2(re, im, false);
    for (let i = 0; i < NN; i++) {
      const r = re[i];
      const m = im[i];
      re[i] = r * T.ekr[i] - m * T.eki[i];
      im[i] = r * T.eki[i] + m * T.ekr[i];
    }
    fft2(re, im, true);
    kick(q);
  }

  function advance(q, now) {
    let dtw = now - q.wall;
    q.wall = +now;
    if (dtw <= 0 || dtw > 0.25) dtw = 1.0 / 30.0;   // first frame / stall -> assume one tick
    const n = Math.min(MAX_SUB, Math.max(1, pyRound((SPEED * dtw) / DT)));
    for (let i = 0; i < n; i++) splitStep(q);
  }

  function overlay(d, W, H, now) {
    const q = now.store;
    const img = frame(d);
    if (!q.re) {                          // first frames: capture the resting eyes ONCE
      if (!img) return;
      const a = img.toArray(NX, NY);
      const eye = new Uint8Array(NN);
      let lit = 0;
      for (let i = 0; i < NN; i++) { eye[i] = a[i] > 0.5 ? 1 : 0; lit += eye[i]; }
      if (lit < MIN_EYE) return;          // eyes still opening -> wait, smooth hand-off
      capture(q, eye, now);
    }
    advance(q, now);
    if (!img) return;
    if (!q.grid) q.grid = new LC.Grid(CW, CH);
    const g = q.grid.data;
    const { re, im } = q;
    let mx = 0;
    for (let cy = 0; cy < CH; cy++) {     // probability density, averaged onto the 2px display cells
      for (let cx = 0; cx < CW; cx++) {
        const i = cy * PX * NX + cx * PX;
        const s = (re[i] * re[i] + im[i] * im[i] + re[i + 1] * re[i + 1] + im[i + 1] * im[i + 1] +
          re[i + NX] * re[i + NX] + im[i + NX] * im[i + NX] + re[i + NX + 1] * re[i + NX + 1] + im[i + NX + 1] * im[i + NX + 1]) / 4;
        g[cy * CW + cx] = s;
        if (s > mx) mx = s;
      }
    }
    for (let k = 0; k < g.length; k++) {
      let v = g[k];
      if (mx > 0) v = (v / mx) ** GAMMA;
      // the 4x4 ordered dither (thresholds (b+1)/17) -> its mean coverage, clipped to the well
      g[k] = q.areaCells[k] ? Math.min(1, Math.max(0, (17 * v - 1) / 16)) : 0;
    }
    img.clear();                          // the wavefunction owns the whole frame
    q.grid.blit(d);
  }

  return LC.vibe('quantum', { mood: 'neutral', overlay });
});
