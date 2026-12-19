/*
 * actions/processing — Processing -- Pip's eyes as a computer's front panel, showing the machine actually running.
 * Ported from esplink-mcp-robot src/faces/actions/processing.py (onboard twin: actions/processing.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, smoothstep, pmod, pyRound, frame } = LC.prim;

  const JOB = 9.0;               // s per stretch (then a fresh random string)
  const KINDS = [                // [workload, weight, [shortest, longest] s, instructions per s]
    ['run', 0.34, [1.6, 2.6], 14], ['loop', 0.2, [1.2, 2.0], 18], ['crunch', 0.18, [1.0, 1.6], 30],
    ['copy', 0.13, [0.8, 1.2], 24], ['wait', 0.1, [0.8, 1.4], 3], ['fault', 0.05, [0.9, 0.9], 0],
  ];
  const RATE = {};
  for (const [k, , , hz] of KINDS) RATE[k] = hz;
  const COLS = 4;                // lamps per eye
  const ROWS = 4;
  const BEZEL = 2;               // px of lit eye outline round the panel
  const PITCH = 6.6;             // px between lamps

  // -- the plan ----------------------------------------------------------------------------------------
  /** A random string of workloads filling JOB: [[kind, seconds], ...]; never the same twice running,
   *  never opening on a fault. */
  const plan = LC.memoData((s) => {
    const phases = [];
    let t = 0.0;
    let last = 'fault';
    let i = 0;
    while (t < JOB - 0.8) {
      i += 1;
      const options = KINDS.filter((kd) => kd[0] !== last).map((kd) => [kd[0], kd[1]]);
      let r = rand(s, i, 2) * options.reduce((acc, o) => acc + o[1], 0);
      let kind = options[0][0];
      for (const [k, w] of options) {
        if (r < w) { kind = k; break; }
        r -= w;
      }
      const [lo, hi] = KINDS.find((kd) => kd[0] === kind)[2];
      const dur = lo + rand(s, i, 3) * (hi - lo);
      phases.push([kind, dur]);
      t += dur;
      last = kind;
    }
    const out = phases.slice(0, -1);
    const end = phases[phases.length - 1];
    out.push([end[0], end[1] - (t - JOB)]);
    return out;
  });

  /** [kind, seconds into it, its length, its seed, the workload before it | null] running now. */
  function phase(now) {
    const T = now.t;
    const seed = now.seed;
    const s = Math.trunc(rand(seed, Math.floor(T / JOB)) * 1e6);
    let t = pmod(T, JOB);
    let before = null;
    const pl = plan(s);
    for (let i = 0; i < pl.length; i++) {
      const [kind, dur] = pl[i];
      if (t < dur) return [kind, t, dur, s * 31 + i, before];
      t -= dur;
      before = [kind, dur, s * 31 + i];
    }
    const [kind, dur] = pl[pl.length - 1];
    return [kind, dur, dur, s * 31 + pl.length - 1, before];
  }

  // -- the machine -------------------------------------------------------------------------------------
  /** [pc, addr, data, status] bytes after instruction n of a workload seeded s. */
  function registers(kind, n, s) {
    let pc = Math.trunc(rand(s, 1) * 200);
    let acc = Math.trunc(rand(s, 2) * 16);
    const array = Math.trunc(rand(s, 3) * 256);
    const src = Math.trunc(rand(s, 4) * 256);
    const dst = Math.trunc(rand(s, 5) * 256);
    const body = 3 + Math.trunc(rand(s, 6) * 4);           // a tight loop's length
    let addr = 0;
    let data = 0;
    let mem = 0;
    let pci = 0;
    for (let i = 0; i < n + 1; i++) {
      data = Math.trunc(rand(s, i, 7) * 256);
      if (kind === 'loop') {                                // cycle the body, walking an array
        pci = pc + (i % body);
        mem = i % body === 1 ? 1 : 0;
        addr = mem ? pmod(array + Math.floor(i / body), 256) : pci;
      } else if (kind === 'copy') {                         // load from src, store to dst, step on
        pci = pc + (i % 2);
        mem = 1;
        addr = (i % 2 === 0 ? src : dst) + Math.floor(i / 2);
        data = Math.trunc(rand(s, Math.floor(i / 2), 7) * 256);   // the same byte goes in and out
      } else if (kind === 'wait') {                         // parked polling the device
        pci = pc + (i % 2);
        mem = 1;
        addr = 0xF0 + (i % 2);
        data = 0;
      } else {                                              // straight code: step, branch, load/store
        pc += 1;
        if (rand(s, i, 8) < (kind === 'crunch' ? 0.08 : 0.13)) pc = Math.trunc(rand(s, i, 9) * 256);
        pci = pc;
        mem = rand(s, i, 10) < 0.35 ? 1 : 0;
        addr = mem ? Math.trunc(rand(s, i, 11) * 256) : pci;
      }
      acc = pmod(acc * 5 + data, 16);
    }
    const status = ((kind !== 'fault' ? 1 : 0) << 7) | ((n % 2) << 6) | (mem << 5) | ((kind === 'wait' ? 1 : 0) << 4) | acc;
    return [pmod(pci, 256), pmod(addr, 256), data, status];
  }

  /** The lamps now and a beat ago: [lit rows, lit rows one instruction back], each 4 bytes. */
  function panel(now) {
    const [kind, u, , s, before] = phase(now);
    if (kind === 'fault') {                                 // frozen where the last workload stopped
      if (before === null) return [[0, 0, 0, 0], [0, 0, 0, 0]];
      const [bk, bdur, bs] = before;
      const regs = registers(bk, Math.trunc(bdur * RATE[bk]), bs);
      regs[3] = (regs[3] & 0x7F) | (pmod(Math.trunc(u * 6), 2) << 4);   // RUN out; the WAIT lamp blinks the alarm
      return [regs, regs];
    }
    const n = Math.trunc(u * RATE[kind]);
    return [registers(kind, n, s), registers(kind, Math.max(0, n - 1), s)];
  }

  /** Each eye is half the panel: a lit bezel round a dark face; lamps lit, just-out (still glowing),
   *  or dark (just a glint). */
  function eyes(d, x, y, w, h, right, now) {
    const b = BEZEL;
    if (frame(d) === null || h < 2 * b + 3 || w < 2 * b + 3) return;   // mid-blink sliver: leave it plain
    d.rounded_rectangle([x + b, y + b, x + w - 1 - b, y + h - 1 - b], { radius: Math.max(1, Math.min(w, h) / 3 - b), fill: 0 });
    const rows = Math.max(0, Math.min(ROWS, pyRound((h - 2 * b - 4) / PITCH)));   // a blink squeezes rows out
    if (!rows) return;
    const [lit, was] = panel(now);
    const gx = (w - (COLS - 1) * PITCH) / 2;
    const gy = (h - (rows - 1) * PITCH) / 2;
    const first = Math.floor((ROWS - rows) / 2);
    const glints = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < COLS; c++) {
        const bit = 1 << (7 - c - (right ? COLS : 0));
        const cx = x + gx + c * PITCH;
        const cy = y + gy + r * PITCH;
        const k = lit[r + first] & bit ? 2.5 : was[r + first] & bit ? 1.5 : 0;
        if (k) d.ellipse([cx - k, cy - k, cx + k, cy + k], { fill: 1 });
        else glints.push([pyRound(cx), pyRound(cy)]);
      }
    }
    if (glints.length) d.point(glints, { fill: 1 });
  }

  function pose(now) {   // eyes on the work; tremble when crunching, glance off for I/O, jolt on a fault
    const [kind, u, dur] = phase(now);
    const drift = [Math.sin(now * 0.7) * 1.2, Math.sin(now * 0.5) * 0.8];
    const k = smoothstep(Math.min(u / 0.25, 1.0, (dur - u) / 0.25));
    if (kind === 'crunch') {
      return [drift[0] + Math.sin(now * 37) * 0.6 * k, drift[1] + Math.cos(now * 29) * 0.4 * k, 1.0];
    }
    if (kind === 'wait') return [-6 * k, -2 * k, 1.0];
    if (kind === 'fault') {
      const j = Math.exp(-u * 4);
      return [2.5 * Math.sin(u * 32) * j, -1.5 * j, 1.0 + 0.06 * j];
    }
    return [drift[0], drift[1], 1.0];
  }

  return LC.action('processing', { mood: 'neutral', pose, eyes });
});
