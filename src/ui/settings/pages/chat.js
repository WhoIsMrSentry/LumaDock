'use strict';
// AI & Chat: who answers when you talk to your character. Claude and Codex answer with your own account (Connections), or you bring an API.
(function (root) {
  const W = root.LumaSettings, { h, raw, t, gt, S, ai: AI } = W;
  let ai = null, busy = false, signingIn = false, asked = false;

  async function load() {
    const [mine] = await Promise.all([S.ai.get().catch(() => null), AI.load(), W.ollama.load()]);
    if (mine?.ok) { const known = ai?.chatgpt; ai = mine; if (ai.chatgpt?.unknown && known && !known.unknown) ai.chatgpt = known; }
    // Starting Codex takes a few seconds, so it is only asked once, and only when you look at this page.
    if (ai?.chatgpt?.unknown && AI.on('codex') && !asked) { asked = true; S.ai.get(true).then(r => { if (r?.ok) ai = r; else ai.chatgpt.unknown = false; }, () => { ai.chatgpt.unknown = false; }).then(() => { if (W.tab() === 'ai') W.draw(); }); }
  }
  async function run(job, done) {
    if (busy) return; busy = true; W.draw();
    let error = '';
    try { const r = await job(); if (r?.ok === false) error = r.error || gt('common.error'); } catch (e) { error = String(e?.message || e); }
    busy = false; if (error || done) W.toast(error || done, Boolean(error));
    await W.load();
  }
  const button = (act, text, look = '') => h`<button type="button" class="ld-btn ${look}" data-act="${act}" ${busy && act !== 'cancel' && raw('disabled')}>${text}</button>`;
  const ready = () => h`<span class="state state--done">${t('tagOn')}</span>`;
  const row = (id, text, trail, on, error = '') => h`<div class="row" data-key="ai-${id}">${AI.tile(id, !on)}<div class="row__text"><b>${id === 'codex' ? 'Codex · ChatGPT' : 'Claude'}</b><small>${text}</small>${error && h`<small class="note note--bad">${error}</small>`}</div><div class="row__trail">${trail}</div></div>`;

  function codex() {
    const g = ai.chatgpt || {};
    if (!AI.on('codex')) return row('codex', t('aiOff'), h`<button type="button" class="ld-btn" data-goto="connect">${t('aiConnect')}</button>`, false);
    if (g.unknown) return row('codex', t('loading'), '', false);
    if (g.ready) return row('codex', t('gptIn', { email: g.email ? ' (' + g.email + ')' : '', plan: g.plan ? ' · ' + g.plan : '' }), h`${ready()}${button('signOut', t('logout'), 'ld-btn--ghost')}`, true);
    return row('codex', t(signingIn ? 'loggingIn' : 'aiCodexOut'), signingIn ? button('cancel', t('cancel'), 'ld-btn--ghost') : button('signIn', t('login'), 'ld-btn--primary'), false, g.error);
  }
  function custom() {
    const c = ai.openai || {}, chosen = ai.selectedProvider === 'openai', model = c.model || 'gpt-4.1', base = c.baseUrl || 'https://api.openai.com/v1';
    return h`<div class="card"><div class="row" data-key="ai-custom"><span class="tile ${chosen ? '' : 'is-off'}" style="--tint:#b3bccb"><ld-icon name="flask"></ld-icon></span><div class="row__text"><b>${t('aiOpenAiCustomTitle')}</b><small>${c.ready ? `${model} · ${base}` : t('aiOpenAiEnterUrl')}</small></div><div class="row__trail">${chosen ? ready() : c.ready && button('use', t('aiOpenAiUseBtn'))}</div></div>
      <div class="field" data-enter="[data-act=save]"><div class="field__grid">
        <label><small>${t('aiAddress')}</small><input class="ld-input" id="aiBaseUrl" value="${base}" placeholder="https://api.openai.com/v1" spellcheck="false" autocomplete="off"></label>
        <label><small>${t('aiModel')}</small><input class="ld-input" id="aiModelIn" list="aiModels" value="${model}" placeholder="gpt-4.1" spellcheck="false" autocomplete="off"></label><datalist id="aiModels">${(c.models || []).map(m => h`<option value="${m}"></option>`)}</datalist>
        <label class="is-wide"><small>${t('aiKey')}</small><input class="ld-input" id="aiApiKey" type="password" placeholder="${c.hasKey ? t('aiOpenAiSavedPh') : 'sk-…'}" spellcheck="false" autocomplete="off"></label></div>
        <div class="field__line">${button('save', t('aiSaveUse'), 'ld-btn--primary')}${button('test', t('aiOpenAiTest'))}${c.hasKey && button('clear', t('aiOpenAiClearKey'), 'ld-btn--ghost')}</div></div></div>`;
  }

  const field = id => document.getElementById(id)?.value.trim() || '';
  const block = (title, text, body) => h`<section class="block"><header class="block__head"><h2>${title}</h2>${text && h`<p>${text}</p>`}</header>${body}</section>`;
  W.page('ai', {
    load,
    view: () => (!ai || !AI.all ? h`<p class="empty">${t('loading')}</p>` : h`
      ${block(t('aiOwn'), t('aiHow'), h`<div class="card">${AI.on('claudecode') ? row('claudecode', t('aiClaude'), ready(), true) : row('claudecode', t('aiOff'), h`<button type="button" class="ld-btn" data-goto="connect">${t('aiConnect')}</button>`, false)}${codex()}</div>`)}
      ${block(t('ollama.title'), t('ollama.sub'), h`<div class="card">${W.ollama.row()}</div>`)}
      ${block(t('aiApi'), t('aiApiSub'), custom())}`),
    acts: {
      ...W.ollama.acts,
      signIn() { signingIn = true; run(() => S.ai.chatgptLogin()).finally(() => { signingIn = false; W.draw(); }); },
      cancel() { S.ai.chatgptCancel(); signingIn = false; W.draw(); },
      signOut: () => run(() => S.ai.chatgptLogout()),
      use: () => run(() => S.ai.setProvider('openai'), t('saved')),
      clear: () => run(() => S.ai.clearKey('openai'), t('saved')),
      test: () => run(() => S.ai.test(), t('aiWorks')),
      save: () => run(async () => {
        const key = field('aiApiKey');
        for (const step of [field('aiBaseUrl') && (() => S.ai.setBaseUrl(field('aiBaseUrl'))), field('aiModelIn') && (() => S.ai.setModel(field('aiModelIn'))), key && (() => S.ai.setKey('openai', key))]) {
          const r = step && await step(); if (r?.ok === false) return r;
        }
        document.getElementById('aiApiKey').value = '';
        return S.ai.setProvider('openai');
      }, t('saved'))
    },
    find: () => [{ key: 'ai-claudecode', icon: 'terminal', title: 'Claude', sub: t('aiClaude') }, { key: 'ai-codex', icon: 'devtools', title: 'Codex · ChatGPT', sub: t('aiCodexOut') }, { key: 'ai-custom', icon: 'flask', title: t('aiOpenAiCustomTitle'), sub: t('aiApiSub'), words: 'openrouter api key' }]
  });
})(window);
