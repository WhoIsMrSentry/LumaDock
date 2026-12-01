'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const {
  parseProcNetDev,
  parseWpctlVolume,
  parsePactlVolume,
  parseAmixerVolume,
  parsePactlSinks,
  parsePactlSinkInputs,
  parsePlayerctlLine,
  parseGdbusMpris,
  parseBrightnessSysfs,
  parseSsPorts,
  parsePsTopProcesses,
  parseUpowerDevices,
  parseDesktopEntry
} = require(path.join(ROOT, 'src/main/linux-helpers.cjs'));
const {
  guardStdioStreams,
  detectSessionEnv,
  buildAutostartDesktop,
  setAutostartEnabled,
  isAutostartEnabled,
  computeAlignedBounds
} = require(path.join(ROOT, 'src/main/linux-window.cjs'));

test('linux network, volume and brightness parsers handle Debian/Arch/Fedora outputs', () => {
  const net = parseProcNetDev([
    'Inter-|   Receive                                                |  Transmit',
    ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets',
    '    lo: 999999   100    0    0    0     0          0         0   999999   100',
    '  wlan0: 1500000 1200   0    0    0     0          0         0   420000   800',
    '  eth0:   500000  300   0    0    0     0          0         0    80000   120'
  ].join('\n'));
  assert.deepEqual(net, { rx: 2000000, tx: 500000 });

  assert.deepEqual(parseWpctlVolume('Volume: 0.64 [MUTED]'), { level: 64, muted: true });
  assert.deepEqual(parseWpctlVolume('Volume: 0.85'), { level: 85, muted: false });
  assert.deepEqual(parsePactlVolume('Volume: front-left: 47185 /  72% / -8.56 dB', 'Mute: no'), { level: 72, muted: false });
  assert.deepEqual(parseAmixerVolume('  Mono: Playback 45 [55%] [off]'), { level: 55, muted: true });
  assert.equal(parseBrightnessSysfs('120', '240'), 50);
});

test('linux PulseAudio/PipeWire mixer & MPRIS media parsers extract devices, streams and tracks', () => {
  const sinks = parsePactlSinks([
    'Sink #1',
    '  Name: alsa_output.pci-0000_00_1f.3.analog-stereo',
    '  Description: Built-in Audio Analog Stereo',
    'Sink #2',
    '  Name: bluez_output.AA_BB_CC.1',
    '  Description: WH-1000XM5 Bluetooth'
  ].join('\n'), 'bluez_output.AA_BB_CC.1');
  assert.equal(sinks.length, 2);
  assert.equal(sinks[0].active, false);
  assert.equal(sinks[1].active, true);
  assert.equal(sinks[1].name, 'WH-1000XM5 Bluetooth');

  const inputs = parsePactlSinkInputs([
    'Sink Input #42',
    '  Mute: no',
    '  Volume: front-left: 52428 /  80%',
    '  application.name = "Spotify"',
    '  application.process.binary = "/usr/bin/spotify"',
    '  application.process.id = "9123"'
  ].join('\n'));
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].pid, 9123);
  assert.equal(inputs[0].streamId, 42);
  assert.equal(inputs[0].volume, 80);

  const track = parsePlayerctlLine('Playing\u001fNightcall\u001fKavinsky\u001fspotify\u001f45000000\u001f258000000');
  assert.equal(track.active, true);
  assert.equal(track.is_playing, true);
  assert.equal(track.position, 45000);
  assert.equal(track.duration, 258000);

  const gTrack = parseGdbusMpris("(<'Paused'>,)", "(<{'xesam:title': <'Intro'>, 'xesam:artist': <['The xx']>, 'mpris:length': <int64 127000000>}>,)", 'org.mpris.MediaPlayer2.vlc');
  assert.equal(gTrack.is_playing, false);
  assert.equal(gTrack.title, 'Intro');
  assert.equal(gTrack.artist, 'The xx');
  assert.equal(gTrack.source, 'vlc');
});

