/*
 * LumaDock character species — 6 procedural vector rigs sharing the 128x64 esplink face engine.
 * Species: robo, owl, cat, fox, penguin, slime.
 * Works both via <script> (attaches to window.LumaCharacter.species) and Node require().
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('./core.js') : (root.LumaCharacter = root.LumaCharacter || {});
  const api = factory(isNode ? require('./draw.js') : LC.drawing, isNode ? require('./accessories.js') : LC.accessories);
  LC.species = api;
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (D, acc) {
  'use strict';
  const { path, box, oval, paint, faded, mix, darker, lighter, light } = D;

  const SPECIES_LIST = Object.freeze(['robo', 'owl', 'cat', 'fox', 'penguin', 'slime']);

  // faceBox: where the 128x64 face goes. anchors: where the clothes go (accessories.js).
  const meta = (id, body, body2, eye, accent, faceBox, anchors) => Object.freeze({ id, body, body2, eye, accent, faceBox: Object.freeze(faceBox), anchors: Object.freeze(anchors) });
  const SPECIES_META = Object.freeze({
    robo: meta('robo', '#f2f7ff', '#b8cce4', '#00e5ff', '#00e5ff', [-27, -11, 54, 27], { headY: -28, faceY: 2.5, faceW: 54, earX: 39, neckY: 27, handX: 40, handY: 18, backY: 2, radius: 39 }),
    owl: meta('owl', '#a47a55', '#5f4230', '#ffd23f', '#ff9d42', [-27, -16, 54, 27], { headY: -30, faceY: -2.5, faceW: 54, earX: 35, neckY: 22, handX: 37, handY: 17, backY: 2, radius: 38 }),
    cat: meta('cat', '#fff0f6', '#eeb0cf', '#f0468f', '#ff7fb0', [-27, -14.5, 54, 27], { headY: -28, faceY: -1, faceW: 54, earX: 37, neckY: 23, handX: 38, handY: 18, backY: 2, radius: 39 }),
    fox: meta('fox', '#f47f3f', '#b04a1c', '#fff3c4', '#ffd23f', [-26, -15.5, 52, 26], { headY: -27, faceY: -2.5, faceW: 52, earX: 37, neckY: 23, handX: 39, handY: 18, backY: 2, radius: 39 }),
    penguin: meta('penguin', '#46679a', '#243a5e', '#17304d', '#ff9a35', [-26, -16, 52, 26], { headY: -31, faceY: -3, faceW: 52, earX: 34, neckY: 22, handX: 37, handY: 17, backY: 2, radius: 38 }),
    slime: meta('slime', '#3ff0b0', '#148a63', '#ffffff', '#a8ffd8', [-27, -13, 54, 27], { headY: -30, faceY: 0.5, faceW: 54, earX: 36, neckY: 24, handX: 39, handY: 19, backY: 3, radius: 39 }),
  });

  // How far a character and its clothes reach from the middle, in units of the 84-unit drawing (measured over a few seconds of moving).
  const REACH = { robo: [49, 40, 41, 41], owl: [40, 40, 41, 41], cat: [43, 40, 37, 54], fox: [52, 40, 42, 63], penguin: [45, 40, 51, 51], slime: [36, 40, 43, 43] };
  const HAT = { cap: 17, hat: 20, beanie: 25, crown: 25, headphones: 8, bow: 13, flower: 11, sprout: 32, halo: 17, horns: 24, party: 41, santa: 32, witch: 39 };
  const BACK = { cape: 55, wings: 65, butterfly: 59, jetpack: 51 }, HAND = { mug: 54, laptop: 58, wand: 59, balloon: 64, pencil: 53 };
  function extent(id, accessories) {
    const own = SPECIES_META[id] ? id : 'robo', on = accessories || {}, [top, bottom, left, right] = REACH[own], back = BACK[on.back] || 0;
    const hat = HAT[on.head] ? HAT[on.head] - SPECIES_META[own].anchors.headY : 0;
    const antenna = own === 'robo' && TALL_HATS.has(on.head) ? 67 : 0;
    return { top: Math.max(top, hat, antenna), bottom: on.neck && own === 'robo' ? 50 : bottom, left: Math.max(left, back), right: Math.max(right, back, HAND[on.hand] || 0) };
  }

  /** Lit from the top left. */
  function fur(ctx, p, top = -32, bottom = 32) {
    const g = ctx.createRadialGradient(-10, top * 0.5, 4, 0, 0, Math.max(26, bottom - top));
    g.addColorStop(0, lighter(p.body, 0.14)); g.addColorStop(0.45, p.body); g.addColorStop(1, p.body2);
    return g;
  }

  /** Deterministic periodic pulse in [0, 1] inside a window of `dur` every `period` seconds. */
  function pulseWindow(t, period, dur, offset = 0) {
    const u = (((t + offset) % period) + period) % period;
    if (u > dur) return 0;
    return Math.sin((u / dur) * Math.PI);
  }

  // Robo's antenna grows through these
  const TALL_HATS = new Set(['hat', 'crown', 'beanie', 'cap', 'party', 'santa', 'witch', 'sprout']);

  function computeQuirk(species, t, fx) {
    const q = { dx: 0, dy: 0, rot: 0, sx: 1, sy: 1, headTurn: 0, faceSx: 1, faceDx: 0, tailAngle: 0, earTwitch: 0, wingFlap: 0, dropY: -1, step: 0, paw: 0 };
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
      q.tailAngle = Math.sin(t * 2.4) * 0.2 + Math.sin(t * 4.8) * 0.06;
      const purr = pulseWindow(t, 9, 1.4, 2.0);
      q.earTwitch = pulseWindow(t, 6.5, 0.35, 1.1);
      q.dx = purr * Math.sin(t * 46) * 0.5;
      q.dy = -purr * 0.5;
    } else if (species === 'fox') {
      // Playful wag + hop every 8s
      q.tailAngle = Math.sin(t * 4.1) * 0.16;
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
      q.sx = 1 + w * 0.045;
      q.sy = 1 - w * 0.045;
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
      // Living on the desktop (desk/brain.js): step -1…1 lifts the left or right foot, flap, tail, paw 0…1, turn 0…1: the head all the way round
      q.step = fx.step || 0; q.paw = fx.paw || 0; q.wingFlap += fx.flap || 0; q.tailAngle += fx.tail || 0;
      if (species === 'owl' && fx.turn != null) { // on the desktop it turns its head when brain.js says so, not while it walks
        q.headTurn = fx.turn; q.faceSx = Math.cos(fx.turn * Math.PI); q.faceDx = Math.sin(fx.turn * Math.PI) * 9;
      }
    }
    return q;
  }

  /** Both sides of the body: fn draws the right one, the left one is its mirror image. */
  function sides(ctx, fn) { for (const s of [1, -1]) { ctx.save(); ctx.scale(s, 1); fn(s); ctx.restore(); } }
  /** A foot goes up when it is its turn. s: 1 right, -1 left. */
  const lift = (ctx, q, s) => { if (q.step * s > 0) ctx.translate(0, -5 * q.step * s); };
  const blush = (ctx, colour, x, y) => sides(ctx, () => { oval(ctx, x, y, 5.4, 3.1); faded(ctx, 0.42, () => paint(ctx, colour)); });

  // ---- each species: body(ctx, p, q, detail) behind the face, front(ctx, p, detail) before it ----
  const RIGS = {
    robo: {
      body(ctx, p, q, detail) {
        // Antenna with a glowing core: the agent's traffic light when there is one, otherwise the accent colour.
        // Under a hat it grows, so the light stays visible.
        const bulb = p.status || p.accent, top = p.hat ? -58 : -40;
        ctx.lineCap = 'round';
        path(ctx, `M0,-26L0,${top}`); paint(ctx, '', p.body2, 3.2);
        box(ctx, -5, -29, 10, 4, 2); paint(ctx, p.body2);
        faded(ctx, p.status ? 0.45 + 0.55 * p.faceAlpha : 1, () => {
          ctx.shadowColor = bulb; ctx.shadowBlur = p.glow ? 15 : 0;
          oval(ctx, 0, top - 3.5, 5.2, 5.2); paint(ctx, bulb);
          ctx.shadowBlur = 0; oval(ctx, -1.5, top - 5, 1.7, 1.7); paint(ctx, '#ffffff');
        });
        // Side ear-pods with light strips
        sides(ctx, () => {
          box(ctx, 32.5, -7, 9, 18, 4.5); paint(ctx, p.body2);
          ctx.shadowColor = bulb; ctx.shadowBlur = p.glow ? 6 : 0;
          box(ctx, 37.7, -3, 2.6, 10, 1.3); paint(ctx, bulb);
          ctx.shadowBlur = 0;
        });
        // Rounded-squircle head
        const g = ctx.createLinearGradient(0, -28, 0, 30); g.addColorStop(0, p.body); g.addColorStop(1, p.body2);
        ctx.save();
        ctx.shadowColor = p.status || p.glowColor; ctx.shadowBlur = p.glow ? (p.status ? 15 : 8) : 0;
        box(ctx, -36, -26, 72, 56, 23); paint(ctx, g);
        ctx.restore();
        paint(ctx, '', p.dark ? 'rgba(255,255,255,.2)' : 'rgba(10,18,32,.45)', 1.4);
        path(ctx, 'M-18,-22L18,-22'); faded(ctx, p.dark ? 0.28 : 0.55, () => { ctx.lineCap = 'round'; paint(ctx, '', '#ffffff', 2); });
        // Deep curved visor
        const v = ctx.createLinearGradient(0, -16, 0, 20); v.addColorStop(0, '#060b16'); v.addColorStop(1, '#101c30');
        box(ctx, -29, -15, 58, 35, 14); paint(ctx, v, 'rgba(110,210,255,.22)');
        if (detail) { box(ctx, -22, -12, 24, 3.2, 1.6); faded(ctx, 0.16, () => paint(ctx, '#a8ecff')); }
      },
    },

    owl: {
      body(ctx, p, q, detail) {
        const edge = darker(p.body2, 0.25);
        sides(ctx, (s) => { lift(ctx, q, s); path(ctx, 'M5,30Q4,35 8,34.5Q11,37 13,34.5Q18,35 17,30Z'); paint(ctx, p.accent, darker(p.accent, 0.35), 0.9); });
        sides(ctx, () => { ctx.translate(30, 0); ctx.rotate(-0.14 - q.wingFlap); path(ctx, 'M-3,-13C8,-12 11,2 8,16Q6,25 0,26Q-6,14 -3,-13Z'); paint(ctx, p.body2, edge); });
        path(ctx, 'M-27,-39Q-18,-30 -8,-31Q0,-32 8,-31Q18,-30 27,-39Q33,-27 34,-9C38,18 22,33 0,33C-22,33 -38,18 -34,-9Q-33,-27 -27,-39Z');
        paint(ctx, fur(ctx, p), 'rgba(255,255,255,.14)');
        // Lighter belly with feather scallops
        oval(ctx, 0, 21, 19.5, 11.5); faded(ctx, 0.85, () => paint(ctx, lighter(p.body, 0.42)));
        if (detail) {
          path(ctx, 'M-12,20Q-9,24 -6,20Q-3,24 0,20Q3,24 6,20Q9,24 12,20M-9,26Q-6,30 -3,26Q0,30 3,26Q6,30 9,26');
          ctx.lineCap = 'round'; paint(ctx, '', mix(p.body, p.body2, 0.35), 1.6);
        }
        if (q.faceSx <= 0.05) return;                        // the back of the head
        ctx.save(); ctx.translate(q.faceDx, 0); ctx.scale(q.faceSx, 1);
        sides(ctx, () => { oval(ctx, 11, -2.5, 15.4, 15.4); paint(ctx, lighter(p.body, 0.42)); });
        const disc = darker(p.body2, 0.62);                  // dark eye discs: every expression glows on them
        path(ctx, 'M0,-10C4,-20 24,-17 24,-2.5C24,12 5,13 0,5C-5,13 -24,12 -24,-2.5C-24,-17 -4,-20 0,-10Z'); paint(ctx, disc);
        ctx.restore();
      },
      front(ctx, p) { path(ctx, 'M-5,8Q0,5.4 5,8Q3.6,14 0,17.6Q-3.6,14 -5,8Z'); paint(ctx, p.accent, darker(p.accent, 0.35), 1); },
    },

    cat: {
      body(ctx, p, q, detail) {
        const edge = darker(p.body2, 0.16);
        ctx.save(); ctx.translate(24, 22); ctx.rotate(q.tailAngle); ctx.lineCap = 'round';
        path(ctx, 'M0,2C20,4 27,-14 17,-27'); paint(ctx, '', edge, 11); paint(ctx, '', p.body2, 8.8);
        path(ctx, 'M20.6,-17.5Q20,-23 17,-27'); paint(ctx, '', lighter(p.body, 0.3), 8.8);
        ctx.restore();
        sides(ctx, (s) => {
          if (s === 1 && q.earTwitch > 0) ctx.rotate(q.earTwitch * 0.12);
          path(ctx, 'M8,-24L25,-40Q29,-43 31,-38L35,-8Z'); paint(ctx, p.body, edge);
          path(ctx, 'M14,-24L26.5,-35.5L30.5,-15Z'); paint(ctx, lighter(p.accent, 0.25));
        });
        sides(ctx, (s) => { lift(ctx, q, s); oval(ctx, 11.5, 31, 8.4, 4.4); paint(ctx, p.body, edge); });
        path(ctx, 'M0,-29C23,-29 37,-15 37,3C37,22 22,32 0,32C-22,32 -37,22 -37,3C-37,-15 -23,-29 0,-29Z'); paint(ctx, fur(ctx, p, -29, 32), edge);
        if (!detail) return;
        path(ctx, 'M0,-28L0,-20M-8,-27L-6.4,-21M8,-27L6.4,-21'); ctx.lineCap = 'round'; paint(ctx, '', p.body2, 2.8);
        oval(ctx, 0, 16, 15, 9); faded(ctx, 0.75, () => paint(ctx, lighter(p.body, 0.6)));
        blush(ctx, p.accent, 24.5, 11);
      },
      front(ctx, p, detail) {
        const ink = mix(p.body2, '#3a1f2e', light(p.body) > 0.35 ? 0.62 : -0.5);
        path(ctx, 'M-3.4,9.6Q0,8.2 3.4,9.6Q2,13 0,13.6Q-2,13 -3.4,9.6Z'); paint(ctx, p.accent);
        if (!detail) return;
        ctx.lineCap = 'round';
        path(ctx, 'M0,13.4Q-0.6,17 -4.8,16.6M0,13.4Q0.6,17 4.8,16.6'); paint(ctx, '', ink, 1.4);
        path(ctx, 'M20,14Q28,11.6 36,12M20,17.6Q28,18 35,20.4M-20,14Q-28,11.6 -36,12M-20,17.6Q-28,18 -35,20.4'); faded(ctx, 0.6, () => paint(ctx, '', ink, 1));
      },
    },

    fox: {
      body(ctx, p, q, detail) {
        const dark = mix(p.body2, '#1c0f0a', 0.72), pale = '#fff6e9';
        ctx.save(); ctx.translate(20, 26); ctx.rotate(q.tailAngle);
        const tail = 'M-6,4C14,8 40,2 40,-22C40,-34 33,-42 25,-45C24,-37 21,-32 16,-26C8,-17 2,-10 -6,-4Z';
        path(ctx, tail); paint(ctx, p.body2);
        ctx.save(); path(ctx, tail); ctx.clip(); path(ctx, 'M8,-24L15,-30L20,-25L26,-31L31,-25L37,-29L48,-24L48,-60L0,-60Z'); paint(ctx, pale); ctx.restore();
        ctx.restore();
        sides(ctx, () => {
          const ear = 'M7,-23L25,-42Q29,-46 31,-41L36,-7Z';
          path(ctx, ear); paint(ctx, p.body);
          ctx.save(); path(ctx, ear); ctx.clip(); ctx.fillStyle = dark; ctx.fillRect(10, -48, 30, 16.5); ctx.restore();
          path(ctx, 'M14,-22L25.6,-33L30,-14Z'); paint(ctx, lighter(p.accent, 0.62));
        });
        sides(ctx, (s) => { lift(ctx, q, s); oval(ctx, 11.5, 31, 8.2, 4.4); paint(ctx, dark); });
        path(ctx, 'M0,-28C20,-28 33,-17 36,-1L42,7L36.5,9.5L38,17L30,18.5C23,28 12,32 0,32C-12,32 -23,28 -30,18.5L-38,17L-36.5,9.5L-42,7L-36,-1C-33,-17 -20,-28 0,-28Z');
        paint(ctx, fur(ctx, p, -28, 32));
        // White muzzle and cheeks
        path(ctx, 'M0,7C5,7 6,11 12,11C21,11 28,5 36.6,6.6L36.5,9.5L38,17L30,18.5C23,28 12,32 0,32C-12,32 -23,28 -30,18.5L-38,17L-36.5,9.5L-36.6,6.6C-28,5 -21,11 -12,11C-6,11 -5,7 0,7Z'); paint(ctx, pale);
        if (detail) { path(ctx, 'M-10,-24Q0,-27 10,-24'); ctx.lineCap = 'round'; faded(ctx, 0.35, () => paint(ctx, '', '#ffffff', 2.4)); }
      },
      front(ctx, p, detail) {
        path(ctx, 'M-4.6,10.4Q0,8.4 4.6,10.4Q3.4,14.8 0,15.8Q-3.4,14.8 -4.6,10.4Z'); paint(ctx, '#2a1812');
        oval(ctx, -1.2, 11.2, 1.3, 0.8); paint(ctx, 'rgba(255,255,255,.65)');
        if (detail) { path(ctx, 'M0,15.6L0,18Q-1.4,21 -5,20.2M0,18Q1.4,21 5,20.2'); ctx.lineCap = 'round'; paint(ctx, '', '#7a4a34', 1.3); }
      },
    },

    penguin: {
      body(ctx, p, q, detail) {
        const edge = darker(p.body2, 0.2);
        path(ctx, 'M-2,-31Q-3,-39 -8,-40M0,-31Q1,-41 6,-42M2,-31Q5,-37 11,-36'); ctx.lineCap = 'round'; paint(ctx, '', p.body, 3);
        sides(ctx, () => { ctx.translate(30, -4); ctx.rotate(-0.34 - q.wingFlap); path(ctx, 'M-4,-3C6,-6 12,6 11,19Q9,27 4,24C-1,17 -5,8 -4,-3Z'); paint(ctx, mix(p.body, p.body2, 0.5), edge); });
        sides(ctx, (s) => { lift(ctx, q, s); path(ctx, 'M3,31Q3,37 9,35.4Q13,38 16,35.4Q22,36 21,31Q13,26 3,31Z'); paint(ctx, p.accent, darker(p.accent, 0.35), 0.9); });
        path(ctx, 'M0,-33C21,-33 34,-17 34,4C34,23 20,33 0,33C-20,33 -34,23 -34,4C-34,-17 -21,-33 0,-33Z'); paint(ctx, fur(ctx, p, -33, 33), edge);
        const g = ctx.createLinearGradient(0, -20, 0, 32); g.addColorStop(0, '#ffffff'); g.addColorStop(0.6, '#f3f7fc'); g.addColorStop(1, '#d6e1ee');
        path(ctx, 'M0,-12C5,-22 27,-20 28,-3C28.6,6 27,14 25,18C20,28 10,31 0,31C-10,31 -20,28 -25,18C-27,14 -28.6,6 -28,-3C-27,-20 -5,-22 0,-12Z'); paint(ctx, g);
        if (!detail) return;
        blush(ctx, '#ff8fa3', 21, 10);
        path(ctx, 'M-14,-27Q-6,-30 2,-29.6'); ctx.lineCap = 'round'; faded(ctx, 0.35, () => paint(ctx, '', '#ffffff', 2.6));
      },
      front(ctx, p) {
        path(ctx, 'M-6,8.6Q0,5.4 6,8.6Q3.6,14.4 0,15.8Q-3.6,14.4 -6,8.6Z'); paint(ctx, p.accent, darker(p.accent, 0.35), 1);
        path(ctx, 'M-4.6,10.4Q0,12 4.6,10.4'); paint(ctx, '', darker(p.accent, 0.35), 0.9);
      },
    },

    slime: {
      body(ctx, p, q, detail) {
        if (q.dropY >= 0) faded(ctx, q.dropY < 0.7 ? 0.9 : 0.9 * (1 - (q.dropY - 0.7) / 0.3), () => { const y = -6 + q.dropY * 38; path(ctx, `M37,${y - 6}Q41,${y} 37,${y + 3.4}Q33,${y} 37,${y - 6}Z`); paint(ctx, p.body); });
        const dome = 'M-35,17C-39,-8 -25,-32 0,-32C25,-32 39,-8 35,17C42,20 44,32 33,33.5C24,35 20,31 14,32.6C6,35 -6,35 -14,32.6C-20,31 -24,35 -33,33.5C-44,32 -42,20 -35,17Z';
        path(ctx, dome); faded(ctx, 0.94, () => paint(ctx, fur(ctx, p, -32, 33), lighter(p.body, 0.45), 1.4));
        ctx.save(); path(ctx, dome); ctx.clip();
        oval(ctx, 0, 12, 27, 18); faded(ctx, 0.3, () => paint(ctx, p.accent));
        if (detail) {
          for (let i = 0; i < 4; i++) {                      // little bubbles rise inside
            const k = (p.t * 0.16 + i / 4) % 1, x = ((i * 29) % 52) - 25 + Math.sin(p.t + i * 2) * 2;
            faded(ctx, 0.7 * Math.sin(k * Math.PI), () => { oval(ctx, x, 30 - k * 50, 1.6 + (i % 3) * 0.9, 1.6 + (i % 3) * 0.9); paint(ctx, 'rgba(255,255,255,.35)', 'rgba(255,255,255,.8)', 0.8); });
          }
        }
        ctx.restore();
        oval(ctx, -15, -18, 9, 4.2, -0.62); paint(ctx, 'rgba(255,255,255,.62)');
        oval(ctx, -24.5, -7, 2.3, 3.2, 0.3); paint(ctx, 'rgba(255,255,255,.5)');
      },
      front(ctx, p, detail) { if (detail) { path(ctx, 'M-4.4,12.6Q0,17 4.4,12.6'); ctx.lineCap = 'round'; faded(ctx, 0.9, () => paint(ctx, '', p.eye, 2)); } },
    },
  };

  /**
   * Draw any of the 6 species + accessories + unified 128x64 esplink face engine.
   *   size         of the character in ctx units; view = its real size on screen in px when ctx is scaled (small ones get bigger eyes)
   *   bodyColor, bodyColor2, eyeColor, accentColor, glowColor, accessories: see look.js
   *   status       colour of the agent's traffic light (Robo's antenna and ears), faceAlpha: how bright the eyes are (blinking)
   */
  function drawCharacter(ctx, opts = {}) {
    const id = SPECIES_META[opts.species] ? opts.species : 'robo';
    const own = SPECIES_META[id], rig = RIGS[id];
    const size = Math.max(12, +opts.size || 64);
    const scale = size / 84;
    const t = +opts.nowSec || 0;
    const view = +opts.view || size;
    const detail = view >= 26;
    const accessories = opts.accessories || {};
    const body = opts.bodyColor || own.body;
    const p = {
      t, body,
      body2: opts.bodyColor2 || (opts.bodyColor && opts.bodyColor !== own.body ? darker(body, 0.36) : own.body2),
      eye: opts.eyeColor || own.eye,
      accent: opts.accentColor || own.accent,
      glowColor: opts.glowColor || opts.eyeColor || own.eye,
      glow: opts.glow !== false,
      dark: light(body) < 0.43,
      status: opts.status || '',
      faceAlpha: opts.faceAlpha == null ? 1 : opts.faceAlpha,
      hat: TALL_HATS.has(accessories.head),
    };
    const q = computeQuirk(id, t, opts.fx);
    const wear = { anchors: own.anchors, accentColor: opts.accentColor || own.accent, eyeColor: p.eye, bodyColor: p.body, nowSec: t, glow: p.glow };
    const layer = (slot) => acc && acc.drawLayer(ctx, slot, accessories[slot], wear);

    ctx.save();
    ctx.translate(opts.x || 0, opts.y || 0);
    ctx.scale(scale, scale);
    if (detail && opts.shadow !== false) { oval(ctx, 0, 36, 30, 4.4); paint(ctx, 'rgba(0,0,0,.32)'); } // the floor stays put while the body moves
    ctx.translate(q.dx, q.dy);
    ctx.rotate(q.rot);
    ctx.scale(q.sx, q.sy);

    layer('aura');
    layer('back');
    ctx.save(); rig.body(ctx, p, q, detail); ctx.restore();

    // The face: 128x64 of esplink expressions. On a small island it is a little bigger, so you can read it.
    const visible = q.faceSx > 0.05;
    const turned = (fn) => { ctx.save(); if (q.faceSx !== 1 || q.faceDx) { ctx.translate(q.faceDx, 0); ctx.scale(q.faceSx, 1); } fn(); ctx.restore(); };
    if (visible && opts.face && typeof opts.face.draw === 'function') {
      turned(() => {
        const k = view <= 40 ? 1.16 : 1, [fx, fy, fw, fh] = own.faceBox;
        if (id === 'robo') { box(ctx, -29, -15, 58, 35, 14); ctx.clip(); }
        ctx.globalAlpha = (ctx.globalAlpha == null ? 1 : ctx.globalAlpha) * p.faceAlpha;
        opts.face.draw(ctx, {
          x: fx - (fw * (k - 1)) / 2, y: fy - (fh * (k - 1)) / 2, width: fw * k, height: fh * k, glow: p.glow ? 1 : 0,
          palette: { eye: p.eye, glow: p.glow ? p.glowColor : 'transparent', accent: p.accent, background: 'transparent' },
        });
      });
    }
    if (visible && rig.front) turned(() => rig.front(ctx, p, detail));

    layer('neck');
    layer('face');
    layer('head');
    layer('hand');
    if (id === 'cat' && q.paw > 0.02) { // a paw in the air
      const edge = darker(p.body2, 0.16), up = q.paw * 24;
      ctx.lineCap = 'round'; path(ctx, `M20,27Q${28 + up * 0.2},${24 - up * 0.5} ${27 + up * 0.25},${20 - up}`); paint(ctx, '', edge, 13); paint(ctx, '', p.body, 10.6);
      oval(ctx, 27 + up * 0.25, 19 - up, 2.9, 2.4); paint(ctx, lighter(p.accent, 0.25));
    }
    ctx.restore();
  }

  return { SPECIES_LIST, SPECIES_META, extent, drawCharacter };
});
