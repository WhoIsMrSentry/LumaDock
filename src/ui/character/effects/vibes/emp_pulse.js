/*
 * vibes/emp_pulse — EMP jolt -- an electromagnetic pulse frying the display.
 * Ported from esplink-mcp-robot src/faces/vibes/emp_pulse.py (onboard twin: vibes/emp_pulse.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod } = LC.prim;
  const TAU = LC.TAU;

  // Arcs gather and crackle between the eyes, a blinding flash discharges, the screen blacks out as
  // a shockwave ring slams off-frame with forked bolts and interference snow, then the panel reboots
  // -- the eyes stuttering back through rolling static, scanlines and torn rows. Plays ONCE (~1.6 s).

  const CX = 64;
  const CY = 32;
  const LEYE = 41;
  const REYE = 87;                        // eye centres (engine defaults)
  const CHARGE = 0.24;
  const FLASH = 0.10;
  const DARK = 0.22;
  const BOOT = 1.04;
  const PERIOD = CHARGE + FLASH + DARK + BOOT;   // ~1.6 s, one-shot

  const done = (now) => now.t >= PERIOD;

  /** [name, 0..1 fraction] of the beat we're in, measured from this run's start. */
  function beat(now) {
    const t = now.t;
    if (t < CHARGE) return ['charge', t / CHARGE];
    if (t < CHARGE + FLASH) return ['flash', (t - CHARGE) / FLASH];
    if (t < CHARGE + FLASH + DARK) return ['dark', (t - CHARGE - FLASH) / DARK];
    return ['boot', (t - CHARGE - FLASH - DARK) / BOOT];
  }

  /** Eye-height multiplier: tense -> collapsed at discharge -> stuttering back on reboot. */
  function eyeH(now) {
    const [name, f] = beat(now);
    if (name === 'charge') return 1.0 + 0.12 * smoothstep(f);        // tense, widening
    if (name === 'flash') return Math.max(0.05, 1.0 - smoothstep(Math.min(1.0, f / 0.6)));
    if (name === 'dark') return 0.05;                                 // blanked
    const boot = smoothstep(f);                                       // the steady recovery
    const flick = 0.5 + 0.5 * Math.abs(Math.sin(f * Math.PI * 6));    // strobe, frequent early
    return Math.max(0.05, boot * (1.0 - (1.0 - flick) * (1.0 - boot)));   // flickers early, settles to 1.0
  }

  function pose(now) {
    const [name] = beat(now);
    const amp = name === 'charge' || name === 'dark' ? 4.0 : name === 'boot' ? 2.0 : 0.0;
    const n = Math.trunc(now * 50);
    return [(rand(n) - 0.5) * amp, (rand(n, 1) - 0.5) * amp, eyeH(now)];
  }

  // --------------------------------------------------------------- draw helpers
  /** A jagged lightning bolt (x0,y0)->(x1,y1), jitter easing out near the target. */
  function bolt(d, x0, y0, x1, y1, seg, seed) {
    let px = x0;
    let py = y0;
    const pts = [px, py];
    for (let s = 1; s <= seg; s++) {
      const f = s / seg;
      px = x0 + (x1 - x0) * f + (rand(seed, s) - 0.5) * 9 * (1 - f);
      py = y0 + (y1 - y0) * f + (rand(seed, s, 1) - 0.5) * 9 * (1 - f);
      pts.push(px, py);
    }
    d.line(pts, { fill: 1 });
  }

  /** Interference snow -- n random lit pixels (PIL truncates point coords). */
  function snow(d, n, seed) {
    const pts = [];
    for (let k = 0; k < n; k++) pts.push(Math.trunc(rand(seed, k) * 127), Math.trunc(rand(seed, k, 1) * 63));
    if (pts.length) d.point(pts, { fill: 1 });
  }

  /** Concentric circle outlines (the EMP wavefront), drawn `thick` px wide. */
  function ring(d, r, thick) {
    for (let t = 0; t < thick; t++) {
      const rr = r - t;
      if (rr > 1) d.ellipse([CX - rr, CY - rr, CX + rr, CY + rr], { outline: 1 });
    }
  }

  // ------------------------------------------------------------------- beats
  /** Build-up: forking arcs whip between the eyes, sparks rush into the gap, a core ignites. */
  function charge(d, f, now) {
    const seed = Math.trunc(now * 30);
    for (let k = 0; k < 1 + Math.trunc(f * 4); k++) {               // arcs jumping eye-to-eye via centre
      bolt(d, LEYE, CY + (rand(seed, k) - 0.5) * 14, REYE, CY + (rand(seed, k, 9) - 0.5) * 14, 7, seed + k);
    }
    for (let k = 0; k < Math.trunc(f * 10); k++) {                  // sparks drawn inward to the gap
      const a = rand(seed, k, 3) * TAU;
      const r = 8 + (1 - f) * 24;
      d.line([CX + Math.cos(a) * r, CY + Math.sin(a) * r,
        CX + Math.cos(a) * (r - 4), CY + Math.sin(a) * (r - 4)], { fill: 1 });
    }
    if (f > 0.5) d.ellipse([CX - 3, CY - 3, CX + 3, CY + 3], { fill: 1 });   // a tight buzzing core forming
  }

  /** Dead panel: black screen, a shockwave ring racing off-frame, forked bolts, heavy snow. */
  function dark(d, f, now) {
    d.rectangle([0, 0, 127, 63], { fill: 0 });                      // erase the eyes -> dead screen
    const e = smoothstep(f);
    ring(d, Math.trunc(6 + e * 120), 3);                            // wavefront expanding off-frame
    ring(d, Math.trunc(6 + e * 72), 2);                             // a second, trailing front
    const seed = Math.trunc(now * 26);
    for (let k = 0; k < 3; k++) {                                   // bolts forking out of dead centre
      const a = rand(seed, k) * TAU;
      bolt(d, CX, CY, CX + Math.cos(a) * 60, CY + Math.sin(a) * 34, 6, seed + k);
    }
    snow(d, 70, seed);
  }

  /** Reboot: snow thins, scanlines roll, rows tear and arcs crackle over the returning eyes. */
  function boot(d, f, now) {
    const res = 1.0 - smoothstep(f);                                // how broken it still is
    const seed = Math.trunc(now * 24);
    if (f < 0.10 && rand(seed) < 0.6) d.rectangle([0, 0, 127, 63], { fill: 0 });   // black dropout frames early
    snow(d, Math.trunc(60 * res), seed);
    for (let y = pmod(Math.trunc(now * 90), 6); y < 64; y += 6) {   // rolling CRT scanlines, drifting up
      if (rand(seed, y) < 0.4 + 0.4 * res) d.line([0, y, 127, y], { fill: 0 });
    }
    for (let k = 0; k < Math.trunc(res * 4); k++) {                 // torn rows: a bright bar punched sideways
      const y = Math.trunc(rand(seed, k, 2) * 60);
      const h = 1 + Math.trunc(rand(seed, k, 5) * 3);
      d.rectangle([0, y, 127, y + h], { fill: 1 });
      d.rectangle([0, y + h, 127, y + h + 1], { fill: 0 });
    }
    for (let k = 0; k < Math.trunc(res * 3); k++) {                 // arcs still crackling over an eye
      const cx = rand(seed, k, 7) < 0.5 ? LEYE : REYE;
      bolt(d, cx, 18, cx + (rand(seed, k) - 0.5) * 20, 46, 4, seed + k);
    }
  }

  function overlay(d, W, H, now) {
    const [name, f] = beat(now);
    if (name === 'charge') charge(d, f, now);
    else if (name === 'flash') d.rectangle([0, 0, W - 1, H - 1], { fill: 1 });   // blinding discharge
    else if (name === 'dark') dark(d, f, now);
    else boot(d, f, now);
  }

  return LC.vibe('emp_pulse', { mood: 'alert', pose, overlay, expired: done, still: true });
});
