/*
 * LumaDock character engine — the renderer for the mood / move / loop layers.
 * A faithful JS port of esplink-mcp-robot `src/faces/engine.py` (EyeEngine), minus the threads
 * and the license-lock check: the caller drives the clock with update(nowSec) and paints with
 * draw(ctx, {x, y, width, height, palette}).
 *
 * Layers (as in the original):
 *   - a held mood (size deltas + lid paint + decor);
 *   - ONE move slot (blink / gesture / reaction): a new move preempts the old; a mood change while
 *     a move plays waits, then swaps behind a 0.24 s mask blink;
 *   - a looping activity (action / vibe / widget) with pose / overlay / eyes / tic / expired / still;
 *     it wears its own mood while it runs, and setMood() clears it;
 *   - idle life: auto-blink every 2–6 s, glances every 1.5–5 s, a 3.7 s breath, a slow rest wander.
 *
 * UMD: in the browser it extends window.LumaCharacter (load core.js first, then this, then the
 * effects — or call LumaCharacter.loadEffects()); in Node require('./engine.js') loads everything.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('./core.js') : root.LumaCharacter;
  if (!LC) throw new Error('LumaCharacter engine: load core.js first');
  const api = factory(LC, root);
  Object.assign(LC, api);
  if (isNode) {
    for (const type of LC.TYPES) {
      for (const name of LC.ORDER[type]) {
        const file = `./effects/${type}/${name}.js`;
        try {
          require(file);
        } catch (err) {
          if (!(err && err.code === 'MODULE_NOT_FOUND' && String(err.message).includes(`${name}.js`))) throw err;
        }
      }
    }
    module.exports = LC;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC, root) {
  'use strict';

  const { ease, lidOpenness, roundedRect, clamp } = LC.prim;
  const W = LC.W;
  const H = LC.H;

  const TAU_GAZE = 0.09;                                   // gaze / eye-size settle time-constants
  const TAU_SIZE = 0.11;
  const AUTO = [['left', 'right'], 0.2, 1];                // spontaneous blink (eyes, dur, reps)
  const MASK = [['left', 'right'], 0.24, 1];               // blink that hides a mood's lid swap
  const BLINK_GAP = [2.0, 6.0];                            // s between spontaneous blinks
  const IDLE_GAP = [1.5, 5.0];                             // s between idle glances
  const DEFAULT_PALETTE = Object.freeze({
    eye: '#ffffff', glow: 'rgba(120, 200, 255, 0.55)', accent: '#ff8a3d', background: '#000000',
  });

  /** Fraction of a move's (start, dur) elapsed -- unclamped, so >1 once finished. */
  const progress = (m, now) => (now - m.start) / m.dur;
  const expired = (m, now) => !!m && progress(m, now) > 1.0;

  const moods = () => LC.registry.moods;
  function move(name) {
    const n = String(name || 'none').toLowerCase();
    return LC.registry.gestures.get(n) || LC.registry.reactions.get(n) || null;
  }
  function loop(name) {
    if (!name) return null;
    const n = String(name).toLowerCase();
    return LC.registry.actions.get(n) || LC.registry.vibes.get(n) || LC.registry.widgets.get(n) || null;
  }
  const NEUTRAL = LC.mood('neutral');

  class Face {
    constructor(o = {}) {
      this.random = typeof o.random === 'function' ? o.random : Math.random;
      this.clock = typeof o.clock === 'function' ? o.clock : null;
      this.providers = Object.assign({}, o.providers);
      this.options = Object.assign({}, o);
      this.W = W;
      this.H = H;
      this.eye_w = o.eyeW || 36;
      this.eye_h = o.eyeH || 36;
      this.radius = o.radius || 12;
      this.gap = o.gap == null ? 10 : o.gap;
      this.bright = o.bright == null ? 255 : o.bright;     // panel brightness cap (max by default)
      this.base_lx = Math.floor((W - (2 * this.eye_w + this.gap)) / 2);
      this.base_ly = Math.floor((H - this.eye_h) / 2);

      this.gx = 0;                                          // eased pose
      this.gy = 0;
      this.ew = this.eye_w;
      this.eh = this.eye_h;
      this._last = null;                                    // time of the previous update (null = timers unset)
      this._now = 0;
      this._curBright = this.bright;

      this.mood = 'neutral';
      this._pending = null;                                 // mood waiting for the move layer to free
      this.look_x = 0;                                      // resting gaze target
      this.look_y = 0;
      this._blink = null;
      this._gesture = null;
      this._activity = null;
      this._actPlay = { start: 0, seed: 0, store: {} };     // (start, seed) of the current loop / held mood
      this._moodPlay = { start: 0, seed: 0, store: {} };
      this._next_blink = 0;
      this._next_idle = 0;
      this._next_tic = 0;
      this._layers = null;
    }

    // ---------------------------------------------------------------- randomness
    _uniform(a, b) { return a + (b - a) * this.random(); }
    _bits32() { return Math.floor(this.random() * 4294967296) >>> 0; }
    _newPlay(now) { return { start: now, seed: this._bits32(), store: {} }; }
    _time() { return this.clock ? this.clock() : this._now; }
    /** The clock an effect sees: `now`, plus seconds since `play` began, its seed and store. */
    _at(now, play) { return LC.makeNow(now, now - play.start, play.seed, play.store, this); }

    // ---------------------------------------------------------------- API
    /** Hold an emotional mood (unknown -> neutral). Clears any looping activity. */
    setMood(name) {
      const n = String(name || '').toLowerCase();
      const m = moods().has(n) ? n : 'neutral';
      this._activity = null;                               // an emotion owns the face alone
      if (m === this.mood) {
        this._pending = null;
      } else if (this._blink || this._gesture) {           // busy -> apply (masked) once free
        this._pending = m;
      } else {
        const now = this._time();
        this.mood = m;
        this._moodPlay = this._newPlay(now);
        this._beginBlink(now, MASK);
      }
      return this.mood;
    }

    /** Play a blink / gesture / reaction now; preempts whatever is on the move layer. */
    playGesture(name) { this._play(name, this._time()); }

    _play(name, now) {
      const g = move(name);
      if (!g) return;
      if (g.blink) {
        this._beginBlink(now, [g.blink[0], g.dur, g.blink[1]]);
      } else {                                             // enveloped motion
        this._blink = null;
        this._gesture = { kind: g.name, start: now, dur: g.dur, seed: this._bits32(), store: {} };
        this._next_blink = now + g.dur + this._uniform(...BLINK_GAP);   // no spontaneous blink piling on
      }
    }

    /** Loop an action / vibe / widget ('idle' / unknown stops it). */
    setActivity(name) {
      const act = String(name || 'idle').toLowerCase();
      const a = loop(act);
      this._activity = a ? a.name : null;
      this._actPlay = this._newPlay(this._time());
      const tic = a ? a.tic : null;
      if (tic) this._next_tic = (Math.trunc(this._actPlay.start / tic[1]) + 1) * tic[1];   // align to its period grid
    }

    /** Route any effect name to its layer: mood held, one-shot played, loop run ('idle' clears). */
    show(name) {
      const n = String(name || '').toLowerCase();
      if (moods().has(n)) this.setMood(n);
      else if (move(n)) this.playGesture(n);
      else this.setActivity(n);
    }

    /**
     * The single visual entry point (the original MCP `face(name, gesture)` tool): any effect name,
     * 'idle' to clear the loop, 'vibe' for a random vibe; `gesture` plays once over the top.
     */
    play(name, gesture = 'none') {
      let n = String(name || '').toLowerCase();
      if (n === 'vibe') {
        const vibes = LC.catalog().vibes;
        if (vibes.length) n = vibes[Math.floor(this.random() * vibes.length) % vibes.length];
      }
      this.show(n);
      this.playGesture(gesture);
      return `face: ${n}${(gesture || 'none') === 'none' ? '' : `+${gesture}`}`;
    }

    /** Look somewhere for a moment, e.g. at the mouse: x and y from -1 to 1. */
    lookAt(x, y) {
      this.look_x = clamp(+x || 0, -1, 1) * 16;
      this.look_y = clamp(+y || 0, -1, 1) * 7;
      this._next_idle = Math.max(this._next_idle, this._now + 0.7);
    }

    /** An effect as hook-map.js names it: { play, gesture } runs a loop, { mood, gesture } holds a mood. */
    wear(fx) {
      if (!fx) return;
      if (fx.play) { this.play(fx.play, fx.gesture || 'none'); return; }
      this.clear();
      if (fx.mood) this.setMood(fx.mood);
      if (fx.gesture) this.playGesture(fx.gesture);
    }

    /** Stop the looping activity (back to the held mood). */
    clear() { this.setActivity('idle'); }

    /** Grab attention: alert mood + a sweep around, looking for the human. */
    notify(reason = '') {
      this.setMood('alert');
      this.playGesture('scan_sweep');
      return `notify: ${reason || 'attention'}`;
    }

    /** The mood actually rendered: an active loop wears its own face, else the held mood. */
    _face(mood, act) {
      const a = loop(act);
      let m = a ? a.mood : null;
      if (typeof m === 'function') m = m(this);
      m = m || mood;
      return moods().has(m) ? m : 'neutral';
    }

    /** Nothing moves but the breath: the picture may be drawn less often. */
    resting() {
      return !this._blink && !this._gesture && !this._activity && !this._pending && !this._easing && this.mood === 'neutral';
    }

    /** A snapshot for UIs / tests. */
    state() {
      return {
        mood: this.mood, pending: this._pending, activity: this._activity, face: this._face(this.mood, this._activity),
        blink: this._blink ? { eyes: [...this._blink.eyes], start: this._blink.start, dur: this._blink.dur, reps: this._blink.reps } : null,
        gesture: this._gesture ? { kind: this._gesture.kind, start: this._gesture.start, dur: this._gesture.dur } : null,
        gaze: [this.gx, this.gy], size: [this.ew, this.eh], look: [this.look_x, this.look_y],
        nextBlink: this._next_blink, nextIdle: this._next_idle, time: this._now,
      };
    }

    // ---------------------------------------------------------------- frame loop
    _beginBlink(now, spec) {
      const [eyes, dur, reps] = spec;
      this._gesture = null;
      this._blink = { eyes: new Set(eyes), start: now, dur, reps };
      this._next_blink = now + dur + this._uniform(...BLINK_GAP);
    }

    /** Seed the step clock and the next spontaneous blink / glance. */
    resetTimers(now) {
      this._last = now;
      this._next_blink = now + this._uniform(...BLINK_GAP);
      this._next_idle = now + this._uniform(...IDLE_GAP);
    }

    /** Advance the engine to absolute time `nowSec` (seconds). dt is clamped to 0.1 s. */
    update(nowSec) {
      const now = +nowSec;
      if (this._last === null) this.resetTimers(now);
      const dt = clamp(now - this._last, 0, 0.1);          // a stall can't teleport the eyes
      this._last = now;
      this._now = now;
      const [face, act, lookAt] = this._schedule(now);
      this._easePose(now, dt, face, act, lookAt);
      return this;
    }

    _schedule(now) {
      if (expired(this._blink, now)) this._blink = null;
      if (expired(this._gesture, now)) this._gesture = null;
      if (this._activity) {                                // an activity that defines `expired` may self-end
        const ex = loop(this._activity).expired;
        if (ex && ex(this._at(now, this._actPlay))) this._activity = null;
      }
      const free = !(this._blink || this._gesture);
      const face = this._face(this.mood, this._activity);
      const a = loop(this._activity);
      const still = (moods().get(face) || NEUTRAL).still || (a !== null && a.still);
      const tic = a ? a.tic : null;
      if (free && this._pending) {                         // masked deferred mood swap
        this.mood = this._pending;
        this._pending = null;
        this._moodPlay = this._newPlay(now);
        this._beginBlink(now, MASK);
      } else if (free && tic && now >= this._next_tic) {   // the loop's own beat on the move layer
        const name = tic[0](this._at(now, this._actPlay));
        if (name) this._play(name, now);
        while (this._next_tic <= now) this._next_tic += tic[1];
      } else if (free && now >= this._next_blink) {        // spontaneous blink (unless the face holds still)
        if (still) this._next_blink = now + this._uniform(...BLINK_GAP);
        else this._beginBlink(now, AUTO);
      } else if (free && this._activity === null && now >= this._next_idle) {   // idle glance
        const centered = this.random() < 0.3;
        if (centered) {
          this.look_x = 0;
          this.look_y = 0;
        } else {
          this.look_x = this._uniform(-16, 16);
          this.look_y = this._uniform(-7, 7);
        }
        if (!centered && this.random() < 0.4) this._beginBlink(now, AUTO);   // eyes tend to blink as they dart
        this._next_idle = now + this._uniform(...IDLE_GAP);
      }
      if (still) {                                         // a still face holds its gaze centred
        this.look_x = 0;
        this.look_y = 0;
      }
      return [face, this._activity, [this.look_x, this.look_y]];
    }

    _easePose(now, dt, face, act, lookAt) {
      const spec = moods().get(face) || NEUTRAL;
      this._curBright = spec.bright == null ? this.bright : Math.min(spec.bright, this.bright);
      let tx;
      let ty;
      let hmult;
      const a = loop(act);
      if (a) {
        [tx, ty, hmult] = a.pose ? a.pose(this._at(now, this._actPlay)) : [0.0, 0.0, 1.0];
      } else {
        [tx, ty, hmult] = [lookAt[0], lookAt[1], 1.0];
      }
      this._easing = Math.abs(tx - this.gx) + Math.abs(ty - this.gy) > 0.6 || Math.abs(this.eye_w + spec.dw - this.ew) + Math.abs((this.eye_h + spec.dh) * hmult - this.eh) > 0.6;
      this.gx = ease(this.gx, tx, dt, TAU_GAZE);
      this.gy = ease(this.gy, ty, dt, TAU_GAZE);
      this.ew = ease(this.ew, this.eye_w + spec.dw, dt, TAU_SIZE);
      this.eh = ease(this.eh, (this.eye_h + spec.dh) * hmult, dt, TAU_SIZE);
    }

    // ---------------------------------------------------------------- motion + draw
    /** A slow breath always and, at rest, an incommensurate gaze wander -> [x, y+bob, breath]. */
    _idleLife(now, spec, busy) {
      const amp = busy ? 0.4 : spec.still ? 0.55 : 1.0;
      const w = (2 * Math.PI) / 3.7;                       // one breath per 3.7 s
      const bob = Math.sin(now * w) * amp;
      const breath = 1.0 + 0.018 * Math.sin(now * w - 0.5) * amp;
      if (busy || spec.still) return [0.0, bob, breath];
      const dx = (Math.sin(now * 0.61) + 0.5 * Math.sin(now * 1.07 + 1.2)) * 0.5;
      const dy = (Math.sin(now * 0.73 + 2.0) + 0.5 * Math.sin(now * 1.31)) * 0.32;
      return [dx, bob + dy, breath];
    }

    _gestureMove(g, now) {
      if (!g) return [0.0, 0.0, 0.0, 1.0, 1.0, 0.0];
      const p = LC.makeNow(Math.min(1.0, progress(g, now)), now - g.start, g.seed, g.store, this);
      const ret = move(g.kind).motion(p, Math.sin(p * Math.PI));   // env = sin fades it in/out
      return [ret[0], ret[1], ret[2], ret[3], ret[4], ret.length > 5 ? ret[5] : 0.0];
    }

    _drawEye(sx, y0, openness, right, tilt, bias, conv, sw, sh, breath, paint) {
      const L = this._layers;
      const es = 1.0 + (right ? bias : -bias);            // parallax: the near eye swells
      const w = Math.max(2.0, this.ew * sw * es);
      const ho = Math.max(2.0, this.eh * sh * es * breath);
      const h = Math.max(2.0, ho * openness);
      const ex = sx + (this.eye_w - w) / 2 + (right ? -conv : conv);
      const ey = y0 + (right ? tilt : -tilt) + (this.eye_h - h) / 2;   // a blink shrinks toward centre
      const r = (Math.min(w, h) * this.radius) / this.eye_w;
      const eye = L.eye;
      eye.clear();
      roundedRect(eye.draw, ex, ey, w, h, r, 1);
      if (paint) paint(eye.draw, ex, ey, w, h, r, right);   // lids carve this eye's own layer
      L.face._blit(eye, 0, 0);
    }

    _drawExtras(now, spec, act) {
      const d = this._layers.face.draw;
      const a = loop(act);
      if (spec.decor) spec.decor(d, W, H, this._at(now, a && a.mood ? this._actPlay : this._moodPlay), this.gx, this.gy);
      if (a && a.overlay) a.overlay(d, W, H, this._at(now, this._actPlay), this.gx, this.gy);
    }

    _render(now) {
      const mood = this.mood;
      const act = this._activity;
      const b = this._blink;
      const g = this._gesture;
      const spec = moods().get(this._face(mood, act)) || NEUTRAL;
      const o = b ? lidOpenness(progress(b, now), b.reps) : 1.0;   // snaps shut, eases open
      const ol = b && b.eyes.has('left') ? o : 1.0;
      const or = b && b.eyes.has('right') ? o : 1.0;
      const [dx, dy, conv, sw, sh, gbias] = this._gestureMove(g, now);
      const tilt = spec.tilt + (spec.sway ? spec.sway[0] * Math.sin(now * spec.sway[1]) : 0.0);
      const bias = spec.bias + gbias;
      const [lifex, lifey, breath] = this._idleLife(now, spec, g !== null || act !== null);

      this._layers.face.clear();
      if (!spec.bare) {                                    // 'bare' moods draw no engine eyes
        const x0 = this.base_lx + this.gx + dx + lifex;
        const y0 = this.base_ly + this.gy + dy + lifey;
        let paint = spec.paint;
        const a = loop(act);
        if (a && a.eyes) {                                 // a loop restyling the eyes themselves
          const clock = this._at(now, this._actPlay);
          paint = (d, x, y, w, h, r, right) => a.eyes(d, x, y, w, h, right, clock);
        }
        this._drawEye(x0, y0, ol, false, tilt, bias, conv, sw, sh, breath, paint);
        this._drawEye(x0 + this.eye_w + this.gap, y0, or, true, tilt, bias, conv, sw, sh, breath, paint);
      }
      this._drawExtras(now, spec, act);
    }

    _ensureLayers(scale) {
      const L = this._layers;
      if (L && Math.abs(L.scale - scale) < 1e-6) return;
      this._layers = {
        scale,
        face: new LC.Surface(W, H, { scale, persistent: true }),
        eye: new LC.Surface(W, H, { scale, persistent: true }),
      };
    }

    /**
     * Paint the face at the last update() time.
     *   ctx      a CanvasRenderingContext2D (any current transform is honoured)
     *   opts     {x, y, width, height, palette: {eye, glow, accent, background},
     *             pixelRatio (device px per ctx unit; default = the ctx transform's scale),
     *             glow (0..1 strength, default 1; false/0 = off)}
     */
    draw(ctx, opts = {}) {
      const x = opts.x || 0;
      const y = opts.y || 0;
      const width = opts.width || (ctx.canvas ? ctx.canvas.width : W);
      const height = opts.height || width / 2;
      const palette = Object.assign({}, DEFAULT_PALETTE, opts.palette);
      let k = opts.pixelRatio;
      if (k == null) {
        const m = ctx.getTransform ? ctx.getTransform() : null;
        k = m ? Math.hypot(m.a, m.b) || 1 : 1;
      }
      const scale = clamp((width / W) * k, 0.5, 24);
      LC.beginFrame({ scale, palette });
      this._ensureLayers(scale);
      this._render(this._now);

      const face = this._layers.face;
      const alpha = 0.35 + 0.65 * clamp(this._curBright / 255, 0, 1);   // OLED contrast -> opacity
      ctx.save();
      if (palette.background && palette.background !== 'transparent') {
        ctx.fillStyle = palette.background;
        ctx.fillRect(x, y, width, height);
      }
      ctx.globalAlpha *= alpha;                            // on top of the caller's own fade
      const glow = opts.glow === false ? 0 : opts.glow == null ? 1 : +opts.glow;
      if (glow > 0 && palette.glow && palette.glow !== 'transparent') {
        ctx.shadowColor = palette.glow;
        ctx.shadowBlur = 2.2 * scale * glow;               // shadowBlur ignores the transform: device px
      }
      ctx.drawImage(face.canvas, x, y, width, height);
      ctx.restore();
      return this;
    }
  }

  function createFace(o) { return new Face(o); }

  // ---------------------------------------------------------------- browser effect loader
  const here = (() => {
    try {
      const s = root && root.document && root.document.currentScript;
      return s && s.src ? s.src.replace(/[^/]*$/, '') : '';
    } catch (e) { return ''; }
  })();

  /** Browser: load every effect script (in curated order). Resolves with catalog(). */
  function loadEffects(base) {
    const doc = root && root.document;
    if (!doc) return Promise.resolve(LC.catalog());
    const dir = base || here || './';
    const jobs = [];
    for (const type of LC.TYPES) {
      for (const name of LC.ORDER[type]) {
        if (LC.registry[type].has(name)) continue;
        jobs.push(new Promise((resolve) => {
          const s = doc.createElement('script');
          s.src = `${dir}effects/${type}/${name}.js`;
          s.async = false;
          s.onload = () => resolve(true);
          s.onerror = () => { console.warn(`[LumaCharacter] missing effect ${type}/${name}`); resolve(false); };
          doc.head.appendChild(s);
        }));
      }
    }
    return Promise.all(jobs).then(() => LC.catalog());
  }

  return { createFace, Face, loadEffects, DEFAULT_PALETTE, engineConstants: { TAU_GAZE, TAU_SIZE, AUTO, MASK, BLINK_GAP, IDLE_GAP } };
});
