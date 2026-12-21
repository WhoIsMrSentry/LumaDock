'use strict';
// Vault: two-step login codes, secrets, a password maker and an encrypted backup. Everything stays on this computer;
// secrets never come back to this page, the main process copies them and clears the clipboard again.
(function vaultPage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html, data } = ld, raw = html.raw, L = ld.toolLogic;
  const KINDS = ['API Key', 'Password', 'Database', 'Token', 'Other']; // saved like this, shown in your language
  let totp = null, protection = '', secrets = null, adding = false, step = 0;
  const gen = { passphrase: false, length: 20, words: 4, symbols: true, value: '', copied: false };

  const left = item => { const period = item.period || 30; return period - (Math.floor(Date.now() / 1000) % period); };
  const pretty = code => String(code || '').replace(/^(\d{3})(\d+)$/, '$1 $2');
  const loadTotp = async () => { const r = await P.get('totpList'); if (!r) { totp ||= []; return; } totp = r.items || []; protection = r.protection || ''; P.update(); };
  const loadSecrets = async () => { const r = await P.get('secretList'); secrets = r?.items || secrets || []; P.update(); };
  const add = text => raw(html`<button type="button" class="ld-btn ld-btn--primary" data-act="add">${text}</button>`);

  const draw = {
    codes() {
      if (!totp) return P.loading();
      if (!totp.length) return P.empty('lock', P.$('noCodes'), P.$('noCodesText'), adding ? '' : raw(html`${add(P.$('addCode'))}<button type="button" class="ld-btn" data-act="scan"><ld-icon name="qr"></ld-icon>${P.$('scan')}</button>`));
      return P.list(totp.map(x => P.row({ icon: 'lock', tint: '#38f8b2', title: x.issuer || x.account, sub: x.issuer ? x.account : '', act: 'copy-code', id: x.id, hint: P.$('copyCode'),
        trail: raw(html`<b class="va-code ld-num">${pretty(x.code)}</b><span class="va-left" data-period="${x.period || 30}"><ld-progress variant="ring" value="${left(x)}" max="${x.period || 30}" tint="#38f8b2"></ld-progress><i class="ld-num">${left(x)}</i></span>${P.btn('copy-code', 'copy', P.$('copyCode'), { id: x.id })}${P.btn('drop-code', 'trash', P.$('remove', { name: x.issuer || x.account }), { id: x.id, sure: true })}`) })));
    },
    secrets() {
      if (!secrets) return P.loading();
      if (!secrets.length) return P.empty('vault', P.$('noSecrets'), P.$('noSecretsText'), adding ? '' : add(P.$('addSecret')));
      return P.list(secrets.map(x => P.row({ icon: { Password: 'lock', Database: 'disk', Token: 'hash' }[x.category] || 'vault', tint: '#ffd166', title: x.name, sub: KINDS.includes(x.category) ? P.$('kind.' + KINDS.indexOf(x.category)) : x.category, act: 'copy-secret', id: x.id, hint: P.$('copySecret'),
        trail: raw(html`<span class="va-dots" aria-hidden="true">••••••••</span>${P.btn('copy-secret', 'copy', P.$('copySecret'), { id: x.id })}${P.btn('drop-secret', 'trash', P.$('remove', { name: x.name }), { id: x.id, sure: true })}`) })));
    },
    password() {
      const n = L.bits(gen), how = L.strength(n), tint = { weak: 'var(--ld-bad)', fine: 'var(--ld-warn)', strong: 'var(--ld-good)' }[how];
      return html`<div class="va-pass"><output class="ld-mono">${gen.value || ' '}</output>${P.btn('new', 'refresh', P.$('another'))}${P.btn('copy-pass', gen.copied ? 'check' : 'copy', P.t('common.copy'), { text: true, look: 'primary', off: !gen.value })}</div>
        <div class="va-strong"><ld-progress value="${Math.min(120, n)}" max="120" tint="${tint}"></ld-progress><span style="color:${tint}">${P.$('strength.' + how)}</span></div>`;
    },
    backup: () => html`<div class="va-backup"><ld-icon name="archive" size="22"></ld-icon><p>${P.$('backupText')}</p></div>`
  };
  async function generate() {
    const r = await P.get('passwordGen', gen.passphrase ? { passphrase: true, words: gen.words } : { length: gen.length, symbols: gen.symbols });
    if (r) { gen.value = r.password; gen.copied = false; P.update(); }
  }
  const pass = async (channel, form, done) => {
    const word = form.querySelector('[name=pass]').value;
    if (word.length < 6) { P.say(P.$('passShort'), true); return; }
    const r = await P.get(channel, word); if (!r || r.cancelled) return;
    form.reset(); done(r);
  };

  const P = ld.toolPage({
    view: 'vault', tabs: ['codes', 'secrets', 'password', 'backup'],
    tools: () => (P.tab === 'codes' && totp?.length ? html`${P.btn('scan', 'qr', P.$('scan'))}${P.btn('add', adding ? 'close' : 'plus', P.$(adding ? 'cancel' : 'addCode'))}` : P.tab === 'secrets' && secrets?.length ? html`${P.btn('add', adding ? 'close' : 'plus', P.$(adding ? 'cancel' : 'addSecret'))}` : ''),
    fieldKey: () => (P.tab === 'password' ? gen.passphrase : adding),
    field: () => {
      if (P.tab === 'codes' && adding) return html`<form class="ld-inline" data-form="code"><input class="ld-input" name="issuer" maxlength="60" style="width:130px" placeholder="${P.$('service')}"><input class="ld-input" name="account" maxlength="80" style="width:150px" placeholder="${P.$('account')}"><input class="ld-input ld-grow" name="secret" maxlength="4000" required autocomplete="off" placeholder="${P.$('secretKey')}"><button class="ld-btn ld-btn--primary">${P.t('common.add')}</button></form>`;
      if (P.tab === 'secrets' && adding) return html`<form class="ld-inline" data-form="secret"><input class="ld-input" name="name" maxlength="48" required style="width:170px" placeholder="${P.$('name')}">${P.select('kind', KINDS[0], KINDS.map((k, i) => [k, P.$('kind.' + i)]), P.$('kindLabel'))}<input class="ld-input ld-grow" name="value" type="password" maxlength="12000" required autocomplete="off" placeholder="${P.$('value')}"><button class="ld-btn ld-btn--primary">${P.t('common.save')}</button></form>`;
      if (P.tab === 'password') return html`<div class="va-gen"><ld-segmented data-on="style" value="${gen.passphrase ? 'words' : 'random'}"><button type="button" value="random">${P.$('random')}</button><button type="button" value="words">${P.$('words')}</button></ld-segmented>
        ${gen.passphrase ? raw(html`<ld-slider data-on="words" min="3" max="7" value="${gen.words}" label="${P.$('wordCount')}"></ld-slider><b class="ld-num" data-n>${gen.words}</b><span>${P.$('wordCount')}</span>`) : raw(html`<ld-slider data-on="length" min="8" max="64" value="${gen.length}" label="${P.$('length')}"></ld-slider><b class="ld-num" data-n>${gen.length}</b><span>${P.$('length')}</span><span class="va-sym">${P.$('symbols')}</span>${P.toggle('symbols', gen.symbols, P.$('symbols'))}`)}</div>`;
      if (P.tab === 'backup') return html`<form class="ld-inline" data-form="backup"><input class="ld-input ld-grow" name="pass" type="password" maxlength="200" autocomplete="off" placeholder="${P.$('passphrase')}"><button class="ld-btn ld-btn--primary"><ld-icon name="upload"></ld-icon>${P.$('export')}</button><button type="button" class="ld-btn" data-act="import"><ld-icon name="download"></ld-icon>${P.$('import')}</button></form>`;
      return '';
    },
    panel: () => draw[P.tab](),
    bar: () => (P.tab === 'codes' && totp?.length || P.tab === 'secrets' && secrets?.length ? html`<ld-icon name="shield" size="13"></ld-icon><span>${P.$('clears')}${protection ? ` · ${protection}` : ''}</span>` : ''),
    load: tab => { adding = false; P.update(); if (tab === 'codes') loadTotp(); else if (tab === 'secrets') loadSecrets(); else if (tab === 'password' && !gen.value) generate(); },
    // The rings run by themselves; new codes are fetched when a 30 second step ends.
    tick: () => {
      const now = Math.floor(Date.now() / 1000); if (P.tab !== 'codes' || now === step || !totp?.length) return;
      step = now;
      for (const el of P.el.panel.querySelectorAll('.va-left')) { const period = Number(el.dataset.period), n = period - (now % period); el.firstElementChild.setAttribute('value', n); el.lastElementChild.textContent = n; el.classList.toggle('is-late', n <= 5); }
      if (totp.some(x => now % (x.period || 30) === 0)) loadTotp();
    },
    picks: { style: v => { gen.passphrase = v === 'words'; return generate(); }, symbols: v => { gen.symbols = v; return generate(); }, length: v => { gen.length = Number(v); return generate(); }, words: v => { gen.words = Number(v); return generate(); } },
    inputs: { length: v => { P.el.field.querySelector('[data-n]').textContent = v; }, words: v => { P.el.field.querySelector('[data-n]').textContent = v; } },
    acts: {
      add: () => { adding = !adding; setTimeout(() => P.focus(), 0); },
      scan: () => { setMode('rest'); setTimeout(() => window.lumadock.snipStart?.({ autoAction: 'qr-2fa' }), 90); },
      'copy-code': async id => { if (await P.get('totpCopy', id)) { P.flag('copy-code', id); P.say(P.$('copied')); } },
      'copy-secret': async id => { if (await P.get('secretCopy', id)) { P.flag('copy-secret', id); P.say(P.$('copied')); } },
      'drop-code': async id => { const r = await P.get('totpDel', id); if (r) totp = r.items || []; },
      'drop-secret': async id => { const r = await P.get('secretDel', id); if (r) secrets = r.items || []; },
      new: () => generate(), 'copy-pass': () => P.copy(gen.value, 'copy-pass'),
      import: () => pass('vaultImport', P.el.field.querySelector('form'), r => { totp = r.totpItems || null; secrets = r.secretItems || null; P.say(P.$('imported', { count: r.imported ?? 0 })); })
    },
    forms: {
      code: async v => {
        const key = v.secret.trim(), r = await P.get('totpAdd', /^otpauth/i.test(key) ? { uri: key } : { issuer: v.issuer.trim(), account: v.account.trim(), secret: key });
        if (r) { totp = r.items || []; adding = false; P.say(data.addedText(r)); }
      },
      secret: async (v, form) => { const r = await P.get('secretAdd', { name: v.name.trim(), category: form.querySelector('select').value, value: v.value }); if (r) { secrets = r.items || []; adding = false; } },
      backup: (_v, form) => pass('vaultExport', form, r => P.say(P.$('exported', { count: r.count ?? 0 })))
    },
    leave: () => { adding = false; gen.value = ''; },
    css: `
.va-code{font:600 17px var(--ld-font-mono);letter-spacing:.04em;color:var(--ld-text-strong);margin-right:4px}
.va-left{position:relative;display:grid;place-items:center;width:26px;height:26px;margin-right:4px}.va-left ld-progress{--size:26px}.va-left i{position:absolute;font:600 9px var(--ld-font);color:var(--ld-text-2)}.va-left.is-late{--ld-text-2:var(--ld-warn)}.va-left.is-late ld-progress{--tint:var(--ld-warn)!important}
.va-dots{color:var(--ld-text-4);letter-spacing:.1em;margin-right:4px}
.va-gen{display:flex;align-items:center;gap:10px;font-size:var(--ld-fs-sm);color:var(--ld-text-2)}.va-gen ld-slider{width:150px}.va-gen b{min-width:18px;text-align:right;color:var(--ld-text-strong)}.va-sym{margin-left:auto}
.va-pass{display:flex;align-items:center;gap:6px;margin-top:6px;padding:14px 12px 14px 18px;border-radius:var(--ld-radius-lg);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1)}.va-pass output{flex:1;min-width:0;max-height:78px;overflow:auto;font-size:19px;line-height:1.35;color:var(--ld-text-strong);overflow-wrap:anywhere;user-select:text}
.va-strong{display:flex;align-items:center;gap:12px;margin:12px 6px 0;font-size:var(--ld-fs-sm);font-weight:var(--ld-fw-semibold)}.va-strong ld-progress{flex:1}
.va-backup{display:flex;gap:14px;align-items:flex-start;margin:8px 4px;max-width:520px;font-size:var(--ld-fs-sm);color:var(--ld-text-2)}.va-backup ld-icon{color:#38f8b2;margin-top:2px}`
  });
})();
