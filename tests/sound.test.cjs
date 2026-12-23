'use strict';
// Headphones that come off, the microphone of a Bluetooth headset, and the sleep timer: src/main/sound-guard.cjs, sleep-timer.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createSoundGuard, parseMicrophone } = require('../src/main/sound-guard.cjs');
const { createSleepTimer } = require('../src/main/sleep-timer.cjs');
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

test('headphones come off: what plays is stopped and it is said, but only when something played', async () => {
  let playing = 2, on = true; const told = [];
  const guard = createSoundGuard({ enabled: () => on, pauseAll: async () => { const n = playing; playing = 0; return n; }, tell: x => told.push(x.what) });
  await guard.headphonesGone(); assert.deepEqual(told, ['paused']);
  await guard.headphonesGone(); assert.deepEqual(told, ['paused'], 'nothing played');
  on = false; playing = 1; await guard.headphonesGone(); assert.equal(playing, 1, 'switched off in the settings');
});

test('a call over a Bluetooth headset: the other microphone is suggested once, not for a short word', async () => {
  const told = [], used = [], jobs = new Map(); let id = 0;
  const guard = createSoundGuard({ enabled: () => true, pauseAll: async () => 0, useMicrophone: async x => used.push(x), tell: x => told.push(x), later: fn => { jobs.set(++id, fn); return id; }, drop: x => jobs.delete(x) });
  const pass = () => { const all = [...jobs.values()]; jobs.clear(); all.forEach(fn => fn()); };
  const headset = parseMicrophone('1|{a}|Headset|{b}|Microphone Array');
  guard.microphone(headset); pass(); assert.equal(told.length, 0, 'no call');
  guard.call(true); guard.call(false); pass(); assert.equal(told.length, 0, 'only a word');
  guard.call(true); pass(); assert.deepEqual(told, [{ what: 'mic' }]);
  guard.call(false); guard.call(true); pass(); assert.equal(told.length, 1, 'once for each headset');
  assert.deepEqual(await guard.useOther(), { name: 'Microphone Array' }); assert.deepEqual(used, ['{b}']);
  const wired = parseMicrophone('0|{b}|Microphone Array||'); assert.equal(wired.other, null);
  guard.microphone(wired); pass(); assert.equal(told.length, 1); assert.equal(await guard.useOther(), null);
});

test('Windows: which change means "taken off", asked of the real watcher', { skip: process.platform !== 'win32' }, () => {
  const script = `$src = [IO.File]::ReadAllText($env:WATCHER); $a = $src.IndexOf("Add-Type -TypeDefinition @'"); $b = $src.IndexOf("'@", $a + 30)
Invoke-Expression $src.Substring($a, $b - $a + 2)
$A = [LumaDock.Audio]; $t = [LumaDock.Audio].GetNestedType('Device', 'NonPublic'); $flags = [Reflection.BindingFlags]'NonPublic,Static'
$gone = [Activator]::CreateInstance($t, $true); $t.GetField('Id').SetValue($gone, '{0.0.0.00000000}.{00000000-0000-0000-0000-000000000001}'); $t.GetField('Form').SetValue($gone, [uint32]3)
[void]$A::HeadphonesGone(); $now = $A.GetField('lastOut', $flags).GetValue($null)
$real = if ($now) { $A.GetField('lastOut', $flags).SetValue($null, $gone); @($A::HeadphonesGone(), $A::HeadphonesGone(), $A::IsPersonal($t.GetField('Form').GetValue($now), $t.GetField('Bus').GetValue($now))) } else { $null }
ConvertTo-Json -Compress @{
  personal = @($A::IsPersonal(3, 'INTELAUDIO'), $A::IsPersonal(5, 'USB'), $A::IsPersonal(1, 'BTHENUM'), $A::IsPersonal(1, 'INTELAUDIO'), $A::IsPersonal(9, 'HDAUDIO'), $A::IsPersonal(1, $null))
  off = @($A::CameOff($true, $false, $false, $false), $A::CameOff($true, $false, $true, $true)); stay = @($A::CameOff($true, $false, $false, $true), $A::CameOff($true, $true, $false, $false), $A::CameOff($false, $false, $false, $false))
  real = $real }`;
  const out = JSON.parse(execFileSync(POWERSHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { encoding: 'utf8', env: { ...process.env, WATCHER: path.join(__dirname, '..', 'src', 'native', 'volume-watch.ps1') }, stdio: ['ignore', 'pipe', 'ignore'] }));
  assert.deepEqual(out.personal, [true, true, true, false, false, false]);
  assert.deepEqual(out.off, [true, true], 'it vanished, or the same socket became the speakers');
  assert.deepEqual(out.stay, [false, false, false], 'you chose the speakers yourself; another pair of headphones; from speakers to speakers');
  if (out.real) assert.deepEqual(out.real.slice(0, 2), [!out.real[2], false], 'headphones that are not there any more, now the real output of this computer: once');
});

test('Windows: the sleep helper knows how this computer sleeps (it is only asked)', { skip: process.platform !== 'win32' }, () => {
  const out = execFileSync(POWERSHELL, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, '..', 'src', 'native', 'sleep-now.ps1'), '-Check'], { encoding: 'utf8' });
  assert.match(out.trim(), /^(modern|classic|none)$/);
});

