#!/usr/bin/env node
'use strict';
// Puts exactly one Codex binary (the one ChatGPT runs on) into node_modules before electron-builder packs it.
//
//   node scripts/ci/prepare-codex-runtime.cjs <platform> <arch>      e.g. linux arm64, darwin x64, win32 x64
//
// `npm ci` installs only the @openai/codex-<platform>-<arch> package that matches the BUILD machine's CPU.
// When a build targets another CPU (arm64 Linux packages on an x64 runner, Intel macOS on an Apple Silicon
// runner) that installer would otherwise ship without a usable Codex and ChatGPT could never connect.
// This script downloads the matching package (checked against the integrity in package-lock.json) and
// removes the other platform packages: each one is ~400 MB, so an installer must carry only its own.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const SCOPE_DIR = path.join(ROOT, 'node_modules', '@openai');

const TARGETS = {
  'win32-x64': 'x86_64-pc-windows-msvc',
  'win32-arm64': 'aarch64-pc-windows-msvc',
  'darwin-x64': 'x86_64-apple-darwin',
  'darwin-arm64': 'aarch64-apple-darwin',
  'linux-x64': 'x86_64-unknown-linux-musl',
  'linux-arm64': 'aarch64-unknown-linux-musl'
};

/** Platform package folders under node_modules/@openai that must go for this target. */
function otherCodexPackages(names, platformArch) {
  return names.filter(name => /^codex-[a-z0-9]+-[a-z0-9]+$/.test(name) && name !== `codex-${platformArch}`);
}

/** Path of the Codex executable inside an extracted platform package, or ''. */
function codexExecutable(packageDir, platformArch) {
  const triple = TARGETS[platformArch];
  const name = platformArch.startsWith('win32-') ? 'codex.exe' : 'codex';
  for (const rel of [['bin', name], ['codex', name]]) {
    const file = path.join(packageDir, 'vendor', triple, ...rel);
    if (fs.existsSync(file)) return file;
  }
  return '';
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function npm(args, options = {}) {
  return execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { encoding: 'utf8', shell: process.platform === 'win32', ...options });
}

function main([platform, arch] = []) {
  const platformArch = `${platform}-${arch}`;
  if (!TARGETS[platformArch]) {
    throw new Error(`Usage: prepare-codex-runtime.cjs <platform> <arch>; unknown target "${platformArch}". Known: ${Object.keys(TARGETS).join(', ')}`);
  }
  const version = readJson(path.join(SCOPE_DIR, 'codex', 'package.json')).version;
  const wantVersion = `${version}-${platformArch}`;
  const target = path.join(SCOPE_DIR, `codex-${platformArch}`);

  let installed = '';
  try { installed = readJson(path.join(target, 'package.json')).version; } catch {}

  if (installed !== wantVersion || !codexExecutable(target, platformArch)) {
    const lock = readJson(path.join(ROOT, 'package-lock.json'));
    const expected = lock.packages?.[`node_modules/@openai/codex-${platformArch}`]?.integrity || '';
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-pack-'));
    try {
      console.log(`[codex] downloading @openai/codex@${wantVersion}`);
      const packed = JSON.parse(npm(['pack', `@openai/codex@${wantVersion}`, '--json', '--pack-destination', tmp], { cwd: tmp }));
      const info = Array.isArray(packed) ? packed[0] : packed;
      if (expected && info.integrity !== expected) {
        throw new Error(`[codex] integrity mismatch for ${wantVersion}: got ${info.integrity}, package-lock.json has ${expected}`);
      }
      fs.rmSync(target, { recursive: true, force: true });
      fs.mkdirSync(target, { recursive: true });
      // Windows: the built-in bsdtar (Git's GNU tar reads "C:\..." as a remote host).
      const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
      execFileSync(tar, ['-xzf', path.join(tmp, info.filename), '-C', target, '--strip-components=1'], { stdio: 'inherit' });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  for (const name of otherCodexPackages(fs.readdirSync(SCOPE_DIR), platformArch)) {
    console.log(`[codex] removing ${name} (not part of the ${platformArch} build)`);
    fs.rmSync(path.join(SCOPE_DIR, name), { recursive: true, force: true });
  }

  const exe = codexExecutable(target, platformArch);
  if (!exe) throw new Error(`[codex] no Codex executable for ${platformArch} under ${target}`);
  if (platform !== 'win32') fs.chmodSync(exe, 0o755);
  console.log(`[codex] ready: ${path.relative(ROOT, exe)}`);
}

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exit(1); }
}

module.exports = { TARGETS, otherCodexPackages, codexExecutable };
