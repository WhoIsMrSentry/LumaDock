/*
 * actions/listening — Listening -- headphones on, into the music.
 * Ported from esplink-mcp-robot src/faces/actions/listening.py (onboard twin: actions/listening.cpp).
 *
 * The headphones were drawn on a 4x supersampled 'L' layer, BOX-downsampled and thresholded; here
 * they are drawn once at 1x as vectors (AA replaces the supersampling), keeping the original's
 * black rim (MaxFilter(3) dilate pasted with 0) and the drop's read-back screen shake.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound, frame } = LC.prim;
  const { lids } = LC.painters;

  const SONG = 9.0;              // s per song
  const GAP = 0.5;               // s of quiet between songs
  const EVENTS = [['drop', 1.6], ['bliss', 2.6], ['pause', 1.4], ['adjust', 1.2], ['lean', 2.6]];   // [moment, s]
  const EVENT_DUR = Object.fromEntries(EVENTS);
  const SS = 4;                  // the original's supersample factor (box geometry below is in its units)
  const CUP = [8, 20];           // an ear cup's shell: width, height
  const NOTES = [                // little music notes, as pixel rows (x offsets of lit pixels)
    [[2], [2], [2], [0, 1, 2], [0, 1]],                          // a quaver-ish crotchet
    [[1, 2, 3, 4], [1, 4], [1, 4], [0, 1, 3, 4], [0, 3]],        // two beamed quavers
  ];

  // -- the plan ----------------------------------------------------------------------------------------
  /** [tempo bpm, [[start s, moment, seconds], ...]] for one song -- one or two moments, apart. */
  const plan = LC.memoData((s) => {
    const bpm = 92 + rand(s, 1) * 44;
    const names = EVENTS.map((e) => e[0]);
    const out = [];
    let t = 1.2 + rand(s, 2) * 1.0;
    const count = 1 + (rand(s, 3) < 0.55 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const name = names[Math.trunc(rand(s, 4, i) * names.length)];
      if (out.some((o) => o[1] === name)) continue;
      const dur = EVENT_DUR[name];
      if (t + dur > SONG - GAP - 0.4) break;
      out.push([t, name, dur]);
      t += dur + 1.0 + rand(s, 5, i) * 1.2;
    }
    return [bpm, out];
  });

  /** [seconds into this song, its tempo, its moments, the moment under way [name, u, dur] | null]. */
  function song(now) {
    const T = now.t;
    const seed = now.seed;
    const k = Math.floor(T / SONG);
    const t = pmod(T, SONG);
    const [bpm, events] = plan(Math.trunc(rand(seed, k) * 1e6));
    let cur = null;
    for (const [a, n, d] of events) {
      if (a <= t && t < a + d) { cur = [n, t - a, d]; break; }
    }
    return [t, bpm, events, cur];
  }

  function ease(u, dur, edge = 0.3) {
    return smoothstep(Math.min(u / edge, 1.0, (dur - u) / edge));
  }

  /** 0..1 how much music's playing: fading out and in at the song change, cut by a pause. */
  function volume(t, cur) {
    let v = t < SONG - GAP ? smoothstep(Math.min(t / GAP, 1.0, (SONG - GAP - t) / GAP)) : 0.0;
    if (cur && cur[0] === 'pause') v *= 1 - ease(cur[1], cur[2], 0.15);
    return Math.max(0.0, v);
  }

  /** [beats played, 0..1 how hard this beat's thump still rings]. */
  function beat(t, bpm) {
    const b = (t * bpm) / 60;
    return [b, Math.exp(-pmod(b, 1.0) * 6)];
  }

  // -- drawing -----------------------------------------------------------------------------------------
  /** A supersampled-pixel box (inclusive, in SS units) -> the same continuous span in virtual px. */
  function ssBox(x0, y0, x1, y1) {
    return [x0 / SS, y0 / SS, (x1 + 1) / SS - 1, (y1 + 1) / SS - 1];
  }

  /** Slim over-ears, drawn smooth: a band over the top, a slider down to each cup -- a rounded shell
   *  whose grille slot pulses on the beat, and a soft cushion against Pip. `lift` (0..1) eases the right
   *  cup off its ear. */
  function headphones(img, W, H, thump, slip, lift, store) {
    const S = SS;
    const [cw, ch] = CUP;
    let lay = store.lay;                                      // one scratch layer per play (the original's `lay`)
    if (!lay || lay.scale !== img.scale) lay = store.lay = img.blank(W, H, '1', { persistent: true });
    else lay.clear();
    const g = lay.draw;
    const cy = H / 2 + 1 + slip;                              // the cups' middle
    const top = cy - ch / 2;
    const off = 4 * lift;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? 1.5 : W - 1.5 - cw + off;         // the shell, outlined
      const x1 = x0 + cw;
      g.rounded_rectangle(ssBox(x0 * S, top * S, x1 * S, (top + ch) * S), { radius: 4, outline: 1, width: 1 });
      const cx = (x0 + x1) / 2;
      const r = 2.5 + 3 * thump;                              // the grille slot, pulsing on the beat
      g.rounded_rectangle(ssBox((cx - 0.6) * S, (cy - r) * S, (cx + 0.6) * S, (cy + r) * S),
        { radius: Math.floor(S / 2) / S, fill: 1 });
      const c0 = side < 0 ? x1 : x0 - 3;                      // the cushion, a touch taller than the shell
      g.rounded_rectangle(ssBox(c0 * S, (top - 1) * S, (c0 + 3) * S, (top + ch + 1) * S),
        { radius: Math.trunc(1.5 * S) / S, fill: 1 });
      const sx = cx - 1;                                      // the slider, two rails up to the band
      g.rectangle(ssBox(sx * S, (top - 5) * S, (sx + 2) * S, top * S), { outline: 1, width: 1 });
    }
    const band = ssBox((cw / 2 + 1.5) * S, (1.5 + slip) * S, (W - cw / 2 - 1.5 + 2 * off) * S,
      (2 * (top - 5) - 1.5 + 2 * slip) * S);
    g.arc(band, 180, 360, { fill: 1, width: 2 });             // the band
    img.paste(0, [0, 0], lay.filter(LC.MaxFilter(3)));       // a black rim
    img.paste(1, [0, 0], lay);
  }

  function note(d, x, y, kind) {
    const pts = [];
    NOTES[kind].forEach((row, dy) => {
      for (const dx of row) pts.push([pyRound(x) + dx, pyRound(y) + dy]);
    });
    d.point(pts, { fill: 1 });
  }

  /** Little notes drifting up off the cups, under the band, swaying, winking out as they rise. */
  function notes(d, W, H, t, vol, seed) {
    for (let i = 0; i < 4; i++) {
      const f = pmod(t * 0.35 + i / 4, 1.0);
      if (vol * (1 - f) < 0.25 || f < 0.05) continue;
      const side = i % 2 ? -1 : 1;
      const x = (side < 0 ? 13 : W - 19) - side * 2 * f + Math.sin(t * 2 + i);
      const y = 24 - 12 * f;
      if (f < 0.8 || Math.trunc(t * 15) % 2) {
        d.rectangle([pyRound(x) - 1, pyRound(y) - 1, pyRound(x) + 5, pyRound(y) + 5], { fill: 0 });
        note(d, x, y, Math.trunc(rand(i, Math.trunc(t * 0.35 + i / 4), pmod(seed, 97)) * 2));
      }
    }
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    if (frame(d) === null) return;
    const [t, bpm, , cur] = song(now);
    const vol = volume(t, cur);
    const [, ring] = beat(t, bpm);
    const big = cur && cur[0] === 'drop' ? ease(cur[1], cur[2], 0.2) : 0.0;
    const thump = ring * vol * (1 + 1.5 * big);
    let slip = 0.0;
    if (cur && cur[0] === 'adjust') {                         // it slips down... and gets pushed back up
      const u = cur[1];
      slip = 3 * smoothstep(u / 0.35) * (1 - smoothstep((u - 0.7) / 0.35));
    }
    const lift = cur && cur[0] === 'lean' ? ease(cur[1], cur[2], 0.4) : 0.0;
    headphones(frame(d), W, H, thump, slip, lift, now.store);
    notes(d, W, H, t, vol, Math.trunc(rand(now.seed, 3) * 1e6));
    if (big && ring > 0.6) {                                  // the drop: the screen thumps with it
      const img = frame(d);
      const snap = img.copy();
      d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });
      img.paste(snap, [0, Math.trunc(t * 40) % 2 ? 1 : -1]);
    }
  }

  /** 0..1 how closed Pip's eyes are: squeezed on the drop, drifting half-shut in bliss. */
  function shut(now) {
    const [, , , cur] = song(now);
    if (!cur) return 0.0;
    const [name, u, dur] = cur;
    if (name === 'drop') return 0.7 * ease(u, dur, 0.15);
    if (name === 'bliss') return 0.5 * ease(u, dur, 0.5);
    return 0.0;
  }

  /** Pip's eyes, closing in delight on a drop or half-shut in bliss; plain otherwise. */
  function eyes(d, x, y, w, h, right, now) {
    const k = shut(now);
    if (k > 0.02) lids(d, x, y, w, h, 0.5 * k, 1 - 0.3 * k);
  }

  function pose(now) {   // bob to the beat, sway with the bar; still and keen when someone's talking
    const [t, bpm, , cur] = song(now);
    const vol = volume(t, cur);
    const [beats, ring] = beat(t, bpm);
    const sway = Math.sin((Math.PI * beats) / 2) * 2.5 * vol;   // a lean every other beat
    let gx = sway;
    let gy = -1.5 * ring * vol + 1;
    let h = 1.0;
    if (cur) {
      const [name, u, dur] = cur;
      const k = ease(u, dur);
      if (name === 'bliss') {                                 // slow and dreamy
        gx = gx * (1 - k) + Math.sin(t * 1.6) * 3 * k;
      } else if (name === 'pause') {                          // it stopped? wide eyes glancing about
        gx = gx * (1 - k) + Math.sin(u * 5) * 4 * k;
        h += 0.12 * k;
      } else if (name === 'adjust') {
        gy -= 1.5 * Math.sin((Math.PI * u) / dur);
      } else if (name === 'lean') {                           // still, keen, toward the bare ear, nodding along
        gx = gx * (1 - k) + 4 * k;
        gy = gy * (1 - k) + 2 * Math.sin(u * 5) * k;
        h -= 0.08 * k;
      } else if (name === 'drop') {
        gy += 2 * ring * k;
      }
    }
    return [gx, gy, h];
  }

  return LC.action('listening', { mood: 'attentive', pose, overlay, eyes });
});
