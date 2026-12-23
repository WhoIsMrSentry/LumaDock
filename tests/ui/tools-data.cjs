'use strict';
// Made-up answers for everything the tool pages ask the main process (island.cjs: app.stub), so tests and
// screenshots never look at, change or stop anything on the computer they run on.
const day = (offset, count) => ({ date: new Date(Date.UTC(2026, 11, 20) - offset * 86400000).toISOString().slice(0, 10), count, level: Math.min(4, Math.ceil(count / 3)) });
const days = Array.from({ length: 154 }, (_, i) => day(153 - i, [0, 2, 5, 1, 9, 0, 12, 4][(i * 5 + (i >> 3)) % 8]));
const github = {
  ok: true, connected: true, username: 'octo-dev', currentStreak: 12, longestStreak: 41, totalContributions: 1284, days, authSource: 'token',
  profile: { login: 'octo-dev', name: 'Octo Dev', avatarUrl: '', followers: 87 },
  prs: [{ number: 128, title: 'Add drag and drop to the shelf', repo: 'octo-dev/lumen', url: 'https://github.com/octo-dev/lumen/pull/128', draft: false }, { number: 131, title: 'WIP: new settings window', repo: 'octo-dev/lumen', url: 'https://github.com/octo-dev/lumen/pull/131', draft: true }],
  reviewPrs: [{ number: 54, title: 'Fix the race in the token refresh', repo: 'team/api', url: 'https://github.com/team/api/pull/54', draft: false }],
  issues: [{ number: 77, title: 'Island flickers on the second monitor', repo: 'octo-dev/lumen', url: 'https://github.com/octo-dev/lumen/issues/77', comments: 3 }],
  stargazers: [{ user: 'ada', repo: 'octo-dev/lumen', url: 'https://github.com/ada', starredAt: '2026-12-20T10:00:00Z' }],
  following: [], followingEvents: [{ id: '1', actor: 'linus', action: 'pushed', repo: 'linus/kernel', detail: '3 commits', url: 'https://github.com/linus/kernel', at: '2026-12-20T09:00:00Z' }],
  actions: [], workflowRuns: [
    { id: 9001, repo: 'octo-dev/lumen', name: 'Release', branch: 'main', status: 'completed', conclusion: 'failure', url: 'https://github.com/octo-dev/lumen/actions/runs/9001' },
    { id: 9002, repo: 'octo-dev/lumen', name: 'Tests', branch: 'main', status: 'completed', conclusion: 'success', url: 'https://github.com/octo-dev/lumen/actions/runs/9002' },
    { id: 9003, repo: 'octo-dev/site', name: 'Deploy', branch: 'main', status: 'in_progress', conclusion: '', url: 'https://github.com/octo-dev/site/actions/runs/9003' }]
};
const uptime = [{ id: 'up-1', name: 'API', url: 'https://api.example.com/health', ok: true, statusCode: 200, ms: 84, history: [1, 1, 1, 0, 1, 1, 1, 1] }, { id: 'up-2', name: 'Shop', url: 'https://shop.example.com', ok: false, statusCode: 503, ms: 1200, history: [1, 1, 0, 0] }];
const ports = [{ port: 5173, pid: 4101, process: 'node.exe', url: 'http://localhost:5173' }, { port: 8000, pid: 5220, process: 'python.exe', url: 'http://localhost:8000' }, { port: 5432, pid: 6012, process: 'postgres.exe', url: 'http://localhost:5432' }];
const containers = [{ id: 'abc123', name: 'web', image: 'nginx:1.27', state: 'running', running: true, status: 'Up 3 hours', ports: '0.0.0.0:8080->80/tcp' }, { id: 'def456', name: 'cache', image: 'redis:7', state: 'exited', running: false, status: 'Exited (0) 2 days ago', ports: '' }];
const procs = [{ pid: 7001, name: 'chrome', memMb: 2140 }, { pid: 7002, name: 'Code', memMb: 1312 }, { pid: 7003, name: 'Spotify', memMb: 402 }, { pid: 7004, name: 'Discord', memMb: 388 }, { pid: 7005, name: 'explorer', memMb: 210 }];
const totp = [{ id: 'otp-1', issuer: 'GitHub', account: 'octo-dev', code: '492 039'.replace(' ', ''), remaining: 21, period: 30 }, { id: 'otp-2', issuer: 'AWS', account: 'root@example.com', code: '118204', remaining: 21, period: 30 }];
const secrets = [{ id: 'sec-1', name: 'STRIPE_TEST_KEY', category: 'API Key', createdAt: 1 }, { id: 'sec-2', name: 'staging-db', category: 'Database', createdAt: 2 }];
const audio = { ok: true, activeDeviceId: 'dev-1', devices: [{ id: 'dev-1', name: 'Headphones (WH-1000XM5)', active: true }, { id: 'dev-2', name: 'Speakers (Realtek)', active: false }],
  sessions: [{ pid: 7003, process: 'Spotify', name: 'Spotify', volume: 64, muted: false }, { pid: 7001, process: 'chrome', name: 'Google Chrome', volume: 100, muted: false }, { pid: 7004, process: 'Discord', name: 'Discord', volume: 45, muted: true }] };
