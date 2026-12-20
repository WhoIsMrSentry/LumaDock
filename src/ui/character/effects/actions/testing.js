/*
 * actions/testing — Testing -- Pip eyeing a test tube in the corner.
 * Ported from esplink-mcp-robot src/faces/actions/testing.py (onboard twin: actions/testing.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound, flip, frame, softSpot, radians } = LC.prim;
  const { lids } = LC.painters;
  const PI = Math.PI;

  // Between experiments the tube simmers on its own rhythms (the odd bubble, a bout of the jitters, a
  // thin wisp of gas), and every few seconds something happens:
  //   dose     a dropper reaches in and lets a drop fall -- the liquid flickers and changes, fizzing hard
  //   shake    the tube's given a good shake: it rattles, the liquid sloshes side to side, bubbles burst
  //   pop      pressure builds, the bubbles race -- and the stopper shoots out, tumbles, and drops back in
  //   foam     it froths up over the rim and dribbles down the glass, a wisp of smoke on top
  //   glow     the mix comes good: it glows, light spilling round the tube, a sparkle -- Pip lights up
  //   boom     it blows: a flash, a pop of smoke, the glass gone sooty and empty -- Pip jolts -- and then
  //            it's refilled and stoppered for the next go
  //   rings    it puffs out smoke rings that drift off toward Pip
  //   crystals spikes of crystal grow up through the liquid, and glint
  //   freeze   frost creeps up the glass, the liquid turns to ice, Pip shivers -- then it thaws and drips
  //   critter  a little goo blob pushes the stopper up, peeks out, blinks at Pip, and ducks back down
  //   bubble   a big bubble swells at the mouth, floats over, and pops right by Pip's eye -- a blink
  //   lens     a magnifying glass slides up for a closer look: big lazy bubbles, a germ wriggling
  // Pip's eyes live with it: plain and open most of the time, narrowing into a focused squint in spells
  // of close study or as a reaction builds, popping wide at a pop or a blast, brightening at a glow.

  const STRETCH = 14.0;                // s per string of experiments
  const X = 118;                       // the tube: centre x, mouth y, bottom y, half-width
  const TOP = 34;
  const BOT = 60;
  const HW = 5;
  const LIQ = TOP + 11;                // the liquid's surface
  const KINDS = [['dose', 0.12, 2.2], ['shake', 0.1, 1.4], ['pop', 0.1, 1.9], ['foam', 0.09, 2.0],
    ['glow', 0.08, 1.6], ['boom', 0.06, 2.8], ['rings', 0.09, 2.3], ['crystals', 0.08, 2.4],
    ['freeze', 0.08, 2.6], ['critter', 0.07, 2.4], ['bubble', 0.07, 2.4], ['lens', 0.06, 2.6]];
  //                                   (event, weight, seconds)
  const LIDDED = ['dose', 'rings', 'bubble'];   // the stopper's set aside for these
  // The original halftoned its haze: a dither lights a fraction p of the pixels, which the eye averages
  // in linear light. Plain alpha p reads far dimmer on an sRGB screen, so the grey goes out as p^0.5.
  const HAZE_GAMMA = 0.5;

  // -- the plan --------------------------------------------------------------------------------------
  /** [[start s, kind, seconds], ...] -- a few experiments with simmering lulls between. */
  const plan = LC.memoData((s) => {
    const out = [];
    let t = 0.8 + rand(s, 0) * 0.8;
    let last = null;
    let i = 0;
    for (;;) {
      i += 1;
      const opts = KINDS.filter((o) => o[0] !== last);
      let tot = 0;
      for (const o of opts) tot += o[1];
      let r = rand(s, i, 1) * tot;
      let pick = opts[0];
      for (const o of opts) {
        if (r < o[1]) { pick = o; break; }
        r -= o[1];
      }
      if (t + pick[2] > STRETCH - 0.4) break;
      out.push([t, pick[0], pick[2]]);
      t = t + pick[2] + 0.7 + rand(s, i, 2) * 1.0;
      last = pick[0];
    }
    return out;
  });

  /** [kind, seconds into it, its length] of the experiment under way, or [null, 0, 0] in a lull. */
  function event(now) {
    const T = now.t;
    const t = pmod(T, STRETCH);
    for (const [t0, kind, dur] of plan(Math.trunc(rand(now.seed, Math.floor(T / STRETCH)) * 1e6))) {
      if (t0 <= t && t < t0 + dur) return [kind, t - t0, dur];
    }
    return [null, 0.0, 0.0];
  }

  /** 0 -> 1 -> 0 between a and b seconds. */
  const bump = (u, a, b) => (a <= u && u < b ? Math.sin((PI * (u - a)) / (b - a)) : 0.0);

  // -- the tube --------------------------------------------------------------------------------------
  /** The baseline rhythms when nothing's happening: [jitters, bubbling, gas], each 0..1. */
  function simmer(now) {
    const env = (n, thr, soft) => Math.max(0.0, Math.min(1.0, (n - thr) / soft));
    return [env(Math.sin(now * 0.8) + Math.sin(now * 1.9 + 1.0), 0.85, 0.3),
      env(Math.sin(now * 0.5 + 0.7) + Math.sin(now * 1.27 + 2.4), -0.2, 0.55),
      env(Math.sin(now * 0.41) + Math.sin(now * 0.93 + 1.6), 0.65, 0.5)];
  }

  /** [x, y] of the stopper's top -- shot out on a pop (an arc up and back down into the mouth), lifted
   * aside for a dose, gone in a blast until it drops back in. */
  function capAt(kind, u, dur, cx) {
    if (kind === 'pop' && u >= 0.7 && u < 1.7) {
      const f = (u - 0.7) / 1.0;
      return [cx - 26 * Math.sin(PI * f) * 0.6, TOP - 4 - 30 * Math.sin(PI * f)];
    }
    if (LIDDED.includes(kind) && u < dur) return [cx + 9 * bump(u, 0.0, dur), TOP - 4 - 5 * bump(u, 0.0, dur)];
    if (kind === 'critter') {                          // pushed up from below by whatever's in there
      const k = smoothstep(Math.min((u - 0.2) / 0.3, 1.0, (dur - 0.3 - u) / 0.3));
      return [cx + 1 * k, TOP - 4 - 12 * k];           // riding on its head
    }
    if (kind === 'boom') {
      if (u < 2.2) return null;
      return [cx, TOP - 4 - 20 * (1 - smoothstep((u - 2.2) / 0.5))];
    }
    return [cx, TOP - 4];
  }

  /**
   * The liquid: a column up to `level`, its surface tilted by a slosh. Solid, with `mix` (0..1) of it
   * turned to `look`: 'shimmer' (a half-lit checker), 'dark' (a fifth lit) or 'ice' (diagonal streaks).
   * The original dissolved a fixed per-pixel scatter of dithered pixels in and out; here the column is
   * drawn on its own layer and the look fades in as real alpha (the streaks of ice stay streaks).
   */
  function liquid(img, st, cx, level, tilt, look, mix) {
    const bot = BOT;
    const hw = HW;
    const y0 = pyRound(level - Math.abs(tilt)) - 1;
    if (y0 > bot) return;
    if (!st.liq || st.liq.scale !== img.scale) st.liq = img.blank(img.w, img.h, img.mode, { persistent: true });
    const L = st.liq.clear();
    const d = L.draw;
    d.rectangle([cx - hw + 1, y0, cx + hw - 1, bot - hw], { fill: 1 });            // the column...
    d.ellipse([cx - hw + 1, bot - 2 * hw + 1, cx + hw - 1, bot - 1], { fill: 1 });   // ...its rounded foot
    const sy = (x) => level + (tilt * (x - cx)) / hw - 1;                            // above the surface: dry
    d.polygon([[cx - hw - 1, sy(cx - hw - 1)], [cx + hw + 1, sy(cx + hw + 1)],
      [cx + hw + 1, y0 - 12], [cx - hw - 1, y0 - 12]], { fill: 0 });
    if (mix > 0) {
      if (look === 'ice') {                            // (x + y) % 7 == 0 goes dark: diagonal streaks
        for (let s = 7 * Math.ceil((cx - hw + y0) / 7); s <= cx + hw + bot; s += 7) {
          d.line([[cx - hw, s - cx + hw], [cx + hw, s - cx - hw]], { fill: LC.alpha(0, mix) });
        }
      } else {
        d.rectangle([cx - hw, y0 - 2, cx + hw, bot], { fill: LC.alpha(0, mix * (look === 'dark' ? 0.8 : 0.5)) });
      }
    }
    img._blit(L, 0, 0);                                // lit over whatever's there (PIL fill=1 points)
  }

  function overlay(d, W, H, now, ox = 0.0, oy = 0.0) {
    const img = frame(d);
    if (!img) return;
    const st = now.store;
    const [kind, u, dur] = event(now);
    let [shake, bubl, gasl] = simmer(now);
    const env = kind ? smoothstep(Math.min(u / 0.35, 1.0, (dur - u) / 0.35)) : 0.0;
    shake *= 1 - env;                                  // an experiment quiets the simmer -- gently
    gasl *= 1 - env;
    let jx = Math.sin(now * 42) * 2.0 * shake;
    let tilt = 0.0;
    if (kind === 'shake') {                            // rattled hard, the liquid sloshing
      const k = bump(u, 0, dur);
      jx += Math.sin(u * 38) * 3 * k;
      tilt = Math.sin(u * 14) * 3.5 * k;
    }
    const cx = pyRound(X + jx);
    let look = 'shimmer';
    let mix = 0.0;
    let level = LIQ;
    if (kind === 'dose') {                             // the drop lands: a change spreads through it
      look = Math.trunc(u * 12) % 2 ? 'shimmer' : 'dark';
      mix = bump(u, 0.85, dur);
    } else if (kind === 'foam') {
      mix = env;
    } else if (kind === 'freeze') {                    // ice spreading through, then thawing back out
      look = 'ice';
      mix = smoothstep(Math.min((u - 0.3) / 0.7, 1.0, (dur - 0.3 - u) / 0.6));
    }
    const blown = kind === 'boom' && u >= 0.12 && u < 2.2;
    if (kind === 'boom' && u >= 2.2) level = BOT - (BOT - LIQ) * smoothstep((u - 2.2) / 0.5);   // refilled from the bottom up
    // the haze: soft light / smoke in a grey grid (the original halftoned it; here it's real alpha)
    const haze = st.haze || (st.haze = new LC.Grid(W, H));
    haze.clear();
    let hazy = false;
    if (kind === 'glow') {                             // light spilling round the tube, pulsing
      softSpot(haze, cx, (TOP + BOT) / 2, 14 + 4 * Math.sin(u * 9), 18, 0.55 * bump(u, 0, dur));
      hazy = true;
    }
    if (kind === 'boom' && u < 1.6) {                  // the blast's smoke, billowing up and away
      const f = u / 1.6;
      for (let j = 0; j < 4; j++) {
        softSpot(haze, cx - 4 - j * 3 * (1 + f), TOP - 2 - 16 * f - j * 3, 4 + 7 * f, 3 + 6 * f, 0.8 * (1 - f), true);
      }
      hazy = true;
    }
    if (kind === 'foam' && u > 0.6) {                  // a wisp of smoke off the froth
      const f = (u - 0.6) / (dur - 0.6);
      softSpot(haze, cx - 2 * f, TOP - 8 - 12 * f, 2 + 3 * f, 2 + 3 * f, 0.4 * (1 - f));
      hazy = true;
    }
    if (hazy) haze.blit(d, { fill: 1, gamma: HAZE_GAMMA });
    for (const gy of [42, 48, 54]) d.line([cx - HW - 2, gy, cx - HW - 1, gy], { fill: 1 });   // the glass's graduation marks
    if (!blown) {                                      // the glass
      d.line([cx - HW, TOP, cx - HW, BOT - HW], { fill: 1 });
      d.line([cx + HW, TOP, cx + HW, BOT - HW], { fill: 1 });
      d.arc([cx - HW, BOT - 2 * HW, cx + HW, BOT], 0, 180, { fill: 1 });
    } else {                                           // sooty, cracked glass
      const pts = [];
      for (let y = TOP; y < BOT - HW; y += 3) pts.push([cx - HW, y], [cx + HW, y + 1]);
      d.point(pts, { fill: 1 });
      d.arc([cx - HW, BOT - 2 * HW, cx + HW, BOT], 20, 160, { fill: 1 });
    }
    if (!blown) liquid(img, st, cx, level, tilt, look, mix);
    extra(d, kind, u, dur, cx, now);
    let fizz = 0.0;                                    // how hard it's fizzing, easing in and out
    if (kind === 'dose') fizz = bump(u, 0.85, dur);
    else if (kind === 'pop') fizz = smoothstep(u / 0.5) * (1 - smoothstep((u - 0.7) / 0.4));
    else if (kind === 'foam' || kind === 'shake') fizz = env;
    if (!blown) {                                      // bubbles: a steady simmer, and a fast fizz
      for (let i = 0; i < 7; i++) {                    // that swells in over it -- never a jump
        const fast = i >= 3;
        const bt = pmod(now * ((0.6 + i * 0.17) * (fast ? 2.8 : 1.0)) + i * 0.31, 1.0);
        const by = (BOT - HW) - bt * (BOT - HW - level);
        const bx = cx + Math.sin(now * (fast ? 5 : 3) + i * 2) * (HW - 2.5);
        const r = (0.8 + (i % 2)) * (fast ? fizz : bubl * (1 - env) + env);
        if (r > 0.45) d.ellipse([bx - r, by - r, bx + r, by + r], { fill: 0 });
      }
    }
    const cap = capAt(kind, u, dur, cx);
    if (cap !== null) {                                // the stopper, tumbling when it's out
      const [x, y] = cap;
      const spin = kind === 'pop' && u >= 0.7 && u < 1.7 ? Math.sin(u * 14) * 2 : 0;
      d.polygon([[x - HW - 1, y + spin], [x + HW + 1, y - spin], [x + HW + 1, y + 4 - spin], [x - HW - 1, y + 4 + spin]], { fill: 1 });
      d.line([x - HW - 1, y + 2, x + HW + 1, y + 2], { fill: 0 });
    }
    if (kind === 'pop' && u >= 0.6 && u < 0.95) {      // the gas bursting out of the mouth
      const f = (u - 0.6) / 0.35;
      for (const a of [-50, -70, -90, -110, -130]) {
        const c = Math.cos(radians(a));
        const sn = Math.sin(radians(a));
        d.line([cx + c * (3 + 8 * f), TOP - 2 + sn * (3 + 8 * f), cx + c * (6 + 12 * f), TOP - 2 + sn * (6 + 12 * f)], { fill: 1 });
      }
    }
    if (kind === 'dose') {                             // the dropper reaching in, one drop falling
      const k = smoothstep(Math.min(u / 0.4, 1.0, (dur - u) / 0.4));
      const tx = cx - 1;
      const ty = TOP - 14 - 20 * (1 - k);
      d.rectangle([tx - 5, ty - 10, tx + 5, ty + 2], { fill: 0 });
      d.ellipse([tx - 3, ty - 9, tx + 3, ty - 4], { fill: 1 });
      d.rectangle([tx - 1, ty - 4, tx + 1, ty + 1], { outline: 1 });
      if (u >= 0.6 && u < 0.9) {
        const fy = ty + 2 + (LIQ - ty - 2) * ((u - 0.6) / 0.3) ** 2;
        d.ellipse([tx - 1, fy - 1, tx + 1, fy + 1], { fill: 1 });
      }
    }
    if (kind === 'foam') {                             // froth heaped over the rim, dribbling down
      const k = smoothstep(Math.min(u / 0.5, 1.0, (dur - u) / 0.4));
      for (let j = 0; j < 6; j++) {
        const f = pmod(now * 0.9 + j * 0.17, 1.0);
        const bx = cx + (j - 2.5) * 1.8 + Math.sin(now * 3 + j) * 0.8;
        const by = TOP - 1 - (3 + 3 * Math.sin(PI * f)) * k;
        d.ellipse([bx - 1.4, by - 1.4, bx + 1.4, by + 1.4], { outline: 1 });
      }
      for (const side of [-1, 1]) d.point([[cx + side * (HW + 1), TOP + pmod(u * 7 + side, 12) * k]], { fill: 1 });
    }
    if (kind === 'boom' && u < 0.14) {                 // the flash
      for (let a = 0; a < 360; a += 30) {
        const c = Math.cos(radians(a));
        const sn = Math.sin(radians(a));
        d.line([cx + c * 4, TOP + 6 + sn * 4, cx + c * 14, TOP + 6 + sn * 12], { fill: 1 });
      }
    }
    if (kind === 'glow' && u > 0.5 && u < dur - 0.1) { // a sparkle off the glowing glass
      const r = pyRound(3 * bump(u, 0.5, dur - 0.1));
      for (let j = 1; j <= r; j++) {
        for (const [dx, dy] of [[j, 0], [-j, 0], [0, j], [0, -j]]) flip(d, cx - 9 + dx, TOP - 3 + dy);
      }
    }
    if (gasl > 0.05) {                                 // thin gas wisps while it simmers and vents
      for (const [mx, wdt, spd, off] of [[cx - 2, 1, 0.33, 0.0], [cx + 3, 2, 0.25, 0.55]]) {
        const p = pmod(now * spd + off, 1.0);
        const ln = (3 + Math.min(p / 0.82, 1.0) * 21) * gasl;
        const lift = Math.max(0.0, (p - 0.82) / 0.18) * (ln + 8);
        const pts = [];
        for (let j = 0; j < 8; j++) {
          const f = j / 7;
          pts.push([mx + Math.sin(f * 3.6 + now * 1.8) * (0.5 + f * 2.6), (TOP - 4 - lift) - f * ln]);
        }
        d.line(pts, { fill: 1, width: wdt, joint: 'curve' });
      }
    }
  }

  /** The newer experiments: smoke rings, crystals, frost, a critter, a floating bubble, the lens. */
  function extra(d, kind, u, dur, cx, now) {
    if (kind === 'rings') {                            // smoke rings puffed out, drifting off toward Pip
      for (let j = 0; j < 3; j++) {
        const f = (u - 0.3 - j * 0.45) / 1.3;
        if (f >= 0 && f < 1 && (f < 0.8 || Math.trunc(u * 20) % 2)) {
          const rx = 2 + 4 * f;
          const ry = 1 + 1.6 * f;
          const x = cx - 2 - 26 * f;
          const y = TOP - 6 - 14 * f + Math.sin(f * 6) * 1.5;
          d.ellipse([x - rx, y - ry, x + rx, y + ry], { outline: 1 });
        }
      }
    } else if (kind === 'crystals') {                  // spikes growing up through the liquid, a glint
      const k = smoothstep(Math.min(u / 1.0, 1.0, (dur - u) / 0.5));
      const spikes = [[cx - 3, 70], [cx - 1, 95], [cx + 1, 80], [cx + 3, 110], [cx, 60]];
      spikes.forEach(([bx, ang], j) => {
        const ln = (6 + 4 * rand(j, 3)) * k;
        const a = radians(ang);
        d.line([bx, BOT - 3, bx + Math.cos(a) * ln, BOT - 3 - Math.sin(a) * ln], { fill: 0 });
      });
      if (u > 1.0 && u < 1.6) {
        const r = pyRound(2.5 * bump(u, 1.0, 1.6));
        for (let j = 1; j <= r; j++) {
          for (const [dx, dy] of [[j, 0], [-j, 0], [0, j], [0, -j]]) flip(d, cx + 1 + dx, LIQ + 4 + dy);
        }
      }
    } else if (kind === 'freeze') {                    // frost creeping up the glass, then drips as it thaws
      const k = smoothstep(Math.min(u / 0.7, 1.0, (dur - u) / 0.6));
      const pts = [];
      for (let y = pyRound(BOT - (BOT - TOP) * k); y < BOT - 2; y += 2) {
        for (const side of [-1, 1]) {
          const fx = cx + side * (HW + 1 + pmod(Math.floor(y / 2), 2));
          pts.push([fx, y]);
          if (pmod(Math.floor(y / 2), 3) === 0) pts.push([fx + side, y - 1]);
        }
      }
      if (u > dur - 0.6) pts.push([cx - HW - 1, TOP + 6 + (14 * (u - dur + 0.6)) / 0.6]);   // thawing: a drip running down
      if (pts.length) d.point(pts, { fill: 1 });
    } else if (kind === 'critter') {                   // a little goo blob peeks out, blinks at Pip, ducks
      const k = smoothstep(Math.min((u - 0.2) / 0.3, 1.0, (dur - 0.3 - u) / 0.3));
      if (k > 0.05) {
        const top = TOP - 1 - 9 * k;                   // poking up out of the mouth
        d.chord([cx - 4, top, cx + 4, top + 8], 180, 360, { fill: 1 });
        d.rectangle([cx - 4, top + 4, cx + 4, TOP + 4], { fill: 1 });   // its body, down in the mouth
        const blink = (u > 0.9 && u < 1.0) || (u > 1.5 && u < 1.58);
        for (const ex of [cx - 2, cx + 1]) {           // its eyes, looking left at Pip
          if (blink) d.line([ex - 1, top + 3, ex, top + 3], { fill: 0 });
          else d.rectangle([ex - 1, top + 2, ex, top + 3], { fill: 0 });
        }
      }
    } else if (kind === 'bubble') {                    // a big bubble swells, floats off, pops by Pip's eye
      if (u >= 0.3 && u < 0.9) {                       // swelling at the mouth
        const r = 1 + (3 * (u - 0.3)) / 0.6;
        d.ellipse([cx - r, TOP - 2 - 2 * r, cx + r, TOP - 2], { outline: 1 });
      } else if (u >= 0.9 && u < 2.0) {
        const f = (u - 0.9) / 1.1;
        const x = cx - 14 * f - 4 * Math.sin(f * 3);
        const y = TOP - 10 - 10 * Math.sin(f * 2.4) + Math.sin(u * 7) * 1.5;
        const r = 4 + 0.6 * Math.sin(u * 11);
        d.ellipse([x - r, y - r * 0.9, x + r, y + r * 0.9], { outline: 1 });
        d.point([[x - r * 0.4, y - r * 0.4]], { fill: 1 });   // its highlight
      } else if (u < 2.3) {                            // pop!
        const f = (u - 2.0) / 0.3;
        for (let a = 0; a < 360; a += 45) {
          const c = Math.cos(radians(a));
          const sn = Math.sin(radians(a));
          flip(d, cx - 14 + c * (3 + 5 * f), TOP - 10 + sn * (3 + 5 * f));
        }
      }
    } else if (kind === 'lens') {                      // a magnifying glass slides up to look closer
      const k = smoothstep(Math.min(u / 0.5, 1.0, (dur - u) / 0.5));
      const lx = cx - 1;
      const ly = LIQ + 6 + 30 * (1 - k);
      d.ellipse([lx - 8, ly - 8, lx + 8, ly + 8], { fill: 0, outline: 1 });
      d.ellipse([lx - 7, ly - 7, lx + 7, ly + 7], { outline: 1 });
      d.line([lx + 5, ly + 5, lx + 11, ly + 11], { fill: 1, width: 3 });   // the handle
      for (let j = 0; j < 3; j++) {                    // magnified: big lazy bubbles
        const f = pmod(now * 0.5 + j * 0.33, 1.0);
        const bx = lx - 3 + j * 3;
        const by = ly + 5 - 10 * f;
        if ((bx - lx) ** 2 + (by - ly) ** 2 < 30) d.ellipse([bx - 1.5, by - 1.5, bx + 1.5, by + 1.5], { outline: 1 });
      }
      const wig = Math.sin(now * 6);                   // and a tiny germ wriggling in there
      d.line([lx - 3, ly + wig, lx - 1, ly - wig, lx + 1, ly + wig], { fill: 1 });
    }
  }

  // -- Pip's eyes ------------------------------------------------------------------------------------
  /** 0..1 how hard Pip's studying the tube: spells of close study in the lulls, and the build-up of
   * each experiment -- easing in and out -- but wide open (0) at a pop, a blast or a glow. */
  function focus(now) {
    const [kind, u, dur] = event(now);
    const idle = Math.max(0.0, Math.min(1.0, (Math.sin(now * 0.37) + Math.sin(now * 0.83 + 1.2) - 0.4) / 0.6));
    if (kind === null) return idle;
    const ease = smoothstep(Math.min(u / 0.35, 1.0, (dur - u) / 0.35));
    let k = 0.0;
    switch (kind) {
      case 'dose': k = 0.9 * ease; break;
      case 'foam': k = 0.75 * ease; break;
      case 'shake': k = 0.5 * ease; break;
      case 'pop': k = 0.9 * smoothstep(u / 0.4) * (1 - smoothstep((u - 0.55) / 0.15)); break;   // bracing... then wide
      case 'glow': k = 0.0; break;
      case 'boom': k = 0.0; break;
      case 'rings': k = 0.4 * ease; break;
      case 'crystals': k = 0.7 * ease; break;
      case 'freeze': k = 0.35 * ease; break;
      case 'critter': k = 0.0; break;
      case 'bubble': k = 0.5 * ease * (1 - smoothstep((u - 1.9) / 0.1)); break;
      case 'lens': k = 1.0 * ease; break;
      default: break;
    }
    return k + idle * (1 - ease);
  }

  /** Plain eyes, narrowing as Pip focuses: flat lids closing in from top and bottom into a squint. */
  function eyes(d, x, y, w, h, isRight, now) {
    const k = focus(now);
    if (k > 0.02) lids(d, x, y, w, h, 0.24 * k, 1 - 0.24 * k);
  }

  function pose(now) {   // eyes on the tube; lean in to a dose; follow the stopper; jolt at a blast
    const [kind, u, dur] = event(now);
    let gx = 2 + Math.sin(now * 1.6) * 1.2;            // glancing its way, clear of it
    let gy = 5 + Math.sin(now * 1.1) * 1.5;
    let h = 0.95;
    gx += 1.5 * focus(now);                            // studying it: a little lean toward it
    if (kind === 'shake') {
      gx += Math.sin(u * 38) * 1.2 * bump(u, 0, dur);
    } else if (kind === 'pop') {
      const cap = capAt(kind, u, dur, X);
      const k = bump(u, 0.6, 1.8);
      gx += (cap[0] - X) * 0.25 * k;
      gy += (cap[1] - TOP) * 0.3 * k;
      h += 0.15 * bump(u, 0.6, 1.0);                   // startled wide
    } else if (kind === 'glow') {
      h += 0.08 * bump(u, 0, dur);
    } else if (kind === 'boom') {
      const k = bump(u, 0, 0.7);
      h += 0.15 * k;
      gy -= 3 * k;
      gx -= 3 * k;
    } else if (kind === 'critter') {                   // wait -- is that looking at me?
      const k = bump(u, 0.4, dur - 0.2);
      h += 0.15 * k;
      gx -= 2 * bump(u, 0.4, 0.8);
    } else if (kind === 'freeze') {                    // brr: a shiver
      gx += Math.sin(u * 45) * 0.8 * bump(u, 0.4, dur - 0.3);
    } else if (kind === 'bubble' && u >= 0.9 && u < 2.0) {   // following the bubble over
      const f = (u - 0.9) / 1.1;
      gx -= 4 * f;
      gy -= 3 * Math.sin(f * 2.4);
    } else if (kind === 'bubble' && u >= 2.0 && u < 2.35) {  // it pops right by Pip's eye: a blink
      h -= 0.5 * bump(u, 2.0, 2.35);
    }
    return [gx, gy, h];
  }

  return LC.action('testing', { mood: 'neutral', pose, overlay, eyes });
});
