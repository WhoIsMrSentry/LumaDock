'use strict';

// LumaDock character engine (src/ui/character): catalog, determinism and scheduling rules.
// Runs in plain Node: offscreen canvases are recording stubs that log every 2D call.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const LC = require('../src/ui/character/engine.js');

const ROOT = path.join(__dirname, '..', 'src', 'ui', 'character');
const FIXED_TIME = () => new Date(2026, 11, 17, 13, 37, 5);

let sink = null;                                   // the array recording right now (null = off)
const forward = { push: (e) => { if (sink) sink.push(e); } };
LC.setCanvasFactory((w, h) => LC.createRecordingCanvas(w, h, forward));

function seeded(seed) {
  return LC.mulberry32(seed);
}

function makeFace(seed = 1, extra = {}) {
  return LC.createFace(Object.assign({ random: seeded(seed), providers: { time: FIXED_TIME } }, extra));
}

/** Render `name` from t=0 for `secs` at `fps`, recording the draw calls of the listed frames. */
function record(name, { seed = 7, secs = 1.5, fps = 20, every = 5 } = {}) {
  const log = [];
  const face = makeFace(seed);
  const ctx = LC.createRecordingCanvas(256, 128, forward).getContext('2d');
  face.update(0);
  face.play(name);
  for (let f = 1; f <= Math.round(secs * fps); f++) {
    face.update(f / fps);
    sink = f % every === 0 ? log : null;
    face.draw(ctx, { width: 256, height: 128 });
  }
  sink = null;
  return log;
}

function hash(entries) {
  let h = 2166136261;
  for (const e of entries) {
    const s = JSON.stringify(e);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  }
  return h;
}

/** Register a throwaway effect for one test, then remove it again. */
function withTemp(def, fn) {
  LC.register(def);
  try {
    return fn();
  } finally {
    LC.registry[def.type].delete(def.name);
  }
}

// ------------------------------------------------------------------ catalog

test('catalog lists exactly the 110 esplink effects in their curated groups', () => {
  const cat = LC.catalog();
  const counts = Object.fromEntries(Object.entries(cat).map(([k, v]) => [k, v.length]));
  assert.deepEqual(counts, { moods: 34, gestures: 12, reactions: 10, actions: 16, vibes: 31, widgets: 7 });
  const all = Object.values(cat).flat();
  assert.equal(all.length, 110);
  assert.equal(new Set(all).size, 110, 'names are unique across groups');
  for (const type of LC.TYPES) {
    assert.deepEqual(cat[type], [...LC.ORDER[type]], `${type} keep the original _ORDER`);
    for (const name of cat[type]) {
      const def = LC.get(type, name);
      assert.equal(def.type, type);
      assert.equal(def.name, name);
      assert.ok(fs.existsSync(path.join(ROOT, 'effects', type, `${name}.js`)), `${type}/${name}.js exists`);
    }
  }
});

test('effect definitions follow spec.py: moods, one-shot moves, loops', () => {
  const cat = LC.catalog();
  for (const name of cat.moods) {
    const m = LC.get('moods', name);
    for (const k of ['dw', 'dh', 'tilt', 'bias']) assert.equal(typeof m[k], 'number', `${name}.${k}`);
  }
  for (const type of ['gestures', 'reactions']) {
    for (const name of cat[type]) {
      const g = LC.get(type, name);
      assert.ok(g.dur > 0, `${name} has a duration`);
      assert.ok(!!g.motion !== !!g.blink, `${name} is a blink OR a motion`);
    }
  }
  for (const type of ['actions', 'vibes', 'widgets']) {
    for (const name of cat[type]) {
      const a = LC.get(type, name);
      assert.ok(a.pose || a.overlay || a.eyes || a.mood, `${name} does something`);
      if (typeof a.mood === 'string') assert.ok(LC.get('moods', a.mood), `${name} wears a real mood (${a.mood})`);
      if (a.tic) assert.ok(typeof a.tic[0] === 'function' && a.tic[1] > 0, `${name} tic is (fn, period)`);
    }
  }
  assert.equal(LC.get('moods', 'cool').bare, true, 'cool draws no engine eyes');
  assert.equal(LC.get('moods', 'dead').still, true, 'dead holds still');
  assert.deepEqual([...LC.get('gestures', 'wink_left').blink[0]], ['left']);
});