test('linux ss ports, ps top processes, upower battery and .desktop parser behave accurately', () => {
  const ports = parseSsPorts([
    'LISTEN 0 511 127.0.0.1:5173 0.0.0.0:* users:(("vite",pid=3100,fd=19))',
    'LISTEN 0 511 *:22 0.0.0.0:* users:(("sshd",pid=900,fd=3))',
    'LISTEN 0 511 0.0.0.0:8080 0.0.0.0:* users:(("node",pid=3200,fd=21))'
  ].join('\n'), 99999, new Set([8080, 5173]));
  assert.equal(ports.length, 2);
  assert.equal(ports[0].port, 5173);
  assert.equal(ports[0].localOnly, true);
  assert.equal(ports[1].port, 8080);

  const procs = parsePsTopProcesses('  120 262144 12.5 /usr/bin/node\n  55 10240 0.2 /usr/bin/sh\n');
  assert.equal(procs[0].pid, 120);
  assert.equal(procs[0].memMb, 256);

  const devs = parseUpowerDevices([
    'Device: /org/freedesktop/UPower/devices/DisplayDevice',
    '  percentage: 80%',
    'Device: /org/freedesktop/UPower/devices/headset_dev_AA',
    '  model: MX Master 3',
    '  percentage: 45%'
  ].join('\n'));
  assert.deepEqual(devs, [{ name: 'MX Master 3', battery: 45 }]);

  const appEntry = parseDesktopEntry('[Desktop Entry]\nType=Application\nName=Firefox\nExec=/usr/bin/firefox %u\n', '/usr/share/applications/firefox.desktop');
  assert.equal(appEntry.name, 'Firefox');
  const hiddenEntry = parseDesktopEntry('[Desktop Entry]\nType=Application\nName=Hidden\nExec=foo\nNoDisplay=true\n');
  assert.equal(hiddenEntry, null);
});

test('linux window helpers handle autostart, EPIPE guard, session detection and aligned island bounds', () => {
  const fakeStream = new EventEmitter();
  guardStdioStreams([fakeStream]);
  assert.doesNotThrow(() => fakeStream.emit('error', Object.assign(new Error('broken'), { code: 'EPIPE' })));

  assert.equal(detectSessionEnv({ XDG_SESSION_TYPE: 'wayland', HYPRLAND_INSTANCE_SIGNATURE: 'abc' }).compositor, 'hyprland');
  assert.equal(detectSessionEnv({ XDG_SESSION_TYPE: 'x11', XDG_CURRENT_DESKTOP: 'GNOME' }).isWayland, false);

  const desktop = buildAutostartDesktop('/opt/LumaDock/lumadock', '/app', true, { APPIMAGE: '/home/u/My Apps/LumaDock.AppImage' });
  assert.match(desktop, /Exec="\/home\/u\/My Apps\/LumaDock\.AppImage"/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-xdg-'));
  try {
    const env = { XDG_CONFIG_HOME: tmp };
    assert.equal(isAutostartEnabled(env), false);
    setAutostartEnabled(true, { execPath: '/opt/LumaDock/lumadock', appPath: '.', isPackaged: true }, env);
    assert.equal(isAutostartEnabled(env), true);
    setAutostartEnabled(false, {}, env);
    assert.equal(isAutostartEnabled(env), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  assert.deepEqual(computeAlignedBounds({ x: 0, y: 0, width: 1920, height: 1080 }, 860, 320, { alignment: 'center', topOffset: 0 }), { x: 530, y: 0 });
  assert.deepEqual(computeAlignedBounds({ x: 0, y: 0, width: 1920, height: 1080 }, 860, 320, { alignment: 'left', topOffset: 24 }), { x: 16, y: 24 });
  assert.deepEqual(computeAlignedBounds({ x: 0, y: 0, width: 1920, height: 1080 }, 860, 320, { alignment: 'right', topOffset: 10 }), { x: 1044, y: 10 });
});

test('cross-distro Linux packaging covers Debian, Arch, Fedora and universal bundles cleanly with LF scripts', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const linuxTargets = (pkg.build.linux?.target || []).map(t => t.target);
  for (const reqTarget of ['AppImage', 'deb', 'rpm', 'pacman', 'tar.gz']) {
    assert.ok(linuxTargets.includes(reqTarget), `Expected package.json build.linux.target to include ${reqTarget}`);
  }
  assert.equal(pkg.build.linux.executableName, 'lumadock');
  assert.ok((pkg.build.deb?.depends || []).some(d => /libsecret-1-0/.test(d)));
  assert.ok((pkg.build.pacman?.depends || []).includes('gtk3'));

  for (const scriptRel of [
    'packaging/linux/after-install.sh',
    'packaging/linux/after-remove.sh',
    'packaging/aur/PKGBUILD.template',
    'scripts/linux/install-user.sh'
  ]) {
    const raw = fs.readFileSync(path.join(ROOT, scriptRel), 'utf8');
    assert.ok(!raw.includes('\r'), `${scriptRel} must use LF line endings for Linux`);
  }

  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8');
  assert.match(wf, /ubuntu-latest/);
  assert.match(wf, /build-linux:/);
  assert.match(wf, /rpm\s+libarchive-tools/);
  assert.match(wf, /needs:\s*\[\s*build-win,\s*build-mac,\s*build-linux\s*\]/);
});