// A sleep timer with its own clock, volume and player
function bed(saved = {}) {
  const b = { now: 0, level: 80, file: saved, playing: null, paused: 0, slept: 0, noisy: 0, told: [], sets: [] };
  let job = null;
  b.timer = createSleepTimer({
    media: () => (b.playing ? { ...b.playing } : null), volume: { level: () => b.level, set: v => { b.level = v; b.sets.push(v); } },
    pauseAll: async () => { b.paused++; return 1; }, sounding: async () => b.noisy-- > 0, sleep: async () => { b.slept++; }, tell: s => b.told.push(s),
    readJson: () => b.file, writeJson: (_f, v) => { b.file = JSON.parse(JSON.stringify(v)); }, clock: () => b.now, repeat: fn => { job = fn; return 1; }, stopRepeat: () => { job = null; }, wait: async () => {}
  });
  b.run = async seconds => { for (let i = 0; i < seconds; i++) { b.now += 1000; if (b.playing?.playing) b.playing.left = Math.max(0, b.playing.left - 1000); job?.(); } for (let i = 0; i < 80; i++) await null; };
  return b;
}
const film = (title, minutes, left = minutes) => ({ title, playing: true, length: minutes * 60000, left: left * 60000 });

test('after half an hour: the sound goes slowly, everything stops, the volume is put back, the computer sleeps', async () => {
  const b = bed(); b.timer.start(30);
  await b.run(28 * 60); assert.equal(b.level, 80, 'nothing happens until the last minute'); assert.equal(b.timer.state().left, 2 * 60000);
  await b.run(90); assert.ok(b.level > 30 && b.level < 50, `half way down: ${b.level}`); assert.equal(b.timer.state().fading, true); assert.equal(b.file.was, 80, 'written down');
  const steps = b.sets.map((v, i, a) => (a[i - 1] ?? 80) - v); assert.ok(Math.max(...steps) <= 3, 'no jumps');
  await b.run(31); assert.deepEqual([b.paused, b.slept, b.level, b.file.was], [1, 1, 80, undefined]);
  assert.equal(b.told.at(-1).on, false); assert.ok(b.told.some(s => s.done));
});

test('"only stop" does not put the computer to sleep, and that choice is kept', async () => {
  const b = bed(); b.timer.setSleep(false); b.timer.start(1); await b.run(61);
  assert.deepEqual([b.paused, b.slept, b.level], [1, 0, 80]); assert.equal(b.file.sleep, false);
  assert.equal(bed(b.file).timer.state().sleep, false);
});

test('ten more minutes and "stop" bring the sound back at once; turning it up means you are awake', async () => {
  const b = bed(); b.timer.start(5); await b.run(4 * 60 + 40); assert.ok(b.level < 40);
  b.timer.more(10); assert.equal(b.level, 80); assert.equal(b.timer.state().left, 620000); await b.run(5); assert.equal(b.timer.state().fading, false);
  await b.run(9 * 60 + 40); assert.ok(b.level < 60); b.timer.stop(); assert.deepEqual([b.level, b.timer.state().on], [80, false]);
  await b.run(700); assert.equal(b.paused, 0);
  b.timer.start(1); await b.run(40); b.level = 60; await b.run(1); assert.equal(b.level, 60, 'your level stays'); assert.ok(b.told.some(s => s.woke)); assert.ok(b.timer.state().left > 9 * 60000);
});

test('when the video ends: the next one does not begin, a pause waits, an advertisement does not count', async () => {
  const b = bed(); assert.equal(b.timer.startEnd(), null, 'nothing plays');
  b.playing = { title: 'Live', playing: true, length: 0, left: 0 }; assert.equal(b.timer.startEnd(), null, 'no end');
  b.playing = film('Film', 20, 10); assert.equal(b.timer.startEnd().title, 'Film');
  await b.run(60); b.playing.playing = false; await b.run(3600); assert.equal(b.paused, 0, 'paused for an hour'); b.playing.playing = true;
  const film1 = b.playing; b.playing = { title: 'Film', playing: true, length: 15000, left: 15000 }; await b.run(15); assert.equal(b.paused, 0, 'an advertisement'); b.playing = film1;
  await b.run(8 * 60 + 50); assert.ok(b.level < 60 && b.paused === 0, 'the last seconds');
  b.playing = film('The next one', 30); await b.run(1); assert.deepEqual([b.paused, b.slept, b.level], [1, 1, 80]);
});

test('another video chosen in the middle is waited for; a closed player ends the timer', async () => {
  const b = bed(); b.playing = film('One', 20); b.timer.startEnd(); await b.run(30);
  b.playing = film('Two', 5); await b.run(30); assert.equal(b.timer.state().title, 'Two'); assert.equal(b.paused, 0);
  b.playing = null; await b.run(30); assert.equal(b.timer.state().on, true, 'only the page changes'); await b.run(40);
  assert.deepEqual([b.timer.state().on, b.paused, b.slept], [false, 0, 0]); assert.ok(b.told.at(-1).lost);
});

test('an advertisement before the video, and the same video again from the start', async () => {
  const b = bed(); b.playing = { title: 'Film', playing: true, length: 15000, left: 6000 }; b.timer.startEnd(); await b.run(7); assert.equal(b.paused, 0);
  b.playing = film('Film', 3); await b.run(5); assert.equal(b.level, 80, 'the sound is back'); await b.run(170); assert.equal(b.paused, 0);
  b.playing = film('Film', 3); await b.run(2); assert.equal(b.paused, 1, 'it plays in a circle');
});

test('what cannot be stopped stays quiet; after a crash the volume comes back at the next start', async () => {
  const b = bed(); b.noisy = 99; b.timer.start(1); await b.run(61); assert.equal(b.slept, 1); assert.ok(b.level < 5); assert.equal(b.file.was, 80);
  const next = bed(b.file); next.level = 2; for (let i = 0; i < 20; i++) await null; assert.equal(next.level, 80); assert.equal(next.file.was, undefined);
});