// ------------------------------------------------------------------ python parity

test('rand / rounding / modulo / seeded streams match Python', () => {
  const { rand, pyRound, pmod, floorDiv, int } = LC.prim;
  assert.equal(rand(3, 4), 0.03433192502734528);          // math.sin(...)*43758.5453 % 1.0 in CPython
  assert.equal(rand(-1.5), 0.3394301086482301);           // negative sum -> still 0..1 (Python %)
  assert.equal(rand(2265367787, 1, 9), 0.500771187551436);  // a 32-bit seed: needs CPython's compensated sum()
  assert.equal(rand(4000000000, 7, 3, 2, 1), 0.0841438987699803);
  assert.deepEqual([pyRound(2.5), pyRound(3.5), pyRound(-2.5), pyRound(0.125, 2)], [2, 4, -2, 0.12]);
  assert.deepEqual([pmod(-7, 3), pmod(7, -3), floorDiv(-7, 2), int(-3.7)], [2, -2, -4, -3]);
  const r = new LC.PyRandom(5);                             // random.Random(5)
  assert.equal(r.random(), 0.6229016948897019);
  assert.equal(r.uniform(0, 140), 103.85017849650211);
  const n = new LC.NpRandom(1234);                          // np.random.seed(1234)
  assert.deepEqual([n.random(), n.random(), n.randn()], [0.1915194503788923, 0.6221087710398319, 1.4327069684260973]);
});

// ------------------------------------------------------------------ determinism

test('every effect draws an identical call sequence for the same seed and time', () => {
  const cat = LC.catalog();
  for (const name of Object.values(cat).flat()) {
    const a = record(name);
    const b = record(name);
    assert.ok(a.length > 0, `${name} draws something`);
    assert.equal(hash(a), hash(b), `${name} is deterministic`);
    for (const entry of a) {
      for (const v of entry) {
        if (typeof v === 'number') assert.ok(Number.isFinite(v), `${name}: non-finite arg in ${JSON.stringify(entry).slice(0, 120)}`);
      }
    }
  }
});

// ------------------------------------------------------------------ scheduling rules

test('a mood change while a move plays waits, then swaps behind the 0.24 s mask blink', () => {
  const face = makeFace(3);
  face.update(0);
  face.playGesture('look_left');                  // 1.2 s motion on the move layer
  face.update(0.1);
  face.setMood('sad');
  let s = face.state();
  assert.equal(s.mood, 'neutral', 'held mood unchanged while the move plays');
  assert.equal(s.pending, 'sad');
  face.update(0.6);
  assert.equal(face.state().pending, 'sad', 'still waiting mid-gesture');
  face.update(1.25);                               // gesture expired -> masked swap this frame
  s = face.state();
  assert.equal(s.mood, 'sad');
  assert.equal(s.pending, null);
  assert.ok(s.blink, 'the swap starts a blink');
  assert.equal(s.blink.dur, 0.24);
  assert.deepEqual(s.blink.eyes.sort(), ['left', 'right']);
  assert.equal(s.blink.start, 1.25);
});

test('a free mood change swaps at once behind the mask blink; same mood clears a pending one', () => {
  const face = makeFace(4);
  face.update(0);
  face.update(0.3);                                // initial timers: no blink before 2 s
  face.setMood('happy');
  let s = face.state();
  assert.equal(s.mood, 'happy');
  assert.equal(s.blink.dur, 0.24);
  face.setMood('angry');                           // the mask blink is the move -> pending
  assert.equal(face.state().pending, 'angry');
  face.setMood('happy');                           // back to the held mood -> nothing pending
  assert.equal(face.state().pending, null);
  face.setMood('no-such-mood');
  assert.equal(face.state().pending, 'neutral', 'unknown moods fall back to neutral');
});

