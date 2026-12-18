'use strict';
// The island shell for DOM pages. A page is plain DOM built with the design system (src/ui/ds) and sits on
// the canvas island's content area; the canvas keeps only the island frame, the character and effects.
//
//   ld.pages.define('tools', {
//     height: 300,                         // island height while this page is open (optional)
//     render(root) { root.innerHTML = … }, // once, on first open
//     onEnter(root) {}, onLeave(root) {},  // every open / close
//     onTick(root) {}                      // every frame while shown (keep it cheap)
//   });
//   ld.pages.open('tools')                 // = setView('tools'), expanding the island if needed
//
// Built on __lumadockPage.mount (pages-ui.js), so DOM pages line up exactly with the older panels.
(function shell() {
  const ld = (window.ld ||= {});
  const PAGE = window.__lumadockPage;
  if (!PAGE) return;
  const defined = new Map();

  function define(view, page = {}) {
    if (defined.has(view)) throw new Error(`page "${view}" is already defined`);
    const root = document.createElement('section');
    root.className = 'ld ld-island-page';
    root.dataset.view = view;
    Object.assign(root.style, { position: 'absolute', display: 'none', zIndex: '12', overflow: 'hidden' });
    document.body.appendChild(root);
    PAGE.addView(view, page.height);
    let rendered = false;
    PAGE.mount({
      root,
      views: [view],
      minHeight: page.minHeight || 200,
      onEnter: () => {
        if (!rendered) { rendered = true; page.render?.(root); }
        ld.motion?.enter(root);
        page.onEnter?.(root);
        ld.bus?.emit('page:enter', { view });
      },
      onLeave: () => { page.onLeave?.(root); ld.bus?.emit('page:leave', { view }); },
      onTick: shown => { if (shown && rendered) page.onTick?.(root); }
    });
    defined.set(view, { root, page });
    return root;
  }

  function open(view, ...rest) {
    /* global setView, setMode, mode */
    if (typeof mode !== 'undefined' && mode !== 'expanded') setMode('expanded');
    setView(view, ...rest);
  }

  ld.pages = { define, open, has: view => defined.has(view), root: view => defined.get(view)?.root || null };

  // Tell the rest of the app (and pages) about view and mode changes, instead of each file polling.
  let lastView = null, lastMode = null;
  (function watch() {
    const view = typeof currentView !== 'undefined' ? currentView : '';
    const m = typeof mode !== 'undefined' ? mode : '';
    if (view !== lastView) { ld.bus?.emit('view:change', { view, from: lastView }); lastView = view; }
    if (m !== lastMode) { ld.bus?.emit('mode:change', { mode: m, from: lastMode }); lastMode = m; }
    requestAnimationFrame(watch);
  })();
})();
