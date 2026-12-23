'use strict';
// Home: your character, what your AI did, and GitHub. Connections (which AIs LumaDock follows) are read here for every page that needs them.
(function (root) {
  const W = root.LumaSettings, { h, t, gt, S } = W;

  // ---------------------------------------------------------------- the AIs: colour, icon, and what they are doing now
  const AIS = {
    claudecode: { tint: '#d97757', icon: 'terminal' }, codex: { tint: '#5b9bff', icon: 'devtools' }, gemini: { tint: '#8ab4ff', icon: 'sparkles' }, cursor: { tint: '#b983ff', icon: 'command' },
    claude: { tint: '#e8a87c', icon: 'chat' }, chatgpt: { tint: '#2fc79a', icon: 'chat' }, webMonitor: { tint: '#7ab8ff', icon: 'monitor' },
    agentTools: { tint: '#ffd166', icon: 'smile' }
  };
  const BY_NAME = { 'Claude Code': 'claudecode', Codex: 'codex', 'Gemini CLI': 'gemini', 'Cursor Agent': 'cursor', Claude: 'claude', ChatGPT: 'chatgpt' };
  const AI = W.ai = {
    all: null,
    of: id => AIS[id] || { tint: '#aab0bc', icon: 'bot' },
    name: id => (t('cx.' + id) || [id])[0],
    about: id => (t('cx.' + id) || [])[1] || '',
    on: id => Boolean(AI.all?.list?.find(c => c.id === id)?.on),
    async load() {
      AI.keep(await S.connections().catch(() => null));
    },
    keep(next) {
      if (!next?.list) return;
      AI.all = next;
      W.dot('connect', !next.list.some(c => c.on && !c.soon) && !next.ollama?.on);
      W.dot('ai', !AI.on('claudecode') && !AI.on('codex') && !next.ollama?.on);
    },
    tile: (id, off = false, small = false) => h`<span class="tile ${small ? 'tile--sm' : ''} ${off ? 'is-off' : ''}" style="--tint:${AI.of(id).tint}"><ld-icon name="${AI.of(id).icon}"></ld-icon></span>`,
    /** What it is doing: a coloured word. */
    state: c => h`<span class="state state--${c.state}">${t('agentState.' + (c.state in t('agentState') ? c.state : 'ready'))}</span>`
  };

  // ---------------------------------------------------------------- the page
  let home = null, github = null, githubAt = 0, query = '';
  async function load() {
    const now = Date.now(), due = now - githubAt > 60000;
    if (due) { githubAt = now; S.github?.summary?.().then(g => { github = g; if (W.tab() === 'home') W.draw(); }).catch(() => {}); } // may take a moment: the page does not wait for it
    const [mine] = await Promise.all([S.home().catch(() => null), AI.load(), W.get({ kind: 'look' })]);
    if (mine) home = mine;
  }

  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  function dayName(at) {
    const ago = Math.round((new Date(new Date().toDateString()) - new Date(new Date(at).toDateString())) / 864e5);
    return ago === 0 ? t('today') : ago === 1 ? t('yesterday') : new Date(at).toLocaleDateString(W.locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  }
  function streak(jobs) { // days in a row with at least one finished job, up to today
    const days = new Set(jobs.map(j => new Date(j.at).toDateString())), d = new Date(); let n = 0;
    while (days.has(d.toDateString())) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  const files = n => t(n === 1 ? 'filesOne' : 'files', { count: n });
  const took = s => (s >= 60 ? t('minsShort', { m: Math.round(s / 60) }) : t('secsShort', { s }));

  function hero(on) {
    const hour = new Date().getHours(), part = hour < 6 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
    return h`<section class="hero"><div class="hero__face"><img class="face" alt=""></div><div class="hero__text"><h1>${t('greetings.' + part, { name: home.user ? ', ' + home.user : '' })}</h1><p>${t('helloSub')}</p>
      <div class="agents">${on.length ? on.map(c => h`<span class="agent" data-key="a-${c.id}">${AI.tile(c.id, false, true)}<b>${AI.name(c.id)}</b>${AI.state(c)}</span>`)
        : h`<button type="button" class="ld-btn ld-btn--primary" data-goto="connect"><ld-icon name="link"></ld-icon>${t('setupTitle')}</button>`}</div></div></section>`;
  }
  const kpi = (icon, tint, n, label) => h`<div class="kpi"><span class="tile" style="--tint:${tint}"><ld-icon name="${icon}"></ld-icon></span><div><b>${n}</b><small>${label}</small></div></div>`;
  function heat() {
    if (!github?.ok || !github.days?.length) return '';
    const facts = [`${github.totalContributions || 0} ${t('ghContributions')}`, `${(github.prs || []).length} PR`, `${(github.issues || []).length} issue`];
    return h`<section class="block" data-key="github"><header class="block__head"><h2>GitHub · ${github.username || ''}</h2><p>${facts.join(' · ')}</p></header>
      <div class="card heat">${github.days.slice(-182).map(d => h`<i data-lv="${d.level || 0}" title="${d.date}: ${d.count || 0}"></i>`)}</div></section>`;
  }
  function jobs(all) {
    const q = query.toLocaleLowerCase(W.locale()), list = all.filter(j => !q || `${j.prompt} ${j.said || ''} ${j.project} ${j.name}`.toLocaleLowerCase(W.locale()).includes(q)).slice(0, 60);
    if (!list.length) return h`<div class="card"><ld-empty icon="${all.length ? 'search' : 'clock'}" heading="${t(all.length ? 'noneFound' : 'noHistoryYet')}" text="${all.length ? '' : t('noHistory')}"></ld-empty></div>`;
    const days = []; for (const j of list) { const last = days.at(-1); if (last && sameDay(last[0].at, j.at)) last.push(j); else days.push([j]); }
    return days.map(day => h`<p class="day">${dayName(day[0].at)}</p><div class="card">${day.map(j => h`<div class="job">${AI.tile(BY_NAME[j.name], false, true)}<div><p>${j.prompt}</p>${j.said && h`<p class="job__said">${j.said}</p>`}<small>${[new Date(j.at).toLocaleTimeString(W.locale(), { hour: '2-digit', minute: '2-digit' }), j.name, j.project, j.files && files(j.files), j.seconds && took(j.seconds)].filter(Boolean).join(' · ')}</small></div><span class="state state--${j.result}">${gt('status.' + j.result)}</span></div>`)}</div>`);
  }

  W.page('home', {
    load,
    view() {
      if (!home) return h`<p class="empty">${t('loading')}</p>`;
      const all = home.history || [], on = (AI.all?.list || []).filter(c => c.on && !c.soon), today = all.filter(j => sameDay(j.at, Date.now())).length;
      const days = github?.ok ? h`${kpi('flame', '#ffb35c', github.currentStreak || 0, `${t('statGhStreak')} · ${t('statLongest')} ${github.longestStreak || 0}`)}` : kpi('flame', '#ffb35c', streak(all), t('statStreak'));
      return h`${hero(on)}<div class="kpis">${kpi('done', '#c6e994', W.info().done ?? 0, t('statDone'))}${kpi('calendar', '#8fb8ff', today, t('statToday'))}${days}</div>
        ${heat()}
        <section class="block" data-key="history"><header class="block__head"><h2>${t('history')}</h2>${all.length > 5 && h`<label class="find"><ld-icon name="search"></ld-icon><input class="ld-input" id="histSearch" type="search" placeholder="${t('searchHistory')}" autocomplete="off" spellcheck="false"></label>`}</header>${jobs(all)}</section>
        <div class="tip" data-key="guide"><ld-icon name="walk"></ld-icon><div><b>${t('guideTitle')}</b><p>${t('guideText')}</p></div><button type="button" class="ld-btn" data-act="guide">${t('guideStart')}</button></div>
        <div class="tip" data-key="tip"><ld-icon name="wave"></ld-icon><div><b>${t('buddyTitle')}</b><p>${t('buddyText')}</p></div></div>`;
    },
    input: el => { if (el.id === 'histSearch') { query = el.value.trim(); W.draw(); } },
    acts: { guide: () => W.get({ kind: 'demo', id: 'guide' }) },
    leave: () => { query = ''; },
    start: () => AI.load(), // the red dots in the menu
    find: () => [{ key: 'guide', title: t('guideTitle'), icon: 'walk', sub: t('guideText') }, { key: 'history', title: t('history'), icon: 'clock', sub: t('searchHistory') }]
  });
})(window);