const context = { ok: true, rules: { meetingDuck: true, aiQuestionDuck: true, ideMode: false, flowGuard: true, autoActionStrip: true, presentationShield: false }, context: 'general', ducked: false, caffeine: false, shield: false, focusActive: false, undoAvailable: false,
  lastWindow: { hwnd: '9911', process: 'Code', title: 'main.js - lumen' }, workspaces: [{ id: 'focus-dev', name: 'Deep Dev', caffeine: true, urls: [], apps: [] }],
  standup: { date: '2026-12-22', focusMins: 95, flowInterrupts: 2, aiTurns: 14, buildsOk: 5, buildsFail: 1, filesEdited: ['shell.js', 'tools-page.js'], projects: ['main'] } };
const market = { ok: true, at: 1, rates: { USD: 1, TRY: 40, EUR: 0.9, GBP: 0.78, CHF: 0.88, JPY: 150, CAD: 1.36, AUD: 1.5, SAR: 3.75, AED: 3.67, RUB: 90, CNY: 7.2, GAU: 0.0074, XAU: 0.00024, BTC: 0.00001, ETH: 0.0003, SOL: 0.005 },
  items: [{ pair: 'USD/TRY', symbol: '₺', price: '40.00', change: 0.12 }, { pair: 'EUR/TRY', symbol: '₺', price: '44.44', change: -0.31 }, { pair: 'GBP/TRY', symbol: '₺', price: '51.28', change: null }, { pair: 'BTC/USD', symbol: '$', price: '100,000', change: 2.4 }, { pair: 'ETH/USD', symbol: '$', price: '3,333', change: -1.1 }, { pair: 'XAU/TRY', symbol: '₺', price: '5,405', change: 0.6 }] };

