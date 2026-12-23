'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const {
  computeNotchLayout,
  computeMenuClearance,
  parseNowPlaying,
  parseMacVolumeOutput,
  parseSystemProfilerBluetooth,
  parsePsParentTree
} = require(path.join(ROOT, 'src/main/darwin-helpers.cjs'));

test('computeNotchLayout adapts cleanly to notched MacBooks, clamping, offsets and other OSes', () => {
  // Real MacBook Pro 14"/16" where unconstrained panel sits flush at y = 0 around physical notch
  const wrapped = computeNotchLayout({
    platform: 'darwin',
    displayBounds: { x: 0, y: 0, width: 1512, height: 982 },
    workArea: { x: 0, y: 38, width: 1512, height: 944 },
    nativeMetrics: { ok: true, hasNotch: true, notchWidth: 202, notchHeight: 37, menuBarHeight: 38 },
    windowY: 0,
    prefs: { alignment: 'center', topOffset: 0 }
  });
  assert.deepEqual(wrapped, {
    hasNotch: true,
    notchWidth: 202,
    notchHeight: 37,
    menuBarHeight: 38,
    attached: true,
    wrapNotch: true,
    insetTop: 37,
    clampedOffset: 0
  });

  // Fallback self-healing if AppKit clamped windowY down to workArea.y
  const clamped = computeNotchLayout({
    platform: 'darwin',
    displayBounds: { x: 0, y: 0, width: 1512, height: 982 },
    workArea: { x: 0, y: 38, width: 1512, height: 944 },
    nativeMetrics: { ok: true, hasNotch: true, notchWidth: 202, notchHeight: 37, menuBarHeight: 38 },
    windowY: 38,
    prefs: { alignment: 'center', topOffset: 0 }
  });
  assert.equal(clamped.insetTop, 0);
  assert.equal(clamped.clampedOffset, 38);

  // Explicit left/right alignment or topOffset detaches cleanly from notch
  const offsetCase = computeNotchLayout({
    platform: 'darwin',
    displayBounds: { x: 0, y: 0, width: 1512, height: 982 },
    workArea: { x: 0, y: 38, width: 1512, height: 944 },
    windowY: 28,
    prefs: { alignment: 'right', topOffset: 28 }
  });
  assert.equal(offsetCase.hasNotch, true);
  assert.equal(offsetCase.wrapNotch, false);
  assert.equal(offsetCase.insetTop, 0);

  // Non-notched Mac / Windows / Linux stay untouched
  const nonNotchedMac = computeNotchLayout({
    platform: 'darwin',
    displayBounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 25, width: 1920, height: 1055 },
    windowY: 0,
    prefs: { alignment: 'center', topOffset: 0 }
  });
  assert.equal(nonNotchedMac.hasNotch, false);
  assert.equal(nonNotchedMac.insetTop, 0);

  const winCase = computeNotchLayout({ platform: 'win32', windowY: 0 });
  assert.equal(winCase.wrapNotch, false);
  assert.equal(winCase.insetTop, 0);

  // Menu-bar clearance clamping keeps Right Wing clear of macOS Clock/Wi-Fi/Status icons
  const crowded = computeMenuClearance({ ok: true, hasNotch: true, availLeftWidth: 420, availRightWidth: 132 }, 196, 92);
  assert.equal(crowded.availRight, 132);
  assert.equal(crowded.maxWing, 126);
  const spacious = computeMenuClearance({ ok: true, hasNotch: true, availLeftWidth: 500, availRightWidth: 500 }, 196, 92);
  assert.equal(spacious.maxWing, 196);
});

