/*
 * actions/waiting — A centred terminal cursor that idly blinks and now and then types "waiting..." -- waiting.
 * Ported from esplink-mcp-robot src/faces/actions/waiting.py (onboard twin: actions/waiting.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod, pyRound } = LC.prim;

  const WORD = 'waiting';
  const PROMPT = '> ';
  const FULL = `${WORD}...`;

  const WIN = 5.0;           // one decision tick: every 5 s it may speak
  const CHANCE = 0.7;        // ...with this probability
  const BLINK = 1.0;         // idle cursor on/off period (s) -- a lazy ~1 Hz
  const CURW = 6;            // cursor cell width (px), reserved so the blink doesn't shift the line

  const DOT = 0.42;          // dwell per dot-count while it "thinks"
  const DOT_REPS = 2;        // how many 1->2->3 dot pulses before erasing
  const DEL = 0.05;          // per-char backspace speed (s)

  // humanized per-char type delays -> cumulative reveal schedule (uneven = natural)
  const DELAYS = [];
  for (let i = 0; i < WORD.length; i++) DELAYS.push(0.07 + 0.06 * (1.0 + Math.sin(i * 1.7)));
  const CUM = [];
  DELAYS.reduce((acc, v) => { CUM.push(acc + v); return acc + v; }, 0);
  const TYPE_DUR = CUM[CUM.length - 1];
  const DOTS_DUR = DOT_REPS * 3 * DOT;
  const DEL_DUR = FULL.length * DEL;
  const ACT_DUR = TYPE_DUR + DOTS_DUR + DEL_DUR;

  function pose(now) {   // idle stare at the prompt, the odd lazy drift
    return [Math.sin(now * 0.4) * 2, 2 + Math.sin(now * 0.6), 1.0];
  }

  /** Deterministic per-tick coin flip off the virtual clock -> true ~70% of ticks. */
  function speaks(bucket) {
    return rand(bucket + 1) < CHANCE;
  }

  /** -> [text after the prompt, cursor mode]: 'solid' typing, 'off' thinking, 'blink' idle. */
  function script(now) {
    if (!speaks(Math.trunc(now / WIN))) return ['', 'blink'];
    let t = pmod(+now, WIN);
    if (t >= ACT_DUR) return ['', 'blink'];                      // spoke already; back to idle blink
    if (t < TYPE_DUR) {                                          // 1) peck the word out, char by char
      let n = 0;
      for (const c of CUM) if (t >= c) n++;
      return [WORD.slice(0, n), 'solid'];
    }
    t -= TYPE_DUR;
    if (t < DOTS_DUR) {                                          // 2) pulse the dots while it waits
      return [WORD + '.'.repeat(pmod(Math.trunc(t / DOT), 3) + 1), 'off'];
    }
    t -= DOTS_DUR;
    return [FULL.slice(0, Math.max(0, FULL.length - Math.trunc(t / DEL) - 1)), 'solid'];   // 3) backspace it away
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {   // a centred ">_" that idly blinks, sometimes typing "waiting..."
    const [text, mode] = script(now);
    const y = H - 11;
    const line = PROMPT + text;
    const tw = d.textlength(line);
    const x = pyRound(W / 2 - (tw + CURW) / 2);                  // centre prompt+text+cursor cell as one unit, always
    d.text([x, y - 1], line, { fill: 1 });
    if (mode === 'solid' || (mode === 'blink' && pmod(+now, BLINK) < BLINK / 2)) {
      d.rectangle([x + tw + 1, y + 8, x + tw + CURW, y + 9], { fill: 1 });   // '_' cursor, just past the text
    }
  }

  return LC.action('waiting', { mood: 'bored', pose, overlay });
});
