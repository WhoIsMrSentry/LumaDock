'use strict';
// Ollama in Settings: a model on this computer for the chat with your character. Connections shows the whole card
// (find it, start it, pick or download a model), AI & Chat one line. What it does is in src/main/ollama-main.cjs.
(function (root) {
  const W = root.LumaSettings, { h, raw, t, gt, S } = W;
  // Small ones that can also look at your screen, and one that runs on any computer.
  const IDEAS = [['gemma3:4b', 3.3], ['qwen3-vl:4b', 3.3], ['gemma3:1b', 0.8]];
  let now = null, busy = '', timer = 0, wrong = '';

  const gb = n => new Intl.NumberFormat(W.locale(), { maximumFractionDigits: 1 }).format(n) + ' GB';
  const button = (act, text, look = '', more = '') => h`<button type="button" class="ld-btn ${look}" data-act="${act}" ${raw(more)} ${busy && raw('disabled')}>${text}</button>`;
  const more = (key, title, body, open) => h`<details class="more" data-key="${key}" ${open && raw('open')}><summary><span>${title}</span><ld-icon name="chevronDown"></ld-icon></summary>${body}</details>`;
  const using = () => now?.models?.find(m => m.name === now.model);

  async function load() {
    const next = await S.ollama({ do: 'look' }).catch(() => null);
    if (next?.ok && !busy) now = next;
    clearTimeout(timer); if (now?.pulling && !now.pulling.error) timer = setTimeout(() => load().then(W.draw), 700); // a download moves on
  }
  async function run(name, req, done = '') {
    if (busy) return; busy = name; wrong = ''; W.draw();
    const r = await S.ollama(req).catch(e => ({ ok: false, error: String(e?.message || e) }));
    busy = ''; if (r?.ok) { now = r; if (done) W.toast(done); } else { wrong = r?.error || gt('common.error'); W.toast(wrong, true); }
    await W.load();
  }

  /** One sentence about how it is now. */
  function about() {
    if (!now) return t('loading');
    if (busy === 'start') return t('ollama.starting');
    if (now.on && now.gone) return t('ollama.gone', { model: now.model });
    if (now.on && !now.running) return t(now.local ? 'ollama.sleeps' : 'ollama.noAnswer', { model: now.model, url: now.url });
    if (now.on) return t('ollama.uses', { model: now.model });
    if (now.running) return now.models.length ? t('ollama.found', { count: now.models.length }) : t('ollama.empty');
    return now.local ? t(now.installed ? 'ollama.off' : 'ollama.missing') : t('ollama.noAnswer', { url: now.url });
  }
  function trail() {
    if (!now) return '';
    const out = now.on && button('olOff', t('ollama.disconnect'), 'ld-btn--ghost');
    if (!now.running) return h`${now.local ? (now.installed ? button('olStart', t('ollama.start'), 'ld-btn--primary') : h`<button type="button" class="ld-btn ld-btn--primary" data-url="https://ollama.com/download">${t('ollama.get')}</button>`) : ''}${out}`;
    if (now.on) return h`${!now.gone && h`<span class="state state--done">${t('cxOn')}</span>`}${out}`;
    return now.models.length ? button('olUse', gt('common.connect'), 'ld-btn--primary') : '';
  }
  /** Where your questions go: a promise only when it is true. */
  function where() {
    const m = using() || now.models[0];
    return m?.cloud ? t('ollama.cloud') : now.local ? t('ollama.private') : t('ollama.elsewhere', { url: now.url });
  }
  function models() {
    const m = using();
    return h`<div class="field" data-key="ol-model"><div class="field__text"><b>${t('ollama.model')}</b><small>${m && !m.sees ? t('ollama.blind') : t('ollama.modelSub')}</small></div>
      <select class="ld-input" id="olModel" aria-label="${t('ollama.model')}" ${busy && raw('disabled')}>${!m && h`<option value="" selected>${t('ollama.pick')}</option>`}${now.models.map(o => h`<option value="${o.name}" ${o === m && raw('selected')}>${[o.name, o.cloud ? t('ollama.isCloud') : o.bytes && gb(o.bytes / 1e9), o.sees && t('ollama.sees')].filter(Boolean).join(' · ')}</option>`)}</select></div>`;
  }
  function download() {
    const p = now.pulling, have = new Set(now.models.map(m => m.name));
    if (p && !p.error) return h`<div class="field" data-key="ol-pull"><div class="field__text"><b>${t('ollama.pulling', { model: p.name })}</b><small>${p.total ? t('ollama.pulled', { percent: p.percent, done: gb(p.bytes / 1e9), all: gb(p.total / 1e9) }) : gt('status.connecting')}</small></div>
      <ld-progress value="${p.percent}" max="100"></ld-progress><div class="field__line" style="margin-top:12px">${button('olStop', t('cancel'), 'ld-btn--ghost')}</div></div>`;
    return h`<div class="field" data-key="ol-pull"><div class="field__text"><b>${t('ollama.more')}</b><small>${t('ollama.moreSub')}</small>${p?.error && h`<small class="note note--bad">${p.why ? t('ollama.pullFailed', { why: p.why }) : t('ollama.pullLost')}</small>`}</div>
      <div class="field__line ideas">${IDEAS.filter(([name]) => !have.has(name)).map(([name, size]) => button('olPull', `${name} · ${gb(size)}`, '', `data-model="${name}"`))}</div>
      <div class="field__line" data-enter="[data-key=ol-get]"><input class="ld-input" id="olName" placeholder="${t('ollama.namePh')}" aria-label="${t('ollama.namePh')}" maxlength="120" spellcheck="false" autocomplete="off"><button type="button" class="ld-btn" data-act="olPull" data-key="ol-get" ${busy && raw('disabled')}>${t('ollama.pull')}</button><button type="button" class="ld-btn ld-btn--ghost" data-url="https://ollama.com/library">${t('ollama.library')}</button></div></div>`;
  }
  const tile = () => h`<span class="tile ${now?.on ? '' : 'is-off'}" style="--tint:#dfe5ee"><ld-icon name="bot"></ld-icon></span>`;
  const line = right => h`<div class="row" data-key="cx-ollama">${tile()}<div class="row__text"><b>Ollama</b><small>${about()}</small>${now?.running && now.models.length > 0 && h`<small class="${using()?.cloud ? 'note' : ''}">${where()}</small>`}${wrong && h`<small class="note note--bad">${wrong}</small>`}</div><div class="row__trail">${right}</div></div>`;

  W.ollama = {
    load, now: () => now,
    card: () => h`<div class="card">${line(trail())}
      ${now?.running && now.models.length > 0 && models()}
      ${now?.running && (now.models.length ? more('more-ollama', t('ollama.more'), download(), Boolean(now.pulling)) : download())}
      ${now && more('more-ollama-url', t('advanced'), h`<div class="field" data-key="ol-url"><div class="field__text"><b>${t('aiAddress')}</b><small>${t('ollama.addressSub')}</small></div>
        <div class="field__line" data-enter="[data-act=olUrl]"><input class="ld-input ld-mono" id="olUrlIn" value="${now.url}" placeholder="http://127.0.0.1:11434" aria-label="${t('aiAddress')}" maxlength="200" spellcheck="false" autocomplete="off">${button('olUrl', gt('common.save'))}</div></div>`)}</div>`,
    row: () => line(now?.on ? (now.running && !now.gone ? h`<span class="state state--done">${t('tagOn')}</span>` : trail()) : h`<button type="button" class="ld-btn" data-goto="connect">${t('aiConnect')}</button>`),
    change(el) { if (el.id !== 'olModel') return false; if (el.value) run('use', { do: 'use', model: el.value }, t('saved')); return true; },
    acts: {
      olStart: () => run('start', { do: 'start' }), olUse: () => run('use', { do: 'use' }, t('saved')), olOff: () => run('off', { do: 'off' }), olStop: () => run('stop', { do: 'stop' }),
      olPull: el => { const model = el.dataset.model || document.getElementById('olName')?.value.trim(); if (model) run('pull', { do: 'pull', model }); },
      olUrl: () => run('url', { do: 'address', url: document.getElementById('olUrlIn')?.value.trim() || '' }, t('saved'))
    }
  };
})(window);
