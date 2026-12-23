#!/usr/bin/env node
'use strict';
// Checks a packed app before it is published:
//
//   node scripts/ci/verify-packaged-app.cjs <resources dir> <platform> <arch>
//   e.g. dist/linux-arm64-unpacked/resources linux arm64
//
// Things outside processes start (the Codex binary behind ChatGPT, the Claude Code hook scripts, the PowerShell helpers) must be real
// files in app.asar.unpacked. Inside app.asar they work from `npm start` and break in every installed copy.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { TARGETS, codexExecutable } = require('./prepare-codex-runtime.cjs');

function verify(resourcesDir, platform, arch) {
  const problems = [];
  const platformArch = `${platform}-${arch}`;
  if (!TARGETS[platformArch]) return [`unknown target ${platformArch}`];
  const unpacked = path.join(resourcesDir, 'app.asar.unpacked');
  if (!fs.existsSync(path.join(resourcesDir, 'app.asar'))) problems.push(`missing ${path.join(resourcesDir, 'app.asar')}`);

  const scope = path.join(unpacked, 'node_modules', '@openai');
  if (!codexExecutable(path.join(scope, `codex-${platformArch}`), platformArch)) {
    problems.push(`Codex executable for ${platformArch} is not unpacked under ${scope}`);
  }
  let others = [];
  try { others = fs.readdirSync(scope).filter(name => /^codex-[a-z0-9]+-[a-z0-9]+$/.test(name) && name !== `codex-${platformArch}`); } catch {}
  if (others.length) problems.push(`other Codex platform packages were packed too: ${others.join(', ')}`);

  for (const script of ['lumadock-reply.cjs', 'lumadock-statusline.cjs', 'lumadock-mcp.cjs']) {
    if (!fs.existsSync(path.join(unpacked, 'src', 'main', script))) problems.push(`script ${script} is not unpacked`);
  }
  // PowerShell and the other helpers: sound, brightness, windows, text from pictures, chat windows
  for (const helper of fs.readdirSync(path.join(__dirname, '../../src/native'))) {
    if (!fs.existsSync(path.join(unpacked, 'src', 'native', helper))) problems.push(`helper ${helper} is not unpacked`);
  }
  if (platform === 'darwin') {
    for (const file of ['darwin-window.node', 'lumadock-mac-helper']) if (!fs.existsSync(path.join(unpacked, 'src', 'native', 'bin', file))) problems.push(`${file} was not built (npm run build:mac-native)`);
    if (!fs.existsSync(path.join(resourcesDir, 'tr.lproj', 'InfoPlist.strings'))) problems.push('the Turkish permission texts are missing');
    if (process.platform === 'darwin') {
      try { execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', path.resolve(resourcesDir, '..', '..')], { stdio: 'pipe' }); }
      catch (err) { problems.push(`macOS would call this app damaged: ${String(err.stderr || err.message).trim()}`); }
    }
  }
  return problems;
}

if (require.main === module) {
  const [resourcesDir, platform, arch] = process.argv.slice(2);
  const problems = verify(path.resolve(resourcesDir || ''), platform, arch);
  if (problems.length) {
    for (const problem of problems) console.error(`[verify] ${problem}`);
    process.exit(1);
  }
  console.log(`[verify] ${resourcesDir} (${platform}-${arch}) ok`);
}

module.exports = { verify };
