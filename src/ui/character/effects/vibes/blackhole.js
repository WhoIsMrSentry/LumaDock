/*
 * vibes/blackhole — Black hole -- the eyes fall together and collapse into the iconic lensed disk, then the hole lives: it flares, launches jets and tears a passing star apart.
 * Ported from esplink-mcp-robot src/faces/vibes/blackhole.py (onboard twin: vibes/blackhole.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep, pmod, pyRound, roundedRect, frame } = LC.prim;

  // Everything evolves by real elapsed time.
  // 1. Intro: the eyes round into two neutron stars.
  // 2. Inspiral: a Keplerian binary losing energy to gravitational waves (Peters: a^4 ~ (t_c - t);
  //    the chirp Omega ~ a^-1.5); close in, tides stretch each star toward the other.
  // 3. Merger: a flash and a kilonova; debris on real (softened Newtonian) orbits, the bound part
  //    circularising into the disk; the new hole rings down.
  // 4. The hole, rendered the way the EHT / Interstellar images are: a thin Novikov-Thorne disk
  //    with gravitational redshift, differential rotation and Doppler beaming (delta^3), the far
  //    side lensed into a crown, a photon ring hugging the shadow, background stars lensed into
  //    two images pushed out to the Einstein ring.
  // 5. Then it keeps living, a scene at a time: calm (hot spot), jet (bipolar outflow, knots,
  //    boosted approaching jet) and tde (a star shredded into a stream that partly falls back).
  // The original's _put(x, y, intensity) vs a 4x4 Bayer threshold becomes real light: intensities
  // collect (max) in a 128x64 grid that is blitted smoothly; the shadow carve splits it in two.
  const CX = 64.0;
  const CY = 32.0;
  const COSI = 0.33;            // camera inclination (~70 deg off face-on)
  const SINI = 0.944;

  // -- inspiral & merger (px, s) --
  const SEP0 = 41.0;
  const SEP_TOUCH = 12.0;
  const T_INSPIRAL = 5.0;                                        // seconds until the stars touch
  const TAU_P = T_INSPIRAL / (1 - (SEP_TOUCH / SEP0) ** 4);      // Peters: a^4 = a0^4 (1 - t/tau)
  const ORBIT_K = 820.0;                                         // Omega = ORBIT_K * sep**-1.5 (Kepler III)
  const T_INTRO = 1.4;
  const NS_R = 6.0;                                              // star radius
  const TIDE = 20.0;                                             // tides show inside this separation

  // -- the hole & its disk (px) --
  const RS0 = 2.0;
  const RS_MAX = 15.0;
  const T_GROW = 6.0;
  const RINGS = 10;
  const ASTEPS = 110;
  const DISK_W = 22.0;
  const SPIN = 1.7;
  const GM = 40000.0;                                            // px^3/s^2 (circular ~45 px/s at r=20)
  const HS_PERIOD = 2.4;                                         // s, hot-spot orbit at the inner edge
  const SCENES = [['calm', 4.0], ['jet', 6.0], ['calm', 3.0], ['tde', 10.0]];

  const STARS = [];                                              // random.Random(i).uniform(...) -- bit-exact
  for (let i = 0; i < 14; i++) {
    STARS.push([new LC.PyRandom(i).uniform(0, 140), new LC.PyRandom(i + 99).uniform(2, 62),
      new LC.PyRandom(i + 7).uniform(1.0, 2.5)]);
  }
  const NT_PEAK = (7 / 6) ** -6 * (1 - 6 / 7);                   // Novikov-Thorne max, at r = (7/6)^2 r_in

  // ----------------------------------------------------------------- light (the Bayer _put, as alpha)
  let ink = null;                                                // the grid the current draw pass collects into
  function put(x, y, inten) {
    const xi = pyRound(x);
    const yi = pyRound(y);
    if (xi >= 0 && xi < 128 && yi >= 0 && yi < 64 && inten > 0) ink.put(xi, yi, inten);
  }

  /** World -> [screen_x, screen_y, depth toward camera]. Disk plane = x-y, spin axis = z. */
  const proj = (x, y, z) => [CX + x, CY + y * COSI + z * SINI, y * SINI - z * COSI];

  /** Relativistic Doppler beaming, I ~ delta^3, tone-mapped. beta ~ sqrt(rs / 2r): the inner
   * disk is the most lopsided. */
  function beam(side, r, rs) {
    const beta = Math.min(0.6, Math.sqrt(rs / (2 * r)));
    const gam = 1 / Math.sqrt(1 - beta * beta);
    const hi = (1 / (gam * (1 - beta))) ** 3;
    return ((1 / (gam * (1 - beta * side))) ** 3 / hi) ** 0.35;
  }

  /** Novikov-Thorne flux (r^-3 (1 - sqrt(r_in/r))) normalised to its peak, times the
   * gravitational-redshift dimming sqrt(1 - rs/r); floored so the outer disk still shows. */
  function profile(r, rIn, rs) {
    const x = Math.max(1.0, r / rIn);
    const nt = (x ** -3 * (1 - x ** -0.5)) / NT_PEAK;
    return (0.3 + 0.7 * nt) * Math.sqrt(Math.max(0.0, 1 - rs / r));
  }

  /** A lit sphere, optionally tidally stretched along `axis` (volume kept), with a hot spot riding
   * round it (the star's spin). Same per-pixel shading as the original; the edge gets a one-pixel
   * coverage ramp so the stars glide sub-pixel instead of snapping. */
  function ball(cx, cy, R, spin = null, stretch = 1.0, axis = 0.0, k = 1.18) {
    const ca = Math.cos(axis);
    const sa = Math.sin(axis);
    const a = R * stretch;
    const b = R / Math.sqrt(stretch);
    const lx = cx - 0.42 * R;
    const ly = cy - 0.42 * R;
    let sx = null;
    let sy = null;
    if (spin !== null) {
      sx = cx + 0.55 * R * Math.cos(spin);
      sy = cy + 0.42 * R * Math.sin(spin);
    }
    const ext = Math.trunc(a + 2);
    const y1 = Math.trunc(cy + ext + 1);
    const x1 = Math.trunc(cx + ext + 1);
    for (let yy = Math.trunc(cy - ext); yy < y1; yy++) {
      for (let xx = Math.trunc(cx - ext); xx < x1; xx++) {
        const u = (xx - cx) * ca + (yy - cy) * sa;
        const v = -(xx - cx) * sa + (yy - cy) * ca;
        const q = Math.sqrt((u / a) ** 2 + (v / b) ** 2);
        const rho = Math.hypot(u, v);
        const edge = q > 1e-9 ? rho / q - rho : a;              // px from this pixel to the rim, along its ray
        const cov = Math.min(1, Math.max(0, edge + 0.5));
        if (cov <= 0) continue;
        let val = k - Math.hypot(xx - lx, yy - ly) / (2 * R);
        if (sx !== null && (xx - sx) ** 2 + (yy - sy) ** 2 < (0.32 * R) ** 2) val += 0.5;
        put(xx, yy, val * cov);
      }
    }
  }

  const wrap = (a) => pmod(a + Math.PI, 2 * Math.PI) - Math.PI;
  const norm3 = (p) => Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);

  // ----------------------------------------------------------------- the simulation
  function reset(S, now) {
    Object.assign(S, {
      on: true, last: now, t: 0.0, phase: 'intro', isp: 0.0, theta: 0.0,
      ns: [[-SEP0 / 2, 0.0, 0.0], [SEP0 / 2, 0.0, 0.0]], sep: SEP0,
      gt: 0.0, flash: 0.0, debris: [], sc: 0, sc_t: 0.0, star: null, stream: [], flare: 0.0,
    });
  }

  function inspiral(S, h) {
    S.isp += h;
    const sep = Math.max(SEP_TOUCH, SEP0 * Math.max(0.0, 1 - S.isp / TAU_P) ** 0.25);   // Peters: a^4 ~ (t_c - t)
    S.sep = sep;
    S.theta += ORBIT_K * sep ** -1.5 * h;                        // the chirp
    const a = sep / 2.0;
    const ct = Math.cos(S.theta);
    const st = Math.sin(S.theta);
    for (const [b, sgn] of [[S.ns[0], -1], [S.ns[1], 1]]) {
      b[0] = sgn * a * ct;
      b[1] = sgn * a * st;
      b[2] = b[2] + (3.0 + 220.0 / sep) * h;
    }
    if (sep <= SEP_TOUCH) S.phase = 'merge';
  }

  /** Debris at the merger: ~35% fast enough to escape (polar-ish, fades as it expands); the rest
   * bound, on eccentric orbits in the disk plane that drag will circularise. */
  function kilonova(rng) {
    const out = [];
    for (let i = 0; i < 80; i++) {
      const a = rng.uniform(0, 2 * Math.PI);
      const r0 = rng.uniform(4, 8);
      const p = [r0 * Math.cos(a), r0 * Math.sin(a), 0.0];
      if (i < 28) {
        const sp = rng.uniform(70, 120);
        const el = rng.uniform(-1.2, 1.2);
        const v = [sp * Math.cos(a) * Math.cos(el), sp * Math.sin(a) * Math.cos(el), sp * Math.sin(el)];
        out.push({ p, v, bound: false, age: 0.0 });
      } else {
        const vc = Math.sqrt(GM / r0);
        const vt = vc * rng.uniform(0.95, 1.3);
        const vr = rng.uniform(5, 25);
        const v = [vr * Math.cos(a) - vt * Math.sin(a), vr * Math.sin(a) + vt * Math.cos(a), 0.0];
        out.push({ p, v, bound: true, age: 0.0 });
      }
    }
    return out;
  }

  /** One softened Newtonian kick toward the hole (drag pulls bound gas onto circular orbits). */
  function grav(p, h, drag = 0.0) {
    const [x, y, z] = p.p;
    const r2 = x * x + y * y + z * z + 9.0;
    const r = Math.sqrt(r2);
    const acc = GM / (r2 * r);
    p.v[0] -= acc * x * h;
    p.v[1] -= acc * y * h;
    p.v[2] -= acc * z * h;
    if (drag) {
      const vc = Math.sqrt(GM / r);                              // circular velocity, prograde
      const tx = -y / r;
      const ty = x / r;
      p.v[0] += (vc * tx - p.v[0]) * drag * h;
      p.v[1] += (vc * ty - p.v[1]) * drag * h;
      p.v[2] -= p.v[2] * drag * h;
    }
    for (let k = 0; k < 3; k++) p.p[k] += p.v[k] * h;
  }

  const rsOf = (S) => RS0 + (RS_MAX - RS0) * smoothstep(S.gt / T_GROW);

  function stepParticles(S, dt) {
    const rs = rsOf(S);
    const n = Math.max(1, Math.trunc(dt / 0.006) + 1);
    const h = dt / n;
    for (let it = 0; it < n; it++) {
      for (const p of S.debris) {
        if (p.bound) grav(p, h, 0.9);
        else for (let k = 0; k < 3; k++) p.p[k] += p.v[k] * h;
      }
      for (const p of S.stream) grav(p, h, p.bound ? 0.12 : 0.0);
      if (S.star !== null) grav(S.star, h);
    }
    let eaten = 0;
    let keep = [];
    for (const p of S.debris) {
      p.age += dt;
      const r = norm3(p.p);
      if ((p.bound && r < rs * 1.05) || (!p.bound && p.age > 1.8)) continue;
      keep.push(p);
    }
    S.debris = keep;
    keep = [];
    for (const p of S.stream) {
      const r = norm3(p.p);
      if (r < rs * 1.1) {
        eaten += 1;                                              // fell back onto the disk -> flare
        continue;
      }
      if (r < 160) keep.push(p);
    }
    S.stream = keep;
    S.flare = S.flare * Math.exp(-dt / 0.8) + 0.16 * eaten;
  }

  /** A star on a parabolic orbit in a plane seen nearly face-on (x-z), periapsis inside the tidal
   * radius, so it is torn apart on the way round. */
  function startTde(S) {
    const rs = rsOf(S);
    const rp = rs * 2.0;
    const nu = -1.75;
    const alpha = 1.355;                                         // periapsis below the hole: in from the upper right
    const r = (2 * rp) / (1 + Math.cos(nu));
    const k = Math.sqrt(GM / (2 * rp));
    const vr = k * Math.sin(nu);
    const vt = k * (1 + Math.cos(nu));
    const ang = alpha + nu;
    const ex = Math.cos(ang);                                    // radial unit (x, z)
    const ez = Math.sin(ang);
    const tx = -ez;                                              // prograde tangent
    const tz = ex;
    S.star = { p: [r * ex, 0.0, r * ez], v: [vr * ex + vt * tx, 0.0, vr * ez + vt * tz], rt: rs * 3.0 };
  }

  /** Tidal disruption: the star becomes a stream with a spread of orbital energies -- half bound,
   * half unbound -- spread along the orbit, as the tide shears it. */
  function disrupt(S, st) {
    const v = st.v;
    const sp = norm3(v);
    const ux = v[0] / sp;
    const uz = v[2] / sp;
    const out = [];
    for (let i = 0; i < 46; i++) {
      const f = (i / 45) * 2 - 1;                                // -1 most bound .. +1 most unbound
      const p = [st.p[0] + ux * f * 3, st.p[1], st.p[2] + uz * f * 3];
      const k = 1 + 0.16 * f;
      out.push({ p, v: v.map((c) => c * k), bound: f < 0 });
    }
    S.stream = out;
    S.star = null;
  }

  function step(S, rng, now) {
    if (!S.on || S.last === null || now < S.last || now - S.last > 0.5) {
      reset(S, now);
      return;
    }
    const dt = now - S.last;
    S.last = now;
    S.t += dt;
    S.flash = Math.max(0.0, S.flash - dt * 3.0);
    if (S.phase === 'intro') {
      if (S.t >= T_INTRO) S.phase = 'inspiral';
      return;
    }
    if (S.phase === 'inspiral') {
      const n = Math.max(1, Math.trunc(dt / 0.008) + 1);
      for (let i = 0; i < n; i++) if (S.phase === 'inspiral') inspiral(S, dt / n);
      return;
    }
    if (S.phase === 'merge') {
      S.flash = 1.0;
      S.gt = 0.0;
      S.phase = 'hole';
      S.debris = kilonova(rng);
    }
    S.gt += dt;
    stepParticles(S, dt);
    if (S.gt < T_GROW) return;
    S.sc_t += dt;                                                // the grown hole: one scene after another
    const [name, dur] = SCENES[S.sc];
    if (name === 'tde' && S.star === null && !S.stream.length && S.sc_t < 1.0) startTde(S);
    const st = S.star;
    if (st !== null && norm3(st.p) < st.rt) disrupt(S, st);
    if (S.sc_t >= dur) {
      S.sc = (S.sc + 1) % SCENES.length;
      S.sc_t = 0.0;
    }
  }

  // ----------------------------------------------------------------- drawing
  function drawIntro(d, t) {
    const m = smoothstep(t / T_INTRO);
    const ew = 36 - 22 * m;
    const rad = 12 + (ew / 2 - 12) * m;
    for (const sgn of [1, -1]) {
      const cx = CX + sgn * (23.0 - 2.5 * m);
      roundedRect(d, cx - ew / 2, CY - ew / 2, ew, ew, rad, 1);
    }
  }

  /** Background stars drifting by; around a hole each has two lensed images,
   * r = (b +- sqrt(b^2 + 4 theta_E^2)) / 2, both pushed out toward the Einstein ring. */
  function drawStars(now, rs) {
    const te = 1.45 * rs;
    for (const [x0, y, v] of STARS) {
      const x = pmod(x0 - v * now, 140) - 6;
      if (rs <= 0) {
        put(x, y, 0.9);
        continue;
      }
      const dx = x - CX;
      const dy = y - CY;
      const b = Math.hypot(dx, dy) || 1e-3;
      const root = Math.sqrt(b * b + 4 * te * te);
      for (const [rr, sgn] of [[(b + root) / 2, 1], [(root - b) / 2, -1]]) {
        if (rr > rs * 1.2) put(CX + (sgn * dx) / b * rr, CY + (sgn * dy) / b * rr, sgn > 0 ? 0.9 : 0.6);
      }
    }
  }

  function drawBinary(S) {
    const tide = S.sep < TIDE * 1.6 ? Math.min(0.45, 0.45 * (TIDE / Math.max(S.sep, 1)) ** 3) : 0.0;
    const pair = S.ns.slice().sort((p, q) => proj(p[0], p[1], 0)[2] - proj(q[0], q[1], 0)[2]);   // far one first
    for (const b of pair) {
      const [sx, sy] = proj(b[0], b[1], 0);
      const ax = Math.atan2(-b[1] * COSI, -b[0]);                // toward the companion, on screen
      ball(sx, sy, NS_R, b[2], 1 + tide, ax);
    }
  }

  /** Bipolar jets along the spin axis (screen vertical). Knots stream outward; the jet pointing
   * toward us (up) is Doppler-boosted, the counter-jet (down) is faint. */
  function drawJets(now, rs, on) {
    for (const [sgn, boost] of [[-1, 1.0], [1, 0.4]]) {
      const base = rs * 0.95;
      const length = 34;
      for (let i = 0; i < length; i++) {
        const dist = base + i;
        const y = CY + sgn * dist * SINI;
        let knot = -Infinity;
        for (let j = 0; j < 3; j++) knot = Math.max(knot, Math.exp(-(((i - pmod(now * 42 + j * 11, length)) / 1.6) ** 2)));
        const inten = on * boost * (0.7 + 0.8 * knot) * (1 - i / length) ** 0.5;
        const half = 0.8 + i * 0.07;                             // a narrow opening angle
        for (let xx = Math.trunc(-half); xx < Math.trunc(half) + 1; xx++) put(CX + xx, y, inten);
      }
    }
  }

  function drawParticles(S, rs, vis) {
    for (const p of S.debris) {
      const [sx, sy, depth] = proj(p.p[0], p.p[1], p.p[2]);
      if (depth < 0 && (sx - CX) ** 2 + (sy - CY) ** 2 < rs * rs) continue;   // behind the hole
      const inten = p.bound ? 1.0 - 0.8 * vis : 1.0 - p.age / 1.8;
      const [tx, ty] = proj(p.p[0] - p.v[0] * 0.03, p.p[1] - p.v[1] * 0.03, p.p[2] - p.v[2] * 0.03);   // a short motion trail
      put(sx, sy, inten + 0.3);
      put((sx + tx) / 2, (sy + ty) / 2, inten);
      put(tx, ty, inten * 0.7);
    }
    for (const p of S.stream) {
      const [sx, sy, depth] = proj(p.p[0], p.p[1], p.p[2]);
      if (depth < 0 && (sx - CX) ** 2 + (sy - CY) ** 2 < rs * rs) continue;
      put(sx, sy, p.bound ? 0.95 : 0.75);
    }
    const st = S.star;
    if (st !== null) {
      const [sx, sy] = proj(st.p[0], st.p[1], st.p[2]);
      const r = norm3(st.p);
      const stretch = Math.min(2.4, 1 + 1.4 * (st.rt / r) ** 3);   // tidal stretching on approach
      const ax = Math.atan2(sy - CY, sx - CX);
      ball(sx, sy, 3.0, null, stretch, ax, 1.35);
    }
  }

  function drawHole(d, S, now, back, front) {
    const g = smoothstep(S.gt / T_GROW);
    const rs = RS0 + (RS_MAX - RS0) * g;
    const rph = rs * 1.13;                                       // photon ring just outside the shadow
    const inner = rs * 1.6;                                      // disk inner edge (ISCO-like)
    const vis = smoothstep(S.gt / 2.5);                          // the disk fills in as the debris settles
    const glow = vis * (1 + Math.min(0.9, S.flare));             // a feeding flare brightens everything
    const name = S.gt >= T_GROW ? SCENES[S.sc][0] : '';
    const hs = (2 * Math.PI * now) / HS_PERIOD;                  // hot spot azimuth
    const hsOn = name === 'calm' ? 1.0 : 0.0;
    const wob = 0.22 * Math.exp(-S.gt / 0.6) * Math.sin(2 * Math.PI * 2.2 * S.gt);   // ringdown
    const near = [];

    ink = back;
    drawStars(now, rs);
    for (let ri = 0; ri < RINGS; ri++) {                         // the flat disk, split near/far by depth
      const fr = ri / (RINGS - 1);
      const r = inner + DISK_W * fr;
      const rad = profile(r, inner, rs);
      const om = SPIN * (inner / r) ** 1.5;                      // differential rotation
      for (let k = 0; k < ASTEPS; k++) {
        const phi = (2 * Math.PI * k) / ASTEPS;
        const x = r * Math.cos(phi);
        const y = r * Math.sin(phi);
        const [sx, sy, depth] = proj(x, y, 0.0);
        const tex = 0.62 + 0.38 * Math.sin(phi * 3 - now * om * 1.6 + ri * 0.7);
        let b = beam(-x / r, r, rs) * rad * tex * glow;
        if (ri < 3) b += hsOn * 0.9 * Math.exp(-((wrap(phi - hs) / 0.3) ** 2)) * (1 - ri / 3);
        if (depth > 0) near.push(sx, sy, b);
        else put(sx, sy, b);
      }
    }

    for (let ri = 0; ri < RINGS; ri++) {                         // lensed crown: the far side bent over/under
      const fr = ri / (RINGS - 1);
      const rx = rph * 1.02 + DISK_W * 0.42 * fr;
      const ry = rx * 0.82;
      const rad = profile(inner + DISK_W * fr, inner, rs);
      for (let k = 0; k < ASTEPS; k++) {
        const a = (2 * Math.PI * k) / ASTEPS;
        const cx = rx * Math.cos(a);
        const tex = 0.55 + 0.45 * Math.sin(a * 3 - now * SPIN + ri * 0.7 + 1.0);
        let b = beam(-cx / rx, rx, rs) * (0.45 + 0.55 * rad) * tex * glow;
        if (ri < 3 && Math.sin(hs) < 0) {                        // the hot spot's lensed image, while it's behind
          b += hsOn * 0.9 * Math.exp(-((wrap(a - hs) / 0.35) ** 2)) * (1 - ri / 3);
        }
        put(CX + cx, CY + ry * Math.sin(a), b);
      }
    }
    back.blit(d);

    d.ellipse([CX - rs * (1 + wob), CY - rs * (1 - wob), CX + rs * (1 + wob), CY + rs * (1 - wob)], { fill: 0 });

    ink = front;
    const steps = Math.max(40, Math.trunc(rph * 8));             // the bright photon ring, also beamed
    for (let i = 0; i < steps; i++) {
      const a = (2 * Math.PI * i) / steps;
      put(CX + rph * (1 + wob) * Math.cos(a), CY + rph * 0.96 * (1 - wob) * Math.sin(a),
        1.15 * beam(-Math.cos(a), rph, rs) * glow);
    }
    if (name === 'jet') {
      const t = S.sc_t;
      const dur = SCENES[S.sc][1];
      drawJets(now, rs, smoothstep(t / 0.8) * smoothstep((dur - t) / 1.0));
    }
    for (let i = 0; i < near.length; i += 3) put(near[i], near[i + 1], near[i + 2]);   // near half, in front
    drawParticles(S, rs, vis);
    if (S.flash > 0) {                                           // the merger burst
      const fr = (1 - S.flash) * 50;
      for (let i = 0; i < 96; i++) {
        const a = (2 * Math.PI * i) / 96;
        put(CX + fr * Math.cos(a), CY + fr * 0.6 * Math.sin(a), S.flash * 0.9);
      }
    }
    front.blit(d);
  }

  function overlay(d, W, H, now) {
    const st = now.store;
    if (!st.bh) {
      st.bh = { on: false, last: null };                         // the Python module-level _S, per play
      st.rng = LC.mulberry32(now.seed);                          // unseeded random.Random() -> mulberry32(seed)
      st.back = new LC.Grid(128, 64);
      st.front = new LC.Grid(128, 64);
    }
    const S = st.bh;
    const t = +now;
    d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });
    step(S, st.rng, t);
    st.back.clear();
    st.front.clear();
    const ph = S.phase;
    if (ph === 'intro') {
      ink = st.back;
      drawStars(t, 0);
      st.back.blit(d);
      drawIntro(d, S.t);
    } else if (ph === 'inspiral') {
      ink = st.back;
      drawStars(t, 0);
      drawBinary(S);
      st.back.blit(d);
    } else {
      drawHole(d, S, t, st.back, st.front);
    }
    ink = null;
  }

  return LC.vibe('blackhole', { mood: 'disoriented', overlay, still: true });
});
