/*
 * actions/thinking — Thinking: formulas drift up past Pip's face while the squinting eyes gaze up and read the one rising through the middle.
 * Ported from esplink-mcp-robot src/faces/actions/thinking.py (onboard twin: actions/thinking.cpp).
 *
 * Their tempo wanders between calm and busy, and every ~6.5 s Pip draws a beat from a weighted deck
 * (hmm / read / scribble / merge / lost / racing / eureka). Where a formula passes over an eye it
 * flips to ink (XOR), so it never vanishes into the white. '^' raises the next char.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, frame } = LC.prim;
  const { sparkle } = LC.painters;
  const TAU = LC.TAU;

  const FORMULAS = ['E=mc^2', 'F=ma', 'v=d/t', 'i^2=-1', 'dx/dt', 'O(n^2)', 'y=mx+b', 'pV=nRT',
    "f'(x)", 'n!', 'x=-b/2a', 'e^ix', 'a^2+b^2'];
  const N = 3;                       // formulas on screen
  const RISE = 4.5;                  // s each takes to cross from bottom to top
  const LANES = [6, 46, 86];         // left x of each lane (jittered per pass)
  const SQUINT = 0.55;               // eye height while reading
  const FOCUS = 0.1;                 // extra narrowing as a formula crosses the middle

  const BEAT = 6.5;                  // s per beat window
  const DECK = [['hmm', 3], ['read', 3], ['scribble', 2], ['merge', 2], ['lost', 2], ['racing', 1], ['eureka', 1]];
  const DECK_SUM = DECK.reduce((a, e) => a + e[1], 0);
  const DUR = { hmm: 1.6, read: 2.6, scribble: 3.0, merge: 3.0, lost: 3.0, racing: 1.8, eureka: 2.6 };
  const TEMPO = { lost: 0.15, racing: 2.6 };   // formula speed during these beats
  const RAMP = 0.3;                  // s a beat takes to ease in / out
  const GLANCES = ['look_up', 'blink_up', 'double_blink'];   // native gestures sprinkled between beats

  const F = LC.font(10);
  const SUP = LC.font(8);

  // -- the beat deck ---------------------------------------------------------------------------------
  const clock = (now) => [now.t, now.seed || 0];

  /** Window k's beat: a weighted draw from the deck, and where in the window it starts. */
  function drawBeat(k, seed) {
    const pick = rand(seed, k, 9) * DECK_SUM;
    let total = 0;
    let name = DECK[DECK.length - 1][0];
    for (const [n, w] of DECK) {
      total += w;
      if (pick < total) { name = n; break; }
    }
    return [name, 0.8 + rand(seed, k, 8) * (BEAT - DUR[name] - 1.3)];
  }

  /** [beat name, progress -- 0..1 while it runs, its envelope 0..1, window k, seed]. */
  function beat(now) {
    const [t, seed] = clock(now);
    const k = Math.floor(t / BEAT);
    const u = pmod(t, BEAT);
    const [name, at] = drawBeat(k, seed);
    const p = (u - at) / DUR[name];
    const r = RAMP / DUR[name];
    const env = p >= 0 && p <= 1 ? smoothstep(p / r) * smoothstep((1 - p) / r) : 0.0;
    return [name, p, env, k, seed];
  }

  /** The closed-form tempo offset of every finished window before k (cached per play: was O(k)). */
  function finished(now, seed, k) {
    let c = now.store.lanes;
    if (!c || c.seed !== seed || c.upto > k) c = now.store.lanes = { seed, upto: 0, sum: 0 };
    while (c.upto < k) {
      const [name] = drawBeat(c.upto, seed);
      c.sum += ((TEMPO[name] == null ? 1 : TEMPO[name]) - 1) * (DUR[name] - RAMP);
      c.upto += 1;
    }
    return c.sum;
  }

  /** The formulas' own clock: a gentle tempo drift, slowed or sped through lost / racing beats. */
  function laneTime(now) {
    const [t, seed] = clock(now);
    let tau = t + (0.3 * (1 - Math.cos(0.21 * t))) / 0.21;   // speed 1 + 0.3 sin(0.21 t), integrated
    const k = Math.floor(t / BEAT);
    const u = pmod(t, BEAT);
    tau += finished(now, seed, k);                         // finished windows: closed form
    const [name, at] = drawBeat(k, seed);
    if (name in TEMPO && u > at) {                         // this window: integrate the envelope
      const span = Math.min(u, at + DUR[name]) - at;
      const steps = Math.max(1, Math.trunc(span / 0.02));
      const r = RAMP / DUR[name];
      for (let s = 0; s < steps; s++) {
        const p = ((s + 0.5) * span) / steps / DUR[name];
        tau += ((TEMPO[name] - 1) * smoothstep(p / r) * smoothstep((1 - p) / r) * span) / steps;
      }
    }
    return tau;
  }

  // -- formulas --------------------------------------------------------------------------------------
  /** Lane i right now -> [text, x, y]: rises from below the screen to off the top. */
  function pass(i, now) {
    const [, seed] = clock(now);
    const v = laneTime(now) / RISE + i / N;               // staggered so one is always mid-rise
    const k = Math.floor(v);
    const u = pmod(v, 1.0);
    const text = rand(seed, i, k) < 0.1 ? '?' : FORMULAS[Math.trunc(rand(seed, i, k, 2) * FORMULAS.length)];
    const x = LANES[i] + rand(seed, i, k, 1) * 12 + Math.sin(u * 5 + i * 2) * 3;   // a gentle sway as it floats
    return [text, x, 72 - u * 84];
  }

  function width(d, text) {
    let w = 0;
    for (let k = 0; k < text.length; k++) {
      if (text[k] !== '^') w += d.textlength(text[k], { font: k && text[k - 1] === '^' ? SUP : F });
    }
    return w;
  }

  /** Draw a short formula; '^' raises the next char as a smaller superscript. */
  function formula(d, x, y, text) {
    let sup = false;
    for (const ch of text) {
      if (ch === '^') { sup = true; continue; }
      const font = sup ? SUP : F;
      d.text([x, sup ? y - 4 : y], ch, { font, fill: 1 });
      x += d.textlength(ch, { font });
      sup = false;
    }
  }

  /** The first part of `text` typed so far (q 0..1). */
  function typed(text, q) {
    return text.slice(0, Math.max(1, Math.ceil(text.length * Math.min(1.0, q))));
  }

  function pickF(seed, k, salt) {
    return FORMULAS[Math.trunc(rand(seed, k, salt) * FORMULAS.length)];
  }

  /** Dots flying out from (cx, cy) as q goes 0 -> 1. */
  function burst(d, cx, cy, q, n = 10) {
    for (let i = 0; i < n; i++) {
      const a = (i * TAU) / n + 0.3;
      const r = 3 + 26 * q;
      const x = cx + r * Math.cos(a);
      const y = cy + r * 0.6 * Math.sin(a);
      d.rectangle([x, y, x + 1, y + 1], { fill: 1 });
    }
  }

  /** Whatever this beat draws on top of the rising formulas. */
  function props(d, name, p, k, seed) {
    if (!(p >= 0 && p <= 1)) return;
    const a = pickF(seed, k, 3);
    if (name === 'read' || name === 'scribble' || name === 'eureka') {
      const w = width(d, a);
      const x = 64 - w / 2;
      let y = 26;
      if (name === 'read') y -= 50 * smoothstep((p - 0.8) / 0.2);                 // done: it floats off upward
      if (name === 'scribble') y += 60 * Math.max(0.0, (p - 0.7) / 0.3) ** 2;    // rejected: it drops away
      if (name === 'eureka' && p > 0.72) {                                       // it bursts into dots
        burst(d, 64, y + 6, (p - 0.72) / 0.28);
        return;
      }
      formula(d, x, y, typed(a, p / 0.25));
      if (name === 'scribble' && p > 0.35) {                                     // struck through
        d.line([x - 2, y + 6, x - 2 + (w + 4) * smoothstep((p - 0.35) / 0.2), y + 4], { fill: 1, width: 2 });
      }
      if (name === 'eureka' && p > 0.33) sparkle(d, x + w + 4, y, 2 + 3 * smoothstep((p - 0.33) / 0.12));   // the idea sparkles
    } else if (name === 'merge') {
      const b = pickF(seed, k, 4);
      if (p < 0.45) {                                                            // slide in from both edges
        const q = smoothstep(p / 0.45);
        formula(d, -40 + (64 - width(d, a) - 2 + 40) * q, 26, a);
        formula(d, 128 - (128 - 66) * q, 26, b);
      } else if (p < 0.55) {
        burst(d, 64, 31, (p - 0.45) / 0.1, 8);
      } else {                                                                   // fused: a new formula, or a "?"
        const c = rand(seed, k, 5) < 0.35 ? '?' : pickF(seed, k, 6);
        formula(d, 64 - width(d, c) / 2, 26 - 50 * smoothstep((p - 0.85) / 0.15), c);
      }
    }
  }

  // -- the eyes --------------------------------------------------------------------------------------
  /** 0..1 lid dip: `n` quick blinks spread through [lo, hi] of a beat. */
  function blinks(p, lo, hi, n = 1) {
    return lo <= p && p <= hi ? Math.abs(Math.sin((Math.PI * n * (p - lo)) / (hi - lo))) : 0.0;
  }

  /** Read the middle formula; each beat steers the gaze and the squint. */
  function pose(now) {
    const [t] = clock(now);
    let best = null;
    for (let i = 0; i < N; i++) {
      const q = pass(i, now);
      if (best === null || Math.abs(q[2] - 24) < Math.abs(best[2] - 24)) best = q;
    }
    const [, x, y] = best;
    let gx = (x + 12 - 64) * 0.18;
    let gy = -6 + Math.sin(t * 0.4) * 1.5;
    let h = SQUINT - FOCUS * Math.max(0.0, 1 - Math.abs(y - 24) / 20);   // narrows a touch on the middle formula
    const [name, p, e, k, seed] = beat(now);
    const side = rand(seed, k, 6) < 0.5 ? -1 : 1;
    const to = (a, b) => a + (b - a) * e;                  // blend toward the beat's target
    if (name === 'hmm') {
      [gx, gy, h] = [to(gx, side * 12), gy - 3 * e, to(h, 0.3)];
      const w = ((p - 0.85) * DUR[name]) / 0.6;            // the "oh": eyes ease open as it clicks
      h += w > 0 && w < 1 ? 0.3 * Math.sin(Math.PI * w) : 0.0;
    } else if (name === 'read') {
      [gx, gy, h] = [to(gx, 0), to(gy, -2), to(h, 0.4)];
    } else if (name === 'scribble') {
      [gx, gy, h] = [to(gx, 0), to(gy, -2), to(h, p > 0.35 && p < 0.6 ? 0.35 : 0.5)];
      h *= 1 - 0.9 * blinks(p, 0.6, 0.78, 2);              // the skeptical double blink
    } else if (name === 'merge') {
      const sweep = p < 0.45 ? 9 * Math.sin(p * Math.PI * 3) : 0.0;   // flick between the incoming pair
      [gx, gy, h] = [to(gx, sweep), to(gy, -2), to(h, p > 0.45 && p < 0.7 ? 0.8 : 0.5)];
    } else if (name === 'lost') {
      [gx, gy, h] = [to(gx, side * 14), to(gy, -8), to(h, 0.6)];
      h *= 1 - 0.92 * blinks(p, 0.45, 0.8);                // one long slow blink
    } else if (name === 'racing') {
      [gx, h] = [to(gx, 10 * (Math.sin(t * TAU * 2.5) > 0 ? 1 : -1)), to(h, 0.5)];
    } else if (name === 'eureka') {
      const wide = smoothstep((p - 0.33) / 0.1) * (1 - smoothstep((p - 0.8) / 0.15));
      [gx, gy, h] = [to(gx, 0), to(gy, -2) - 4 * wide, h + (1.0 - h) * wide];
    }
    return [gx, gy, h];
  }

  /** Now and then, between beats, one of the engine's own glances or blinks. */
  function glance(now) {
    const [t, seed] = clock(now);
    const p = beat(now)[1];
    const slot = Math.trunc(t / 2.4);
    if ((p >= 0 && p <= 1.4) || rand(seed, slot, 11) > 0.35) return null;
    return GLANCES[Math.trunc(rand(seed, slot, 12) * GLANCES.length)];
  }

  function overlay(d, W, H, now) {
    const img = frame(d);
    if (!img) return;
    const ink = LC.newImage('1', [W, H], 0);
    const pen = ink.draw;
    const [name, p, , k, seed] = beat(now);
    const spotlight = ['read', 'scribble', 'merge', 'eureka'].includes(name) && p >= 0 && p <= 1;
    for (let i = 0; i < N; i++) {
      const [text, x, y] = pass(i, now);
      if (!(spotlight && y > 8 && y < 44)) formula(pen, x, y, text);   // make room for the beat's own formula
    }
    props(pen, name, p, k, seed);
    img.paste(LC.chops.logical_xor(img, ink), [0, 0]);     // over an eye the formula turns to ink
  }

  return LC.action('thinking', { mood: 'neutral', pose, overlay, tic: [glance, 2.4] });
});
