'use strict';
// Tools: every tool app from the registry, grouped (Developer · Screen · Everyday), with search.
// Replaces the old 20-tile "Apps" grid; Media, AI and Shelf apps live in their own sections.
(function toolsPage() {
  const ld = window.ld;
  if (!ld?.pages || !ld?.apps) return;
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const { html } = ld;
  const GROUPS = ['dev', 'screen', 'everyday'];
  let query = '';
  let statusAt = 0;

  // Old entry points ("Apps" from shortcuts, palette, tray menu) open the new page.
  /* global setView */
  const baseSetView = setView;
  setView = (view, ...rest) => baseSetView(view === 'apps' ? 'tools' : view, ...rest);

  const matches = (app, q) => !q || `${app.name} ${app.status} ${app.id}`.toLocaleLowerCase().includes(q);

  function render(root) {
    root.innerHTML = html`
      <ld-page heading="${t('launcher.title')}" subheading="${t('launcher.subtitle')}">
        <div slot="actions" class="ld-inline">
          <input class="ld-input" type="search" data-q placeholder="${t('launcher.search')}" style="width:200px;height:30px" aria-label="${t('launcher.search')}">
          <button class="ld-btn ld-btn--icon ld-btn--ghost" data-edit title="${t('launcher.edit')}" aria-label="${t('launcher.edit')}"><ld-icon name="settings"></ld-icon></button>
        </div>
        <div class="ld-stack" style="--gap:14px" data-groups></div>
      </ld-page>`;
    const input = root.querySelector('[data-q]');
    input.addEventListener('input', () => { query = input.value.trim().toLocaleLowerCase(); draw(root); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { const first = root.querySelector('ld-tile'); if (first) ld.apps.open(first.getAttribute('app')); }
      if (e.key === 'Escape') { input.value = ''; query = ''; draw(root); }
    });
    root.querySelector('[data-edit]').addEventListener('click', () => window.lumadock?.settingsOpen?.('apps'));
    root.addEventListener('ld-open', e => { window.__lumadockHaptic?.('level'); ld.apps.open(e.detail.id); });
    draw(root);
  }

  function draw(root) {
    const box = root.querySelector('[data-groups]');
    const groups = GROUPS.map(g => ({ g, apps: ld.apps.list({ group: g }).map(a => ld.apps.view(a.id)).filter(a => matches(a, query)) }))
      .filter(x => x.apps.length);
    if (!groups.length) {
      box.innerHTML = html`<ld-empty icon="search" heading="${t('launcher.empty', { q: query })}"></ld-empty>`;
      return;
    }
    box.innerHTML = groups.map(({ g, apps }) => html`
      <section>
        <div class="ld-caps" style="margin:0 2px 8px">${t('launcher.groups.' + g)}</div>
        <div class="ld-grid" style="--cols:3">${apps.map(a => html.raw(html`<ld-tile app="${a.id}" icon="${a.icon}" tint="${a.tint}" heading="${a.name}" status="${a.status}"></ld-tile>`))}</div>
      </section>`).join('');
  }

  // Statuses follow live state (streak, ports, weather…) without re-rendering the page.
  function refresh(root) {
    const now = performance.now();
    if (now - statusAt < 1000) return;
    statusAt = now;
    for (const tile of root.querySelectorAll('ld-tile[app]')) {
      const v = ld.apps.view(tile.getAttribute('app'));
      if (!v) continue;
      if (tile.getAttribute('status') !== v.status) tile.setAttribute('status', v.status);
      if (tile.getAttribute('tint') !== v.tint) tile.setAttribute('tint', v.tint);
    }
  }

  ld.pages.define('tools', {
    height: 320,
    render,
    onEnter: root => { draw(root); statusAt = 0; },
    onTick: refresh
  });
})();
