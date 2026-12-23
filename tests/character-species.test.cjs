'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHAR_DIR = path.join(__dirname, '..', 'src', 'ui', 'character');
const LC = require(path.join(CHAR_DIR, 'core.js'));
require(path.join(CHAR_DIR, 'engine.js'));
const accessories = require(path.join(CHAR_DIR, 'accessories.js'));
const species = require(path.join(CHAR_DIR, 'species.js'));
const hookMap = require(path.join(CHAR_DIR, 'hook-map.js'));
const { execFileSync } = require('node:child_process');
if (!process.env.LUMADOCK_HOOK_PORT) {
  const p = execFileSync(process.execPath, ['-e', "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close();});"], { encoding: 'utf8' }).trim();
  process.env.LUMADOCK_HOOK_PORT = /^\d+$/.test(p) ? p : '52911';
}
const { createHub } = require(path.join(__dirname, '..', 'src', 'main', 'claude-code-hooks.cjs'));

// Load all 110 effects into LC registry so catalog() and play() checks work against the real set.
for (const type of LC.TYPES) {
  for (const name of LC.ORDER[type]) {
    require(path.join(CHAR_DIR, 'effects', type, `${name}.js`));
  }
}

function assertNoNaN(calls, label) {
  for (const entry of calls) {
    for (const arg of entry.slice(1)) {
      if (typeof arg === 'number') {
        assert.ok(Number.isFinite(arg), `${label}: non-finite draw arg in ${entry[0]}: ${arg}`);
      }
    }
  }
}

test('all 6 species draw cleanly across Rest, Compact, Expanded and Buddy sizes', () => {
  assert.deepEqual([...species.SPECIES_LIST], ['robo', 'owl', 'cat', 'fox', 'penguin', 'slime']);
  const face = LC.createFace({ random: LC.mulberry32(7) });
  face.update(0);
  face.setMood('happy');
  face.update(0.5);

  for (const sp of species.SPECIES_LIST) {
    for (const size of [24, 32, 140, 160]) {
      const log = [];
      const cv = LC.createRecordingCanvas(240, 240, log);
      const ctx = cv.getContext('2d');
      species.drawCharacter(ctx, {
        species: sp,
        face,
        nowSec: 4.5,
        x: 120,
        y: 120,
        size,
        accessories: { head: 'crown', face: 'glasses', neck: 'scarf', hand: 'mug', back: 'cape', aura: 'sparkle' },
      });
      assert.ok(log.length > 10, `${sp} at size ${size} emitted draw calls`);
      assertNoNaN(log, `${sp}@${size}`);
    }
  }
});

test('all 6 accessory slots and every accessory item render without errors or NaNs', () => {
  const expectedSlots = ['head', 'face', 'neck', 'hand', 'back', 'aura'];
  assert.deepEqual(Object.keys(accessories.SLOTS), expectedSlots);

  for (const slot of expectedSlots) {
    for (const item of accessories.SLOTS[slot]) {
      const log = [];
      const cv = LC.createRecordingCanvas(160, 160, log);
      const ctx = cv.getContext('2d');
      accessories.drawLayer(ctx, slot, item, { nowSec: 1.25, glow: true });
      if (item === 'none') {
        assert.equal(log.length, 0, 'none item should draw nothing');
      } else {
        assert.ok(log.length > 0, `${slot}/${item} should emit draw calls`);
        assertNoNaN(log, `${slot}/${item}`);
      }
    }
  }
});

