'use strict';
// DevTools: send a request, catch webhooks on this computer, and a kit of small converters that work offline.
(function devtoolsPage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html, data } = ld, raw = html.raw, L = ld.toolLogic;
  const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'];
  const req = { method: 'GET', url: 'https://httpbin.org/get', body: '' };
  let answer = null, picked = '', mode = 'json', result = { text: '' }, run = 0;
  const input = { a: {}, b: {} }; // what you typed, per tool of the kit

  const hasBody = () => !['GET', 'HEAD'].includes(req.method);
  function http() {
    if (!answer) return P.empty('send', P.$('http.empty'), P.$('http.emptyText'));
    if (answer.error) return P.empty('alert', P.$('http.failed'), answer.error);
    const tint = answer.okHttp ? 'var(--ld-good)' : 'var(--ld-bad)';
    return html`${P.caps(P.$('http.answer'), raw(html`<span class="ld-inline"><span class="ld-badge" style="--tint:${tint}">${answer.status} ${answer.statusText || ''}</span><small class="ld-muted ld-num">${answer.ms} ms</small>${P.btn('copy-body', 'copy', P.t('common.copy'), { off: !answer.body })}</span>`))}<pre class="tk-code dt-gap" data-scroll>${answer.body || P.$('http.noBody')}</pre>`;
  }
  function webhook() {
    const w = data.webhook, log = w.logs || [];
    if (!w.active) return P.empty('webhook', P.$('hook.off'), P.$('hook.offText'), raw(html`<button type="button" class="ld-btn ld-btn--primary" data-act="hook-start">${P.$('hook.start')}</button>`));
    const head = raw(html`<div class="dt-hook"><span class="ld-dot" style="--tint:var(--ld-good)"></span><code class="ld-grow ld-ellipsis">${w.url}</code>${P.btn('copy-hook', 'copy', P.$('hook.copy'), { text: true, look: 'plain' })}${P.btn('hook-stop', 'stop', P.$('hook.stop'), { text: true })}</div>`);
    if (!log.length) return html`${head}${P.empty('hourglass', P.$('hook.waiting'), P.$('hook.waitingText'))}`;
    const one = log.find(x => x.id === picked) || log[0];
    return html`${head}<div class="tk-cols" style="--cols:210px 1fr"><section>${P.list(log.map(x => P.row({ title: `${x.method} ${x.path || x.url || '/'}`, sub: x.at ? new Date(x.at).toLocaleTimeString(window.__lumadockLocale?.()) : '', act: 'hook-pick', id: x.id })), 'dt-log')}</section><section><pre class="tk-code" data-scroll>${[one.headers, one.body].filter(Boolean).join('\n\n') || P.$('http.noBody')}</pre></section></div>`;
  }
  function kit() {
    if (result.bad) return html`<div class="tk-code dt-bad">${L.KIT.includes(result.bad) ? P.$('kit.bad.' + result.bad) : result.bad}</div>`;
    if (result.lines) return html`<pre class="tk-code dt-diff" data-scroll>${result.lines.map(([sign, text]) => raw(html`<span data-s="${sign}">${text || ' '}</span>`))}</pre>`;
    const note = mode === 'regex' && result.count !== undefined ? P.$('kit.matches', { count: result.count }) : mode === 'jwt' && result.expires ? P.$(result.expires < Date.now() ? 'kit.expired' : 'kit.expires', { when: P.ago(result.expires) }) : mode === 'ts' && result.at ? `${new Date(result.at).toLocaleString(window.__lumadockLocale?.())} · ${P.ago(result.at)}` : mode === 'cron' && result.runs ? P.$('kit.utc') : '';
    return html`${note ? raw(html`<p class="tk-hint dt-note">${note}</p>`) : ''}<pre class="tk-code${result.text ? '' : ' is-empty'}" data-scroll>${result.text || P.$('kit.result')}</pre>`;
  }
  async function compute() {
    const mine = ++run, r = await L.kit(mode, input.a[mode] || '', input.b[mode] || '', p => P.ask('devKitEval', p));
    if (mine === run) { result = r; P.update(); } // typing goes on while the last answer is still on its way
  }

  const P = ld.toolPage({
    view: 'devtools', tabs: ['http', 'webhook', 'kit'], data: ['webhook'],
    split: () => P.tab === 'kit' && !L.NO_FIELD.includes(mode),
    tools: () => (P.tab === 'kit' ? html`${L.NO_FIELD.includes(mode) ? P.btn('again', 'refresh', P.$('kit.again')) : P.btn('kit-clear', 'trash', P.t('common.clear'), { off: !input.a[mode] && !input.b[mode] })}${P.btn('copy-kit', 'copy', P.t('common.copy'), { text: true, look: 'primary', off: !result.text })}` : ''),
    fieldKey: () => (P.tab === 'http' ? hasBody() : P.tab === 'kit' ? mode : ''),
    field: () => {
      if (P.tab === 'http') return html`<form class="ld-stack" data-form="send"><div class="ld-inline">${P.select('method', req.method, METHODS.map(m => [m, m]), P.$('http.method'))}<input class="ld-input ld-grow ld-mono" name="url" maxlength="2000" required value="${req.url}" aria-label="${P.$('http.address')}" placeholder="https://"><button class="ld-btn ld-btn--primary"><ld-icon name="send"></ld-icon>${P.t('common.send')}</button></div>${hasBody() ? raw(html`<textarea class="ld-input ld-mono" name="body" rows="3" maxlength="60000" placeholder='{ "name": "value" }' aria-label="${P.$('http.body')}">${req.body}</textarea>`) : ''}</form>`;
      if (P.tab !== 'kit' || L.NO_FIELD.includes(mode)) return '';
      const area = (name, key) => raw(html`<textarea class="ld-input ld-mono" name="${name}" maxlength="60000" spellcheck="false" placeholder="${P.$(`kit.ph.${key}`)}" aria-label="${P.$(`kit.ph.${key}`)}">${input[name][mode] || ''}</textarea>`);
      const line = key => raw(html`<input class="ld-input ld-mono" name="a" maxlength="500" spellcheck="false" value="${input.a[mode] || ''}" placeholder="${P.$(`kit.ph.${key}`)}" aria-label="${P.$(`kit.ph.${key}`)}">`);
      if (mode === 'regex') return html`${line('regex')}${area('b', 'sample')}`;
      if (mode === 'diff') return html`${area('a', 'diff')}${area('b', 'diff2')}`;
      return mode === 'cron' || mode === 'ts' ? line(mode) : area('a', mode);
    },
    bar: () => (P.tab === 'kit' ? html`<div class="dt-modes">${L.KIT.map(m => raw(html`<button type="button" class="ld-chip" data-act="mode" data-id="${m}" aria-pressed="${m === mode}">${P.$('kit.' + m)}</button>`))}</div>` : ''),
    panel: () => ({ http, webhook, kit })[P.tab](),
    load: tab => { if (tab === 'webhook') data.refresh('webhook'); if (tab === 'kit') compute(); },
    inputs: { url: v => { req.url = v; }, body: v => { req.body = v; }, a: v => { input.a[mode] = v; compute(); }, b: v => { input.b[mode] = v; compute(); } },
    picks: { method: v => { req.method = v; } },
    forms: {
      send: async () => {
        const url = /^https?:\/\//i.test(req.url.trim()) ? req.url.trim() : `http://${req.url.trim()}`;
        const r = await P.ask('httpSend', { method: req.method, url, body: hasBody() ? req.body : '' });
        answer = r.ok ? r : { error: r.error || P.t('toolPages.failed') };
      }
    },
    acts: {
      'copy-body': () => P.copy(answer?.body, 'copy-body'), 'copy-hook': () => P.copy(data.webhook.url, 'copy-hook'), 'copy-kit': () => P.copy(result.text, 'copy-kit'),
      'hook-start': async () => { const r = await P.get('webhookStart'); if (r) data.set('webhook', r); },
      'hook-stop': async () => { const r = await P.get('webhookStop'); if (r) data.set('webhook', r); },
      'hook-pick': id => { picked = id; },
      mode: id => { mode = id; result = { text: '' }; compute(); }, again: () => compute(),
      'kit-clear': () => { delete input.a[mode]; delete input.b[mode]; P.resetField(); compute(); P.focus(); }
    },
    css: `
.tk-devtools>.tk-head{order:-2}.tk-devtools>.tk-bar{order:-1}
.dt-gap{margin-top:6px}.dt-modes{display:flex;flex-wrap:wrap;gap:5px}.dt-note{padding:0 3px 6px}.dt-bad{color:var(--ld-bad);font-family:var(--ld-font)}
.dt-hook{display:flex;align-items:center;gap:9px;flex:none;margin-bottom:8px;padding:6px 7px 6px 13px;border-radius:var(--ld-radius-md);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1)}.dt-hook code{font:12px var(--ld-font-mono);user-select:text}
.dt-log .ld-row__title{font:600 11px var(--ld-font-mono)}.dt-diff{display:block}.dt-diff span{display:block;padding:0 6px;border-radius:4px}.dt-diff [data-s="-"]{background:color-mix(in srgb,var(--ld-bad) 18%,transparent);color:#ffb3b3}.dt-diff [data-s="+"]{background:color-mix(in srgb,var(--ld-good) 16%,transparent);color:#cdf3b1}`
  });
})();
