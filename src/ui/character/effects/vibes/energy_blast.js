/*
 * vibes/energy_blast — Energy blast -- an anime power-up.
 * Ported from esplink-mcp-robot src/faces/vibes/energy_blast.py (onboard twin: vibes/energy_blast.cpp).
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

  // The eyes pour their light into a glowing orb swelling in the gap between them; streams of energy
  // spiral in and accelerate, arcs crackle over its surface, then at full charge a ring slams inward,
  // the frame trembles -- and it BOOMS: white flash, fireball, starburst and shockwave bands, fading
  // as the eyes ease back. Plays ONCE (~7.4 s). Four eased beats: charge, vibrate, boom, cool.

  const CX = 64;
  const CY = 32;                          // orb sits in the gap between the eyes
  const LEYE = 41;
  const REYE = 87;                        // eye centres (engine defaults)
  const CHARGE = 3.8;
  const VIB = 0.9;
  const BOOM = 1.3;
  const COOL = 1.4;
  const PERIOD = CHARGE + VIB + BOOM + COOL;   // ~7.4 s, one-shot
  const ORB_MAX = 13;

  const done = (now) => now.t >= PERIOD;

  /** [name, 0..1 fraction] of the beat we're in, measured from this run's start. */
  function beat(now) {
    const t = now.t;
    if (t < CHARGE) return ['charge', t / CHARGE];
    if (t < CHARGE + VIB) return ['vib', (t - CHARGE) / VIB];
    if (t < CHARGE + VIB + BOOM) return ['boom', (t - CHARGE - VIB) / BOOM];
    return ['cool', (t - CHARGE - VIB - BOOM) / COOL];
  }

  /** A squashed (perspective) circle. */
  function ell(d, cx, cy, r, kw) {
    d.ellipse([cx - r, cy - r * 0.85, cx + r, cy + r * 0.85], kw);
  }

  function shake(now, amp) {
    const n = Math.trunc(now * 40);
    return [(rand(n) - 0.5) * amp, (rand(n, 1) - 0.5) * amp];
  }

  /** Eye openness this frame: 1 = normal, 0 = fully poured into the orb (eased, never popping). */
  function eyeOpen(now) {
    const [name, f] = beat(now);
    if (name === 'charge') return 1.0 - smoothstep(f);
    if (name === 'cool') return smoothstep(f);
    return 0.0;                                   // vib + boom: eyes are gone, the orb owns the face
  }

  function pose(now) {
    const [name] = beat(now);
    const [jx, jy] = name === 'vib' ? shake(now, 5) : [0.0, 0.0];
    return [jx, jy, Math.max(0.05, eyeOpen(now))];   // locked on the orb, trembling at the peak
  }

  /** Erase the eyes' outer wings as they pour in -- height (pose) AND width (here) collapse. */
  function carveEyes(d, now) {
    const keep = 18.0 * eyeOpen(now);             // visible half-width per eye -> 0 at full charge
    for (const cx of [LEYE, REYE]) {              // +/-22 margin covers the eyes even while they shake
      d.rectangle([cx - 22, 12, cx - keep, 52], { fill: 0 });
      d.rectangle([cx + keep, 12, cx + 22, 52], { fill: 0 });
    }
  }

  /** A jagged lightning bolt from (x0,y0) to (x1,y1), jitter easing out near the target. */
  function bolt(d, x0, y0, x1, y1, seg, seed) {
    const pts = [x0, y0];
    for (let s = 1; s <= seg; s++) {
      const f = s / seg;
      pts.push(x0 + (x1 - x0) * f + (rand(seed, s) - 0.5) * 7 * (1 - f),
        y0 + (y1 - y0) * f + (rand(seed, s, 1) - 0.5) * 7 * (1 - f));
    }
    d.line(pts, { fill: 1 });
  }

  /** The build: a swelling, flickering orb fed by accelerating spiral streams + surface arcs. */
  function charge(d, cf, now, cx, cy) {
    const ease = smoothstep(cf);
    const orb = 2 + ease * ORB_MAX + Math.sin(now * 9) * 1.2 * cf;   // swelling core, flickering
    const seed = Math.trunc(now * 18);

    const streams = Math.trunc(8 + cf * 22);                        // denser inflow as it builds
    for (let i = 0; i < streams; i++) {
      const life = pmod(now * (0.6 + cf * 1.3) + (i / streams) * 1.9, 1.0);
      const r = orb + (1.0 - life) ** 1.6 * (52 - orb);              // ease-in -> particle accelerates inward
      const a = i * (TAU / streams) + life * (2.0 + cf * 3.5) + now * (0.5 + cf);
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r * 0.85;
      d.line([cx + Math.cos(a + 0.16) * (r + 3),                     // short trailing tail -> motion
        cy + Math.sin(a + 0.16) * (r + 3) * 0.85, x, y], { fill: 1 });
    }

    if (cf > 0.12) {                                                 // crackling feed drawn from each eye
      bolt(d, LEYE, CY, cx - orb, cy, 5, seed);
      bolt(d, REYE, CY, cx + orb, cy, 5, seed + 7);
    }
    for (let k = 0; k < Math.trunc(cf * 5); k++) {                  // arcs crackling over the orb surface
      const a = rand(seed, k) * TAU;
      bolt(d, cx + Math.cos(a) * orb, cy + Math.sin(a) * orb * 0.85,
        cx + Math.cos(a + 1.5) * (orb + 5), cy + Math.sin(a + 1.5) * (orb + 5) * 0.85, 3, k + seed);
    }

    ell(d, cx, cy, orb, { fill: 1 });                               // the orb
    for (let k = 0; k < 1 + Math.trunc(cf * 2); k++) {              // radiating aura rings, pulsing outward
      const rr = orb + 4 + k * 4 + (Math.sin(now * 6 - k) * 0.5 + 0.5) * 4;
      ell(d, cx, cy, rr, { outline: 1 });
    }
  }

  /** Peak charge: full orb shaking, with a ring slamming inward -- the anticipation before the boom. */
  function vib(d, vf, now) {
    const [jx, jy] = shake(now, 5);
    charge(d, 1.0, now, CX + jx, CY + jy);
    const rr = (1.0 - vf) * 42 + ORB_MAX;                           // implosion ring collapsing onto the orb
    ell(d, CX + jx, CY + jy, rr, { outline: 1 });
  }

  function boom(d, bf) {
    if (bf < 0.09) {                                                // blinding flash
      d.rectangle([0, 0, 127, 63], { fill: 1 });
      return;
    }
    const e = 1.0 - (1.0 - bf) ** 2;                                // ease-out: a hard snap that decelerates
    const cx = CX;
    const cy = CY;

    const core = Math.max(0.0, (0.30 - bf) / 0.30) * 26;            // a fireball that blooms then collapses
    if (core > 1) ell(d, cx, cy, core, { fill: 1 });

    for (let k = 0; k < 2; k++) {                                   // thick shockwave bands (annulus = solid ring)
      const ro = e * 130 - k * 18;
      if (ro > 6) {
        ell(d, cx, cy, ro, { fill: 1 });
        ell(d, cx, cy, ro - (6 - k * 2), { fill: 0 });
      }
    }

    const n = 12;
    const hub = 7.0;                                                // bold solid starburst spikes off a hub
    const hw = (TAU / n) * 0.5;
    for (let i = 0; i < n; i++) {
      const a = i * (TAU / n);
      const tip = e * 82 * (i % 2 === 0 ? 1.0 : 0.62);
      d.polygon([[cx + Math.cos(a - hw) * hub, cy + Math.sin(a - hw) * hub * 0.85],
        [cx + Math.cos(a) * tip, cy + Math.sin(a) * tip * 0.85],
        [cx + Math.cos(a + hw) * hub, cy + Math.sin(a + hw) * hub * 0.85]], { fill: 1 });
    }
    const hubr = hub * Math.max(0.0, 1.0 - bf * 1.4);              // bright core hub, fading out
    if (hubr > 1) ell(d, cx, cy, hubr, { fill: 1 });

    for (let i = 0; i < 18; i++) {                                  // flung sparks, short outward trails
      const a = rand(i) * TAU;
      const rr = e * 74 * (0.55 + rand(i, 1) * 0.45);
      if (rr > 8) {
        d.line([cx + Math.cos(a) * (rr - 6), cy + Math.sin(a) * (rr - 6) * 0.85,
          cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.85], { fill: 1 });
      }
    }
  }

  function cool(d, kf, now) {
    const fade = 1 - kf;
    const rr = 12 + kf * 22;
    if (rand(Math.trunc(now * 10)) < fade) ell(d, CX, CY, rr, { outline: 1 });   // dissipating ring, flickering out
    const pts = [];
    for (let i = 0; i < 8; i++) {                                   // last embers drifting off
      if (rand(i, Math.trunc(now * 6)) < fade * 0.6) {
        const a = i * 0.785;
        const r2 = 14 + kf * 30;
        pts.push(Math.trunc(CX + Math.cos(a) * r2), Math.trunc(CY + Math.sin(a) * r2 * 0.85));   // PIL truncates
      }
    }
    if (pts.length) d.point(pts, { fill: 1 });
  }

  function overlay(d, W, H, now) {
    const [name, f] = beat(now);
    carveEyes(d, now);                                              // clear the eyes' footprint first
    if (name === 'charge') charge(d, f, now, CX, CY);
    else if (name === 'vib') vib(d, f, now);
    else if (name === 'boom') boom(d, f);
    else cool(d, f, now);
  }

  return LC.vibe('energy_blast', { mood: 'focused', pose, overlay, expired: done, still: true });
});
