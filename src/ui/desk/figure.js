'use strict';
// Draws the character outside the island: on the desktop (stage.js) and while you carry it (buddy.html).
// The island tells it how to look and what is going on (desk-ui.js); it draws itself here, so nothing is sent as pictures.
(function (root) {
  const LC = root.LumaCharacter, D = (root.LumaDesk = root.LumaDesk || {});
  // The canvas around the character, in units of its 84-unit drawing: room for hats, wings, loops and jumps.
  const SIDE = 118, TOP = 146, BOTTOM = 46, FEET = 36;
  let loaded = null;
  D.GROUND = 0.045; // so much of its size above the taskbar: room for its shadow (desk-main.cjs knows it too)

  D.createFigure = function (canvas) {
    const ctx = canvas.getContext('2d'), face = LC.createFace({});
    let who = { look: {}, size: 128 }, look = null, id = 'robo', paint = null, on = {}, wanted = '', shown = '', px = 0, dpr = 0, ready = false;
    loaded = loaded || LC.loadEffects('./src/ui/character/'); loaded.then(() => { ready = true; shown = ''; });

    /** From the island: { look, size, face: { key, fx }, status: { color, blink }, music } */
    function set(next) {
      who = next; const key = JSON.stringify(next.look || {}) + new Date().toDateString();
      if (key !== wanted) { wanted = key; look = LC.look.normalize(next.look); id = look.species; paint = LC.look.colours(look, id); on = LC.look.wearing(look); }
    }
    function fit() {
      const next = who.size, ratio = root.devicePixelRatio || 1; if (next === px && ratio === dpr) return;
      px = next; dpr = ratio; const s = px / 84;
      canvas.width = Math.ceil(SIDE * 2 * s * dpr); canvas.height = Math.ceil((TOP + BOTTOM) * s * dpr);
      canvas.style.width = `${SIDE * 2 * s}px`; canvas.style.height = `${(TOP + BOTTOM) * s}px`;
    }
    /** pose: brain.js, or just { fx } while it is carried. shadow: it stands on something. */
    function draw({ fx = {}, h = 0, look: gaze = null, mood = null } = {}, seconds, { shadow = true } = {}) {
      if (!paint) return; fit();
      const s = px / 84, up = h / s, want = mood ? { key: 'B:' + mood, fx: { mood } } : who.face;
      if (ready && want && want.key !== shown) { shown = want.key; face.wear(want.fx); }
      if (gaze) face.lookAt(gaze[0], gaze[1]);
      face.update(seconds);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(s * dpr, 0, 0, s * dpr, SIDE * s * dpr, TOP * s * dpr);
      if (shadow) {
        const high = Math.min(1, (up + Math.max(0, -(fx.dy || 0))) / 70);
        ctx.save(); ctx.globalAlpha = 0.36 * (1 - high * 0.65); ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(fx.dx || 0, FEET + 1.5, 31 * (1 - high * 0.35) * (fx.sx || 1), 4.2 * (1 - high * 0.3), 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      ctx.save();
      ctx.translate(fx.dx || 0, (fx.dy || 0) - up + FEET); ctx.rotate(fx.tilt || 0); ctx.scale(fx.sx || 1, fx.sy || 1); ctx.translate(0, -FEET);
      if (fx.roll) ctx.rotate(fx.roll);
      if (fx.jet && id === 'robo') jet(fx.jet, seconds);
      const wear = who.music && !on.head ? { ...on, head: 'headphones' } : on, light = who.status?.color || '';
      LC.species.drawCharacter(ctx, {
        species: id, size: 84, view: px, nowSec: seconds, face, accessories: wear, shadow: false,
        bodyColor: paint.body, bodyColor2: paint.body2, eyeColor: light || paint.eye, glowColor: light || paint.glow, accentColor: paint.accent, status: light,
        faceAlpha: who.status?.blink ? 0.65 + 0.35 * Math.cos(seconds * 5) : 1, fx: { step: fx.step, flap: fx.flap, tail: fx.tail, turn: fx.turn, paw: fx.paw }
      });
      ctx.restore();
      if (fx.hearts) hearts(fx.hearts);
    }
    function jet(power, t) {
      const long = (12 + 26 * power) * (1 + 0.12 * Math.sin(t * 47)), g = ctx.createLinearGradient(0, 28, 0, 28 + long);
      g.addColorStop(0, paint.accent); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.save(); ctx.globalAlpha = 0.75; ctx.fillStyle = g;
      for (const x of [-13, 13]) { ctx.beginPath(); ctx.moveTo(x - 6, 28); ctx.quadraticCurveTo(x - 5, 28 + long * 0.6, x, 28 + long); ctx.quadraticCurveTo(x + 5, 28 + long * 0.6, x + 6, 28); ctx.fill(); }
      ctx.restore();
    }
    function hearts(k) {
      for (let i = 0; i < 3; i++) {
        const u = k * 1.5 - i * 0.22; if (u <= 0 || u >= 1) continue;
        ctx.save(); ctx.globalAlpha = Math.sin(u * Math.PI); LC.drawing.heart(ctx, [26, -28, 6][i] + Math.sin(u * 7 + i) * 3, -34 - u * 34, 5 - i * 0.6); ctx.fillStyle = '#ff6b9d'; ctx.fill(); ctx.restore();
      }
    }
    return {
      set, draw, clear() { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); },
      get species() { return id; }, get size() { return who.size; }, get ready() { return ready && Boolean(paint); },
      /** Where the canvas has to be so that the feet stand on (x, floor). */
      corner(x, floor) { const s = who.size / 84; return [x - SIDE * s, floor - (TOP + FEET) * s]; },
      /** How high it is with its hat, and how far its middle is above its feet (px). */
      height() { return ((LC.species.extent(id, on).top + FEET) * who.size) / 84; }, middle() { return (FEET * who.size) / 84; }
    };
  };
})(window);
