'use strict';
// Every state and page of the island with made-up data, for the picture tests (tests/ui/pictures.ui.cjs) and the
// pictures in the README (scripts/dev/pictures.cjs). Nothing here is read from the computer it runs on.
const fs = require('node:fs');
const path = require('node:path');
const { launch, ROOT } = require('./island.cjs');
const { fakeMusic } = require('./fake-music.cjs');
const { stubs } = require('../../tests/ui/tools-data.cjs');

const SAY = {
  en: { task: 'Fix the checkout page', shop: 'shop', ask: 'npm install stripe', meeting: 'Design review', files: ['Contract draft.docx', 'Budget 2027.xlsx', 'Notes.txt'], note: 'Call the printer about the posters.\nAsk for the matte paper.', todo: ['Send the invoice', 'Book the train', 'Water the plants'],
    clips: ['The meeting moved to Thursday, 14:00', 'https://example.com/docs/getting-started', 'const total = items.reduce((a, b) => a + b.price, 0);'], hello: 'Can you explain this error?', answer: 'The address of the server is empty. Fill in API_URL in the settings file and start it again.' },
  tr: { task: 'Ödeme sayfasını düzelt', shop: 'magaza', ask: 'npm install stripe', meeting: 'Tasarım toplantısı', files: ['Sözleşme taslağı.docx', 'Bütçe 2027.xlsx', 'Notlar.txt'], note: 'Afişler için matbaayı ara.\nMat kâğıdı sor.', todo: ['Faturayı gönder', 'Tren bileti al', 'Çiçekleri sula'],
    clips: ['Toplantı perşembe 14.00’e alındı', 'https://example.com/docs/getting-started', 'const total = items.reduce((a, b) => a + b.price, 0);'], hello: 'Bu hatayı açıklar mısın?', answer: 'Sunucunun adresi boş. Ayar dosyasındaki API_URL alanını doldurup yeniden başlatın.' }
};

// The clock always says the same: Tuesday 22 December 2026, 10:30.
const NOW = new Date(2026, 11, 22, 10, 30).getTime();
const setClock = `(() => { const Real = Date; globalThis.__ahead = ${NOW} - Real.now(); globalThis.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(Real.now() + globalThis.__ahead); } static now() { return Real.now() + globalThis.__ahead; } }; })();`;

async function start(lang = 'en', { prefs = {}, scale = 1 } = {}) {
  const day = n => { const d = new Date(NOW - n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const days = {}; [0.4, 8.9, 2.75, 0, 6.4, 1.1].forEach((c, i) => { if (c) days[day(i + 1)] = { cost: c, added: Math.round(c * 90), removed: Math.round(c * 11), projects: { [SAY[lang].shop]: c * 0.7, blog: c * 0.3 } }; });
  const app = await launch({ boot: 1200, prefs: { lang, seasonal: false, ...prefs }, files: { 'lumadock-usage.json': { days, last: {} } } });
  try {
    app.lang = lang; app.say = SAY[lang];
    await app.main(`const e = require('electron'); e.screen.getCursorScreenPoint = () => ({ x: -4000, y: 10 }); globalThis.__copied = [];
      e.clipboard.writeText = t => globalThis.__copied.push(t); e.clipboard.readText = () => ''; e.shell.openExternal = async () => {}; e.shell.openPath = async () => '';`);
    await app.main(setClock); await app.eval(setClock);
    await app.stub({ ...stubs, 'extras:calendar': { ok: true, next: { title: SAY[lang].meeting, start: NOW + 25 * 60000, duration: 1800000, allDay: false, url: 'https://meet.example.com/abc' } }, 'power:password-gen': { ok: true, password: 'vK7#mTq2&xLp9!RdWz4s' } });
    await app.eval(`await window.__lumadockI18n?.setLang?.('${lang}')`);
    await app.until(() => app.eval('return !window.__lumadockHelloBusy() && mode !== "expanded"'), 15000, 'the hello is over');
    if (scale !== 1) { const { w, h } = await app.eval('return { w: innerWidth, h: innerHeight }'); await app.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false }); await app.eval('resize()'); }
    await app.eval("window.__lumadockStayOpen = false; ld.live.close(); setInterval(() => { if (window.__mouse) { pointer.known = true; pointer.x = window.__mouse[0]; pointer.y = window.__mouse[1]; } }, 30)");
    return app;
  } catch (error) { await app.close(); throw error; }
}

