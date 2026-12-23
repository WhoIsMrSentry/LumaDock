'use strict';
// Updates: is there a new version (updater.cjs: tagged releases only, installs when LumaDock quits), and what changed in each one.
// On macOS the older updater answers; its state has no `installType`.
(function (root) {
  const W = root.LumaSettings, { h, raw, t, S } = W, REPO = 'https://github.com/WhoIsMrSentry/LumaDock';
  let news = null, update = null, busy = false, newsAt = 0;

  const status = () => update?.state || update?.status || 'idle';
  const parts = v => String(v || '').replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const newer = (a, b) => { const x = parts(a), y = parts(b), i = [0, 1, 2].find(n => (x[n] || 0) !== (y[n] || 0)); return i !== undefined && (x[i] || 0) > (y[i] || 0); };
  const macRelease = () => { const latest = news?.releases?.[0]; return update && !update.installType && latest && news.version && newer(latest.tag, news.version) ? latest : null; };
  const badge = () => W.dot('news', ['available', 'available_web', 'downloading', 'ready'].includes(status()) || macRelease());

  async function load() {
    const old = Date.now() - newsAt > 5 * 60000; if (old) newsAt = Date.now();
    const [n, u] = await Promise.all([old ? S.news().catch(() => null) : news, S.updateState().catch(() => null)]);
    news = n || news || { ok: false }; if (u) update = u;
    if (!news.ok) newsAt = 0;
    badge();
  }
  const changes = r => String(r.body || '').split(/\r?\n/).filter(l => !/^\s*\**Full Changelog/i.test(l)).join('\n').trim(); // the GitHub button goes there
  /** Release notes: headings, lists, bold and code; links show as their text. Everything is escaped first. */
  function notes(md) {
    const out = []; let inList = false;
    for (const line of root.ld.esc(md).split(/\r?\n/).map(l => l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1'))) {
      const item = /^\s*[-*] (.*)/.exec(line), head = /^#{1,6} (.*)/.exec(line);
      if (Boolean(item) !== inList) { out.push(inList ? '</ul>' : '<ul>'); inList = !inList; }
      if (item) out.push(`<li>${item[1]}</li>`);
      else if (head) out.push(`<h4>${head[1]}</h4>`);
      else if (line.trim() && !/^-{3,}$/.test(line.trim())) out.push(`<p>${line}</p>`);
    }
    return raw(out.join('') + (inList ? '</ul>' : ''));
  }

  function head() {
    const s = update || {}, now = status(), version = s.currentVersion || news.version || '', mac = macRelease(), hash = news.hash ? ` · git:${news.hash}` : '';
    const button = (act, text, icon, look = 'ld-btn--primary') => h`<button type="button" class="ld-btn ${look}" data-act="${act}" ${(busy || now === 'checking') && raw('disabled')}><ld-icon name="${icon}"></ld-icon>${text}</button>`;
    const current = t('currentUpdating', { version, hash });
    let icon = 'download', tint = '#ffb35c', title, sub = current, right = '', bar = '';
    if (now === 'ready' && s.installable) { title = t('updateReadyTitle', { version: s.version }); sub = t('installsOnQuit'); right = button('install', t('restartToUpdateBtn'), 'refresh'); }
    else if (s.installable && ['downloading', 'available'].includes(now)) { const pct = Math.round(s.percent || 0); title = t('updateDownloadingTitle', { version: s.version, pct }); bar = h`<ld-progress value="${pct}" max="100"></ld-progress>`; }
    else if (['available', 'available_web'].includes(now)) { title = t('updateAvailable', { version: s.version ? 'v' + s.version : s.tag || '' }); if (s.installType) sub = t('manualUpdateHint', { type: t('installTypes')[s.installType] || s.installType }); right = h`<button type="button" class="ld-btn ld-btn--primary" data-url="${s.url || REPO + '/releases'}"><ld-icon name="download"></ld-icon>${t('downloadBtn')}</button>`; }
    else if (mac) { title = t('updateAvailable', { version: mac.tag }); right = button('check', t('updateNowBtn'), 'download'); }
    else {
      const failed = now === 'error' && s.error;
      icon = failed ? 'close' : 'done'; tint = failed ? '#ff8a8a' : '#c6e994';
      title = failed ? `LumaDock v${version}` : t('upToDateVersion', { version, hash }); sub = failed ? t('updateCheckFailed', { error: s.error }) : t('releasesOnly');
      right = button('check', t('checkUpdatesBtn'), 'refresh', '');
    }
    const beta = s.installType && s.installType !== 'mac' && typeof s.beta === 'boolean';
    return h`<div class="card" data-key="version"><div class="row row--big"><span class="tile" style="--tint:${tint}"><ld-icon name="${icon}"></ld-icon></span><div class="row__text"><b>${title}</b><small>${sub}</small>${bar}</div><div class="row__trail">${right}</div></div>
      ${beta && h`<div class="row" data-key="beta"><ld-icon class="row__icon" name="flask"></ld-icon><div class="row__text"><b>${t('betaChannel')}</b><small>${t('betaSub')}</small></div><div class="row__trail"><ld-toggle data-beta label="${t('betaChannel')}" ${s.beta && raw('checked')}></ld-toggle></div></div>`}</div>`;
  }
  const release = (r, i) => h`<article class="release ${i ? '' : 'is-latest'}" data-key="r-${r.hash || r.tag}-${i}"><header><b>${r.name || r.tag}</b>${!i && h`<span class="ld-badge">${t('newest')}</span>`}${r.beta && h`<span class="ld-badge ld-badge--warn">${t('beta')}</span>`}<small>${r.date ? new Date(r.date).toLocaleDateString(W.locale(), { day: 'numeric', month: 'long', year: 'numeric' }) : ''}</small>
    <button type="button" class="ld-btn ld-btn--ghost ld-btn--sm" data-url="${r.url || REPO}">GitHub<ld-icon name="external"></ld-icon></button></header>${changes(r) && changes(r) !== String(r.name).trim() && h`<div class="notes">${notes(changes(r))}</div>`}</article>`;

  async function check() {
    busy = true; W.draw(); W.toast(t('checkingGithubToast'));
    try {
      const r = await S.updateCheck(false);
      if (r && 'state' in r) update = r;
      if (r?.status === 'up_to_date') W.toast(t('upToDateToast', { version: r.currentVersion || news?.version || '', hash: r.hash ? ` (git: ${r.hash})` : '' }));
      else if (r?.status === 'downloading') W.toast(t('downloadingUpdate'));
      else if (r?.status === 'ready') W.toast(t('updateReady'));
      else if (r?.status === 'available_web') { W.toast(t('openingDownloadPage')); S.openUrl(r.url); }
      else if (r?.error) W.toast(t('updateCheckFailed', { error: r.error }), true);
    } catch (e) { W.toast(String(e?.message || e), true); }
    busy = false; newsAt = 0; W.load();
  }

  W.page('news', {
    load,
    view: () => (!news ? h`<p class="empty">${t('loading')}</p>` : h`${head()}<section class="block"><header class="block__head"><h2>${t('whatsNew')}</h2></header>${news.ok && news.releases?.length ? h`<div class="releases">${news.releases.map(release)}</div>`
      : h`<div class="card"><ld-empty icon="wifi" heading="${t('newsError')}"><button type="button" class="ld-btn" data-act="again">${t('retry')}</button></ld-empty></div>`}</section>`),
    async change(el) {
      if (!('beta' in el.dataset)) return;
      const s = await S.updateSetBeta(el.checked).catch(() => null); if (s) update = s;
      W.toast(t(update?.beta ? 'betaOnToast' : 'betaOffToast')); badge(); W.draw();
    },
    acts: {
      check, again: () => { newsAt = 0; W.load(); },
      async install() { busy = true; W.draw(); const r = await S.updateInstallNow().catch(e => ({ error: String(e?.message || e) })); if (!r?.ok) { busy = false; W.toast(t('updateCheckFailed', { error: r?.error || '' }), true); W.draw(); } }
    },
    start() {
      load(); // the red dot in the menu
      S.onUpdateState(s => { update = { ...update, ...s, state: s.status }; badge(); if (W.tab() === 'news') W.draw(); });
    },
    find: () => [{ key: 'version', icon: 'download', title: t('checkUpdatesBtn') }, { key: 'beta', icon: 'flask', title: t('betaChannel'), sub: t('betaSub') }]
  });
})(window);
