/*
 * LumaDock character species — 6 procedural vector rigs sharing the 128x64 esplink face engine.
 * Species: robo, owl, cat, fox, penguin, slime.
 * Works both via <script> (attaches to window.LumaCharacter.species) and Node require().
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('./core.js') : (root.LumaCharacter = root.LumaCharacter || {});
  const acc = isNode ? require('./accessories.js') : (LC.accessories || null);
  const api = factory(LC, acc);
  LC.species = api;
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC, acc) {
  'use strict';

  const SPECIES_LIST = Object.freeze(['robo', 'owl', 'cat', 'fox', 'penguin', 'slime']);

  const SPECIES_META = Object.freeze({
    robo: Object.freeze({
      id: 'robo',
      body: '#f2f7ff',
      body2: '#b8cce4',
      eye: '#00e5ff',
      accent: '#ff9a1f',
      visorBg: '#060a0e',
      faceBox: Object.freeze([-26, -13, 52, 26]),
      anchors: Object.freeze({ headY: -32, faceY: -1, faceW: 52, earX: 38, neckY: 24, handX: 36, handY: 16, backY: 4, radius: 38 }),
    }),
    owl: Object.freeze({
      id: 'owl',
      body: '#7c5c46',
      body2: '#463226',
      eye: '#ffd23f',
      accent: '#ff9d42',
      visorBg: 'transparent',
      faceBox: Object.freeze([-27, -14, 54, 27]),
      anchors: Object.freeze({ headY: -31, faceY: -2, faceW: 54, earX: 37, neckY: 23, handX: 35, handY: 16, backY: 4, radius: 37 }),
    }),
    cat: Object.freeze({
      id: 'cat',
      body: '#fff0f6',
      body2: '#f2b6d2',
      eye: '#ff5ca8',
      accent: '#ff85b3',
      visorBg: 'transparent',
      faceBox: Object.freeze([-27, -14, 54, 27]),
      anchors: Object.freeze({ headY: -29, faceY: -1, faceW: 54, earX: 37, neckY: 24, handX: 35, handY: 16, backY: 5, radius: 37 }),
    }),
    fox: Object.freeze({
      id: 'fox',
      body: '#f07438',
      body2: '#9a3614',
      eye: '#fff3c4',
      accent: '#ffd23f',
      visorBg: 'transparent',
      faceBox: Object.freeze([-26, -14, 52, 26]),
      anchors: Object.freeze({ headY: -29, faceY: -1, faceW: 52, earX: 36, neckY: 24, handX: 35, handY: 16, backY: 5, radius: 37 }),
    }),
    penguin: Object.freeze({
      id: 'penguin',
      body: '#233146',
      body2: '#111824',
      eye: '#7fd8ff',
      accent: '#ff8b2c',
      visorBg: 'transparent',
      faceBox: Object.freeze([-26, -15, 52, 26]),
      anchors: Object.freeze({ headY: -31, faceY: -3, faceW: 52, earX: 36, neckY: 22, handX: 36, handY: 15, backY: 4, radius: 37 }),
    }),
    slime: Object.freeze({
      id: 'slime',
      body: '#38f8b2',
      body2: '#148862',
      eye: '#ffffff',
      accent: '#8ef0a8',
      visorBg: 'transparent',
      faceBox: Object.freeze([-27, -12, 54, 27]),
      anchors: Object.freeze({ headY: -28, faceY: 1, faceW: 54, earX: 38, neckY: 25, handX: 37, handY: 17, backY: 6, radius: 38 }),
    }),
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

  function hexToRgb(hex) {
    const s = String(hex || '').trim().replace('#', '');
    const full = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
    const n = parseInt(full.slice(0, 6), 16);
    if (Number.isNaN(n)) return [200, 220, 240];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function shadeHex(hex, amt) {
    const [r, g, b] = hexToRgb(hex);
    const ch = (v) => Math.max(0, Math.min(255, Math.round(v * (1 + amt))));
    return '#' + [ch(r), ch(g), ch(b)].map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  function bodyGradient(ctx, c1, c2, topY = -34, botY = 34) {
    const g = ctx.createRadialGradient(-10, topY * 0.45, 4, 0, 2, Math.max(24, botY - topY));
    g.addColorStop(0, c1);
    g.addColorStop(0.75, c2 || shadeHex(c1, -0.34));
    g.addColorStop(1, shadeHex(c2 || c1, -0.45));
    return g;
  }

  /** Deterministic periodic pulse in [0, 1] inside a window of `dur` every `period` seconds. */
  function pulseWindow(t, period, dur, offset = 0) {
    const u = (((t + offset) % period) + period) % period;
    if (u > dur) return 0;
    return Math.sin((u / dur) * Math.PI);
  }

  function computeQuirk(species, t, fx) {
    const q = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, headTurn: 0, faceSx: 1, faceDx: 0, tailAngle: 0, earTwitch: 0, wingFlap: 0, dropY: -1 };
    if (species === 'robo') {
      q.dy = Math.sin(t * 2.2) * 1.1;
    } else if (species === 'owl') {
      // Every 14 s the owl turns its head all the way round and back. Only the face turns (it slides
      // sideways and narrows, then shows the back of the head); the body stays where it is.
      const p = pulseWindow(t, 14, 1.35, 3.2);
      const angle = (p * p * (3 - 2 * p)) * Math.PI; // 0 → 180° → 0
      q.headTurn = p;
      q.faceSx = Math.cos(angle);                     // ≤ 0: facing away
      q.faceDx = Math.sin(angle) * 9;
      q.wingFlap = Math.sin(t * 3.0) * 0.04;
    } else if (species === 'cat') {
      // Tail swish + occasional paw tap / purr hum
      q.tailAngle = Math.sin(t * 2.4) * 0.28 + Math.sin(t * 4.8) * 0.08;
      const purr = pulseWindow(t, 9, 1.4, 2.0);
      q.earTwitch = pulseWindow(t, 6.5, 0.35, 1.1);
      q.dx = purr * Math.sin(t * 46) * 0.5;
      q.dy = -purr * 0.5;
    } else if (species === 'fox') {
      // Playful wag + hop every 8s
      q.tailAngle = Math.sin(t * 4.1) * 0.34;
      const hop = pulseWindow(t, 8.5, 0.55, 1.8);
      q.dy = -hop * 4.2;
      q.sy = 1 + hop * 0.08;
      q.sx = 1 - hop * 0.05;
    } else if (species === 'penguin') {
      // Cute waddle tilt + flipper flap
      const waddle = pulseWindow(t, 7.5, 1.6, 1.0);
      q.rot = Math.sin(t * 7.5) * 0.09 * waddle;
      q.wingFlap = Math.sin(t * 6.0) * (0.1 + 0.28 * waddle);
      q.dy = -Math.abs(Math.sin(t * 7.5)) * 1.4 * waddle;
    } else if (species === 'slime') {
      // Jelly wobble + periodic side droplet
      const w = Math.sin(t * 3.2);
      q.sx = 1 + w * 0.055;
      q.sy = 1 - w * 0.055;
      q.dy = w * 1.1;
      const u = (((t + 2.5) % 6.0) + 6.0) % 6.0;
      if (u < 1.1) q.dropY = u / 1.1;
    }
    if (fx) {
      q.dx += fx.dx || 0;
      q.dy += fx.dy || 0;
      q.rot += fx.tilt || 0;
      q.sx *= fx.sx ?? 1;
      q.sy *= fx.sy ?? 1;
    }
    return q;
  }

  // ---- Individual species back/body/front drawers ----
  function drawRobo(ctx, p, q, detail) {
    // Antenna stem + glowing orb
    const bob = Math.sin(p.t * 3.4) * 1.2;
    ctx.strokeStyle = p.body2;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -29);
    ctx.lineTo(0, -37 + bob);
    ctx.stroke();

    ctx.fillStyle = p.accent;
    ctx.shadowColor = p.accent;
    ctx.shadowBlur = p.glow ? 7 : 0;
    ctx.beginPath();
    ctx.arc(0, -39 + bob, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Side ear pods
    if (detail) {
      for (const side of [-1, 1]) {
        ctx.fillStyle = p.body2;
        roundBox(ctx, side * 35 - 3.5, -10, 7, 20, 3.5);
        ctx.fill();
      }
    }

    // Chassis head
    ctx.fillStyle = bodyGradient(ctx, p.body, p.body2, -31, 31);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.3;
    roundBox(ctx, -35, -29, 70, 58, 22);
    ctx.fill();
    ctx.stroke();

    // Top specular highlight
    if (detail) {
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.ellipse(-8, -22, 16, 4.2, -0.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dark recessed OLED visor
    ctx.fillStyle = '#05090d';
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.4;
    roundBox(ctx, -28, -16, 56, 32, 12);
    ctx.fill();
    ctx.stroke();
  }

  function drawOwl(ctx, p, q, detail) {
    // Tucked wings (behind body edge)
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 28, 3);
      ctx.rotate(side * (0.14 + q.wingFlap));
      ctx.fillStyle = p.body2;
      ctx.beginPath();
      ctx.ellipse(0, 4, 8.5, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Ear tufts
    for (const side of [-1, 1]) {
      ctx.fillStyle = p.body2;
      ctx.beginPath();
      ctx.moveTo(side * 13, -24);
      ctx.lineTo(side * 28, -37);
      ctx.lineTo(side * 26, -18);
      ctx.closePath();
      ctx.fill();
    }

    // Plump oval body
    ctx.fillStyle = bodyGradient(ctx, p.body, p.body2, -31, 32);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 2, 33, 30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Soft cream belly oval & feather scallops
    ctx.fillStyle = 'rgba(255, 244, 224, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 15, 20, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    if (detail && q.faceSx > 0.05) {
      // Facial disc outline (turns with the face)
      ctx.save();
      ctx.translate(q.faceDx, 0);
      ctx.scale(q.faceSx, 1);
      ctx.strokeStyle = 'rgba(255,255,255,0.15)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(-12, -2, 13.5, 13.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(12, -2, 13.5, 13.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawOwlFront(ctx, p) {
    // Little golden beak below the eyes
    ctx.fillStyle = '#ffb347';
    ctx.strokeStyle = '#c86a17';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-4.5, 13);
    ctx.lineTo(4.5, 13);
    ctx.lineTo(0, 20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  function drawCat(ctx, p, q, detail) {
    // Curled swishing tail behind right side
    ctx.save();
    ctx.translate(22, 18);
    ctx.rotate(q.tailAngle);
    ctx.strokeStyle = p.body2;
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(16, -2, 20, -18, 12, -24);
    ctx.stroke();
    ctx.restore();

    // Pointed cat ears
    for (const side of [-1, 1]) {
      ctx.save();
      if (side === 1 && q.earTwitch > 0) ctx.rotate(q.earTwitch * 0.14);
      ctx.fillStyle = p.body;
      ctx.strokeStyle = p.body2;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(side * 10, -23);
      ctx.lineTo(side * 27, -38);
      ctx.lineTo(side * 30, -14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner pink ear
      ctx.fillStyle = '#ff9ec4';
      ctx.beginPath();
      ctx.moveTo(side * 14, -22);
      ctx.lineTo(side * 24, -33);
      ctx.lineTo(side * 26, -17);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Soft feline head/body
    ctx.fillStyle = bodyGradient(ctx, p.body, p.body2, -29, 31);
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, 3, 34, 28, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (detail) {
      // Forehead highlight
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.ellipse(-6, -19, 13, 4, -0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawCatFront(ctx, p, detail) {
    // Tiny pink triangle nose + whiskers
    ctx.fillStyle = '#ff6ea8';
    ctx.beginPath();
    ctx.moveTo(-3.2, 13);
    ctx.lineTo(3.2, 13);
    ctx.lineTo(0, 16.8);
    ctx.closePath();
    ctx.fill();
    if (detail) {
      ctx.strokeStyle = 'rgba(120, 80, 100, 0.45)';
      ctx.lineWidth = 1.1;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 18, 12);
        ctx.lineTo(side * 33, 9.5);
        ctx.moveTo(side * 18, 16);
        ctx.lineTo(side * 34, 17);
        ctx.stroke();
      }
    }
  }

  function drawFox(ctx, p, q, detail) {
    // Fluffy white-tipped wagging tail
    ctx.save();
    ctx.translate(20, 19);
    ctx.rotate(q.tailAngle);
    ctx.fillStyle = p.body;
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.quadraticCurveTo(25, -4, 24, -22);
    ctx.quadraticCurveTo(10, -24, 2, -6);
    ctx.closePath();
    ctx.fill();
    // White tip
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    ctx.arc(21, -20, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Tall pointed ears with dark tips
    for (const side of [-1, 1]) {
      ctx.fillStyle = p.body;
      ctx.beginPath();
      ctx.moveTo(side * 9, -22);
      ctx.lineTo(side * 27, -40);
      ctx.lineTo(side * 29, -13);
      ctx.closePath();
      ctx.fill();
      // Dark tip
      ctx.fillStyle = '#2d1a14';
      ctx.beginPath();
      ctx.moveTo(side * 20, -32);
      ctx.lineTo(side * 27, -40);
      ctx.lineTo(side * 28, -28);
      ctx.closePath();
      ctx.fill();
      // Warm inner ear
      ctx.fillStyle = '#ffe6cc';
      ctx.beginPath();
      ctx.moveTo(side * 14, -21);
      ctx.lineTo(side * 22, -29);
      ctx.lineTo(side * 25, -16);
      ctx.closePath();
      ctx.fill();
    }

    // Cheek-tufted fox head
    ctx.fillStyle = bodyGradient(ctx, p.body, p.body2, -29, 30);
    ctx.beginPath();
    ctx.moveTo(0, -27);
    ctx.bezierCurveTo(25, -27, 36, -11, 36, 4);
    ctx.bezierCurveTo(36, 21, 21, 30, 0, 30);
    ctx.bezierCurveTo(-21, 30, -36, 21, -36, 4);
    ctx.bezierCurveTo(-36, -11, -25, -27, 0, -27);
    ctx.closePath();
    ctx.fill();

    // Cream cheek patches
    if (detail) {
      ctx.fillStyle = 'rgba(255, 245, 232, 0.72)';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(side * 21, 14, 12, 8.5, side * -0.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawFoxFront(ctx) {
    // Dark fox nose button
    ctx.fillStyle = '#231511';
    ctx.beginPath();
    ctx.ellipse(0, 14.5, 3.8, 2.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPenguin(ctx, p, q, detail) {
    // Side flippers
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * 30, 4);
      ctx.rotate(side * (0.28 + q.wingFlap));
      ctx.fillStyle = p.body2;
      ctx.beginPath();
      ctx.ellipse(0, 6, 7.5, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Orange webbed feet
    ctx.fillStyle = '#ff9633';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * 14, 30, 9.5, 4.4, side * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }

    // Tuxedo dark body
    ctx.fillStyle = bodyGradient(ctx, p.body, p.body2, -31, 31);
    ctx.beginPath();
    ctx.ellipse(0, 1, 31, 30, 0, 0, Math.PI * 2);
    ctx.fill();

    // Snow-white front face/belly mask
    ctx.fillStyle = '#f1f6fc';
    ctx.beginPath();
    ctx.ellipse(0, 10, 23, 19, 0, 0, Math.PI * 2);
    ctx.fill();

    if (detail) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.ellipse(-8, -21, 12, 4, -0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPenguinFront(ctx) {
    ctx.fillStyle = '#ff9633';
    ctx.strokeStyle = '#c96210';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-5.5, 12.5);
    ctx.lineTo(5.5, 12.5);
    ctx.lineTo(0, 19.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  function drawSlime(ctx, p, q, detail) {
    // Occasional falling jelly droplet
    if (q.dropY >= 0) {
      const dy = -4 + q.dropY * 38;
      const alpha = q.dropY < 0.7 ? 0.85 : 0.85 * (1 - (q.dropY - 0.7) / 0.3);
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.fillStyle = p.body;
      ctx.beginPath();
      ctx.arc(28, dy, 3.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Translucent glossy dome silhouette
    ctx.save();
    ctx.fillStyle = bodyGradient(ctx, p.body, p.body2, -30, 30);
    ctx.strokeStyle = 'rgba(255,255,255,0.48)';
    ctx.lineWidth = 1.4;
    ctx.globalAlpha *= 0.92;
    ctx.beginPath();
    ctx.moveTo(-33, 18);
    ctx.bezierCurveTo(-36, -6, -24, -30, 0, -30);
    ctx.bezierCurveTo(24, -30, 36, -6, 33, 18);
    ctx.bezierCurveTo(30, 29, 15, 31, 0, 31);
    ctx.bezierCurveTo(-15, 31, -30, 29, -33, 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner subsurface core
    if (detail) {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.ellipse(0, 6, 23, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glossy top-left shine
      ctx.fillStyle = 'rgba(255,255,255,0.52)';
      ctx.beginPath();
      ctx.ellipse(-13, -16, 9.5, 4.2, -0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(-4, -22, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Draw any of the 6 species + accessories + unified 128x64 esplink face engine.
   */
  function drawCharacter(ctx, opts = {}) {
    const id = SPECIES_META[opts.species] ? opts.species : 'robo';
    const meta = SPECIES_META[id];
    const size = Math.max(12, +opts.size || 64);
    const scale = size / 84;
    const t = +opts.nowSec || 0;
    const small = size <= 28;
    const detail = size >= 24;

    const p = {
      t,
      body: opts.bodyColor || meta.body,
      body2: opts.bodyColor2 || shadeHex(opts.bodyColor || meta.body, -0.34),
      eye: opts.eyeColor || meta.eye,
      accent: opts.accentColor || meta.accent,
      glowColor: opts.glowColor || opts.eyeColor || meta.eye,
      glow: opts.glow !== false,
    };

    const q = computeQuirk(id, t, opts.fx);
    const accessories = opts.accessories || {};
    const accOpts = {
      anchors: meta.anchors,
      accentColor: p.accent,
      eyeColor: p.eye,
      bodyColor: p.body,
      nowSec: t,
      glow: p.glow,
    };

    ctx.save();
    ctx.translate(opts.x || 0, opts.y || 0);
    ctx.scale(scale, scale);
    ctx.translate(q.dx, q.dy);
    ctx.rotate(q.rot);
    ctx.scale(q.sx, q.sy);

    // 1. Back accessory layers
    if (acc) {
      acc.drawLayer(ctx, 'aura', accessories.aura, accOpts);
      acc.drawLayer(ctx, 'back', accessories.back, accOpts);
    }

    // 2. Species body
    if (id === 'robo') drawRobo(ctx, p, q, detail);
    else if (id === 'owl') drawOwl(ctx, p, q, detail);
    else if (id === 'cat') drawCat(ctx, p, q, detail);
    else if (id === 'fox') drawFox(ctx, p, q, detail);
    else if (id === 'penguin') drawPenguin(ctx, p, q, detail);
    else if (id === 'slime') drawSlime(ctx, p, q, detail);

    // 3. Unified 128x64 esplink face slot (boosted gently at small Rest sizes for readability)
    const faceVisible = q.faceSx > 0.05;
    if (opts.face && typeof opts.face.draw === 'function' && faceVisible) {
      const boost = small ? 1.12 : 1.0;
      const [fx, fy, fw, fh] = meta.faceBox;
      const bw = fw * boost;
      const bh = fh * boost;
      const bx = fx - (bw - fw) / 2;
      const by = fy - (bh - fh) / 2;

      ctx.save();
      if (q.faceSx !== 1 || q.faceDx) { ctx.translate(q.faceDx, 0); ctx.scale(q.faceSx, 1); }
      if (id === 'robo') {
        roundBox(ctx, -27.5, -15.5, 55, 31, 11.5);
        ctx.clip();
      }
      opts.face.draw(ctx, {
        x: bx,
        y: by,
        width: bw,
        height: bh,
        glow: p.glow ? 1 : 0,
        palette: {
          eye: p.eye,
          glow: p.glow ? p.glowColor : 'transparent',
          accent: p.accent,
          background: meta.visorBg,
        },
      });
      ctx.restore();
    }

    // 4. Species front details (beaks, noses, whiskers)
    if (id === 'owl') { if (faceVisible) { ctx.save(); ctx.translate(q.faceDx, 0); ctx.scale(q.faceSx, 1); drawOwlFront(ctx, p); ctx.restore(); } }
    else if (id === 'cat') drawCatFront(ctx, p, detail);
    else if (id === 'fox') drawFoxFront(ctx);
    else if (id === 'penguin') drawPenguinFront(ctx);

    // 5. Foreground accessory layers
    if (acc) {
      acc.drawLayer(ctx, 'neck', accessories.neck, accOpts);
      acc.drawLayer(ctx, 'face', accessories.face, accOpts);
      acc.drawLayer(ctx, 'head', accessories.head, accOpts);
      acc.drawLayer(ctx, 'hand', accessories.hand, accOpts);
    }

    ctx.restore();
  }

  return { SPECIES_LIST, SPECIES_META, drawCharacter };
});
