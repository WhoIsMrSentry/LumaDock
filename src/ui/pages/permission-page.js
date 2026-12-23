'use strict';
// macOS only: before the system asks for a permission, the island says what it is for. It comes up when you use something
// that needs one for the first time (src/main/mac-permissions-main.cjs); nothing asks by itself.
(function permissionPage() {
  const ld = window.ld, api = window.lumadock;
  if (!ld?.toolPage || !api.onPermission) return;
  /* global currentView, mode, setMode, setView */
  const { html } = ld;
  const ICONS = { screen: 'monitor', music: 'music', camera: 'camera', microphone: 'mic', downloads: 'download', clipboard: 'clips' };
  let ask = null, waiting = false, open = false, back = { view: 'home', mode: 'rest' };

  /** Back to where you were. Without the permission the mirror would only ask again. */
  function away(granted) {
    const to = !granted && back.view === 'mirror' ? 'tools' : back.view;
    ask = null;
    if (back.mode === 'expanded') setView(to); else { setView('home'); setMode('rest'); }
  }
  const button = (act, text, look = '') => html.raw(html`<button type="button" class="ld-btn ${look}" data-act="${act}">${P.$(text)}</button>`);
  const P = ld.toolPage({
    view: 'permission', icon: 'shield', height: 340,
    panel: () => {
      if (!ask) return '';
      if (waiting) return P.empty(ICONS[ask.kind], P.$('waiting'), P.$(ask.kind === 'screen' ? 'waitingScreen' : 'waitingText'));
      if (ask.state === 'denied') return P.empty(ICONS[ask.kind], P.$('denied'), P.$(`turnOn.${ask.kind}`), html.raw(html`${ask.kind === 'screen' ? button('restart', 'restart') : ''}${button('settings', 'openSettings', 'ld-btn--primary')}`));
      return P.empty(ICONS[ask.kind], P.$(`kinds.${ask.kind}.title`), P.$(`kinds.${ask.kind}.text`), html.raw(html`${button('no', 'notNow')}${button('yes', 'continue', 'ld-btn--primary')}`));
    },
    bar: () => (ask && !waiting && ask.state !== 'denied' ? html`<ld-icon name="shield" size="13"></ld-icon><span>${P.$(ask.kind === 'screen' ? 'nextScreen' : 'next')}</span>` : ''),
    acts: {
      no: () => { const { id } = ask; api.permissionAnswer(id, false); away(false); },
      yes: async () => {
        const mine = ask; waiting = true; P.update();
        const r = await P.ask('permissionAnswer', mine.id, true);
        waiting = false; if (ask !== mine) return;
        if (r.state === 'granted') { if (open) away(true); return; }
        mine.state = 'denied'; P.update();
      },
      settings: () => { P.ask('permissionSettings', ask.kind); },
      restart: () => { P.ask('permissionRestart'); }
    },
    enter: () => { open = true; },
    leave: () => { open = false; if (ask && !waiting) api.permissionAnswer(ask.id, false); } // closed without an answer: not now
  });
  api.onPermission(next => {
    if (currentView !== 'permission') back = { view: currentView, mode };
    ask = next; waiting = false; ld.pages.open('permission'); window.__lumadockKeepOpen?.(20000); P.update();
  });
})();
