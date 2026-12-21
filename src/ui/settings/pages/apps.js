'use strict';
// Apps: which ones are in your LumaDock. The list is the island's own (src/ui/apps.js), in the places where you find them there.
(function (root) {
  const W = root.LumaSettings, { h, raw, t, gt, get, S } = W;
  const SHOP = 'https://lumadock.app/lumadock/#packs', PACK = { spotify: 'music', focus: 'focus', tray: 'focus', clips: 'focus', note: 'focus' };
  let state = null, licence = null, message = '', changes = 0;

  async function load() {
    const before = changes, r = await get({ kind: 'apps' });
    if (r?.ok && before === changes) state = r;
  }
  const buddy = () => ({ id: 'buddy', name: t('buddyName'), about: t('buddyAbout'), icon: 'wave', tint: '#8fb8ff', section: 'more' });
  const places = () => [
    ['media', 'media', gt('nav.media')], ['ai', 'ai', gt('nav.ai')], ['shelf', 'shelf', gt('nav.shelf')],
    ...['dev', 'screen', 'everyday'].map(g => [g, g === 'dev' ? 'devtools' : g === 'screen' ? 'monitor' : 'sun', `${gt('nav.tools')} · ${gt('launcher.groups.' + g)}`]),
    ['more', 'wave', t('appsMore')]
  ];
  const place = a => (a.section === 'tools' ? a.group : a.section === 'system' ? '' : a.section);
  const all = () => [...state.apps.filter(a => a.id !== 'settings'), buddy()];
  const about = a => a.about || (t('appsAbout')[a.id] || '');

  function card(a) {
    const locked = state.locked.includes(a.id), on = !locked && !state.off.includes(a.id);
    return h`<div class="app ${on ? '' : 'is-off'}" data-key="app-${a.id}"><span class="tile ${on ? '' : 'is-off'}" style="--tint:${a.tint}"><ld-icon name="${a.icon}"></ld-icon></span><div class="row__text"><b>${a.name}</b><small>${about(a)}</small></div>
      ${a.fixed ? h`<span class="state">${t('always')}</span>` : locked ? h`<button type="button" class="ld-btn ld-btn--sm" data-url="${SHOP}">${t('locked', { pack: t('packNames.' + PACK[a.id]) })}</button>` : h`<ld-toggle data-app="${a.id}" label="${a.name}" ${on && raw('checked')}></ld-toggle>`}</div>`;
  }
  // Packs (license-main.cjs): bought on lumadock.app, opened here with the code from the e-mail. Everything is free during the beta.
  function packs() {
    if (!licence || licence.free) return '';
    const names = (licence.packs || []).map(p => t('packNames.' + p));
    return h`<div class="card" data-key="packs"><div class="row"><span class="tile" style="--tint:#ffb35c"><ld-icon name="sparkles"></ld-icon></span><div class="row__text"><b>${t('packsTitle')}</b><small>${names.length ? t('packsHave', { list: names.join(', ') }) : t('packsFree')}</small></div><button type="button" class="ld-btn" data-url="${SHOP}">${t('seePacks')}<ld-icon name="external"></ld-icon></button></div>
      <div class="field"><div class="field__line" data-enter="[data-act=code]"><input class="ld-input ld-mono" id="packCode" placeholder="${t('codePh')}" maxlength="40" spellcheck="false" autocomplete="off"><button type="button" class="ld-btn ld-btn--primary" data-act="code">${t('codeBtn')}</button>${licence.code && h`<button type="button" class="ld-btn ld-btn--ghost" data-act="uncode">${t('codeRemove')} (${licence.code})</button>`}</div>${message && h`<small class="note">${message}</small>`}</div></div>`;
  }

  W.page('apps', {
    load,
    view() {
      if (!state) return h`<p class="empty">${t('loading')}</p>`;
      const list = all(), on = list.filter(a => a.fixed || (!state.off.includes(a.id) && !state.locked.includes(a.id))).length;
      return h`${packs()}<p class="lead">${t('appsCount', { on, total: list.length })}</p>${places().map(([id, icon, title]) => h`<section class="block" data-key="place-${id}"><header class="block__head"><h2><ld-icon name="${icon}"></ld-icon>${title}</h2></header><div class="apps">${list.filter(a => (a.id === 'buddy' ? 'more' : place(a)) === id).map(card)}</div></section>`)}`;
    },
    async change(el) {
      const id = el.dataset.app; if (!id) return;
      const on = el.checked; changes++;
      state.off = on ? state.off.filter(x => x !== id) : [...state.off, id]; W.draw();
      const mine = changes, r = await get({ kind: 'apps', id, on });
      if (r?.ok && mine === changes) { state = r; W.draw(); }
    },
    acts: {
      async code() {
        const code = document.getElementById('packCode').value.trim(); if (!code) return;
        message = t('codeChecking'); W.draw();
        const r = await S.license.activate(code).catch(() => null);
        message = r?.ok ? t('codeOk') : !r || r.error === 'offline' ? t('codeOffline') : r.error;
        if (r?.ok) licence = r;
        W.load();
      },
      async uncode() { licence = await S.license.remove(); message = ''; W.load(); }
    },
    start() {
      S.license.get().then(v => { licence = v; if (W.tab() === 'apps') W.draw(); }).catch(() => {});
      S.license.onChange(v => { licence = v; if (W.tab() === 'apps') W.load(); });
    },
    beforeFind: () => { if (!state) load(); },
    find: () => (state ? all().map(a => ({ key: 'app-' + a.id, icon: a.icon, title: a.name, sub: about(a) })) : [])
  });
})(window);
