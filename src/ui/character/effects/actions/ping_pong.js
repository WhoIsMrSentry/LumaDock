/*
 * actions/ping_pong — Ping/pong as a sonar exchange -- a request/response round-trip, not a bouncing ball.
 * Ported from esplink-mcp-robot src/faces/actions/ping_pong.py (onboard twin: actions/ping_pong.cpp).
 *
 * The original's background measurement thread (bind(ping_fn), sampled every _PERIOD) becomes the
 * `ping` data provider: LC.provider(now, 'ping', default)() -> round-trip ms | null, sampled on the
 * same period. null (or a throw) -> the plain "PONG" label, exactly like the original's unbound state.
 * The default is a deterministic synthetic ~20-60 ms jitter derived from rand().
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound } = LC.prim;

  const FONT = LC.font(10);

  // timeline (s): a pulse expands (OUT), then a quiet beat (HOLD); ping segment, then pong segment
  const OUT = 1.3;
  const HOLD = 0.6;
  const SEG = OUT + HOLD;
  const CYCLE = 2 * SEG;

  const MAXR = 150;              // wavefront sweeps past the far corner (diagonal ~143px)
  const HMULT = 0.6;             // squash the borrowed eyes shorter still -> room for the labels

  // -- real latency, measured off the live link (the `ping` provider) --
  const PERIOD = 1.0;            // s between round-trip measurements

  /** Synthetic demo link: a steady ~20-60 ms round-trip, jittering per measurement (deterministic). */
  function demoPing(now) {
    const k = Math.floor(now / PERIOD);
    return 20 + 25 * rand(k, 11) + 15 * rand(k, 12, 3);
  }

  /** Take a measurement if one is due (mirrors the original's non-blocking background round-trip). */
  function maybeMeasure(now) {
    const st = now.store;
    if (st.at === undefined) { st.at = -Infinity; st.ms = null; }
    if (now - st.at < PERIOD) return;
    st.at = +now;
    try {
      const src = LC.provider(now, 'ping', () => demoPing(now));
      const rtt = src ? src() : null;
      st.ms = rtt == null || !Number.isFinite(+rtt) ? null : Math.max(0, pyRound(+rtt));
    } catch (e) {
      st.ms = null;              // link hiccup -> drop the number, fall back to plain
    }
  }

  function pongLabel(now) {
    const ms = now.store.ms;
    return ms == null ? 'PONG' : `PONG - ${ms}ms`;
  }

  /** A slow sonar pulse from a corner: two close wavefronts trailed by one distant ring. */
  function sonar(d, cx, cy, a0, a1, prog) {
    const lead = smoothstep(prog) * MAXR;
    for (const [off, w] of [[0, 2], [11, 2], [50, 1]]) {   // two close waves + one distant
      const r = lead - off;
      if (r > 2) d.arc([cx - r, cy - r, cx + r, cy + r], a0, a1, { fill: 1, width: w });
    }
  }

  /** A pulsing blip -- the node at the far corner being pinged. */
  function contact(d, x, y, now) {
    const s = 1.5 + (Math.sin(now * 6) * 0.5 + 0.5) * 2;
    d.ellipse([x - s, y - s, x + s, y + s], { fill: 1 });
  }

  /** Small eyes, glancing toward the transmitting corner -- up-left on ping, down-right on pong. */
  function pose(now) {
    return pmod(+now, CYCLE) < SEG ? [-6.0, -4.0, HMULT] : [6.0, 4.0, HMULT];
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    maybeMeasure(now);
    const t = pmod(+now, CYCLE);
    if (t < SEG) {                                         // PING segment: top-left -> top-right
      d.text([W - d.textlength('PING', { font: FONT }) - 9, 2], 'PING', { font: FONT, fill: 1 });
      contact(d, W - 4, 6, now);
      if (t < OUT) sonar(d, 0, 0, 0, 90, t / OUT);
    } else {                                               // PONG segment: bottom-right -> bottom-left
      d.text([9, H - 12], pongLabel(now), { font: FONT, fill: 1 });
      contact(d, 4, H - 7, now);
      const local = t - SEG;
      if (local < OUT) sonar(d, W - 1, H - 1, 180, 270, local / OUT);
    }
  }

  return LC.action('ping_pong', { mood: 'scared', pose, overlay });   // 'scared' = small, plain eyes
});
