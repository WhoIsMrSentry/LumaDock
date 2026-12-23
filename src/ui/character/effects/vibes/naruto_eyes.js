/*
 * vibes/naruto_eyes — Naruto eyes -- Pip's own eyes take on every dojutsu in turn, starting from a random one each play.
 * Ported from esplink-mcp-robot src/faces/vibes/naruto_eyes.py (onboard twin: vibes/naruto_eyes.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound, divmod, frame, flip, radians } = LC.prim;
  const TAU = LC.TAU;

  const SS = 4;                           // supersample factor in original -> quantises stroke widths
  const HAND = 0.5;                       // s a pattern takes to grow out of / fold into the pupil between eyes
  const INK = 0;                          // pen fills: 0 = dark pattern, 255 = cut lit iris back in
  const WHITE = 255;

  // -- drawing kit --------------------------------------------------------------------------------
  const strokePx = (w) => Math.max(1, pyRound(w * SS)) / SS;
  const maskInk = (fill) => (fill === WHITE ? 0 : 1);

  /** Draws in iris units (19 = rim) around the pupil (x right, y down). scaled(k) shrinks toward it. */
  class Pen {
    constructor(d, cx, cy, sx, sy) {
      this.d = d;
      this.cx = cx;
      this.cy = cy;
      this.sx = sx;
      this.sy = sy;
    }
    scaled(k) { return new Pen(this.d, this.cx, this.cy, this.sx * k, this.sy * k); }
    xy(pts) { return pts.map((p) => [this.cx + p[0] * this.sx - 0.5, this.cy + p[1] * this.sy - 0.5]); }
    disc(r, x = 0.0, y = 0.0, fill = INK) {
      const rx = r * this.sx;
      const ry = r * this.sy;
      if (!(rx > 0.05) || !(ry > 0.05)) return;
      const cx = this.cx + x * this.sx;
      const cy = this.cy + y * this.sy;
      this.d.ellipse([cx - rx, cy - ry, cx + rx - 1, cy + ry - 1], { fill: maskInk(fill) });
    }
    ring(r, width = 1.0) {
      const rx = r * this.sx;
      const ry = r * this.sy;
      const wd = strokePx(width);
      if (!(rx > wd / 2) || !(ry > wd / 2)) return;
      this.d.ellipse([this.cx - rx, this.cy - ry, this.cx + rx - 1, this.cy + ry - 1], { outline: 1, width: wd });
    }
    poly(pts, fill = INK) { this.d.polygon(this.xy(pts), { fill: maskInk(fill) }); }
    line(pts, width = 1.0) {
      this.d.line(this.xy(pts), { fill: 1, width: strokePx(width), joint: 'curve' });
    }
  }

  const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];

  /** A comma: a round head on the ring with a tail tapering behind the spin (longer = motion blur). */
  function tomoe(pen, a, ring, size = 3.6, tail = 9) {
    for (let k = 0; k < tail; k++) {
      const [px, py] = polar(ring + (k * size) / 8, a - k * 0.15);
      pen.disc(size * (1 - k / tail) ** 0.7, px, py);
    }
  }

  /** Carve paint(pen, eye) into one eye exactly where the engine just drew it (x, y, w, h). */
  function carve(d, x, y, w, h, eye, paint, store) {
    const img = frame(d);
    const rw = pyRound(w);
    const rh = pyRound(h);
    if (!img || rw < 4 || rh < 3) return;                           // mid-blink sliver: leave it plain
    if (!store.mask || store.mask.scale !== img.scale) store.mask = new LC.Surface(LC.W, LC.H, { scale: img.scale, persistent: true });
    const mask = store.mask;
    mask.clear();
    paint(new Pen(mask.draw, x + w / 2, y + h / 2, w / 38, Math.min(w, h * 1.05) / 38), eye);
    img.paste(0, [0, 0], mask);                                     // ink carves the lit eye
  }

  // -- Mangekyo patterns (Narutopedia: Mangekyo Sharingan "Designs") ------------------------------
  /** A tapering band: centre-line angle c(f), half-width w(f) (rad), radius r0 -> r1. */
  function band(c, w, r0, r1, n = 12) {
    const pts = [];
    for (let j = 0; j <= n; j++) {
      const f = j / n;
      pts.push([r0 + (r1 - r0) * f, c(f), w(f)]);
    }
    const left = pts.map(([r, a, h]) => polar(r, a + h));
    const right = pts.slice().reverse().map(([r, a, h]) => polar(r, a - h));
    return left.concat(right);
  }

  /** A pointed ellipse through the pupil along `axis` (tips at +-length). */
  function vesica(axis, length = 18.5, width = 9.5, n = 12) {
    const ca = Math.cos(axis);
    const sa = Math.sin(axis);
    const pts = [];
    for (const sign of [1, -1]) {
      for (let j = 0; j <= n; j++) {
        const t = -1 + (2 * j) / n;
        const x = length * t;
        const y = sign * width * (1 - t * t);
        pts.push([x * ca - y * sa, x * sa + y * ca]);
      }
    }
    return pts;
  }

  /** Three broad scythe blades curving from a black hub out to the rim; a red dot in the hub. */
  function itachi(pen, a) {
    for (let i = 0; i < 3; i++) {
      const a0 = a + (i * TAU) / 3;
      pen.poly(band((f) => a0 + 1.5 * f ** 1.4, (f) => 0.55 * (1 - f) + 0.04, 4, 19));
    }
    pen.disc(6);
    pen.disc(2.5, 0, 0, WHITE);
  }

  /** A four-point shuriken with concave edges, tips swept at the rim; a bullseye centre. */
  function shisui(pen, a) {
    const pts = [];
    for (let i = 0; i < 4; i++) {
      const t = a + (i * TAU) / 4;
      pts.push(
        polar(19, t + 0.12),
        polar(12, t + 0.5),
        polar(9.5, t + TAU / 8 + 0.15),
        polar(11.5, t + TAU / 4 - 0.3)
      );
    }
    pen.poly(pts);
    pen.disc(4.6, 0, 0, WHITE);
    pen.disc(2.2);
  }

  /** Kakashi / Obito: three tapered spokes hub-to-rim, each throwing a thin crescent scythe. */
  function kakashi(pen, a) {
    for (let i = 0; i < 3; i++) {
      const a0 = a - Math.PI / 2 + (i * TAU) / 3;
      pen.poly([polar(6, a0 - 0.5), polar(19, a0), polar(6, a0 + 0.5)]);
      pen.poly(band((f) => a0 + 0.15 + 1.75 * f, (f) => 0.17 * (1 - f) + 0.03, 16, 12.5));
    }
    pen.disc(7.5);
    pen.disc(4.2, 0, 0, WHITE);
  }

  /** Sasuke's inverted scheme: three crossed red vesica petals (a six-point star) on a black iris. */
  function sasukeStar(pen, a) {
    pen.disc(27);                                                   // the whole eye goes black, corners too
    for (let i = 0; i < 3; i++) {
      pen.poly(vesica(a + (i * Math.PI) / 3), WHITE);
    }
  }

  function sasuke(pen, a) {
    sasukeStar(pen, a);
    pen.disc(3.5);
  }

  /** Madara: a black band looping around the pupil through three ringed circles. */
  function madara(pen, a) {
    for (let i = 0; i < 3; i++) {
      const a0 = a + (i * TAU) / 3;
      const pts = [];
      for (let j = 0; j <= 14; j++) {
        const f = j / 14;
        pts.push(polar(11 + 3.5 * Math.sin(Math.PI * f), a0 + (TAU / 3) * f));
      }
      pen.line(pts, 2.4);
    }
    for (let i = 0; i < 3; i++) {
      const [x, y] = polar(11, a + (i * TAU) / 3);
      pen.disc(4.3, x, y);
      pen.disc(2.4, x, y, WHITE);
    }
    pen.disc(3.5);
  }

  /** Three straight, thick spokes out to the rim (Izuna, Madara's Eternal). */
  function spokes(pen, a, r0, width = 2.4) {
    for (let i = 0; i < 3; i++) {
      const t = a - Math.PI / 2 + (i * TAU) / 3;
      const ca = Math.cos(t);
      const sa = Math.sin(t);
      const cp = -sa;
      const sp = ca;
      pen.poly([
        [r0 * ca + width * cp, r0 * sa + width * sp],
        [19 * ca + width * cp, 19 * sa + width * sp],
        [19 * ca - width * cp, 19 * sa - width * sp],
        [r0 * ca - width * cp, r0 * sa - width * sp],
      ]);
    }
  }

  /** Izuna: a big black disc with a red centre dot, three straight spokes to the rim. */
  function izuna(pen, a) {
    spokes(pen, a, 10);
    pen.disc(12.5);
    pen.disc(2.3, 0, 0, WHITE);
  }

  /** Sasuke's Eternal: his star overlaid with a straight-bladed black pinwheel, a red centre. */
  function eternalSasuke(pen, a) {
    sasukeStar(pen, a);
    for (let i = 0; i < 3; i++) {
      const t = a + Math.PI / 2 + (i * TAU) / 3;
      pen.poly([polar(3, t - 1.0), polar(10, t - 0.22), polar(17, t), polar(10, t + 0.35), polar(3, t + 1.0)]);
    }
    pen.disc(3.6, 0, 0, WHITE);
  }

  /** Madara's Eternal: his ringed loop tied to the rim by Izuna's three straight spokes. */
  function eternalMadara(pen, a) {
    spokes(pen, a + Math.PI / 3, 13.5, 2.2);
    madara(pen, a);
  }

  /** Indra: one thick black spiral of ~3 turns, curling tight at the centre. */
  function indra(pen, a) {
    const pts = [];
    for (let j = 0; j <= 90; j++) {
      const f = j / 90;
      pts.push(polar(18 * (1 - f) + 1.5, a + 3 * TAU * f));
    }
    pen.line(pts, 2.2);
  }

  /** Sarada: eight black spikes standing on a red central disc, a black pupil. */
  function sarada(pen, a) {
    for (let i = 0; i < 8; i++) {
      const t = a + (i * TAU) / 8;
      pen.poly([polar(8.5, t - 0.36), polar(18.5, t), polar(8.5, t + 0.36)]);
    }
    pen.disc(3.6);
  }

  const MANGEKYO = [itachi, shisui, kakashi, sasuke, madara, izuna, eternalSasuke, eternalMadara, indra, sarada];

  // -- the eyes, each a scene(t, T, seed) on its own clock -> [paint(pen, eye), props(d, centres)] -
  /** Continuous spin: a slow drift plus a smooth 5-turn burst through the Mangekyo window. */
  const sharinganSpin = (t) => 0.6 * t + 5 * TAU * smoothstep((t - 5.5) / 2.9);

  /** 0..1 how far the tomoe are sucked into the pupil around the Mangekyo (6.3 .. 7.9 s). */
  const sharinganPull = (t) => smoothstep((t - 5.8) / 0.5) * smoothstep((8.4 - t) / 0.5);

  /** Awakens 1 -> 2 -> 3 tomoe, whips them into a blur, blooms a Mangekyo with a shockwave. */
  function sharingan(t, T, seed) {
    const a = sharinganSpin(t);
    const tail = Math.min(26, 9 + Math.trunc(((sharinganSpin(t + 0.02) - a) / 0.02) * 0.5));
    const n = 1 + smoothstep((t - 1.5) / 0.6) + smoothstep((t - 3.0) / 0.6);
    const m = Math.trunc(n);
    const f = n - m;                                                // whole tomoe + the one growing in
    const pull = sharinganPull(t);
    const bloom = smoothstep((t - 6.3) / 0.3) * smoothstep((7.9 - t) / 0.3);
    const ring = 11 * (1 - 0.75 * pull);
    const pattern = MANGEKYO[Math.trunc(rand(seed, 1) * MANGEKYO.length)];
    const hand = handOf(t, T);

    function paint(pen0) {
      const pen = pen0.scaled(hand);
      if (pull < 1) {
        if (ring > 5) pen.ring(ring, 0.9);
        const count = m + (f > 0.02 ? 1 : 0);
        for (let i = 0; i < count; i++) {
          const grow = i === m ? f : 1.0;                           // the newcomer spirals out of the pupil
          tomoe(pen, a + (i * TAU) / (m + f), 4 + (ring - 4) * grow, 3.6 * grow * (1 - 0.4 * pull), tail);
        }
        pen.disc(4);
      }
      if (bloom > 0.02) pattern(pen.scaled(bloom), a);
    }

    function props(d, centres) {
      if (t - 6.3 > 0 && t - 6.3 < 0.25) {                          // shockwave as it awakens
        const r = 21 + 40 * (t - 6.3);
        for (const [cx, cy] of centres) d.ellipse([cx - r, cy - r, cx + r, cy + r], { outline: 1 });
      }
    }

    return [paint, props];
  }

  const RINGS = [2.9, 5.8, 8.7, 11.6, 14.5, 17.4];                  // the Rinnegan's six rings
  const RINNE = [6.0, 11.0, 16.0];                                  // the Rinne Sharingan's three
  const UP = -Math.PI / 2;                                          // tomoe "top, lower-left, lower-right"

  /** Six breathing rings and a rolling ripple; mid-scene the Rinne Sharingan or Sasuke's variant. */
  function rinnegan(t, T, seed) {
    const f = smoothstep((t - 4.0) / 0.7) * smoothstep((8.5 - t) / 0.7);
    const sasukeEye = rand(seed, 2) < 0.5;
    const a = t * 0.25;
    const breath = 0.3 * Math.sin(t * 1.5);
    const ripple = 2 + (17 * pmod(t, 3.0)) / 3.0;
    const hand = handOf(t, T);

    function drawRings(pen, radii, k = 1.0) {
      for (const r of radii) {
        if (r * k > 2) pen.ring((r + breath) * k, 0.8);
      }
    }

    function paint(pen0, eye) {
      const pen = pen0.scaled(hand);
      if (sasukeEye && eye === 0) {                                 // his right eye (screen left)
        drawRings(pen, RINGS, 1 - f);
        if (f > 0.02) eternalSasuke(pen.scaled(f), a);
        pen.disc(1.8 * (1 - f));
        return;
      }
      if (!sasukeEye && f) {                                        // six rings melt to the Rinne's three
        drawRings(pen, f < 0.5 ? RINGS : RINNE);
        for (let j = 0; j < RINNE.length; j++) {
          const ring = RINNE[j];
          for (let i = 0; i < 3; i++) {
            tomoe(pen, a + UP + (j * Math.PI) / 3 + (i * TAU) / 3, ring, 2.3 * f, 7);
          }
        }
        pen.disc(2.5);
        return;
      }
      drawRings(pen, RINGS);
      if (ripple < 18.5) pen.ring(ripple, 0.5);
      if (sasukeEye && f) {                                         // his left eye: six tomoe, inner two rings
        for (let j = 0; j < 2; j++) {
          const ring = RINGS[1 + j];
          for (let i = 0; i < 3; i++) {
            tomoe(pen, a + UP + (j * Math.PI) / 3 + (i * TAU) / 3, ring, 1.9 * f, 6);
          }
        }
      }
      pen.disc(1.8);
    }

    return [paint, null];
  }

  const VEINS = [150, 172, 194, 216, 238];                          // temple-side rim angles (left eye)

  /** A bulging vein: a wiggly trunk walking out from beside the eye, with one side branch. */
  function vein(d, cx, cy, deg, seed, g, thick) {
    let a = radians(deg);
    let x = cx + 20 * Math.cos(a);
    let y = cy + 20 * Math.sin(a);
    const steps = Math.trunc((5 + 4 * rand(seed, 1)) * g);
    for (let k = 0; k < steps; k++) {
      a += (rand(seed, k, 2) - 0.5) * 0.9;
      const nx = x + 2.6 * Math.cos(a);
      const ny = y + 2.6 * Math.sin(a);
      d.line([x, y, nx, ny], { fill: 1, width: thick && k < 3 ? 2 : 1 });
      if (k === 2) {                                                // a branch peels off
        const b = a + (rand(seed, 3) > 0.5 ? 0.7 : -0.7);
        d.line([nx, ny, nx + 5 * g * Math.cos(b), ny + 5 * g * Math.sin(b)], { fill: 1 });
      }
      x = nx;
      y = ny;
    }
  }

  /** Pupil-less, faint broken pupil outline; veins surge beside the temples; 360-degree sight ring. */
  function byakugan(t, T) {
    const g = handOf(t, T, 0.8);

    function paint(pen) {
      if (g > 0.4) {
        for (const [lo, hi] of [[1.75, 4.36], [4.89, 7.5]]) {
          const pts = [];
          for (let j = 0; j <= 10; j++) pts.push(polar(6, lo + ((hi - lo) * j) / 10));
          pen.line(pts, 0.9);
        }
      }
    }

    function props(d, centres) {
      const thick = pmod(t, 1.1) < 0.18;                            // the heartbeat throb
      const sweep = (t - 1.0) / 1.6;
      for (let eye = 0; eye < centres.length; eye++) {
        const [cx, cy] = centres[eye];
        if (g > 0.05) {
          for (let i = 0; i < VEINS.length; i++) {
            const deg = VEINS[i];
            vein(d, cx, cy, eye === 0 ? deg : 180 - deg, eye * 10 + i, g, thick);
          }
        }
        if (sweep > 0 && sweep < 1) {                               // 360-degree sight sweeping out
          const r = 21 + 55 * smoothstep(sweep);
          for (let k = 0; k < 360; k += 10) {
            flip(d, cx + r * Math.cos(radians(k)), cy + r * Math.sin(radians(k)));
          }
        }
      }
    }

    return [paint, props];
  }

  /** A solid dark pupil with a pale flower radiating from it, turning, swelling with a glow. */
  function tenseigan(t, T) {
    const u = pmod(t, 3.0) / 3.0;
    const glow = smoothstep(u / 0.25) * (1 - smoothstep((u - 0.25) / 0.75));
    const a = t * 0.3;
    const reach = 13.5 + 2 * glow;
    const hand = handOf(t, T);

    function paint(pen0) {
      const pen = pen0.scaled(hand);
      for (let i = 0; i < 8; i++) {                                 // petal outlines: the pale flower
        const p = a + (i * TAU) / 8;
        pen.line([
          polar(5.5, p - 0.32),
          polar(reach * 0.6, p - 0.24),
          polar(reach, p),
          polar(reach * 0.6, p + 0.24),
          polar(5.5, p + 0.32),
        ], 0.7);
      }
      pen.disc(5.5);
    }

    function props(d, centres) {
      if (glow > 0.3 && hand > 0.9) {                               // rays flare off the eyes
        for (const [cx, cy] of centres) {
          for (let i = 0; i < 8; i++) {
            const p = -a + (i * TAU) / 8;
            d.line([
              cx + 21 * Math.cos(p), cy + 21 * Math.sin(p),
              cx + (21 + 5 * glow) * Math.cos(p), cy + (21 + 5 * glow) * Math.sin(p),
            ], { fill: 1 });
          }
        }
      }
    }

    return [paint, props];
  }

  /** The Nine-Tails' vertical slit: breathes wide and thin, drifts, snaps to a razor in rage. */
  function kurama(t, T) {
    const u = pmod(t, 3.5);
    const rage = u < 1.7 ? smoothstep(u / 0.08) * (1 - smoothstep((u - 1.2) / 0.5)) : 0.0;
    const w = (2.2 + 1.6 * Math.sin(t * 0.8)) * (1 - 0.7 * rage) * handOf(t, T);
    const gx = 3 * Math.sin(t * 0.37);

    function paint(pen) {
      const side = [];
      for (let j = 0; j <= 12; j++) {
        const s = (Math.PI * j) / 12;
        side.push([gx + w * Math.sin(s), -15 * Math.cos(s)]);
      }
      const other = side.slice().reverse().map(([x, y]) => [2 * gx - x, y]);
      pen.poly(side.concat(other));
    }

    return [paint, null];
  }

  /** Sage Mode: the toad's horizontal bar pupil, breathing a touch. */
  function sage(t, T) {
    const h = 2.6 * (1 + 0.08 * Math.sin(t * 1.3));
    const paint = (pen) => pen.scaled(handOf(t, T)).poly([[-9, -h], [9, -h], [10.5, 0], [9, h], [-9, h], [-10.5, 0]]);
    return [paint, null];
  }

  const SCENES = [[sharingan, 10.0], [rinnegan, 12.0], [byakugan, 8.0], [tenseigan, 7.0], [kurama, 7.0], [sage, 9.0]];
  const TOTAL = SCENES.reduce((s, [, T]) => s + T, 0);

  /** 0..1: a scene's pattern grows out of the pupil at its start and folds back in at its end. */
  function handOf(t, T, ramp = HAND) {
    return smoothstep(t / ramp) * smoothstep((T - t) / ramp);
  }

  /** [scene fn, seconds into it, its length, seed] -- a random first eye per play, then in order. */
  function scene(now) {
    const seed = now.seed || 0;
    const tt = now.t != null ? now.t : +now;
    const [cycle, t0] = divmod(tt, TOTAL);
    let t = t0;
    let i = Math.trunc(rand(seed) * SCENES.length);
    for (let k = 0; k < SCENES.length; k++) {
      const [fn, T] = SCENES[i];
      if (t < T) return [fn, t, T, rand(seed, cycle, i)];
      t -= T;
      i = (i + 1) % SCENES.length;
    }
    return [SCENES[i][0], 0.0, SCENES[i][1], seed];
  }

  /** Where the eyes look: a quick dart to a new spot every ~2.6 s, often back to centre. */
  function gaze(now) {
    const [k, u] = divmod(+now, 2.6);
    const spot = (i) => (rand(i, 3) < 0.35 ? [0.0, 0.0] : [(rand(i, 1) - 0.5) * 28, (rand(i, 2) - 0.5) * 12]);
    const [x0, y0] = spot(k - 1);
    const [x1, y1] = spot(k);
    const e = smoothstep(u / 0.18);
    return [x0 + (x1 - x0) * e, y0 + (y1 - y0) * e];
  }

  /** Glance around like the resting eyes; the Sharingan locks dead-centre as it blooms. */
  function pose(now) {
    const [fn, t] = scene(now);
    const [x, y] = gaze(now);
    const k = fn === sharingan ? 1 - sharinganPull(t) : 1.0;
    return [x * k, y * k, 1.0];
  }

  /** Engine hook: restyle each eye as it's drawn, at its exact live rect (on the eye's own layer). */
  function eyes(d, x, y, w, h, right, now) {
    const [fn, t, T, seed] = scene(now);
    const st = now.store;
    if (!st.centres) st.centres = {};
    st.centres[right ? 1 : 0] = [x + w / 2, y + h / 2];
    carve(d, x, y, w, h, right ? 1 : 0, fn(t, T, seed)[0], st);
  }

  function overlay(d, W, H, now) {
    const [fn, t, T, seed] = scene(now);
    const props = fn(t, T, seed)[1];
    const c = now.store.centres;
    if (props && c) {
      const ordered = [0, 1].filter((e) => c[e]).map((e) => c[e]);
      props(d, ordered);
    }
  }

  return LC.vibe('naruto_eyes', { mood: 'neutral', pose, overlay, eyes });
});
