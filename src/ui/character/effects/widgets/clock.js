/*
 * widgets/clock — A live clock -- HH:MM with a colon that blinks once a second.
 * Ported from esplink-mcp-robot src/faces/widgets/clock.py (onboard twin: widgets/clock.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pmod } = LC.prim;

  const F = LC.font(16);
  const two = (n) => String(n).padStart(2, '0');

  // data providers (host-injected; these are the synthetic defaults)
  const TIME = () => new Date();                        // time() -> Date (wall clock)
  const HUD_DIM = () => false;                          // hudDim() -> bool (PIP_HUD_DIM)

  function wallClock(now) {                             // the Date to show, or null (no clock)
    try {
      const t = LC.provider(now, 'time', TIME)();
      if (t == null) return null;
      const d = t instanceof Date ? t : new Date(+t);
      return Number.isFinite(d.getTime()) ? d : null;
    } catch (e) {
      return null;
    }
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const t = wallClock(now);                           // wall-clock, not the engine's monotonic `now`
    const s = t
      ? `${two(t.getHours())}${t.getMilliseconds() < 500 ? ':' : ' '}${two(t.getMinutes())}`
      : `--${pmod(now, 1.0) < 0.5 ? ':' : ' '}--`;      // no clock -> dashes (the onboard twin's offline state)
    d.text([(W - d.textlength(s, { font: F })) / 2, H - 17], s, { font: F, fill: 1 });
  }

  function mood(face) {                                 // bright by default; PIP_HUD_DIM = sleepy/dim
    try {
      return LC.provider({ face }, 'hudDim', HUD_DIM)() ? 'standby' : 'neutral';
    } catch (e) {
      return 'neutral';
    }
  }

  return LC.widget('clock', { mood, overlay });
});
