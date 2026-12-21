/*
 * The character's clothes: 6 slots, free for all 6 species (colours and palettes: look.js).
 * Slots: head, face, neck, hand, back, aura.
 * Works both via <script> (attaches to window.LumaCharacter.accessories) and Node require().
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('./core.js') : (root.LumaCharacter = root.LumaCharacter || {});
  const drawing = isNode ? require('./draw.js') : LC.drawing;
  const api = factory(drawing);
  LC.accessories = api;
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (D) {
  'use strict';
  const { TAU, path, box, oval, star, heart, paint, faded, mix, darker, lighter } = D;

  const SLOTS = Object.freeze({
    head: Object.freeze(['none', 'cap', 'hat', 'beanie', 'crown', 'headphones', 'bow', 'flower', 'sprout', 'halo', 'horns', 'party', 'santa', 'witch']),
    face: Object.freeze(['none', 'glasses', 'sunglasses', 'hearts', 'monocle', 'eyepatch']),
    neck: Object.freeze(['none', 'scarf', 'bowtie', 'bandana', 'bell', 'medal']),
    hand: Object.freeze(['none', 'mug', 'laptop', 'wand', 'balloon', 'pencil']),
    back: Object.freeze(['none', 'cape', 'wings', 'butterfly', 'jetpack']),
    aura: Object.freeze(['none', 'sparkle', 'hearts', 'snow', 'sparks']),
  });

  // Where things go when nobody says so (each species has its own, see species.js).
  const DEFAULT_ANCHORS = Object.freeze({ headY: -30, faceY: -1, faceW: 54, earX: 37, neckY: 24, handX: 37, handY: 16, backY: 4, radius: 38 });

  const glow = (ctx, o, colour, blur) => { ctx.shadowColor = colour; ctx.shadowBlur = o.glow ? blur : 0; };
  const GOLD = '#ffd23f', GOLD_EDGE = '#b8860b';

  // Every item: (ctx, o) with o = { accent, eye, body, t, glow, a: anchors }. (0,0) is the slot's own point:
  // head = middle of the top of the head, face = between the eyes, neck, hand and back likewise, aura = the middle.
  const ITEMS = {
    head: {
      cap(ctx, o) {
        const edge = darker(o.accent, 0.3);
        path(ctx, 'M-22,4C-23,-19 23,-19 22,4Z'); paint(ctx, o.accent, edge);
        path(ctx, 'M-8,-13Q-11,-4 -10,4M8,-13Q11,-4 10,4'); paint(ctx, '', edge, 1);
        path(ctx, 'M4,1C20,-3 38,1 41,8C30,6 16,6 4,6Z'); paint(ctx, darker(o.accent, 0.14), edge);
        oval(ctx, 0, -13.5, 3, 2); paint(ctx, edge);
      },
      hat(ctx, o) {
        box(ctx, -20, -19, 40, 19, 7); paint(ctx, '#2b394d', '#607590', 1.4);
        ctx.fillStyle = o.accent; ctx.fillRect(-19.4, -6, 38.8, 4);
        oval(ctx, 0, 1, 29, 4.8); paint(ctx, '#1c2735', '#607590', 1.4);
      },
      beanie(ctx, o) {
        oval(ctx, 0, -19, 5.6, 5.6); paint(ctx, '#f8fafc');
        const g = ctx.createLinearGradient(0, -18, 0, 4);
        g.addColorStop(0, lighter(o.accent, 0.12)); g.addColorStop(1, darker(o.accent, 0.28));
        path(ctx, 'M-23,3C-23,-22 23,-22 23,3Z'); paint(ctx, g);
        path(ctx, 'M-9,-14Q-12,-6 -12,2M0,-16L0,2M9,-14Q12,-6 12,2'); paint(ctx, '', 'rgba(255,255,255,.25)', 1.4);
        box(ctx, -25, 0, 50, 8.5, 4.2); paint(ctx, darker(o.accent, 0.42));
        ctx.beginPath(); for (let x = -18; x <= 18; x += 6) { ctx.moveTo(x, 1.5); ctx.lineTo(x, 7); } paint(ctx, '', 'rgba(255,255,255,.2)', 1.2);
      },
      crown(ctx, o) {
        glow(ctx, o, GOLD, 8);
        path(ctx, 'M-19,4L-22,-17L-10.5,-8L0,-22L10.5,-8L22,-17L19,4Q0,8 -19,4Z'); paint(ctx, GOLD, GOLD_EDGE);
        ctx.shadowBlur = 0;
        path(ctx, 'M-19.5,0Q0,4 19.5,0'); paint(ctx, '', GOLD_EDGE, 1);
        oval(ctx, 0, -7, 3.2, 3.8); paint(ctx, o.eye, '#ffffff', 0.8);
        for (const s of [-1, 1]) { oval(ctx, s * 11, -3.5, 2.1, 2.1); paint(ctx, '#ff4d79'); }
        for (const [x, y] of [[-22, -18], [0, -23], [22, -18]]) { oval(ctx, x, y, 2.4, 2.4); paint(ctx, '#fff3c4'); }
      },
      headphones(ctx, o) {
        const y = o.a.faceY - o.a.headY, rx = o.a.earX, ry = y + 6; // the band follows the head
        const band = (w, c, from, to) => { ctx.beginPath(); ctx.ellipse(0, y, rx, ry, 0, Math.PI * from, Math.PI * to); ctx.lineCap = 'round'; paint(ctx, '', c, w); };
        band(5.4, '#273449', 1.06, 1.94);
        glow(ctx, o, o.accent, 6); band(1.9, o.accent, 1.18, 1.82); ctx.shadowBlur = 0;
        for (const s of [-1, 1]) {
          box(ctx, s * rx - 6.5, y - 11, 13, 22, 6); paint(ctx, '#162032', o.accent, 1.8);
          oval(ctx, s * rx, y, 2.8, 5.5); paint(ctx, mix(o.accent, '#162032', 0.45));
        }
      },
      bow(ctx, o) {
        ctx.translate(15, 1); ctx.rotate(0.22);
        const edge = darker(o.accent, 0.3);
        path(ctx, 'M0,0C-6,-11 -19,-13 -18,0C-19,12 -6,10 0,0Z'); paint(ctx, o.accent, edge);
        path(ctx, 'M0,0C6,-11 19,-13 18,0C19,12 6,10 0,0Z'); paint(ctx, o.accent, edge);
        path(ctx, 'M-5,-1Q-11,-3 -14,-1M5,-1Q11,-3 14,-1'); paint(ctx, '', edge, 1);
        box(ctx, -4.2, -4.6, 8.4, 9.2, 3.4); paint(ctx, lighter(o.accent, 0.2), edge);
      },
      flower(ctx) {
        ctx.translate(17, 2); ctx.rotate(0.24);
        for (let i = 0; i < 5; i++) { const a = (i * TAU) / 5; oval(ctx, Math.cos(a) * 6.4, Math.sin(a) * 6.4, 5.2, 4, a); paint(ctx, '#ff8fc0', '#ffd0e4', 0.9); }
        oval(ctx, 0, 0, 3.9, 3.9); paint(ctx, GOLD, '#e0a100', 0.8);
      },
      sprout(ctx, o) {
        ctx.rotate(Math.sin(o.t * 2.1) * 0.07); ctx.lineCap = 'round';
        path(ctx, 'M0,4Q-1.5,-6 0,-13'); paint(ctx, '', '#4c9a3f', 2.6);
        path(ctx, 'M0,-12C-4,-25 -20,-26 -22,-19C-20,-10 -8,-8 0,-12Z'); paint(ctx, '#7fd35a', '#4c9a3f');
        path(ctx, 'M0,-13C3,-28 18,-31 23,-24C22,-13 10,-9 0,-13Z'); paint(ctx, '#97e26d', '#4c9a3f');
        path(ctx, 'M-3,-13Q-10,-17 -17,-19M3,-14Q10,-20 18,-23'); paint(ctx, '', 'rgba(50,110,40,.55)', 1);
      },
      halo(ctx, o) {
        ctx.translate(0, -9 + Math.sin(o.t * 3.1) * 1.8);
        glow(ctx, o, '#ffe27a', 11);
        oval(ctx, 0, 0, 21, 5.4); paint(ctx, '', '#ffe27a', 4);
        ctx.shadowBlur = 0; ctx.beginPath(); ctx.ellipse(0, 0, 21, 5.4, 0, 0, Math.PI); paint(ctx, '', '#ffffff', 1.4);
      },
      horns(ctx, o) {
        for (const s of [-1, 1]) {
          ctx.save(); ctx.scale(s, 1);
          const g = ctx.createLinearGradient(12, 6, 26, -18); g.addColorStop(0, '#8f1535'); g.addColorStop(1, '#ff4d74');
          glow(ctx, o, '#ff3b6b', 6);
          path(ctx, 'M10,3C17,-4 21,-12 21,-21C30,-13 30,0 23,9Z'); paint(ctx, g, '#ff9ab3', 1.2);
          ctx.restore();
        }
      },
      party(ctx, o) {
        ctx.translate(0, 4); ctx.rotate(-0.1);
        const cone = 'M-15,0L0,-33L15,0Q0,5 -15,0Z';
        path(ctx, cone); paint(ctx, o.accent);
        ctx.save(); path(ctx, cone); ctx.clip();
        ctx.beginPath(); for (let i = -1; i < 4; i++) { ctx.moveTo(-18, -4 - i * 9); ctx.lineTo(18, -12 - i * 9); } paint(ctx, '', 'rgba(255,255,255,.85)', 3);
        ctx.restore();
        const k = 0.5 + 0.5 * Math.sin(o.t * 5);
        glow(ctx, o, GOLD, 5 + 4 * k); star(ctx, 0, -34, 6.2 + 0.8 * k, 2.8, 5); paint(ctx, GOLD);
      },
      santa(ctx, o) {
        const s = Math.sin(o.t * 2.2) * 1.6;
        ctx.translate(0, 4);
        ctx.beginPath(); ctx.moveTo(-24, 0); ctx.quadraticCurveTo(-13, -35, 16, -29); ctx.quadraticCurveTo(31, -26, 32 + s, -12);
        ctx.quadraticCurveTo(23, -21, 15, -15); ctx.quadraticCurveTo(22, -8, 23, 0); ctx.closePath(); paint(ctx, '#e23340');
        path(ctx, 'M15,-15Q8,-19 3,-18'); paint(ctx, '', 'rgba(80,0,10,.35)', 1.4);
        box(ctx, -28, -5, 55, 10.5, 5.2); paint(ctx, '#ffffff');
        oval(ctx, 32 + s, -9, 5.6, 5.6); paint(ctx, '#ffffff');
      },
      witch(ctx) {
        ctx.translate(0, 3);
        path(ctx, 'M-16,-2Q-7,-18 -2,-30Q6,-41 18,-37Q8,-33 9,-25Q12,-12 17,-2Z'); paint(ctx, '#46305f', '#7d5aa8');
        oval(ctx, 0, 0, 34, 5.8); paint(ctx, '#46305f', '#7d5aa8');
        path(ctx, 'M-15.4,-3Q0,1.6 16.4,-3L14.4,-8.6Q0,-4 -13,-8.6Z'); paint(ctx, '#ff9a1f');
        ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 1.6; ctx.strokeRect(-3, -6.8, 6, 5);
      },
    },

    face: {
      glasses(ctx) {
        for (const x of [-21, 1.6]) { box(ctx, x, -10.5, 19.4, 20, 8); paint(ctx, 'rgba(186,230,253,.13)', '#e9eef6', 2); }
        path(ctx, 'M-1.8,-2Q0,-4 1.8,-2M-21,-3L-28,-5M21,-3L28,-5'); paint(ctx, '', '#e9eef6', 2);
      },
      sunglasses(ctx, o) {
        const g = ctx.createLinearGradient(-26, -10, 26, 9); g.addColorStop(0, '#ff2a85'); g.addColorStop(0.5, '#7b2cbf'); g.addColorStop(1, '#00c8ff');
        const lens = 'M-27,-10.5L27,-10.5L23,8Q14,11.5 6,7.5L0,-3.5L-6,7.5Q-14,11.5 -23,8Z';
        path(ctx, lens); faded(ctx, 0.5, () => paint(ctx, g)); // tinted glass: the expression shines through
        ctx.lineJoin = 'round'; glow(ctx, o, '#ff7ad1', 5); path(ctx, lens); paint(ctx, '', '#ffffff', 1.7); ctx.shadowBlur = 0;
        ctx.lineCap = 'round'; path(ctx, 'M-19,-6L-13,-6M11,-6L17,-6'); paint(ctx, '', 'rgba(255,255,255,.75)', 1.5);
      },
      hearts(ctx) {
        for (const x of [-11, 11]) { heart(ctx, x, 0.5, 11.5); faded(ctx, 0.4, () => paint(ctx, '#ff4d8d')); heart(ctx, x, 0.5, 11.5); paint(ctx, '', '#ff8fb8', 2); }
        path(ctx, 'M-3,-4Q0,-6 3,-4'); paint(ctx, '', '#ff8fb8', 2);
      },
      monocle(ctx) {
        path(ctx, 'M19.5,4Q25,15 17,27'); paint(ctx, '', '#eab308', 1.2);
        oval(ctx, 10, 0, 11, 11); paint(ctx, 'rgba(253,224,71,.12)', GOLD, 2.3);
        ctx.beginPath(); ctx.arc(10, 0, 7.4, -2.3, -1.5); paint(ctx, '', 'rgba(255,255,255,.7)', 1.4);
      },
      eyepatch(ctx) {
        path(ctx, 'M-31,-14Q-4,-15 4,-9M17,-8Q24,-10 32,-15'); paint(ctx, '', '#0f1218', 2.4);
        path(ctx, 'M0.5,-9Q10,-12.5 20,-9Q21,4 10.5,10.5Q0,4 0.5,-9Z'); paint(ctx, '#141821', '#3a4354', 1.4);
      },
    },

    neck: {
      scarf(ctx, o) {
        const edge = darker(o.accent, 0.35), stripe = lighter(o.accent, 0.55), end = 'M8,1L19,1L21,18L10,19Z';
        path(ctx, end); paint(ctx, darker(o.accent, 0.1), edge);
        path(ctx, 'M9.6,12.5L20.4,11.8'); paint(ctx, '', stripe, 2.4);
        path(ctx, 'M11,19L11,22M14,18.8L14,22M17.4,18.6L17.4,21.6M20,18.2L20,21'); paint(ctx, '', o.accent, 1.5);
        path(ctx, 'M-31,-9Q0,8 31,-9Q34,-3 30,2Q0,17 -30,2Q-34,-3 -31,-9Z'); paint(ctx, o.accent, edge);
        path(ctx, 'M-19,-3Q-20,3 -18,7M-5,1Q-5,6 -4,9.6M22,-4.4Q24,1 22,5.4'); paint(ctx, '', stripe, 2.4);
      },
      bowtie(ctx, o) {
        const edge = darker(o.accent, 0.35);
        ctx.translate(0, 1);
        path(ctx, 'M0,0C-6,-7 -15,-10 -16,-6Q-17.5,0 -16,6C-15,10 -6,7 0,0Z'); paint(ctx, o.accent, edge);
        path(ctx, 'M0,0C6,-7 15,-10 16,-6Q17.5,0 16,6C15,10 6,7 0,0Z'); paint(ctx, o.accent, edge);
        box(ctx, -3.8, -4.4, 7.6, 8.8, 3); paint(ctx, lighter(o.accent, 0.22), edge);
      },
      bandana(ctx, o) {
        path(ctx, 'M-29,-8Q0,6 29,-8Q17,9 0,17Q-17,9 -29,-8Z'); paint(ctx, o.accent, darker(o.accent, 0.35));
        for (const [x, y] of [[-14, 2], [0, 5], [14, 2], [-6, 9], [6, 9]]) { oval(ctx, x, y, 1.6, 1.6); paint(ctx, 'rgba(255,255,255,.8)'); }
      },
      bell(ctx, o) {
        path(ctx, 'M-30,-9Q0,6 30,-9L30,-4Q0,12 -30,-4Z'); paint(ctx, o.accent, darker(o.accent, 0.35));
        ctx.translate(0, 4); ctx.rotate(Math.sin(o.t * 3.4) * 0.12);
        oval(ctx, 0, 5.4, 6.8, 6.6); paint(ctx, GOLD, GOLD_EDGE);
        path(ctx, 'M-6.4,5.4L6.4,5.4M0,7.2L0,11'); paint(ctx, '', '#8a6206', 1.4);
        oval(ctx, -2.2, 2.4, 1.7, 1.2); paint(ctx, 'rgba(255,255,255,.8)');
      },
      medal(ctx, o) {
        path(ctx, 'M-20,-6L-3,10L3,10L-12,-4Z'); paint(ctx, o.accent, darker(o.accent, 0.35), 0.8);
        path(ctx, 'M20,-6L3,10L-3,10L12,-4Z'); paint(ctx, lighter(o.accent, 0.2), darker(o.accent, 0.35), 0.8);
        oval(ctx, 0, 14, 8, 8); paint(ctx, GOLD, GOLD_EDGE, 1.4);
        star(ctx, 0, 14, 4.8, 2.1, 5); paint(ctx, '#fff6d0');
      },
    },

    hand: {
      mug(ctx, o) {
        ctx.beginPath(); ctx.arc(8, 1, 4.6, -Math.PI / 2, Math.PI / 2); paint(ctx, '', '#cbd5e1', 2.6);
        path(ctx, 'M-7.5,-7L8,-7L7.4,8Q0,11 -7,8Z'); paint(ctx, '#f8fafc', '#94a3b8');
        heart(ctx, 0.4, 0.6, 3.4); paint(ctx, o.accent);
        for (const x of [-3, 3.4]) { const w = Math.sin(o.t * 4 + x) * 1.8; ctx.beginPath(); ctx.moveTo(x, -10); ctx.quadraticCurveTo(x + w, -14, x - w, -19); ctx.lineCap = 'round'; paint(ctx, '', 'rgba(255,255,255,.6)', 1.4); }
        fist(ctx, o, -7, 3);
      },
      laptop(ctx, o) {
        ctx.rotate(-0.1);
        box(ctx, -13, -14, 26, 17, 2.6); paint(ctx, '#1b2536', '#7a8aa3', 1.4);
        ctx.save(); box(ctx, -10.6, -11.8, 21.2, 12.6, 1.4); ctx.clip();
        paint(ctx, '#0c1422');
        const shift = (o.t * 6) % 4;
        ctx.beginPath(); for (let i = 0; i < 5; i++) { const y = -10 + i * 4 - shift; ctx.moveTo(-8.6, y); ctx.lineTo(-8.6 + 5 + ((i * 7 + Math.floor(o.t * 1.5)) % 4) * 3, y); } paint(ctx, '', o.accent, 1.5);
        ctx.restore();
        path(ctx, 'M-14,3L14,3L17,8.4L-15,8.4Z'); paint(ctx, '#8593a8');
        path(ctx, 'M-9,5.6L10,5.6'); paint(ctx, '', '#5a677b', 1.2);
        fist(ctx, o, -11, 7);
      },
      wand(ctx, o) {
        ctx.rotate(0.3 + Math.sin(o.t * 3.6) * 0.09); ctx.lineCap = 'round';
        path(ctx, 'M-3,13L3,-10'); paint(ctx, '', '#8a4a1c', 3.2);
        glow(ctx, o, GOLD, 9); star(ctx, 3.8, -15, 8, 3.5, 5); paint(ctx, GOLD, '#fff6d0', 1); ctx.shadowBlur = 0;
        for (let i = 0; i < 3; i++) { const k = (o.t * 0.9 + i / 3) % 1; faded(ctx, 1 - k, () => { star(ctx, 5 + Math.sin(i * 2.4) * 9 * k, -15 - 12 * k, 2.4, 0.9, 4); paint(ctx, '#fff3b0'); }); }
        fist(ctx, o, -1, 6);
      },
      balloon(ctx, o) {
        const s = Math.sin(o.t * 1.7) * 3;
        ctx.beginPath(); ctx.moveTo(0, 5); ctx.quadraticCurveTo(-3 + s * 0.4, -10, 7 + s, -22); paint(ctx, '', 'rgba(230,236,245,.75)', 1.1);
        ctx.translate(7 + s, -38); ctx.rotate(s * 0.03);
        path(ctx, 'M0,17L-3,21L3,21Z'); paint(ctx, darker(o.accent, 0.2));
        path(ctx, 'M0,-16C11,-16 14,-7 13,0C12,9 5,16 0,17.5C-5,16 -12,9 -13,0C-14,-7 -11,-16 0,-16Z'); paint(ctx, o.accent, darker(o.accent, 0.25));
        oval(ctx, -5, -7, 2.8, 4.4, 0.5); paint(ctx, 'rgba(255,255,255,.6)');
        ctx.translate(-7 - s, 38); fist(ctx, o, 0, 5);
      },
      pencil(ctx, o) {
        ctx.rotate(0.5 + Math.sin(o.t * 7) * 0.05);
        box(ctx, -3.6, -20, 7.2, 5, 2); paint(ctx, '#ff8fa8');
        ctx.fillStyle = '#c4ccd8'; ctx.fillRect(-3.6, -16, 7.2, 3);
        ctx.fillStyle = o.accent; ctx.fillRect(-3.6, -13, 7.2, 22);
        ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(-1.4, -13, 1.8, 22);
        path(ctx, 'M-3.6,9L3.6,9L0,17Z'); paint(ctx, '#f3d3a8');
        path(ctx, 'M-1.4,13.8L1.4,13.8L0,17Z'); paint(ctx, '#2a2f3a');
        fist(ctx, o, 0, 3);
      },
    },

    back: {
      cape(ctx, o) {
        const s = Math.sin(o.t * 2.5) * 3;
        const g = ctx.createLinearGradient(0, -20, 0, 34); g.addColorStop(0, o.accent); g.addColorStop(1, darker(o.accent, 0.55));
        ctx.beginPath(); ctx.moveTo(-18, -26); ctx.bezierCurveTo(-44, -14, -52 + s * 0.5, 14, -50 + s, 31);
        ctx.quadraticCurveTo(-38 + s, 27, -27 + s, 32); ctx.quadraticCurveTo(-13 + s, 27, 0 + s, 32); ctx.quadraticCurveTo(13 + s, 27, 27 + s, 32); ctx.quadraticCurveTo(38 + s, 27, 50 + s, 31);
        ctx.bezierCurveTo(52 + s * 0.5, 14, 44, -14, 18, -26); ctx.closePath(); paint(ctx, g, lighter(o.accent, 0.25), 1.1);
        ctx.beginPath(); ctx.moveTo(-38, -4); ctx.quadraticCurveTo(-42 + s, 14, -38 + s, 27); ctx.moveTo(38, -4); ctx.quadraticCurveTo(42 + s, 14, 38 + s, 27); paint(ctx, '', 'rgba(0,0,0,.22)', 2);
      },
      wings(ctx, o) {
        const flap = Math.sin(o.t * 4.5) * 0.12;
        for (const s of [-1, 1]) {
          ctx.save(); ctx.scale(s, 1); ctx.translate(20, 0); ctx.rotate(-flap);
          glow(ctx, o, '#dfe9ff', 6);
          path(ctx, 'M0,2C8,-22 26,-34 43,-29C41,-21 38,-17 33,-15C38,-13 39,-9 37,-5C33,-3 30,-3 27,-3C30,0 30,4 28,7C20,12 8,12 0,9Z'); paint(ctx, '#f6f9ff', '#b9c8e6', 1.2);
          ctx.shadowBlur = 0;
          path(ctx, 'M33,-15Q24,-14 16,-9M27,-3Q19,-3 12,0'); paint(ctx, '', '#c3d0ea', 1.3);
          ctx.restore();
        }
      },
      butterfly(ctx, o) {
        const open = 0.86 + Math.sin(o.t * 5) * 0.14, edge = darker(o.accent, 0.5);
        for (const s of [-1, 1]) {
          ctx.save(); ctx.scale(s * open, 1);
          const g = ctx.createLinearGradient(20, 0, 56, -20); g.addColorStop(0, lighter(o.accent, 0.45)); g.addColorStop(1, o.accent);
          path(ctx, 'M17,2C20,-26 46,-42 57,-29C64,-12 44,3 19,5Z'); paint(ctx, g, edge, 1.8);
          path(ctx, 'M18,4C38,0 54,8 49,21C42,34 24,25 17,12Z'); paint(ctx, mix(o.accent, o.eye, 0.35), edge, 1.8);
          oval(ctx, 46, -21, 5, 6.4, 0.6); paint(ctx, 'rgba(255,255,255,.75)');
          oval(ctx, 40, 15, 3.4, 3.4); paint(ctx, 'rgba(255,255,255,.65)');
          ctx.restore();
        }
      },
      jetpack(ctx, o) {
        for (const s of [-1, 1]) {
          const f = 9 + Math.sin(o.t * 24 + s) * 3;
          glow(ctx, o, '#ff9a1f', 9);
          ctx.beginPath(); ctx.moveTo(s * 41 - 4.6, 15); ctx.quadraticCurveTo(s * 41 - 3, 15 + f, s * 41, 18 + f); ctx.quadraticCurveTo(s * 41 + 3, 15 + f, s * 41 + 4.6, 15); ctx.closePath(); paint(ctx, '#ff8a1f');
          ctx.shadowBlur = 0;
          ctx.beginPath(); ctx.moveTo(s * 41 - 2.2, 15); ctx.lineTo(s * 41, 15 + f * 0.7); ctx.lineTo(s * 41 + 2.2, 15); ctx.closePath(); paint(ctx, '#fff0a0');
          box(ctx, s * 41 - 7.5, -14, 15, 29, 6.5); paint(ctx, '#5d6d85', '#a8b6ca', 1.3);
          ctx.beginPath(); ctx.moveTo(s * 41 - 7, -10); ctx.quadraticCurveTo(s * 41, -28, s * 41 + 7, -10); ctx.closePath(); paint(ctx, o.accent, darker(o.accent, 0.3));
          ctx.fillStyle = '#36445a'; ctx.fillRect(s * 41 - 5, 14, 10, 3);
        }
      },
    },

    aura: {
      sparkle(ctx, o) {
        const r = o.a.radius + 10;
        for (let i = 0; i < 7; i++) {
          const a = o.t * 0.9 + (i * TAU) / 7, k = 0.5 + 0.5 * Math.sin(o.t * 4 + i * 1.7);
          faded(ctx, 0.35 + 0.65 * k, () => { star(ctx, Math.cos(a) * r, Math.sin(a) * r * 0.82, 3 + 3.6 * k, 1.5, 4); paint(ctx, i % 2 ? o.eye : o.accent); });
        }
      },
      hearts(ctx, o) {
        for (let i = 0; i < 6; i++) {
          const k = (o.t * 0.32 + i / 6) % 1, side = i % 2 ? 1 : -1;
          const x = side * (o.a.radius + 4 + ((i * 5) % 9)) + Math.sin(o.t * 2 + i) * 3, y = 26 - k * 66;
          faded(ctx, Math.sin(k * Math.PI), () => { heart(ctx, x, y, 3.4 + (i % 3)); paint(ctx, i % 3 ? '#ff6f9f' : o.accent); });
        }
      },
      snow(ctx, o) {
        ctx.lineCap = 'round';
        for (let i = 0; i < 16; i++) {
          const k = (o.t * (0.13 + (i % 4) * 0.03) + i * 0.618) % 1;
          const x = ((i * 37) % 112) - 56 + Math.sin(o.t + i) * 4, y = -48 + k * 88, r = 2.4 + (i % 3) * 0.9;
          faded(ctx, Math.min(1, Math.sin(k * Math.PI) * 1.8) * 0.95, () => {
            ctx.translate(x, y);
            if (i % 2) { oval(ctx, 0, 0, r * 0.5, r * 0.5); return paint(ctx, '#ffffff'); }
            ctx.rotate(o.t * 0.6 + i); ctx.beginPath();
            for (let j = 0; j < 3; j++) { const a = (j * Math.PI) / 3; ctx.moveTo(-Math.cos(a) * r, -Math.sin(a) * r); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
            paint(ctx, '', '#eaf5ff', 1.2);
          });
        }
      },
      sparks(ctx, o) { // small bolts that run along the outline
        ctx.lineCap = 'round'; ctx.lineJoin = 'round'; glow(ctx, o, o.eye, 6);
        for (let i = 0; i < 6; i++) {
          const beat = o.t * 1.5 + i * 0.29, k = beat % 1, n = Math.floor(beat);
          if (k > 0.7) continue;
          const from = (n * 1.7 + i * 1.047) % TAU, r = o.a.radius + 5;
          faded(ctx, 1 - (k / 0.7) ** 2, () => {
            ctx.beginPath();
            for (let j = 0; j <= 4; j++) { const a = from + j * 0.085, d = r + (j % 4 ? (j % 2 ? 3 : -2.4) : 0); ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d * 0.9); }
            paint(ctx, '', i % 3 ? o.eye : '#ffffff', 1.5);
          });
        }
      },
    },
  };

  /** The hand that holds something: a small paw in the body's colour. */
  function fist(ctx, o, x, y) { oval(ctx, x, y, 5.6, 5.2); paint(ctx, o.body, darker(o.body, 0.35), 1.1); }

  /** Draw one slot. opts: { anchors, accentColor, eyeColor, bodyColor, nowSec, glow }. */
  function drawLayer(ctx, slot, item, opts = {}) {
    const draw = item && item !== 'none' && ITEMS[slot] && ITEMS[slot][item];
    if (!draw) return;
    const a = Object.assign({}, DEFAULT_ANCHORS, opts.anchors || {});
    const t = opts.nowSec || 0;
    const at = {
      head: [0, a.headY], face: [0, a.faceY], neck: [0, a.neckY], hand: [a.handX, a.handY + Math.sin(t * 2.8) * 1.4], back: [0, a.backY], aura: [0, 0],
    }[slot];
    ctx.save();
    ctx.translate(at[0], at[1]);
    draw(ctx, { a, t, glow: opts.glow !== false, accent: opts.accentColor || '#ff9a1f', eye: opts.eyeColor || '#00e5ff', body: opts.bodyColor || '#f2f7ff' });
    ctx.restore();
  }

  return { SLOTS, DEFAULT_ANCHORS, drawLayer };
});