test('darwin media, volume, Bluetooth battery and process tree parsers handle macOS outputs', () => {
  const line = JSON.stringify({ active: true, title: 'Midnight City', artist: 'M83', album: 'Hurry Up', rate: 1, position: 42.5, duration: 243, id: 'com.spotify.client', name: 'Spotify' });
  assert.deepEqual(parseNowPlaying(line), { active: true, is_playing: true, title: 'Midnight City', artist: 'M83', album: 'Hurry Up', position: 42500, duration: 243000, rate: 1, app: 'Spotify', source: 'com.spotify.client' });
  const paused = parseNowPlaying('{"active":true,"title":"Time","rate":0,"position":15.2,"duration":275.4,"id":"com.apple.Music","name":"Müzik"}');
  assert.deepEqual([paused.is_playing, paused.duration, paused.app, paused.source], [false, 275400, 'Müzik', 'com.apple.Music']);
  assert.deepEqual(parseNowPlaying('{"active":false}'), { active: false, is_playing: false }); assert.deepEqual(parseNowPlaying('{"unsupported":true}'), { unsupported: true });
  assert.equal(parseNowPlaying('half a li'), null);

  assert.deepEqual(parseMacVolumeOutput('output volume:68, input volume:75, alert volume:100, output muted:false'), {
    level: 68,
    muted: false,
    inputLevel: 75
  });
  assert.equal(parseMacVolumeOutput('output volume:0, output muted:true').muted, true);

  const bt = parseSystemProfilerBluetooth(JSON.stringify({
    SPBluetoothDataType: [{
      device_connected: [
        { "AirPods Pro": { device_batteryLevelLeft: "85%", device_batteryLevelMain: "90%" } },
        { "MX Master 3S": { device_batteryLevelMain: "45%" } }
      ]
    }]
  }));
  assert.deepEqual(bt, [
    { name: 'AirPods Pro', battery: 90 },
    { name: 'MX Master 3S', battery: 45 }
  ]);

  const psOut = [
    '  1     0 /sbin/launchd',
    '420     1 /Applications/iTerm.app/Contents/MacOS/iTerm2',
    '512   420 -zsh',
    '810   512 node /Users/dev/.claude/reply.cjs'
  ].join('\n');
  assert.equal(parsePsParentTree(psOut, 810), 420);
});

