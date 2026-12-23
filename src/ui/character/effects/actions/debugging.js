/*
 * actions/debugging — Debugging -- a bug hunt.
 * Ported from esplink-mcp-robot src/faces/actions/debugging.py (onboard twin: actions/debugging.cpp).
 *
 * A little beetle wanders the floor under Pip's eyes the way a real bug does: scuttling, stopping to
 * twitch its feelers, turning, scuttling on. Pip watches it, narrow-eyed, and goes for it with a fly
 * swatter swung from off-screen. Each round the bug pulls its own tricks (dodge, double, zigzag,
 * taunt, play dead, fly, hide, multiply) -- and at last the slap lands: squashed, sparkles, a tick.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound, frame, flip, divmod } = LC.prim;

  const _ROUND = 12.0;          // s per hunt (then the next bug)
  const _G = 59;                // the floor: y the bug's feet stand on
  const _AIM = 0.7;             // s: the swatter lines up, swings, sits, swings away
  const _SLAM = 0.08;
  const _HOLD = 0.2;
  const _LIFT = 0.35;
  const _FLY = 1.8;             // s a flight takes
  const _SPLAT = 1.6;           // s from the catch to the next bug: squash, crumble, tick
  const _SS = 4;                // the original's supersample factor for the swatter (now drawn at 1x)
  // an SS-layer vertex lands on its top-left sub-pixel's centre: (X*SS + 0.5)/SS = X + 0.125, where a
  // 1x vertex means X + 0.5 -- shift the 1x vector swatter by this to sit where the original's did
  const _SUB = 0.5 / _SS - 0.5;
  const _NEED = {
    dodge: 1.4, double: 2.8, zigzag: 1.3, taunt: 1.6, dead: 2.7, fly: 2.2,
    hide: 5.6, multiply: 1.3,
  };   // s each trick can take, at most

  // -- the plan: the bug's path (keyframes) and the swats -------------------------------------------
  /**
   * -> [bug keyframes [[time, x, y, mode], ...], swats [[slam time, x, 'miss'|'feint'|'hit', aim s], ...],
   * clone [time, x, exit x] | null, tricks played]. Between keyframes the bug eases; mode is
   * 'walk', 'dart', 'fly', 'off', or -- held in place -- 'dance' / 'dead'.
   */
  const _plan = LC.memoData(function (s) {
    let x = 64 + (rand(s, 1) < 0.5 ? -76 : 76);            // in from an edge
    const keys = [[0.0, x, _G, 'walk']];
    let t = 0.0;
    let i = 0;
    const swats = [];
    let clone = null;
    const events = [];
    const pool = Object.keys(_NEED);

    const go = (to, speed, mode = 'walk', y = _G) => {
      t += Math.max(0.12, Math.abs(to - x) / speed);
      x = to;
      keys.push([t, x, y, mode]);
    };
    const rest = (dd, mode = 'walk') => {
      t += dd;
      keys.push([t, x, _G, mode]);
    };
    const away = (dd) => x + (x < 64 ? dd : -dd);         // toward the roomier side

    go(20 + rand(s, 2) * 88, 30);
    for (;;) {
      i += 1;
      const left = _ROUND - _SPLAT - 1.2 - t;              // what's left before the final slap
      const fits = pool.filter((e) => _NEED[e] < left);
      if (left < 1.4) break;
      if (rand(s, i, 1) < 0.35 || !fits.length) {         // wander: a scuttle and a pause
        if (left < 2.8) break;
        go(Math.min(112, Math.max(14, x + (rand(s, i, 2) - 0.5) * 70)), 18 + rand(s, i, 3) * 22);
        rest(0.2 + rand(s, i, 4) * 0.7);
        continue;
      }
      const ev = fits[Math.trunc(rand(s, i, 5) * fits.length)];
      pool.splice(pool.indexOf(ev), 1);
      events.push(ev);
      if (ev === 'dodge') {                                // Pip swats; the bug darts clear
        rest(_AIM);
        swats.push([t + 0.12, x, 'miss', _AIM]);
        go(away(30), 120, 'dart');
        rest(0.5);
      } else if (ev === 'double') {                        // slap -- dodge -- slap again -- dodge again
        rest(_AIM);
        swats.push([t + 0.12, x, 'miss', _AIM]);
        go(away(24), 120, 'dart');
        rest(0.85);                                        // the swatter swings away, comes straight back
        swats.push([t + 0.12, x, 'miss', 0.42]);
        go(x - (x > 64 ? 26 : -26), 120, 'dart');
        rest(0.5);
      } else if (ev === 'zigzag') {                        // a frantic zigzag sprint
        for (let k = 0; k < 4; k++) {
          go(Math.min(114, Math.max(12, x + (k % 2 ? 14 : -14) * (x < 64 ? 1 : -1) + 6)), 110, 'dart');
        }
        rest(0.4);
      } else if (ev === 'taunt') {                         // a cheeky little hop-dance at Pip
        rest(1.3, 'dance');
        rest(0.2);
      } else if (ev === 'dead') {                          // plays dead; Pip hesitates; it scarpers
        swats.push([t + 0.78, x, 'feint', 0.7]);           // the swatter lines up...
        rest(0.35);
        rest(1.4, 'dead');                                 // ...and over it goes
        go(away(34), 110, 'dart');
        rest(0.4);
      } else if (ev === 'fly') {                           // up, a loop round Pip's head, down again
        const x0 = x;
        const t0 = t;
        for (let k = 1; k < 9; k++) {
          const a = (k / 8) * LC.TAU;
          const lift = Math.sin((Math.PI * k) / 9);
          keys.push([t0 + (_FLY * k) / 9, 64 + 46 * Math.sin(a + (x0 > 64 ? 0 : Math.PI)) * (0.3 + 0.7 * lift),
            _G - 8 - 34 * lift - 6 * Math.sin(a * 2), 'fly']);
        }
        t = t0 + _FLY;
        x = Math.min(112, Math.max(14, 64 + (64 - x0) * 0.6));
        keys.push([t, x, _G, 'fly']);
        rest(0.3);
      } else if (ev === 'hide') {                          // off one edge, back in from the other
        const edge = x < 64 ? -12 : 140;
        go(edge, 60);
        rest(0.8);
        x = edge < 0 ? 140 : -12;
        t += 0.01;
        keys.push([t, x, _G, 'off']);
        go(20 + rand(s, i, 6) * 88, 45);
      } else {                                             // a second bug splits off and scurries away
        rest(0.3);
        clone = [t, x, x < 64 ? -14 : 142];
        rest(0.9);
      }
    }
    rest(0.4);                                             // it stops -- Pip's had enough
    rest(_AIM);
    swats.push([t, x, 'hit', _AIM]);                       // the slap that lands
    return [keys, swats, clone, events];
  });

  /** [seconds into this hunt, its plan]. */
  function _round(now) {
    const T = now.t != null ? now.t : +now;
    const seed = now.seed != null ? now.seed : 0;
    const [k, t] = divmod(T, _ROUND);
    return [t, _plan(Math.trunc(rand(seed, k) * 1e6))];
  }

  /** [x, y, facing -1/1, mode, how far it's walked] of the bug at t -- easing between keyframes. */
  function _bugAt(t, keys) {
    let prev = keys[0];
    for (let n = 1; n < keys.length; n++) {
      const k = keys[n];
      if (t < k[0]) {
        const f = (t - prev[0]) / (k[0] - prev[0]);
        const e = k[3] === 'dart' || k[3] === 'fly' ? f : smoothstep(f);
        const x = prev[1] + (k[1] - prev[1]) * e;
        const y = prev[2] + (k[2] - prev[2]) * e;
        const face = k[1] >= prev[1] ? 1 : -1;
        const moving = k[1] !== prev[1] || k[2] !== prev[2];
        return [x, y, face, moving || k[3] === 'dance' || k[3] === 'dead' ? k[3] : 'rest', x];
      }
      prev = k;
    }
    return [prev[1], prev[2], 1, 'rest', prev[1]];
  }

  // -- the bug -----------------------------------------------------------------------------------------
  /**
   * A little beetle in profile: a domed, spotted shell, a head with feelers, three stubby legs stepping
   * as it goes (still when it stops, feelers twitching), wings buzzing when it flies, a hop when it
   * dances, legs in the air when it plays dead -- or squashed flat.
   */
  function _bug(d, x, y, face, mode, step, now, flat = 0.0) {
    if (flat) {                                            // squashed: a flat splat, legs splayed
      const w = 7 + 3 * flat;
      d.ellipse([x - w, y - 2, x + w, y], { fill: 1 });
      for (const k of [-1, 1]) {
        d.line([x + k * w, y - 1, x + k * (w + 3), y - 3], { fill: 1 });
        d.line([x + k * (w - 3), y - 1, x + k * (w - 1), y - 4], { fill: 1 });
      }
      return;
    }
    if (mode === 'dead') {                                 // on its back, legs kicking at the air
      d.chord([x - 6, y - 6, x + 6, y + 1], 0, 180, { fill: 1 });
      d.line([x - 5, y - 3, x + 5, y - 3], { fill: 1 });
      for (let j = 0; j < 3; j++) {
        const lx = x - 4 + j * 4;
        d.line([lx, y - 3, lx + Math.sin(now * 22 + j * 2) * 1.5, y - 6], { fill: 1 });
      }
      d.ellipse([x + 6, y - 3, x + 9, y], { fill: 1 });
      return;
    }
    if (mode === 'dance') {                                // hop, hop, turn
      y -= pyRound(2.5 * Math.abs(Math.sin(now * 9)));
      face = pmod(Math.trunc(now * 4), 2) ? 1 : -1;
    }
    d.chord([x - 6, y - 10, x + 6, y - 2], 180, 360, { fill: 1 });   // the dome
    d.rectangle([x - 5, y - 6, x + 5, y - 3], { fill: 1 });          // its belly
    d.point([[x - 2, y - 8], [x + 2, y - 8]], { fill: 0 });          // spots on the shell
    const hx = x + face * 7;
    d.ellipse([hx - 2, y - 6, hx + 2, y - 2], { fill: 1 });
    const tw = Math.sin(now * 13) * (mode === 'rest' || mode === 'dance' ? 1.2 : 0.3);
    d.line([hx + face, y - 5, hx + face * 4, y - 9 + tw], { fill: 1 });   // feelers
    d.line([hx, y - 5, hx + face * 2, y - 9 - tw], { fill: 1 });
    if (mode === 'fly') {                                  // wings blurring
      const up = pmod(Math.trunc(now * 30), 2);
      d.ellipse([x - 5, y - 14 - 2 * up, x + 1, y - 9], { outline: 1 });
      d.ellipse([x - 1, y - 13 + up, x + 6, y - 9], { outline: 1 });
    }
    for (let j = 0; j < 3; j++) {                          // stubby legs; the gait follows the distance walked
      const lx = x - 4 + j * 4;
      const swing = mode !== 'fly' ? Math.sin(step * 0.9 + j * 2.1) * 1.2 : 0.6;
      d.line([lx, y - 3, lx + swing, y], { fill: 1 });
    }
  }

  // -- the swatter -------------------------------------------------------------------------------------
  /** Where the swatter's swung from: off-screen above, on the side nearer the target. */
  function _pivot(x) {
    return x < 64 ? [-30.0, -26.0, 1] : [158.0, -26.0, -1];
  }

  /**
   * [elevation below the horizon toward the target, impact 0..1] of the swatter, u s after its slam:
   * swings in to peek over the top, winds up, slams down, wobbles, swings away -- or, on a feint,
   * peeks and pulls back.
   */
  function _swing(sw, u) {
    const x = sw[1];
    const kind = sw[2];
    const aim = sw[3];
    const [px, py] = _pivot(x);
    const L = Math.hypot(x - px, _G - 7 - py);
    const hit = Math.atan2(_G - 7 - py, Math.abs(x - px));
    const peek = Math.asin((4 - py) / L);                  // its paddle just showing at the top
    const hide = Math.asin((-16 - py) / L);                // out of sight
    if (u < -_SLAM) {                                      // lining up, then a wind-up
      const f = (u + _SLAM + aim) / aim;
      const a = hide + (peek - hide) * smoothstep(f / 0.6);
      return [kind !== 'feint' ? a - 0.12 * smoothstep((f - 0.75) / 0.25) : a, 0.0];
    }
    if (kind === 'feint') {                                // pulls back without swinging
      return [peek + (hide - peek) * smoothstep(u / 0.4), 0.0];
    }
    if (u < 0) {                                           // the swing: accelerating into the floor
      const start = peek - 0.12;
      return [start + (hit - start) * ((u + _SLAM) / _SLAM) ** 2, 0.0];
    }
    if (u < _HOLD) {                                       // flat on the floor, wobbling
      return [hit - 0.04 * Math.sin(u * 60) * Math.exp(-u * 12), Math.max(0.0, 1 - u / 0.1)];
    }
    return [hit + (hide - hit) * smoothstep((u - _HOLD) / _LIFT), 0.0];
  }

  /**
   * Draw the swatter at elevation `ang` on the layer: a wire handle with a V neck, and a rounded mesh
   * paddle -- squashing flat and spreading on impact. (The original drew this on a 4x supersampled
   * 'L' layer; here it is drawn once at 1x as vectors, widths divided by _SS.)
   */
  function _paddle(g, x, ang, impact) {
    const [px, py, side] = _pivot(x);
    const L = Math.hypot(x - px, _G - 7 - py);
    const dx = side * Math.cos(ang);                       // along the handle, out to the paddle
    const dy = Math.sin(ang);
    const nx = -dy;                                        // across the paddle
    const ny = dx;
    const cx = px + dx * L;
    const cy = py + dy * L;
    const a = 7.5 * (1 - 0.25 * impact);
    const w = 8.5 * (1 + 0.12 * impact);
    const pt = (u, v) => [cx + dx * u + nx * v + _SUB, cy + dy * u + ny * v + _SUB];
    const rim = [pt(-a + 1.5, -w), pt(a - 1.5, -w), pt(a, -w + 1.5), pt(a, w - 1.5), pt(a - 1.5, w),
      pt(-a + 1.5, w), pt(-a, w - 1.5), pt(-a, -w + 1.5)];
    g.line([pt(-a - 4, 0), [px + dx * 20 + _SUB, py + dy * 20 + _SUB]], { fill: 255, width: 2 });   // handle
    g.line([pt(-a, -4), pt(-a - 4, 0), pt(-a, 4)], { fill: 255, width: 1 });                         // the wire neck
    g.polygon(rim, { fill: 255 });
    for (const k of [-5, -2, 1, 4]) {                      // the mesh
      g.line([pt(-a + 1.5, k + 0.5), pt(a - 1.5, k + 0.5)], { fill: 0, width: 1 });
      g.line([pt((k * a) / 7.5 + 0.5, -w + 1.5), pt((k * a) / 7.5 + 0.5, w - 1.5)], { fill: 0, width: 1 });
    }
  }

  /** [the swat under way | null, seconds relative to its slam] -- from lining up to swung away. */
  function _swatState(t, swats) {
    for (const sw of swats) {
      const u = t - sw[0];
      if (-sw[3] - _SLAM <= u && u < _HOLD + _LIFT) return [sw, u];
    }
    return [null, 0.0];
  }

  /** A per-play 'L' scratch layer for the swatter (rebuilt if the device scale changes). */
  function _layer(store, W, H) {
    if (!store.lay || store.lay.scale !== LC.FRAME.scale) store.lay = LC.newImage('L', [W, H], 0, { persistent: true });
    return store.lay.clear();
  }

  function _drawSwatter(img, W, H, sw, u, store) {
    const lay = _layer(store, W, H);
    const g = lay.draw;
    const [ang, impact] = _swing(sw, u);
    if (sw[2] !== 'feint' && -_SLAM <= u && u < 0.03) {   // speed lines trailing the paddle's swing
      const [px, py, side] = _pivot(sw[1]);
      const L = Math.hypot(sw[1] - px, _G - 7 - py);
      const back = _swing(sw, Math.max(u - 0.05, -_SLAM))[0];
      for (const r of [L - 6, L + 1, L + 8]) {
        const arc = [];
        for (let k = 0; k < 6; k++) {
          const a = back + ((ang - back) * k) / 6;
          arc.push([px + side * Math.cos(a) * r + _SUB, py + Math.sin(a) * r + _SUB]);
        }
        g.line(arc, { fill: 255, width: 1 });
      }
    }
    _paddle(g, sw[1], ang, impact);
    img.paste(0, [0, 0], lay.filter(LC.MaxFilter(3)));    // a black rim
    img.paste(1, [0, 0], lay);
  }

  // -- the scene ---------------------------------------------------------------------------------------
  function overlay(d, W, H, now) {
    const img = frame(d);
    if (!img) return;
    const [t, [keys, swats, clone]] = _round(now);
    const [bx, by, face, mode, step] = _bugAt(t, keys);
    const catchT = swats[swats.length - 1][0];
    const [sw, u] = _swatState(t, swats);
    if (sw && u < (sw[2] === 'feint' ? 0.4 : 0)) {        // the shadow, growing as it lines up
      let k = smoothstep((u + sw[3] + _SLAM) / (sw[3] + _SLAM));
      if (sw[2] === 'feint' && u > 0) k *= 1 - u / 0.4;
      const w = 5 + 7 * k;
      // the original dotted every other pixel (a 50% halftone): a half-lit line over the same span
      const n = 2 * pyRound(w);
      if (n > 0) d.rectangle([sw[1] - w, _G + 1, sw[1] - w + n - 2, _G + 1], { fill: LC.alpha(1, 0.5) });
    }
    if (t < catchT) {
      _bug(d, bx, by, face, mode, step, now);
    } else {                                               // squashed, crumbling to sparkles, then a tick
      const a = t - catchT;
      if (a < 0.7 || (a < 1.0 && pmod(Math.trunc(a * 20), 2))) {
        _bug(d, bx, _G, face, mode, step, now, Math.min(1.0, a / 0.1));
      }
      if (a > 0.6 && a < 1.3) {
        for (let i = 0; i < 5; i++) {
          const f = (a - 0.6) / 0.7;
          if (pmod(Math.trunc(a * 15 + i), 3)) flip(d, bx + (rand(i, 1) - 0.5) * 16, _G - 3 - f * (8 + 8 * rand(i, 2)));
        }
      }
      if (a > 0.9 && a < _SPLAT - 0.1) {
        const k = smoothstep((a - 0.9) / 0.2);
        const cy = _G - 8 - 3 * k;
        d.line([bx - 3, cy, bx - 1, cy + 2, bx + 4, cy - 3], { fill: 1, width: a < 1.0 ? 1 : 2 });
      }
    }
    if (clone && clone[0] <= t && t < clone[0] + 1.2) {   // the second bug scurrying off
      const f = (t - clone[0]) / 1.2;
      const cx = clone[1] + (clone[2] - clone[1]) * f ** 1.4;
      _bug(d, cx, _G, clone[2] > clone[1] ? 1 : -1, 'walk', cx, now);
    }
    if (sw) {
      _drawSwatter(img, W, H, sw, u, now.store);
      if (sw[2] !== 'feint' && u >= 0 && u < 0.25) {      // SLAP: dust kicked out both sides, a shake
        for (const k of [-1, 1]) {
          for (let j = 0; j < 3; j++) {
            const f = u / 0.25;
            flip(d, sw[1] + k * (11 + 10 * f + j * 3), _G - 1 - j * 2 - 4 * f);
          }
        }
        if (u < 0.08) {
          const snap = img.copy();
          d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });
          img.paste(snap, [0, pmod(Math.trunc(u * 50), 2) ? 2 : -1]);
        }
      }
    }
  }

  /** Eyes narrowed on the bug; lock on while lining up; jolt at a miss; ease off once fixed. */
  function pose(now) {
    const [t, [keys, swats, clone]] = _round(now);
    let [bx, by, , mode] = _bugAt(t, keys);
    if (clone && clone[0] <= t && t < clone[0] + 1.2) {   // wait, there's two?
      const f = (t - clone[0]) / 1.2;
      bx = bx + (clone[1] + (clone[2] - clone[1]) * f - bx) * Math.sin(Math.PI * f);
    }
    const gx = Math.max(-12.0, Math.min(12.0, (bx - 64) * 0.2));
    let gy = 2 + (by - _G) * 0.12;
    let h = 0.85;
    if (mode === 'dance') h -= 0.2;                        // the cheek of it: a hard squint
    const [sw, u] = _swatState(t, swats);
    if (sw) {
      if (u < 0) {                                         // locking on
        h -= 0.2 * smoothstep((u + sw[3]) / sw[3]);
      } else if (sw[2] === 'miss' && u < 0.5) {            // missed! a jolt
        gy -= 2.5 * Math.sin((Math.PI * u) / 0.5);
        h += 0.15 * Math.sin((Math.PI * u) / 0.5);
      } else if (sw[2] === 'feint' && u < 0.6) {           // ...is it dead? a puzzled widen
        h += 0.2 * Math.sin((Math.PI * u) / 0.6);
      }
    }
    const last = swats[swats.length - 1][0];
    if (t >= last) h += 0.25 * smoothstep((t - last - 0.8) / 0.4);   // got it: the eyes ease open
    return [gx, gy, h];
  }

  return LC.action('debugging', { mood: 'suspicious', pose, overlay });
});
