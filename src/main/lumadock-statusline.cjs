'use strict';
// Claude Code status line → LumaDock.
// Claude Code runs this after each answer and passes session data on stdin, including how much
// of your 5-hour and weekly limit you have used. We forward that to LumaDock (for the ring) and
// print the short status line LumaDock sends back (in the island's language).
// Usage: node lumadock-statusline.cjs <token>
//
// Standalone on purpose: LumaDock copies this file to its userData folder and Claude Code runs it with
// a plain `node` (or LumaDock's own executable in Node mode). Only Node built-ins may be required here.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Used when LumaDock is not running (same wording as the English locale).
function fallbackLine(usage) {
  const parts = ['LumaDock'];
  if (usage.five_hour?.used != null) parts.push(`5h: ${usage.five_hour.used}%`);
  if (usage.seven_day?.used != null) parts.push(`week: ${usage.seven_day.used}%`);
  if (usage.context != null) parts.push(`context: ${usage.context}% used`);
  return parts.join(' · ');
}

function resolvePort() {
  const envP = Number(process.env.LUMADOCK_HOOK_PORT);
  if (envP > 0) return envP;
  try {
    const saved = Number(fs.readFileSync(path.join(os.homedir(), '.lumadock-hook-port'), 'utf8').trim());
    if (saved > 0) return saved;
  } catch {}
  return 47823;
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', () => {
  let data = {};
  try { data = JSON.parse(input); } catch {}
  const pct = value => (Number.isFinite(value) ? Math.round(value) : null);
  const limits = data.rate_limits || {};
  const usage = {
    session_id: data.session_id || '',
    pid: process.ppid, // part of Claude Code, used for "jump to terminal"
    model: data.model?.display_name || data.model?.id || '', // shown on the Claude page
    context: pct(data.context_window?.used_percentage),
    five_hour: limits.five_hour ? { used: pct(limits.five_hour.used_percentage), resets_at: limits.five_hour.resets_at || null } : null,
    seven_day: limits.seven_day ? { used: pct(limits.seven_day.used_percentage), resets_at: limits.seven_day.resets_at || null } : null,
    cost: data.cost ? { total_cost_usd: data.cost.total_cost_usd, total_duration_ms: data.cost.total_duration_ms, total_lines_added: data.cost.total_lines_added, total_lines_removed: data.cost.total_lines_removed } : null,
    project: path.basename(String(data.workspace?.project_dir || data.workspace?.current_dir || data.cwd || '')) // its name only
  };

  let printed = false;
  const print = line => {
    if (printed) return;
    printed = true;
    process.stdout.write(String(line || fallbackLine(usage)).split(/\r?\n/)[0] + '\n');
  };

  const body = JSON.stringify(usage);
  const req = http.request({ host: '127.0.0.1', port: resolvePort(), path: '/lumadock-status', method: 'POST', timeout: 800,
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-lumadock-token': process.argv[2] || '' } }, res => {
    let reply = '';
    res.setEncoding('utf8');
    res.on('data', chunk => { reply += chunk; });
    res.on('end', () => {
      let line = '';
      try { line = String(JSON.parse(reply).line || ''); } catch {}
      print(line);
    });
    res.on('error', () => print(''));
  });
  req.on('error', () => print('')); // LumaDock not running: the status line still works.
  req.on('timeout', () => { req.destroy(); print(''); });
  req.end(body);
});
