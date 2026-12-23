'use strict';
// Tools for your coding agents (MCP over stdin and stdout): "face" changes the face of the character on the
// LumaDock island, "notify" shows one short line there.
// Usage: node lumadock-mcp.cjs <claude|codex|gemini|cursor>
//
// Standalone on purpose: LumaDock copies this file to its userData folder and the agent runs it with a plain `node`
// (or LumaDock's own executable in Node mode). Only Node built-ins may be required here. The key for LumaDock is read
// from the file next to the copy, never from the command line: every program on this computer can read those.
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

// Kept equal to the character's own list by tests/agent-tools.test.cjs.
const FACES = {
  moods: ['alert', 'attentive', 'standby', 'happy', 'lovely', 'kawaii', 'cat', 'awe', 'cool', 'focused', 'wired', 'chill', 'sad', 'gloomy', 'worried', 'nervous', 'despair', 'scared', 'frozen', 'tired', 'sleepy', 'angry', 'furious', 'devil', 'suspicious', 'skeptical', 'surprised', 'dumb', 'confused', 'disoriented', 'bored', 'dead', 'ghost', 'neutral'],
  actions: ['thinking', 'scanning', 'searching', 'processing', 'working', 'editing', 'debugging', 'building', 'testing', 'deploying', 'connecting', 'ping_pong', 'listening', 'waiting', 'judge', 'glitch'],
  scenes: ['matrix', 'warp', 'recording', 'ascii_morph', 'pixel_decay', 'emp_pulse', 'cylon', 'blackhole', 'supernova_pulsar', 'solarflare', 'boot_draw', 'barcode_scan', 'target_lock', 'target_release', 'thermal_scan', 'defrag_blocks', 'energy_blast', 'nuke', 'game_of_life', 'tesseract', 'quantum', 'jackpot', 'dice_roll', 'snake', 'naruto_eyes', 'campfire', 'rain_window', 'snore', 'smoking', 'zen', 'overheated']
};
const GESTURES = ['blink', 'double_blink', 'wink_left', 'wink_right', 'look_left', 'look_right', 'look_up', 'look_down', 'blink_down', 'blink_up', 'scan', 'scan_sweep',
  'nod', 'refuse', 'acknowledge', 'laugh', 'excited', 'pop', 'shiver', 'roll', 'squint', 'cross_eyes'];
const ALL_FACES = Object.values(FACES).flat();
const AGENTS = ['claude', 'codex', 'gemini', 'cursor'];
const SECONDS = { min: 1, max: 60, usual: 8 };

