'use strict';
// The AI section: who is working (left, with the character under it), the conversation, and what needs your OK.
// ai-monitor-ui.js keeps the data and talks to the main process; this file only shows it:
//   const page = ld.aiPage.mount(root, ctl);  page.update();
//
// Nothing is rebuilt as a whole. Each part is replaced only when its own content changed, and open requests are
// kept as elements by their id, so an update from another session never pulls a button away under your finger.
(function aiPage() {
  const ld = (window.ld ||= {});
  const { html } = ld;
  const raw = html.raw;

  function mount(root, ctl) {
    const t = ctl.t, tn = ctl.tn;
    root.classList.add('ld');
    root.innerHTML = `<div class="ai">
      <aside class="ai-rail" data-rail></aside>
      <section class="ai-main">
        <header class="ai-head" data-head></header>
        <div class="ai-feed"><div class="ai-feed__in" data-feed></div></div>
        <div class="ai-requests" data-requests hidden><div class="ai-batch" data-batch hidden></div><div class="ai-list" data-list></div></div>
        <div class="ai-form" data-form hidden></div>
        <p class="ai-error" data-error role="alert" hidden></p>
        <footer class="ai-foot" data-foot></footer>
        <div class="ai-menu" data-menu role="menu" hidden></div>
        <div class="ai-menu ai-use" data-use role="group" hidden></div>
      </section></div>`;
    const $ = name => root.querySelector(`[data-${name}]`);
    const el = { rail: $('rail'), head: $('head'), feed: $('feed'), requests: $('requests'), batch: $('batch'), list: $('list'), form: $('form'), error: $('error'), foot: $('foot'), menu: $('menu'), use: $('use') };
    const last = new Map();
    /** Replace a part only when its HTML changed. */
    function patch(name, markup) {
      if (last.get(name) === markup) return false;
      last.set(name, markup); el[name].innerHTML = markup; el[name].hidden = !markup;
      return true;
    }

    const short = (kind, what) => !what ? '' : ['read', 'edit'].includes(kind) ? what.split(/[\\/]/).pop() : what.replace(/\s+/g, ' ');
    const KIND_ICON = { read: 'file', edit: 'note', run: 'terminal', search: 'search', web: 'link', agent: 'bot', other: 'sparkles' };
    const ico = (name, size = 14) => raw(html`<ld-icon name="${name}" size="${size}"></ld-icon>`);
    const clock = sec => (sec < 60 ? ld.num.seconds(sec, 0) : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    const stateOf = p => (p.permission ? 'question' : p.state);

    // ---------------------------------------------------------------- left: the agents
    function rail(p) {
      const shown = ctl.providers().filter(q => q.connected || q.hooksInstalled || q.provider === p?.provider);
      return html`${shown.map(q => raw(html`<button type="button" class="ai-agent" data-act="select" data-id="${q.provider}" aria-pressed="${q.provider === p?.provider}">
          <span class="ld-dot ${ctl.busy(q) ? 'is-busy' : ''}" style="--tint:${q.connected ? ctl.colourOf(stateOf(q)) : 'var(--ld-text-4)'}"></span>
          <span class="ai-agent__text"><b>${q.name}</b><small>${q.connected ? ctl.stateLabel(stateOf(q)) : t('status.notConnected')}</small></span>
          ${(q.pending || []).length ? raw(html`<span class="ld-badge" style="--tint:var(--ld-warn)">${q.pending.length}</span>`) : ''}</button>`))}
        <button type="button" class="ai-agent ai-agent--quiet" data-act="chat">${ico('chat')}<span class="ai-agent__text"><b>${t('aiPage.chat')}</b></span></button>
        <button type="button" class="ai-agent ai-agent--quiet" data-act="connect-app">${ico('plus')}<span class="ai-agent__text"><b>${t('aiPage.connect')}</b></span></button>`;
    }

    // ---------------------------------------------------------------- header
    function head(p) {
      if (!p) return '';
      const st = stateOf(p), several = new Set((p.pending || []).map(r => r.sessionId)).size > 1; // requests of several projects: no single title
      const project = !several && p.source?.title && p.source.title !== t('monitor.session.noActiveSession') ? p.source.title : '';
      const timer = ctl.busy(p) ? raw(html`<span class="ld-num" data-timer data-base="${p.elapsed || 0}" data-at="${ctl.receivedAt()}">${clock(p.elapsed || 0)}</span>`) : '';
      return html`<div class="ai-title ld-ellipsis">${project || p.name}${project ? raw(html` <span>${p.name}</span>`) : ''}</div>
        ${p.connected ? raw(html`<span class="ai-state" style="--tint:${ctl.colourOf(st)}"><i class="${ctl.busy(p) ? 'is-busy' : ''}"></i>${ctl.stateLabel(st)}${timer}</span>`) : ''}
        ${p.connected && p.agent === 'claude' ? raw(html`<button type="button" class="ld-chip" data-act="model-menu" aria-haspopup="menu" title="${t('monitor.modelPickerTitle')}">${ico('sparkles', 12)}${modelName(p)}</button>`) : ''}
        ${p.connected && p.spending ? raw(html`<button type="button" class="ld-chip" data-act="use-menu" aria-expanded="${useOpen}" title="${t('aiPage.use.title')}">${ico('gauge', 12)}<span class="ld-num">${p.spending.week.at(-1).cost ? money(p.spending.week.at(-1).cost) : t('aiPage.use.title')}</span></button>`) : ''}
        ${p.canJump ? raw(html`<button type="button" class="ld-chip" data-act="jump" title="${t('monitor.bringWindowFront', { name: p.name })}">${ico('terminal', 12)}${t('monitor.toTerminal')}</button>`) : ''}`;
    }
    const MODELS = ['default', 'opus', 'sonnet', 'haiku', 'opusplan'];
    const NAMES = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', opusplan: 'Opus plan' };
    const modelName = p => { const m = p.model || 'default'; return m === 'default' ? t('monitor.modelDefault') : NAMES[m] || String(m).replace(/^custom:/, ''); };
    let menuOpen = false;
    function menu(p) {
      if (!menuOpen || !p?.connected) return '';
      const now = p.model || 'default';
      return html`<div class="ld-caps">${t('monitor.modelPickerQuestion')}</div>
        ${MODELS.map(m => raw(html`<button type="button" role="menuitemradio" aria-checked="${m === now}" data-act="model" data-id="${m}"><b>${m === 'default' ? t('monitor.modelDefault') : NAMES[m]}</b><small>${t('monitor.models.' + m)}</small></button>`))}
        <p>${p.modelNow ? `${t('monitor.currentlyActive')}: ${p.modelNow} · ` : ''}${t('monitor.modelNewSessionHint')}: <code>/model</code></p>`;
    }

    // ---------------------------------------------------------------- what it used: the limits, and the cost of the last seven days
    let useOpen = false;
    const { money } = ld.num;
    const dateOf = day => new Date(day + 'T12:00:00');
    function resets(w) { // today: the time. Later: also the day.
      if (!w.resetsAt) return '';
      const at = new Date(w.resetsAt * 1000), far = at.getTime() - Date.now() > 20 * 3600000;
      return t('aiPage.use.resets', { time: at.toLocaleString(ctl.loc(), { ...(far ? { weekday: 'long' } : {}), hour: '2-digit', minute: '2-digit' }) });
    }
    /** The day above the bars: today, or the one you point at. */
    function dayLine(week, i) {
      const d = week[i], lines = d.added || d.removed ? t('aiPage.use.lines', { added: d.added.toLocaleString(ctl.loc()), removed: d.removed.toLocaleString(ctl.loc()) }) : '';
      return html`<span>${i === week.length - 1 ? t('aiPage.use.today') : dateOf(d.day).toLocaleDateString(ctl.loc(), { weekday: 'long', day: 'numeric', month: 'long' })}</span><b class="ld-num">${money(d.cost)}</b><small>${lines}</small>`;
    }
    function use(p) {
      if (!useOpen || !p?.connected || !p.spending) return '';
      const { week, total, projects } = p.spending, u = p.usage || {}, most = Math.max(...week.map(d => d.cost)), last = week.length - 1;
      const limit = (label, w) => (w ? raw(html`<div class="ai-use__limit"><span>${label}</span><ld-progress value="${w.used}" max="100" tint="${ctl.ringColour(w.used)}"></ld-progress><b class="ld-num">${t('live.pct', { n: w.used })}</b><small>${resets(w)}</small></div>`) : '');
      const bars = () => raw(html`<div class="ai-use__day" data-day>${raw(dayLine(week, last))}</div>
          <div class="ai-use__bars">${week.map((d, i) => raw(html`<div class="ai-use__bar ${i === last ? 'is-on' : ''}" tabindex="0" role="img" data-bar="${i}" aria-label="${dateOf(d.day).toLocaleDateString(ctl.loc(), { weekday: 'long', day: 'numeric', month: 'long' })}: ${money(d.cost)}"><i style="height:${d.cost ? Math.max(4, Math.round((d.cost / most) * 100)) : 0}%"></i><small>${dateOf(d.day).toLocaleDateString(ctl.loc(), { weekday: 'short' })}</small></div>`))}</div>`);
      return html`<section><div class="ld-caps">${t('aiPage.use.limits')}</div>
          ${u.fiveHour || u.sevenDay ? raw(html`${limit(t('aiPage.use.five'), u.fiveHour)}${limit(t('aiPage.use.weekly'), u.sevenDay)}`) : raw(html`<p>${t('aiPage.use.noLimits')}</p>`)}
          ${total ? raw(html`<div class="ld-caps">${t('aiPage.use.week')}</div><div class="ai-use__row"><span>${t('aiPage.use.all')}</span><b class="ld-num">${money(total)}</b></div>
            ${projects.length > 1 ? projects.map(x => raw(html`<div class="ai-use__row is-part"><span class="ld-ellipsis">${x.name}</span><b class="ld-num">${money(x.cost)}</b></div>`)) : ''}`) : ''}</section>
        <section><div class="ld-caps">${t('aiPage.use.cost')}</div>${total ? bars() : raw(html`<p>${t('aiPage.use.none')}</p>`)}${total ? raw(html`<p>${t('aiPage.use.note')}</p>`) : ''}</section>`;
    }
    function pointAt(i) {
      const week = ctl.current()?.spending?.week, line = el.use.querySelector('[data-day]'); if (!week?.[i] || !line) return;
      line.innerHTML = dayLine(week, i);
      for (const bar of el.use.querySelectorAll('[data-bar]')) bar.classList.toggle('is-on', Number(bar.dataset.bar) === i);
    }

    // ---------------------------------------------------------------- the conversation
    const claude = (inner, tone = '') => raw(`<div class="ai-msg ${tone}">${inner}</div>`);
    function feed(p) {
      if (!p) return '';
      if (p.kind !== 'hooks') return chatFeed(p);
      if (!p.connected) return offline(p);
      const out = [], st = stateOf(p);
      if (p.prompt) out.push(raw(html`<div class="ai-msg is-me">${p.prompt}</div>`));
      const steps = (p.steps || []).slice(-6);
      if (steps.length) out.push(raw(html`<div class="ai-steps">${steps.map(s => raw(html`<div class="ai-step is-${s.state}">${ico(KIND_ICON[s.kind] || 'sparkles', 13)}<em>${t(`tools.${s.state === 'running' ? 'now' : 'past'}.${s.kind || 'other'}`)}</em><small class="ld-ellipsis">${short(s.kind, s.what)}</small>${s.state === 'running' ? raw('<span class="ai-spin"></span>') : ico(s.state === 'failed' ? 'close' : 'check', 12)}</div>`))}</div>`));
      const open = p.ask || p.plan || (p.pending || []).length;
      if (!open) {
        if (st === 'question') out.push(claude(ctl.md(p.question || p.lastMessage || t('monitor.claudeNeedsYouTerminal')), 'is-ask'));
        else if (st === 'done' && p.lastMessage) out.push(claude(ctl.md(p.lastMessage)));
        else if (st === 'error' || st === 'stopped') out.push(claude(html`<b>${p.detail || ctl.stateLabel(st)}</b><br><span class="ld-muted">${t('monitor.checkTerminalError')}</span>`, 'is-bad'));
        else if (ctl.busy(p)) {
          const step = steps.filter(s => s.state === 'running').pop();
          out.push(claude(html`<span class="ai-dots"><i></i><i></i><i></i></span><span class="ld-muted">${step && !short(step.kind, step.what) ? t('tools.now.' + (step.kind || 'other')) : step ? t('monitor.stepNow', { doing: t('tools.now.' + (step.kind || 'other')), what: short(step.kind, step.what) }) : t('monitor.claudeWorkingShort')}</span>`, 'is-typing'));
        }
        if (['done', 'error', 'stopped', 'question'].includes(st)) out.push(raw(summary(p)));
      }
      if (!out.length) out.push(...history(p));
      if (!out.length) return html`<ld-empty icon="terminal" heading="${t('monitor.noConversation')}" text="${t('monitor.typeSomethingIn', { name: p.name })}"></ld-empty>`;
      return out.map(x => x.value).join('');
    }
    function summary(p) {
      const n = p.stats || {}, look = (n.search || 0) + (n.web || 0);
      const chips = [['edit', n.edit, 'filesEdited'], ['read', n.read, 'filesRead'], ['run', n.run, 'commands'], ['search', look, 'searches']].filter(c => c[1]);
      return html`<div class="ai-summary">${chips.length ? chips.map(([k, c, key]) => raw(html`<span>${ico(KIND_ICON[k], 12)}${tn('monitor.' + key, c)}</span>`)) : raw(html`<span>${t('monitor.noFilesTouched')}</span>`)}
        ${(p.files || []).map(f => raw(html`<code>${f}</code>`))}</div>`;
    }
    function history(p) {
      const list = ctl.history().filter(h => (h.agent || 'claude') === (p.agent || 'claude')).slice(0, 8).reverse();
      if (!list.length) return [];
      const when = at => { const d = new Date(at), today = new Date().toDateString() === d.toDateString(); return (today ? '' : d.toLocaleDateString(ctl.loc(), { day: 'numeric', month: 'short' }) + ' · ') + d.toLocaleTimeString(ctl.loc(), { hour: '2-digit', minute: '2-digit' }); };
      const icon = { done: 'check', question: 'chat', error: 'close' };
      return [raw(html`<div class="ld-caps ai-caps">${t('monitor.recentActivity', { name: p.name })}</div>`), ...list.map(h => raw(html`<div class="ai-past is-${h.result}">${ico(icon[h.result] || 'clock', 13)}<span class="ai-past__text"><b class="ld-ellipsis">${h.prompt}</b>${h.said ? raw(html`<span class="ld-ellipsis">${h.said}</span>`) : ''}</span><small>${[when(h.at), h.project, h.files ? tn('monitor.files', h.files) : ''].filter(Boolean).join(' · ')}</small></div>`))];
    }
    function offline(p) {
      const missing = p.agent === 'codex' && p.available === false;
      const text = missing ? t('monitor.codexMissingBody') : p.error || (p.hooksInstalled ? t('monitor.connectedWaiting') : t(p.agent === 'codex' ? 'monitor.seeActivityCodex' : 'monitor.seeActivityClaude'));
      return html`<ld-empty icon="ai" heading="${missing ? t('monitor.codexMissingTitle') : t('monitor.seeActivityTitle', { name: p.name })}" text="${text}">${missing || p.hooksInstalled ? '' : raw(html`<button type="button" class="ld-btn ld-btn--primary" data-act="connect-app">${t('monitor.connectInApp')}</button>`)}</ld-empty>`;
    }
    // ChatGPT / Claude in a browser or desktop window (Windows only).
    function chatFeed(p) {
      const w = ctl.windows();
      if (w.choosing) return html`<p class="ld-muted">${t('monitor.chooseWindowHint', { name: p.name })}</p>
        <div class="ai-windows">${w.list.length ? w.list.map((win, i) => raw(html`<ld-row icon="monitor" heading="${win.title}" sub="${win.process}" interactive data-act="window" data-id="${i}"></ld-row>`)) : raw(html`<p class="ld-muted">${t('monitor.noSuitableWindow')}</p>`)}</div>
        <div class="ld-inline"><button type="button" class="ld-btn" data-act="launch">${t('monitor.openApp', { name: p.name })}</button><button type="button" class="ld-btn" data-act="scan">${t('common.refresh')}</button><button type="button" class="ld-btn ld-btn--ghost" data-act="stop-choosing">${t('common.back')}</button></div>`;
      if (p.soon) return html`<ld-empty icon="clock" heading="${t('monitor.browserSoonTitle', { name: p.name })}" text="${t('monitor.browserSoonBody', { name: p.name })}"></ld-empty>`;
      if (!p.connected) return html`<ld-empty icon="ai" heading="${t('monitor.followWithRobo', { name: p.name })}" text="${t('monitor.enableInConnections', { name: p.name })}"><button type="button" class="ld-btn ld-btn--primary" data-act="connect-app">${t('monitor.openConnections')}</button></ld-empty>`;
      const hint = { done: 'replyReadyInChat', ready: 'readyInChatFollow', unavailable: 'unavailableWindowHint' }[p.state] || (ctl.busy(p) ? 'busyKeepOpen' : 'openChatCheck');
      return (p.state === 'question' ? claude(ctl.md(p.question), 'is-ask') : claude(html`${p.detail || ''}<br><span class="ld-muted">${t('monitor.' + hint)}</span>`)).value
        + html`<div class="ld-inline"><button type="button" class="ld-btn" data-act="launch">${t('monitor.openChatBtn')}</button><button type="button" class="ld-btn ld-btn--ghost" data-act="choose">${t('common.reconnect')}</button><button type="button" class="ld-btn ld-btn--ghost" data-act="disconnect">${t('common.disconnect')}</button></div>`;
    }

    // ---------------------------------------------------------------- what needs your OK
    let listAt = 0; // when the list last moved: a click right after that was meant for what stood there before
    function requestCard(r) {
      const card = document.createElement('article');
      card.className = `ai-req is-${r.level}`; card.dataset.req = r.id; card.dataset.session = r.sessionId;
      card.innerHTML = html`<div class="ai-req__head">${ico(r.level === 'danger' ? 'shield' : r.level === 'review' ? 'eye' : 'check', 15)}<b class="ld-ellipsis">${r.tool}</b>
          ${r.reason ? raw(html`<span class="ld-badge" style="--tint:var(--ld-${r.level === 'danger' ? 'bad' : 'warn'})">${t('monitor.risk.' + r.reason)}</span>`) : ''}
          <span class="ld-grow"></span><small class="ld-muted ld-ellipsis">${r.project}</small></div>
        ${r.full || r.what ? raw(html`<pre class="ai-code" tabindex="0" title="${[r.tool, r.project].filter(Boolean).join(' · ')}">${r.level === 'ok' ? raw(html`<i>${[r.project, r.run ? '' : r.tool].filter(Boolean).join(' · ')}</i> `) : ''}${r.full || r.what}</pre>`) : ''}
        ${r.cut ? raw(html`<p class="ld-muted">${t('aiPage.cut')}</p>`) : ''}
        <div class="ai-req__row"><button type="button" class="ld-btn" data-act="deny">${t('monitor.deny')}</button>
          ${r.level === 'danger' ? raw(html`<ld-hold label="${t('aiPage.hold')}"></ld-hold>`) : raw(html`<button type="button" class="ld-btn ld-btn--primary" data-act="allow">${t('monitor.allow')}</button>`)}</div>`;
      return card;
    }
    function requests(p) {
      const list = p?.kind === 'hooks' && p.connected && !p.ask && !p.plan ? p.pending || [] : [];
      const have = new Map([...el.list.children].map(c => [c.dataset.req, c])), want = new Set(list.map(r => r.id));
      let moved = false;
      for (const [id, card] of have) if (!want.has(id)) { card.remove(); moved = true; }
      for (const r of list) if (!have.has(r.id)) { el.list.append(requestCard(r)); moved = true; } // oldest first
      if (moved) listAt = performance.now();
      el.requests.hidden = !list.length;
      const easy = list.filter(r => r.level === 'ok'), rest = list.length - easy.length;
      patch('batch', easy.length < 2 ? '' : html`<span class="ld-grow">${t('aiPage.waiting', { n: list.length })}${rest ? raw(html` <small class="ld-muted">${t('aiPage.apart', { n: rest })}</small>`) : ''}</span>
        <button type="button" class="ld-btn ld-btn--primary ld-btn--sm" data-act="allow-many" data-ids="${easy.map(r => r.id).join(' ')}">${t('aiPage.allowThese', { n: easy.length })}</button>`);
      return list.length;
    }

    // A question with options, or a plan.
    let askKey = '', picks = {}, typed = {};
    function form(p) {
      if (p?.plan) return html`<div class="ld-caps">${t('monitor.plan')}</div><div class="ai-plan">${raw(ctl.md(p.plan))}</div>
        <div class="ld-inline"><input class="ld-input ld-grow" data-typed="plan" maxlength="4000" placeholder="${t('monitor.whatShouldChange')}"><button type="button" class="ld-btn" data-act="plan-no">${t('monitor.adjust')}</button><button type="button" class="ld-btn ld-btn--primary" data-act="plan-ok">${t('monitor.approve')}</button></div>`;
      if (!p?.ask) return '';
      return html`${p.ask.map((q, qi) => raw(html`<fieldset class="ai-ask"><legend>${q.header ? raw(html`<span class="ld-badge">${q.header}</span> `) : ''}${q.question}${q.multiSelect ? raw(html` <small class="ld-muted">${t('monitor.pickMultiple')}</small>`) : ''}</legend>
        <div class="ai-options">${q.options.map((o, oi) => raw(html`<button type="button" class="ai-option" aria-pressed="${(picks[qi] || []).includes(o.label)}" data-act="pick" data-q="${qi}" data-id="${oi}" title="${o.description}"><b>${o.label}</b>${o.description ? raw(html`<small>${o.description}</small>`) : ''}</button>`))}</div>
        <div class="ld-inline"><input class="ld-input ld-grow" data-typed="${qi}" maxlength="2000" placeholder="${t('monitor.orTypeOwnAnswer')}">${qi === p.ask.length - 1 ? raw(html`<button type="button" class="ld-btn ld-btn--primary" data-act="answer">${t('common.send')}</button>`) : ''}</div></fieldset>`))}`;
    }
    const sendAnswers = p => {
      const answers = {};
      p.ask.forEach((q, i) => { answers[q.question] = (typed[i] || '').trim() || (q.multiSelect ? picks[i] || [] : (picks[i] || [])[0] || ''); });
      ctl.call('aiMonitorHooksAnswer', p.sessionId, answers);
    };

    // ---------------------------------------------------------------- footer: your reply, or the limits
    function foot(p, waiting) {
      if (!p?.connected) return '';
      if (p.canReply && !waiting) return html`<textarea class="ld-input ld-grow" rows="1" data-reply maxlength="5000" placeholder="${p.state === 'question' ? t('monitor.yourAnswer') : t('monitor.typeForClaude')}" aria-label="${t('monitor.messageToClaude')}"></textarea><button type="button" class="ld-btn ld-btn--primary ld-btn--icon" data-act="reply" aria-label="${t('common.send')}" title="${t('monitor.sendWithEnter')}"><ld-icon name="chevronRight"></ld-icon></button>`;
      if (p.kind !== 'hooks') return '';
      const u = p.usage || {}, at = s => new Date(s * 1000).toLocaleTimeString(ctl.loc(), { hour: '2-digit', minute: '2-digit' });
      const meter = (label, w) => (w ? raw(html`<span class="ai-meter" title="${w.resetsAt ? t('monitor.resetsAt', { time: at(w.resetsAt) }) : ''}">${label}<ld-progress value="${w.used}" max="100" tint="${ctl.ringColour(w.used)}"></ld-progress><b class="ld-num">${ld.num.pct(w.used)}</b></span>`) : '');
      const spent = [p.tokens ? `${p.tokens >= 1000 ? ld.num.n(p.tokens / 1000, 1) + 'k' : p.tokens} tok` : '', Number.isFinite(p.costUsd) ? ld.num.money(p.costUsd) : ''].filter(Boolean).join(' · ');
      return html`<span class="ld-grow ld-ellipsis">${waiting ? '' : ctl.busy(p) ? t('monitor.claudeWorkingHint') : p.state === 'done' ? t('monitor.keepGoingTerminal') : ''}</span>${spent ? raw(html`<span class="ld-num">${spent}</span>`) : ''}${meter(t('monitor.fiveHour'), u.fiveHour)}${meter(t('monitor.week'), u.sevenDay)}`;
    }

    // ---------------------------------------------------------------- update
    function update() {
      const p = ctl.current(), waiting = requests(p);
      const keyNow = p?.ask ? p.sessionId + JSON.stringify(p.ask) : p?.plan ? p.sessionId + p.plan : '';
      if (keyNow !== askKey) { askKey = keyNow; picks = {}; typed = {}; }
      patch('rail', rail(p)); patch('head', head(p)); patch('menu', menu(p)); patch('use', use(p));
      patch('feed', feed(p));
      if (patch('form', form(p))) for (const input of el.form.querySelectorAll('[data-typed]')) input.value = typed[input.dataset.typed] || '';
      if (patch('foot', foot(p, waiting || p?.ask || p?.plan))) { const box = el.foot.querySelector('[data-reply]'); if (box) box.value = ctl.draft(); }
      patch('error', ld.esc(ctl.error()));
      root.classList.toggle('is-pending', ctl.pending());
      el.feed.parentElement.hidden = Boolean(waiting || p?.ask || p?.plan) && !(p?.steps || []).length && !p?.prompt;
    }
    setInterval(() => { for (const x of root.querySelectorAll('[data-timer]')) x.textContent = clock(Number(x.dataset.base) + Math.floor((Date.now() - Number(x.dataset.at)) / 1000)); }, 1000);

    // ---------------------------------------------------------------- clicks
    const requestOf = node => { const c = node.closest('[data-req]'); return c && { requestId: c.dataset.req, sessionId: c.dataset.session }; };
    const settled = () => performance.now() - listAt > 450;
    const acts = {
      select: b => { menuOpen = useOpen = false; ctl.select(b.dataset.id); },
      chat: () => ctl.openChat(), 'connect-app': () => ctl.openConnections(),
      jump: () => ctl.call('aiMonitorHooksJump', ctl.current()?.sessionId),
      'model-menu': () => { menuOpen = !menuOpen; useOpen = false; update(); },
      'use-menu': () => { useOpen = !useOpen; menuOpen = false; update(); },
      model: b => { menuOpen = false; ctl.call('aiMonitorHooksModel', b.dataset.id); },
      allow: b => { const r = requestOf(b); if (r && settled()) ctl.call('aiMonitorHooksDecide', r.sessionId, 'allow', { requestId: r.requestId }); },
      deny: b => { const r = requestOf(b); if (r && settled()) ctl.call('aiMonitorHooksDecide', r.sessionId, 'deny', { requestId: r.requestId }); },
      'allow-many': b => { if (settled()) ctl.call('aiMonitorHooksDecideMany', b.dataset.ids.split(' ')); }, // exactly the ids this button counted
      pick: b => {
        const p = ctl.current(), qi = Number(b.dataset.q), q = p?.ask?.[qi]; if (!q) return;
        const label = q.options[Number(b.dataset.id)].label, list = picks[qi] || [];
        picks[qi] = q.multiSelect ? (list.includes(label) ? list.filter(x => x !== label) : [...list, label]) : [label];
        typed[qi] = '';
        if (p.ask.length === 1 && !q.multiSelect) sendAnswers(p); else update(); // one single-choice question: one click is enough
      },
      answer: () => { const p = ctl.current(); if (p?.ask) sendAnswers(p); },
      'plan-ok': () => ctl.call('aiMonitorHooksPlan', ctl.current()?.sessionId, true, ''),
      'plan-no': () => ctl.call('aiMonitorHooksPlan', ctl.current()?.sessionId, false, typed.plan || ''),
      reply: () => ctl.reply(), window: b => ctl.connect(Number(b.dataset.id)),
      launch: () => ctl.launch(), scan: () => ctl.scan(), choose: () => ctl.choose(), 'stop-choosing': () => ctl.stopChoosing(), disconnect: () => ctl.disconnect()
    };
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (menuOpen && !e.target.closest('[data-menu],[data-act="model-menu"]')) { menuOpen = false; update(); }
      if (useOpen && !e.target.closest('[data-use],[data-act="use-menu"]')) { useOpen = false; update(); }
      if (b && !ctl.pending()) acts[b.dataset.act]?.(b);
    });
    for (const kind of ['pointerover', 'focusin']) el.use.addEventListener(kind, e => { const bar = e.target.closest('[data-bar]'); if (bar) pointAt(Number(bar.dataset.bar)); });
    el.use.addEventListener('pointerleave', () => pointAt((ctl.current()?.spending?.week.length || 1) - 1));
    root.addEventListener('ld-hold', e => { const r = requestOf(e.target); if (r && !ctl.pending()) ctl.call('aiMonitorHooksDecide', r.sessionId, 'allow', { requestId: r.requestId, held: true }); });
    root.addEventListener('input', e => {
      if (e.target.dataset.typed !== undefined) typed[e.target.dataset.typed] = e.target.value;
      if (e.target.dataset.reply !== undefined) ctl.setDraft(e.target.value);
    });
    root.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      if (e.target.dataset.reply !== undefined) { e.preventDefault(); ctl.reply(); }
      else if (e.target.dataset.typed === 'plan') { e.preventDefault(); acts['plan-no'](); }
      else if (e.target.dataset.typed !== undefined) { e.preventDefault(); acts.answer(); }
    });
    // Typing keeps the island open.
    root.addEventListener('focusin', e => { if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) ctl.typing(true); });
    root.addEventListener('focusout', () => ctl.typing(false));
    /** Where the list of agents ends (px): the character stands below it. Measured only when that can have changed. */
    let bottom = 0, measured = '';
    function railBottom() {
      const now = last.get('rail');
      if (measured !== now && el.rail.offsetHeight) { measured = now; const end = el.rail.lastElementChild; bottom = end ? end.offsetTop + end.offsetHeight : 0; }
      return bottom;
    }
    /** The draft was changed from outside (files from the shelf). */
    function showDraft() { const box = el.foot.querySelector('[data-reply]'); if (box) { box.value = ctl.draft(); box.focus(); } }
    /** Escape: first the open menu, then the island. */
    function closeMenu() { if (!menuOpen && !useOpen) return false; menuOpen = useOpen = false; update(); return true; }
    return { update, railBottom, showDraft, closeMenu };
  }

  const style = document.createElement('style');
  style.textContent = `
.ai{position:relative;display:grid;grid-template-columns:172px minmax(0,1fr);gap:var(--ld-space-4);height:100%;padding:10px 14px 10px 10px}
.ai [hidden]{display:none!important}
.is-pending .ai button{pointer-events:none}
.ai-rail{display:flex;flex-direction:column;gap:2px;min-width:0}
.ai-agent{display:flex;align-items:center;gap:9px;padding:6px 10px;border:0;border-radius:var(--ld-radius-sm);background:none;text-align:left;cursor:pointer;min-width:0;transition:background var(--ld-dur-fast)}
.ai-agent:hover{background:rgba(255,255,255,.06)}
.ai-agent[aria-pressed=true]{background:rgba(255,255,255,.1)}
.ai-agent__text{flex:1;min-width:0;line-height:1.25}
.ai-agent b{display:block;font-size:var(--ld-fs-sm);font-weight:var(--ld-fw-semibold);color:var(--ld-text-strong);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ai-agent small{display:block;font-size:var(--ld-fs-2xs);color:var(--ld-text-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ai-agent--quiet{padding:4px 9px;color:var(--ld-text-2)}.ai-agent--quiet b{font-weight:var(--ld-fw-medium);color:inherit;font-size:var(--ld-fs-xs)}.ai-agent--quiet:hover{color:var(--ld-text-strong)}
.ai .is-busy{animation:ai-blink 1.3s ease-in-out infinite}
@keyframes ai-blink{50%{opacity:.35}}
.ai-main{position:relative;display:flex;flex-direction:column;gap:8px;min-width:0;min-height:0}
.ai-head{display:flex;align-items:center;gap:8px;flex:none;min-height:26px}
.ai-title{flex:1;font-size:var(--ld-fs-lg);font-weight:var(--ld-fw-bold);color:var(--ld-text-strong)}.ai-title span{font-size:var(--ld-fs-xs);font-weight:var(--ld-fw-medium);color:var(--ld-text-2);margin-left:4px}
.ai-state{display:inline-flex;align-items:center;gap:6px;font-size:var(--ld-fs-xs);font-weight:var(--ld-fw-semibold);color:var(--ld-text);white-space:nowrap}
.ai-state i{width:8px;height:8px;border-radius:50%;background:var(--tint);box-shadow:0 0 8px var(--tint)}
.ai .ld-chip{background:rgba(0,0,0,.35)}
.ai-feed{flex:1 1 0;min-height:44px;overflow:auto;display:flex;flex-direction:column-reverse;overscroll-behavior:contain;padding-right:6px}
.ai-feed__in{display:flex;flex-direction:column;gap:8px;min-height:100%;flex:none}
.ai-msg{align-self:flex-start;max-width:92%;padding:9px 13px;border-radius:16px 16px 16px 5px;background:rgba(12,13,15,.82);box-shadow:var(--ld-shadow-1);font-size:var(--ld-fs-sm);line-height:1.5;user-select:text;overflow-wrap:anywhere}
.ai-msg.is-me{align-self:flex-end;border-radius:16px 16px 5px 16px;background:rgba(255,255,255,.13)}
.ai-msg.is-ask{box-shadow:0 0 0 1px color-mix(in srgb,var(--ld-warn) 60%,transparent)}.ai-msg.is-bad{box-shadow:0 0 0 1px color-mix(in srgb,var(--ld-bad) 60%,transparent)}
.ai-msg.is-typing{display:flex;align-items:center;gap:9px}
.ai-msg :is(p,ul,ol,pre){margin:0 0 6px}.ai-msg :is(p,ul,ol,pre):last-child{margin-bottom:0}.ai-msg :is(ul,ol){padding-left:18px}
.ai code,.ai pre{font-family:var(--ld-font-mono);font-size:.92em;letter-spacing:0}.ai code{padding:1px 5px;border-radius:5px;background:rgba(255,255,255,.09)}.ai-msg pre{padding:8px 10px;border-radius:9px;background:rgba(0,0,0,.45);overflow:auto}
.ai-dots{display:inline-flex;gap:3px}.ai-dots i{width:5px;height:5px;border-radius:50%;background:var(--ld-text-2);animation:ai-dot 1s ease-in-out infinite}.ai-dots i:nth-child(2){animation-delay:.15s}.ai-dots i:nth-child(3){animation-delay:.3s}
@keyframes ai-dot{50%{transform:translateY(-3px);opacity:.5}}
.ai-steps{display:flex;flex-direction:column;gap:2px;padding:7px 11px;border-radius:var(--ld-radius-md);background:rgba(12,13,15,.6);max-width:92%}
.ai-step{display:flex;align-items:center;gap:7px;font-size:var(--ld-fs-xs);color:var(--ld-text-3)}.ai-step em{font-style:normal;font-weight:var(--ld-fw-semibold);color:var(--ld-text)}.ai-step small{flex:1;font-family:var(--ld-font-mono);letter-spacing:0;font-size:var(--ld-fs-2xs)}
.ai-step.is-done>ld-icon:last-child{color:var(--ld-good)}.ai-step.is-failed>ld-icon:last-child{color:var(--ld-bad)}
.ai-spin{width:10px;height:10px;border-radius:50%;border:2px solid rgba(255,255,255,.2);border-top-color:var(--ld-accent);animation:ai-spin .8s linear infinite}@keyframes ai-spin{to{transform:rotate(1turn)}}
.ai-summary{display:flex;flex-wrap:wrap;gap:5px;font-size:var(--ld-fs-xs);color:var(--ld-text-2)}.ai-summary span{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:99px;background:rgba(12,13,15,.6)}.ai-summary code{padding:3px 8px}
.ai-caps{padding:2px 0}.ai-past{display:flex;align-items:center;gap:8px;padding:6px 11px;border-radius:var(--ld-radius-sm);background:rgba(12,13,15,.6);font-size:var(--ld-fs-sm)}.ai-past__text{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}.ai-past__text b{font-weight:var(--ld-fw-medium)}.ai-past__text span{color:var(--ld-text-3)}.ai-past small{color:var(--ld-text-3);white-space:nowrap}
.ai-past.is-done>ld-icon{color:var(--ld-good)}.ai-past.is-error>ld-icon{color:var(--ld-bad)}.ai-past.is-question>ld-icon{color:var(--ld-warn)}
.ai-requests{display:flex;flex-direction:column;gap:6px;flex:0 1 auto;min-height:0}
.ai-batch{display:flex;align-items:center;gap:8px;font-size:var(--ld-fs-sm);font-weight:var(--ld-fw-semibold);flex:none}
.ai-list{display:flex;flex-direction:column;gap:6px;overflow:auto;min-height:0;padding:1px 6px 1px 1px}
.ai-req{display:flex;flex-direction:column;gap:7px;flex:none;padding:10px 12px;border-radius:var(--ld-radius-md);background:rgba(12,13,15,.88);box-shadow:0 0 0 1px var(--ld-line-strong);--tint:var(--ld-good);animation:ld-page-in var(--ld-dur) var(--ld-ease-out)}
.ai-req.is-review{--tint:var(--ld-warn)}.ai-req.is-danger{--tint:var(--ld-bad);box-shadow:0 0 0 1px color-mix(in srgb,var(--ld-bad) 55%,transparent)}
.ai-req__head{display:flex;align-items:center;gap:8px;min-width:0;font-size:var(--ld-fs-sm)}.ai-req__head>ld-icon{color:var(--tint)}.ai-req__head small{max-width:130px}
.ai-code{margin:0;max-height:76px;overflow:auto;padding:7px 10px;border-radius:9px;background:#000;color:var(--ld-text);line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;font-size:var(--ld-fs-xs)!important}
.ai-req__row{display:flex;justify-content:flex-end;gap:8px}.ai-code i{font-style:normal;color:var(--ld-text-3)}
/* harmless ones: a line each, right under "Allow these N", so you see what that button allows */
.ai-req.is-ok{order:-1;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:4px 10px;padding:6px 8px 6px 12px}
.ai-req.is-ok .ai-req__head{display:contents}.ai-req.is-ok .ai-req__head>:is(b,.ld-grow){display:none}
.ai-req.is-ok .ai-code{grid-row:1;grid-column:2;max-height:38px;padding:3px 9px}.ai-req.is-ok .ai-req__head small{grid-row:2;grid-column:2;display:none}
.ai-req.is-ok .ai-req__row{grid-row:1;grid-column:3}.ai-req.is-ok .ld-btn{height:26px;padding:0 10px;font-size:var(--ld-fs-xs)}
.ai-form{display:flex;flex-direction:column;gap:9px;min-height:0;overflow:auto;padding:11px 13px;border-radius:var(--ld-radius-md);background:rgba(12,13,15,.88);box-shadow:0 0 0 1px var(--ld-line-strong)}
.ai-plan{overflow:auto;min-height:60px;max-height:130px;font-size:var(--ld-fs-sm);user-select:text}.ai-plan :is(p,ul,ol){margin:0 0 6px}
.ai-ask{border:0;margin:0;padding:0;min-width:0}.ai-ask legend{padding:0;font-size:var(--ld-fs-md);font-weight:var(--ld-fw-semibold);color:var(--ld-text-strong);margin-bottom:8px}
.ai-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:6px;margin-bottom:8px}
.ai-option{padding:8px 11px;border-radius:var(--ld-radius-sm);border:1px solid var(--ld-line-strong);background:var(--ld-surface-2);text-align:left;cursor:pointer;min-width:0}.ai-option:hover{background:var(--ld-surface-hover)}.ai-option[aria-pressed=true]{border-color:var(--ld-accent);background:var(--ld-accent-soft)}
.ai-option b{display:block;font-size:var(--ld-fs-sm)}.ai-option small{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:var(--ld-fs-2xs);color:var(--ld-text-3)}
.ai-error{flex:none;margin:0;padding:6px 11px;border-radius:var(--ld-radius-sm);background:color-mix(in srgb,var(--ld-bad) 18%,#000);color:var(--ld-text);font-size:var(--ld-fs-xs)}
.ai-foot{display:flex;align-items:center;gap:12px;flex:none;min-height:20px;font-size:var(--ld-fs-xs);color:var(--ld-text-2)}
.ai-foot textarea.ld-input{min-height:32px;height:32px;padding:7px 12px;line-height:17px;resize:none}
.ai-meter{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.ai-meter ld-progress{width:46px}.ai-meter b{color:var(--ld-text)}
.ai-windows{display:flex;flex-direction:column;gap:4px;margin:8px 0}
.ai-menu{position:absolute;z-index:20;top:32px;right:0;width:270px;max-height:calc(100% - 40px);overflow:auto;padding:10px;border-radius:var(--ld-radius-md);background:var(--ld-surface-2);box-shadow:var(--ld-shadow-3);animation:ld-page-in var(--ld-dur) var(--ld-ease-out)}
.ai-menu button{display:block;width:100%;padding:6px 9px;margin-top:2px;border:0;border-radius:var(--ld-radius-xs);background:none;text-align:left;cursor:pointer}.ai-menu button:hover{background:var(--ld-surface-hover)}.ai-menu button[aria-checked=true]{background:var(--ld-accent-soft);color:var(--ld-accent)}
.ai-menu b{display:block;font-size:var(--ld-fs-sm)}.ai-menu small,.ai-menu p{font-size:var(--ld-fs-2xs);color:var(--ld-text-3)}.ai-menu p{margin:8px 4px 0}
.ai-use{left:0;width:auto;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:20px;padding:12px 16px 13px}.ai-use section{min-width:0}.ai-use .ld-caps:not(:first-child){margin-top:12px}.ai-use p{margin:6px 0 0;line-height:1.4}
.ai-use__limit{display:grid;grid-template-columns:62px 1fr 34px;align-items:center;gap:2px 9px;margin-top:6px;font-size:var(--ld-fs-xs);color:var(--ld-text-2)}.ai-use__limit b{text-align:right;color:var(--ld-text)}.ai-use__limit small{grid-column:2/-1}
.ai-use__day{display:grid;grid-template-columns:1fr auto;align-items:baseline;margin-top:4px;font-size:var(--ld-fs-xs);color:var(--ld-text-2)}.ai-use__day b{grid-row:1/3;grid-column:2;font-size:var(--ld-fs-xl);font-weight:var(--ld-fw-bold);color:var(--ld-text-strong)}.ai-use__day small{min-height:15px}
.ai-use__bars{display:grid;grid-template-columns:repeat(7,1fr);height:66px;margin:8px 0}
.ai-use__bar{display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px;min-height:0;border-radius:var(--ld-radius-xs);outline-offset:-1px}
.ai-use__bar::before{content:'';flex:1 1 0}.ai-use__bar i{flex:0 0 auto;width:18px;max-height:48px;border-radius:4px 4px 0 0;background:color-mix(in srgb,var(--ld-accent) 52%,var(--ld-surface-2));transition:background var(--ld-dur-fast)}
.ai-use__bar.is-on i{background:var(--ld-accent)}.ai-use__bar small{flex:none;padding-top:3px;width:100%;text-align:center;border-top:1px solid var(--ld-line-strong);font-size:10px;line-height:13px}.ai-use__bar.is-on small{color:var(--ld-text)}
.ai-use__row{display:flex;justify-content:space-between;gap:10px;padding:2px 0;font-size:var(--ld-fs-xs);color:var(--ld-text)}.ai-use__row b{flex:none;font-size:inherit}.ai-use__row.is-part{color:var(--ld-text-2);font-size:var(--ld-fs-2xs)}
:root[data-motion=reduced] .ai *{animation:none!important}`;
  document.head.appendChild(style);

  ld.aiPage = { mount };
})();
