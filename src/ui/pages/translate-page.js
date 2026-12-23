'use strict';
// Translate: your text on the left, the translation on the right. The language you write in is found by itself.
(function translatePage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html } = ld, raw = html.raw;
  const TO = ['tr', 'en', 'de', 'fr', 'es', 'ja'], MAX = 1000;
  let to = '', text = '', result = null, round = 0;
  const target = () => to || (window.__lumadockLocale?.().startsWith('tr') ? 'tr' : 'en');
  const name = code => { try { return new Intl.DisplayNames([window.__lumadockLocale?.() || 'en'], { type: 'language' }).of(code); } catch { return code; } };

  async function translate() {
    if (!text.trim()) { P.focus('text'); return; }
    const mine = ++round, r = await P.get('translateText', text.trim(), 'auto', target());
    if (mine !== round) return; // another language was picked meanwhile
    if (r) result = r;
  }
  const P = ld.toolPage({
    view: 'translate', split: () => true,
    field: () => html`<textarea class="ld-input" name="text" maxlength="${MAX}" spellcheck="false" placeholder="${P.$('placeholder')}" aria-label="${P.$('placeholder')}">${text}</textarea><div class="ld-inline"><small class="tk-hint ld-num tr-count"></small><span class="ld-grow"></span><button type="button" class="ld-btn ld-btn--sm ld-btn--primary" data-act="go">${P.$('go')}</button></div>`,
    panel: () => (result ? html`<div class="tk-code tr-out" data-scroll>${result.translated}</div><div class="ld-inline tr-foot"><small class="tk-hint">${result.from && result.from !== 'auto' ? `${name(result.from)} → ${name(result.to)}` : name(result.to)}</small><span class="ld-grow"></span>${P.btn('turn', 'swap', P.$('turn'))}${P.btn('copy', 'copy', P.t('common.copy'))}</div>`
      : html`<div class="tk-code is-empty">${P.$('empty')}</div><div class="tr-foot"></div>`),
    bar: () => html`<span>${P.$('to')}</span>${TO.map(code => raw(html`<button type="button" class="ld-chip" data-act="to" data-id="${code}" aria-pressed="${code === target()}">${name(code)}</button>`))}`,
    drawn: () => { const n = P.el.field.querySelector('.tr-count'), left = `${text.length} / ${MAX}`; if (n && n.textContent !== left) n.textContent = left; },
    render: page => page.el.field.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); page.el.field.querySelector('[data-act="go"]')?.click(); } }),
    enter: () => setTimeout(() => P.focus('text'), 60),
    inputs: { text: v => { text = v; if (!v.trim()) { round++; result = null; } } },
    acts: {
      go: translate, to: code => { to = code; if (text.trim() && result) return translate(); }, copy: () => P.copy(result.translated),
      turn: () => { // the answer becomes the question
        const back = result.from?.slice(0, 2); text = result.translated.slice(0, MAX); if (TO.includes(back)) to = back; result = null; P.setValue('text', text); return translate();
      }
    },
    css: '.tr-out{font:var(--ld-fs-md)/1.5 var(--ld-font)}.tr-foot{height:28px;margin-top:8px;flex:none}'
  });
})();
