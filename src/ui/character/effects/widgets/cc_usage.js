/*
 * widgets/cc_usage — Claude Code usage HUD -- the Claude Code buddy on the left (the character, not Pip's eyes) and two gauges on the right: the rolling 5-hour and weekly plan caps, each with a % and a reset countdown.
 * Ported from esplink-mcp-robot src/faces/widgets/cc_usage.py (onboard twin: widgets/cc_usage.cpp).
 *
 * The original reads ~/.claude/cc_usage.json (written by the Claude Code statusline hook); here the
 * same JSON comes from the injected `ccUsage()` provider -> {five_hour: {used_percentage: 0..100,
 * resets_at: epoch s}, seven_day: {...}} | null, and the reset countdown runs against `time()`.
 * No data -> the gauges read '--' / 'waiting'. Owns the whole screen: it clears the eyes first.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pmod, pyRound } = LC.prim;

  const F = LC.font(12);              // labels + %
  const FS = LC.font(9);              // tiny reset countdown
  const H5 = 5 * 3600;                // the rolling windows (s)
  const WK = 7 * 86400;

  // data providers (host-injected; these are the synthetic defaults)
  const TIME = () => new Date();                        // time() -> Date (wall clock)
  const HUD_DIM = () => false;                          // hudDim() -> bool (PIP_HUD_DIM)

  /** Wall clock in epoch seconds, or null when there is no clock. */
  function wallSec(now) {
    try {
      const t = LC.provider(now, 'time', TIME)();
      const ms = t == null ? NaN : t instanceof Date ? t.getTime() : +t;
      return Number.isFinite(ms) ? ms / 1000 : null;
    } catch (e) {
      return null;
    }
  }

  /** Synthetic usage: both caps fill across their window and reset on the window boundary, so the
   *  gauges, the countdown and the buddy's stress all move with time(). */
  function demo(now) {
    const wall = wallSec(now);
    if (wall === null) return null;
    const r5 = (Math.floor(wall / H5) + 1) * H5;
    const rw = (Math.floor(wall / WK) + 1) * WK;
    return {
      five_hour: { used_percentage: 18 + 80 * (1 - (r5 - wall) / H5), resets_at: r5 },
      seven_day: { used_percentage: 10 + 75 * (1 - (rw - wall) / WK), resets_at: rw },
    };
  }

  /** The statusline JSON -> {p5, pw (0..1 | null), r5At, rwAt (epoch s | 0)}. null = no data yet;
   *  a throwing provider (half-written file) keeps the last good reading. */
  function usage(now) {
    const st = now.store;
    try {
      const d = LC.provider(now, 'ccUsage', demo)(now);
      const fh = (d && d.five_hour) || {};
      const wk = (d && d.seven_day) || {};
      const pct = (v) => (v == null || !Number.isFinite(+v) ? null : Math.min(1.0, +v / 100.0));
      st.usage = { p5: pct(fh.used_percentage), pw: pct(wk.used_percentage), r5At: +fh.resets_at || 0, rwAt: +wk.resets_at || 0 };
    } catch (e) {
      // keep last good
    }
    return st.usage || { p5: null, pw: null, r5At: 0, rwAt: 0 };
  }

  /** Compact reset countdown: '2d 3h' / '4h 12m' / '7m'. */
  function fmt(secs) {
    const d = Math.floor(secs / 86400);
    const h = Math.floor(pmod(secs, 86400) / 3600);
    const m = Math.floor(pmod(secs, 3600) / 60);
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${m}m`;
    return `${m}m`;
  }

  // The Claude Code buddy -- outline straight from claudecode.svg (viewBox 24x24, y shifted up 5 so
  // it starts at 0). Drawn as one filled polygon with the two eyes carved out.
  const LOGO = [[20.998, 5.949], [24, 5.949], [24, 9.051], [21, 9.051], [21, 12.079], [19.513, 12.079],
    [19.513, 15], [18, 15], [18, 12.079], [16.513, 12.079], [16.513, 15], [15, 15],
    [15, 12.079], [9, 12.079], [9, 15], [7.488, 15], [7.488, 12.079], [6, 12.079], [6, 15],
    [4.487, 15], [4.487, 12.079], [3, 12.079], [3, 9.05], [0, 9.05], [0, 5.95], [3, 5.95],
    [3, 0], [20.998, 0]];
  const EYES = [[6, 3.102, 7.488, 5.949], [16.51, 3.102, 18, 5.949]];   // carved holes (x0,y0,x1,y1)

  /** Draw the Claude Code buddy scaled by `s` at origin (ox,oy). `t` bobs it + blinks; `stress`
   *  0..1 makes it blink fast, jitter, and sweat as a cap fills. */
  function buddy(d, ox, oy, s, t, stress) {
    oy += Math.sin(t * 2.0) * 1.5;                                    // gentle idle bob
    ox += stress >= 0.9 ? pmod(Math.trunc(t * 12), 2) : 0;            // nervous shiver when nearly capped
    d.polygon(LOGO.map(([x, y]) => [ox + x * s, oy + y * s]), { fill: 1 });
    const blink = Math.sin(t * 0.8) > 0.97 || (stress >= 0.9 && pmod(Math.trunc(t * 6), 2) === 0);
    for (const [x0, y0, x1, y1] of EYES) {                            // eyes: carved open, filled shut on a blink
      d.rectangle([ox + x0 * s, oy + y0 * s, ox + x1 * s, oy + y1 * s], { fill: blink ? 1 : 0 });
    }
    if (stress >= 0.9) {                                              // sweat bead off the top-right
      const bx = ox + 23 * s;
      const by = oy + 1;
      d.ellipse([bx, by, bx + 4, by + 5], { outline: 1 });
    }
  }

  /** A labelled gauge: 'label .... NN%' over a rounded track + fill, reset countdown below.
   *  pct null -> no data yet, shows '--' and 'waiting'. */
  function gauge(d, x, y, w, label, pct, reset) {
    d.text([x, y], label, { font: F, fill: 1 });
    const ps = pct === null ? '--' : `${pyRound(pct * 100)}%`;
    d.text([x + w - d.textlength(ps, { font: F }), y], ps, { font: F, fill: 1 });
    const by = y + 13;
    d.rounded_rectangle([x, by, x + w, by + 6], { radius: 3, outline: 1 });
    if (pct) {
      const fw = x + 1 + (w - 2) * pct;
      if (fw > x + 1) d.rounded_rectangle([x, by, fw, by + 6], { radius: 3, fill: pct >= 0.9 ? LC.ACCENT : 1 });   // nearly capped -> hot
    }
    const sub = pct !== null && reset ? `resets ${fmt(reset)}` : 'waiting';
    d.text([x, by + 8], sub, { font: FS, fill: 1 });
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const { p5, pw, r5At, rwAt } = usage(now);
    const wall = wallSec(now);
    const r5 = r5At && wall !== null ? Math.max(0.0, r5At - wall) : 0.0;
    const rw = rwAt && wall !== null ? Math.max(0.0, rwAt - wall) : 0.0;
    d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });                 // own the whole screen (drawn after the eyes)
    const s = 2.0;                                                    // logo is 24 wide -> ~48px, fits the left half
    buddy(d, 1, (H - 15 * s) / 2, s, now, Math.max(p5 || 0.0, pw || 0.0));   // buddy mirrors the fuller cap
    const px = 52;                                                    // right panel: x52..W-2
    const pw_ = W - 52 - 2;
    gauge(d, px, 2, pw_, '5H', p5, r5);
    gauge(d, px, 34, pw_, 'WK', pw, rw);
  }

  // owns the full screen; the mood only sets panel brightness (the eyes are erased)
  function mood(face) {
    try {
      return LC.provider({ face }, 'hudDim', HUD_DIM)() ? 'standby' : 'neutral';
    } catch (e) {
      return 'neutral';
    }
  }

  return LC.widget('cc_usage', { mood, overlay });
});
