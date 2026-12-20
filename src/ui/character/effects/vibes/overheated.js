/*
 * vibes/overheated — Pip's running hot: the eyes waver behind a heat haze and thin smoke rises off the case.
 * Ported from esplink-mcp-robot src/faces/vibes/overheated.py (onboard twin: vibes/overheated.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod, pyRound, frame } = LC.prim;

  // Hot air off the face is buoyant, so the turbulent refractive field *rises*: a thin phase screen
  // advecting upward and bending the light that crosses it.
  //  * Refraction -- a 2D displacement field d(x, y, t) sampled on a coarse STEP-px mesh and
  //    interpolated between the nodes (the original warps through PIL's bilinear MESH transform).
  //    Here the frame is copied offscreen and redrawn in thin horizontal bands, each split at the
  //    mesh columns and stretched to the interpolated source span -- the same sub-pixel 2D warp,
  //    without the 1-bit threshold (edges stay smooth).
  //  * Particles -- discrete heat motes buoying off the bottom and rising, winking out at varied
  //    heights so the field is dense low and thins as it climbs.
  const RISE = 26.0;       // px/s the heat haze climbs (buoyant convection)
  const AMP = 3.0;         // px peak lateral refraction (gentle "shimmer")
  const VFRAC = 0.4;       // vertical wobble as a fraction of the lateral
  const STEP = 8;          // mesh cell size (px)
  const PARTS = 3;         // rising heat motes
  const LIFE = 2.6;        // seconds a mote rises before it respawns
  const PLUME = 0.92;      // fraction of the height a full-life mote climbs
  const BAND = 2;          // px per redrawn band inside a mesh cell (the bilinear interpolation, sliced)

  function turb(x, y) {    // three incommensurate octaves -> a smooth 2D turbulent field in ~[-1, 1]
    return (Math.sin(x * 0.21 + y * 0.17)
      + 0.6 * Math.sin(x * 0.11 - y * 0.39 + 1.3)
      + 0.35 * Math.sin(x * 0.37 + y * 0.71 + 2.7)) / 1.95;
  }

  const env = (y, H) => 0.3 + (0.7 * (H - 1 - y)) / Math.max(1, H - 1);   // shimmer grows up top

  /** Where destination pixel (x, y) samples from -> the apparent refractive shift. */
  function src(x, y, t, H) {
    const a = env(y, H) * AMP;
    const yy = y + RISE * t;                      // the turbulent field advects upward
    return [x - a * turb(x, yy), y - a * VFRAC * turb(x + 40.0, yy + 13.0)];
  }

  /** Warp the rendered eyes through the rising haze (mesh nodes every STEP px, interpolated). */
  function refract(img, now, store) {
    const W = img.w;
    const H = img.h;
    const k = img.scale;
    if (!store.snap || store.snap.scale !== k) store.snap = img.blank(W, H, img.mode, { persistent: true });
    const snap = store.snap;
    snap.clear().ctx.drawImage(img.canvas, 0, 0);   // an offscreen copy of the frame
    const c = img.clear().ctx;
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    const sw = snap.pw;
    const sh = snap.ph;
    for (let gy = 0; gy < H; gy += STEP) {
      const y1 = Math.min(gy + STEP, H);
      const row = [];                             // the mesh nodes on this cell row: [top, bottom] per column
      for (let gx = 0; gx <= W; gx += STEP) {
        const x = Math.min(gx, W);
        row.push([src(x, gy, now, H), src(x, y1, now, H)]);
      }
      for (let by = gy; by < y1; by += BAND) {
        const b1 = Math.min(by + BAND, y1);
        const v = ((by + b1) / 2 - gy) / (y1 - gy);   // band centre within the cell (bilinear v)
        const dy0 = Math.round(by * k);
        const dy1 = Math.round(b1 * k);
        for (let i = 0; i + 1 < row.length; i++) {
          const gx = i * STEP;
          const x1 = Math.min(gx + STEP, W);
          const L = row[i];
          const R = row[i + 1];
          const lx = L[0][0] + (L[1][0] - L[0][0]) * v;   // the source span across this band segment
          const rx = R[0][0] + (R[1][0] - R[0][0]) * v;
          const ly = L[0][1] + (L[1][1] - L[0][1]) * v;
          const ry = R[0][1] + (R[1][1] - R[0][1]) * v;
          const syc = (ly + ry) / 2;              // source row centre (the band's mean vertical shift)
          const hh = (b1 - by) / 2;
          let sx0 = lx * k;
          let sx1 = rx * k;
          let sy0 = (syc - hh) * k;
          let sy1 = (syc + hh) * k;
          let dx0 = Math.round(gx * k);
          let dx1 = Math.round(x1 * k);
          let ddy0 = dy0;
          let ddy1 = dy1;
          // clip the source rect to the copy (outside is dark, as PIL's transform fills 0)
          if (sx0 < 0) { dx0 += ((0 - sx0) / (sx1 - sx0)) * (dx1 - dx0); sx0 = 0; }
          if (sx1 > sw) { dx1 -= ((sx1 - sw) / (sx1 - sx0)) * (dx1 - dx0); sx1 = sw; }
          if (sy0 < 0) { ddy0 += ((0 - sy0) / (sy1 - sy0)) * (ddy1 - ddy0); sy0 = 0; }
          if (sy1 > sh) { ddy1 -= ((sy1 - sh) / (sy1 - sy0)) * (ddy1 - ddy0); sy1 = sh; }
          if (!(sx1 - sx0 > 0.01) || !(sy1 - sy0 > 0.01) || !(dx1 - dx0 > 0.01) || !(ddy1 - ddy0 > 0.01)) continue;
          c.drawImage(snap.canvas, sx0, sy0, sx1 - sx0, sy1 - sy0, dx0, ddy0, dx1 - dx0, ddy1 - ddy0);
        }
      }
    }
    img._reset();
  }

  /** Heat motes buoying off the bottom across the face: each rises over its life and dies at a
   * varied height -- so the field is dense low and thins out as it climbs. */
  function heatParticles(d, W, H, now) {
    const base = H - 1;
    const pts = [];
    for (let i = 0; i < PARTS; i++) {
      const t0 = rand(i, 1) * LIFE;
      const cyc = Math.trunc((now + t0) / LIFE);     // emission cycle -> fresh spawn each rise
      const u = pmod(now + t0, LIFE) / LIFE;        // 0..1 life fraction
      if (u > 0.2 + 0.8 * rand(i, cyc, 7) ** 2) continue;   // most motes die low -> dense base, wispy top
      const y = base - u * PLUME * H * (0.8 + 0.4 * rand(i, cyc, 5));   // per-mote climb speed
      const x = (4 + rand(i, cyc, 2) * (W - 8)                          // spawn across the bottom
        + Math.sin(now * 3.0 + i * 1.7) * (0.6 + 4 * u)                 // turbulent sway, grows w/ height
        + (rand(i, cyc, 3) - 0.5) * 2);
      if (x >= 0 && x < W && y >= 0 && y < H) pts.push([pyRound(x), pyRound(y)]);
    }
    if (pts.length) d.point(pts, { fill: 1 });
  }

  function overlay(d, W, H, now) {
    const img = frame(d);
    if (!img) return;
    refract(img, +now, now.store);   // bend the eyes through the haze
    heatParticles(d, W, H, +now);    // heat motes rising off the bottom
  }

  return LC.vibe('overheated', { mood: 'tired', overlay });
});
