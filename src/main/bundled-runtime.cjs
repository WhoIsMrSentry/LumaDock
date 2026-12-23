'use strict';
// Paths and commands for files that run OUTSIDE the Electron process.
//
// In a packaged build, everything under src/ and node_modules/ lives inside resources/app.asar. Electron's
// patched `fs` can read it, but `child_process.spawn`, the system `node`, Claude Code hooks and other
// programs cannot: they need the real file from resources/app.asar.unpacked (see "asarUnpack" in
// package.json). Everything that hands a bundled path to another process goes through here.
const fs = require('node:fs');
const path = require('node:path');

const ASAR_DIR = /([\\/])app\.asar([\\/])/;

/** The on-disk twin of a path inside app.asar (unchanged when the path is not inside an archive). */
function toUnpackedPath(filePath) {
  const value = String(filePath || '');
  return ASAR_DIR.test(value) ? value.replace(ASAR_DIR, '$1app.asar.unpacked$2') : value;
}

/** A helper from src/native as other programs must see it (PowerShell cannot look inside app.asar). */
function nativeFile(name) {
  return toUnpackedPath(path.join(__dirname, '..', 'native', name));
}

function isInsideAsar(filePath) {
  return ASAR_DIR.test(String(filePath || ''));
}

/** Forward slashes on Windows: they survive Git Bash, PowerShell and node alike (backslashes do not). */
function toShellPath(filePath, platform = process.platform) {
  const value = String(filePath || '');
  return platform === 'win32' ? value.replace(/\\/g, '/') : value;
}

function isFile(filePath) {
  try { return fs.statSync(filePath).isFile(); } catch { return false; }
}

/** First executable called `name` on PATH, or ''. */
function findOnPath(name, { env = process.env, platform = process.platform, exists = isFile } = {}) {
  const key = Object.keys(env).find(k => k.toLowerCase() === 'path') || 'PATH';
  const dirs = String(env[key] || '').split(platform === 'win32' ? ';' : ':').filter(Boolean);
  const exts = platform === 'win32'
    ? String(env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean).map(e => e.toLowerCase())
    : [''];
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = pathApi.join(dir.replace(/^"|"$/g, ''), name + ext);
      if (exists(candidate)) return candidate;
    }
  }
  return '';
}

/** Claude Code on Windows runs hook and status line commands in Git Bash when it is installed, else PowerShell. */
function findGitBash({ env = process.env, exists = isFile } = {}) {
  const candidates = [];
  if (env.CLAUDE_CODE_GIT_BASH_PATH) candidates.push(env.CLAUDE_CODE_GIT_BASH_PATH);
  for (const root of [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432]) {
    if (root) candidates.push(path.win32.join(root, 'Git', 'bin', 'bash.exe'));
  }
  if (env.LOCALAPPDATA) candidates.push(path.win32.join(env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe'));
  const git = findOnPath('git', { env, platform: 'win32', exists });
  if (git) candidates.push(path.win32.join(path.win32.dirname(path.win32.dirname(git)), 'bin', 'bash.exe'));
  return candidates.find(candidate => exists(candidate)) || '';
}

const shQuote = value => `"${String(value).replace(/(["\\$`])/g, '\\$1')}"`;
const psQuote = value => `'${String(value).replace(/'/g, "''")}'`;

/**
 * Shell command that runs a standalone Node script for an outside program (Claude Code hooks, status line).
 *  - `node` on PATH: `node "<script>" args` (a bare command name works in sh, Git Bash and PowerShell).
 *  - otherwise LumaDock's own executable in Node mode (ELECTRON_RUN_AS_NODE=1), so users who installed
 *    Claude Code with the native installer and have no Node.js still get a working hook.
 * `args` must be shell-safe words (tokens, numbers).
 */
function nodeScriptCommand(script, args = [], options = {}) {
  const platform = options.platform || process.platform;
  const tail = args.map(String).join(' ');
  const join = (...parts) => parts.filter(Boolean).join(' ');
  const scriptPath = toShellPath(script, platform);
  if (options.nodePath) return join('node', `"${scriptPath}"`, tail);
  const exe = toShellPath(options.execPath || process.execPath, platform);
  if (platform === 'win32' && !options.gitBash) {
    // PowerShell starts a GUI-subsystem exe (LumaDock.exe) without waiting and without its stdio unless it
    // sits in a pipeline: feed stdin from $input, pipe stdout on, and pass the exit code (2 wakes Claude).
    return `$env:ELECTRON_RUN_AS_NODE='1'; $input | & ${join(psQuote(exe), psQuote(scriptPath), tail)} | Write-Output; exit $LASTEXITCODE`;
  }
  return join('ELECTRON_RUN_AS_NODE=1', shQuote(exe), shQuote(scriptPath), tail);
}

/** Detect the runner for nodeScriptCommand on this machine. */
function detectScriptRunner({ env = process.env, platform = process.platform } = {}) {
  const nodePath = findOnPath('node', { env, platform });
  // An AppImage is mounted at a new random path on every launch; $APPIMAGE is the stable file.
  const execPath = (platform === 'linux' && env.APPIMAGE) || process.execPath;
  return { platform, nodePath, execPath, gitBash: platform === 'win32' && !nodePath ? findGitBash({ env }) : '' };
}

module.exports = {
  toUnpackedPath,
  nativeFile,
  isInsideAsar,
  toShellPath,
  findOnPath,
  findGitBash,
  nodeScriptCommand,
  detectScriptRunner
};