module.exports = {
  github, uptime, ports, containers, procs, totp, secrets, audio, context, market,
  stubs: {
    'github:summary': github, 'github:run-log': { ok: true, repo: 'team/lumen', runId: 1, failedJobs: [], logTail: '', summary: 'GitHub Actions Failure: team/lumen (Run #1)' },
    'power:uptime-list': { ok: true, items: uptime }, 'power:uptime-check': { ok: true, items: uptime }, 'power:uptime-add': { ok: true, items: uptime }, 'power:uptime-del': { ok: true, items: [uptime[0]] },
    'extras:git-status': { ok: true, git: { available: true, branch: 'main', repo: 'lumen', ahead: 2, behind: 0, dirty: 3, files: [{ file: 'src/ui/shell.js', status: 'M' }, { file: 'src/ui/pages/tools-page.js', status: 'M' }, { file: 'notes.md', status: '??' }] } },
    'extras:ports': { ok: true, ports }, 'extras:port-kill': { ok: true, ports: ports.slice(1) },
    'power:docker-list': { ok: true, available: true, containers }, 'power:docker-action': { ok: true, done: true }, 'power:docker-logs': { ok: true, logs: '10.0.0.4 - GET / 200\n10.0.0.4 - GET /favicon.ico 404\n' },
    'power:file-locks': { ok: true, locks: [{ pid: 8123, name: 'WINWORD' }] }, 'power:file-locks-pick': { ok: true, path: 'C:\\work\\report.docx', locks: [{ pid: 8123, name: 'WINWORD' }] },
    'power:ssh-tunnel-list': { ok: true, items: [{ id: 'tun-1', host: 'prod-box', localPort: 5433, remoteHost: '127.0.0.1', remotePort: 5432, active: true }] }, 'power:ssh-tunnel-start': { ok: true, items: [] }, 'power:ssh-tunnel-stop': { ok: true, items: [] },
    'power:totp-list': { ok: true, items: totp, encrypted: true, protection: 'DPAPI' }, 'power:totp-add': { ok: true, items: totp, format: 'totp', added: 1 }, 'power:totp-del': { ok: true, items: [totp[1]] }, 'power:totp-copy': { ok: true, copied: true },
    'power:secret-list': { ok: true, items: secrets }, 'power:secret-add': { ok: true, items: secrets }, 'power:secret-del': { ok: true, items: [secrets[1]] }, 'power:secret-copy': { ok: true, copied: true },
    'power:http-send': { ok: true, status: 200, statusText: 'OK', okHttp: true, ms: 142, body: '{\n  "hello": "world"\n}', isJson: true },
    'power:webhook-status': { ok: true, active: false, url: '', logs: [] }, 'power:webhook-start': { ok: true, active: true, url: 'http://127.0.0.1:50123/hook', logs: [{ id: 'a1', method: 'POST', path: '/hook', url: '/hook', body: '{"event":"paid","amount":42}', at: Date.UTC(2026, 11, 22, 9, 30) }] }, 'power:webhook-stop': { ok: true, active: false, url: '', logs: [] },
    'power:launcher-index': { ok: true, items: [{ id: 'ssh-0', kind: 'ssh', name: 'ssh prod-box', target: 'prod-box', sub: 'deploy@10.0.0.9' }, { id: 'proj-0', kind: 'project', name: 'lumen', target: 'C:\\work\\lumen' }, { id: 'app-0', kind: 'app', name: 'Notepad++', target: 'C:\\n.lnk' }] }, 'power:launcher-run': { ok: true },
    'extras:colors-get': { ok: true, colors: [{ hex: '#C6E994' }, { hex: '#7FB2FF' }, { hex: '#FF9A9E' }] },
    'power:top-procs': { ok: true, processes: procs }, 'power:proc-kill': { ok: true, processes: procs.slice(1) },
    'extras:telemetry': { ok: true, rxBps: 1843200, txBps: 92160, diskPct: 71, diskUsedGb: 676, diskTotalGb: 952, diskFreeGb: 276, gpuPct: 18, rxHistory: [] },
    'extras:system-stats': { ok: true, cpuPct: 23, memPct: 58, memUsedGb: 18.4, memTotalGb: 31.8 },
    'power:net-ping': { ok: true, cloudflareMs: 11, googleMs: 14, localIp: '192.168.1.20', publicIp: '203.0.113.7' }, 'power:speedtest': { ok: true, mbps: 187.4, ms: 213, bytes: 5000000 },
    'extras:weather': { ok: true, weather: { place: 'Istanbul', temp: 14, feelsLike: 12, humidity: 71, wind: 19, code: 2, day: true, forecast: [{ date: '2026-12-22', code: 2, max: 15, min: 9 }, { date: '2026-12-23', code: 61, max: 12, min: 8 }, { date: '2026-12-24', code: 0, max: 16, min: 7 }] } },
    'extras:calendar': { ok: true, next: { title: 'Design review', start: Date.now() + 25 * 60000, duration: 1800000, allDay: false, url: 'https://meet.example.com/abc' } },
    'extras:market': market, 'extras:translate': { ok: true, translated: 'Günaydın dünya', from: 'en', to: 'tr' }, 'extras:eval': { ok: true, result: { kind: 'math', value: '42', label: '6*7 = 42' } },
    'extras:audio-sessions': audio, 'extras:audio-set-app': audio, 'extras:audio-mute-app': audio, 'extras:audio-set-device': audio,
    'power:brightness-list': { ok: true, monitors: [{ id: 'mon-1', name: 'DELL U2723QE', value: 70 }] }, 'power:brightness-set': { ok: true },
    'extras:context-get': context, 'extras:context-rules': { ok: true, state: context }, 'extras:caffeine-set': { ok: true, state: { ...context, caffeine: true } }, 'extras:shield-set': { ok: true, state: { ...context, shield: true } }, 'extras:context-undo': { ok: true },
    'extras:workspace-launch': { ok: true }, 'extras:workspace-delete': { ok: true, state: { ...context, workspaces: [] } }, 'extras:workspace-save': { ok: true, state: context },
    'extras:win-list': { ok: true, windows: [{ hwnd: '9911', process: 'Code', title: 'main.js - lumen', topmost: true, ghost: false, opacity: 100 }, { hwnd: '9912', process: 'chrome', title: 'MDN Web Docs', topmost: false, ghost: false, opacity: 75 }] }, 'extras:win-pin': { ok: true },
    'extras:screen-sources-list': { ok: true, sources: [{ id: 'screen:1:0', name: 'Screen 1', kind: 'screen' }, { id: 'window:9911:0', name: 'main.js - lumen', kind: 'window' }] }, 'extras:snip-start': { ok: true }, 'extras:eyedropper-start': { ok: true, hex: '#123456' }, 'extras:pins-clear': { ok: true },
    'power:profiles-list': { ok: true, items: [{ id: 'prof-1', name: 'Lumen', dir: 'C:\\work\\lumen', url: 'http://localhost:5173' }] }, 'power:profiles-run': { ok: true }, 'power:profiles-save': { ok: true, items: [] }, 'power:profiles-del': { ok: true, items: [] },
    'extras:ai-timeline': { ok: true, providers: [], history: [{ agent: 'claude', project: 'lumen', prompt: 'Rewrite the tools pages', files: ['tools-page.js', 'apps.js'], result: 'done', at: 1 }, { agent: 'codex', project: 'api', prompt: 'Why does the token refresh race?', files: [], result: 'done', at: 1 }], standup: context.standup },
    'extras:ai-relay-send': { ok: true, sent: true, mode: 'clipboard' }, 'extras:standup-copy': { ok: true, markdown: '' },
    'extras:watchdog-list': { ok: true, jobs: [{ id: 'job-1', name: 'Build', cmd: 'npm run build' }], pkgScripts: [{ id: 'pkg-test', name: 'test', cmd: 'npm run test', auto: true }, { id: 'pkg-lint', name: 'lint', cmd: 'npm run lint', auto: true }], state: { running: false, name: 'Build', ok: false, durationMs: 8400, lastLine: 'Error: Cannot find module "x"', errorTail: 'Error: Cannot find module "x"' }, repoDir: 'C:\\work\\lumen' },
    'extras:watchdog-run': { ok: true }, 'extras:watchdog-stop': { ok: true }, 'extras:watchdog-save': { ok: true }, 'extras:watchdog-delete': { ok: true },
    'extras:config': { ok: true, config: { city: 'Istanbul' } }, 'extras:copy-text': { ok: true }
  }
};
