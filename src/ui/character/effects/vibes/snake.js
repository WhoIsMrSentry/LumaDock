/*
 * vibes/snake — Snake -- Pip plays itself a *guaranteed* perfect game.
 * Ported from esplink-mcp-robot src/faces/vibes/snake.py (onboard twin: vibes/snake.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod } = LC.prim;

  // A precomputed Hamiltonian cycle visits every cell once and loops, so following it can never
  // crash and always fills the board. While the board is less than half full the head takes safe
  // shortcuts toward the food (forward along the cycle, never past its own tail); past halfway the
  // pure cycle takes over, which is what makes the win a certainty.

  const CELL = 5;                         // px per grid cell
  const COLS = 24;
  const ROWS = 12;                        // ROWS must stay even so the cycle closes (120x60 area)
  const OX = 4;
  const OY = 2;                           // board offset -> centred on the 128x64 panel
  const TICK = 0.05;                      // seconds per snake step

  // -- Hamiltonian cycle: serpentine over columns 1..COLS-1, then a return spine up column 0 --
  // cells are ids x + y * COLS
  const ORDER = [];
  for (let row = 0; row < ROWS; row++) {
    if (row % 2 === 0) for (let x = 1; x < COLS; x++) ORDER.push(x + row * COLS);
    else for (let x = COLS - 1; x > 0; x--) ORDER.push(x + row * COLS);
  }
  for (let row = ROWS - 1; row >= 0; row--) ORDER.push(row * COLS);   // ROWS even -> ends at (1,ROWS-1)
  const N = ORDER.length;                 // == COLS * ROWS
  const CYC = new Int32Array(COLS * ROWS); // cell -> position in the cycle
  ORDER.forEach((c, i) => { CYC[c] = i; });

  function neighbors(c) {
    const x = c % COLS;
    const y = Math.floor(c / COLS);
    const out = [];
    if (x + 1 < COLS) out.push(c + 1);
    if (x - 1 >= 0) out.push(c - 1);
    if (y + 1 < ROWS) out.push(c + COLS);
    if (y - 1 >= 0) out.push(c - COLS);
    return out;
  }

  /** The next head cell: a safe shortcut toward the food if the board's roomy, else the cycle step. */
  function next(snake, food) {
    const head = snake[0];
    const h = CYC[head];
    const dTail = pmod(CYC[snake[snake.length - 1]] - h, N);   // forward gap head->tail along the cycle
    const dFood = pmod(CYC[food] - h, N);
    if (N - snake.length > Math.floor(N / 2)) {               // shortcuts only while < half full (anti-trap)
      let best = null;
      let bestD = 0;
      for (const n of neighbors(head)) {
        const d = pmod(CYC[n] - h, N);
        if (d > 0 && d < dTail && d <= dFood && d > bestD) {  // ahead, before the tail, not past the food
          best = n;
          bestD = d;
        }
      }
      if (best !== null) return best;
    }
    return ORDER[(h + 1) % N];                                // strict cycle step -- always safe
  }

  function spawnFood(occupied, len, salt) {
    const free = ORDER.filter((c) => !occupied.has(c));
    return free.length ? free[Math.trunc(rand(len, salt) * free.length)] : null;
  }

  function newGame() {
    const snake = [ORDER[2], ORDER[1], ORDER[0]];             // head first, laid along the cycle
    return { snake, food: spawnFood(new Set(snake), snake.length, 0), acc: 0.0, last: null, score: 0 };
  }

  function step(g) {
    const snake = g.snake;
    const mv = next(snake, g.food);
    snake.unshift(mv);
    if (mv === g.food) {                                      // eat: grow (no tail pop)
      g.score += 1;
      if (snake.length >= N) {                                // board full -> 100%, restart
        Object.assign(g, newGame());
        return;
      }
      g.food = spawnFood(new Set(snake), snake.length, g.score);
    } else {
      snake.pop();                                            // tail follows
    }
  }

  function overlay(d, W, H, now) {
    const st = now.store;
    if (!st.game) st.game = newGame();                        // live game: per play (was module-level)
    const g = st.game;
    if (g.last === null || now < g.last || now - g.last > 1.0) {
      Object.assign(g, newGame());                            // first frame / restart / long stall -> fresh game
    }
    g.acc += g.last !== null ? now - g.last : 0.0;
    g.last = +now;
    while (g.acc >= TICK) {                                   // fixed-step, frame-rate independent
      g.acc -= TICK;
      step(g);
    }

    d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });          // the game owns the whole face

    if (g.food !== null && Math.trunc(now * 3) % 2) {         // blinking apple -> tells food from body
      const px = OX + (g.food % COLS) * CELL;
      const py = OY + Math.floor(g.food / COLS) * CELL;
      d.rectangle([px, py, px + CELL - 2, py + CELL - 2], { fill: 1 });
    }

    g.snake.forEach((c, i) => {
      const px = OX + (c % COLS) * CELL;
      const py = OY + Math.floor(c / COLS) * CELL;
      const s = i ? CELL - 1 : CELL;                          // head is a full solid block, body leaves a gap
      d.rectangle([px, py, px + s - 1, py + s - 1], { fill: 1 });
    });
  }

  return LC.vibe('snake', { mood: 'focused', overlay, still: true });
});
