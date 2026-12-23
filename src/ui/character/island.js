'use strict';
// The character on the island: the chosen species in its own colours and clothes (look.js) with one esplink face (engine.js).
//
// What the face shows is decided every frame from these sources, strongest first:
//   1. a demo (Character Studio's expression tester / "play all")      — expires after its time
//   2. a feeling from an interaction (tap, file drag, cheer…)          — lumadock-fun's timed feel()
//   3. a face the coding agent asked for (its "face" tool)              — a few seconds, not while it waits for you
//   4. the coding agent (Claude Code / Codex / Gemini / Cursor hooks)  — loops while it works, moods for a few s
//   5. the focus timer / music / sleep                                 — while they last
//   6. neutral
// Nothing is "set and forgotten": when a source ends, the next one takes over on the next frame.
/* global spotifyState, pointer, ghostLookX, ghostLookY */
(function characterIsland(root) {
  const LC = root.LumaCharacter;
  if (!LC || typeof LC.createFace !== 'function') return;

  let ready = false;
  const face = LC.createFace({});
  LC.loadEffects('./src/ui/character/').then(() => { ready = true; }).catch(() => {});

  // lumadock-fun.js feelings → esplink effects (a gesture plays once, a mood is held while the feeling lasts)
  const FEELINGS = {
    happy: { mood: 'happy' }, focus: { mood: 'focused' }, curious: { mood: 'attentive' }, surprised: { mood: 'surprised' },
    angry: { mood: 'angry' }, cool: { mood: 'cool' }, heart: { mood: 'lovely' }, sad: { mood: 'sad' },
    dizzy: { mood: 'disoriented' }, sleep: { mood: 'sleepy' }, wink: { gesture: 'wink_right' }, blink: { gesture: 'blink' }
  };
  const AGENT_BUSY = new Set(['running', 'sending', 'question']);
  const AGENT_MOOD_MS = 6000;   // "done", "denied"… show for a while, then let go
  const LOOP_GRACE_MS = 1500;   // a loop keeps going a moment after the agent stops

  let demo = null;              // { name, gesture, until, seq }
  let demoSeq = 0;
  let asked = null;             // { name, gesture, until, seq }
  let agent = { fx: null, seq: -1, at: 0 };
  let shownKey = '';

  const nowMs = () => performance.now();
  const prefs = () => root.__lumadockPrefs?.() || {};

  function agentWanted(t) {
    const p = root.__lumadockStatus?.();
    const fx = p?.characterFx;
    if (fx && typeof fx.seq === 'number' && fx.seq !== agent.seq) agent = { fx, seq: fx.seq, at: t };
    if (!agent.fx) {
      // Older hook installs (no characterFx yet): at least follow the agent's state.
      const st = p?.state;
      if (st && AGENT_BUSY.has(st)) return { key: 'S:' + st, fx: LC.hookMap?.mapAgentState?.(st) || { play: 'working' } };
      return null;
    }
    const busy = p && AGENT_BUSY.has(p.state);
    if (agent.fx.play) return busy || t - agent.at < LOOP_GRACE_MS ? { key: 'A:' + agent.seq, fx: agent.fx } : null;
    return t - agent.at < AGENT_MOOD_MS ? { key: 'A:' + agent.seq, fx: agent.fx } : null;
  }

  /** What the face should show now: { key, fx }. */
  function decide() {
    const t = nowMs();
    let want = null;
    if (demo && t < demo.until) want = { key: 'D:' + demo.seq, fx: { play: demo.name, gesture: demo.gesture } };
    else demo = null;
    if (!want) {
      const f = root.__lumadockFeeling?.();
      const m = f && FEELINGS[f];
      if (m) want = { key: 'F:' + f, fx: m };
    }
    if (!want && asked) {
      const p = root.__lumadockStatus?.();
      if (t >= asked.until) asked = null;
      else if (!p?.permission && p?.state !== 'question') want = { key: 'T:' + asked.seq, fx: { play: asked.name, gesture: asked.gesture } };
    }
    if (!want) want = agentWanted(t);
    if (!want && root.__lumadockFocus?.active?.() && prefs().faces !== false) want = { key: 'focus', fx: { mood: 'focused' } };
    if (!want && root.__lumadockSleeping?.()) want = { key: 'sleep', fx: { play: 'snore' } };
    if (!want && typeof spotifyState !== 'undefined' && spotifyState?.is_playing && prefs().dance !== false) {
      want = { key: 'music', fx: { play: 'listening' } };
    }
    if (!want) want = { key: 'idle', fx: { mood: 'neutral' } };
    return want;
  }
  /** Switch only when that changes. */
  function sync() {
    if (!ready) return;
    const want = decide();
    if (want.key !== shownKey) { shownKey = want.key; face.wear(want.fx); }
  }

  // The eyes follow the mouse while it moves near the island.
  let mouse = { x: 0, y: 0, at: -1e9 };
  function watchMouse(t) {
    if (typeof pointer === 'undefined' || !pointer.known) return;
    if (Math.hypot(pointer.x - mouse.x, pointer.y - mouse.y) > 2) mouse = { x: pointer.x, y: pointer.y, at: t };
    if (t - mouse.at < 1600) face.lookAt(ghostLookX / 4, ghostLookY / 2.8);
  }

  let updatedAt = -1;
  function tick() {
    const t = nowMs();
    if (t === updatedAt) return;          // several drawings in one frame share one update
    updatedAt = t;
    sync();
    watchMouse(t);
    face.update(t / 1000);
  }

  const species = () => {
    const id = String(prefs().species || 'robo');
    return LC.species?.SPECIES_META?.[id] ? id : 'robo';
  };

  // The palette of the chosen character; worked out again only when something was changed.
  let paint = { of: null, id: '', k: null };
  function colours() {
    const p = prefs(), id = species();
    if (paint.of !== p.colors || paint.id !== id) paint = { of: p.colors, id, k: LC.look.colours(p, id) };
    return paint.k;
  }

  /** What it wears now: your choice, a seasonal hat, and headphones while music plays if the head is free. */
  function clothes() {
    const p = prefs(), on = LC.look.wearing(p);
    const music = typeof spotifyState !== 'undefined' && spotifyState?.is_playing && p.dance !== false && !root.__lumadockLockerDraw;
    if (music && !on.head) on.head = 'headphones';
    return on;
  }

  /**
   * Draw the character around (0, 0), about 84 units big.
   *   view: its real size on screen in px, status: the agent's traffic light, faceAlpha: blinking eyes, angry, accessories (instead of its own)
   */
  function draw(ctx, o = {}) {
    if (!LC.species?.drawCharacter) return;
    tick();
    const k = colours();
    const eye = o.angry ? '#ff3b5c' : o.status || k.eye;
    LC.species.drawCharacter(ctx, {
      species: species(), size: 84, view: o.view, nowSec: nowMs() / 1000, face, accessories: o.accessories || clothes(),
      bodyColor: o.angry ? LC.look.mix(k.body, '#ff4d63', 0.42) : k.body, bodyColor2: o.angry ? LC.look.mix(k.body2, '#c21f3a', 0.5) : k.body2,
      eyeColor: eye, glowColor: o.angry || o.status ? eye : k.glow, accentColor: k.accent, status: o.angry ? eye : o.status, faceAlpha: o.faceAlpha
    });
  }

  root.__lumadockCharacter = {
    ready: () => ready,
    face,
    species,
    draw,
    colours,
    clothes,
    /** Fit character and hat into `height` px: { size, dy } — the drawing size (at most `size`) and how far below the middle to draw. */
    fit(height, size) {
      const e = LC.species.extent(species(), clothes()), fits = Math.min(size, (height * 82) / (e.top + e.bottom));
      return { size: fits, dy: ((e.top - e.bottom) / 2) * (fits / 82) };
    },
    /** S M L XL → { small, stage, buddy } (look.js). */
    size: () => LC.look.SIZE[prefs().charSize] || LC.look.SIZE.M,
    /** Expression tester / demos: show an effect for `ms`, then the normal sources take over again. */
    play(name, gesture = 'none', ms = 4000) {
      demo = { name: String(name || 'neutral'), gesture, until: nowMs() + Math.max(300, ms), seq: ++demoSeq };
    },
    stopDemo() { demo = null; },
    /** The coding agent asks for a face. "neutral": back to normal. */
    ask(name, gesture, ms) { asked = name === 'neutral' && !gesture ? null : { name: String(name), gesture: gesture || 'none', until: nowMs() + ms, seq: ++demoSeq }; },
    catalog: () => (ready ? LC.catalog() : null),
    /** For the character outside the island, which draws itself (desk-ui.js). */
    decide,
    /** What the face currently shows (for tests and the speech bubble). */
    showing: () => shownKey
  };
})(typeof window !== 'undefined' ? window : globalThis);
