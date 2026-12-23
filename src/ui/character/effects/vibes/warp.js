/*
 * vibes/warp — Hyperspace -- the jump to lightspeed, the way the films do it.
 * Ported from esplink-mcp-robot src/faces/vibes/warp.py (onboard twin: vibes/warp.cpp).
 *
 *   cruise  -- a calm starfield drifting slowly outward from the vanishing point.
 *   stretch -- "punch it": every star stretches into a radial line (head = tail / (1 - s)).
 *   flash   -- the jump.
 *   hyper   -- hyperspace: streaks pour out of the centre and fly past, longer the closer they get.
 *   drop    -- the streaks snap back into stars with a smaller flash; we've arrived.
 * Stars only show on the dark panel -- they pass behind Pip's eyes (drawn lit over the frame = the
 * original's `frame | stars`); the flash inverts the whole frame.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pmod, frame } = LC.prim;

  const W_ = 128;
  const H_ = 64;
  const VX = 64.0;                        // vanishing point
  const VY = 32.0;
  const SEQ = [['cruise', 2.6], ['stretch', 0.9], ['flash', 0.14], ['hyper', 4.0], ['drop', 0.5], ['arrive', 1.4]];
  const PERIOD = SEQ.reduce((a, s) => a + s[1], 0);
  const N_STARS = 46;
  const N_DASH = 130;

  function newStar(rng, near = false) {
    const a = rng.uniform(0, 2 * Math.PI);
    const r = near ? rng.uniform(8, 26) : rng.uniform(4, 70);
    return [a, r, rng.random()];          // angle, screen radius, twinkle phase
  }

  function reset(S, now) {
    const rng = new LC.PyRandom(Math.trunc(now * 1000) & 0xFFFF);
    S.t0 = +now;
    S.last = +now;
    S.rng = rng;
    S.stars = [];
    for (let i = 0; i < N_STARS; i++) S.stars.push(newStar(rng));
    S.dash = [];
    for (let i = 0; i < N_DASH; i++) {     // even in angle and depth
      const a = (2 * Math.PI * (i + rng.random())) / N_DASH;
      const off = pmod(i * 0.618 + rng.random() * 0.2, 1.0);
      S.dash.push([a, off, rng.uniform(0.85, 1.15)]);
    }
    // the original's unseeded global random.random() (hyper fade-in) -> a per-play seeded stream
    S.jitter = LC.mulberry32((now.seed ^ 0x9e3779b9) >>> 0);
  }

  function phase(S, now) {
    let t = pmod(now - S.t0, PERIOD);
    for (const [name, dur] of SEQ) {
      if (t < dur) return [name, t / dur];
      t -= dur;
    }
    return ['arrive', 1.0];
  }

  const pt = (a, r) => [VX + r * Math.cos(a), VY + r * Math.sin(a) * 0.62];   // flatter: the wide panel

  /** A lit streak from (x0, y0) to (x1, y1); off to infinity -> clip the length like the original. */
  function line(d, dots, x0, y0, x1, y1) {
    const n = Math.trunc(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))) + 1;
    if (n > 400) {
      const k = 400 / n;
      x1 = x0 + (x1 - x0) * k;
      y1 = y0 + (y1 - y0) * k;
    }
    if (n === 1 && x0 === x1 && y0 === y1) { dots.push(x0, y0); return; }
    if (Math.max(x0, x1) < -2 || Math.min(x0, x1) > W_ + 1 || Math.max(y0, y1) < -2 || Math.min(y0, y1) > H_ + 1) return;
    d.line([[x0, y0], [x1, y1]], { fill: 1 });
  }

  /** Each star drifts out (cruise perspective); with `stretch` in (0, 1) it is drawn as a streak
   *  from its position to position / (1 - stretch). */
  function starfield(S, d, dots, dt, now, stretch) {
    const rng = S.rng;
    const stars = S.stars;
    for (let i = 0; i < stars.length; i++) {
      const st = stars[i];
      const [a, r, tw] = st;
      st[1] = r * Math.exp(0.09 * dt);     // slow outward drift
      const [x, y] = pt(a, st[1]);
      if (!(x > -2 && x < W_ + 2 && y > -2 && y < H_ + 2)) {
        stars[i] = newStar(rng, true);
        continue;
      }
      if (stretch > 0.01) {
        const [hx, hy] = pt(a, st[1] / Math.max(1e-3, 1 - stretch));
        line(d, dots, x, y, hx, hy);
      } else if (Math.sin(now * 3 + tw * 40) > -0.6 || st[1] > 30) {   // far, small stars twinkle
        line(d, dots, x, y, x, y);
      }
    }
  }

  /** Hyperspace: dashes born near the centre fly straight out; at depth z a dash sits at r = R0 / z
   *  and spans a fixed depth, so it lengthens as it nears -- the streaking tunnel. */
  function hyper(S, d, dots, now, amp) {
    for (const [a, off, rate] of S.dash) {
      const z = 1.0 - pmod(now * 1.1 * rate + off, 1.0);   // 1 far .. 0 here
      const z0 = Math.max(z, 0.02);
      const z1 = Math.max(z - 0.05, 0.012);
      const r0 = 4.0 / z0;
      const r1 = 4.0 / z1;
      if (r0 > 80 || r0 < 6) continue;
      const [x0, y0] = pt(a, r0);
      const [x1, y1] = pt(a, Math.min(r1, 160));
      if (amp >= 1.0 || S.jitter() < amp) line(d, dots, x0, y0, x1, y1);
    }
  }

  function overlay(d, W, H, now) {
    const S = now.store;
    if (S.t0 == null || now < S.last || now - S.last > 0.5) reset(S, now);
    const dt = Math.min(0.1, now - S.last);
    S.last = +now;
    const [name, u] = phase(S, now);
    const dots = [];
    if (name === 'cruise' || name === 'arrive') starfield(S, d, dots, dt, now, 0.0);
    else if (name === 'stretch') starfield(S, d, dots, dt, now, 0.97 * u ** 2.2);   // slow to start, then they shoot out
    else if (name === 'hyper') hyper(S, d, dots, now, Math.min(1.0, u / 0.12));
    else if (name === 'drop') starfield(S, d, dots, dt, now, 0.97 * (1 - u) ** 1.6);   // the streaks snap back
    if (dots.length) d.point(dots, { fill: 1 });
    const img = frame(d);
    if (!img) return;
    if (name === 'flash' || (name === 'drop' && u < 0.16)) img.paste(img.invert(), [0, 0]);
  }

  const FACE = { cruise: 'neutral', stretch: 'awe', flash: 'awe', hyper: 'happy', drop: 'happy', arrive: 'neutral' };

  /** A slow gaze over the stars at cruise, a blink at the flash, a faint judder in hyperspace. */
  function pose(now) {
    const S = now.store;
    if (S.t0 == null) return [0.0, 0.0, 1.0];
    const [name] = phase(S, now);
    if (name === 'cruise' || name === 'arrive') return [5 * Math.sin(now * 0.6), -1.5, 1.0];
    if (name === 'flash') return [0.0, 0.0, 0.2];
    if (name === 'hyper') return [0.4 * Math.sin(now * 37), 0.3 * Math.sin(now * 29), 1.0];
    return [0.0, 0.0, 1.0];
  }

  function mood(face) {   // the face follows the phase (read off this play's state)
    const S = face && face._actPlay ? face._actPlay.store : null;
    return S && S.t0 != null ? FACE[phase(S, S.last)[0]] : 'neutral';
  }

  return LC.vibe('warp', { mood, pose, overlay });
});
