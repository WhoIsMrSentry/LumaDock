/*
 * actions/glitch — A crash fit -- corruption tears the eyes apart (Watch Dogs style) -- "glitch".
 * Ported from esplink-mcp-robot src/faces/actions/glitch.py (onboard twin: actions/glitch.cpp).
 *
 * A self-ending state: setActivity('glitch') and it corrupts until it rolls out -- `expired`
 * flips a coin every 3 s for a 50% chance to settle back to normal. Each beat painter shares
 * (d, img, W, H, t, seed, amp); the pixel-movers work on the live frame (offscreen canvas slices).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { rand, pmod, pyRound, frame } = LC.prim;

  const _BEAT = 0.07;      // seconds per corruption beat
  const _AMP = 6;          // pixel shift the tears reach
  const _ROLL = 3.0;       // seconds per self-end roll
  const _HEAL_ODD = 0.5;   // a coin flip with _HEAL_ODD chance to settle back to normal

  /** Yank a few horizontal slices of the frame sideways -- the classic datamosh tear. */
  function _datamosh(d, img, W, H, t, seed, amp) {
    if (!img) return;
    for (let k = 0; k < 3; k++) {
      const y = pmod(seed * 13 + k * 29, H - 4);
      const h = 2 + pmod(seed + k, 4);
      const dx = pmod(seed * 7 + k * 17, 2 * amp + 1) - amp;
      const strip = img.crop([0, y, W, y + h]);
      img.paste(0, [0, y, W, y + h]);                      // clear the band, then drop it back shifted
      img.paste(strip, [dx, y]);
    }
  }

  /** Shove a couple of rectangular blocks off-register. */
  function _displaceBlocks(d, img, W, H, t, seed, amp) {
    if (!img) return;
    for (let k = 0; k < 2; k++) {
      const bw = 16 + pmod(seed * 5 + k * 11, 22);
      const bh = 6 + pmod(seed * 3 + k * 7, 12);
      const x = pmod(seed * 9 + k * 23, Math.max(1, W - bw));
      const y = pmod(seed * 4 + k * 19, Math.max(1, H - bh));
      const dx = pmod(seed * 7 + k * 13, 2 * amp + 1) - amp;
      img.paste(img.crop([x, y, x + bw, y + bh]), [x + dx, y]);
    }
  }

  /** Carve CRT scanlines and drop a chunky static band over them. */
  function _scanlines(d, img, W, H, t, seed, amp) {
    for (let y = pmod(seed, 3); y < H; y += 3) d.line([0, y, W, y], { fill: 0, width: 1 });
    const u = 4;
    const by = Math.trunc(Math.abs(Math.sin(seed * 0.13)) * Math.floor(H / 4)) * 4;
    for (let c = 0; c < Math.floor(W / u); c++) {
      if (rand(c, seed) > 0.5) d.rectangle([c * u, by, c * u + u - 1, by + u - 1], { fill: 1 });
    }
  }

  /** OR an offset copy of the frame on top -- double-vision ghosting. */
  function _ghost(d, img, W, H, t, seed, amp) {
    if (!img) return;
    img.paste(LC.chops.lighter(img, LC.chops.offset(img, amp, 0)), [0, 0]);
  }

  /** Stream short vertical dashes down the screen -- Matrix code-rain. */
  function _codeRain(d, img, W, H, t, seed, amp) {
    for (let col = 0; col < 6; col++) {
      const x = 6 + Math.floor((col * (W - 12)) / 5);
      const head = pmod(t * (20 + pmod(seed + col * 7, 14)) + col * 3.3, H + 10) - 5;
      for (let j = 0; j < 4; j++) {
        const y = Math.trunc(head - j * 5);
        if (y >= 0 && y < H) d.line([x, y, x, y + 3], { fill: 1, width: 1 });
      }
    }
  }

  /** Flip the whole frame for a hard glitch pop. */
  function _invertFlash(d, img, W, H, t, seed, amp) {
    if (!img) return;
    img.paste(img.invert(), [0, 0]);
  }

  // the state cycles through these beats in order; null = a clean flicker gap between bursts
  const _BEATS = [_datamosh, _scanlines, null, _displaceBlocks, _codeRain, null,
    _datamosh, _ghost, _invertFlash, null, _displaceBlocks, _scanlines,
    null, _codeRain, _datamosh, null, _ghost, _displaceBlocks, null,
    _scanlines, _datamosh, null];

  /** Nervous eye jitter -- chunky kicks on active beats, still on the gaps. */
  function pose(now) {
    const f = pmod(Math.trunc(now / _BEAT), _BEATS.length);
    if (_BEATS[f] === null) return [0.0, 0.0, 1.0];       // clean beat -> hold steady
    const jx = rand(f);                                    // per-beat pseudo-random 0..1
    const jy = rand(f, 7);                                 // a salt -> an independent stream
    return [(pyRound(jx * 4) - 2) * 3, (pyRound(jy * 2) - 1) * 2, 1.0];   // kick the gaze sideways/up
  }

  /** Paint this beat's corruption onto the live frame. */
  function overlay(d, W, H, now) {
    const f = pmod(Math.trunc(now / _BEAT), _BEATS.length);
    const effect = _BEATS[f];
    if (effect) effect(d, frame(d), W, H, +now, f * 7 + 1, _AMP);
  }

  /** Roll a die each 3 s window; a 50% hit ends the fit, seeded per play. */
  function expired(now) {
    const k = Math.trunc(now.t / _ROLL);                   // window index (0 = before the first roll)
    return k >= 1 && rand(now.seed + k * 7.31) < _HEAL_ODD;
  }

  return LC.action('glitch', { mood: 'scared', pose, overlay, expired });
});
