/*
 * actions/scanning — Scanning -- a fast, twitchy scanner: eyes narrowed to a slit tick along a line in quick discrete steps (each one snaps a hair past and settles), blip at its edge, hop to the next line and tick on.
 * Ported from esplink-mcp-robot src/faces/actions/scanning.py (onboard twin: actions/scanning.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound } = LC.prim;

  const X = 15.0;                                   // gaze reach, px
  const Y = 7.0;
  const PASS = 8.0;                                 // s per pass slot
  const REST = 0.8;                                 // s it keeps for the closing rest at least
  const PAN = 0.7;                                  // s per line
  const TICK = 0.12;                                // s per scanner step
  const HOP = 0.2;                                  // s settling at a line's start
  const EDGE = 0.15;                                // s blipping at its end
  const KICK = 0.04;                                // s a step/hop overshoots for
  const OVER = 0.3;                                 // fraction of it overshot
  const EVENTS = {                                  // s each one costs (budget), in the original's order
    error: 1.2, rescan: 0.5, spot: 0.5, lock: 0.8, startle: 0.55, glance: 0.7, ping: 0.4,
  };
  const EVENT_NAMES = Object.keys(EVENTS);
  const LOOK = {                                    // eye height per beat
    pan: 0.6, hop: 0.8, edge: 0.8, rescan: 0.5, spot: 1.15, startle: 1.25, glance: 1.0, rest: 1.0,
  };

  /** The pass's pan lines [[from, to]]. */
  function route(p) {
    const rows = [-Y, 0.0, Y];
    const style = Math.trunc(rand(p, 0) * 4);
    let lines;
    if (style === 1) {                              // serpentine
      lines = rows.map((y, r) => (r % 2 ? [[X, y], [-X, y]] : [[-X, y], [X, y]]));
    } else if (style === 2) {                       // columns, top to bottom
      lines = [-X, 0.0, X].map((x) => [[x, -Y], [x, Y]]);
    } else if (style === 3) {                       // ring round the edge
      const c = [[-X, -Y], [X, -Y], [X, Y], [-X, Y]];
      lines = c.map((a, i) => [a, c[(i + 1) % c.length]]);
    } else {                                        // raster
      lines = rows.map((y) => [[-X, y], [X, y]]);
    }
    if (rand(p, 7) < 0.5) {                         // sometimes run it mirrored
      lines = lines.map(([a, b]) => [[-a[0], a[1]], [-b[0], b[1]]]);
    }
    return lines;
  }

  function lerp(a, b, f) {
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }

  /** [[start s, kind, from, to, dur s]] for pass p, ending on a rest that fills the slot. */
  const plan = LC.memoData((p) => {
    const rt = route(p);
    const k = Math.trunc(rand(p, 1) * 10);
    const nPicks = k < 1 ? 0 : k < 5 ? 1 : 2;
    const picks = [];
    for (let i = 0; i < nPicks; i++) picks.push(EVENT_NAMES[Math.trunc(rand(p, 30 + i) * EVENT_NAMES.length)]);
    const line = HOP + PAN + EDGE;
    const budget = picks.reduce((acc, e) => acc + EVENTS[e], 0);
    const n = Math.max(rt.length, Math.trunc((PASS - REST - budget) / line));   // repeat the route to fill
    const events = new Map();
    picks.forEach((e, i) => events.set(Math.trunc(rand(p, 10 + i) * n), [0.3 + rand(p, 20 + i) * 0.4, e]));
    const beats = [];
    let pos = [0.0, 0.0];
    const go = (kind, to, dur) => {
      beats.push([kind, pos, to, dur]);
      pos = to;
    };
    for (let i = 0; i < n; i++) {
      const [a, b] = rt[i % rt.length];
      go('hop', a, HOP);
      let [f, e] = events.has(i) ? events.get(i) : [1.0, null];
      let q = lerp(a, b, f);
      if (e && e !== 'ping') {
        go('pan', q, PAN * f);
        if (e === 'error') {                        // read fails -- glitch, back to the start, scan it again
          go('error', q, 0.35);
          go('hop', a, 0.15);
          q = b;
          f = 0.0;
        } else if (e === 'rescan') {                // tick back over the last stretch, then forward again
          go('rescan', lerp(a, b, f * 0.5), 0.25);
          go('rescan', q, 0.25);
        } else if (e === 'startle') {               // what was THAT -- a far corner, then back
          go('startle', [rand(p, 50) < 0.5 ? -22.0 : 22.0, rand(p, 51) < 0.5 ? -9.0 : 9.0], 0.35);
          go('hop', q, 0.2);
        } else {
          go(e, q, EVENTS[e]);
        }
      }
      go('pan', b, e !== null && e !== 'ping' ? PAN * (1 - f) : PAN);
      go(e === 'ping' ? 'ping' : 'edge', b, e === 'ping' ? EVENTS.ping : EDGE);
    }
    const out = [];
    let t = 0.0;
    for (const [kind, frm, to, d] of beats) {
      out.push([t, kind, frm, to, d]);
      t += d;
    }
    out.push([t, 'rest', pos, [0.0, 0.0], PASS - t]);
    return out;
  }, 8);

  function pose(now) {
    const p = Math.trunc(now / PASS);
    const t = pmod(+now, PASS);
    const pl = plan(p);
    let beat = pl[0];
    for (let i = pl.length - 1; i >= 0; i--) {
      if (pl[i][0] <= t) { beat = pl[i]; break; }
    }
    const [start, kind, frm, to, dur] = beat;
    let [gx, gy] = to;
    const s = t - start;
    if (kind === 'pan' || kind === 'rescan') {      // quick discrete scanner steps, each snapping a hair past
      const n = Math.max(1, pyRound(dur / TICK));
      const k = Math.min(n, Math.trunc((s / dur) * n) + 1);
      const u = (k + (s - ((k - 1) * dur) / n < KICK && k < n ? OVER : 0)) / n;
      const [lx, ly] = lerp(frm, to, u);
      return [lx, ly, LOOK[kind]];
    }
    if (kind === 'error') {                         // glitch: jittering gaze, flickering lids
      const j = Math.trunc(s * 25);
      return [gx + (rand(p, j, 1) - 0.5) * 7, gy + (rand(p, j, 2) - 0.5) * 4, j % 2 ? 1.1 : 0.35];
    }
    if (kind === 'lock') {                          // freeze, open wide, squeeze down to focus
      return [gx, gy, 1.2 - 0.6 * smoothstep(s / dur)];
    }
    if (kind === 'glance') {                        // three quick darting looks
      const j = Math.min(2, Math.trunc((s / dur) * 3));
      return [(rand(p, start, j) - 0.5) * 2 * X, (rand(p, start, j, 1) - 0.5) * 2 * Y, LOOK[kind]];
    }
    if (kind === 'ping') {                          // scan complete: a quick double blink
      return [gx, gy, (s > 0.05 && s < 0.13) || (s > 0.22 && s < 0.3) ? 0.12 : LOOK.edge];
    }
    if (kind === 'rest') {                          // centred beat: short looks, maybe a blink
      if (rand(p, 9) < 0.6 && s > 0.2 && s < 0.35) return [0.0, 0.0, 0.12];
      const j = Math.trunc(s / 0.5);
      return [(rand(p, 60, j) - 0.5) * 8, (rand(p, 61, j) - 0.5) * 4, LOOK[kind]];
    }
    if (s < KICK * 2) {                             // overshoot the hop, the ease settles it back
      gx += (gx - frm[0]) * OVER;
      gy += (gy - frm[1]) * OVER;
    }
    return [gx, gy, LOOK[kind]];
  }

  return LC.action('scanning', { mood: 'attentive', pose });
});
