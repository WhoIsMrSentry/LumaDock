'use strict';
// Market: a converter for money, gold and coins, and the prices you look at most.
(function marketPage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html, data } = ld, raw = html.raw, L = ld.toolLogic;
  const TINTS = { USD: '#5ef2b6', EUR: '#8ab4ff', GBP: '#b98cff', GAU: '#ffd166', XAU: '#ffd166', BTC: '#ffb35c', ETH: '#8ab4ff', SOL: '#b98cff' };
  let from = 'USD', to = 'TRY', amount = '100';
  const loc = () => window.__lumadockLocale?.();
  const result = () => L.convert(amount, from, to, data.market?.rates);
  const codes = () => L.FX_CODES.map(c => [c, c === 'GAU' ? P.$('gram') : c === 'XAU' ? P.$('ounce') : c]);

  const card = x => {
    const [base, quote] = String(x.pair).split('/'), up = x.change > 0, has = x.change !== null && x.change !== undefined;
    return raw(html`<button type="button" class="ma-card${base === from && quote === to ? ' is-on' : ''}" data-act="pair" data-id="${x.pair}" style="--tint:${TINTS[base] || '#8ab4ff'}"><span>${base === 'GAU' ? P.$('gram') : base}<i>${quote}</i></span><b class="ld-num">${x.symbol}${x.price}</b>${has ? raw(html`<small class="ld-num ${x.change === 0 ? '' : up ? 'is-up' : 'is-down'}">${x.change === 0 ? '' : raw(html`<ld-icon name="${up ? 'arrowUp' : 'arrowDown'}" size="11"></ld-icon>`)}${Math.abs(x.change).toLocaleString(loc(), { maximumFractionDigits: 2 })}%</small>`) : raw('<small>&nbsp;</small>')}</button>`);
  };
  const P = ld.toolPage({
    view: 'market', data: ['market'],
    tools: () => P.btn('refresh', 'refresh', P.t('common.refresh')),
    fieldKey: () => `${from}/${to}`,
    field: () => html`<div class="ma-fx"><input class="ld-input ld-num" name="amount" inputmode="decimal" maxlength="16" autocomplete="off" value="${amount}" aria-label="${P.$('amount')}">${P.select('from', from, codes(), P.$('from'))}${P.btn('swap', 'swap', P.$('swap'))}${P.select('to', to, codes(), P.$('to'))}<output class="ld-num"></output>${P.btn('copy', 'copy', P.t('common.copy'))}</div>`,
    panel: () => {
      const m = data.market; if (!m) return P.loading();
      if (!m.items?.length) return P.empty('market', P.$('offline'), P.$('offlineText'), raw(html`<button type="button" class="ld-btn" data-act="refresh">${P.t('common.tryAgain')}</button>`));
      return html`<div class="ma-grid">${m.items.slice(0, 6).map(card)}</div>`;
    },
    drawn: () => {
      const n = result(), out = P.el.field.querySelector('output'); if (!out) return;
      const text = n === null ? '—' : `${L.money(n, loc())} ${to === 'GAU' ? P.$('gram') : to === 'XAU' ? P.$('ounce') : to}`;
      if (out.textContent !== text) { out.textContent = text; out.title = text; }
    },
    load: () => { data.refresh('market', false); },
    inputs: { amount: v => { amount = v; } }, picks: { from: v => { if (v === to) to = from; from = v; }, to: v => { if (v === from) from = to; to = v; } },
    acts: {
      refresh: async () => { if (!await data.refresh('market', true)) P.say(P.$('offline'), true); },
      swap: () => { [from, to] = [to, from]; }, copy: () => { const n = result(); return n === null ? undefined : P.copy(String(Number(n.toPrecision(10)))); },
      pair: pair => { [from, to] = pair.split('/'); if (!Number(String(amount).replace(',', '.'))) { amount = '1'; } }
    },
    css: `
.ma-fx{display:flex;align-items:center;gap:7px;padding:9px 10px;border-radius:var(--ld-radius-lg);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1)}.ma-fx .ld-input{height:38px}.ma-fx input{width:124px;font-size:var(--ld-fs-lg);font-weight:var(--ld-fw-semibold)}.ma-fx .tk-select{width:104px;flex:none}
.ma-fx output{flex:1;min-width:0;padding:0 6px;text-align:right;font-size:var(--ld-fs-xl);font-weight:var(--ld-fw-bold);letter-spacing:-.02em;color:var(--ld-accent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;user-select:text}
.ma-grid{display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:1fr;gap:8px;flex:1 1 0;min-height:0}
.ma-card{display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:1px;min-width:0;padding:6px 15px;border:0;border-radius:var(--ld-radius-md);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1);text-align:left;cursor:pointer;transition:background var(--ld-dur-fast)}
.ma-card:hover{background:var(--ld-surface-2)}.ma-card.is-on{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--tint) 45%,transparent)}.ma-card span{display:flex;gap:6px;font-size:var(--ld-fs-sm);font-weight:var(--ld-fw-semibold);color:var(--tint)}.ma-card i{font-style:normal;color:var(--ld-text-4)}
.ma-card b{font-size:var(--ld-fs-xl);line-height:1.25;color:var(--ld-text-strong);letter-spacing:-.02em}.ma-card small{display:flex;align-items:center;gap:3px;font-size:var(--ld-fs-xs);color:var(--ld-text-3)}.ma-card .is-up{color:var(--ld-good)}.ma-card .is-down{color:var(--ld-bad)}`
  });
})();