test('macOS packaging, native build scripts, cross-platform hooks and notch renderer remain valid', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.build.mac.extendInfo.LSUIElement, true);
  assert.ok(pkg.build.mac.extendInfo.NSScreenCaptureUsageDescription);
  assert.ok(pkg.build.mac.extendInfo.NSAppleEventsUsageDescription);
  assert.ok(pkg.build.asarUnpack.includes('**/*.node'));

  const buildScript = fs.readFileSync(path.join(ROOT, 'scripts/mac/build-native.sh'), 'utf8');
  assert.ok(!buildScript.includes('\r'), 'scripts/mac/build-native.sh must use LF line endings');
  assert.match(buildScript, /darwin-window\.node/);
  assert.match(buildScript, /lumadock-mac-helper/);

  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8');
  assert.match(wf, /npm run build:mac-native/);

  const hooksSrc = fs.readFileSync(path.join(ROOT, 'src/main/claude-code-hooks.cjs'), 'utf8');
  assert.ok(/process\.platform === 'win32' \? 'curl\.exe' : 'curl'/.test(hooksSrc), 'CLI hooks must use curl on macOS/Linux');

  const darwinObjc = fs.readFileSync(path.join(ROOT, 'src/native/darwin-window.m'), 'utf8');
  assert.match(darwinObjc, /setHitRegions/);
  assert.match(darwinObjc, /triggerHaptic/);
  const darwinSwift = fs.readFileSync(path.join(ROOT, 'src/native/darwin-helper.swift'), 'utf8');
  assert.match(darwinSwift, /availRightWidth/);
  assert.match(darwinSwift, /media-nowplaying/);
  assert.match(darwinSwift, /media-command/);

  const mascotHtml = fs.readFileSync(path.join(ROOT, 'mascot.html'), 'utf8');
  assert.match(mascotHtml, /window\.__lumadockNotch\s*=/);
  assert.match(mascotHtml, /window\.__lumadockNotchZones\s*=/);
  assert.match(mascotHtml, /window\.__lumadockOverIsland\s*=/);
  const scripts = [...mascotHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).filter(Boolean);
  for (let i = 0; i < scripts.length; i++) {
    new vm.Script(scripts[i], { filename: `mascot.html#inline-${i}` });
  }
  for (const rel of ['src/ui/icons-ui.js', 'src/ui/ai-monitor-ui.js', 'src/ui/pages-ui.js', 'src/ui/extras-ui.js', 'src/ui/lumadock-fun.js']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    new vm.Script(src, { filename: rel });
  }

  // Verify inside-notch geometry & zero vertical protrusion in rest/compact split-wing mode
  const inline = scripts.join('\n');
  const notchBlock = inline.slice(inline.indexOf('let macNotchLayout'), inline.indexOf('function stepSpring'));
  const rectStart = inline.indexOf('function contentRect()');
  const rectEnd = inline.indexOf('// ========================', rectStart + 30);
  const rectBlock = inline.slice(rectStart, rectEnd);

  let notchPushCb = null;
  const sandbox = {
    innerWidth: 800,
    islandBounds: { x: 102, y: 0, width: 596, height: 34 },
    inside: (px, py, b) => Boolean(b && px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height),
    mode: 'compact',
    UI: {
      REST_W: 136, COMPACT_W: 560, COMPACT_H: 44, BAR_H: 40, EXPANDED_W: 760,
      COMPACT_RADIUS: 20, EXPANDED_RADIUS: 30,
      HOME_H: 200, SPOTIFY_H: 196, APPS_H: 300, SETTINGS_H: 300, PROJECT_H: 300, PROMPT_H: 200
    },
    currentView: 'home',
    performance: { now: () => 1000 },
    window: {
      __lumadockPrefs: () => ({ alignment: 'center', topOffset: 0, notchSim: false, miniHud: false, menuBarFit: true }),
      lumadock: {
        getNotchInfo: () => Promise.resolve(null),
        onNotchInfo: fn => { notchPushCb = fn; }
      }
    }
  };
  vm.runInNewContext(`${notchBlock}\n${rectBlock}`, sandbox);

  assert.equal(sandbox.window.__lumadockNotch().active, false);
  // Real 14"/16" MacBook Pro notch metrics (202x37) with crowded right menu bar icons (availRight 130)
  notchPushCb({ wrapNotch: true, notchWidth: 202, notchHeight: 37, insetTop: 37, hasNotch: true, availLeft: 400, availRight: 130, menuBarFit: true });
  assert.equal(sandbox.window.__lumadockNotch().active, true);
  assert.equal(sandbox.window.__lumadockNotch().headerExtra, 1);
  assert.equal(sandbox.modeTarget('rest').height, 37, 'real Mac rest mode sits strictly inside notch height');
  const clampedCompact = sandbox.modeTarget('compact');
  assert.equal(clampedCompact.height, 37, 'real Mac compact split-wing stays inside 37px notch');
  assert.equal(clampedCompact.width, 202 + 2 * 124, 'compact wings clamp cleanly to availRight - 6');
  assert.equal(sandbox.contentRect().y, 47, 'expanded content begins immediately below 37px notch header wings');

  // Enable notchSim on non-notched OS to simulate 204x34 MacBook notch
  notchPushCb({ wrapNotch: false, hasNotch: false, insetTop: 0 });
  sandbox.window.__lumadockPrefs = () => ({ alignment: 'center', topOffset: 0, notchSim: true, miniHud: false, menuBarFit: true });
  const nzSim = sandbox.window.__lumadockNotchZones();
  assert.equal(nzSim.active, true);
  assert.equal(nzSim.height, 34);
  assert.equal(nzSim.headerExtra, 0);
  assert.equal(nzSim.notchLeft, 298);
  assert.equal(nzSim.notchRight, 502);
  assert.ok(nzSim.leftWingW > 180 && nzSim.rightWingW > 180);

  // Dead hardware center notch excludes hover/click in rest/compact, while Left & Right Wings accept it
  sandbox.mode = 'compact';
  sandbox.islandBounds = { x: 102, y: 0, width: 596, height: 34 };
  assert.equal(sandbox.window.__lumadockOverIsland(150, 17), true, 'Left Wing responds to cursor');
  assert.equal(sandbox.window.__lumadockOverIsland(650, 17), true, 'Right Wing responds to cursor');
  assert.equal(sandbox.window.__lumadockOverIsland(400, 17), false, 'Center camera glass ignores hover/click in compact mode');
  sandbox.mode = 'expanded';
  sandbox.islandBounds = { x: 20, y: 0, width: 760, height: 200 };
  assert.equal(sandbox.window.__lumadockOverIsland(400, 100), true, 'Expanded drawer handles cursor anywhere inside bounds');

  const restSim = sandbox.modeTarget('rest');
  assert.equal(restSim.height, 34, 'rest mode must sit strictly inside notch height with 0px hang below');
  const compactSim = sandbox.modeTarget('compact');
  assert.equal(compactSim.height, 34, 'compact split-wing mode must stay inside notch height (34px), not 78px');
  assert.ok(compactSim.width > nzSim.width + 200, 'compact mode expands horizontally into left/right notch wings');

  const expRect = sandbox.contentRect();
  assert.equal(expRect.y, 46, 'expanded content starts cleanly below header wings without blank notch forehead');
});
