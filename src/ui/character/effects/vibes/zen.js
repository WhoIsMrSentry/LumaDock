/*
 * vibes/zen — Eyes softly shut + cherry blossoms on a living breeze -- in flow.
 * Ported from esplink-mcp-robot src/faces/vibes/zen.py (onboard twin: vibes/zen.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand } = LC.prim;

  // notched sakura petal: pointed stem, V-notch at the tip
  const SHAPE = [[0.0, 1.05], [-0.5, 0.4], [-0.68, -0.3], [-0.5, -0.82], [-0.22, -0.98],
    [0.0, -0.46], [0.22, -0.98], [0.5, -0.82], [0.68, -0.3], [0.5, 0.4]];
  const G0 = 6.5;                                                    // steady breeze (px/s), always rightward
  const WIND = [[1.8, 0.10, 0.0], [0.9, 0.29, 1.7], [0.5, 0.73, 4.2]];   // gusts (amp px/s, omega, phase); sum 3.2 < G0

  function pose(now) {
    return [0.0, 0.0, 0.12];          // gaze centred, eyes a soft shut line -- the blossoms do the rest
  }

  function push(t0, t1) {             // px the breeze carries a leaf between two times
    let s = G0 * (t1 - t0);
    for (const [a, w, p] of WIND) s += (a * (Math.cos(w * t0 + p) - Math.cos(w * t1 + p))) / w;
    return s;
  }

  // each leaf falls at its own terminal speed and is carried right by the wind: light ones hang and
  // blow clear across (off the right edge), heavy ones drop to the floor. The breeze always blows --
  // swelling gusts, soft lulls, never stalling -- so the leaves stream, never a waterfall.
  function overlay(d, W, H, now, ox = 0, oy = 0) {
    now = +now;
    let windv = G0;                                                  // live wind -> wider flutter in gusts
    for (const [a, w, p] of WIND) windv += a * Math.sin(w * now + p);
    for (let i = 0; i < 9; i++) {                                    // spawn slots; ~3-5 on screen at once
      const T = 14.0 + (i % 4) * 2.0;                                // this slot's spawn cycle (14..20s)
      const u = now / T + i * 0.41;
      const cyc = Math.trunc(u);
      const el = (u - cyc) * T;                                      // seconds since this leaf spawned
      const r = (n) => rand(i * 9 + cyc * 131 + n * 7.1);            // re-rolled each spawn (shared hash)
      const m = r(0);                                                // weight: 0 light .. 1 heavy
      const vfall = 6.0 + m * 10.0;                                  // terminal fall (px/s): light hangs, heavy drops
      const sail = 0.5 + (1 - m) * 1.7 + r(1) * 0.7;                 // wind catch: light catches more + its own "sail"
      const lag = m * 0.6 + r(2) * 0.6;                              // heavy lags the gust
      const fph = el * (2.0 + (1 - m) * 3.0) + r(3) * 6;             // falling-leaf flutter phase (light = faster)
      const x = -10 + r(4) * W * 0.35 + sail * push(now - lag - el, now - lag)
        + Math.sin(fph) * (1.8 + (1 - m) * 3.2) * (0.6 + windv * 0.07);   // spawn-left + wind drift + flutter sway
      const y = -7 + r(5) * 5 + vfall * el + Math.sin(fph * 0.5) * 1.6 * (1 - m);   // fall + a faint flutter bob
      if (x > W + 9 || y > H + 9) continue;                          // off the right or the floor -> gone till respawn
      const ang = el * (0.5 + (1 - m) * 1.3) * (r(6) > 0.5 ? 1 : -1) + Math.cos(fph) * 0.6 + r(7) * 6;   // tumble + rock
      const fore = 0.4 + 0.6 * Math.abs(Math.cos(el * (0.7 + (1 - m)) + r(8) * 6));   // pinch thin edge-on -> a 3D flash
      const wid = (2.4 + r(1) * 1.8) * fore;                         // size + aspect + comma bow
      const lng = 3.0 + r(2) * 3.0;
      const bend = (r(6) - 0.5) * 0.9;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const pts = SHAPE.map(([px, py]) => {
        const bx = (px + bend * py * py) * wid;                      // bow into a comma, then stretch to size/aspect
        const by = py * lng;
        return [x + bx * ca - by * sa, y + bx * sa + by * ca];
      });
      d.polygon(pts, { fill: 1 });
    }
  }

  return LC.vibe('zen', { mood: 'neutral', pose, overlay, still: true });
});
