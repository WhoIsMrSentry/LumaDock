'use strict';
// Mirror: a look at yourself before a call. The camera runs only while this page is open.
(function mirrorPage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html } = ld;
  let stream = null, wanted = false, failed = false;

  function stop() { wanted = false; for (const track of stream?.getTracks() || []) track.stop(); stream = null; }
  async function start() {
    wanted = true; failed = false; P.update();
    if (window.lumadock.platform === 'darwin' && !(await P.ask('permissionNeed', 'camera')).granted) return; // (the island says what for, and comes back here)
    if (!wanted) return;
    try {
      const got = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
      if (!wanted) { for (const track of got.getTracks()) track.stop(); return; } // the page was closed meanwhile
      stream = got; P.el.panel.querySelector('video').srcObject = got;
      window.dispatchEvent(new CustomEvent('lumadock:badge', { detail: 'mirror' }));
    } catch { if (wanted) { failed = true; P.update(); } }
  }
  const P = ld.toolPage({
    view: 'mirror',
    panel: () => (failed ? P.empty('camera', P.$('noCamera'), P.$('noCameraText'), html.raw(html`<button type="button" class="ld-btn" data-act="again">${P.t('common.tryAgain')}</button>`)) : html`<video class="mi-video" autoplay muted playsinline></video>`),
    bar: () => (failed ? '' : html`<ld-icon name="camera" size="13"></ld-icon><span>${P.$('hint')}</span>`),
    acts: { again: () => { start(); } },
    enter: () => { start(); }, leave: stop,
    css: '.mi-video{width:100%;height:100%;min-height:0;flex:1 1 0;object-fit:cover;border-radius:var(--ld-radius-lg);transform:scaleX(-1);background:var(--ld-surface-1)}'
  });
})();
