/*
 * widgets/weather — Live weather widget -- icon + temperature (top-left), place name (top-right).
 * Ported from esplink-mcp-robot src/faces/widgets/weather.py (onboard twin: widgets/weather.cpp).
 *
 * The original fetches Open-Meteo / Nominatim / ipwho.is in a daemon thread; here the reading comes
 * from the injected `weather()` provider -> {temp: °C|null, code: WMO int, day: 0|1, place} | null.
 * A null reading (or temp null) is the original's offline state: a slashed cloud and '--°C'.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pmod, pyRound } = LC.prim;

  const F = LC.font(12);
  const FS = LC.font(10);             // slightly smaller, for the place name

  // synthetic default: a demo reading that steps through the WMO groups every 6 s (day, then night)
  // so every sky glyph shows -- (code, is_day, °C)
  const DEMO = [[0, 1, 24], [2, 1, 19], [3, 1, 15], [45, 1, 9], [61, 1, 12], [71, 1, -2], [95, 1, 17],
    [0, 0, 11], [2, 0, 8]];
  const DEMO_STEP = 6.0;
  function demo(now) {
    const [code, day, temp] = DEMO[pmod(Math.floor(now / DEMO_STEP), DEMO.length)];
    return { temp, code, day, place: 'Demo' };
  }

  // ----------------------------------------------------------- sky glyphs (~14px)
  function cloud(d, cx, cy) {
    d.ellipse([cx - 7, cy - 2, cx - 1, cy + 4], { fill: 1 });
    d.ellipse([cx - 3, cy - 5, cx + 4, cy + 3], { fill: 1 });
    d.ellipse([cx + 1, cy - 2, cx + 7, cy + 4], { fill: 1 });
    d.rectangle([cx - 7, cy + 2, cx + 7, cy + 5], { fill: 1 });
  }

  function sun(d, cx, cy) {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      d.line([cx + Math.cos(a) * 4, cy + Math.sin(a) * 4, cx + Math.cos(a) * 7, cy + Math.sin(a) * 7], { fill: 1 });
    }
    d.ellipse([cx - 3, cy - 3, cx + 3, cy + 3], { fill: 1 });
  }

  function moon(d, cx, cy) {
    d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], { fill: 1 });
    d.ellipse([cx - 1, cy - 5, cx + 6, cy + 3], { fill: 0 });   // carve the crescent
  }

  const THUNDER = [95, 96, 99];
  const SNOW = [71, 73, 75, 77, 85, 86];
  const FOG = [45, 48];
  const RAIN = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82];

  function icon(d, cx, cy, code, day) {
    if (THUNDER.includes(code)) {                                // thunder
      cloud(d, cx, cy - 2);
      d.line([cx, cy + 3, cx - 2, cy + 7], { fill: 1 });
      d.line([cx - 2, cy + 7, cx + 1, cy + 7], { fill: 1 });
      d.line([cx + 1, cy + 7, cx - 1, cy + 11], { fill: 1 });
    } else if (SNOW.includes(code)) {                            // snow
      cloud(d, cx, cy - 2);
      const flakes = [];
      for (let k = 0; k < 3; k++) flakes.push([cx - 4 + k * 4, cy + 8]);
      d.point(flakes, { fill: 1 });
    } else if (FOG.includes(code)) {                             // fog
      for (let k = 0; k < 4; k++) d.line([cx - 7, cy - 3 + k * 3, cx + 7, cy - 3 + k * 3], { fill: 1 });
    } else if (RAIN.includes(code)) {                            // rain
      cloud(d, cx, cy - 2);
      for (let k = 0; k < 3; k++) d.line([cx - 4 + k * 4, cy + 6, cx - 6 + k * 4, cy + 10], { fill: 1 });
    } else if (code === 1 || code === 2) {                       // partly cloudy
      (day ? sun : moon)(d, cx - 2, cy - 2);
      cloud(d, cx + 2, cy + 1);
    } else if (code === 3) {                                     // overcast
      cloud(d, cx, cy);
    } else {                                                     // clear (0)
      (day ? sun : moon)(d, cx, cy);
    }
  }

  /** The current reading -> {temp, code, day, place}, or null (offline). A throwing provider keeps
   *  the last good reading, like the original's failed fetch. */
  function reading(now) {
    const st = now.store;
    try {
      const w = LC.provider(now, 'weather', demo)(now);
      st.last = w && w.temp != null && Number.isFinite(+w.temp) ? {
        temp: pyRound(+w.temp),
        code: Math.trunc(+w.code) || 0,
        day: w.day == null ? 1 : Math.trunc(+w.day),
        place: w.place ? String(w.place) : '',
      } : null;
    } catch (e) {
      // keep the last good reading
    }
    return st.last || null;
  }

  function pose(now) {
    return [0.0, 5.0, 0.85];          // eyes sit lower + a touch smaller -> clears the top HUD row
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const w = reading(now);
    if (w === null) {                                            // offline -> slashed cloud + dashes, top-left
      cloud(d, 9, 5);
      d.line([1, 12, 17, 0], { fill: 1 });
      d.text([24, 0], '--°C', { font: F, fill: 1 });
      return;
    }
    icon(d, 9, 7, w.code, w.day);                                // icon (~x2..18) + temp, top-left
    d.text([24, 0], `${w.temp}°C`, { font: F, fill: 1 });        // gap so the icon never touches the heat
    if (w.place) d.text([W - d.textlength(w.place, { font: FS }) - 2, 1], w.place, { font: FS, fill: 1 });   // top-right
  }

  return LC.widget('weather', { mood: 'attentive', pose, overlay });
});