test('hook-map maps all AI lifecycle and tool events to valid catalog effects', () => {
  const cat = LC.catalog();
  const all = new Set([...cat.moods, ...cat.gestures, ...cat.reactions, ...cat.actions, ...cat.vibes, ...cat.widgets]);
  const sampleEvents = [
    { hook_event_name: 'SessionStart' },
    { hook_event_name: 'UserPromptSubmit' },
    { hook_event_name: 'PreToolUse', tool_name: 'Edit' },
    { hook_event_name: 'PreToolUse', tool_name: 'Write' },
    { hook_event_name: 'PreToolUse', tool_name: 'Bash' },
    { hook_event_name: 'PreToolUse', tool_name: 'PowerShell' },
    { hook_event_name: 'PreToolUse', tool_name: 'Read' },
    { hook_event_name: 'PreToolUse', tool_name: 'Grep' },
    { hook_event_name: 'PreToolUse', tool_name: 'Glob' },
    { hook_event_name: 'PreToolUse', tool_name: 'WebFetch' },
    { hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion' },
    { hook_event_name: 'PreToolUse', tool_name: 'Agent' },
    { hook_event_name: 'BeforeTool', tool_name: 'read_file' },
    { hook_event_name: 'PermissionRequest', tool_name: 'Bash' },
    { hook_event_name: 'PermissionDenied' },
    { hook_event_name: 'PostToolUseFailure', tool_name: 'Bash' },
    { hook_event_name: 'StopFailure', error_type: 'rate_limit' },
    { hook_event_name: 'Stop', last_assistant_message: 'Done.' },
    { hook_event_name: 'SubagentStart' },
    { hook_event_name: 'SubagentStop' },
    { hook_event_name: 'PreCompact' },
    { hook_event_name: 'PostCompact' },
  ];

  for (const ev of sampleEvents) {
    const res = hookMap.mapHookEvent(ev);
    assert.ok(res, `expected mapping for ${ev.hook_event_name}/${ev.tool_name || ''}`);
    if (res.play) assert.ok(all.has(res.play), `unknown play effect: ${res.play}`);
    if (res.mood) assert.ok(cat.moods.includes(res.mood), `unknown mood: ${res.mood}`);
    if (res.gesture) assert.ok(cat.gestures.includes(res.gesture) || cat.reactions.includes(res.gesture), `unknown gesture: ${res.gesture}`);
  }
});

test('claude-code-hooks emits characterFx and tracks subagentCount across agent events', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-charhooks-'));
  const hub = createHub({
    userData: dir,
    settingsFile: path.join(dir, 'claude', 'settings.json'),
    geminiHome: path.join(dir, 'gemini'),
  });
  try {
    hub.install();
    hub.installGemini();
    hub.start();
    const deadline = Date.now() + 3000;
    while (!hub.view().connected && Date.now() < deadline) await new Promise((r) => setTimeout(r, 15));

    hub.apply({ session_id: 'c1', hook_event_name: 'SessionStart' });
    assert.equal(hub.view().characterFx.play, 'boot_draw');

    hub.apply({ session_id: 'c1', hook_event_name: 'PreToolUse', tool_name: 'Edit' });
    assert.equal(hub.view().characterFx.play, 'editing');

    hub.apply({ session_id: 'c1', hook_event_name: 'SubagentStart' });
    hub.apply({ session_id: 'c1', hook_event_name: 'SubagentStart' });
    assert.equal(hub.view().characterFx.play, 'processing');
    assert.equal(hub.view().subagentCount, 2);

    hub.apply({ session_id: 'c1', hook_event_name: 'SubagentStop' });
    assert.equal(hub.view().characterFx.mood, 'lovely');
    assert.equal(hub.view().subagentCount, 1);

    hub.apply({ session_id: 'c1', hook_event_name: 'PreCompact' });
    assert.equal(hub.view().characterFx.play, 'zen');

    hub.apply({ session_id: 'c1', hook_event_name: 'BeforeTool', tool_name: 'read_file' }, null, 'gemini');
    assert.equal(hub.view('gemini').characterFx.play, 'scanning');
  } finally {
    hub.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Surface pool recycles temporary canvases across frames without breaking persistent or memo surfaces', () => {
  LC.setSurfacePoolEnabled(true);
  LC.clearSurfacePool();
  try {
    LC.beginFrame({ scale: 4 });
    const a1 = LC.newImage('1', [128, 64], 0);
    const persist = new LC.Surface(128, 64, { scale: 4, persistent: true });
    const cachedFn = LC.memo(() => LC.newImage('1', [128, 64], 0), 4);
    const cached = cachedFn();
    assert.equal(LC.getSurfacePoolStats().misses, 1);

    LC.beginFrame({ scale: 4 });
    const a2 = LC.newImage('1', [128, 64], 0);
    const stats = LC.getSurfacePoolStats();
    assert.ok(stats.hits >= 1, 'Expected frame 2 temporary surface to reuse pooled canvas');
    assert.strictEqual(a2.canvas, a1.canvas);
    assert.notStrictEqual(persist.canvas, a2.canvas);
    assert.notStrictEqual(cached.canvas, a2.canvas);
    assert.strictEqual(cachedFn(), cached);
  } finally {
    LC.setSurfacePoolEnabled(false);
    LC.clearSurfacePool();
  }
});
