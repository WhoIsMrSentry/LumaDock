'use strict';
// What the character does while it lives on the desktop: it walks along the taskbar, stands around, looks at your
// mouse, dances to your music, works while your AI works, sleeps, and answers a click. Every animal does it its own way.
// No screen in here: stage.js draws what pose() says, and the tests read it.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LumaDesk = Object.assign(root.LumaDesk || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wave = (t, hz) => Math.sin(t * hz * TAU);
  const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

  // speed: px per second for a character of 128 px. trick: what this animal does now and then.
  const KIND = {
    robo: { speed: 66, gait: 'hover', trick: 'loop', secs: 1.8 },
    owl: { speed: 58, gait: 'hop', trick: 'turn', secs: 2.6 },
    cat: { speed: 64, gait: 'walk', trick: 'paw', secs: 2 },
    fox: { speed: 104, gait: 'bound', trick: 'pounce', secs: 1.15 },
    penguin: { speed: 42, gait: 'waddle', trick: 'slide', secs: 2.6 },
    slime: { speed: 48, gait: 'squash', trick: 'stretch', secs: 1.9 }
  };
  const GRAVITY = 9.5, JUMP = 2.6; // in body sizes per second (²)
  const REACT = { happy: 0.95, dizzy: 2.6, purr: 2.4 };
  const HELD = new Set(['happy', 'dizzy', 'purr', 'trick']); // these play to their end

  /**
   * x: the middle of the character, h: how high its feet are above the floor (px).
   * pose() → { x, h, act, dir, fx, look, mood } — fx in units of the 84-unit drawing (figure.js).
   */
  function createBrain({ species = 'robo', size = 128, width = 1200, x = null, random = Math.random } = {}) {
    let kind = KIND[species] || KIND.robo, act = 'stand', at = 0, dur = 2, dir = 1, target = 0, h = 0, vh = 0, time = 0, landed = -9, impact = 0;
    let clicks = [], rubbed = 0, rubbedAt = -9, purredAt = -99, still = 0, cursor = null, cursorAt = -9;
    const between = (a, b) => a + (b - a) * random(), margin = () => Math.min(width / 2, size * 0.62);
    const inside = v => clamp(v, margin(), Math.max(margin(), width - margin()));
    x = inside(x == null ? width / 2 : x);

    function go(next, secs) { act = next; at = 0; dur = secs; }
    const stand = () => go('stand', between(2.5, 8));
    function walk() {
      const far = between(1.2, 5) * size, room = [x - margin(), width - margin() - x];
      dir = room[0] < size ? 1 : room[1] < size ? -1 : random() < 0.5 ? -1 : 1;
      target = inside(x + dir * far); if (Math.abs(target - x) < size * 0.4) return stand();
      go('walk', 60);
    }
    function trick() {
      if (kind.trick === 'slide' || kind.trick === 'pounce') dir = x < width / 2 ? 1 : -1; // it needs room
      go('trick', kind.secs);
    }

    /** env: roam (may it walk?), sleeping, music, busy (your AI works), cursor { x, h } or null */
    function step(dt, env = {}) {
      dt = clamp(dt, 0, 0.1); time += dt; at += dt;
      if (env.cursor && (!cursor || Math.hypot(env.cursor.x - cursor.x, env.cursor.h - cursor.h) > 3)) { cursor = { ...env.cursor }; cursorAt = time; }
      if (h > 0 || vh > 0) {
        vh -= GRAVITY * size * dt; h += vh * dt;
        if (h <= 0) { impact = clamp(-vh / (JUMP * size), 0.3, 1.6); h = 0; vh = 0; landed = time; }
      }
      const base = env.sleeping ? 'sleep' : env.music ? 'dance' : env.busy ? 'work' : '';
      if (HELD.has(act) && at < dur) { move(dt); return; }
      if (base) { if (act !== base) go(base, Infinity); return; }
      if (HELD.has(act) || ['sleep', 'dance', 'work'].includes(act)) { stand(); return; }
      if (act === 'walk') { move(dt); if (!env.roam || (target - x) * dir <= 0 || at > dur) stand(); return; }
      if (at < dur) return;
      const r = random(); still++;
      if (env.roam && r < 0.6) walk(); else if (r < 0.78 && still > 1) { still = 0; trick(); } else stand();
    }

    function move(dt) {
      const pace = kind.speed * (size / 128);
      if (act === 'walk') {
        const u = (at * 1.5) % 1, only = kind.gait === 'squash' ? (u > 0.3 && u < 0.8 ? 2 : 0) : 1; // the slime moves while it is in the air
        x = inside(x + dir * pace * only * Math.min(1, at * 3) * dt);
      } else if (act === 'trick' && kind.trick === 'slide' && at > 0.35) x = inside(x + dir * pace * 6.5 * (1 - smooth((at - 0.35) / (dur - 0.75))) * dt);
      else if (act === 'trick' && kind.trick === 'pounce' && at > 0.3 && at < 0.85) x = inside(x + dir * size * 2.1 * dt);
    }

    // ---- how that looks ----
    const GAIT = {
      hover: t => ({ dy: -5 + wave(t, 0.9) * 1.4, tilt: dir * 0.15 * Math.min(1, t * 4), jet: 0.45 + 0.1 * wave(t, 9) }),
      walk: t => ({ dy: -Math.abs(wave(t, 1.6)) * 2.2, tilt: wave(t, 1.6) * 0.045 + dir * 0.03, step: wave(t, 1.6), tail: wave(t, 0.9) * 0.22 }),
      hop: t => { const u = (t * 2.2) % 1; return { dy: -Math.sin(u * Math.PI) * 9, tilt: dir * 0.07, flap: Math.abs(wave(t, 2.2)) * 0.55, step: wave(t, 2.2) * 0.5, sy: u < 0.12 ? 0.93 : 1.02 }; },
      bound: t => { const u = (t * 2.3) % 1; return { dy: -Math.sin(u * Math.PI) * 13, tilt: dir * (0.13 - u * 0.2), sx: 1 + Math.sin(u * Math.PI) * 0.06, sy: u < 0.14 ? 0.9 : 1, tail: wave(t, 2.3) * 0.3 }; },
      waddle: t => ({ dy: -Math.abs(wave(t, 1.25)) * 1.6, tilt: wave(t, 1.25) * 0.16, step: wave(t, 1.25), flap: 0.22 + wave(t, 2.5) * 0.14 }),
      squash: t => {
        const u = (t * 1.5) % 1, s = u < 0.3 ? Math.sin((u / 0.3) * Math.PI) : 0, a = u >= 0.3 && u < 0.8 ? Math.sin(((u - 0.3) / 0.5) * Math.PI) : 0, l = u >= 0.8 ? Math.sin(((u - 0.8) / 0.2) * Math.PI) : 0;
        return { dy: -a * 10, sx: 1 + s * 0.2 - a * 0.1 + l * 0.14, sy: 1 - s * 0.2 + a * 0.15 - l * 0.13, tilt: dir * a * 0.06 };
      }
    };
    const TRICK = {
      loop: (t, k) => ({ dy: -Math.sin(k * Math.PI) * 34, roll: dir * smooth((k - 0.2) / 0.6) * TAU, jet: 1 }),
      turn: (t, k) => ({ turn: smooth(k / 0.38) * (1 - smooth((k - 0.55) / 0.38)) }),
      paw: (t, k) => ({ paw: Math.max(0, wave(t, 1.7)) * Math.min(1, (1 - k) * 5), tilt: 0.05, tail: wave(t, 1.6) * 0.3 }),
      pounce: (t) => (t < 0.3 ? { sy: 1 - 0.24 * smooth(t / 0.3), sx: 1 + 0.14 * smooth(t / 0.3), tail: wave(t, 7) * 0.2 }
        : t < 0.85 ? { dy: -Math.sin(((t - 0.3) / 0.55) * Math.PI) * 40, tilt: dir * (0.22 - ((t - 0.3) / 0.55) * 0.4), sy: 1.06, tail: 0.35 } : { sy: 1 - 0.16 * Math.sin(((t - 0.85) / 0.3) * Math.PI), sx: 1 + 0.1 * Math.sin(((t - 0.85) / 0.3) * Math.PI) }),
      slide: (t, k) => { const down = smooth(t / 0.35) * (1 - smooth((k - 0.84) / 0.16)); return { roll: dir * 1.36 * down, dy: 9 * down, flap: 0.5 * down + Math.abs(wave(t, 3)) * 0.2 * down }; },
      stretch: (t, k) => { const up = Math.sin(clamp(k / 0.55, 0, 1) * Math.PI), after = k > 0.55 ? Math.sin((k - 0.55) * 26) * (1 - k) * 0.8 : 0; return { sy: 1 + up * 0.42 - after * 0.5, sx: 1 - up * 0.2 + after * 0.5 }; }
    };
    const DO = {
      stand: t => ({ sy: 1 + wave(t, 0.26) * 0.012 }),
      walk: t => GAIT[kind.gait](t),
      trick: t => TRICK[kind.trick](t, clamp(t / dur, 0, 1)),
      work: t => ({ dy: -Math.abs(wave(t, 1.1)) * 1.2, sy: 1 + wave(t, 1.1) * 0.012 }),
      dance: t => { const side = wave(t, 1); return { dx: side * 5, dy: -Math.abs(wave(t, 1)) * 5, tilt: side * 0.13, step: side, flap: Math.abs(side) * 0.5, tail: side * 0.35, sy: 1 - Math.max(0, wave(t, 2)) * 0.05, sx: 1 + Math.max(0, wave(t, 2)) * 0.04 }; },
      sleep: t => { const b = wave(t, 0.2), k = Math.min(1, t * 1.5); return { sy: 1 - k * (0.07 - b * 0.025), sx: 1 + k * (0.05 - b * 0.015), tilt: k * 0.05 }; },
      happy: t => ({ tilt: wave(t, 2.2) * 0.07 * Math.max(0, 1 - t), flap: Math.abs(wave(t, 4)) * 0.6, tail: wave(t, 4) * 0.35 }),
      dizzy: t => ({ tilt: wave(t, 1.15) * 0.17, dx: wave(t, 0.8) * 4, sy: 1 + wave(t, 2.3) * 0.02 }),
      purr: t => ({ dx: wave(t, 11) * 0.5, sy: 1 - 0.05 * Math.min(1, t * 4) + wave(t, 0.7) * 0.012, sx: 1 + 0.04 * Math.min(1, t * 4), tail: wave(t, 0.8) * 0.3, hearts: clamp(t / 2.4, 0, 1) })
    };

    function pose() {
      const fx = { dx: 0, dy: 0, tilt: 0, roll: 0, sx: 1, sy: 1, step: 0, flap: 0, tail: 0, turn: 0, paw: 0, jet: 0, hearts: 0, ...DO[act](at) };
      if (h > 0) { const k = clamp(vh / (JUMP * size), -1, 1); fx.sy *= 1 + Math.abs(k) * 0.07; fx.sx *= 1 - Math.abs(k) * 0.05; fx.flap = Math.max(fx.flap, 0.5); }
      const since = time - landed;
      if (since < 0.45) { const w = Math.cos(since * 16) * Math.exp(-since * 8) * 0.2 * impact; fx.sy *= 1 - w; fx.sx *= 1 + w * 0.8; }
      let look = null;
      if (act === 'walk' || (act === 'trick' && ['slide', 'pounce', 'paw'].includes(kind.trick))) look = [dir * 0.85, act === 'walk' ? 0 : 0.3];
      else if (cursor && time - cursorAt < 2.5 && !['sleep', 'dizzy'].includes(act)) look = [clamp((cursor.x - x) / 340, -1, 1), clamp((h + size * 0.5 - cursor.h) / 260, -1, 1)];
      const mood = { happy: 'happy', dizzy: 'disoriented', purr: 'lovely' }[act] || null;
      return { x, h, act, dir, fx, look, mood };
    }

    return {
      step, pose,
      get x() { return x; }, get act() { return act; },
      /** You clicked it: it jumps for joy, and gets dizzy when you do not stop. */
      poke() {
        clicks = clicks.filter(c => time - c < 1.8); clicks.push(time);
        const much = clicks.length >= 5; if (much) clicks = [];
        go(much ? 'dizzy' : 'happy', REACT[much ? 'dizzy' : 'happy']); if (!much && h === 0) vh = JUMP * size;
        return act;
      },
      /** The mouse moved this many px over it without a click: stroke it for a while and it purrs. */
      rub(px) {
        rubbed = time - rubbedAt > 0.5 ? 0 : rubbed; rubbed += Math.min(40, Math.abs(px)); rubbedAt = time;
        if (rubbed < size * 2.4 || time - purredAt < 5 || HELD.has(act) || act === 'sleep') return false;
        rubbed = 0; purredAt = time; go('purr', REACT.purr); return true;
      },
      /** Put down at x, from this height, with this speed (px/s, downwards). */
      place(nx, height = 0, speed = 0) { x = inside(nx); h = Math.max(0, height); vh = -Math.abs(speed); if (!h && speed) { landed = time; impact = clamp(speed / (JUMP * size), 0.3, 1.6); vh = 0; } go('stand', 1.6); },
      set(next) {
        if (next.species && KIND[next.species]) kind = KIND[next.species];
        if (next.size) size = next.size; if (next.width) width = next.width;
        x = inside(x); if (act === 'walk') target = inside(target);
      },
      /** Tests and the "do something" button: start this now. */
      start(what) { if (what === 'walk') walk(); else if (what === 'trick') trick(); else if (DO[what]) go(what, 3); }
    };
  }
  return { createBrain, KIND };
});
