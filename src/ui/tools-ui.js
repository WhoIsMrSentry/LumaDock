'use strict';
// What the tool pages show, fetched and kept in one place: network and disk, open ports, Git and GitHub, uptime,
// prices, colours, running programs, sound, windows and saved commands. Pages (src/ui/pages) read ld.data and redraw on the 'tools:data' event;
// the rest of the island keeps reading the window.__lumadock* hooks below.
(function toolsUi() {
  const api = window.lumadock, ld = window.ld;
  if (!api || !ld) return;
  /* global currentView, mode, setMode, setView */
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);

  const D = ld.data = {
    telemetry: { rxBps: 0, txBps: 0, diskPct: 0, diskUsedGb: 0, diskTotalGb: 0, diskFreeGb: 0, gpuPct: null, rxHistory: [] },
    ports: null, git: null, market: null, colors: [], procs: null, launcher: [], github: null, uptime: null, webhook: { active: false, url: '', logs: [] },
    audio: null, monitors: null, windows: null, sources: [], profiles: [], timeline: null,
    context: { rules: {}, context: 'general', ducked: false, caffeine: false, shield: false, workspaces: [], standup: {} },
    watchdog: { jobs: [], pkgScripts: [], state: { running: false }, repoDir: '' }
  };
  const changed = what => ld.bus.emit('tools:data', { what });
  const SOURCES = {
    telemetry: ['telemetryGet', r => r], ports: ['portsGet', r => r.ports || []], git: ['gitStatus', r => r.git || null], market: ['marketGet', r => r],
    colors: ['colorsGet', r => r.colors || []], procs: ['topProcs', r => r.processes || []], launcher: ['launcherIndex', r => r.items || []],
    github: ['githubSummary', r => r], uptime: ['uptimeList', r => r.items || []], webhook: ['webhookStatus', r => r],
    audio: ['audioSessions', r => r], monitors: ['brightnessList', r => r.monitors || []], windows: ['winList', r => r.windows || []], sources: ['screenSourcesList', r => r.sources || []],
    profiles: ['profilesList', r => r.items || []], timeline: ['aiTimeline', r => r], context: ['contextGet', r => r], watchdog: ['watchdogList', r => r]
  };
  const asking = new Map();
  /** Fetches one of them again. Two pages asking for the same thing at once share one request. */
  D.refresh = (what, ...args) => {
    const key = what + JSON.stringify(args); if (asking.has(key)) return asking.get(key);
    const [name, pick] = SOURCES[what];
    const job = (async () => {
      let r = null; try { r = await api[name]?.(...args); } catch {}
      // GitHub answers with what is missing (no account yet) instead of failing: the page needs to know.
      if (r && (r.ok || what === 'github')) { D[what] = pick(r); changed(what); }
      return Boolean(r?.ok);
    })().finally(() => asking.delete(key));
    asking.set(key, job); return job;
  };
  D.set = (what, value) => { D[what] = value; changed(what); };

  window.__lumadockTelemetry = () => D.telemetry;
  window.__lumadockPorts = () => D.ports || [];
  window.__lumadockGit = () => D.git;
  window.__lumadockMarket = () => D.market;
  window.__lumadockColors = () => D.colors;
  window.__lumadockGitHubData = () => D.github;

  // ---------------------------------------------------------------- kept fresh
  // Only while the page that shows it is open: a closed island asks for nothing.
  let ticks = 0;
  const open = view => mode === 'expanded' && currentView === view;
  setInterval(() => {
    ticks++;
    if (open('net')) { D.refresh('telemetry'); if (ticks % 2 === 0 && ld.tools?.page('net')?.tab === 'summary') D.refresh('procs'); }
    if (open('ports') && ticks % 2 === 0 && ld.tools?.page('ports')?.tab === 'ports') D.refresh('ports');
  }, 1500);
  setInterval(() => D.refresh('market', false), 2 * 60000);
  api.onMarketUpdate?.(r => { if (r?.items) D.set('market', r); });
  window.addEventListener('lumadock:stats', () => changed('stats'));
  setTimeout(() => { D.refresh('colors'); D.refresh('market', false); }, 1400);

  async function refreshGitHub(force = false) {
    const [, , ok] = await Promise.all([D.refresh('git'), D.refresh('uptime'), D.refresh('github', force)]);
    if (ok) window.dispatchEvent(new CustomEvent('lumadock:github-stats', { detail: D.github }));
    return ok;
  }
  D.refreshGitHub = refreshGitHub;
  setTimeout(() => refreshGitHub(false), 3000);
  setInterval(() => { if (!document.hidden) refreshGitHub(false); }, 4 * 60000);

  // ---------------------------------------------------------------- news from the main process
  api.onUptimeAlert?.(a => {
    if (!a) return;
    const up = Boolean(a.ok ?? a.up);
    window.__lumadockBuddyBurst?.(up ? 'happy' : 'surprised', t(up ? 'toolPages.github.siteUp' : 'toolPages.github.siteDown', { name: a.name }), 5000, up ? '#22e05a' : '#ff3b3b');
    D.refresh('uptime');
  });
  api.onWebhookEvent?.(e => {
    if (!e) return;
    if (Array.isArray(e.logs) || e.active !== undefined) D.set('webhook', { ...D.webhook, ...e });
    else D.set('webhook', { ...D.webhook, logs: [e, ...(D.webhook.logs || [])].slice(0, 25) });
  });
  // "Scan QR" in the vault: a two-step login goes into the vault, any other code is copied.
  api.onSnipQr2fa?.(async found => {
    const text = String(found?.qrText || '').trim(), flash = window.__lumadockFlash || (() => {});
    if (!text) { flash(t('snip.qrNotFound'), 2000); return; }
    if (/^otpauth(?:-migration)?:\/\//i.test(text)) {
      let r = null; try { r = await api.totpAdd({ uri: text }); } catch (err) { r = { ok: false, error: err?.message }; }
      if (!r?.ok) { flash(r?.error || t('common.error'), 2600); return; }
      setMode('expanded'); ld.tools.open('vault', 'codes');
      ld.tools.page('vault')?.say(D.addedText(r));
      return;
    }
    await api.copyText(text); flash('QR: ' + text, 2000);
  });
  /** "Added" or, for a whole Google Authenticator export, how many came over. */
  D.addedText = r => (r.format === 'migration' ? t('snip.qrAddedMigration', { added: r.added ?? 0, skipped: r.skippedDuplicates ?? 0 }) : t('snip.qrAdded'));
})();
