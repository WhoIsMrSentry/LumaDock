/*
 * vibes/thermal_scan — Thermal scan -- Pip becomes a thermal camera.
 * Ported from esplink-mcp-robot src/faces/vibes/thermal_scan.py (onboard twin: vibes/thermal_scan.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { smoothstep, pmod } = LC.prim;

  // A bright scan bar sweeps the WHOLE screen left<->right; both eyes glow as smooth hot cores
  // (solid centre, thin soft rim), the RIGHT eye runs hotter under a pulsing target reticle + carved
  // crosshair. Viewfinder corner brackets frame it, with a crisp HUD: a THERMAL label and a live
  // temperature. The temperature comes from the `temperature` provider (the original's DS18B20 on
  // 1-wire) -- a filled dot marks a live reading; with no data it falls back to a synthetic wander.
  // The original's 4x4 Bayer ordered dither of the heat field becomes real alpha (a Grid blit).

  const EYE_W = 36;
  const GAP = 10;                         // engine defaults -> place the eyes
  const REACH = 9.0;                      // scan-bar heat reach (px)
  const GLOW = 2.0;                       // eye sharpening: solid core, thin soft rim
  const FONT = LC.font(12);
  const SENSOR_TTL = 2.0;                 // a live reading is cached ~2 s (as the sysfs read was)

  function pose() {
    return [0.0, 0.0, 1.0];               // centred -- the scan owns the screen
  }

  function blob(dx, dy, rx2, ry2) {
    const q = (dx * dx) / rx2 + (dy * dy) / ry2;   // elliptical falloff -> eye-shaped heat
    return q < 1.0 ? 1.0 - q : 0.0;
  }

  /** Live temperature (deg C) from the injected provider, polled every ~2 s; null = no sensor. */
  function readTemp(now) {
    const st = now.store;
    if (st.at != null && now >= st.at && now - st.at < SENSOR_TTL) return st.temp;
    let v = null;
    try {
      v = LC.provider(now, 'temperature', () => null)();
    } catch (e) {
      v = null;
    }
    st.at = +now;
    st.temp = v == null || !Number.isFinite(+v) ? null : +v;
    return st.temp;
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });              // own the canvas -> thermal cold = black

    const baseLx = Math.floor((W - (2 * EYE_W + GAP)) / 2);
    const lcx = baseLx + EYE_W / 2 + ox;                          // eye heat-source centres (ride the gaze)
    const rcx = baseLx + 1.5 * EYE_W + GAP + ox;
    const cy = H / 2 + oy;
    const rx2 = 12.5 ** 2;
    const ry2 = 16.0 ** 2;                                        // eyes a touch taller than wide

    const t = pmod(now * 0.5, 1.0);
    const sweep = smoothstep(1.0 - Math.abs(2 * t - 1.0)) * (W - 1);   // eased L<->R bounce
    const coreHot = 1.15 + 0.2 * (0.5 + 0.5 * Math.sin(now * 6));      // right eye pulses hotter

    // heat field: the Bayer threshold `h > bayer` lit a fraction ~clamp(h, 0, 1) of pixels -> alpha h
    const st = now.store;
    if (!st.grid) st.grid = new LC.Grid(W, H);
    const g = st.grid;
    const data = g.data;
    for (let x = 0; x < W; x++) {
      const gap = Math.abs(x - sweep);
      const reveal = gap < REACH ? smoothstep(1.0 - gap / REACH) * 0.5 : 0.0;   // bar lights cold area
      const dxl = x - lcx;
      const dxr = x - rcx;
      for (let y = 0; y < H; y++) {
        const dy = y - cy;
        const hl = blob(dxl, dy, rx2, ry2);
        const hr = blob(dxr, dy, rx2, ry2) * coreHot;            // right eye runs hotter
        const he = hl > hr ? hl : hr;
        const h = he * GLOW + reveal;                            // GLOW -> solid core, soft only at the rim
        data[y * W + x] = h > 1 ? 1 : h;
      }
    }
    g.blit(d, { fill: 1, smooth: true });

    d.line([sweep, 0, sweep, H], { fill: 1 });                    // crisp full-height scan edge

    // Right eye = a locked target: bright pulsing ring out in the cool halo, a crosshair + inner
    // ring CARVED dark into the hot core so they read against the white.
    const pr = 14.0 + 1.5 * (0.5 + 0.5 * Math.sin(now * 6));
    d.ellipse([rcx - pr, cy - pr, rcx + pr, cy + pr], { outline: 1 });
    d.ellipse([rcx - 6, cy - 6, rcx + 6, cy + 6], { outline: 0 });
    d.line([rcx - 9, cy, rcx - 2, cy], { fill: 0 });              // gapped crosshair, dark on the hot eye
    d.line([rcx + 2, cy, rcx + 9, cy], { fill: 0 });
    d.line([rcx, cy - 9, rcx, cy - 2], { fill: 0 });
    d.line([rcx, cy + 2, rcx, cy + 9], { fill: 0 });

    for (const [cxx, cyy, sx, sy] of [[2, 2, 1, 1], [W - 3, 2, -1, 1],   // viewfinder corner brackets
      [2, H - 3, 1, -1], [W - 3, H - 3, -1, -1]]) {
      d.line([cxx, cyy, cxx + 5 * sx, cyy], { fill: 1 });
      d.line([cxx, cyy, cxx, cyy + 5 * sy], { fill: 1 });
    }

    const real = readTemp(now);                                   // live sensor, else synthetic wander
    const temp = real !== null ? real : 36.4 + 1.6 * Math.sin(now * 0.3);
    let tx = 10;
    const ty = H - 14;
    if (real !== null) {
      d.ellipse([10, H - 11, 14, H - 7], { fill: 1 });            // filled dot = live sensor
      tx = 18;
    }
    const num = temp.toFixed(1);
    d.text([tx, ty], num, { font: FONT, fill: 1 });               // value
    const dx = tx + Math.trunc(d.textlength(num, { font: FONT })) + 2;
    d.ellipse([dx, ty + 1, dx + 3, ty + 4], { outline: 1 });      // hand-drawn degree ring
    d.text([dx + 5, ty], 'C', { font: FONT, fill: 1 });
  }

  return LC.vibe('thermal_scan', { mood: 'focused', pose, overlay, still: true });
});
