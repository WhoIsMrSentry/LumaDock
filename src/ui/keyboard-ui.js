'use strict';
// The island with the keyboard alone.
//
//   Tab / Shift+Tab     through the header and the page            Enter / Space   press
//   arrows              to the nearest thing in that direction     Alt+Left        back
//   Ctrl+1 … Ctrl+5     the five sections                          Ctrl+Tab        the next section
//   Esc                 closes the island and gives the keyboard back to the app you came from
//
// The header is drawn on the canvas, so every button there gets an invisible twin here: Tab stops on it,
// screen readers say its name, and pressing it is a click on the drawn one. The mouse goes through it.
(function keyboard() {
  /* global canvas, hit, mode */
  const ld = window.ld, api = window.lumadock || {};
  const t = (key, vars) => window.__lumadockT?.(key, vars) ?? key;
  const SECTIONS = ['now', 'media', 'ai', 'shelf', 'tools'];
  const HEADER = [
    ...SECTIONS.map(id => ['sec_' + id, 'nav.' + id]),
    ['editWidgets', 'header.editCards'], ['hmDone', 'header.doneBtn'], ['sound', 'header.volume'], ['settings', 'header.settings'], ['collapse', 'header.collapse'],
    ['quitYes', 'header.quitYes'], ['quitNo', 'header.quitNo'], ['power', 'header.quit']
  ];
  const REACH = 'button,a[href],input,select,textarea,summary,[tabindex]';
  const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=button]),textarea,select,[contenteditable=""],[contenteditable=true]';
  const open = () => mode === 'expanded';
  const visible = n => n.isConnected && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';
  const reachable = root => [...root.querySelectorAll(REACH)].filter(n => n.tabIndex >= 0 && !n.disabled && visible(n));

  // ---------------------------------------------------------------- the header
  const nav = document.createElement('nav');
  nav.className = 'ld ld-keys'; nav.hidden = true;
  const twins = new Map(HEADER.map(([id, label]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.hidden = true; b.dataset.key = id;
    b.addEventListener('click', () => press(id));
    nav.appendChild(b);
    return [id, { b, label, at: '' }];
  }));
  const loud = twins.get('sound').b;
  loud.setAttribute('role', 'slider'); loud.setAttribute('aria-valuemin', '0'); loud.setAttribute('aria-valuemax', '100');
  loud.addEventListener('keydown', e => {
    const step = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 }[e.key]; if (!step) return;
    e.preventDefault(); window.__lumadockSetVolume?.(window.__lumadockVolume() + step);
  });
  document.body.prepend(nav); // before the pages: Tab starts here

  function names() {
    nav.setAttribute('aria-label', 'LumaDock');
    for (const { b, label } of twins.values()) b.setAttribute('aria-label', t(label));
  }
  names(); window.__lumadockI18n?.onChange?.(names);

  function press(id) {
    const r = hit[id]; if (!r || !open()) return;
    canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
    if (id === 'power') setTimeout(() => twins.get('quitNo').b.focus(), 260); // the question is there now: No is the safe answer
  }
  function place() {
    if (nav.hidden === open()) nav.hidden = !open();
    if (!open()) return;
    for (const [id, twin] of twins) {
      const r = hit[id], at = r ? `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}` : '';
      if (at === twin.at) continue;
      twin.at = at; twin.b.hidden = !r;
      if (r) Object.assign(twin.b.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
    }
    const on = window.__lumadockSectionOf?.(currentView);
    for (const id of SECTIONS) { const b = twins.get('sec_' + id).b, now = id === on ? 'page' : null; if (b.getAttribute('aria-current') !== now) { if (now) b.setAttribute('aria-current', now); else b.removeAttribute('aria-current'); } }
    const v = String(Math.round((window.__lumadockVolume?.() ?? 0) * 100)); if (loud.getAttribute('aria-valuenow') !== v) loud.setAttribute('aria-valuenow', v);
  }

  // ---------------------------------------------------------------- the focus stays where you are
  // Pages draw themselves again and again. When the button you are on is replaced by a new one, the focus goes to the new one;
  // when the page is gone (you opened another), to the first thing of the page that came.
  let usedAt = -Infinity, was = null, lostAt = 0;
  const byKeys = () => usedAt > -Infinity;
  const rootOf = n => { let x = n; while (x.parentElement && x.parentElement !== document.body) x = x.parentElement; return x; };
  const signOf = n => { const { ...data } = n.dataset; return [n.tagName, n.getAttribute('name') || '', n.getAttribute('value') || '', JSON.stringify(data)].join('|'); };
  document.addEventListener('focusin', e => {
    const node = e.target, root = rootOf(node), all = reachable(root), sign = signOf(node);
    was = { node, root, sign, twin: all.filter(n => signOf(n) === sign).indexOf(node), index: all.indexOf(node) }; lostAt = 0;
  });
  document.addEventListener('focusout', () => setTimeout(() => { // you left it yourself: nothing to bring back
    if (was && document.activeElement === document.body && visible(was.node)) was = null;
  }));
  const page = () => [...document.body.children].find(n => n !== nav && n !== canvas && visible(n) && n.matches('.ld-island-page,#lumadock-ai-monitor,#lumadock-chat') && reachable(n).length);
  function keep(now) {
    if (!was || !byKeys() || document.activeElement !== document.body || visible(was.node)) return;
    if (!open()) { was = null; return; }
    lostAt ||= now;
    let next;
    if (was.root !== nav && visible(was.root)) {
      const all = reachable(was.root), same = all.filter(n => signOf(n) === was.sign);
      next = same[was.twin] || same[0] || all[Math.min(was.index, all.length - 1)];
    } else {
      const p = page(); next = p && reachable(p)[0];
      if (!next && now - lostAt > 600) next = nav.querySelector('[aria-current]') || twins.get('sec_now').b; // a page without a single button
    }
    if (next) next.focus({ focusVisible: true });
  }

  // ---------------------------------------------------------------- keys
  /** The nearest thing in the direction of the arrow: straight ahead counts more than close by. */
  function toward(from, key, all) {
    const a = from.getBoundingClientRect(), across = key === 'ArrowLeft' || key === 'ArrowRight', sign = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
    let best = null, least = Infinity;
    for (const n of all) {
      if (n === from || from.contains(n) || n.contains(from)) continue;
      const b = n.getBoundingClientRect();
      const ahead = sign > 0 ? (across ? b.left - a.right : b.top - a.bottom) : (across ? a.left - b.right : a.top - b.bottom);
      if (ahead < -4) continue;
      const aside = across ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
      const off = across ? Math.abs(b.top + b.height / 2 - a.top - a.height / 2) : Math.abs(b.left - a.left);
      const far = Math.max(0, ahead) + aside * 6 + off * 0.2;
      if (far < least) { least = far; best = n; }
    }
    return best;
  }
  function step(by) {
    const at = SECTIONS.indexOf(window.__lumadockSectionOf?.(currentView));
    press('sec_' + SECTIONS[at < 0 ? 0 : (at + by + SECTIONS.length) % SECTIONS.length]);
  }

  addEventListener('keydown', () => { usedAt = performance.now(); }, true);
  addEventListener('pointerdown', () => { usedAt = -Infinity; }, true);
  addEventListener('keydown', e => {
    if (!open() || e.defaultPrevented || e.isComposing) return;
    const on = e.target === document || e.target === window ? document.body : e.target, ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (ctrl && !e.shiftKey && /^Digit[1-5]$/.test(e.code)) { done(); press('sec_' + SECTIONS[Number(e.code[5]) - 1]); return; }
    if (e.ctrlKey && !e.altKey && e.key === 'Tab') { done(); step(e.shiftKey ? -1 : 1); return; }
    if (e.altKey && !e.ctrlKey && e.key === 'ArrowLeft') { const back = [...document.querySelectorAll('[data-back]')].find(visible); if (back) { done(); back.click(); } return; }
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if ((e.key === 'Enter' || e.key === ' ') && on.matches('[role=button]:not(button),[role=link]:not(a)')) { done(); on.click(); return; }
    if (!e.key.startsWith('Arrow') || on.matches(TYPING) || on.closest('ld-segmented,ld-tabs,[role=slider],[role=listbox],[role=radiogroup]')) return;
    const p = page(), all = [...reachable(nav), ...(p ? reachable(p) : [])];
    const next = on === document.body ? (p && reachable(p)[0]) || all[0] : toward(on, e.key, all);
    if (next) { done(); next.focus({ focusVisible: true }); next.scrollIntoView({ block: 'nearest' }); }
  });

  // ---------------------------------------------------------------- in and out
  // A shortcut only shows a page: what you type still goes to your own app. The same shortcut once more hands the keyboard over.
  ld.keys = {
    /** Someone walks through the island with the keyboard: it stays open, wherever the mouse is. */
    busy: () => document.hasFocus() && performance.now() - usedAt < 20000,
    enter() {
      api.islandFocus?.(); usedAt = performance.now();
      const p = page(); if (p && !p.contains(document.activeElement)) reachable(p)[0]?.focus({ focusVisible: true });
    }
  };
  ld.bus.on('mode:change', ({ mode: now, from }) => { if (from === 'expanded' && now !== 'expanded' && ld.keys.busy()) { was = null; usedAt = -Infinity; document.activeElement?.blur?.(); api.islandLetGo?.(); } });

  ld.frame.each(now => { place(); keep(now); });

  const style = document.createElement('style');
  style.textContent = `
.ld-keys{position:absolute;inset:0;z-index:13;pointer-events:none;background:none}
.ld-keys button{position:absolute;margin:0;padding:0;border:0;background:none;color:transparent;pointer-events:none}
.ld-keys button:focus{outline:none}.ld-keys button:focus-visible{border-radius:11px;box-shadow:inset 0 0 0 2px var(--ld-accent)}`;
  document.head.appendChild(style);
})();
