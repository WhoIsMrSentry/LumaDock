/*
 * actions/searching — Searching -- Pip hunting for its cat in the dark, with a flashlight.
 * Ported from esplink-mcp-robot src/faces/actions/searching.py (onboard twin: actions/searching.cpp).
 *
 * The panel is a dark room; a pool of light glides along the walls either side of Pip's eyes --
 * hugging the wall, or arcing over/under the eyes to cross the room -- and only what the light falls
 * on can be seen. At each spot it circles, searching, and spirals in onto whatever is there. Each
 * 17 s search is a story of stops (empty, junk, hmm, sweep, recheck, eyes, dim, fake, found); one
 * search in three ends with the find. Every figure is generated (a mirrored identicon blob).
 * Stateless: every search, stop and object is hashed off the clock.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound, frame, roundedRect } = LC.prim;

  const _W = 128;
  const _H = 64;
  const _CYCLE = 17.0;                                     // s per search
  const _HOLD = {
    empty: 1.5, junk: 2.0, hmm: 2.0, sweep: 2.4, recheck: 2.0, eyes: 2.3,
    dim: 2.2, fake: 2.0, found: 3.0,
  };   // s each kind of stop is held (before fit)
  const _PICK = [['empty', 0.08], ['junk', 0.36], ['hmm', 0.08], ['sweep', 0.08], ['recheck', 0.08],
    ['eyes', 0.06], ['dim', 0.1], ['fake', 0.16]];
  const _FIND_EVERY = 3;                                   // one search in each run of this many ends with the find
  const _SPOTS = [[12, 13], [12, 32], [12, 51], [115, 13], [115, 32], [115, 51]];   // the walls either side of the eyes
  const _R = 11;                                           // light radius
  const _EYES = 0.9;                                       // Pip's eyes, a touch smaller: more room to search
  const _ICON = 1.4;                                       // the cat / coin, scaled up to read in the bigger light
  const _CLOSE = 1.0;                                      // s the light takes to spiral in onto a thing
  const _FINDS = ['junk', 'fake', 'eyes', 'found'];       // stops where something turns up
  const _HIDES = { fake: 'coin', found: 'cat' };          // what a stop hides in the dark (junk: its own random thing)

  const spotIndex = (sp) => _SPOTS.findIndex((q) => q[0] === sp[0] && q[1] === sp[1]);

  /**
   * A stop's kind: never the same twice running, and never two empty-handed stops in a row (nor an
   * empty-handed start) -- so something turns up about every 3 s.
   */
  function _pick(c, i, last) {
    const need = last === null || !_FINDS.includes(last);
    for (let tries = 0; tries < 6; tries++) {
      let u = rand(c, 2, i, tries);
      let k = null;
      for (const [kk, p] of _PICK) {
        k = kk;
        if (u < p) break;
        u -= p;
      }
      if (k !== last && (_FINDS.includes(k) || !need)) return k;
    }
    return last === 'junk' ? 'fake' : 'junk';
  }

  /**
   * [[start, end, kind, spot, travel s, junk seed], ...] for search c: 5-6 stops (~3 s each); one
   * search in three ends with the find, the rest just keep looking.
   */
  const _story = LC.memoData(function (c) {
    const n = 5 + Math.trunc(rand(c, 1) * 2);
    const kinds = [];
    for (let i = 0; i < n - 1; i++) kinds.push(_pick(c, i, kinds.length ? kinds[kinds.length - 1] : null));
    const finds = pmod(c, _FIND_EVERY) === Math.trunc(rand(Math.floor(c / _FIND_EVERY), 31) * _FIND_EVERY);   // once per run
    kinds.push(finds ? 'found' : _pick(c, n - 1, kinds[kinds.length - 1]));
    const spots = [];
    let s = Math.trunc(rand(c, 3) * 6);
    for (let i = 0; i < n; i++) {
      if (kinds[i] === 'eyes') {                           // the cat is always on the other wall
        const last = spots.length ? spotIndex(spots[spots.length - 1]) : s;
        s = (last < 3 ? 3 : 0) + Math.trunc(rand(c, 8, i) * 3);
      }
      spots.push(_SPOTS[s]);
      s = pmod(s + 1 + Math.trunc(rand(c, 4, i) * 5), 6);   // never the same spot twice running
    }
    const cross = spots.map((sp, i) => i === 0 || ((spots[i - 1][0] < 64) !== (sp[0] < 64)));   // the first may cross
    const travel = cross.map((x, i) => (x ? 1.6 + 0.4 * rand(c, 9, i) : 0.9 + 0.3 * rand(c, 9, i)));
    const keep = kinds[n - 1] === 'found' ? _HOLD.found : 0.0;   // the find keeps its time; the rest stretch to fit
    let sumT = 0;
    for (const v of travel) sumT += v;
    let sumH = 0;
    for (const k of kinds) if (k !== 'found') sumH += _HOLD[k];
    const fit = (_CYCLE - sumT - keep) / sumH;
    const out = [];
    let t = 0.0;
    kinds.forEach((k, i) => {
      const end = t + travel[i] + _HOLD[k] * (k === 'found' ? 1.0 : fit);
      out.push([t, end, k, spots[i], travel[i], [c, 5, i]]);   // last: the seed of its random thing
      t = end;
    });
    return out;
  }, 16);

  /** [search, stop index, the stop, seconds into it]. */
  function _stop(now) {
    const c = Math.trunc(now / _CYCLE);
    const t = pmod(+now, _CYCLE);
    const st = _story(c);
    let i = st.findIndex((s) => t < s[1]);
    if (i < 0) i = st.length - 1;
    return [c, i, st[i], t - st[i][0]];
  }

  function _prevSpot(c, i) {
    if (i) return _story(c)[i - 1][3];
    const p = _story(c - 1);
    return p[p.length - 1][3];
  }

  /** Ease in and out: a smooth, unhurried swing. */
  const _glide = (u) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1.0, Math.max(0.0, u)));

  /**
   * e of the way from wall spot p to q: bowing out along the wall, or arcing round over/under the eyes
   * to cross the room (a quadratic curve through a control point).
   */
  function _path(p, q, e) {
    const [px, py] = p;
    const [qx, qy] = q;
    let cx;
    let cy;
    if ((px < 64) === (qx < 64)) {
      cx = px + (px < 64 ? -5 : 5);
      cy = (py + qy) / 2;
    } else {
      cx = 64;
      cy = py + qy < 64 ? -8 : 72;
    }
    const w0 = (1 - e) ** 2;
    const w1 = 2 * (1 - e) * e;
    const w2 = e * e;
    return [w0 * px + w1 * cx + w2 * qx, w0 * py + w1 * cy + w2 * qy];
  }

  /** [x, y, radius, brightness: 0 off / 1 dim / 2 full]. */
  function _light(now) {
    const [c, i, st, u] = _stop(now);
    const [t0, t1, kind, [sx, sy], tr] = st;
    const hold = t1 - t0 - tr;
    const prev = _prevSpot(c, i);
    const e = kind === 'eyes' ? _glide((u - 0.7) / 0.45) : _glide(u / tr);   // eyes: the light waits, then swings over
    let [x, y] = _path(prev, [sx, sy], e);
    let r = _R;
    let lvl = 2;
    const h = u - (kind === 'eyes' ? 1.15 : tr);
    if (h > 0) {
      const ramp = _glide(h / 0.5) * _glide((hold - h) / 0.5);   // ease into the search pattern and back out of it
      if (kind === 'empty' || kind === 'junk' || kind === 'fake' || kind === 'found') {   // circle, spiralling in on a find
        const close = kind === 'empty' ? 1.0 : 1 - _glide(h / _CLOSE);
        const a = h * 2.0;
        x += ramp * close * 5.0 * Math.sin(a);
        y += ramp * close * 3.5 * (1 - Math.cos(a)) * (sy < 32 ? 1 : -1);
      } else if (kind === 'hmm') {                         // wandering, not really looking
        x += 5 * Math.sin(h * 1.1) * ramp;
        y += 3 * Math.sin(h * 1.6) * ramp;
      } else if (kind === 'sweep') {                       // down the wall and back, slowly
        y += ((sy < 40 ? 52 : 12) - sy) * (0.5 - 0.5 * Math.cos(2 * Math.PI * Math.min(1.0, h / hold)));
      } else if (kind === 'recheck' && h / hold > 0.3 && h / hold < 0.8) {   // starts to leave... comes back
        const other = _SPOTS[(spotIndex([sx, sy]) + 3) % 6];
        [x, y] = _path([sx, sy], other, Math.sin((Math.PI * (h / hold - 0.3)) / 0.5) * 0.25);
      } else if (kind === 'dim') {
        const f = h / hold;
        if (f > 0.15 && f < 0.75) {                        // batteries sag; Pip shakes the flashlight
          lvl = 1;
          r = _R - 1;
          if (f > 0.4) {
            x += 1.5 * Math.sin(now * 18);
            y += 1.2 * Math.sin(now * 15);
          }
        } else if (f >= 0.75 && f < 0.85) {
          r = _R + 1;                                      // and it comes back bright
        }
      }
    }
    if (kind === 'found') r += 2 * _glide((h - _CLOSE + 0.3) / 0.5);   // found: the light widens onto the cat
    x += 0.35 * Math.sin(now * 2.1);                       // a slow hand-held drift
    y += 0.3 * Math.sin(now * 2.7);
    const flick = rand(c, 6) < 0.45 && i === Math.trunc(rand(c, 7) * (_story(c).length - 1));
    if (flick && u > tr + 0.3 && u < tr + 0.65 && pmod(Math.trunc((u - tr) * 14), 3) !== 2) lvl = 0;
    return [x, y, r, lvl];
  }

  function pose(now) {
    now.store.clock = +now;                                // the original's _clock[0]
    const [, , st, u] = _stop(now);
    const [t0, t1, kind, [sx, sy], tr] = st;
    const hold = t1 - t0 - tr;
    const h = u - tr;
    const [lx, ly, , lvl] = _light(now + 0.25);            // the eyes follow the light, a touch ahead of it
    const gx = (lx - 64) * 0.08;
    const gy = (ly - 32) * 0.12;
    if (_light(now)[3] === 0) return [gx, gy, 0.15];       // the light died: blink
    const early = _caught(now);
    if (early) return [(early[0] - 64) * 0.08, (early[1] - 32) * 0.12, 1.12];   // stumbled onto something early
    if (kind === 'eyes') {
      if (u < 0.25) return [gx, gy, 0.85];
      const sgx = (sx - 64) * 0.08;
      const sgy = (sy - 32) * 0.12;
      if (u < 1.6) return [sgx + 0.6 * Math.sin(now * 30), sgy, 1.12];   // startled: wide, a nervous tremble
      return [gx, gy, 0.65];                               // ...gone. huh?
    }
    if (h < 0) return [gx, gy, 0.85];
    if (kind === 'junk') {                                 // lean in, squint... nope
      const sq = 1.0 - 0.4 * smoothstep(Math.min(1.0, Math.max(0.0, (h - _CLOSE) / 0.3)));
      const shake = h > hold - 0.45 ? 2.0 * Math.sin(h * 22) : 0.0;
      return [gx + shake, gy, sq];
    }
    if (kind === 'hmm') return [-gx * 0.6, -6.0, 0.8];    // look up and away, thinking
    if (kind === 'recheck') return [gx, gy, h / hold > 0.3 && h / hold < 0.9 ? 0.6 : 0.85];
    if (kind === 'dim') return [gx, gy, lvl === 1 ? 0.75 : 0.9];
    const f = _CLOSE;                                      // fake / found: the light has spiralled in -- there it is
    if (kind === 'fake') {                                 // oh! ...aw
      return h < f ? [gx, gy, 0.85] : h < f + 0.4 ? [gx, gy, 1.08] : [gx, gy + 2, 0.55];
    }
    if (kind === 'found') {
      return h < f ? [gx, gy, 0.85] : [gx, gy - 1.5 * Math.abs(Math.sin((h - f) * 6)) * (h < f + 1.0 ? 1 : 0), 1.08];
    }
    return [gx, gy, kind !== 'sweep' ? 0.85 : 0.9];
  }

  /**
   * primitives.rand exactly as CPython >= 3.12 computes it: its sum() of floats is Neumaier-compensated,
   * so the phase can differ from LC.prim.rand's plain sum in the last bit (-> ~1e-10 in the result).
   * Harmless everywhere except where a rand is folded back into a seed (the sprite below: *9973, then
   * *12.9898*43758 again), which blows that bit up into a different figure.
   */
  const _NOISE = [12.9898, 78.233, 37.719, 51.07, 19.33];
  function _randPy(...xs) {
    const n = Math.min(xs.length, _NOISE.length);
    let s = n ? +xs[0] * _NOISE[0] : 0;
    let c = 0;
    for (let i = 1; i < n; i++) {
      const x = +xs[i] * _NOISE[i];
      const t = s + x;
      c += Math.abs(s) >= Math.abs(x) ? (s - t) + x : (x - t) + s;
      s = t;
    }
    if (c && Number.isFinite(c)) s += c;
    const v = Math.sin(s) * 43758.5453;
    return ((v % 1) + 1) % 1;
  }

  /**
   * A random little figure, as [dx, dy] pixel offsets: a 5-7 tall half-grid of coin flips (denser down
   * the middle), mirrored into a symmetric blob, lone pixels dropped. Too sparse or too solid -> roll again.
   */
  const _sprite = LC.memoData(function (seed, tries = 0) {
    const k = _randPy(...seed) * 9973 + tries * 31.7;      // fold the seed: rand only reads its first 5 inputs
    const h = 5 + Math.trunc(_randPy(k, 1) * 3);
    const half = 3 + Math.trunc(_randPy(k, 2) * 2);
    const p = 0.35 + 0.2 * _randPy(k, 3);
    let grid = [];
    for (let y = 0; y < h; y++) {
      const row = [];
      for (let x = 0; x < half; x++) row.push(_randPy(k, 4, y, x) < p + 0.15 * (x === half - 1 ? 1 : 0));
      grid.push(row.concat(row.slice(0, -1).reverse()));   // mirror about the centre column
    }
    if (_randPy(k, 5) < 0.3) {                                // some lie on their side
      grid = grid[0].map((_, x) => grid.map((row) => row[x]));
    }
    const gh = grid.length;
    const gw = grid[0].length;
    const on = (x, y) => y >= 0 && y < gh && x >= 0 && x < gw && grid[y][x];
    const pts = [];
    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        if (grid[y][x] && (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1))) {
          pts.push([x - Math.floor(gw / 2), y - Math.floor(gh / 2)]);
        }
      }
    }
    if ((pts.length >= 9 && pts.length <= 0.7 * gh * gw) || tries > 8) return pts;
    return _sprite(seed, tries + 1);
  });

  /** A small silhouette, cut black out of the light. */
  function _icon(d, x, y, name, now = 0.0) {
    x = pyRound(x);
    y = pyRound(y);
    const s = _ICON;
    const P = (dx, dy) => [x + dx * s, y + dy * s];        // icon units -> px, scaled up
    if (Array.isArray(name)) {                             // a generated thing, each pixel a 2x2 block
      const pts = [];
      for (const [dx, dy] of _sprite(name)) {
        const px = x + 2 * dx;
        const py = y + 2 * dy;
        pts.push(px, py, px + 1, py, px, py + 1, px + 1, py + 1);
      }
      d.point(pts, { fill: 0 });
    } else if (name === 'cat') {                           // head, ears, shining eyes, a :3, whiskers
      const tw = pmod(+now, 2.7) < 0.12 ? 1 : 0;           // now and then an ear flicks
      d.ellipse([...P(-6, -3), ...P(6, 5)], { fill: 0 });                             // head
      d.polygon([P(-6, 0), P(-5 - tw, -8 + tw), P(-1, -3)], { fill: 0 });             // ears
      d.polygon([P(6, 0), P(5, -8), P(1, -3)], { fill: 0 });
      if (pmod(+now, 3.2) > 0.15) {                        // eyes shining back, a slow blink now and then
        d.ellipse([...P(-4, 0), ...P(-2, 2)], { fill: 1 });
        d.ellipse([...P(2, 0), ...P(4, 2)], { fill: 1 });
      } else {
        d.line([P(-4, 1), P(-2, 1)], { fill: 1 });
        d.line([P(2, 1), P(4, 1)], { fill: 1 });
      }
      d.line([P(-2, 3), P(-1, 4), P(0, 3), P(1, 4), P(2, 3)], { fill: 1 });          // the :3 mouth
      for (const sgn of [-1, 1]) {                         // whiskers, reaching out across the light
        d.line([P(sgn * 6, 2), P(sgn * 9, 1)], { fill: 0 });
        d.line([P(sgn * 6, 3), P(sgn * 9, 4)], { fill: 0 });
      }
    } else if (name === 'coin') {
      d.ellipse([...P(-2.5, -2.5), ...P(2.5, 2.5)], { outline: 0, width: 2 });
    }
  }

  /**
   * [[stop index, x, y, thing]]: everything this search hides in the dark, there all along -- the
   * light only reveals it, so things slide into and out of view as the light passes.
   */
  function _hidden(c) {
    const out = [];
    _story(c).forEach(([, , kind, [sx, sy], , junk], j) => {
      if (kind === 'junk') out.push([j, sx, sy, junk]);
      else if (Object.prototype.hasOwnProperty.call(_HIDES, kind)) out.push([j, sx, sy, _HIDES[kind]]);
    });
    return out;
  }

  /**
   * [[x, y, thing]] in the room right now: this search's, plus the last one's final thing while the
   * light is still leaving it (so it slides out of the light rather than vanishing).
   */
  function _things(c, i, tr, u) {
    const at = new Map();                                  // one thing per spot: the next one due there, else the last found
    for (const [j, x, y, th] of _hidden(c)) {
      const key = `${x},${y}`;
      const k = at.get(key);
      if (k === undefined || (k[0] < i && i <= j) || (j < i && k[0] < j)) at.set(key, [j, th, x, y]);
    }
    const out = [];
    for (const [, th, x, y] of at.values()) out.push([x, y, th]);
    if (i === 0 && u < tr) {
      const prev = _hidden(c - 1);
      if (prev.length) {
        const last = prev[prev.length - 1];
        if (last[0] === _story(c - 1).length - 1 && out.every(([x, y]) => !(x === last[1] && y === last[2]))) {
          out.push([last[1], last[2], last[3]]);
        }
      }
    }
    return out;
  }

  /** [x, y] of a thing the light has stumbled onto before reaching its stop -- an early find -- else null. */
  function _caught(now) {
    const [c, i] = _stop(now);
    const [x, y, r, lvl] = _light(now);
    if (!lvl) return null;
    for (const [j, hx, hy] of _hidden(c)) {
      if (j > i && Math.hypot(hx - x, hy - y) < r - 3) return [hx, hy];
    }
    return null;
  }

  /** A filled disc of radius R about the pixel (cx, cy) -- lights pixels whose centres fall inside. */
  function _disc(d, cx, cy, R, fill) {
    if (!(R > 0)) return;
    d.ellipse([cx - R + 0.5, cy - R + 0.5, cx + R - 0.5, cy + R - 0.5], { fill });
  }

  /** Per-play scratch layers (rebuilt if the device scale changes). */
  function _layers(store) {
    if (!store.pool || store.pool.scale !== LC.FRAME.scale) {
      store.pool = LC.newImage('1', [_W, _H], 0, { persistent: true });
      store.cut = LC.newImage('1', [_W, _H], 0, { persistent: true });
    }
    return store;
  }

  /** The light as a layer: the pool with a soft rim, whatever's there cut out of it. */
  function _scene(L, now) {
    const [c, i, st, u] = _stop(now);
    const [, , kind, [sx, sy], tr] = st;
    const [x, y, r, lvl] = _light(now);
    let m = L.pool.clear();
    if (lvl) {
      if (lvl === 2) {                                     // crisp core, a soft 1px rim (was a 50% Bayer rim)
        _disc(m.draw, x, y, r + 0.7, LC.alpha(1, 0.5));
        _disc(m.draw, x, y, r - 0.5, 1);
      } else {                                             // weak batteries: a thin pool (was a 30% Bayer grain)
        _disc(m.draw, x, y, r, LC.alpha(1, 0.3));
      }
      const cut = L.cut.fill(1);
      for (const [hx, hy, thing] of _things(c, i, tr, u)) _icon(cut.draw, hx, hy, thing, now);   // hidden in the dark
      if (kind === 'eyes' && u > 1.1 && u < 1.7) _icon(cut.draw, sx, sy, 'cat', now);   // caught for a blink before it bolts
      m = LC.chops.multiply(m, cut);
    }
    if (kind === 'eyes' && u > 0.15 && u < 1.1 && !(u > 0.5 && u < 0.6)) {   // glowing eyes in the dark, blinking once
      m.draw.point([[sx - 2, sy - 1], [sx + 2, sy - 1]], { fill: 1 });
    }
    return m;
  }

  /** '?' / '!' marks and the glints, drawn crisp on top of the light. */
  function _marks(d, now) {
    const [, , st, u] = _stop(now);
    const [, , kind, spot, tr] = st;
    let [sx, sy] = spot;
    const h = u - tr;
    const f = h - _CLOSE;                                  // s since the light closed in on the thing
    let mark = null;
    let a = 0;
    if (kind === 'hmm' && h > 0.3) {
      mark = '?';
      [sx, sy] = _light(now);
      a = h - 0.3;
    } else if (kind === 'eyes' && u > 0.25 && u < 0.75) {
      mark = '!';
      a = u - 0.25;
    } else if (kind === 'eyes' && u > 1.75) {
      mark = '?';
      a = u - 1.75;
    } else if (kind === 'fake' && f > 0 && f < 0.5) {
      mark = '!';
      a = f;
    } else if (kind === 'found' && f > 0) {
      mark = '!';
      a = f;
    }
    if ((kind === 'found' || kind === 'fake') && f > 0 && (kind === 'found' || f < 0.5)) {
      const k = pmod(Math.trunc(f * 6), 2);                // a glint, twinkling just outside the light
      for (let g = 0; g < 4; g++) {
        const ang = (Math.PI / 4) * (2 * g + k);
        const r0 = _R + 2;
        const r1 = _R + 4 + k;
        d.line([[sx + r0 * Math.cos(ang), sy + r0 * Math.sin(ang)],
          [sx + r1 * Math.cos(ang), sy + r1 * Math.sin(ang)]], { fill: 1 });
      }
    }
    if (mark === null) return;
    const rise = 3 * (1 - smoothstep(Math.min(1.0, a / 0.2)));   // it pops up into place
    const mx = pyRound(sx) - 1;
    const my = (sy < 32 ? sy + _R + 4 : sy - _R - 14) + rise;    // in the light's own column
    if (mark === '!') {
      d.rectangle([mx, my, mx + 1, my + 6], { fill: 1 });
      d.rectangle([mx, my + 8, mx + 1, my + 9], { fill: 1 });
    } else {
      d.arc([mx - 2, my, mx + 4, my + 6], 200, 90, { fill: 1, width: 2 });
      d.line([[mx + 1, my + 6], [mx + 1, my + 7]], { fill: 1, width: 2 });
      d.rectangle([mx, my + 9, mx + 1, my + 10], { fill: 1 });
    }
  }

  /** eyes | (light & ~halo): the light and marks slip behind the eyes with a pixel of dark margin. */
  function overlay(d, W, H, now) {
    const img = frame(d);
    if (!img) return;
    const layer = _scene(_layers(now.store), now);
    _marks(layer.draw, now);                               // layer = scene | marks
    const halo = img.filter(LC.MaxFilter(3));              // the eyes grown by 1px
    img.paste(1, [0, 0], LC.chops.subtract(layer, halo));
  }

  function _mood(t) {
    const [, , st, u] = _stop(t);
    const [, , kind, , tr] = st;
    if (kind === 'found' && u > tr + _CLOSE) return 'happy';
    if ((kind === 'eyes' && u > 0.25 && u < 1.6) || _caught(t)) return 'surprised';
    return 'attentive';
  }

  /** Pip's eyes a little smaller (more room to search), still wearing the mood's lids. */
  function eyes(d, x, y, w, h, right, now) {
    d.rectangle([x - 2, y - 2, x + w + 2, y + h + 2], { fill: 0 });
    const sw = w * _EYES;
    const sh = h * _EYES;
    const sx = right ? x : x + w - sw;                     // shrink toward the nose: the gap keeps its size
    const sy = y + (h - sh) / 2;
    const r = Math.min(sw, sh) / 3;
    roundedRect(d, sx, sy, sw, sh, r, 1);
    const m = LC.get('moods', _mood(+now));
    if (m && m.paint) m.paint(d, sx, sy, sw, sh, r, right);
  }

  // the face follows the story: the mood fn gets the face; its engine clock is the original's _clock[0]
  const mood = (face) => _mood(face && Number.isFinite(+face._now) ? +face._now : 0);

  return LC.action('searching', { mood, pose, overlay, eyes });
});
