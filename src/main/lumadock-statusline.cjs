'use strict';
// Claude Code status line → LumaDock.
// Claude Code runs this after each answer and passes session data on stdin, including how much
// of your 5-hour and weekly limit you have used. We forward that to LumaDock (for the ring) and
// print a short status line in the terminal. Usage: node lumadock-statusline.cjs <token>
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { t } = require('../shared/i18n.cjs');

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
    seven_day: limits.seven_day ? { used: pct(limits.seven_day.used_percentage), resets_at: limits.seven_day.resets_at || null } : null
  };

  const parts = ['LumaDock'];
  if (usage.five_hour?.used != null) parts.push(t('monitor.statusLineFiveHour', { pct: usage.five_hour.used }));
  if (usage.seven_day?.used != null) parts.push(t('monitor.statusLineWeek', { pct: usage.seven_day.used }));
  if (usage.context != null) parts.push(t('monitor.statusLineContext', { pct: usage.context }));
  process.stdout.write(parts.join(' · ') + '\n');

  const resolvePort = () => {
    const envP = Number(process.env.LUMADOCK_HOOK_PORT);
    if (envP > 0) return envP;
    try {
      const saved = Number(fs.readFileSync(path.join(os.homedir(), '.lumadock-hook-port'), 'utf8').trim());
      if (saved > 0) return saved;
    } catch {}
    return 47823;
  };
  const body = JSON.stringify(usage);
  const port = resolvePort();
  const req = http.request({ host: '127.0.0.1', port, path: '/lumadock-status', method: 'POST', timeout: 800,
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-lumadock-token': process.argv[2] || '' } });
  req.on('error', () => {}); // LumaDock not running: the status line still works.
  req.on('timeout', () => req.destroy());
  req.end(body);
});
