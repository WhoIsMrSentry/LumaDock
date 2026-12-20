'use strict';
// The character on the island: one esplink face (engine.js) shown in Robo's visor or on the chosen species.
//
// What the face shows is decided every frame from these sources, strongest first:
//   1. a demo (Character Studio's expression tester / "play all")      — expires after its time
//   2. a feeling from an interaction (tap, file drag, cheer…)          — lumadock-fun's timed feel()
//   3. the coding agent (Claude Code / Codex / Gemini / Cursor hooks)  — loops while it works, moods for a few s
//   4. the focus timer / music / sleep                                 — while they last
//   5. neutral
// Nothing is "set and forgotten": when a source ends, the next one takes over on the next frame.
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
  let agent = { fx: null, seq: -1, at: 0 };
  let shownKey = '';

  const nowMs = () => performance.now();
  const prefs = () => root.__lumadockPrefs?.() || {};

  function apply(fx) {
    if (!fx) return;
    if (fx.play) { face.play(fx.play, fx.gesture || 'none'); return; }
    face.clear();
    if (fx.mood) face.setMood(fx.mood);
    if (fx.gesture) face.playGesture(fx.gesture);
  }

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

  /** Decide what the face should show now, and switch only when that changes. */
  function sync() {
    if (!ready) return;
    const t = nowMs();
    let want = null;
    if (demo && t < demo.until) want = { key: 'D:' + demo.seq, fx: { play: demo.name, gesture: demo.gesture } };
    else demo = null;
    if (!want) {
      const f = root.__lumadockFeeling?.();
      const m = f && FEELINGS[f];
      if (m) want = { key: 'F:' + f, fx: m };
    }
    if (!want) want = agentWanted(t);
    if (!want && root.__lumadockFocus?.active?.() && prefs().faces !== false) want = { key: 'focus', fx: { mood: 'focused' } };
    if (!want && root.__lumadockSleeping?.()) want = { key: 'sleep', fx: { play: 'snore' } };
    if (!want && typeof spotifyState !== 'undefined' && spotifyState?.is_playing && prefs().dance !== false) {
      want = { key: 'music', fx: { play: 'listening' } };
    }
    if (!want) want = { key: 'idle', fx: { mood: 'neutral' } };
    if (want.key !== shownKey) { shownKey = want.key; apply(want.fx); }
  }

  let updatedAt = -1;
  function tick() {
    const t = nowMs();
    if (t === updatedAt) return;          // several drawings in one frame share one update
    updatedAt = t;
    sync();
    face.update(t / 1000);
  }

  const species = () => {
    const id = String(prefs().species || 'robo');
    return LC.species?.SPECIES_META?.[id] ? id : 'robo';
  };

  /** Robo's visor: draw the face into it. Returns false until the engine is ready (old eyes are drawn then). */
  function drawFace(ctx, o) {
    if (!ready) return false;
    tick();
    ctx.save();
    if (o.clip) { ctx.beginPath(); ctx.roundRect(...o.clip); ctx.clip(); }
    ctx.globalAlpha *= o.alpha ?? 1;
    face.draw(ctx, { x: o.x, y: o.y, width: o.width, height: o.height,
      palette: { eye: o.eye, glow: o.eye, accent: o.accent || '#ff9a1f', background: 'transparent' } });
    ctx.restore();
    return true;
  }

  /** Another species than Robo: draw body + face + its accessories. Returns false for Robo (the island draws him). */
  function drawSpecies(ctx, o) {
    const id = species();
    if (!ready || id === 'robo' || !LC.species?.drawCharacter) return false;
    tick();
    const p = prefs();
    LC.species.drawCharacter(ctx, {
      species: id, size: o.size || 82, x: 0, y: 0, nowSec: nowMs() / 1000, face,
      accessories: p.accessories || {}, eyeColor: o.eye, glowColor: o.eye,
      bodyColor: p.speciesColor || undefined
    });
    return true;
  }

  root.__lumadockCharacter = {
    ready: () => ready,
    face,
    species,
    drawFace,
    drawSpecies,
    /** Expression tester / demos: show an effect for `ms`, then the normal sources take over again. */
    play(name, gesture = 'none', ms = 4000) {
      demo = { name: String(name || 'neutral'), gesture, until: nowMs() + Math.max(300, ms), seq: ++demoSeq };
    },
    stopDemo() { demo = null; },
    catalog: () => (ready ? LC.catalog() : null),
    speciesList: () => LC.species?.SPECIES_LIST || ['robo'],
    accessorySlots: () => LC.accessories?.SLOTS || null,
    /** What the face currently shows (for tests and the speech bubble). */
    showing: () => shownKey
  };
})(typeof window !== 'undefined' ? window : globalThis);
