/*
 * Small drawing helpers shared by the character's bodies (species.js) and clothes (accessories.js).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('./core.js') : (root.LumaCharacter = root.LumaCharacter || {});
  const api = factory();
  LC.drawing = api;
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const parsed = new Map();
  const ARGS = { M: 2, L: 2, Q: 4, C: 6, Z: 0 };

  /** Trace an SVG-like path with absolute M L Q C Z commands, e.g. 'M-4,8Q0,6 4,8Z'. */
  function path(ctx, d) {
    let cmds = parsed.get(d);
    if (!cmds) {
      cmds = [];
      for (const [, op, nums] of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
        const v = (nums.match(/-?\d*\.?\d+/g) || []).map(Number), n = ARGS[op];
        if (!n) cmds.push([op]);
        else for (let i = 0; i + n <= v.length; i += n) cmds.push([op, ...v.slice(i, i + n)]);
      }
      if (parsed.size < 400) parsed.set(d, cmds);
    }
    ctx.beginPath();
    for (const [op, ...v] of cmds) {
      if (op === 'M') ctx.moveTo(...v);
      else if (op === 'L') ctx.lineTo(...v);
      else if (op === 'Q') ctx.quadraticCurveTo(...v);
      else if (op === 'C') ctx.bezierCurveTo(...v);
      else ctx.closePath();
    }
  }

  function box(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') { ctx.roundRect(x, y, w, h, r); return; }
    const q = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.moveTo(x + q, y);
    ctx.arcTo(x + w, y, x + w, y + h, q);
    ctx.arcTo(x + w, y + h, x, y + h, q);
    ctx.arcTo(x, y + h, x, y, q);
    ctx.arcTo(x, y, x + w, y, q);
    ctx.closePath();
  }

  function oval(ctx, x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, TAU); }

  function star(ctx, cx, cy, outer, inner, points) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 ? inner : outer, a = (i * Math.PI) / points - Math.PI / 2;
      if (i) ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); else ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.closePath();
  }

  /** A heart around (cx, cy), about 2·r wide. */
  function heart(ctx, cx, cy, r) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + r * 0.95);
    ctx.bezierCurveTo(cx - r * 1.7, cy - r * 0.15, cx - r * 0.85, cy - r * 1.25, cx, cy - r * 0.45);
    ctx.bezierCurveTo(cx + r * 0.85, cy - r * 1.25, cx + r * 1.7, cy - r * 0.15, cx, cy + r * 0.95);
    ctx.closePath();
  }

  /** Fill and / or outline the current path. */
  function paint(ctx, fill, stroke, width = 1.2) {
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
  }

  /** Draw the rest a bit see-through, on top of any fade that is already going on. */
  function faded(ctx, alpha, fn) { ctx.save(); ctx.globalAlpha = (ctx.globalAlpha == null ? 1 : ctx.globalAlpha) * alpha; fn(); ctx.restore(); }

  function rgb(hex) {
    const s = String(hex || '').trim().replace('#', '');
    const n = parseInt((s.length === 3 ? s.replace(/./g, '$&$&') : s).slice(0, 6), 16);
    return Number.isNaN(n) ? [200, 220, 240] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const toHex = (v) => '#' + v.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, k) => { const x = rgb(a), y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * k)); };
  const darker = (hex, k) => toHex(rgb(hex).map((v) => v * (1 - k)));
  const lighter = (hex, k) => mix(hex, '#ffffff', k);
  /** 0 (black) … 1 (white). */
  const light = (hex) => { const [r, g, b] = rgb(hex); return (r * 299 + g * 587 + b * 114) / 255000; };

  return { TAU, path, box, oval, star, heart, paint, faded, rgb, mix, darker, lighter, light };
});
