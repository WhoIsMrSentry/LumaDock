/*
 * LumaDock character engine — core.
 *
 * A dependency-free port of the shared pieces of HamzaYslmn/esplink-mcp-robot `src/faces`
 * (spec.py, primitives.py, painters.py, _registry.py) plus a "pocket PIL" that speaks the
 * ImageDraw / Image / ImageChops vocabulary the original effects are written in, but renders
 * vectors onto Canvas 2D instead of a 1-bit 128x64 bitmap.
 *
 *   - Every effect draws in the original 128x64 virtual face space; a Surface maps that space onto
 *     an offscreen canvas at device resolution with setTransform (scale = px per virtual pixel).
 *   - fill=1 paints with the palette's eye colour ('accent' paints with the accent colour);
 *     fill=0 carves (destination-out) — the 1-bit "black" of lids, pupils and holes.
 *   - flip()/XOR uses the canvas 'xor' composite on the alpha of the face layer (lit^lit = dark).
 *   - Bayer dither becomes real alpha: 'L' surfaces keep grey as alpha, halftone() is identity.
 *   - Frame read-back (crop/paste/offset/invert/...) works on the offscreen canvases.
 *   - Simulations draw low-res typed-array grids (Grid) that are upscaled smoothly.
 *
 * UMD: works as a browser <script> (window.LumaCharacter) and via require() in Node.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LumaCharacter = Object.assign(root.LumaCharacter || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const W = 128;
  const H = 64;
  const TAU = Math.PI * 2;

  // ------------------------------------------------------------------ registry
  /** The curated order of every folder (each folder's __init__.py `_ORDER`). */
  const ORDER = Object.freeze({
    moods: Object.freeze([
      'alert', 'attentive', 'standby',
      'happy', 'lovely', 'kawaii', 'cat', 'awe', 'cool',
      'focused', 'wired', 'chill',
      'sad', 'gloomy', 'worried', 'nervous', 'despair', 'scared', 'frozen', 'tired', 'sleepy',
      'angry', 'furious', 'devil', 'suspicious', 'skeptical',
      'surprised', 'dumb', 'confused', 'disoriented', 'bored', 'dead', 'ghost',
      'neutral',
    ]),
    gestures: Object.freeze([
      'blink', 'double_blink', 'wink_left', 'wink_right',
      'look_left', 'look_right', 'look_up', 'look_down', 'blink_down', 'blink_up',
      'scan', 'scan_sweep',
    ]),
    reactions: Object.freeze([
      'nod', 'refuse', 'acknowledge',
      'laugh', 'excited', 'pop', 'shiver', 'roll', 'squint', 'cross_eyes',
    ]),
    actions: Object.freeze([
      'thinking', 'scanning', 'searching', 'processing',
      'working', 'editing', 'debugging', 'building', 'testing', 'deploying',
      'connecting', 'ping_pong', 'listening', 'waiting',
      'judge',
      'glitch',
    ]),
    vibes: Object.freeze([
      'matrix', 'warp', 'recording', 'ascii_morph', 'pixel_decay', 'emp_pulse',
      'cylon', 'blackhole', 'supernova_pulsar', 'solarflare',
      'boot_draw', 'barcode_scan', 'target_lock', 'target_release', 'thermal_scan',
      'defrag_blocks', 'energy_blast', 'nuke', 'game_of_life', 'tesseract', 'quantum',
      'jackpot', 'dice_roll', 'snake',
      'naruto_eyes',
      'campfire', 'rain_window', 'snore', 'smoking', 'zen', 'overheated',
    ]),
    widgets: Object.freeze([
      'clock', 'weather', 'now_playing', 'notif_badge',
      'battery_gauge',
      'cc_usage',
      'sponsor',
    ]),
  });
  const TYPES = Object.freeze(Object.keys(ORDER));
  /** The two dispatch pools the engine plays from (spec.py: three mechanics, six folders). */
  const MECHANIC = Object.freeze({
    moods: 'mood', gestures: 'move', reactions: 'move', actions: 'loop', vibes: 'loop', widgets: 'loop',
  });

  const registry = {};
  for (const t of TYPES) registry[t] = new Map();

  function register(def) {
    if (!def || !def.type || !def.name) throw new Error('LumaCharacter.register: effect needs {type, name}');
    if (!registry[def.type]) throw new Error(`LumaCharacter.register: unknown type ${def.type}`);
    registry[def.type].set(def.name, def);
    return def;
  }

  function lookup(name) {
    const n = String(name || '').toLowerCase();
    for (const t of TYPES) {
      const def = registry[t].get(n);
      if (def) return def;
    }
    return null;
  }

  function get(type, name) {
    return registry[type] ? registry[type].get(String(name || '').toLowerCase()) || null : null;
  }

  /** Every registered name, grouped by folder, in curated order (unlisted extras last). */
  function catalog() {
    const out = {};
    for (const t of TYPES) {
      const listed = ORDER[t].filter((n) => registry[t].has(n));
      const extra = [...registry[t].keys()].filter((n) => !ORDER[t].includes(n));
      out[t] = listed.concat(extra);
    }
    return out;
  }

  // spec.py dataclasses -> plain frozen objects with the same field names / defaults
  function mood(name, o = {}) {
    return Object.freeze({
      type: 'moods', name,
      dw: o.dw || 0, dh: o.dh || 0, tilt: o.tilt || 0, sway: o.sway || null, bias: o.bias || 0,
      bright: o.bright == null ? null : o.bright, bare: !!o.bare, still: !!o.still,
      paint: o.paint || null, decor: o.decor || null,
    });
  }
  function move(type, name, o) {
    if (!(o.dur > 0)) throw new Error(`${type}/${name}: dur required`);
    return Object.freeze({
      type, name, dur: o.dur, motion: o.motion || null,
      blink: o.blink ? Object.freeze([new Set(o.blink[0]), o.blink[1]]) : null,
    });
  }
  function loop(type, name, o = {}) {
    return Object.freeze({
      type, name, mood: o.mood == null ? null : o.mood, pose: o.pose || null, overlay: o.overlay || null,
      expired: o.expired || null, still: !!o.still, tic: o.tic || null, eyes: o.eyes || null,
      providers: o.providers || null,
    });
  }
  const gesture = (name, o) => move('gestures', name, o);
  const reaction = (name, o) => move('reactions', name, o);
  const action = (name, o) => loop('actions', name, o);
  const vibe = (name, o) => loop('vibes', name, o);
  const widget = (name, o) => loop('widgets', name, o);

  // ------------------------------------------------------------------ the clock
  /**
   * spec.Now: a Number (absolute seconds, or a gesture's 0..1 progress) that also carries
   *   .t     seconds since THIS play began
   *   .seed  32-bit seed, fresh per play
   *   .store a per-play scratch object (replaces the originals' module-level sim state)
   *   .face  the face instance (for injected data providers)
   * Arithmetic and Math.* work on it directly; use +now when a primitive is required.
   */
  function makeNow(value, t, seed, store, face) {
    // eslint-disable-next-line no-new-wrappers
    const n = new Number(value);
    n.t = t;
    n.seed = seed;
    n.store = store || {};
    n.face = face || null;
    return n;
  }

  /** Resolve an injected data provider: face option > global LC.providers > the effect's default. */
  const providers = {};
  function provider(now, name, fallback) {
    const f = now && now.face && now.face.providers && now.face.providers[name];
    return f || providers[name] || fallback || null;
  }

  // ------------------------------------------------------------------ python-compatible math
  const NOISE = [12.9898, 78.233, 37.719, 51.07, 19.33];

  /** Python `x % m` (result takes the divisor's sign). */
  function pmod(x, m) {
    const r = x % m;
    return r !== 0 && (r < 0) !== (m < 0) ? r + m : r;
  }
  /** Python `a // b` (floor division). */
  const floorDiv = (a, b) => Math.floor(a / b);
  /** Python `divmod(a, b)`. */
  const divmod = (a, b) => [Math.floor(a / b), pmod(a, b)];
  /** Python `int(x)` (truncates toward zero). */
  const int = (x) => Math.trunc(x);
  /** Python 3 `round(x[, n])`: round half to even. */
  function pyRound(x, n) {
    if (n) {
      const k = 10 ** n;
      return pyRound(x * k) / k;
    }
    const f = Math.floor(x);
    const d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
  }
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const mix = (a, b, e) => a + (b - a) * e;
  const radians = (deg) => (deg * Math.PI) / 180;
  const degrees = (rad) => (rad * 180) / Math.PI;
  const hypot = Math.hypot;
  const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
  /** Python `range(a[, b[, step]])` as an array. */
  function range(a, b, step) {
    if (b === undefined) { b = a; a = 0; }
    step = step || 1;
    const out = [];
    if (step > 0) for (let i = a; i < b; i += step) out.push(i);
    else for (let i = a; i > b; i += step) out.push(i);
    return out;
  }

  // ------------------------------------------------------------------ primitives.py
  /** Frame-rate-independent exponential approach of cur -> tgt. */
  const ease = (cur, tgt, dt, tau) => tgt + (cur - tgt) * Math.exp(-dt / tau);

  /** Hermite ease 0..1 with flat ends; clamps out-of-range input. */
  function smoothstep(k) {
    k = k < 0 ? 0 : k > 1 ? 1 : k;
    return k * k * (3 - 2 * k);
  }

  /** The one deterministic pseudo-random for every effect: fixed inputs -> a fixed 0..1. */
  function rand(...xs) {
    // CPython >= 3.12 sum() of floats uses Neumaier-compensated summation; with 32-bit seeds the
    // terms reach ~5e10 (ulp ~8e-6), where a naive sum lands on a different sin() lobe after the
    // *43758 -- so the compensation is reproduced exactly to keep every seeded stream bit-identical.
    const n = Math.min(xs.length, NOISE.length);
    let s = n ? +xs[0] * NOISE[0] : 0;
    let c = 0;
    for (let i = 1; i < n; i++) {
      const x = +xs[i] * NOISE[i];
      const t = s + x;
      c += Math.abs(s) >= Math.abs(x) ? (s - t) + x : (x - t) + s;
      s = t;
    }
    if (c && Number.isFinite(c)) s += c;
    const v = Math.sin(s) * 43758.5453;
    return ((v % 1) + 1) % 1;
  }

  /** A glance motion fn(p, env): dart to (dx, dy), parallax-swell the near eye, hold, return. */
  function look(dx, dy, bias = 0) {
    return function (p) {
      const hold = smoothstep(Math.min(p / 0.22, 1.0, (1.0 - p) / 0.2));
      const s = 1.0 - 0.12 * hold;
      return [dx * hold, dy * hold, 0.0, s, s, bias * hold];
    };
  }

  /** Eyelid openness over a blink, 1->0->1 x reps; asymmetric -- snaps shut, eases open. */
  function lidOpenness(u, reps, close = 0.34) {
    const seg = pmod(clamp(u, 0, 1) * reps, 1.0);
    if (seg < close) return 1.0 - smoothstep(seg / close);
    return smoothstep((seg - close) / (1.0 - close));
  }

  /** Rounded rect with a clamped radius (vector: sub-pixel positions slide smoothly). */
  function roundedRect(d, x, y, w, h, r, fill) {
    if (!(w > 0) || !(h > 0)) return;
    d.rounded_rectangle([x, y, x + w - 1, y + h - 1], { radius: Math.max(0, r), fill });
  }

  /** The live surface behind a Draw (for overlays that read pixels back). */
  const frame = (d) => (d && d.im) || null;

  /** Invert one pixel (XOR) so a speck shows on the dark screen AND over a lit eye. */
  function flip(d, x, y) {
    if (!d) return;
    d.rectangle([+x, +y, +x, +y], { fill: XOR });
  }

  /** Bayer dithering becomes real alpha: a grey surface is already its own soft mask. */
  const halftone = (grey) => grey;

  /** A soft round blob (radial falloff (1-r)^1.7) of strength k into grey surface/grid g. */
  function softSpot(g, x, y, rx, ry, k, add = false) {
    if (k <= 0.01 || rx < 0.5 || ry < 0.5 || !g) return;
    if (g instanceof Grid) return g.softSpot(x, y, rx, ry, k, add);
    g.softSpot(x, y, rx, ry, k, add);
  }

  // ------------------------------------------------------------------ seeded generators
  /** MT19937 (the generator behind Python's `random` and numpy's legacy RandomState). */
  class MT19937 {
    constructor() { this.mt = new Uint32Array(624); this.i = 625; }
    initGenrand(s) {
      const mt = this.mt;
      mt[0] = s >>> 0;
      for (let i = 1; i < 624; i++) {
        const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
        mt[i] = (Math.imul(1812433253, p) + i) >>> 0;
      }
      this.i = 624;
    }
    initByArray(key) {
      const mt = this.mt;
      this.initGenrand(19650218);
      let i = 1;
      let j = 0;
      for (let k = Math.max(624, key.length); k > 0; k--) {
        const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
        mt[i] = ((mt[i] ^ Math.imul(p, 1664525)) + key[j] + j) >>> 0;
        i++; j++;
        if (i >= 624) { mt[0] = mt[623]; i = 1; }
        if (j >= key.length) j = 0;
      }
      for (let k = 623; k > 0; k--) {
        const p = mt[i - 1] ^ (mt[i - 1] >>> 30);
        mt[i] = ((mt[i] ^ Math.imul(p, 1566083941)) - i) >>> 0;
        i++;
        if (i >= 624) { mt[0] = mt[623]; i = 1; }
      }
      mt[0] = 0x80000000;
      this.i = 624;
    }
    u32() {
      const mt = this.mt;
      if (this.i >= 624) {
        for (let k = 0; k < 624; k++) {
          const y = (mt[k] & 0x80000000) | (mt[(k + 1) % 624] & 0x7fffffff);
          mt[k] = mt[(k + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
        }
        this.i = 0;
      }
      let y = mt[this.i++];
      y ^= y >>> 11;
      y ^= (y << 7) & 0x9d2c5680;
      y ^= (y << 15) & 0xefc60000;
      y ^= y >>> 18;
      return y >>> 0;
    }
    double() {
      const a = this.u32() >>> 5;
      const b = this.u32() >>> 6;
      return (a * 67108864 + b) / 9007199254740992;
    }
  }

  /** Python `random.Random(seed)` for a non-negative int seed (bit-exact random()/uniform()). */
  class PyRandom {
    constructor(seed = 0) {
      this.g = new MT19937();
      let s = Math.abs(Math.trunc(seed));
      const key = [];
      do { key.push(s % 4294967296); s = Math.floor(s / 4294967296); } while (s > 0);
      this.g.initByArray(key);
      this.gaussNext = null;
    }
    random() { return this.g.double(); }
    uniform(a, b) { return a + (b - a) * this.random(); }
    getrandbits32() { return this.g.u32(); }
    randrange(n) { return Math.floor(this.random() * n); }
    choice(arr) { return arr[Math.floor(this.random() * arr.length)]; }
    gauss(mu = 0, sigma = 1) {
      let z = this.gaussNext;
      this.gaussNext = null;
      if (z === null) {
        const x2pi = this.random() * TAU;
        const g2rad = Math.sqrt(-2.0 * Math.log(1.0 - this.random()));
        z = Math.cos(x2pi) * g2rad;
        this.gaussNext = Math.sin(x2pi) * g2rad;
      }
      return mu + z * sigma;
    }
  }

  /** numpy legacy `np.random.seed(n)` stream: rand/random/uniform/randn/randint (bit-exact). */
  class NpRandom {
    constructor(seed = 0) { this.seed(seed); }
    seed(s) { this.g = new MT19937(); this.g.initGenrand(s >>> 0); this.hasGauss = false; this.gaussV = 0; }
    random() { return this.g.double(); }
    rand(n) {
      if (n === undefined) return this.random();
      const a = new Float64Array(n);
      for (let i = 0; i < n; i++) a[i] = this.random();
      return a;
    }
    uniform(lo = 0, hi = 1) { return lo + (hi - lo) * this.random(); }
    randn(n) {
      if (n === undefined) return this.gauss();
      const a = new Float64Array(n);
      for (let i = 0; i < n; i++) a[i] = this.gauss();
      return a;
    }
    gauss() {
      if (this.hasGauss) { this.hasGauss = false; return this.gaussV; }
      let x1;
      let x2;
      let r2;
      do {
        x1 = 2.0 * this.random() - 1.0;
        x2 = 2.0 * this.random() - 1.0;
        r2 = x1 * x1 + x2 * x2;
      } while (r2 >= 1.0 || r2 === 0.0);
      const f = Math.sqrt((-2.0 * Math.log(r2)) / r2);
      this.gaussV = f * x1;
      this.hasGauss = true;
      return f * x2;
    }
  }

  /** A small fast seeded generator for streams that were unseeded/PCG in the original. */
  function mulberry32(seed) {
    let a = seed >>> 0;
    const next = function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.uniform = (lo, hi) => lo + (hi - lo) * next();
    next.gauss = () => {
      const u = 1 - next();
      const v = next();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
    };
    return next;
  }

  // ------------------------------------------------------------------ colour helpers
  const colorCache = new Map();
  /** CSS colour -> [r, g, b, a(0..1)] for #rgb/#rrggbb/#rrggbbaa/rgb()/rgba(). */
  function parseColor(c) {
    if (Array.isArray(c)) return c;
    const key = String(c || '#ffffff');
    if (colorCache.has(key)) return colorCache.get(key);
    let out = [255, 255, 255, 1];
    const s = key.trim();
    let m;
    if (s[0] === '#') {
      const h = s.slice(1);
      const full = h.length <= 4 ? h.split('').map((ch) => ch + ch).join('') : h;
      out = [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16),
        full.length >= 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1];
    } else if ((m = s.match(/rgba?\(([^)]+)\)/i))) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
      out = [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    }
    colorCache.set(key, out);
    return out;
  }

  // ------------------------------------------------------------------ canvas factory
  /**
   * A recording 2D context: every method call (and style/composite assignment) is appended to
   * `log` as [name, ...args] with numbers rounded to 1e-3. Used as the Node fallback canvas and
   * by tests to compare call sequences. getImageData returns transparent pixels.
   */
  function createRecordingCanvas(w, h, log) {
    const sink = log || null;
    const r = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v && v.__rec ? v.__rec : v);
    const rec = (name, args) => { if (sink) sink.push([name].concat(Array.from(args, r))); };
    let id = 0;
    const canvas = { width: w, height: h, __rec: `canvas#${w}x${h}#${++id}` };
    const gradient = (kind, args) => {
      const g = { __rec: `${kind}(${Array.from(args, r).join(',')})`, addColorStop(o, c) { rec('addColorStop', [o, c]); } };
      return g;
    };
    const state = {
      fillStyle: '#000', strokeStyle: '#000', globalAlpha: 1, globalCompositeOperation: 'source-over',
      lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '10px sans-serif', textAlign: 'start',
      textBaseline: 'alphabetic', imageSmoothingEnabled: true, imageSmoothingQuality: 'low', filter: 'none',
      shadowBlur: 0, shadowColor: 'transparent', miterLimit: 10,
    };
    const stack = [];
    let m = [1, 0, 0, 1, 0, 0];
    const ctx = {
      canvas,
      save() { rec('save', []); stack.push([Object.assign({}, state), m.slice()]); },
      restore() { rec('restore', []); const s = stack.pop(); if (s) { Object.assign(state, s[0]); m = s[1]; } },
      setTransform(a, b, c, d, e, f) {
        if (typeof a === 'object' && a) { ({ a, b, c, d, e, f } = a); }
        rec('setTransform', [a, b, c, d, e, f]); m = [a, b, c, d, e, f];
      },
      resetTransform() { rec('resetTransform', []); m = [1, 0, 0, 1, 0, 0]; },
      getTransform() { return { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }; },
      transform(...a) { rec('transform', a); },
      translate(...a) { rec('translate', a); m[4] += a[0] * m[0]; m[5] += a[1] * m[3]; },
      rotate(...a) { rec('rotate', a); },
      scale(...a) { rec('scale', a); m[0] *= a[0]; m[3] *= a[1]; },
      createRadialGradient(...a) { rec('createRadialGradient', a); return gradient('radial', a); },
      createLinearGradient(...a) { rec('createLinearGradient', a); return gradient('linear', a); },
      measureText(s) {
        const size = parseFloat(String(state.font)) || 10;
        return { width: String(s).length * size * 0.55, actualBoundingBoxAscent: size * 0.75, actualBoundingBoxDescent: size * 0.2 };
      },
      getImageData(x, y, w2, h2) { rec('getImageData', [x, y, w2, h2]); return { width: w2, height: h2, data: new Uint8ClampedArray(Math.max(0, w2 * h2 * 4)) }; },
      createImageData(w2, h2) { return { width: w2, height: h2, data: new Uint8ClampedArray(Math.max(0, w2 * h2 * 4)) }; },
      putImageData(img, x, y) {
        // a checksum of the pixels keeps grid blits comparable
        let s = 0;
        const d = img.data;
        for (let i = 3; i < d.length; i += 4) s = (s * 31 + d[i]) % 1000000007;
        rec('putImageData', [img.width, img.height, x, y, s]);
      },
      drawImage(img, ...a) { rec('drawImage', [img && img.__rec ? img.__rec : 'img'].concat(a)); },
    };
    for (const k of ['beginPath', 'closePath', 'moveTo', 'lineTo', 'rect', 'roundRect', 'arc', 'arcTo', 'ellipse',
      'quadraticCurveTo', 'bezierCurveTo', 'fill', 'stroke', 'clip', 'fillRect', 'strokeRect', 'clearRect',
      'fillText', 'strokeText', 'setLineDash']) {
      ctx[k] = function () { rec(k, arguments); };
    }
    for (const k of Object.keys(state)) {
      Object.defineProperty(ctx, k, {
        get() { return state[k]; },
        set(v) { state[k] = v; rec(`=${k}`, [v]); },
        enumerable: true,
      });
    }
    canvas.getContext = () => ctx;
    return canvas;
  }

  let canvasFactory = null;
  /** Override how offscreen canvases are made (tests pass a recording factory). */
  function setCanvasFactory(fn) { canvasFactory = fn; }
  function makeCanvas(w, h) {
    w = Math.max(1, Math.ceil(w));
    h = Math.max(1, Math.ceil(h));
    if (canvasFactory) return canvasFactory(w, h);
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined' && document.createElement) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }
    return createRecordingCanvas(w, h, null);
  }

  // ------------------------------------------------------------------ the frame context
  /**
   * Per-draw globals: device scale (px per virtual pixel) and palette. The engine sets these
   * before rendering; Surfaces made during the frame inherit them. `key` changes whenever cached
   * rasters (sprites baked at a scale / colour) must be rebuilt.
   */
  const SURFACE_POOL = {
    buckets: new Map(),
    inUse: [],
    total: 0,
    forceEnable: false,
    stats: { hits: 0, misses: 0 },
  };
  const POOL_MAX_BUCKET = 12;
  const POOL_MAX_TOTAL = 48;
  let memoDepth = 0;

  function isPoolActive() {
    if (SURFACE_POOL.forceEnable) return true;
    if (canvasFactory) return false;
    return typeof OffscreenCanvas !== 'undefined'
      || (typeof document !== 'undefined' && typeof document.createElement === 'function');
  }

  function acquireCanvas(w, h, persistent) {
    const pw = Math.max(1, Math.ceil(w));
    const ph = Math.max(1, Math.ceil(h));
    if (persistent || memoDepth > 0 || !isPoolActive()) return makeCanvas(pw, ph);
    const key = `${pw}x${ph}`;
    const bucket = SURFACE_POOL.buckets.get(key);
    let canvas = null;
    if (bucket && bucket.length) {
      canvas = bucket.pop();
      SURFACE_POOL.total--;
      SURFACE_POOL.stats.hits++;
      const c = canvas.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.filter = 'none';
      c.clearRect(0, 0, pw, ph);
    } else {
      canvas = makeCanvas(pw, ph);
      SURFACE_POOL.stats.misses++;
    }
    SURFACE_POOL.inUse.push({ key, canvas });
    return canvas;
  }

  function recycleSurfacePool() {
    if (!SURFACE_POOL.inUse.length) return;
    for (const entry of SURFACE_POOL.inUse) {
      if (SURFACE_POOL.total >= POOL_MAX_TOTAL) break;
      let bucket = SURFACE_POOL.buckets.get(entry.key);
      if (!bucket) {
        bucket = [];
        SURFACE_POOL.buckets.set(entry.key, bucket);
      }
      if (bucket.length < POOL_MAX_BUCKET) {
        bucket.push(entry.canvas);
        SURFACE_POOL.total++;
      }
    }
    SURFACE_POOL.inUse.length = 0;
  }

  function setSurfacePoolEnabled(on) {
    SURFACE_POOL.forceEnable = Boolean(on);
  }
  function getSurfacePoolStats() {
    return {
      hits: SURFACE_POOL.stats.hits,
      misses: SURFACE_POOL.stats.misses,
      pooled: SURFACE_POOL.total,
      inUse: SURFACE_POOL.inUse.length,
    };
  }
  function clearSurfacePool() {
    SURFACE_POOL.buckets.clear();
    SURFACE_POOL.inUse.length = 0;
    SURFACE_POOL.total = 0;
    SURFACE_POOL.stats.hits = 0;
    SURFACE_POOL.stats.misses = 0;
  }

  const FRAME = {
    scale: 4,
    palette: { eye: '#ffffff', glow: '#7fd4ff', accent: '#ff8a3d', background: '#000000' },
    key: '4|#ffffff|#ff8a3d',
  };
  function beginFrame(o = {}) {
    recycleSurfacePool();
    if (o.scale) FRAME.scale = o.scale;
    if (o.palette) FRAME.palette = Object.assign({}, FRAME.palette, o.palette);
    FRAME.key = `${FRAME.scale}|${FRAME.palette.eye}|${FRAME.palette.accent}`;
  }

  /** Memoise a builder on its JSON args AND the frame key (scale/palette) -- for cached rasters. */
  function memo(fn, max = 64) {
    const cache = new Map();
    return function (...args) {
      const k = `${FRAME.key}|${JSON.stringify(args)}`;
      if (cache.has(k)) return cache.get(k);
      memoDepth++;
      let v;
      try {
        v = fn.apply(this, args);
      } finally {
        memoDepth--;
      }
      if (cache.size >= max) cache.delete(cache.keys().next().value);
      cache.set(k, v);
      return v;
    };
  }
  /** Memoise pure data (independent of scale/palette). */
  function memoData(fn, max = 256) {
    const cache = new Map();
    return function (...args) {
      const k = JSON.stringify(args);
      if (cache.has(k)) return cache.get(k);
      const v = fn.apply(this, args);
      if (cache.size >= max) cache.delete(cache.keys().next().value);
      cache.set(k, v);
      return v;
    };
  }

  // ------------------------------------------------------------------ fills / inks
  const XOR = 'xor';
  const ACCENT = 'accent';
  /** A partially-transparent ink: alpha(1, 0.5) paints half-lit, alpha(0, 0.5) half-carves. */
  function alpha(value, a) { return { value, alpha: a }; }
  /** An explicit colour ink (CSS colour string), e.g. for a red REC dot. */
  function color(css, a = 1) { return { color: css, alpha: a }; }

  // ------------------------------------------------------------------ Surface (an Image)
  let surfaceId = 0;
  /**
   * PIL Image equivalent. mode '1' = a lit/dark layer (lit pixels hold the ink colour);
   * mode 'L' = grey, stored as white with alpha = value/255.
   * Virtual size w x h; device scale defaults to the frame scale, capped so a supersampled
   * (bigger-than-frame) image never exceeds the frame's device size.
   */
  class Surface {
    constructor(w, h, opts = {}) {
      this.id = ++surfaceId;
      this.w = Math.max(1, Math.round(w));
      this.h = Math.max(1, Math.round(h));
      this.width = this.w;
      this.height = this.h;
      this.size = [this.w, this.h];
      this.mode = opts.mode || '1';
      this.scale = opts.scale || FRAME.scale * Math.min(1, W / this.w, H / this.h);
      this.canvas = opts.canvas || acquireCanvas(this.w * this.scale, this.h * this.scale, Boolean(opts.persistent));
      this.ctx = this.canvas.getContext('2d');
      this.draw = new Draw(this);
      if (opts.fill != null && opts.fill !== 0) this.fill(opts.fill);
    }

    /** Device px <-> virtual px helpers. */
    get pw() { return this.canvas.width; }
    get ph() { return this.canvas.height; }

    _reset(op = 'source-over', a = 1) {
      const c = this.ctx;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = op;
      c.globalAlpha = a;
      c.filter = 'none';
      return c;
    }

    /** Resolve a PIL fill value -> {op, style, alpha, replace} for this surface's mode. */
    ink(value) {
      if (value == null) return null;
      let a = 1;
      let v = value;
      if (typeof v === 'object' && !Array.isArray(v)) {
        if (v.color) return { op: 'source-over', style: v.color, alpha: v.alpha == null ? 1 : v.alpha };
        a = v.alpha == null ? 1 : v.alpha;
        v = v.value;
      }
      if (this.mode === 'L' && typeof v === 'number') {
        return { op: 'source-over', style: '#ffffff', alpha: clamp(v / 255, 0, 1) * a, replace: true };
      }
      if (v === XOR) return { op: 'xor', style: FRAME.palette.eye, alpha: a };
      if (v === 0 || v === false || v === 'black' || v === '#000' || v === '#000000') {
        return { op: 'destination-out', style: '#000000', alpha: a };
      }
      if (v === ACCENT) return { op: 'source-over', style: FRAME.palette.accent, alpha: a };
      if (typeof v === 'string' && v !== 'white' && (v[0] === '#' || v.startsWith('rgb'))) {
        return { op: 'source-over', style: v, alpha: a };
      }
      return { op: 'source-over', style: FRAME.palette.eye, alpha: a };
    }

    /** Fill the whole surface with a value (PIL Image.new(mode, size, fill)). */
    fill(value) {
      const c = this._reset();
      c.clearRect(0, 0, this.pw, this.ph);
      const k = this.ink(value);
      if (!k || k.op === 'destination-out') return this;
      c.globalAlpha = k.alpha;
      c.fillStyle = k.style;
      c.fillRect(0, 0, this.pw, this.ph);
      c.globalAlpha = 1;
      return this;
    }
    clear() { this._reset().clearRect(0, 0, this.pw, this.ph); return this; }

    /** A same-size blank surface with the same mode/scale. */
    blank(w = this.w, h = this.h, mode = this.mode, opts = {}) {
      return new Surface(w, h, Object.assign({ mode, scale: this.scale }, opts));
    }

    copy() {
      const s = this.blank();
      s._reset().drawImage(this.canvas, 0, 0);
      return s;
    }

    /** PIL convert: alpha already carries both '1' and 'L' -- a relabelled copy. */
    convert(mode) {
      const s = this.copy();
      s.mode = mode === 'L' ? 'L' : '1';
      return s;
    }

    /** PIL crop((x0, y0, x1, y1)) -- exclusive end. */
    crop(box) {
      const [x0, y0, x1, y1] = box;
      const s = new Surface(Math.max(1, x1 - x0), Math.max(1, y1 - y0), { mode: this.mode, scale: this.scale });
      const k = this.scale;
      s._reset().drawImage(this.canvas, -x0 * k, -y0 * k);
      return s;
    }

    /** Draw another surface's pixels onto this one at virtual (x, y), scaled to (w, h). */
    _blit(src, x, y, w, h, op = 'source-over', a = 1) {
      const c = this._reset(op, a);
      const k = this.scale;
      c.drawImage(src.canvas, x * k, y * k, (w == null ? src.w : w) * k, (h == null ? src.h : h) * k);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
    }

    /** A copy of `mask`'s alpha, recoloured to an ink (or white). */
    _tinted(mask, style, a = 1) {
      const t = new Surface(mask.w, mask.h, { mode: mask.mode, scale: this.scale });
      const c = t._reset();
      c.drawImage(mask.canvas, 0, 0, t.pw, t.ph);
      c.globalCompositeOperation = 'source-in';
      c.globalAlpha = a;
      c.fillStyle = style;
      c.fillRect(0, 0, t.pw, t.ph);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      return t;
    }

    /**
     * PIL paste(src, box=None, mask=None).
     *   src: a fill value (1/0/'accent'/grey) or a Surface;
     *   box: [x, y] or [x0, y0, x1, y1] (None = whole image / origin);
     *   mask: a Surface whose alpha gates the paste.
     */
    paste(src, box, mask) {
      let x = 0;
      let y = 0;
      let bw = null;
      let bh = null;
      if (box && box.length >= 2) { x = box[0]; y = box[1]; }
      if (box && box.length === 4) { bw = box[2] - box[0]; bh = box[3] - box[1]; }
      if (src instanceof Surface) {
        const w = bw == null ? src.w : bw;
        const h = bh == null ? src.h : bh;
        if (mask) {
          const t = new Surface(src.w, src.h, { mode: src.mode, scale: this.scale });
          const c = t._reset();
          c.drawImage(src.canvas, 0, 0, t.pw, t.ph);
          c.globalCompositeOperation = 'destination-in';
          c.drawImage(mask.canvas, 0, 0, t.pw, t.ph);
          this._blit(mask, x, y, w, h, 'destination-out');
          this._blit(t, x, y, w, h);
        } else {
          const c = this._reset();
          const k = this.scale;
          c.clearRect(x * k, y * k, w * k, h * k);
          this._blit(src, x, y, w, h);
        }
        return this;
      }
      const ink = this.ink(src);
      if (!ink) return this;
      if (mask) {
        const w = bw == null ? mask.w : bw;
        const h = bh == null ? mask.h : bh;
        if (ink.op === 'destination-out') { this._blit(mask, x, y, w, h, 'destination-out', ink.alpha); return this; }
        if (ink.replace) this._blit(mask, x, y, w, h, 'destination-out');
        if (ink.alpha > 0) this._blit(this._tinted(mask, ink.style, ink.alpha), x, y, w, h, ink.op);
        return this;
      }
      const w = bw == null ? this.w - x : bw;
      const h = bh == null ? this.h - y : bh;
      this.draw.rectangle([x, y, x + w - 1, y + h - 1], { fill: src });
      return this;
    }

    /** PIL resize((w, h), resample): NEAREST keeps blocks, anything else smooths. */
    resize(size, resample) {
      const [w, h] = size;
      const s = new Surface(w, h, { mode: this.mode });
      const c = s._reset();
      c.imageSmoothingEnabled = resample !== 'nearest' && resample !== 0;
      if (c.imageSmoothingEnabled) c.imageSmoothingQuality = 'high';
      c.drawImage(this.canvas, 0, 0, s.pw, s.ph);
      c.imageSmoothingEnabled = true;
      return s;
    }

    /** ImageChops.offset: wrap-around shift. */
    offset(dx, dy = dx) {
      const s = this.blank();
      const ox = pmod(dx, this.w);
      const oy = pmod(dy, this.h);
      for (const ax of [ox, ox - this.w]) for (const ay of [oy, oy - this.h]) s._blit(this, ax, ay);
      return s;
    }

    /** ImageChops.invert: lit where this is dark. */
    invert() {
      const s = this.blank();
      s.fill(1);
      s._blit(this, 0, 0, this.w, this.h, 'destination-out');
      return s;
    }

    /** ImageFilter.MaxFilter(n): dilate by (n-1)/2 px (a soft ring of shifted copies). */
    maxFilter(n = 3) {
      const r = (n - 1) / 2;
      const s = this.copy();
      if (r <= 0) return s;
      const steps = r > 1 ? 16 : 8;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * TAU;
        s._blit(this, Math.cos(a) * r, Math.sin(a) * r);
      }
      return s;
    }
    /** ImageFilter.MinFilter(n): erode (the dual of maxFilter). */
    minFilter(n = 3) { return this.invert().maxFilter(n).invert(); }
    /** PIL Image.filter(f) for the filters the faces use: {max: n} or {min: n}. */
    filter(f) {
      if (f && f.max) return this.maxFilter(f.max);
      if (f && f.min) return this.minFilter(f.min);
      return this.copy();
    }

    /**
     * PIL rotate(angle, resample, expand=False, center, translate, fillcolor): counter-clockwise
     * degrees about `center` (default the image centre), then shifted by `translate`.
     */
    rotate(angle, o = {}) {
      const s = this.blank();
      const k = this.scale;
      const cx = (o.center ? o.center[0] : this.w / 2) * k;
      const cy = (o.center ? o.center[1] : this.h / 2) * k;
      const tx = (o.translate ? o.translate[0] : 0) * k;
      const ty = (o.translate ? o.translate[1] : 0) * k;
      const c = s._reset();
      if (o.fillcolor) s.fill(o.fillcolor);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.translate(cx + tx, cy + ty);
      c.rotate(-radians(angle));
      c.translate(-cx, -cy);
      if (o.fillcolor) {
        c.globalCompositeOperation = 'destination-out';
        c.fillRect(0, 0, this.pw, this.ph);
        c.globalCompositeOperation = 'source-over';
      }
      c.drawImage(this.canvas, 0, 0);
      c.setTransform(1, 0, 0, 1, 0, 0);
      return s;
    }

    /** Per-pixel LUT on alpha (PIL Image.point). Real read-back: use sparingly. */
    point(fn) {
      const s = this.copy();
      const c = s._reset();
      const img = c.getImageData(0, 0, s.pw, s.ph);
      const d = img.data;
      const lut = new Uint8ClampedArray(256);
      for (let i = 0; i < 256; i++) lut[i] = clamp(Math.round(+fn(i)), 0, 255);
      for (let i = 3; i < d.length; i += 4) d[i] = lut[d[i]];
      c.putImageData(img, 0, 0);
      return s;
    }

    /** Alpha (0..255) at virtual pixel (x, y): a real GPU read-back -- avoid per-pixel loops. */
    getpixel(xy) {
      const k = this.scale;
      const px = Math.floor((Math.trunc(xy[0]) + 0.5) * k);
      const py = Math.floor((Math.trunc(xy[1]) + 0.5) * k);
      if (px < 0 || py < 0 || px >= this.pw || py >= this.ph) return 0;
      const a = this._reset().getImageData(px, py, 1, 1).data[3];
      return this.mode === 'L' ? a : a >= 128 ? 255 : 0;
    }
    putpixel(xy, v) { this.draw.point([xy[0], xy[1]], v); }

    /**
     * Sample the surface into a low-res alpha grid (Float32Array 0..1, row-major gw x gh) --
     * the replacement for `np.frombuffer(img.tobytes())` frame read-back.
     */
    toArray(gw = this.w, gh = this.h) {
      if (!this._probe || this._probe.width !== gw || this._probe.height !== gh) this._probe = makeCanvas(gw, gh);
      const pc = this._probe.getContext('2d');
      pc.setTransform(1, 0, 0, 1, 0, 0);
      pc.globalCompositeOperation = 'source-over';
      pc.clearRect(0, 0, gw, gh);
      pc.imageSmoothingEnabled = true;
      pc.imageSmoothingQuality = 'high';
      pc.drawImage(this.canvas, 0, 0, gw, gh);
      const d = pc.getImageData(0, 0, gw, gh).data;
      const out = new Float32Array(gw * gh);
      for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] / 255;
      return out;
    }

    /** Replace the surface's content with a grid (alpha 0..1), upscaled smoothly. */
    fromArray(arr, gw, gh, o = {}) {
      this.clear();
      new Grid(gw, gh, arr).blit(this.draw, o);
      return this;
    }

    softSpot(x, y, rx, ry, k, add = false) {
      if (k <= 0.01 || rx < 0.5 || ry < 0.5) return;
      const c = this._reset(add ? 'lighter' : 'source-over');
      const s = this.scale;
      c.setTransform(s * rx, 0, 0, s * ry, s * x, s * y);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      const col = this.mode === 'L' ? [255, 255, 255] : parseColor(FRAME.palette.eye);
      for (const f of [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 1]) {
        g.addColorStop(f, `rgba(${col[0]},${col[1]},${col[2]},${(clamp(k, 0, 1) * (1 - f) ** 1.7).toFixed(4)})`);
      }
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, 1, 0, TAU);
      c.fill();
      this._reset();
    }
  }

  /** PIL Image.new(mode, (w, h), fill) -> Surface. */
  function newImage(mode, size, fillv = 0, o = {}) {
    return new Surface(size[0], size[1], Object.assign({ mode: mode === 'L' ? 'L' : '1', fill: fillv }, o));
  }

  /** ImageChops on Surfaces (results take `a`'s mode/size). Alpha math: see each line. */
  const chops = {
    lighter: (a, b) => { const s = a.copy(); s._blit(b, 0, 0); return s; }, // union / ~max
    add: (a, b) => { const s = a.copy(); s._blit(b, 0, 0, b.w, b.h, 'lighter'); return s; }, // sum, clamped
    subtract: (a, b) => { const s = a.copy(); s._blit(b, 0, 0, b.w, b.h, 'destination-out'); return s; }, // a*(1-b)
    multiply: (a, b) => { const s = a.copy(); s._blit(b, 0, 0, b.w, b.h, 'destination-in'); return s; }, // a*b
    darker: (a, b) => chops.multiply(a, b),
    logical_and: (a, b) => chops.multiply(a, b),
    logical_or: (a, b) => chops.lighter(a, b),
    logical_xor: (a, b) => { const s = a.copy(); s._blit(b, 0, 0, b.w, b.h, 'xor'); return s; },
    invert: (a) => a.invert(),
    offset: (a, dx, dy) => a.offset(dx, dy),
    /** Image.composite(a, b, mask): a where mask is lit, else b. */
    composite: (a, b, mask) => { const s = b.copy(); s.paste(a, [0, 0], mask); return s; },
  };

  // ------------------------------------------------------------------ Grid (typed-array sims)
  /**
   * A low-res alpha grid (Float32Array, 0..1, row-major) for simulations and dithered fields.
   * blit() pushes it through a tiny canvas and draws it scaled onto a Draw's surface, smoothed by
   * default -- the "upscaled smoothly" path for numpy-style effects and Bayer-dithered light.
   */
  class Grid {
    constructor(w = W, h = H, data) {
      this.w = w;
      this.h = h;
      this.data = data || new Float32Array(w * h);
      this._canvas = null;
      this._img = null;
    }
    clear(v = 0) { this.data.fill(v); return this; }
    idx(x, y) { return y * this.w + x; }
    get(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.data[y * this.w + x] : 0; }
    set(x, y, v) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.data[y * this.w + x] = v; }
    /** Keep the brighter of v and what's there (a lit "point" with intensity). */
    put(x, y, v) {
      x = Math.round(x);
      y = Math.round(y);
      if (x >= 0 && y >= 0 && x < this.w && y < this.h) {
        const i = y * this.w + x;
        if (v > this.data[i]) this.data[i] = v;
      }
    }
    add(x, y, v) {
      x = Math.round(x);
      y = Math.round(y);
      if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.data[y * this.w + x] += v;
    }
    /** Bilinear splat (sub-pixel position) -- smoother than put() for moving particles. */
    splat(x, y, v) {
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      this.add(x0, y0, v * (1 - fx) * (1 - fy));
      this.add(x0 + 1, y0, v * fx * (1 - fy));
      this.add(x0, y0 + 1, v * (1 - fx) * fy);
      this.add(x0 + 1, y0 + 1, v * fx * fy);
    }
    softSpot(x, y, rx, ry, k, add = false) {
      if (k <= 0.01 || rx < 0.5 || ry < 0.5) return;
      const x0 = Math.max(0, Math.floor(x - rx));
      const x1 = Math.min(this.w - 1, Math.ceil(x + rx));
      const y0 = Math.max(0, Math.floor(y - ry));
      const y1 = Math.min(this.h - 1, Math.ceil(y + ry));
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          const d = Math.hypot((xx + 0.5 - x) / rx, (yy + 0.5 - y) / ry);
          if (d >= 1) continue;
          const v = k * (1 - d) ** 1.7;
          const i = yy * this.w + xx;
          this.data[i] = add ? this.data[i] + v : Math.max(this.data[i], v);
        }
      }
    }
    /**
     * Draw onto d's surface. o: {x, y, w, h} virtual destination (default whole frame),
     * fill (ink, default 1; 0 carves; 'accent'/'xor' as Draw), smooth (default true),
     * gain (multiplies values), gamma.
     */
    blit(d, o = {}) {
      const s = d.im;
      const gw = this.w;
      const gh = this.h;
      if (!this._canvas || this._canvas.width !== gw || this._canvas.height !== gh) {
        this._canvas = makeCanvas(gw, gh);
        this._img = null;
      }
      const gc = this._canvas.getContext('2d');
      if (!this._img) this._img = gc.createImageData(gw, gh);
      const px = this._img.data;
      const ink = s.ink(o.fill == null ? 1 : o.fill);
      if (!ink) return;
      const col = ink.op === 'destination-out' ? [0, 0, 0] : parseColor(ink.style);
      const gain = o.gain == null ? 1 : o.gain;
      const gamma = o.gamma || 1;
      const src = this.data;
      for (let i = 0, j = 0; i < src.length; i++, j += 4) {
        let v = src[i] * gain;
        v = v <= 0 ? 0 : v >= 1 ? 1 : gamma === 1 ? v : v ** gamma;
        px[j] = col[0];
        px[j + 1] = col[1];
        px[j + 2] = col[2];
        px[j + 3] = v * 255;
      }
      gc.putImageData(this._img, 0, 0);
      const c = s._reset(ink.op === 'xor' ? 'xor' : ink.op, ink.alpha);
      c.imageSmoothingEnabled = o.smooth !== false;
      if (c.imageSmoothingEnabled) c.imageSmoothingQuality = 'high';
      const k = s.scale;
      const x = o.x || 0;
      const y = o.y || 0;
      const w = o.w == null ? gw * (o.cell || W / gw) : o.w;
      const h = o.h == null ? gh * (o.cell || H / gh) : o.h;
      if (ink.replace) {
        c.globalCompositeOperation = 'destination-out';
        c.drawImage(this._canvas, x * k, y * k, w * k, h * k);
        c.globalCompositeOperation = 'source-over';
      }
      c.drawImage(this._canvas, x * k, y * k, w * k, h * k);
      c.imageSmoothingEnabled = true;
      s._reset();
    }
  }

  // ------------------------------------------------------------------ fonts
  const FONT_FAMILY = 'Aileron, Arial, "Helvetica Neue", Helvetica, sans-serif';
  const fonts = new Map();
  /** ImageFont.load_default(size) -> a font handle (Pillow's default is Aileron, ascent == size). */
  function font(size = 10, o = {}) {
    const k = `${size}|${o.weight || ''}|${o.family || ''}`;
    if (!fonts.has(k)) {
      fonts.set(k, Object.freeze({
        size, ascent: size, weight: o.weight || '',
        family: o.family || FONT_FAMILY,
        css: `${o.weight ? `${o.weight} ` : ''}${size}px ${o.family || FONT_FAMILY}`,
      }));
    }
    return fonts.get(k);
  }
  const DEFAULT_FONT = font(10);

  // ------------------------------------------------------------------ Draw (ImageDraw)
  function flat(xy) {
    // [(x, y), ...] | [x0, y0, x1, y1, ...] -> flat numbers
    if (!xy || !xy.length) return [];
    if (Array.isArray(xy[0]) || (typeof xy[0] === 'object' && xy[0] !== null)) {
      const out = [];
      for (const p of xy) out.push(+p[0], +p[1]);
      return out;
    }
    return Array.prototype.map.call(xy, Number);
  }
  function box4(xy) {
    const f = flat(xy);
    return [f[0], f[1], f[2], f[3]];
  }
  function opts(o, key = 'fill') {
    if (o == null) return {};
    if (typeof o !== 'object' || Array.isArray(o) || 'value' in o || 'color' in o) return { [key]: o };
    return o;
  }
  /** PIL arc angles: end wraps to >= start, at most one full turn. */
  function arcSpan(start, end) {
    let a0 = +start;
    let a1 = +end;
    if (a1 - a0 >= 360) return [0, TAU];
    while (a1 < a0) a1 += 360;
    return [radians(a0), radians(a1)];
  }
  function rrPath(c, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    if (r <= 0) { c.rect(x, y, w, h); return; }
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r);
    c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h);
    c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r);
    c.arcTo(x, y, x + r, y, r);
    c.closePath();
  }

  /**
   * ImageDraw on a Surface, in virtual pixels with PIL's conventions: boxes are inclusive
   * ([x0, y0, x1, y1] covers x0..x1), a vertex (x, y) means the pixel's centre (x+0.5, y+0.5),
   * angles are degrees clockwise from 3 o'clock. Fills: 1 lit, 0 carve, 'accent', 'xor',
   * alpha(v, a), color(css); on 'L' surfaces a number 0..255 sets the grey.
   * Every method also takes the PIL kwargs as an object: d.line(pts, {fill: 1, width: 2}).
   */
  class Draw {
    constructor(surface) { this.im = surface; this._image = surface; }

    _begin() {
      const s = this.im;
      const c = s.ctx;
      c.setTransform(s.scale, 0, 0, s.scale, 0, 0);
      c.beginPath();
      return c;
    }
    /** Paint the current path: how = 'fill' | 'stroke' | 'both' (fill + a 1px edge, PIL polygons). */
    _paint(value, how, lw = 1) {
      const s = this.im;
      const c = s.ctx;
      const ink = s.ink(value);
      if (!ink) return;
      const go = () => {
        if (how === 'fill' || how === 'both') c.fill();
        if (how === 'stroke' || how === 'both') { c.lineWidth = how === 'both' ? 1 : lw; c.stroke(); }
      };
      if (ink.replace) {
        c.globalCompositeOperation = 'destination-out';
        c.globalAlpha = 1;
        c.fillStyle = c.strokeStyle = '#000';
        go();
        if (!(ink.alpha > 0)) { c.globalCompositeOperation = 'source-over'; return; }
      }
      c.globalCompositeOperation = ink.op;
      c.globalAlpha = ink.alpha;
      c.fillStyle = c.strokeStyle = ink.style;
      go();
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
    }

    point(xy, o) {
      const { fill = 1 } = opts(o);
      const f = flat(xy);
      if (!f.length) return;
      const c = this._begin();
      for (let i = 0; i + 1 < f.length; i += 2) c.rect(f[i], f[i + 1], 1, 1);
      if (fill === XOR) {
        // XOR each speck on its own so overlapping specks cancel like the 1-bit original
        this._xorRects(f);
        return;
      }
      this._paint(fill, 'fill');
    }
    _xorRects(f) {
      const s = this.im;
      const c = s.ctx;
      c.globalCompositeOperation = 'xor';
      c.fillStyle = FRAME.palette.eye;
      for (let i = 0; i + 1 < f.length; i += 2) c.fillRect(f[i], f[i + 1], 1, 1);
      c.globalCompositeOperation = 'source-over';
    }

    line(xy, o, widthArg) {
      const op = opts(o);
      const fill = op.fill == null ? 1 : op.fill;
      const width = op.width || widthArg || 1;
      const f = flat(xy);
      if (f.length < 2) return;
      const c = this._begin();
      c.moveTo(f[0] + 0.5, f[1] + 0.5);
      if (f.length === 2) c.lineTo(f[0] + 0.5, f[1] + 0.5);
      for (let i = 2; i + 1 < f.length; i += 2) c.lineTo(f[i] + 0.5, f[i + 1] + 0.5);
      c.lineCap = width <= 1 ? 'square' : op.joint === 'curve' ? 'round' : 'butt';
      c.lineJoin = 'round';
      this._paint(fill, 'stroke', width);
      c.lineCap = 'butt';
    }

    rectangle(xy, o) {
      const { fill = null, outline = null, width = 1 } = opts(o);
      let [x0, y0, x1, y1] = box4(xy);
      if (x1 < x0 || y1 < y0) return;
      if (fill === XOR) { this._xorRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1); return; }
      if (fill != null) {
        const c = this._begin();
        c.rect(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
        this._paint(fill, 'fill');
      }
      if (outline != null) {
        const c = this._begin();
        c.rect(x0 + width / 2, y0 + width / 2, x1 - x0 + 1 - width, y1 - y0 + 1 - width);
        c.lineJoin = 'miter';
        this._paint(outline, 'stroke', width);
        c.lineJoin = 'round';
      }
    }
    _xorRect(x, y, w, h) {
      const s = this.im;
      const c = s.ctx;
      c.setTransform(s.scale, 0, 0, s.scale, 0, 0);
      c.globalCompositeOperation = 'xor';
      c.fillStyle = FRAME.palette.eye;
      c.fillRect(x, y, w, h);
      c.globalCompositeOperation = 'source-over';
    }

    rounded_rectangle(xy, o) {
      const { radius = 0, fill = null, outline = null, width = 1 } = opts(o);
      const [x0, y0, x1, y1] = box4(xy);
      if (x1 < x0 || y1 < y0) return;
      const w = x1 - x0 + 1;
      const h = y1 - y0 + 1;
      if (fill != null) {
        const c = this._begin();
        rrPath(c, x0, y0, w, h, radius);
        this._paint(fill, 'fill');
      }
      if (outline != null) {
        const c = this._begin();
        rrPath(c, x0 + width / 2, y0 + width / 2, w - width, h - width, Math.max(0, radius - width / 2));
        this._paint(outline, 'stroke', width);
      }
    }

    _ellipsePath(c, x0, y0, x1, y1, inset, a0 = 0, a1 = TAU) {
      const rx = (x1 - x0 + 1) / 2 - inset;
      const ry = (y1 - y0 + 1) / 2 - inset;
      if (rx <= 0 || ry <= 0) return false;
      c.ellipse((x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2, rx, ry, 0, a0, a1);
      return true;
    }

    ellipse(xy, o) {
      const { fill = null, outline = null, width = 1 } = opts(o);
      const [x0, y0, x1, y1] = box4(xy);
      if (x1 < x0 || y1 < y0) return;
      if (fill != null) {
        const c = this._begin();
        if (this._ellipsePath(c, x0, y0, x1, y1, 0)) this._paint(fill, 'fill');
      }
      if (outline != null) {
        const c = this._begin();
        if (this._ellipsePath(c, x0, y0, x1, y1, width / 2)) this._paint(outline, 'stroke', width);
      }
    }

    arc(xy, start, end, o) {
      const { fill = 1, width = 1 } = opts(o);
      const [x0, y0, x1, y1] = box4(xy);
      if (x1 < x0 || y1 < y0) return;
      const [a0, a1] = arcSpan(start, end);
      const c = this._begin();
      if (this._ellipsePath(c, x0, y0, x1, y1, width / 2, a0, a1)) {
        c.lineCap = 'butt';
        this._paint(fill, 'stroke', width);
      }
    }

    pieslice(xy, start, end, o) {
      const { fill = null, outline = null, width = 1 } = opts(o);
      const [x0, y0, x1, y1] = box4(xy);
      if (x1 < x0 || y1 < y0) return;
      const [a0, a1] = arcSpan(start, end);
      const cx = (x0 + x1 + 1) / 2;
      const cy = (y0 + y1 + 1) / 2;
      const build = (inset) => {
        const c = this._begin();
        c.moveTo(cx, cy);
        const ok = this._ellipsePath(c, x0, y0, x1, y1, inset, a0, a1);
        c.closePath();
        return ok;
      };
      if (fill != null && build(0)) this._paint(fill, 'fill');
      if (outline != null && build(width / 2)) this._paint(outline, 'stroke', width);
    }

    chord(xy, start, end, o) {
      const { fill = null, outline = null, width = 1 } = opts(o);
      const [x0, y0, x1, y1] = box4(xy);
      if (x1 < x0 || y1 < y0) return;
      const [a0, a1] = arcSpan(start, end);
      const build = (inset) => {
        const c = this._begin();
        const ok = this._ellipsePath(c, x0, y0, x1, y1, inset, a0, a1);
        c.closePath();
        return ok;
      };
      if (fill != null && build(0)) this._paint(fill, 'fill');
      if (outline != null && build(width / 2)) this._paint(outline, 'stroke', width);
    }

    polygon(xy, o) {
      const { fill = null, outline = null, width = 1 } = opts(o);
      const f = flat(xy);
      if (f.length < 4) return;
      const path = () => {
        const c = this._begin();
        c.moveTo(f[0] + 0.5, f[1] + 0.5);
        for (let i = 2; i + 1 < f.length; i += 2) c.lineTo(f[i] + 0.5, f[i + 1] + 0.5);
        c.closePath();
        c.lineJoin = 'round';
        return c;
      };
      if (fill != null) { path(); this._paint(fill, 'both'); }
      if (outline != null) { path(); this._paint(outline, 'stroke', width); }
    }

    /** ImageDraw.regular_polygon / bitmap are unused by the faces. */

    /** Text with PIL's default anchor 'la' (left, ascender). anchor: l/m/r x a/t/m/s/d. */
    text(xy, str, o) {
      const op = opts(o);
      const fill = op.fill == null ? 1 : op.fill;
      const f = op.font || DEFAULT_FONT;
      const anchor = op.anchor || 'la';
      const s = this.im;
      const c = s.ctx;
      const ink = s.ink(fill);
      if (!ink) return;
      c.setTransform(s.scale, 0, 0, s.scale, 0, 0);
      c.font = f.css;
      c.textAlign = anchor[0] === 'm' ? 'center' : anchor[0] === 'r' ? 'right' : 'left';
      c.textBaseline = 'alphabetic';
      const v = anchor[1] || 'a';
      const asc = f.ascent;
      const y = +xy[1] + (v === 'a' || v === 't' ? asc : v === 'm' ? asc * 0.36 : v === 'd' ? -f.size * 0.22 : 0);
      if (ink.replace) {
        c.globalCompositeOperation = 'destination-out';
        c.fillText(String(str), +xy[0], y);
      }
      c.globalCompositeOperation = ink.op;
      c.globalAlpha = ink.alpha;
      c.fillStyle = ink.style;
      c.fillText(String(str), +xy[0], y);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.textAlign = 'left';
    }
    textlength(str, o) {
      const f = (o && o.font) || (o && o.css ? o : null) || DEFAULT_FONT;
      const c = this.im.ctx;
      c.font = f.css;
      const m = c.measureText(String(str));
      return m && Number.isFinite(m.width) ? m.width : String(str).length * f.size * 0.55;
    }
    /** (x0, y0, x1, y1) of the inked text at anchor 'la' (cap-height top, baseline bottom). */
    textbbox(xy, str, o) {
      const f = (o && o.font) || (o && o.css ? o : null) || DEFAULT_FONT;
      const w = this.textlength(str, { font: f });
      const top = Math.round(f.size * 0.25);
      return [+xy[0], +xy[1] + top, +xy[0] + w, +xy[1] + f.size];
    }
  }

  // ------------------------------------------------------------------ painters.py
  /** Slanted top lid: covers to inner*h toward the nose, outer*h on the outside. */
  function brow(d, x, y, w, h, inner, outer, isRight) {
    const rt = y + h * (isRight ? outer : inner);
    const lt = y + h * (isRight ? inner : outer);
    d.polygon([[x - 2, y - 2], [x + w + 2, y - 2], [x + w + 2, rt], [x - 2, lt]], { fill: 0 });
  }
  /** Inner-down brow: a triangle whose tip drops to depth*h toward the nose. */
  function glare(d, x, y, w, h, depth, isRight) {
    const tip = isRight ? [x - 2, y + h * depth] : [x + w + 2, y + h * depth];
    d.polygon([[x - 2, y - 2], [x + w + 2, y - 2], tip], { fill: 0 });
  }
  /** Flat lids: cover down to top*h and up from bottom*h. */
  function lids(d, x, y, w, h, top = 0.0, bottom = 1.0) {
    if (top) d.rectangle([x - 1, y - 1, x + w + 1, y + h * top], { fill: 0 });
    if (bottom < 1) d.rectangle([x - 1, y + h * bottom, x + w + 1, y + h + 1], { fill: 0 });
  }
  /** 4-point twinkle centred at (cx, cy). */
  function sparkle(d, cx, cy, s, fill = 1) {
    const R = s;
    const r = s * 0.34;
    const pts = [];
    for (let k = 0; k < 8; k++) {
      const rad = k % 2 === 0 ? R : r;
      const a = -Math.PI / 2 + (k * Math.PI) / 4;
      pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
    }
    d.polygon(pts, { fill });
  }

  return {
    W, H, TAU, ORDER, TYPES, MECHANIC,
    register, lookup, get, catalog, registry,
    mood, gesture, reaction, action, vibe, widget,
    makeNow, providers, provider,
    prim: {
      ease, smoothstep, rand, look, lidOpenness, roundedRect, frame, flip, halftone, softSpot,
      pmod, floorDiv, divmod, int, pyRound, clamp, mix, radians, degrees, hypot, sign, range, TAU,
    },
    painters: { brow, glare, lids, sparkle },
    PyRandom, NpRandom, MT19937, mulberry32,
    Surface, Draw, Grid, newImage, chops, font, DEFAULT_FONT,
    XOR, ACCENT, alpha, color, parseColor,
    FRAME, beginFrame, memo, memoData,
    setSurfacePoolEnabled, getSurfacePoolStats, clearSurfacePool,
    makeCanvas, setCanvasFactory, createRecordingCanvas,
    NEAREST: 'nearest', BILINEAR: 'bilinear', BOX: 'box', BICUBIC: 'bicubic',
    MaxFilter: (n = 3) => ({ max: n }), MinFilter: (n = 3) => ({ min: n }),
  };
});
