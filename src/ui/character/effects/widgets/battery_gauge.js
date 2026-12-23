/*
 * widgets/battery_gauge — Battery gauge -- a big horizontal cell along the BOTTOM showing the REAL charge, a charging bolt, and a large % in the bottom-left.
 * Ported from esplink-mcp-robot src/faces/widgets/battery_gauge.py (onboard twin: widgets/battery_gauge.cpp).
 *
 * The original reads an ESP32 GPIO feed / the host PC battery / PIP_BATTERY in a daemon thread; here
 * the reading comes from the injected `battery()` provider -> {level: 0..1|null, charging: bool|null}
 * | null. No level (the default) -> the original's animated demo sweep.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pmod, pyRound, clamp } = LC.prim;

  const SEGS = 5;
  const FONT = LC.font(17);           // big % in the bottom-left corner
  // big horizontal cell along the bottom; the eyes lift up (pose) to clear it. % rides bottom-left.
  const BX = 42;                      // body x42..122 (nub +3), y44..62 -- below the lifted eyes
  const BY = 44;
  const BW = 80;
  const BH = 18;

  // data providers (host-injected; these are the synthetic defaults)
  const BATTERY = () => ({ level: null, charging: null });   // no source wired -> the demo sweep below
  const HUD_DIM = () => false;                                // hudDim() -> bool (PIP_HUD_DIM)

  /** The wired source's reading -> [level 0..1 | null, charging bool | null] (the original's _state). */
  function source(now) {
    try {
      const r = LC.provider(now, 'battery', BATTERY)();
      if (!r) return [null, null];
      const lvl = r.level == null || !Number.isFinite(+r.level) ? null : clamp(+r.level, 0, 1);
      return [lvl, r.charging == null ? null : !!r.charging];
    } catch (e) {
      return [null, null];                     // link hiccup -> drop to fallback
    }
  }

  /** Real reading, else a demo sweep (charging unknown). -> [level, charging] */
  function level(now) {
    const [lvl, chg] = source(now);
    if (lvl !== null) return [lvl, chg];
    return [0.5 + 0.5 * Math.sin(now * 0.2), null];   // no source wired -> animated placeholder
  }

  /** A lightning bolt centred at (cx,cy): an erased channel with a bright core, so it reads on
   *  filled or empty fill alike. */
  function bolt(d, cx, cy) {
    const pts = [[cx + 3, cy - 6], [cx - 2, cy - 1], [cx + 2, cy - 1], [cx - 3, cy + 6]];
    d.line(pts, { fill: 0, width: 4 });                  // dark channel
    d.line(pts, { fill: LC.ACCENT, width: 2 });          // bright bolt inside it
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const [lvl, chg] = level(now);
    const low = lvl <= 0.20 && !chg;
    const blink = low && pmod(Math.trunc(now * 3), 2) === 1;   // low + unplugged -> blink the cell (not the %)
    if (!blink) {
      d.rectangle([BX, BY, BX + BW, BY + BH], { outline: 1 });                       // body
      d.rectangle([BX + BW + 1, BY + 5, BX + BW + 3, BY + BH - 5], { fill: 1 });     // + terminal nub
      const seg = (BW - 4) / SEGS;
      const cell = low ? LC.ACCENT : 1;                                               // a low cell glows as a warning
      for (let i = 0; i < pyRound(lvl * SEGS); i++) {                                 // fills left-to-right
        const sx = BX + 2 + i * seg;
        d.rectangle([sx, BY + 2, sx + seg - 2, BY + BH - 2], { fill: cell });
      }
      if (chg) bolt(d, BX + BW / 2, BY + BH / 2);
    }
    d.text([1, H - 19], `${pyRound(lvl * 100)}%`, { font: FONT, fill: 1 });          // big % in the bottom-left
  }

  /** Lift the eyes up off the bottom gauge -- alert & high when charging, heavier/droopier on battery. */
  function pose(now) {
    if (source(now)[1]) return [0.0, -8.0 + Math.sin(now * 1.5) * 0.5, 0.85];   // charging: lifted, eyes open
    return [0.0, -6.0 + Math.sin(now * 0.8) * 0.6, 0.55];                        // on battery: lower, squashed -> weary
  }

  /** The face tracks the charge state (the engine asks every frame): focused while charging,
   *  happy once full, tired on battery. */
  function mood(face) {
    const at = { face };
    try {
      if (LC.provider(at, 'hudDim', HUD_DIM)()) return 'standby';
    } catch (e) { /* not dim */ }
    const [lvl, chg] = source(at);
    if (chg) return lvl !== null && lvl >= 0.97 ? 'happy' : 'focused';   // full -> happy; topping up -> focused
    return 'tired';                                                       // on battery -> weary
  }

  return LC.widget('battery_gauge', { mood, pose, overlay });
});
