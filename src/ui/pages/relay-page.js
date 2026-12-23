'use strict';
// Relay: hand a text to another AI with one click, run your project's commands and see what went wrong, and a
// summary of your day to paste into a stand-up. What it shows comes from ld.data (tools-ui.js, dock-studio-ui.js).
(function relayPage() {
  const ld = window.ld;
  if (!ld?.toolPage || !ld.data?.relay) return;
  const { html, data } = ld, raw = html.raw, draft = data.relay;
  const TO = [['claudecode', 'Claude Code'], ['codex', 'Codex'], ['gemini', 'Gemini CLI'], ['cursor', 'Cursor'], ['claude', 'Claude'], ['chatgpt', 'ChatGPT']];
  const NAMES = Object.fromEntries([...TO, ['antigravity', 'Antigravity']]);
  let adding = false;

  const draw = {
    relay() {
      const list = data.timeline?.history || [];
      return html`${P.caps(P.$('history'))}${list.length ? P.list(list.slice(0, 12).map((h, i) => P.row({ icon: 'bot', tint: '#b98cff', title: h.prompt || (h.files || []).join(', '), sub: [NAMES[h.agent] || h.agent, h.project, (h.files || []).slice(0, 2).join(', ')].filter(Boolean).join(' · '), hint: h.prompt, act: 'take', id: i }))) : raw(html`<p class="tk-hint re-none">${data.timeline ? P.$('noHistory') : ''}</p>`)}`;
    },
    scripts() {
      const w = data.watchdog, st = w.state || {}, jobs = [...(w.jobs || []), ...(w.pkgScripts || [])];
      const list = jobs.length ? P.list(jobs.map(j => P.row({ icon: 'terminal', tint: '#ffd166', title: j.name, sub: j.cmd, hint: j.cmd, trail: raw(html`${j.auto ? '' : P.btn('drop', 'trash', P.$('remove', { name: j.name }), { id: j.id, sure: true })}${P.btn('run', 'play', P.$('run', { name: j.name }), { id: j.id, look: 'plain', off: st.running })}`) }))) : P.empty('terminal', P.$('noScripts'), P.$('noScriptsText'));
      const badge = st.running ? raw(html`<span class="ld-badge" style="--tint:#ffd166">${P.$('running')}</span>`) : st.ok === null || st.ok === undefined || !st.name ? '' : raw(html`<span class="ld-badge" style="--tint:var(--ld-${st.ok ? 'good' : 'bad'})">${P.$(st.ok ? 'ok' : 'bad')}${st.durationMs ? ` · ${ld.num.seconds(st.durationMs / 1000)}` : ''}</span>`);
      const text = st.errorTail || st.lastLine;
      return html`<div class="tk-cols" style="--cols:1fr 1fr"><section>${list}</section><section>${P.caps(st.name || P.$('output'), badge)}<pre class="tk-code${text ? '' : ' is-empty'}">${text || P.$('noOutput')}</pre>${st.running ? raw(html`<button type="button" class="ld-btn ld-btn--sm ld-btn--danger" data-act="halt">${P.$('stop')}</button>`) : st.errorTail ? raw(html`<button type="button" class="ld-btn ld-btn--sm ld-btn--primary" data-act="ask"><ld-icon name="sparkles"></ld-icon>${P.$('askAi')}</button>`) : ''}</section></div>`;
    },
    day() {
      const s = data.timeline?.standup || data.context.standup || {}, files = s.filesEdited || [];
      return html`<div class="re-day">${P.stat({ icon: 'focus', tint: '#ffb35c', label: P.$('focus'), value: P.$('minutes', { count: s.focusMins || 0 }), sub: P.$('interrupts', { count: s.flowInterrupts || 0 }) })}${P.stat({ icon: 'bot', tint: '#b98cff', label: P.$('turns'), value: s.aiTurns || 0 })}${P.stat({ icon: 'bolt', tint: '#5ef2b6', label: P.$('builds'), value: s.buildsOk || 0, sub: P.$('buildsBad', { count: s.buildsFail || 0 }) })}</div>
        <div class="re-files">${P.caps(P.$('files'), raw(html`<span class="ld-badge">${files.length}</span>`))}<p class="tk-code${files.length ? '' : ' is-empty'}" data-scroll>${files.join('\n') || P.$('noFiles')}</p></div>`;
    }
  };
  const job = id => [...(data.watchdog.jobs || []), ...(data.watchdog.pkgScripts || [])].find(j => j.id === id);

  const P = ld.toolPage({
    view: 'relay', tabs: ['relay', 'scripts', 'day'], data: ['timeline', 'watchdog', 'context'], split: () => P.tab === 'relay',
    tools: () => (P.tab === 'scripts' ? P.btn('add', adding ? 'close' : 'plus', P.$(adding ? 'cancel' : 'addScript')) : P.tab === 'day' ? P.btn('markdown', 'copy', P.$('copyDay'), { text: true, look: 'plain' }) : ''),
    fieldKey: () => (P.tab === 'scripts' ? adding : ''),
    field: () => (P.tab === 'relay' ? html`<textarea class="ld-input" name="text" maxlength="8000" placeholder="${P.$('placeholder')}" aria-label="${P.$('placeholder')}">${draft.text}</textarea><div class="ld-inline">${P.select('target', draft.target, [...TO, ['copy', P.$('justCopy')]], P.$('sendTo'))}<span class="ld-grow"></span><button type="button" class="ld-btn ld-btn--primary" data-act="send"><ld-icon name="send"></ld-icon>${P.t('common.send')}</button></div>`
      : P.tab === 'scripts' && adding ? html`<form class="ld-inline" data-form="script"><input class="ld-input" name="name" maxlength="40" required style="width:150px" placeholder="${P.$('scriptName')}"><input class="ld-input ld-grow ld-mono" name="cmd" maxlength="240" required spellcheck="false" placeholder="npm run build"><button class="ld-btn ld-btn--primary">${P.t('common.save')}</button></form>` : ''),
    panel: () => draw[P.tab](),
    bar: () => (P.tab === 'scripts' && data.watchdog.repoDir ? html`<ld-icon name="folder" size="13"></ld-icon><span class="ld-ellipsis" title="${data.watchdog.repoDir}">${data.watchdog.repoDir}</span>` : ''),
    load: tab => { if (tab === 'scripts') data.refresh('watchdog'); else data.refresh('timeline'); },
    leave: () => { adding = false; },
    inputs: { text: v => { draft.text = v; } }, picks: { target: v => { draft.target = v; } },
    acts: {
      take: i => { const h = data.timeline?.history?.[Number(i)]; if (!h) return; draft.text = h.prompt || ''; P.setValue('text', draft.text); P.focus('text'); },
      send: async () => {
        const text = draft.text.trim(); if (!text) { P.focus('text'); return; }
        if (draft.target === 'copy') { await P.copy(text, 'send'); return; }
        const r = await P.get('aiRelaySend', draft.target, text); if (!r) return;
        P.say(P.$(r.mode === 'hook' ? 'sent' : 'sentCopy', { name: NAMES[draft.target] }), false, 3200);
      },
      run: async id => { const j = job(id); if (j) await P.get('watchdogRun', j.cmd, j.name, j.id); }, halt: () => P.get('watchdogStop'),
      drop: async id => { if (await P.get('watchdogDelete', id)) await data.refresh('watchdog'); }, ask: () => { window.__lumadockOpenRelayWithText(data.watchdog.state.errorTail); },
      add: () => { adding = !adding; setTimeout(() => P.focus(), 0); }, markdown: async () => { if (await P.get('standupCopy')) P.flag('markdown'); }
    },
    forms: { script: async v => { if (await P.get('watchdogSave', { name: v.name.trim(), cmd: v.cmd.trim() })) { adding = false; await data.refresh('watchdog'); } } },
    css: `
.tk-relay .tk-cols .ld-caps{text-transform:none;letter-spacing:0;font-size:var(--ld-fs-sm);color:var(--ld-text)}.re-none{padding:8px 3px}.re-day{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;flex:none}.re-day .tk-stat{min-height:74px}.re-files{display:flex;flex-direction:column;gap:6px;flex:1 1 0;min-height:0;margin-top:10px}.tk-relay .tk-cols .ld-btn{align-self:flex-end}`
  });
})();
