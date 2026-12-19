/*
 * actions/deploying — Gaze down at the Docker container-whale riding a live sea -- deploying.
 * Ported from esplink-mcp-robot src/faces/actions/deploying.py (onboard twin: actions/deploying.cpp).
 *
 * A round-bellied whale with a 4-3-1 stack of containers on its flat back and a curled tail, half
 * under the waves (the part below the surface goes dim), heaving and rolling on a sea whose weather
 * builds and calms. Every 6 s slot one event plays: spout, breach, slap, rollout, rolling, swell.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod, pyRound, frame, flip, radians, degrees } = LC.prim;

  const SLOT = 6.0;                  // s per event slot: one event somewhere in each
  const EVENTS = [['spout', 1.3], ['breach', 1.6], ['slap', 1.2], ['rollout', 1.7], ['rolling', 1.5], ['swell', 3.0]];
  const DURS = Object.fromEntries(EVENTS);
  const BOX = [7, 4];                // container px, with a 1 px gap between
  const ROWS = [[0, 1, 2, 3], [1, 2, 3], [2]];   // the stack: columns filled per row, bottom up
  const BLOWHOLE = [-22, -1];        // whale-local: the head, ahead of the stack
  const TAIL = [15, -1];             // ...where the tail roots

  /**
   * Seven swells at random lengths/speeds/phases, built once -- summed live they never repeat.
   * [k, omega, phase, base-amp]; long waves run faster -- deep-water dispersion omega = sqrt(g*k).
   */
  const SPECTRUM = (function () {
    const waves = [];
    for (let i = 0; i < 7; i++) {
      const k = (2 * Math.PI) / (15 + rand(i) * 90);       // random 15..105px wavelength
      waves.push([k, Math.sqrt(5.0 * k) * (0.9 + 0.2 * rand(i + 13)), rand(i + 23) * 6.283, 0.25 + 0.8 * rand(i + 7)]);
    }
    return waves;
  })();

  // -- the events ------------------------------------------------------------------------------------
  /** [event, start s into its slot] for a slot seeded s -- never the same as the slot before. */
  const pick = LC.memoData(function (s, prev) {
    const names = EVENTS.map((e) => e[0]).filter((n) => n !== prev);
    const name = names[Math.trunc(rand(s, 1) * names.length)];
    const dur = DURS[name];
    return [name, 0.5 + rand(s, 2) * (SLOT - dur - 0.8)];
  });

  /** [event, seconds into it, its length] -- u outside 0..length when nothing's on. */
  function event(now) {
    const T = now.t;
    const seed = now.seed || 0;
    const slot = Math.floor(T / SLOT);
    const prev = pick(Math.trunc(rand(seed, slot - 1) * 1e6), null)[0];
    const [name, start] = pick(Math.trunc(rand(seed, slot) * 1e6), prev);
    return [name, pmod(T, SLOT) - start, DURS[name]];
  }

  /** 0 -> 1 -> 0 over an event, eased at both ends. */
  function bump(u, dur) {
    return Math.sin(Math.PI * Math.min(1.0, Math.max(0.0, u / dur))) ** 2;
  }

  // -- the sea and the whale -------------------------------------------------------------------------
  const seaAt = (t) => Math.max(0.0, Math.min(1.0, 0.5 + 0.34 * Math.sin(t * 0.06) + 0.16 * Math.sin(t * 0.015 + 1.3)));

  /** The live surface: x -> y (and the wind 0..1, calm..gale, that sets how tall it runs). */
  function sea(now) {
    const amp = 0.4 + seaAt(now);
    const [name, u, dur] = event(now);
    const tn = +now;
    function surf(x) {
      let y = 60;
      for (const [k, w, ph, ba] of SPECTRUM) y += ba * amp * Math.sin(k * x - w * tn + ph);
      if (name === 'swell' && u >= 0 && u < dur) {          // a rogue wave rolling in from the right
        y -= 5 * bump(u, dur) * Math.exp(-(((x - (160 - 70 * u)) / 13) ** 2));
      }
      return y;
    }
    return [surf, seaAt];
  }

  /** [cx, waterline y, pitch degrees, lift] -- afloat on the wave under it, drifting downwind. */
  function ride(now) {
    const [surf] = sea(now);
    const [name, u, dur] = event(now);
    // the hull drifts downwind (trailing the weather by a beat), each wave's orbit nudging it
    const berth = 64 + (seaAt(now - 3.0) - 0.5) * 34;
    const cx = berth + (surf(berth + 2) - surf(berth - 2)) * 2;
    const sy = surf(cx);
    let pitch = degrees(Math.atan((surf(cx + 6) - surf(cx - 6)) / 12)) * 0.45;
    let lift = 0.0;
    if (name === 'breach' && u >= 0 && u < 1.0) {          // a leap: up, hang, and nose back down
      lift = 13 * 4 * u * (1 - u);
      pitch -= 14 * Math.sin(Math.PI * u) * (1 - 2 * u);
    } else if (name === 'breach' && u >= 1.0 && u < dur) { // ...and the bob after the splash
      lift = -2.5 * Math.sin((Math.PI * (u - 1.0)) / (dur - 1.0));
    } else if (name === 'rollout' && u >= 1.25 && u < dur) {   // the fresh container lands: a dip
      lift = -1.5 * Math.sin((Math.PI * (u - 1.25)) / (dur - 1.25));
    }
    return [cx, sy, pitch, lift];
  }

  /** [[x, y, lit]] whale-local containers (top-left corners off the deck at y=0); lit = flashing. */
  function boxes(now) {
    const [name, u] = event(now);
    const [w, h] = BOX;
    const out = [];
    for (let r = 0; r < ROWS.length; r++) {
      for (const c of ROWS[r]) {
        const x = -19 + c * (w + 1);
        let y = -(r + 1) * (h + 1) - 1;                    // a dark seam off the deck
        const n = out.length;
        if (name === 'rollout' && r === ROWS.length - 1) { // off it goes, and a fresh one drops in
          if (u >= 0.45 && u < 0.75) continue;
          if (u >= 0 && u < 0.45) y -= 40 * (u / 0.45) ** 2;
          else if (u >= 0.75 && u < 1.25) y -= 40 * (1 - ((u - 0.75) / 0.5) ** 2);
        }
        const lit = name === 'rolling' && u - n * 0.12 >= 0 && u - n * 0.12 < 0.3;
        out.push([x, y, lit]);
      }
    }
    return out;
  }

  /** The whale and its stack, whale-local round (64, 32), on a layer g. */
  function paint(g, now) {
    const [name, u] = event(now);
    const P = (x, y) => [64 + x, 32 + y];
    g.chord([...P(-23, -12), ...P(19, 13)], 0, 180, { fill: 1 });   // the belly: a 'D' laid on its back
    g.rectangle([...P(-23, -1), ...P(19, 0)], { fill: 1 });         // ...with a flat deck
    let slap = 0.0;
    if (name === 'slap' && u >= 0 && u < 0.8) {            // the tail rears back, then cracks down
      slap = u < 0.6 ? 28 * Math.sin((Math.PI * u) / 0.6) : -40 * Math.sin((Math.PI * (u - 0.6)) / 0.2);
    }
    const a = radians(slap);
    const T = (x, y) => P(
      TAIL[0] + (x - TAIL[0]) * Math.cos(a) + (y - TAIL[1]) * Math.sin(a),
      TAIL[1] - (x - TAIL[0]) * Math.sin(a) + (y - TAIL[1]) * Math.cos(a),
    );
    g.polygon([T(12, 3), T(14, -3), T(21, -9), T(23, -8), T(19, 1)], { fill: 1 });          // the tail stock, curling up
    g.polygon([T(21, -8), T(17, -13), T(18, -15), T(22, -11), T(23, -9)], { fill: 1 });    // left fluke
    g.polygon([T(21, -8), T(27, -11), T(28, -9), T(24, -7)], { fill: 1 });                 // right fluke
    g.ellipse([...P(-16, 1), ...P(-13, 4)], { fill: 0 });  // an eye...
    g.point([P(-15, 2)], { fill: 1 });                     // ...with a glint
    const [w, h] = BOX;
    for (const [x, y, lit] of boxes(now)) {
      g.rectangle([...P(x, y), ...P(x + w - 1, y + h - 1)], { fill: lit ? 0 : 1, outline: 1 });
      if (!lit) {                                          // corrugated sides (a flashing one goes hollow)
        for (const rib of [1, 3, 5]) g.line([P(x + rib, y + 1), P(x + rib, y + h - 2)], { fill: 0 });
      }
    }
  }

  /** Under water: the original's halftone of a flat grey 110 -- real 110/255 alpha here. */
  const dim = LC.memo((W, H) => LC.prim.halftone(LC.newImage('L', [W, H], 110)), 4);

  function overlay(d, W, H, now) {
    const base = frame(d);
    if (!base) return;
    const [surf] = sea(now);
    const [cx, sy, pitch, lift] = ride(now);
    let lay = LC.newImage('1', [W, H], 0);
    paint(lay.draw, now);
    const deck = sy - 9 - lift;                            // the deck rides 9 px over the waterline
    lay = lay.rotate(pitch, { center: [64, 32], translate: [cx - 64, deck - 32] });

    const line = [];
    for (let x = 0; x <= W; x += 2) line.push([x, surf(x)]);
    const water = LC.newImage('1', [W, H], 0);
    water.draw.polygon(line.concat([[W, H], [0, H]]), { fill: 1 });
    base.paste(0, [0, 0], lay.filter(LC.MaxFilter(3)));   // 1px black outline
    const above = LC.chops.logical_and(lay, LC.chops.invert(water));
    base.paste(1, [0, 0], LC.chops.logical_or(above, LC.chops.logical_and(lay, dim(W, H))));   // dim under water
    const surface = LC.newImage('1', [W, H], 0);
    surface.draw.line(line, { fill: 1, width: 1, joint: 'curve' });
    base.paste(1, [0, 0], LC.chops.logical_and(surface, LC.chops.invert(lay)));   // the sea surface...
    base.paste(0, [0, 0], LC.chops.logical_and(surface, lay));                    // ...a dark wave line across the whale
    splash(d, now, cx, deck, pitch, surf);
  }

  /** Spray: from the blowhole, round a breach's re-entry, off a tail slap. */
  function splash(d, now, cx, deck, pitch, surf) {
    const [name, u] = event(now);
    const a = radians(pitch);
    const at = (x, y) => [cx + x * Math.cos(a) + y * Math.sin(a), deck - x * Math.sin(a) + y * Math.cos(a)];
    let bursts;
    if (name === 'spout') bursts = [[at(...BLOWHOLE), u, 1.0, 58, 24]];          // a tall plume, droplets raining back
    else if (name === 'breach') bursts = [[[cx, surf(cx)], u - 0.92, 0.6, 26, 70]];   // a wide crown of spray
    else if (name === 'slap') bursts = [[at(23, -2), u - 0.62, 0.6, 22, 80]];
    else return;
    for (const [[x0, y0], v, life, speed, spread] of bursts) {
      for (let i = 0; i < 30; i++) {
        const age = v - 0.25 * rand(i, 1);
        if (!(age >= 0 && age < life)) continue;
        const ang = radians(-90 + (rand(i, 2) - 0.5) * spread);
        const sp = speed * (0.6 + 0.4 * rand(i, 3));
        const x = x0 + Math.cos(ang) * sp * age;
        const y = y0 + Math.sin(ang) * sp * age + 60 * age * age;
        if (y < surf(x)) flip(d, pyRound(x), pyRound(y));
      }
    }
  }

  /** Gaze down at the container-whale bobbing on the swell; look up with it on a leap. */
  function pose(now) {
    const [name, u, dur] = event(now);
    const gx = Math.sin(now * 0.25) * 4;
    let gy = 7 + Math.sin(now * 1.7) * 1.2;
    let h = 1.0;
    if (name === 'breach') gy -= 4 * bump(u, 1.0);
    else if (name === 'spout' || name === 'rollout') gy -= 2 * bump(u, dur);
    else if (name === 'slap' && u >= 0.6 && u < 0.9) h -= 0.08 * Math.sin((Math.PI * (u - 0.6)) / 0.3);   // a flinch at the crack
    return [gx, gy, h];
  }

  return LC.action('deploying', { mood: 'neutral', pose, overlay });
});
