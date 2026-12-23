/*
 * vibes/tesseract — Tesseract -- Pip's eyes dissolve into the fourth dimension, then a 4D hypercube turns slowly inside-out.
 * Ported from esplink-mcp-robot src/faces/vibes/tesseract.py (onboard twin: vibes/tesseract.cpp).
 *
 * The spin is a *simple rotation* in the x-w plane of SO(4) (constant angular velocity), viewed from a
 * fixed 3/4 tilt. The cube is born from a singularity (the 4D->3D perspective starts far away) while
 * the eyes erode outward-first, grain by grain. Near edges (4D w weighted + 3D z distance) are bold
 * (2px), far edges thin (1px), painted far-to-near.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep } = LC.prim;

  const CX = 64;
  const CY = 32;
  const R = 27;                           // final on-screen radius scale
  const DIVE = 1.8;                       // seconds for the eyes->tesseract transition
  const GAP = 0.25;                       // a frame gap longer than this -> the vibe (re)started
  const SPIN = 0.45;                      // angular velocity (rad/s) of the single x-w rotation
  const WB = 1.6;                         // w-depth weight: the front cell reads as nearer in 4D
  const BOLD = 0.55;                      // edges with mean nearness above this are drawn 2px (bold)

  // the 16 hypercube corners (x, y, z, w in -1/+1, itertools order) and the 32 edges between corners
  // that differ in exactly one coordinate
  const V0 = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) for (const w of [-1, 1]) V0.push([x, y, z, w]);
  const EDGES = [];
  for (let i = 0; i < 16; i++) {
    for (let j = i + 1; j < 16; j++) {
      let diff = 0;
      for (let a = 0; a < 4; a++) if (V0[i][a] !== V0[j][a]) diff++;
      if (diff === 1) EDGES.push([i, j]);
    }
  }

  /** A 4x4 rotation by theta in the (i, k) coordinate plane -- one generator of SO(4). */
  function planerot(theta, i, k) {
    const r = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    r[i][i] = c;
    r[k][k] = c;
    r[i][k] = -s;
    r[k][i] = s;
    return r;
  }
  function matmul(a, b) {
    const o = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        let t = 0;
        for (let k = 0; k < 4; k++) t += a[i][k] * b[k][j];
        o[i][j] = t;
      }
    }
    return o;
  }
  const VIEW = matmul(planerot(0.52, 0, 2), planerot(0.32, 1, 2));   // fixed 3/4 tilt

  // Per-pixel dissolve order, precomputed once: outer eye pixels vanish first, the centre (where the
  // cube is being born) holds longest. THRESH = (1 - dist) * 0.6 + RandomState(7).random((64, 128)) * 0.4
  const thresh = LC.memoData(() => {
    const rs = new LC.NpRandom(7);
    const t = new Float64Array(64 * 128);
    const dmax = Math.hypot(0 - CX, 0 - CY);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 128; x++) {
        const dist = Math.hypot(x - CX, y - CY) / dmax;
        t[y * 128 + x] = (1.0 - dist) * 0.6 + rs.random() * 0.4;
      }
    }
    return t;
  });

  const orient = (t) => matmul(VIEW, planerot(SPIN * t, 0, 3));   // fixed view, then the x-w spin

  /** Rotated 4D verts -> screen pts + per-vertex nearness T (1 = closest to the camera). */
  function project(V, grow) {
    const d4 = 22.0 - 19.0 * grow;        // 22 (a far point) -> 3.0: the cube inflates out of 4D
    const pts = [];
    const depth = new Float64Array(16);
    let lo = Infinity;
    let hi = -Infinity;
    for (let n = 0; n < 16; n++) {
      const [x0, y0, z0, w] = V[n];
      const s4 = 2.2 / (d4 - w);           // 4D -> 3D perspective divide
      const x = x0 * s4;
      const y = y0 * s4;
      const z = z0 * s4;
      const s3 = 2.2 / (3.2 - z);          // 3D -> 2D perspective divide
      pts.push([CX + x * s3 * R, CY + y * s3 * R]);
      depth[n] = WB * (d4 - w) + (3.2 - z);   // camera distance: through 4D (weighted) then 3D
      lo = Math.min(lo, depth[n]);
      hi = Math.max(hi, depth[n]);
    }
    const rng = hi - lo || 1.0;
    const T = new Float64Array(16);
    for (let n = 0; n < 16; n++) T[n] = 1.0 - (depth[n] - lo) / rng;
    return [pts, T];
  }

  /** Solid wireframe, far-to-near so the front cell overlays the back; near edges bold (2px). */
  function drawEdges(d, pts, T) {
    const order = EDGES.slice().sort((e, f) => (T[e[0]] + T[e[1]]) - (T[f[0]] + T[f[1]]));   // stable
    for (const [i, j] of order) {
      const w = (T[i] + T[j]) * 0.5 > BOLD ? 2 : 1;
      d.line([pts[i][0], pts[i][1], pts[j][0], pts[j][1]], { fill: 1, width: w });
    }
  }

  function overlay(d, W, H, now) {
    const s = now.store;
    if (s.last == null) s.last = -1.0;
    if (s.last < 0 || now - s.last > GAP) s.t0 = +now;   // fresh activation -> restart the dive
    s.last = +now;
    const p = (now - s.t0) / DIVE;
    const grow = smoothstep(p);
    const O = orient(now - s.t0);          // single x-w spin from the dive start
    const V = V0.map((v) => [0, 1, 2, 3].map((a) => v[0] * O[a][0] + v[1] * O[a][1] + v[2] * O[a][2] + v[3] * O[a][3]));
    const [pts, T] = project(V, grow);

    if (p < 1.0) {                         // mid-dive: dissolve the eyes outward-first (carve the grains)
      if (!s.grid) s.grid = new LC.Grid(128, 64);
      const g = s.grid.data;
      const th = thresh();
      for (let i = 0; i < g.length; i++) g[i] = th[i] > p ? 0 : 1;
      s.grid.blit(d, { fill: 0 });
    } else {                               // dive done: the wireframe owns the screen
      d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });
    }
    drawEdges(d, pts, T);
  }

  return LC.vibe('tesseract', { mood: 'awe', overlay });
});
