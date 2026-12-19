/*
 * vibes/game_of_life — Conway's Game of Life -- Pip's eyes come alive.
 * Ported from esplink-mcp-robot src/faces/vibes/game_of_life.py (onboard twin: vibes/game_of_life.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { frame } = LC.prim;

  // A B3/S23 cellular automaton seeds inside the eyes and crawls outward: the play area is the
  // *starting* eye footprint, captured once and grown a few px, so the cells can spill a little
  // beyond the eye outline while staying bounded. Re-seeds whenever the board settles -- static or
  // a short cycle -- after STALE seconds.
  const PX = 2;                              // px per cell -- 1px reads too small
  const COLS = 128 / PX;                     // 64 x 32 board
  const ROWS = 64 / PX;
  const N = COLS * ROWS;
  const STEP = 0.15;                         // seconds per generation -- gentle, smooth evolution
  const STALE = 10.0;                        // re-seed after this long with no genuinely new state
  const DENSITY = 0.32;                      // live fraction of the seed soup
  const GROW = 3;                            // cells the play area extends past the eye (life spills out, bounded)
  const MIN_EYE = 80;                        // px: capture only once the eyes are open -> smooth hand-off
  const HIST = 24;                           // generations kept to spot a repeat -- detects cycles up to this period
  const MAX_CATCHUP = 4;                     // cap generations advanced per frame (slow frame -> don't spiral)

  const CELL_INSET = 0.1;                    // a hairline between neighbours so each 2px cell reads as a cell
  const CELL_R = 0.42;                       // rounded cell corners

  function state(now) {                      // the Python module-level `_gol`, per play
    const s = now.store;
    if (!s.gol) s.gol = { grid: null, area: null, seedmask: null, gen_t: 0.0, fresh_t: 0.0, hist: null, seed: 0 };
    return s.gol;
  }

  function dilate(a, n) {                    // grow a boolean mask by n cells (4-neighbour, toroidal like np.roll)
    for (let k = 0; k < n; k++) {
      const o = new Uint8Array(N);
      for (let y = 0; y < ROWS; y++) {
        const up = ((y + ROWS - 1) % ROWS) * COLS;
        const dn = ((y + 1) % ROWS) * COLS;
        const row = y * COLS;
        for (let x = 0; x < COLS; x++) {
          o[row + x] = a[row + x] | a[up + x] | a[dn + x]
            | a[row + ((x + 1) % COLS)] | a[row + ((x + COLS - 1) % COLS)];
        }
      }
      a = o;
    }
    return a;
  }

  function key(grid) {                       // grid.tobytes() -> a compact string for the history
    let s = '';
    for (let i = 0; i < N; i += 16) {
      let v = 0;
      for (let j = 0; j < 16; j++) v = (v << 1) | grid[i + j];
      s += String.fromCharCode(v);
    }
    return s;
  }

  /** Lock the play area to the resting eyes (downsampled to cells), grown by GROW so life spills out. */
  function capture(g, eye, now) {
    const m = new Uint8Array(N);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {      // a cell is on if any of its 2x2 px lit
        let on = 0;
        for (let k = 0; k < PX * PX && !on; k++) {
          if (eye[(y * PX + Math.floor(k / PX)) * 128 + x * PX + (k % PX)] > 0.5) on = 1;
        }
        m[y * COLS + x] = on;
      }
    }
    g.seedmask = m;
    g.area = dilate(m, GROW);
    seed(g, now);
  }

  function seed(g, now) {
    const rng = new LC.NpRandom(1234 + g.seed);   // first soup fixed (stable showcase); each re-seed differs
    g.seed += 1;
    const grid = new Uint8Array(N);
    for (let i = 0; i < N; i++) grid[i] = (rng.random() < DENSITY ? 1 : 0) & g.seedmask[i];   // C order
    g.grid = grid;
    g.gen_t = g.fresh_t = now;
    g.hist = [key(grid)];
  }

  function step(grid) {                      // B3/S23 with toroidal wrap
    const o = new Uint8Array(N);
    for (let y = 0; y < ROWS; y++) {
      const rows = [((y + ROWS - 1) % ROWS) * COLS, y * COLS, ((y + 1) % ROWS) * COLS];
      for (let x = 0; x < COLS; x++) {
        const xl = (x + COLS - 1) % COLS;
        const xr = (x + 1) % COLS;
        let nb = 0;
        for (let r = 0; r < 3; r++) {
          const b = rows[r];
          nb += grid[b + xl] + grid[b + xr] + (r !== 1 ? grid[b + x] : 0);
        }
        o[y * COLS + x] = nb === 3 || (grid[y * COLS + x] && nb === 2) ? 1 : 0;
      }
    }
    return o;
  }

  function advance(g, now) {
    if (now < g.gen_t) seed(g, now);           // clock jumped back -> reseed in the same area
    let steps = 0;
    while (now - g.gen_t >= STEP && steps < MAX_CATCHUP) {
      const nxt = step(g.grid);
      for (let i = 0; i < N; i++) nxt[i] &= g.area[i];   // contained: cells can fill the grown area, no further
      const k = key(nxt);
      if (!g.hist.includes(k)) g.fresh_t = g.gen_t + STEP;   // a state we haven't seen lately -> still alive
      g.hist.push(k);
      if (g.hist.length > HIST) g.hist.splice(0, g.hist.length - HIST);
      g.grid = nxt;
      g.gen_t += STEP;
      steps += 1;
    }
    if (now - g.fresh_t >= STALE) seed(g, now);   // settled (static or short cycle) too long -> reset
  }

  /** The board as crisp rounded 2px cells, one path, one fill. */
  function drawCells(d, grid) {
    const c = d._begin();
    const w = PX - 2 * CELL_INSET;
    const r = CELL_R;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        if (!grid[y * COLS + x]) continue;
        const x0 = x * PX + CELL_INSET;
        const y0 = y * PX + CELL_INSET;
        c.moveTo(x0 + r, y0);
        c.arcTo(x0 + w, y0, x0 + w, y0 + w, r);
        c.arcTo(x0 + w, y0 + w, x0, y0 + w, r);
        c.arcTo(x0, y0 + w, x0, y0, r);
        c.arcTo(x0, y0, x0 + w, y0, r);
        c.closePath();
      }
    }
    d._paint(1, 'fill');
  }

  function overlay(d, W, H, now) {
    const g = state(now);
    const img = frame(d);
    if (g.area === null) {                     // first frames: capture the resting eyes ONCE, then own the frame
      if (!img) return;
      const eye = img.toArray(128, 64);
      let lit = 0;
      for (let i = 0; i < eye.length; i++) if (eye[i] > 0.5) lit++;
      if (lit < MIN_EYE) return;               // eyes still opening (swap-blink) -> wait, smooth hand-off
      capture(g, eye, +now);
    }
    advance(g, +now);
    if (!img) return;
    img.clear();                               // the board replaces the whole panel
    drawCells(d, g.grid);
  }

  return LC.vibe('game_of_life', { mood: 'neutral', overlay });
});