test('a new move preempts the old one', () => {
  const face = makeFace(5);
  face.update(0);
  face.playGesture('look_left');
  assert.equal(face.state().gesture.kind, 'look_left');
  face.update(0.2);
  face.playGesture('nod');                         // a reaction replaces the gesture
  let s = face.state();
  assert.equal(s.gesture.kind, 'nod');
  assert.equal(s.gesture.start, 0.2);
  face.playGesture('wink_right');                  // a blink clears the motion
  s = face.state();
  assert.equal(s.gesture, null);
  assert.deepEqual(s.blink.eyes, ['right']);
  assert.equal(s.blink.dur, 0.6);
  face.playGesture('scan');                        // a motion clears the blink
  s = face.state();
  assert.equal(s.blink, null);
  assert.equal(s.gesture.kind, 'scan');
  face.playGesture('none');                        // unknown / none is a no-op
  assert.equal(face.state().gesture.kind, 'scan');
});

test('a loop wears its own mood; setMood clears the loop and the held mood returns', () => {
  const face = makeFace(6);
  face.update(0);
  face.setMood('happy');
  face.update(0.5);
  face.play('glitch');                             // Action("glitch", mood="scared")
  let s = face.state();
  assert.equal(s.activity, 'glitch');
  assert.equal(s.mood, 'happy', 'the held mood is untouched');
  assert.equal(s.face, 'scared', 'the loop wears its own face');
  face.clear();
  s = face.state();
  assert.equal(s.activity, null);
  assert.equal(s.face, 'happy');
  face.play('thinking');
  assert.equal(face.state().activity, 'thinking');
  face.setMood('sad');
  assert.equal(face.state().activity, null, 'an emotion owns the face alone');
});

test('a loop whose expired() fires ends itself', () => {
  const def = LC.vibe('zz_test_expiring', { mood: 'surprised', expired: (now) => now.t >= 1.0, overlay: () => {} });
  withTemp(def, () => {
    const face = makeFace(7);
    face.update(0);
    face.play('zz_test_expiring');
    face.update(0.5);
    assert.equal(face.state().activity, 'zz_test_expiring');
    assert.equal(face.state().face, 'surprised');
    face.update(0.99);
    assert.equal(face.state().activity, 'zz_test_expiring');
    face.update(1.0);
    assert.equal(face.state().activity, null, 'expired -> back to normal');
    assert.equal(face.state().face, 'neutral');
  });
});

test('glitch self-ends on its seeded 3 s coin flips', () => {
  let ended = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const face = makeFace(seed);
    face.update(0);
    face.play('glitch');
    for (let f = 1; f <= 60 * 10; f++) {
      face.update(f / 10);
      if (!face.state().activity) {
        assert.ok(f / 10 >= 3.0, 'never before the first roll');
        ended++;
        break;
      }
    }
  }
  assert.ok(ended >= 5, 'a 50% coin every 3 s ends (almost) every run within a minute');
});

test('a loop tic plays its gesture on the period grid', () => {
  const played = [];
  const def = LC.action('zz_test_tic', { tic: [(now) => { played.push(+now); return 'wink_left'; }, 2.0], overlay: () => {} });
  withTemp(def, () => {
    const face = makeFace(8);
    face.update(0.5);
    face.play('zz_test_tic');                        // next tic aligned to the 2 s grid -> t=2
    for (let f = 6; f <= 60; f++) face.update(f / 10);
    assert.deepEqual(played.map((t) => Math.round(t * 10) / 10), [2, 4, 6]);
  });
});