const open = (view, tab) => async app => {
  await app.eval(`window.__mouse = [islandBounds.x + islandBounds.width / 2, 3]; ${tab ? `ld.tools.open('${view}', '${tab}')` : `ld.pages.open('${view}')`}`);
  await app.until(() => app.eval(`return mode === 'expanded' && currentView === '${view}' && visual.width > 700 && !transition`), 5000, view); await app.sleep(420);
};
const small = async (app, keep = false) => { await app.eval("window.__mouse = [-500, 500]; ld.live.close(); currentView = 'home'; setMode('rest')"); if (!keep) for (let i = 0; i < 6; i++) { await app.sleep(150); await app.eval('ld.live.close()'); } await app.until(() => app.eval("return mode !== 'expanded' && !transition"), 5000, 'small'); await app.sleep(500); };
const pref = (app, more) => app.eval(`Object.assign(__lumadockPrefs(), ${JSON.stringify(more)})`);
/** The small island says what an agent does. */
const says = async app => { await app.eval("window.__mouse = [-500, 500]; __lumadockBuddyBurst('happy', `Claude Code: ${__lumadockT('status.working')}`, 9000, '#ff9a1f')"); await app.sleep(1500); };
const quiet = async app => { await small(app); await app.eval('__lumadockNoBurst()'); await app.sleep(700); };
const cast = (app, channel, data) => app.main(`for (const w of require('electron').BrowserWindow.getAllWindows()) w.webContents.send(${JSON.stringify(channel)}, ${JSON.stringify(data)})`);
const agent = (app, id, hook_event_name, more = {}) => app.hook({ session_id: id, cwd: `/w/${id}`, hook_event_name, ...more });

/** Two sessions of Claude Code, one at work and one that is done. */
async function agents(app) {
  if (app.withAgents) return; app.withAgents = true;
  await app.eval("await window.lumadock.aiMonitorHooksInstall('claude')");
  const { shop, task } = app.say, later = h => Math.floor(NOW / 1000) + h * 3600;
  for (const [id, cost, added] of [['blog', 0.9, 40], [shop, 3.2, 420]]) {
    await agent(app, id, 'UserPromptSubmit', { prompt: task });
    await app.status({ session_id: id, project: id, model: 'Opus', context: 31, five_hour: { used: 47, resets_at: later(2) }, seven_day: { used: 62, resets_at: later(70) }, cost: { total_cost_usd: cost, total_duration_ms: 60000, total_lines_added: added, total_lines_removed: added / 5 } });
  }
  await agent(app, 'blog', 'Stop'); await agent(app, shop, 'PreToolUse', { tool_name: 'Edit', tool_input: { file_path: `/w/${shop}/checkout.js` } }); await app.sleep(500);
}
async function shelf(app) {
  if (app.withShelf) return; app.withShelf = true;
  const dir = path.join(app.profile, 'files'); fs.mkdirSync(dir, { recursive: true });
  const files = app.say.files.map((name, i) => { const p = path.join(dir, name); fs.writeFileSync(p, 'x'.repeat([240000, 18000, 900][i])); return p; });
  const logo = path.join(dir, 'logo.png'); fs.copyFileSync(path.join(ROOT, 'assets/icon-256.png'), logo);
  await app.eval(`await __lumadockShelf.add(${JSON.stringify([...files, logo])})`);
}

