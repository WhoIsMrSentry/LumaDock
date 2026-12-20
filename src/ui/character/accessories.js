/*
 * LumaDock character accessories & colour presets — 6 free slots across all 6 species.
 * Slots: head, face, neck, hand, back, aura.
 * Works both via <script> (attaches to window.LumaCharacter.accessories) and Node require().
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('./core.js') : (root.LumaCharacter = root.LumaCharacter || {});
  const api = factory(LC);
  LC.accessories = api;
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SLOTS = Object.freeze({
    head: Object.freeze(['none', 'hat', 'crown', 'beanie', 'headphones', 'horns', 'halo', 'flower']),
    face: Object.freeze(['none', 'glasses', 'sunglasses', 'monocle']),
    neck: Object.freeze(['none', 'scarf', 'bowtie', 'bandana']),
    hand: Object.freeze(['none', 'mug', 'laptop', 'wand']),
    back: Object.freeze(['none', 'cape', 'jetpack', 'wings']),
    aura: Object.freeze(['none', 'sparkle', 'sparks']),
  });

  const SLOT_ORDER = Object.freeze(['aura', 'back', 'neck', 'face', 'head', 'hand']);

  const COLOR_PRESETS = Object.freeze([
    Object.freeze({ id: 'cloud_mint', body: '#f2f7ff', body2: '#b8cce4', eye: '#00e5ff', accent: '#ff9a1f', glow: '#00e5ff' }),
    Object.freeze({ id: 'owl_amber', body: '#7c5c46', body2: '#463226', eye: '#ffd23f', accent: '#ff9d42', glow: '#ffd23f' }),
    Object.freeze({ id: 'cat_sakura', body: '#fff0f6', body2: '#f2b6d2', eye: '#ff5ca8', accent: '#ff85b3', glow: '#ff5ca8' }),
    Object.freeze({ id: 'fox_ember', body: '#f07438', body2: '#9a3614', eye: '#fff3c4', accent: '#ffd23f', glow: '#ff9a1f' }),
    Object.freeze({ id: 'penguin_frost', body: '#233146', body2: '#111824', eye: '#7fd8ff', accent: '#ff8b2c', glow: '#7fd8ff' }),
    Object.freeze({ id: 'slime_neon', body: '#38f8b2', body2: '#148862', eye: '#ffffff', accent: '#8ef0a8', glow: '#38f8b2' }),
    Object.freeze({ id: 'midnight_violet', body: '#4d3382', body2: '#241642', eye: '#b87aff', accent: '#ff5ca8', glow: '#b87aff' }),
    Object.freeze({ id: 'cobalt_cyber', body: '#234b85', body2: '#11274a', eye: '#38f8b2', accent: '#ffd23f', glow: '#38f8b2' }),
  ]);

  const DEFAULT_ANCHORS = Object.freeze({
    headY: -31,
    faceY: -2,
    faceW: 52,
    earX: 38,
    neckY: 22,
    handX: 35,
    handY: 16,
    backY: 4,
    radius: 38,
  });

  function roundBox(ctx, x, y, w, h, r) {
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.arcTo(x + w, y, x + w, y + rr, rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    ctx.lineTo(x + rr, y + h);
    ctx.arcTo(x, y + h, x, y + h - rr, rr);
    ctx.lineTo(x, y + rr);
    ctx.arcTo(x, y, x + rr, y, rr);
    ctx.closePath();
  }

  function drawStar(ctx, cx, cy, outerR, innerR, points) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / points - Math.PI / 2;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  function drawHead(ctx, item, a, opts) {
    const y = a.headY;
    const accent = opts.accentColor || '#ff9a1f';
    const eye = opts.eyeColor || '#00e5ff';

    if (item === 'hat') {
      // Sleek cap / bowler silhouette
      ctx.save();
      ctx.translate(0, y + 3);
      ctx.fillStyle = '#253244';
      ctx.strokeStyle = '#607590';
      ctx.lineWidth = 1.4;
      roundBox(ctx, -18, -17, 36, 15, 6);
      ctx.fill();
      ctx.stroke();
      // Band
      ctx.fillStyle = accent;
      ctx.fillRect(-17, -6, 34, 3.2);
      // Brim
      ctx.fillStyle = '#18212d';
      ctx.beginPath();
      ctx.ellipse(3, -1, 24, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (item === 'crown') {
      ctx.save();
      ctx.translate(0, y + 5);
      const gold = '#ffd23f';
      ctx.fillStyle = gold;
      ctx.strokeStyle = '#b8860b';
      ctx.lineWidth = 1.2;
      ctx.shadowColor = gold;
      ctx.shadowBlur = opts.glow ? 8 : 0;
      ctx.beginPath();
      ctx.moveTo(-17, 0);
      ctx.lineTo(-19, -17);
      ctx.lineTo(-9, -9);
      ctx.lineTo(0, -21);
      ctx.lineTo(9, -9);
      ctx.lineTo(19, -17);
      ctx.lineTo(17, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = eye;
      ctx.beginPath();
      ctx.arc(0, -7.5, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff4d79';
      ctx.beginPath();
      ctx.arc(-9.5, -5.5, 1.9, 0, Math.PI * 2);
      ctx.arc(9.5, -5.5, 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (item === 'beanie') {
      ctx.save();
      ctx.translate(0, y + 4);
      // Pom-pom
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(0, -18, 5, 0, Math.PI * 2);
      ctx.fill();
      // Dome
      const g = ctx.createLinearGradient(0, -17, 0, 0);
      g.addColorStop(0, accent);
      g.addColorStop(1, '#c9562a');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, -2, 20, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      // Ribbed cuff
      ctx.fillStyle = '#1e293b';
      roundBox(ctx, -22, -4, 44, 7.5, 3.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1;
      for (let x = -16; x <= 16; x += 6) {
        ctx.beginPath();
        ctx.moveTo(x, -3.5);
        ctx.lineTo(x, 3);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (item === 'headphones') {
      ctx.save();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 4.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, a.faceY, a.earX, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      ctx.strokeStyle = eye;
      ctx.lineWidth = 1.8;
      ctx.shadowColor = eye;
      ctx.shadowBlur = opts.glow ? 6 : 0;
      ctx.beginPath();
      ctx.arc(0, a.faceY, a.earX, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
      ctx.shadowBlur = 0;
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = eye;
        ctx.lineWidth = 1.8;
        roundBox(ctx, side * a.earX - 5.5, a.faceY - 10, 11, 20, 5);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (item === 'horns') {
      ctx.save();
      for (const side of [-1, 1]) {
        const g = ctx.createLinearGradient(0, y + 6, side * 24, y - 16);
        g.addColorStop(0, '#1e293b');
        g.addColorStop(1, '#ff3b6b');
        ctx.fillStyle = g;
        ctx.strokeStyle = '#ff85a8';
        ctx.lineWidth = 1.3;
        ctx.shadowColor = '#ff3b6b';
        ctx.shadowBlur = opts.glow ? 6 : 0;
        ctx.beginPath();
        ctx.moveTo(side * 10, y + 4);
        ctx.quadraticCurveTo(side * 18, y - 8, side * 25, y - 16);
        ctx.quadraticCurveTo(side * 24, y - 2, side * 20, y + 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (item === 'halo') {
      const hover = Math.sin((opts.nowSec || 0) * 3.1) * 1.8;
      ctx.save();
      ctx.translate(0, y - 7 + hover);
      ctx.strokeStyle = eye;
      ctx.shadowColor = eye;
      ctx.shadowBlur = opts.glow ? 10 : 0;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, 19, 4.8, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 19, 4.8, 0, 0, Math.PI);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (item === 'flower') {
      ctx.save();
      ctx.translate(15, y + 3);
      ctx.rotate(0.24);
      const petals = 5;
      ctx.fillStyle = '#ff7eb6';
      ctx.strokeStyle = '#ffc2dd';
      ctx.lineWidth = 0.8;
      for (let i = 0; i < petals; i++) {
        const ang = (i * Math.PI * 2) / petals;
        ctx.beginPath();
        ctx.ellipse(Math.cos(ang) * 5.2, Math.sin(ang) * 5.2, 4.2, 3.2, ang, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.arc(0, 0, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawFace(ctx, item, a, opts) {
    const y = a.faceY;
    const eye = opts.eyeColor || '#00e5ff';

    if (item === 'glasses') {
      ctx.save();
      ctx.translate(0, y);
      ctx.strokeStyle = '#e2e8f0';
      ctx.fillStyle = 'rgba(186, 230, 253, 0.14)';
      ctx.lineWidth = 1.8;
      for (const side of [-1, 1]) {
        roundBox(ctx, side === -1 ? -22 : 4, -8, 18, 14, 4);
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-4, -2);
      ctx.lineTo(4, -2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (item === 'sunglasses') {
      ctx.save();
      ctx.translate(0, y);
      const grad = ctx.createLinearGradient(-24, -9, 24, 5);
      grad.addColorStop(0, '#ff2a85');
      grad.addColorStop(0.5, '#7b2cbf');
      grad.addColorStop(1, eye);
      ctx.fillStyle = grad;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.shadowColor = eye;
      ctx.shadowBlur = opts.glow ? 6 : 0;
      ctx.beginPath();
      ctx.moveTo(-24, -8);
      ctx.lineTo(24, -8);
      ctx.lineTo(20, 4);
      ctx.lineTo(5, 4);
      ctx.lineTo(0, -1);
      ctx.lineTo(-5, 4);
      ctx.lineTo(-20, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (item === 'monocle') {
      ctx.save();
      ctx.translate(13, y - 1);
      ctx.fillStyle = 'rgba(253, 224, 71, 0.16)';
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Glint
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, -2.3, -1.5);
      ctx.stroke();
      // Chain
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(9.5, 3);
      ctx.quadraticCurveTo(13, 14, 7, 25);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawNeck(ctx, item, a, opts) {
    const y = a.neckY;
    const accent = opts.accentColor || '#ff5ca8';

    if (item === 'scarf') {
      ctx.save();
      ctx.translate(0, y);
      ctx.fillStyle = accent;
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 1.1;
      // Trailing tail
      roundBox(ctx, 5, 1, 9, 16, 3.5);
      ctx.fill();
      ctx.stroke();
      // Collar wrap
      roundBox(ctx, -23, -4, 46, 9.5, 4.5);
      ctx.fill();
      ctx.stroke();
      // Stripes on tail
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(6, 11, 7, 2.2);
      ctx.restore();
      return;
    }

    if (item === 'bowtie') {
      ctx.save();
      ctx.translate(0, y + 1);
      ctx.fillStyle = accent;
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-11, -5.5);
      ctx.lineTo(-11, 5.5);
      ctx.closePath();
      ctx.moveTo(0, 0);
      ctx.lineTo(11, -5.5);
      ctx.lineTo(11, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (item === 'bandana') {
      ctx.save();
      ctx.translate(0, y - 1);
      ctx.fillStyle = accent;
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-21, -2);
      ctx.lineTo(21, -2);
      ctx.lineTo(0, 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.arc(0, 5, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawHand(ctx, item, a, opts) {
    const t = opts.nowSec || 0;
    const bob = Math.sin(t * 2.8) * 1.4;
    ctx.save();
    ctx.translate(a.handX, a.handY + bob);

    if (item === 'mug') {
      // Handle
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(6.5, 2, 3.8, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      // Cup
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.1;
      roundBox(ctx, -6, -5, 13, 14, 2.5);
      ctx.fill();
      ctx.stroke();
      // Steam curls
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.2;
      for (const ox of [-2, 3]) {
        const w = Math.sin(t * 4 + ox) * 1.6;
        ctx.beginPath();
        ctx.moveTo(ox, -7);
        ctx.quadraticCurveTo(ox + w, -11, ox - w, -15);
        ctx.stroke();
      }
    } else if (item === 'laptop') {
      ctx.rotate(-0.18);
      // Screen
      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = opts.eyeColor || '#00e5ff';
      ctx.lineWidth = 1.2;
      roundBox(ctx, -9, -11, 18, 12, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = opts.eyeColor || '#00e5ff';
      ctx.globalAlpha = 0.28;
      ctx.fillRect(-7, -9, 14, 8);
      ctx.globalAlpha = 1;
      // Keyboard deck
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.moveTo(-10, 1);
      ctx.lineTo(10, 1);
      ctx.lineTo(13, 5.5);
      ctx.lineTo(-12, 5.5);
      ctx.closePath();
      ctx.fill();
    } else if (item === 'wand') {
      ctx.rotate(0.28 + Math.sin(t * 3.6) * 0.08);
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2, 12);
      ctx.lineTo(3, -9);
      ctx.stroke();
      ctx.fillStyle = '#ffd23f';
      ctx.strokeStyle = '#fffbeb';
      ctx.lineWidth = 1;
      ctx.shadowColor = '#ffd23f';
      ctx.shadowBlur = opts.glow ? 8 : 0;
      drawStar(ctx, 3.5, -12, 6.2, 2.7, 5);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBack(ctx, item, a, opts) {
    const t = opts.nowSec || 0;
    const accent = opts.accentColor || '#ff5ca8';
    const eye = opts.eyeColor || '#00e5ff';

    if (item === 'cape') {
      const sway = Math.sin(t * 2.5) * 3;
      ctx.save();
      ctx.translate(0, a.backY);
      const g = ctx.createLinearGradient(0, -14, 0, 34);
      g.addColorStop(0, accent);
      g.addColorStop(1, '#311042');
      ctx.fillStyle = g;
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-22, -10);
      ctx.quadraticCurveTo(-36 + sway, 16, -32 + sway, 33);
      ctx.quadraticCurveTo(0, 37, 32 + sway, 33);
      ctx.quadraticCurveTo(36 + sway, 16, 22, -10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (item === 'jetpack') {
      ctx.save();
      ctx.translate(0, a.backY);
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#334155';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.2;
        roundBox(ctx, side * 34 - 5, -10, 10, 22, 4);
        ctx.fill();
        ctx.stroke();
        // Thruster flame
        const flame = 7 + Math.sin(t * 24 + side) * 2.5;
        ctx.fillStyle = '#ff9a1f';
        ctx.beginPath();
        ctx.moveTo(side * 34 - 3.5, 12);
        ctx.lineTo(side * 34, 12 + flame);
        ctx.lineTo(side * 34 + 3.5, 12);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (item === 'wings') {
      const flap = Math.sin(t * 4.5) * 0.14;
      ctx.save();
      ctx.translate(0, a.backY - 4);
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.scale(side, 1);
        ctx.rotate(flap);
        ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
        ctx.strokeStyle = eye;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(22, 0);
        ctx.quadraticCurveTo(46, -18, 49, -4);
        ctx.quadraticCurveTo(46, 7, 36, 7);
        ctx.quadraticCurveTo(42, 13, 30, 13);
        ctx.quadraticCurveTo(33, 18, 22, 13);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  function drawAura(ctx, item, a, opts) {
    const t = opts.nowSec || 0;
    const eye = opts.eyeColor || '#00e5ff';
    const accent = opts.accentColor || '#ffd23f';

    if (item === 'sparkle') {
      ctx.save();
      const r = a.radius + 9;
      for (let i = 0; i < 6; i++) {
        const ang = t * 1.1 + (i * Math.PI * 2) / 6;
        const pulse = 0.55 + 0.45 * Math.sin(t * 4 + i * 1.7);
        const sx = Math.cos(ang) * r;
        const sy = Math.sin(ang) * (r * 0.78);
        ctx.globalAlpha = 0.4 + 0.55 * pulse;
        ctx.fillStyle = i % 2 === 0 ? accent : eye;
        drawStar(ctx, sx, sy, 4.2 * pulse + 1.2, 1.4, 4);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (item === 'sparks') {
      ctx.save();
      ctx.strokeStyle = eye;
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.shadowColor = eye;
      ctx.shadowBlur = opts.glow ? 6 : 0;
      const r = a.radius + 6;
      const step = Math.floor(t * 10);
      for (let i = 0; i < 4; i++) {
        const base = ((step * 1.7 + i * 1.57) % (Math.PI * 2));
        const p0x = Math.cos(base) * (r - 4);
        const p0y = Math.sin(base) * (r - 4);
        const mid = base + 0.22;
        const p1x = Math.cos(mid) * (r + 5);
        const p1y = Math.sin(mid) * (r + 5);
        const p2x = Math.cos(base + 0.42) * (r - 2);
        const p2y = Math.sin(base + 0.42) * (r - 2);
        ctx.beginPath();
        ctx.moveTo(p0x, p0y);
        ctx.lineTo(p1x, p1y);
        ctx.lineTo(p2x, p2y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawLayer(ctx, slot, item, opts = {}) {
    if (!item || item === 'none') return;
    const a = Object.assign({}, DEFAULT_ANCHORS, opts.anchors || {});
    switch (slot) {
      case 'head': return drawHead(ctx, item, a, opts);
      case 'face': return drawFace(ctx, item, a, opts);
      case 'neck': return drawNeck(ctx, item, a, opts);
      case 'hand': return drawHand(ctx, item, a, opts);
      case 'back': return drawBack(ctx, item, a, opts);
      case 'aura': return drawAura(ctx, item, a, opts);
      default: return undefined;
    }
  }

  return { SLOTS, SLOT_ORDER, COLOR_PRESETS, DEFAULT_ANCHORS, drawLayer };
});