test('still faces skip auto-blinks and hold the gaze centred; others blink every 2-6 s', () => {
  // random() = 0.1 -> every gap is 2.4 s and every idle glance is a centred one (no glance-blink),
  // so the only blinks left are the timer's auto-blinks (dur 0.20 s).
  const blinksOf = (mood, random) => {
    const face = LC.createFace({ random, providers: { time: FIXED_TIME } });
    face.update(0);
    face.setMood(mood);
    let blinks = 0;
    let lastStart = null;
    let maxLook = 0;
    for (let f = 1; f <= 30 * 30; f++) {
      face.update(f / 30);
      const s = face.state();
      if (s.blink && s.blink.start !== lastStart) {
        lastStart = s.blink.start;
        if (s.blink.dur === 0.2) blinks++;
      }
      maxLook = Math.max(maxLook, Math.abs(s.look[0]), Math.abs(s.look[1]));
    }
    return { blinks, maxLook };
  };
  const still = blinksOf('dead', () => 0.1);
  assert.equal(still.blinks, 0, 'no auto-blink on a still face');
  const live = blinksOf('neutral', () => 0.1);
  assert.ok(live.blinks >= 10 && live.blinks <= 12, `an auto-blink every 0.2 + 2.4 s: ${live.blinks}`);
  const wander = blinksOf('neutral', seeded(9));
  assert.ok(wander.maxLook > 0, 'idle glances move the gaze target');
  assert.equal(blinksOf('dead', seeded(9)).maxLook, 0, 'a still face holds its gaze centred');
});

test('bare moods draw no engine eyes', () => {
  const count = (mood) => {
    const face = makeFace(10);
    const ctx = LC.createRecordingCanvas(256, 128, null).getContext('2d');
    let eyes = 0;
    const orig = face._drawEye.bind(face);
    face._drawEye = (...a) => { eyes++; return orig(...a); };
    face.update(0);
    face.setMood(mood);
    face.update(1);
    face.draw(ctx, { width: 256, height: 128 });
    return eyes;
  };
  assert.equal(count('neutral'), 2);
  for (const m of ['cool', 'lovely', 'dead', 'sleepy']) assert.equal(count(m), 0, m);
});

test('update clamps dt to 0.1 s so a stall cannot teleport the eyes', () => {
  const face = makeFace(11);
  face.update(0);
  face.setMood('awe');                               // eye height target 36 + 14
  face.update(100);                                  // a 100 s stall
  const h = face.state().size[1];
  const expected = 50 + (36 - 50) * Math.exp(-0.1 / 0.11);
  assert.ok(Math.abs(h - expected) < 1e-9, `eased by one clamped step: ${h} vs ${expected}`);
});

test('play(name, gesture) routes like the original face() tool; notify sweeps on alert', () => {
  const face = makeFace(12);
  face.update(0);
  assert.equal(face.play('happy', 'nod'), 'face: happy+nod');
  assert.equal(face.state().mood, 'happy');
  assert.equal(face.state().gesture.kind, 'nod');
  face.play('idle');
  assert.equal(face.state().activity, null);
  const v = face.play('vibe');
  assert.ok(LC.catalog().vibes.includes(v.slice('face: '.length)), 'vibe = a random vibe');
  assert.equal(face.notify('ping'), 'notify: ping');
  assert.equal(face.state().gesture.kind, 'scan_sweep');
});

test('draw honours palette and scale (setTransform by device pixels)', () => {
  const face = makeFace(13);
  face.update(0);
  face.update(0.5);
  const log = [];
  const ctx = LC.createRecordingCanvas(768, 384, log).getContext('2d');
  face.draw(ctx, { width: 768, height: 384, palette: { eye: '#123456', background: '#000000' } });
  assert.equal(LC.FRAME.scale, 6);
  assert.equal(LC.FRAME.palette.eye, '#123456');
  assert.ok(log.some((e) => e[0] === 'drawImage' && e[2] === 0 && e[4] === 768), 'face layer composited at full size');
  const log2 = [];
  const ctx2 = LC.createRecordingCanvas(1536, 768, log2).getContext('2d');
  ctx2.setTransform(2, 0, 0, 2, 0, 0);               // a devicePixelRatio=2 host transform
  face.draw(ctx2, { width: 768, height: 384 });
  assert.equal(LC.FRAME.scale, 12, 'layers rasterised at device resolution');
});
