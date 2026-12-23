'use strict';
// Connections: one switch per AI, LumaDock does the rest. Spotify and GitHub are here too; what only a few people need is folded away.
(function (root) {
  const W = root.LumaSettings, { h, raw, t, gt, S, ai: AI } = W;
  const NEEDS_RESTART = ['claudecode', 'codex', 'gemini', 'cursor'], REDIRECT = 'http://127.0.0.1:8888/callback';
  let spotify = null, github = null, busy = '', notes = {}, waiting = new Set();

  async function load() {
    const [, , sp, gh] = await Promise.all([AI.load(), W.ollama.load(), S.spotify.getConfig().catch(() => null), S.github.configGet().catch(() => null)]);
    if (busy) return; // what we asked for is not ready yet
    spotify = sp || spotify; github = gh || github;
  }

  const more = (key, title, body) => h`<details class="more" data-key="${key}"><summary><span>${title}</span><ld-icon name="chevronDown"></ld-icon></summary>${body}</details>`;
  const block = (id, title, body, text = '') => h`<section class="block" data-key="block-${id}"><header class="block__head"><h2>${title}</h2>${text && h`<p>${text}</p>`}</header>${body}</section>`;
  const button = (act, text, look = '', disabled = false) => h`<button type="button" class="ld-btn ${look}" data-act="${act}" ${(disabled || busy) && raw('disabled')}>${text}</button>`;

  function aiRow(c) {
    const off = !c.on, name = AI.name(c.id);
    const right = c.soon ? h`<span class="state">${t('cxOff')}</span>` : !c.available ? h`<span class="state state--question">${t('cxMissing')}</span>` : c.on ? AI.state(c) : '';
    return h`<div class="row ${c.soon ? 'is-off' : ''}" data-key="cx-${c.id}">${AI.tile(c.id, off)}<div class="row__text"><b>${name}</b><small>${AI.about(c.id)}</small>${notes[c.id] && h`<small class="note">${notes[c.id]}</small>`}</div>
      <div class="row__trail">${right}${!c.soon && h`<ld-toggle data-cx="${c.id}" label="${name}" ${c.on && raw('checked')} ${(!c.available || waiting.has(c.id)) && raw('disabled')}></ld-toggle>`}</div></div>`;
  }
  const toolsRow = () => h`<div class="row" data-key="cx-agentTools">${AI.tile('agentTools', !AI.all.agentTools)}<div class="row__text"><b>${AI.name('agentTools')}</b><small>${AI.about('agentTools')}</small>${notes.agentTools && h`<small class="note">${notes.agentTools}</small>`}</div>
      <div class="row__trail"><ld-toggle data-cx="agentTools" label="${AI.name('agentTools')}" ${AI.all.agentTools && raw('checked')} ${waiting.has('agentTools') && raw('disabled')}></ld-toggle></div></div>`;
  const webRow = () => h`<div class="row" data-key="cx-webMonitor">${AI.tile('webMonitor', !AI.all.webMonitor)}<div class="row__text"><b>${AI.name('webMonitor')}</b><small>${AI.about('webMonitor')}</small></div><div class="row__trail"><ld-toggle data-cx="webMonitor" label="${AI.name('webMonitor')}" ${AI.all.webMonitor && raw('checked')}></ld-toggle></div></div>`;

  function spotifyCard() {
    const s = spotify, on = s.connected;
    return h`<div class="card"><div class="row" data-key="spotify"><span class="tile ${on ? '' : 'is-off'}" style="--tint:#1ed760"><ld-icon name="music"></ld-icon></span><div class="row__text"><b>Spotify</b><small>${t(on ? 'spOn' : 'spSub')}</small></div>
      <div class="row__trail">${on && h`<span class="state state--done">${t('cxOn')}</span>`}${on ? button('spOut', t('logout'), 'ld-btn--ghost') : button('spConnect', busy === 'spConnect' ? gt('status.connecting') : gt('common.connect'), 'ld-btn--primary')}</div></div>
      ${more('more-spotify', t('advanced'), h`
        ${on && h`<div class="field"><div class="field__text"><b>${t('spAgainTitle')}</b><small>${t('spAgainDesc')}</small></div><div class="field__line">${button('spConnect', gt('common.reauthorize'))}</div></div>`}
        <div class="field" data-key="sp-playlists"><div class="field__text"><b>${t('spPinnedTitle')}</b><small>${t('spPinnedDesc')}</small></div>
          ${s.customPlaylists?.length > 0 && h`<div class="tags">${s.customPlaylists.map(p => h`<span class="tag" data-key="pl-${p.id}">${p.name}<button type="button" data-act="spUnpin" data-id="${p.id}" aria-label="${gt('common.remove')}: ${p.name}"><ld-icon name="close"></ld-icon></button></span>`)}</div>`}
          <div class="field__line" data-enter="[data-act=spPin]"><input class="ld-input" id="spPlaylistUrlIn" placeholder="https://open.spotify.com/playlist/…" spellcheck="false" autocomplete="off">${button('spPin', gt('common.add'))}</div></div>
        <div class="field" data-key="sp-client"><div class="field__text"><b>${t('spCustomIdTitle')}</b><small>${t('spCustomIdDesc')}</small></div>
          <ol class="steps"><li>${t('spStep1')} <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">developer.spotify.com</a></li><li>${t('spStep2')} <code>${REDIRECT}</code> <button type="button" class="ld-btn ld-btn--ghost ld-btn--sm" data-act="spCopy"><ld-icon name="copy"></ld-icon>${gt('common.copy')}</button></li><li>${t('spStep3')}</li></ol>
          <div class="field__line" data-enter="[data-act=spSaveId]"><input class="ld-input ld-mono" id="spClientIdIn" value="${s.isCustom ? s.clientId : ''}" placeholder="${t('spClientIdPh')}" maxlength="64" spellcheck="false" autocomplete="off">${button('spSaveId', t('spSaveConnect'))}${s.isCustom && button('spResetId', gt('common.reset'), 'ld-btn--ghost')}</div></div>`)}</div>`;
  }
  function githubCard() {
    const g = github, on = g.hasToken || g.ghCliUser;
    return h`<div class="card"><div class="row" data-key="github"><span class="tile ${on || g.username ? '' : 'is-off'}" style="--tint:#c6e994"><ld-icon name="github"></ld-icon></span><div class="row__text"><b>GitHub</b><small>${g.ghCliUser ? t('ghCliDetected', { user: g.ghCliUser }) : g.username ? '@' + g.username : t('ghConnectSub')}</small></div>
      <div class="row__trail">${on && h`<span class="state state--done">${t('cxOn')}</span>`}${button('ghRefresh', gt('common.refresh'), 'ld-btn--ghost')}</div></div>
      ${more('more-github', t('ghAccountTitle'), h`<div class="field"><div class="field__text"><small>${t('ghAccountDesc')}</small></div>
        <div class="field__line" data-enter="[data-act=ghSave]"><input class="ld-input" id="ghUserIn" value="${g.username || g.ghCliUser || ''}" placeholder="${t('ghUserPh')}" aria-label="${t('ghUserPh')}" maxlength="60" spellcheck="false" autocomplete="off"><input class="ld-input" id="ghTokenIn" type="password" placeholder="${g.hasToken ? t('aiOpenAiSavedPh') : 'ghp_…'}" aria-label="Token" spellcheck="false" autocomplete="off">${button('ghSave', gt('common.save'), 'ld-btn--primary')}${g.hasToken && button('ghClear', t('ghClearToken'), 'ld-btn--ghost')}</div></div>`)}</div>`;
  }

  /** Do one thing, say whether it worked, and show how it is now. */
  async function run(name, job, done = t('saved')) {
    if (busy) return; busy = name; W.draw();
    let error = '';
    try { const r = await job(); if (r?.ok === false) error = r.error || gt('common.error'); } catch (e) { error = String(e?.message || e); }
    busy = ''; W.toast(error || done, Boolean(error)); await W.load();
  }
  const field = id => document.getElementById(id)?.value.trim() || '';
  const empty = id => { const el = document.getElementById(id); if (el) el.value = ''; };

  W.page('connect', {
    load,
    view: () => (!AI.all ? h`<p class="empty">${t('loading')}</p>` : h`
      ${block('agents', t('cxAgents'), h`<div class="card">${AI.all.list.filter(c => !['claude', 'chatgpt'].includes(c.id)).map(aiRow)}${toolsRow()}</div>`, t('cxHow'))}
      ${block('ollama', t('ollama.title'), W.ollama.card(), t('ollama.sub'))}
      ${block('chats', t('cxChats'), h`<div class="card">${webRow()}${AI.all.list.filter(c => ['claude', 'chatgpt'].includes(c.id)).map(aiRow)}</div>`)}
      ${spotify && block('music', t('cxMusic'), spotifyCard())}
      ${github && block('code', t('cxCode'), githubCard())}`),
    async change(el) {
      if (W.ollama.change(el)) return;
      const id = el.dataset.cx; if (!id || waiting.has(id)) return;
      const on = el.checked; waiting.add(id);
      const r = await S.connect(id, on).catch(e => ({ ok: false, error: String(e?.message || e) }));
      waiting.delete(id);
      if (!r || r.ok === false) { W.toast(r?.error || gt('common.error'), true); await W.load(); return; }
      notes[id] = on && id === 'agentTools' ? t('cxToolsNote') : on && NEEDS_RESTART.includes(id) ? t('cxRestart', { name: AI.name(id) }) + (id === 'codex' ? ' ' + t('cxCodexTrust') : '') : '';
      AI.keep(r); W.draw();
    },
    acts: {
      ...W.ollama.acts,
      spConnect: () => run('spConnect', () => S.spotify.connect({ force: true }), t('spOn')),
      spOut: () => run('spOut', () => S.spotify.disconnect(), t('spOff')),
      spCopy: () => navigator.clipboard.writeText(REDIRECT).then(() => W.toast(t('spUriCopied')), () => W.toast(gt('common.error'), true)),
      spSaveId: () => run('spSaveId', async () => { const r = await S.spotify.setClientId(field('spClientIdIn')); return r?.ok && r.isCustom ? S.spotify.connect({ force: true }) : r; }),
      spResetId: () => run('spResetId', () => S.spotify.setClientId('')),
      spPin: () => field('spPlaylistUrlIn') && run('spPin', async () => { const r = await S.spotify.addPlaylistUrl({ url: field('spPlaylistUrlIn') }); if (r?.ok) empty('spPlaylistUrlIn'); return r; }),
      spUnpin: el => run('spUnpin', () => S.spotify.removeCustomPlaylist(el.dataset.id)),
      ghSave: () => run('ghSave', async () => { const r = await S.github.configSet({ username: field('ghUserIn'), token: field('ghTokenIn') }); if (r?.ok) empty('ghTokenIn'); return r; }),
      ghClear: () => run('ghClear', () => S.github.configSet({ clearToken: true })),
      ghRefresh: () => run('ghRefresh', () => S.github.summary(true), t('ghRefreshed'))
    },
    leave: () => { notes = {}; },
    find: () => [...Object.keys(t('cx')).map(id => ({ key: 'cx-' + id, icon: AI.of(id).icon, title: AI.name(id), sub: AI.about(id) })),
      { key: 'cx-ollama', icon: 'bot', title: 'Ollama', sub: t('ollama.title'), words: 'llama gemma qwen mistral local model yerel' }, { key: 'spotify', icon: 'music', title: 'Spotify', sub: t('spSub') }, { key: 'sp-playlists', icon: 'music', title: t('spPinnedTitle'), sub: 'Spotify' }, { key: 'sp-client', icon: 'music', title: t('spCustomIdTitle'), sub: 'Spotify' }, { key: 'github', icon: 'github', title: 'GitHub', sub: t('ghConnectSub') }]
  });
})(window);
