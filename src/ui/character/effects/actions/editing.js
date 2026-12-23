/*
 * actions/editing — Editing -- Pip at the keyboard, writing.
 * Ported from esplink-mcp-robot src/faces/actions/editing.py (onboard twin: actions/editing.cpp).
 *
 * Two chibi hands work a little keyboard along the bottom; the line being written runs along the
 * top, word by word (runes on a 3x5 grid), a caret riding its end -- solid while typing, blinking
 * while Pip stops to think. Each 12 s stretch replays a fresh script: type / think / delete / typo /
 * cut / save / enter, always ending saved on an empty line.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound, frame } = LC.prim;

  const STRETCH = 12.0;              // s per script (then a fresh one)
  const CPS = 9.0;                   // characters a second, typing
  const CELL = 4;                    // px per character: a 3x5 rune and a 1 px gap
  const LINE = [4, 2];               // where the line starts: x, top y
  const RUNES = [                    // Elder-Futhark-ish runes as 1 px strokes on a 3x5 grid: (x0, y0, x1, y1)
    [[0, 0, 0, 4], [0, 2, 2, 0], [0, 3, 2, 1]],                        // fehu
    [[0, 0, 0, 4], [0, 0, 2, 1], [2, 1, 2, 4]],                        // uruz
    [[0, 0, 0, 4], [0, 1, 2, 2], [2, 2, 0, 3]],                        // thurisaz
    [[0, 0, 0, 4], [0, 0, 2, 1], [0, 2, 2, 3]],                        // ansuz
    [[0, 0, 0, 4], [0, 0, 2, 1], [2, 1, 0, 2], [0, 2, 2, 4]],          // raido
    [[2, 0, 0, 2], [0, 2, 2, 4]],                                      // kaunan
    [[0, 0, 2, 4], [2, 0, 0, 4]],                                      // gebo
    [[0, 0, 0, 4], [0, 0, 2, 1], [2, 1, 0, 2]],                        // wunjo
    [[0, 0, 0, 4], [2, 0, 2, 4], [0, 1, 2, 3]],                        // haglaz
    [[1, 0, 1, 4], [0, 1, 2, 3]],                                      // naudiz
    [[1, 0, 1, 4]],                                                    // isaz
    [[1, 0, 1, 4], [1, 2, 0, 0], [1, 2, 2, 0]],                        // algiz
    [[2, 0, 0, 2], [0, 2, 2, 2], [2, 2, 0, 4]],                        // sowilo
    [[1, 0, 1, 4], [1, 0, 0, 1], [1, 0, 2, 1]],                        // tiwaz
    [[0, 0, 0, 4], [2, 0, 2, 4], [0, 0, 1, 1], [1, 1, 2, 0]],          // ehwaz
    [[0, 0, 0, 4], [0, 0, 2, 1]],                                      // laguz
    [[1, 0, 2, 2], [2, 2, 1, 4], [1, 4, 0, 2], [0, 2, 1, 0]],          // ingwaz
  ];
  const MAX_X = 116;                 // a line this long gets an enter
  const ROWS = [54, 59];             // top y of the keyboard's two rows of keycaps
  const KEYS = [];                   // left x of each keycap (6 px wide, 2 px apart)
  for (let i = 0; i < 12; i++) KEYS.push(17 + 8 * i);
  const SPACE = [41, 86];            // the spacebar, in the bottom row
  // (key x, row) -- keys are compared by value in the original (tuples); here as 'x,row' strings
  const key = (x, row) => `${x},${row}`;
  const BACK = key(105, 0);
  const ENTER = key(105, 1);
  const CTRL = key(17, 1);
  const S_KEY = key(33, 0);
  const keyX = (k) => +k.split(',')[0];
  const HOME = [36, 92];             // x of the left / right hand at rest
  const SCROLL = 0.3;                // s an enter's scroll takes

  // -- the script ------------------------------------------------------------------------------------
  /** The stretch as a list of events [time s, kind, arg], in time order (see editing.py `_script`). */
  const script = LC.memoData(function (s) {
    const indent = (i) => [0, 1, 2, 1][Math.trunc(rand(s, i, 30) * 4)] * CELL;   // code: lines nest
    let x0 = LINE[0] + indent(0);
    const ev = [[0.3, 'indent', Math.floor((x0 - LINE[0]) / CELL)]];
    let t = 0.6;
    let x = x0;
    let i = 0;
    let fresh = true;
    const end = STRETCH - 3.6;       // the longest step (a typo) still leaves room to save + enter

    function word(n, at) {
      for (let k = 0; k < n; k++) {
        const kk = key(KEYS[1 + Math.trunc(rand(s, i, k, 1) * 10)], Math.trunc(rand(s, i, k, 2) * 2));
        const rune = 1 + Math.trunc(rand(s, i, k, 4) * RUNES.length) * 2 + (rand(s, i, k, 5) < 0.3 ? 1 : 0);   // some mirrored
        ev.push([at + (k / CPS) * (0.8 + 0.4 * rand(s, i, k, 3)), 'key', [kk, rune]]);
      }
      return at + n / CPS;
    }

    while (t < end) {
      i += 1;
      const r = rand(s, i, 0);
      const n = 2 + Math.trunc(rand(s, i, 9) * 4);
      if (x + (n + 1) * CELL > MAX_X) {                    // line's full: done with it
        ev.push([t, 'enter', null]);
        x0 = LINE[0] + indent(i);
        ev.push([t + SCROLL, 'indent', Math.floor((x0 - LINE[0]) / CELL)]);
        t = t + SCROLL + 0.25;
        x = x0;
        fresh = true;
      } else if (r < 0.55 || fresh) {                      // a word and a space
        t = word(n, t);
        ev.push([t, 'space', null]);
        t = t + 1 / CPS + 0.05 * rand(s, i, 4);
        x = x + (n + 1) * CELL;
        fresh = false;
      } else if (r < 0.67) {                               // stop and think
        const d = 0.7 + rand(s, i, 5) * 0.9;
        ev.push([t, 'think', d]);
        t += d;
      } else if (r < 0.76 && x > x0 + 5 * CELL) {          // backspace the last word away
        const m = Math.min(n, Math.floor((x - x0) / CELL) - 1);
        for (let k = 0; k < m; k++) ev.push([t + k * 0.07, 'bs', null]);
        t = t + m * 0.07 + 0.15;
        x = x - m * CELL;
      } else if (r < 0.86) {                               // a typo: spotted, fixed
        t = word(n, t);
        ev.push([t + 0.1, 'typo', n]);
        for (let k = 0; k < n; k++) ev.push([t + 0.7 + k * 0.06, 'bs', null]);
        t = word(n, t + 0.75 + n * 0.06);
        ev.push([t, 'space', null]);
        t = t + 1 / CPS + 0.1;
        x = x + (n + 1) * CELL;
      } else if (x > x0 + 6 * CELL) {                      // select the last word or so, cut it
        const m = Math.min(Math.floor((x - x0) / CELL) - 1, n + 1);
        ev.push([t, 'sel', m]);
        ev.push([t + 0.45, 'cut', m]);
        t = t + 0.7;
        x = x - m * CELL;
      } else {                                             // save as you go
        ev.push([t, 'save', null]);
        t += 0.6;
      }
    }
    ev.push([t + 0.1, 'save', null]);                      // end saved, on an empty line
    ev.push([t + 0.65, 'enter', null]);
    return ev.slice().sort((a, b) => a[0] - b[0]);         // stable, like sorted(key=e[0])
  });

  function seedOf(now) {
    return Math.trunc(rand(now.seed || 0, Math.floor(now.t / STRETCH)) * 1e6);
  }

  const caretX = (chars) => LINE[0] + chars.length * CELL;

  /** Replay the script to now -> chars, the scrolling-off line, marks, last event, key, timers. */
  function state(now) {
    const t = pmod(now.t, STRETCH);
    const ev = script(seedOf(now));
    const st = {
      t, chars: [], old: null, typo: 0, sel: 0, key: null, think: null,
      save: null, enter: null, last: null, savex: 0, seltime: null,
    };
    for (const [at, kind, arg] of ev) {
      if (at > t) break;
      st.last = [at, kind];
      if (kind === 'key') {
        st.chars.push(arg[1]);
        st.key = [at, arg[0]];
      } else if (kind === 'space') {
        st.chars.push(0);
        st.key = [at, 'space'];
      } else if (kind === 'bs') {
        st.chars = st.chars.slice(0, -1);
        st.key = [at, BACK];
        st.typo = 0;                                       // fixing it: the squiggle goes
      } else if (kind === 'typo') {
        st.typo = arg;
      } else if (kind === 'sel') {
        st.sel = arg;
        st.seltime = at;
      } else if (kind === 'cut') {
        st.chars = st.chars.slice(0, Math.max(0, st.chars.length - arg));
        st.sel = 0;
        st.key = [at, BACK];
      } else if (kind === 'think') {
        st.think = [at, arg];
      } else if (kind === 'save') {
        st.save = at;
        st.savex = caretX(st.chars);
        st.key = [at, 'save'];
      } else if (kind === 'enter') {
        st.old = st.chars;
        st.chars = [];
        st.enter = at;
        st.typo = 0;
        st.key = [at, ENTER];
      } else if (kind === 'indent') {
        st.chars = new Array(arg).fill(0);
      }
    }
    return st;
  }

  // -- drawing ---------------------------------------------------------------------------------------
  /** Draw rune `code` (index * 2 + mirrored, from 1) with its top-left at (x, y). */
  function rune(d, x, y, code, ink = 1) {
    const idx = Math.floor((code - 1) / 2);
    const mirror = pmod(code - 1, 2);
    for (let [x0, y0, x1, y1] of RUNES[idx]) {
      if (mirror) { x0 = 2 - x0; x1 = 2 - x1; }
      d.line([x + x0, y + y0, x + x1, y + y1], { fill: ink });
    }
  }

  /** One line of runes; a selection inverted, a typo squiggled under; scrolling off, it crumbles. */
  function line(d, chars, y, typo = 0, sel = 0, gone = 0.0) {
    const x0 = LINE[0];
    let top = y;
    if (gone) top -= 9 * smoothstep(gone);
    const n = chars.length;
    if (sel) {                                             // highlighted: a lit band, the runes cut out of it
      d.rectangle([x0 + (n - sel) * CELL - 1, top - 1, x0 + n * CELL - 1, top + 5], { fill: 1 });
    }
    for (let k = 0; k < n; k++) {
      const c = chars[k];
      if (c && (!gone || rand(k, 3) > gone * 1.3)) rune(d, x0 + k * CELL, top, c, sel && k >= n - sel ? 0 : 1);
    }
    if (typo) {                                            // a squiggle under the bad word
      const pts = [];
      for (let x = x0 + (n - typo) * CELL; x < x0 + n * CELL - 1; x++) pts.push([x, top + 6 + pmod(Math.floor(x / 2), 2)]);
      d.point(pts, { fill: 1 });
    }
  }

  /** A chibi hand from above-front: a rounded back, four fingers (one dipping), a tucked thumb. */
  function hand(d, cx, cy, left, finger) {
    const thumb = cx + (left ? 7 : -7);
    d.rounded_rectangle([thumb - 2, cy - 2, thumb + 2, cy + 3], { radius: 2, fill: 1 });
    d.rounded_rectangle([cx - 7, cy - 6, cx + 7, cy], { radius: 3, fill: 1 });
    for (let k = 0; k < 4; k++) {
      const fx = cx - 6 + k * 4 + (left ? 1 : -1) * 0;
      const dip = k === finger ? 2 : 0;
      d.rounded_rectangle([fx - 1, cy - 2 + dip, fx + 1, cy + 3 + dip], { radius: 1, fill: 1 });
      if (k < 3) d.line([fx + 2, cy - 1, fx + 2, cy + 3 + dip], { fill: 0 });   // the gap between fingers
    }
  }

  /** A keyboard slab: a rounded body, two rows of slim keycaps and a spacebar; a pressed key sinks. */
  function keyboard(d, pressed) {
    d.rounded_rectangle([13, 51, 114, 66], { radius: 3, outline: 1 });
    const caps = [];
    for (let row = 0; row < 2; row++) {
      for (const x of KEYS) if (!(row && SPACE[0] <= x && x < SPACE[1])) caps.push([key(x, row), x, x + 5, row]);
    }
    caps.push(['space', SPACE[0], SPACE[1], 1]);
    for (const [k, a, b, row] of caps) {
      const y = ROWS[row];
      if (pressed.has(k)) d.line([a, y + 2, b, y + 2], { fill: 1 });   // pressed: sunk to a sliver
      else d.rectangle([a, y, b, y + 1], { fill: 1 });
    }
  }

  /** [keys down now, left hand x, right hand x, pressing finger left, right] from the key under way. */
  function press(st) {
    const t = st.t;
    const k0 = st.key;
    const pressed = new Set();
    let lx = HOME[0];
    let rx = HOME[1];
    let lf = -1;
    let rf = -1;
    if (k0 && t - k0[0] < 0.11) {
      const k = k0[1];
      if (k === 'space') {
        pressed.add('space');
      } else if (k === 'save') {
        pressed.add(CTRL);
        pressed.add(S_KEY);
        lx = HOME[0] - 4;
        lf = 1;
      } else {
        pressed.add(k);
        const kx = keyX(k);
        // tuple assignment: the finger is picked against the hand's x BEFORE it moves
        if (kx + 3 < 64) {
          lf = Math.min(3, Math.max(0, Math.trunc((kx + 3 - lx + 8) / 4)));
          lx = HOME[0] + (kx + 3 - HOME[0]) * 0.45;
        } else {
          rf = Math.min(3, Math.max(0, Math.trunc((kx + 3 - rx + 8) / 4)));
          rx = HOME[1] + (kx + 3 - HOME[1]) * 0.45;
        }
      }
    }
    return [pressed, lx, rx, lf, rf];
  }

  function overlay(d, W, H, now) {
    const img = frame(d);
    if (!img) return;
    const st = state(now);
    const t = st.t;
    const chars = st.chars;
    if (st.old !== null && t - st.enter < SCROLL) {        // the finished line scrolling off
      line(d, st.old, LINE[1], 0, 0, (t - st.enter) / SCROLL);
    }
    const drop = st.enter !== null ? 1 - smoothstep((t - st.enter) / SCROLL) : 0.0;
    const y = LINE[1] + pyRound(6 * drop);                 // the fresh line slides up into place
    line(d, chars, y, st.typo, st.sel);
    const cx = caretX(chars);
    const typing = st.last && ['key', 'space', 'bs'].includes(st.last[1]) && t - st.last[0] < 0.4;
    if (typing || pmod(Math.trunc(t * 2.2), 2) === 0) {    // solid while typing, blinking at rest
      d.line([cx, y - 1, cx, y + 5], { fill: LC.ACCENT });
    }
    if (st.save !== null && t - st.save < 0.7) {           // the saved tick pops up and fades
      const u = (t - st.save) / 0.7;
      const bx = Math.min(st.savex + 5, 120);
      const by = LINE[1] + 3 - 3 * smoothstep(u * 2);
      if (u < 0.75 || pmod(Math.trunc(u * 20), 2)) d.line([bx, by, bx + 2, by + 2, bx + 6, by - 3], { fill: 1 });
    }
    const [pressed, lx, rx, lf, rf] = press(st);
    keyboard(d, pressed);
    const rest = st.think === null || t > st.think[0] + st.think[1] ? 0 : 1;   // resting hands lift a touch
    const lay = LC.newImage('1', [W, H]);                  // hands on their own layer: rimmed in black
    const g = lay.draw;
    for (const [hx, left, f] of [[lx, true, lf], [rx, false, rf]]) hand(g, hx, 51 - rest + (f >= 0 ? 1 : 0), left, f);
    img.paste(0, [0, 0], lay.filter(LC.MaxFilter(3)));
    img.paste(1, [0, 0], lay);
  }

  /** Eyes follow the caret; drift up and away thinking; squint at a typo; nod on a save. */
  function pose(now) {
    const st = state(now);
    const t = st.t;
    let gx = (caretX(st.chars) - 64) * 0.09;
    let gy = -3.0;
    let h = 0.85;
    if (st.think && t < st.think[0] + st.think[1]) {
      const u = t - st.think[0];
      const d = st.think[1];
      const k = smoothstep(Math.min(u / 0.25, 1.0, (d - u) / 0.25));
      gx = gx * (1 - k) - 7 * k;
      gy = gy - 3 * k;
    }
    if (st.typo) h -= 0.25;
    if (st.save !== null && t - st.save < 0.5) gy += 2.5 * Math.sin((Math.PI * (t - st.save)) / 0.5);
    return [gx, gy, h];
  }

  return LC.action('editing', { mood: 'focused', pose, overlay });
});
