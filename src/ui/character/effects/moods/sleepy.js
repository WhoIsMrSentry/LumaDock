/*
 * moods/sleepy — Drowsy, fighting sleep: half-lidded squint, look-arounds, 50% naps with a growing 'z z Z'.
 * Ported from esplink-mcp-robot src/faces/moods/sleepy.py (onboard twin: moods/sleepy.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, roundedRect, smoothstep, mix } = LC.prim;

  // eye geometry mirrors the engine defaults (eye_w=36, gap=10, 128x64)
  const CXL = 41;
  const CXR = 87;
  const CY = 32;
  const EYE_W = 34;
  const SLEEP = 1.0;                      // lid height: asleep slit / half-lidded squint / startle-open
  const SQUINT = 11.0;
  const WAKE = 18.0;
  const LOOK = 5.0;                       // guaranteed look-around before each nap dice
  const CLOSE = 0.9;                      // nap beats: shut / hold+Z / startle / ease back
  const HOLD = 1.4;
  const SHUDDER = 0.35;
  const SETTLE = 0.9;
  const PERIOD = LOOK + CLOSE + HOLD + SHUDDER + SETTLE;   // 8.55 s
  const GLANCE = 2.2;                     // s between idle glance targets
  const ZF = [LC.font(10), LC.font(13), LC.font(17)];      // growing z z Z

  function gaze(now) {                    // idle-style glances, ~30% of them centred
    const tgt = (n) => (rand(n, 7) < 0.3 ? [0.0, 0.0] : [(rand(n) * 2 - 1) * 15, (rand(n, 1) * 2 - 1) * 6]);
    const g = now / GLANCE;
    const i = Math.trunc(g);
    const [x0, y0] = tgt(i);
    const [x1, y1] = tgt(i + 1);
    const e = smoothstep(Math.min(1.0, (g - i) / 0.35));   // quick dart in the first third, then hold
    return [mix(x0, x1, e), mix(y0, y1, e)];
  }

  function blink(now) {                   // a quick involuntary blink at the start of ~40% of glances
    const g = now / GLANCE;
    const f = g - Math.trunc(g);
    if (f > 0.18 || rand(Math.trunc(g), 3) > 0.4) return 0.0;
    return Math.sin((f / 0.18) * Math.PI);
  }

  // (visible height px, x, y, zzz 0..1 or null) for this instant -- the whole timeline in one place
  function state(now) {
    const ws = Math.floor(now / PERIOD) * PERIOD;   // this period's start (for the frozen anchor)
    let t = now - ws;
    const [lx, ly] = gaze(now);
    const bob = Math.sin(now * 1.7);                // gentle breathing
    if (t < LOOK || rand(Math.floor(now / PERIOD)) >= 0.5) return [mix(SQUINT, SLEEP, blink(now)), lx, ly + bob, null];
    const [ax, ay] = gaze(ws + LOOK);               // where it was looking when it nodded off -> frozen
    t -= LOOK;
    if (t < CLOSE) {                                // nod off in place: squint -> slit
      const e = smoothstep(t / CLOSE);
      return [mix(SQUINT, SLEEP, e), ax, ay + bob * (1 - e), null];
    }
    t -= CLOSE;
    if (t < HOLD) return [SLEEP, ax, ay, t / HOLD]; // asleep: dead-still slit + one growing 'z z Z'
    t -= HOLD;
    if (t < SHUDDER) {                              // shudder awake in place: slit -> open + jitter
      const f = t / SHUDDER;
      const tr = 1.0 - f;
      return [mix(SLEEP, WAKE, smoothstep(Math.min(1.0, f / 0.5))),
        ax + tr * 3.0 * Math.sin(now * 75), ay + tr * 1.5 * Math.sin(now * 90 + 1.0), null];
    }
    const e = smoothstep((t - SHUDDER) / SETTLE);   // settle: open -> squint, gaze + breath resume
    return [mix(WAKE, SQUINT, e), mix(ax, lx, e), mix(ay, ly + bob, e), null];
  }

  function eye(d, cx, cy, h) {            // a centred rounded slit `h` px tall
    roundedRect(d, cx - EYE_W / 2, cy - h / 2, EYE_W, h, (Math.min(EYE_W, h) * 12) / 36, 1);
  }

  function zs(d, p, ox) {                 // one growing 'z z Z' puffing up-right of the eyes
    ZF.forEach((f, i) => {
      const a = p * 3 - i;
      if (a >= 0) d.text([CXR + ox + 12 + i * 5, CY - 6 - i * 6 - Math.min(1.0, a) * 6], 'Z', { font: f, fill: LC.ACCENT });
    });
  }

  function decor(d, W, H, now, ox = 0, oy = 0) {
    const [vis, cx, cy, z] = state(now);
    eye(d, CXL + ox + cx, CY + oy + cy, vis);
    eye(d, CXR + ox + cx, CY + oy + cy, vis);
    if (z !== null) zs(d, z, cx);
  }

  return LC.mood('sleepy', { bare: true, still: true, decor });
});
