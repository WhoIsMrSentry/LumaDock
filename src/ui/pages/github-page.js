'use strict';
// GitHub: your year at a glance with the project you work in, pull requests and issues, what others did, builds,
// and your sites (the uptime check). The local project and the sites work without a GitHub account.
(function githubPage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html, data } = ld, raw = html.raw, api = window.lumadock;
  let adding = false;

  const gh = () => (data.github?.ok ? data.github : null);
  const link = (icon, tint, title, sub, url, trail = '') => P.row({ icon, tint, title, sub, act: 'url', id: url, trail });
  const none = text => raw(html`<p class="tk-hint gh-none">${text}</p>`);
  const column = (title, rows, empty) => raw(html`<section>${P.caps(title)}${rows.length ? P.list(rows) : none(empty)}</section>`);

  /** No account yet, GitHub does not answer, or still on its way. */
  function missing() {
    const error = data.github?.error;
    if (!data.github) return P.loading();
    if (error === 'no_username') return P.empty('github', P.$('connectTitle'), P.$('connectText'), raw(html`<button type="button" class="ld-btn ld-btn--primary" data-act="connect">${P.$('connect')}</button>`));
    return P.empty('cloud', P.$('offlineTitle'), P.$('offlineText'), raw(html`<button type="button" class="ld-btn" data-act="refresh">${P.t('common.tryAgain')}</button>`));
  }
  function project() {
    const g = data.git;
    if (!g?.available) return raw(html`<div class="gh-git">${P.caps(P.$('project'))}<p class="tk-hint">${P.$('noProject')}</p></div>`);
    const state = [g.ahead ? P.$('ahead', { count: g.ahead }) : '', g.behind ? P.$('behind', { count: g.behind }) : ''].filter(Boolean).join(' · ');
    return raw(html`<div class="gh-git">${P.caps(P.$('project'))}<b class="ld-ellipsis">${g.repo}</b><span class="gh-branch"><ld-icon name="github" size="12"></ld-icon><span class="ld-ellipsis">${g.branch}</span></span>${state ? raw(html`<small>${state}</small>`) : ''}
      <div class="gh-files" data-scroll>${g.dirty ? (g.files || []).map(f => raw(html`<div title="${f.file}"><i data-s="${f.status}">${f.status === '??' ? '+' : f.status}</i><span class="ld-ellipsis">${f.file.split(/[\\/]/).pop()}</span></div>`)) : raw(html`<small class="gh-clean"><ld-icon name="done" size="13"></ld-icon>${P.$('clean')}</small>`)}</div>${g.dirty ? raw(html`<small>${P.$('changed', { count: g.dirty })}</small>`) : ''}</div>`);
  }
  function overview() {
    const g = gh();
    if (!g) return html`<div class="tk-cols" style="--cols:1fr 236px"><section>${missing()}</section>${project()}</div>`;
    const day = d => new Date(`${d.date}T12:00:00`).toLocaleDateString(window.__lumadockLocale?.(), { day: 'numeric', month: 'long' });
    return html`<div class="gh-stats">${P.stat({ icon: 'flame', tint: '#ff9d6c', label: P.$('streak'), value: P.$('days', { count: g.currentStreak || 0 }) })}${P.stat({ icon: 'award', tint: '#ffd166', label: P.$('longest'), value: P.$('days', { count: g.longestStreak || 0 }) })}${P.stat({ icon: 'calendar', tint: '#7ee787', label: P.$('year'), value: (g.totalContributions || 0).toLocaleString(window.__lumadockLocale?.()) })}${P.stat({ icon: 'pull', tint: '#b98cff', label: P.$('openWork'), value: `${(g.prs || []).length} / ${(g.issues || []).length}` })}</div>
      <div class="tk-cols" style="--cols:1fr 236px"><section class="gh-year">${P.caps(`@${g.username}`)}<div class="gh-heat">${(g.days || []).slice(-161).map(d => raw(html`<i data-l="${d.level || 0}" title="${P.$('day', { date: day(d), count: d.count || 0 })}"></i>`))}</div></section>${project()}</div>`;
  }
  function work(g) {
    const review = (g.reviewPrs || []).map(p => link('eye', '#ffb35c', p.title, `${p.repo} #${p.number}`, p.url, raw(html`<span class="ld-badge" style="--tint:var(--ld-warn)">${P.$('review')}</span>`)));
    const mine = (g.prs || []).map(p => link('pull', '#8fd65a', p.title, `${p.repo} #${p.number}`, p.url, p.draft ? raw(html`<span class="ld-badge" style="--tint:var(--ld-text-3)">${P.$('draft')}</span>`) : ''));
    return html`<div class="tk-cols">${column(P.$('prs'), [...review, ...mine].slice(0, 20), P.$('noPrs'))}${column(P.$('issues'), (g.issues || []).slice(0, 20).map(i => link('alert', '#7fb2ff', i.title, `${i.repo} #${i.number}`, i.url)), P.$('noIssues'))}</div>`;
  }
  function activity(g) {
    const when = at => (at ? P.ago(new Date(at).getTime()) : '');
    return html`<div class="tk-cols">${column(P.$('stars'), (g.stargazers || []).slice(0, 20).map(s => link('star', '#ffd166', s.user, [s.repo, when(s.starredAt)].filter(Boolean).join(' · '), s.url)), P.$('noStars'))}
      ${column(P.$('following'), (g.followingEvents || []).slice(0, 20).map(f => link('users', '#7fb2ff', f.actor, [f.detail || f.action, f.repo, when(f.at)].filter(Boolean).join(' · '), f.url)), P.$('noFollowing'))}</div>`;
  }
  const RUN = { success: ['done', 'var(--ld-good)'], failure: ['alert', 'var(--ld-bad)'], running: ['play', 'var(--ld-warn)'], other: ['stop', 'var(--ld-text-3)'] };
  function builds(g) {
    const runs = g.workflowRuns || [];
    if (!runs.length) return P.empty('play', P.$('noBuilds'), P.$('noBuildsText'));
    return P.list(runs.slice(0, 20).map(w => {
      const state = w.status !== 'completed' ? 'running' : RUN[w.conclusion] ? w.conclusion : 'other', [icon, tint] = RUN[state];
      return link(icon, tint, `${w.repo.split('/').pop()} · ${w.name}`, [P.$('run.' + state), w.branch].filter(Boolean).join(' · '), w.url, state === 'failure' ? P.btn('explain', 'bot', P.$('explain'), { id: `${w.repo}|${w.id}`, text: true, look: 'plain' }) : '');
    }));
  }
  function sites() {
    const list = data.uptime;
    if (!list) return P.loading();
    if (!list.length) return P.empty('globe', P.$('noSites'), P.$('noSitesText'), adding ? '' : raw(html`<button type="button" class="ld-btn ld-btn--primary" data-act="add">${P.$('addSite')}</button>`));
    return P.list(list.map(u => {
      const state = u.ok === null || u.ok === undefined ? 'wait' : u.ok ? 'up' : 'down', tint = { wait: 'var(--ld-text-3)', up: 'var(--ld-good)', down: 'var(--ld-bad)' }[state];
      const sub = state === 'wait' ? P.$('site.wait') : [P.$('site.' + state), u.statusCode || '', state === 'up' ? `${u.ms} ms` : ''].filter(Boolean).join(' · ');
      return P.row({ icon: 'globe', tint, title: u.name, sub, act: 'url', id: u.url, hint: u.url, trail: raw(html`<span class="gh-beats" aria-hidden="true">${(u.history || []).map(x => raw(`<i class="${x ? '' : 'is-bad'}"></i>`))}</span>${P.btn('remove', 'trash', P.$('removeSite', { name: u.name }), { id: u.id, sure: true })}`) });
    }));
  }

  const P = ld.toolPage({
    view: 'github', tabs: ['overview', 'work', 'activity', 'builds', 'sites'], data: ['github', 'git', 'uptime'],
    tools: () => html`${P.tab === 'sites' ? raw(html`${data.uptime?.length ? P.btn('add', adding ? 'close' : 'plus', P.$(adding ? 'cancelSite' : 'addSite')) : ''}${data.uptime?.length ? P.btn('check', 'refresh', P.$('checkSites')) : ''}`) : P.btn('refresh', 'refresh', P.t('common.refresh'))}`,
    fieldKey: () => adding,
    field: () => (P.tab === 'sites' && adding ? html`<form class="ld-inline" data-form="site"><input class="ld-input" name="name" maxlength="36" style="width:170px" placeholder="${P.$('siteName')}"><input class="ld-input ld-grow" name="url" maxlength="300" required placeholder="https://"><button class="ld-btn ld-btn--primary">${P.t('common.add')}</button></form>` : ''),
    panel: () => { if (P.tab === 'overview') return overview(); if (P.tab === 'sites') return sites(); const g = gh(); return !g ? missing() : P.tab === 'work' ? work(g) : P.tab === 'activity' ? activity(g) : builds(g); },
    acts: {
      url: url => { api.openExternalUrl(url); },
      connect: () => { api.settingsOpen('connect'); },
      refresh: async () => { if (!await data.refreshGitHub(true) && gh()) P.say(P.$('offlineTitle'), true); },
      add: () => { adding = !adding; setTimeout(() => P.focus(), 0); },
      remove: async id => { const r = await P.get('uptimeDel', id); if (r) data.set('uptime', r.items || []); },
      check: async () => { const r = await P.get('uptimeCheck'); if (r) data.set('uptime', r.items || []); },
      explain: async key => { const [repo, id] = key.split('|'), r = await P.get('githubRunLog', repo, Number(id)); if (r?.summary) window.__lumadockOpenRelayWithText?.(r.summary); }
    },
    forms: {
      site: async v => {
        const url = /^https?:\/\//i.test(v.url.trim()) ? v.url.trim() : `https://${v.url.trim()}`;
        const r = await P.get('uptimeAdd', { name: v.name.trim(), url }); if (!r) return;
        adding = false; data.set('uptime', r.items || []);
      }
    },
    enter: () => { data.refreshGitHub(false); },
    leave: () => { adding = false; },
    css: `
.gh-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;flex:none;margin-bottom:10px}.gh-stats .tk-stat{padding:7px 12px}
.gh-heat{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,13px);grid-auto-columns:13px;gap:3px;justify-content:start}
.gh-heat i{border-radius:4px;background:var(--ld-surface-2)}.gh-heat i[data-l="1"]{background:#1e4a2b}.gh-heat i[data-l="2"]{background:#2c7a43}.gh-heat i[data-l="3"]{background:#42ad5d}.gh-heat i[data-l="4"]{background:#7ee787}
.gh-heat i:hover{box-shadow:0 0 0 1.5px var(--ld-text-2)}.gh-none{padding:6px 3px}
.gh-git{padding:9px 13px;border-radius:var(--ld-radius-md);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1);gap:3px!important;font-size:var(--ld-fs-sm)}.gh-git .tk-caps{padding:0}
.gh-git>b{color:var(--ld-text-strong);font-size:var(--ld-fs-md)}.gh-git small{color:var(--ld-text-3);font-size:var(--ld-fs-xs)}.gh-branch{display:flex;align-items:center;gap:5px;color:var(--ld-accent);font-size:var(--ld-fs-xs)}
.gh-files{flex:1 1 0;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:2px;margin:3px 0 5px}.gh-files>div{display:flex;gap:7px;align-items:center;color:var(--ld-text-2);font-size:var(--ld-fs-xs);flex:none}.gh-files i{flex:none;width:12px;font:600 11px var(--ld-font-mono);color:var(--ld-warn)}.gh-files i[data-s="??"],.gh-files i[data-s="A"]{color:var(--ld-good)}.gh-files i[data-s="D"]{color:var(--ld-bad)}
.gh-clean{display:flex;align-items:center;gap:5px}.gh-clean ld-icon{color:var(--ld-good)}
.gh-beats{display:flex;gap:2px;margin-right:4px}.gh-beats i{width:4px;height:14px;border-radius:2px;background:var(--ld-good);opacity:.75}.gh-beats i.is-bad{background:var(--ld-bad)}`
  });
})();