// Small states first (nothing plays yet), then the pages, then what needs an agent that asks.
// moves: how much of the picture changes by itself (the character breathes, a song goes on).
const scenes = [
  { id: 'rest', run: async app => { await small(app); await app.sleep(900); await small(app); } },
  { id: 'says', moves: 0.03, run: async app => { await small(app); await says(app); } },
  { id: 'gap-says', moves: 0.03, run: async app => { await pref(app, { topOffset: 28, charSize: 'XL' }); await says(app); }, after: app => pref(app, { topOffset: 0, charSize: 'M' }) },
  { id: 'away', run: async app => { await quiet(app); await app.eval('ld.desk.send()'); await app.until(() => app.eval("return ld.desk.where === 'desk'"), 9000, 'on the taskbar'); await quiet(app); } },
  { id: 'away-says', run: async app => { await says(app); }, after: quiet },
  { id: 'away-numbers', run: async app => { await pref(app, { miniHud: true }); await app.sleep(700); }, after: async app => { await pref(app, { miniHud: false }); await app.eval('ld.desk.call()'); await app.until(() => app.eval("return ld.desk.where === 'island'"), 9000, 'home again'); await quiet(app); } },
  { id: 'gap', run: async app => { await pref(app, { topOffset: 28 }); await app.sleep(500); }, after: app => pref(app, { topOffset: 0 }) },
  { id: 'side', run: async app => { await pref(app, { alignment: 'left' }); await app.sleep(500); }, after: app => pref(app, { alignment: 'center' }) },
  { id: 'card-volume', run: async app => { await small(app); await cast(app, 'extras:volume', { level: 30, muted: false }); await app.sleep(80); await cast(app, 'extras:volume', { level: 62, muted: false }); await app.sleep(700); } },
  { id: 'card-headphones', moves: 0.03, run: async app => { await small(app); await app.sleep(900); await cast(app, 'extras:sound-guard', { what: 'paused' }); await app.sleep(900); }, after: app => app.eval('ld.live.close()') },
  { id: 'card-microphone', moves: 0.03, run: async app => { await small(app); await app.sleep(900); await cast(app, 'extras:sound-guard', { what: 'mic' }); await app.sleep(900); }, after: app => app.eval('ld.live.close()') },
  { id: 'card-sleep', moves: 0.03, run: async app => { await small(app); await app.sleep(900); await cast(app, 'extras:sleep', { on: true, mode: 'time', left: 42000, total: 1800000, title: '', fading: true, sleep: true }); await app.sleep(900); }, after: app => cast(app, 'extras:sleep', { on: false, mode: '', left: 0, total: 0, title: '', fading: false, sleep: true }) },
  { id: 'card-copy', run: async app => { await small(app); await app.sleep(900); await cast(app, 'extras:tray-busy', { count: 3, bytes: 2.4e9, folder: 'Backup', move: false }); await app.sleep(900); }, after: async app => { await cast(app, 'extras:tray-busy', null); await app.sleep(200); } },
  { id: 'tools', run: open('tools') },
  { id: 'focus', run: open('focus', 'focus') }, { id: 'focus-timers', run: open('focus', 'timers') }, { id: 'focus-watch', run: open('focus', 'watch') },
  { id: 'focus-sleep', run: open('focus', 'sleep') }, { id: 'focus-sleep-on', run: async app => { await app.eval("await ld.clocks.sleep.ask({ act: 'start', minutes: 45 })"); await open('focus', 'sleep')(app); }, after: app => app.eval("await ld.clocks.sleep.ask({ act: 'stop' })") },
  { id: 'github', run: open('github', 'overview') }, { id: 'github-work', run: open('github', 'work') }, { id: 'github-activity', run: open('github', 'activity') }, { id: 'github-builds', run: open('github', 'builds') }, { id: 'github-sites', run: open('github', 'sites') },
  { id: 'ports', run: open('ports', 'ports') }, { id: 'ports-docker', run: open('ports', 'docker') }, { id: 'ports-files', run: open('ports', 'files') }, { id: 'ports-tunnels', run: open('ports', 'tunnels') },
  { id: 'devtools', run: open('devtools', 'http') }, { id: 'devtools-webhook', run: open('devtools', 'webhook') }, { id: 'devtools-kit', run: open('devtools', 'kit') },
  { id: 'vault', run: open('vault', 'codes') }, { id: 'vault-secrets', run: open('vault', 'secrets') }, { id: 'vault-password', run: open('vault', 'password') }, { id: 'vault-backup', run: open('vault', 'backup') },
  { id: 'command', run: open('command') },
  { id: 'studio', run: open('studio', 'capture') }, { id: 'studio-windows', run: open('studio', 'windows') }, { id: 'studio-setups', run: open('studio', 'setups') }, { id: 'studio-auto', run: open('studio', 'auto') },
  { id: 'net', moves: 0.012, run: async app => { await open('net', 'summary')(app); await app.until(() => app.eval('return window.__lumadockStats?.()?.cpuPct === 23'), 4000, 'the made-up numbers'); await app.sleep(300); } }, { id: 'net-network', run: open('net', 'network') },
  { id: 'weather', run: open('weather', 'weather') }, { id: 'weather-clocks', run: async app => { await app.eval(`globalThis.__ahead -= Date.now() - ${NOW}`); await open('weather', 'clocks')(app); } },
  { id: 'market', run: open('market') }, { id: 'translate', run: open('translate') }, { id: 'mixer', run: open('mixer') },
  { id: 'relay', run: open('relay', 'relay') }, { id: 'relay-scripts', run: open('relay', 'scripts') }, { id: 'relay-day', run: open('relay', 'day') },
  { id: 'chat', run: open('chat') },
  // (a new answer shines green for a moment: that is not in the picture)
  { id: 'chat-answer', moves: 0.03, run: async app => { await app.stub({ 'buddy:ai': { agents: [{ id: 'claudecode', name: 'Claude', model: '' }, { id: 'ollama', name: 'Ollama', model: 'gemma3:4b' }], current: 'ollama', fixer: null }, 'buddy:ask': { ok: true, answer: app.say.answer } });
    await app.eval("window.__colour = window.__lumadockStateColour; window.__lumadockStateColour = () => null; setView('home')"); await app.sleep(200); await open('chat')(app); await app.click('#lumadock-chat input'); await app.type(app.say.hello); await app.key('Enter'); await app.sleep(2600); await app.eval('document.activeElement.blur()'); }, after: app => app.eval("window.__lumadockStateColour = window.__colour; document.querySelector('#lumadock-chat [data-do=new]').click()") },
  ...[['guide', 'hello'], ['guide-character', 'character'], ['guide-press', 'media'], ['guide-search', 'search'], ['guide-end', 'end']].map(([id, step], i, all) => ({ id, moves: 0.05, run: async app => { if (!i) { await app.eval('ld.guide.start()'); }
    for (let n = 0; n < 12 && await app.eval('return ld.guide.step') !== step; n++) { const now = await app.eval('return ld.guide.step'); await app.key('ArrowRight'); await app.until(() => app.eval(`return ld.guide.step !== '${now}'`), 4000, 'the next step'); }
    await app.sleep(1500); }, after: i === all.length - 1 ? app => app.eval('ld.guide.stop()') : undefined })),
  { id: 'shelf-empty', moves: 0.03, run: open('tray') },
  { id: 'shelf', run: async app => { await shelf(app); await open('tray')(app); } }, { id: 'clips', run: open('clips') }, { id: 'note', run: open('note') },
  { id: 'media-empty', run: open('spotify') },
  { id: 'ai-empty', moves: 0.03, run: async app => { await app.eval("window.__mouse = [430, 3]; window.__lumadockOpenAgent('claudecode')"); await app.sleep(900); } },
  { id: 'now', moves: 0.03, run: open('home') },
  { id: 'now-edit', moves: 0.03, run: async app => { await open('home')(app); await app.eval("__lumadockHomeEdit(true); document.querySelector('[data-hide=focus]').click()"); await app.sleep(500); } },
  { id: 'now-more', moves: 0.03, run: async app => { await app.eval("for (const id of ['focus', 'github', 'note', 'clock']) document.querySelector(`[data-add=${id}]`).click(); __lumadockHomeEdit(false)"); await app.sleep(900); },
    after: async app => { await app.eval("__lumadockHomeEdit(true); for (const id of ['github', 'note', 'clock']) document.querySelector(`[data-hide=${id}]`).click(); __lumadockHomeEdit(false)"); await app.sleep(700); } },
  { id: 'gap-now', moves: 0.03, run: async app => { await pref(app, { topOffset: 28 }); await open('home')(app); }, after: app => pref(app, { topOffset: 0 }) },
  { id: 'quit', moves: 0.03, run: async app => { await open('home')(app); await app.eval("document.querySelector('[data-key=power]').click()"); await app.sleep(400); }, after: app => app.eval("document.querySelector('[data-key=quitNo]').click()") },
  { id: 'ai', moves: 0.03, run: async app => { await agents(app); await app.eval("window.__mouse = [430, 3]; window.__lumadockOpenAgent('claudecode')"); await app.sleep(900); } },
  { id: 'ai-ask', moves: 0.03, run: async app => { agent(app, app.say.shop, 'PermissionRequest', { tool_name: 'Bash', tool_input: { command: app.say.ask } }).catch(() => {}); await app.eval("window.__lumadockOpenAgent('claudecode')"); await app.until(() => app.eval("return Boolean(document.querySelector('[data-req]'))"), 5000, 'the request'); await app.sleep(500); } },
  { id: 'card-ask', moves: 0.03, run: app => small(app, true) },
  { id: 'card-done', moves: 0.03, run: async app => { await agent(app, app.say.shop, 'PostToolUse', { tool_name: 'Bash' }); await small(app); await app.sleep(1200); await app.main('globalThis.__ahead += 134000'); await agent(app, app.say.shop, 'Stop'); await app.until(() => app.eval('return Boolean(ld.live.shown)'), 6000, 'the card'); await app.sleep(700); } },
  { id: 'media', moves: 0.12, run: async app => { await fakeMusic(app); await open('spotify')(app); await app.until(() => app.eval("return Boolean(document.querySelector('.md-lyrics.is-synced'))"), 6000, 'lyrics'); await app.sleep(500); } },
  { id: 'now-busy', moves: 0.03, run: open('home') },
  { id: 'music', moves: 0.03, run: async app => { await small(app); await app.sleep(600); } }
];

/** Everything has arrived where it goes, the eyes are open and look at you. */
const still = app => app.eval("const moving = () => document.getAnimations().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime)); for (let i = 0; i < 40 && (moving() || transition); i++) await new Promise(r => setTimeout(r, 50)); const f = window.__lumadockCharacter?.face; if (f) { f._blink = null; f._next_blink = f._next_idle = f._now + 30; f.look_x = f.look_y = f.gx = f.gy = 0; }");

module.exports = { start, scenes, small, open, agents, shelf, still, SAY, NOW };