const TOOLS = [
  {
    name: 'face',
    title: 'Change the face',
    description: 'Give the character on the user\'s LumaDock island a face for a few seconds, to show how the work is going. It already follows your work by itself (thinking, editing, waiting for permission), '
      + `so use this only for something special. Moods: ${FACES.moods.join(', ')}. Actions: ${FACES.actions.join(', ')}. Scenes: ${FACES.scenes.join(', ')}.`,
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['name'],
      properties: {
        name: { type: 'string', description: 'One of the moods, actions or scenes. "neutral" goes back to normal.' },
        gesture: { type: 'string', enum: GESTURES, description: 'Optional: one movement at the start.' },
        seconds: { type: 'number', minimum: SECONDS.min, maximum: SECONDS.max, description: `How long (usually ${SECONDS.usual}).` }
      }
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  },
  {
    name: 'notify',
    title: 'Show a short note',
    description: 'Show one short line on the user\'s screen, in the LumaDock island. LumaDock already says when you are done, failed or need an answer: use this only for something else the user wants to know now. '
      + 'Others may see the screen: no secrets, no file paths, no private data. At most 140 characters, in the user\'s language.',
    inputSchema: { type: 'object', additionalProperties: false, required: ['reason'], properties: { reason: { type: 'string', maxLength: 140, description: 'What to say.' } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }
];

const said = text => ({ content: [{ type: 'text', text }] });
const failed = text => ({ isError: true, ...said(text) });

/** What to send to LumaDock for a call, or why it cannot be done. */
function readCall(params) {
  const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {}, tool = String(params?.name || '');
  if (tool === 'face') {
    const word = value => String(value ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_').slice(0, 40), name = word(args.name), gesture = word(args.gesture);
    if (!ALL_FACES.includes(name)) return { problem: `There is no face "${name}". Choose one of: ${ALL_FACES.join(', ')}.` };
    if (gesture && !GESTURES.includes(gesture)) return { problem: `There is no gesture "${gesture}". Choose one of: ${GESTURES.join(', ')}.` };
    const seconds = Number(args.seconds);
    return { send: { tool, name, gesture, seconds: Number.isFinite(seconds) && args.seconds != null ? Math.max(SECONDS.min, Math.min(SECONDS.max, seconds)) : SECONDS.usual }, done: `The character shows "${name}".` };
  }
  if (tool === 'notify') {
    const reason = String(args.reason ?? '').trim(); if (!reason) return { problem: 'Say what to show: "reason" is empty.' };
    return { send: { tool, reason: reason.slice(0, 2000) }, done: 'Sent to the island (it stays quiet in full screen and while the user focuses).' };
  }
  return null;
}

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
/** One message in, the answer out (null: nothing to say). send(data) → { ok, error? }, or it throws when LumaDock is not there. */
async function answer(message, send) {
  const isRequest = message && typeof message === 'object' && !Array.isArray(message) && typeof message.method === 'string';
  if (!isRequest) return message && typeof message === 'object' && ('result' in message || 'error' in message) ? null : { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  const { id, method, params } = message; if (id === undefined || id === null) return null; // a notification
  const reply = result => ({ jsonrpc: '2.0', id, result });
  if (method === 'initialize') return reply({ protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[1], capabilities: { tools: {} }, serverInfo: { name: 'lumadock', title: 'LumaDock', version: '1.0.0' } });
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: TOOLS });
  if (method !== 'tools/call') return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  const call = readCall(params);
  if (!call) return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${String(params?.name || '').slice(0, 60)}` } };
  if (call.problem) return reply(failed(call.problem));
  try { const r = await send(call.send); return reply(r.ok ? said(call.done) : failed(r.error || 'LumaDock did not do it.')); }
  catch { return reply(failed('LumaDock is not running, so nothing was shown. Carry on without it.')); }
}

// ---------------------------------------------------------------- LumaDock
function ports() {
  const own = Number(process.env.LUMADOCK_HOOK_PORT); if (own > 0) return [own];
  let saved = 0; try { saved = Number(fs.readFileSync(path.join(os.homedir(), '.lumadock-hook-port'), 'utf8').trim()); } catch {}
  return [...new Set([saved, 47823].filter(p => p > 0 && p < 65536))];
}
function post(port, data) {
  return new Promise((resolve, reject) => {
    const key = fs.readFileSync(path.join(__dirname, '..', 'claude-code-hook-token'), 'utf8').trim(), body = JSON.stringify(data);
    const req = http.request({ host: '127.0.0.1', port, path: '/lumadock-mcp', method: 'POST', timeout: 2500,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-lumadock-token': key } }, res => {
      let text = ''; res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; }); res.on('error', reject);
      res.on('end', () => { try { const r = JSON.parse(text); if (typeof r.ok === 'boolean') { resolve(r); return; } } catch {} reject(new Error(`HTTP ${res.statusCode}`)); });
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject); req.end(body);
  });
}
async function send(data) {
  let problem; for (const port of ports()) { try { return await post(port, data); } catch (error) { problem = error; } }
  throw problem || new Error('not running');
}

function main() {
  const agent = AGENTS.includes(process.argv[2]) ? process.argv[2] : 'claude';
  const write = message => { if (message) process.stdout.write(JSON.stringify(message) + '\n'); };
  let rest = ''; process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    rest += chunk;
    for (let end; (end = rest.indexOf('\n')) >= 0;) {
      const line = rest.slice(0, end).trim(); rest = rest.slice(end + 1); if (!line) continue;
      let message; try { message = JSON.parse(line); } catch { write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
      answer(message, data => send({ ...data, agent })).then(write);
    }
    if (rest.length > 1_000_000) rest = '';
  });
  process.stdout.on('error', () => process.exit(0)); // the agent is gone
}
if (require.main === module) main();

module.exports = { FACES, ALL_FACES, GESTURES, TOOLS, SECONDS, answer, readCall };
