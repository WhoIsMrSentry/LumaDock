'use strict';
// The frame every tool page shares: back button, the app's icon and name, tabs, buttons on the right, an input
// row that is never rebuilt under your hands, the content, and one line for "copied" or what went wrong.
//
//   const P = ld.toolPage({
//     view: 'ports', app: 'ports', height: 330,
//     tabs: ['ports', 'docker'],            // texts: toolPages.<view>.tabs.<id>
//     tools: () => P.btn(…),                // right side of the head
//     fieldKey: () => '…', field: () => '…', // the input row, built again only when its key changes
//     panel: () => '…', bar: () => '…',     // drawn again when their markup changes
//     acts: { kill: id => … },              // data-act buttons; a promise shows the button as busy
//     forms: { add: values => … }, inputs: { q: value => … }, picks: { device: value => … },
//     data: ['ports'],                      // parts of ld.data (tools-ui.js) this page shows
//     enter: view => …, leave: () => …, load: tab => …
//   });
(function toolKit() {
  const ld = window.ld;
  if (!ld?.pages) return;
  /* global setView, currentView, projectInputFocused:writable, sendInteractive */
  const { html } = ld, raw = html.raw;
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const SECTION_VIEW = { media: 'spotify', ai: 'monitor', shelf: 'tray', tools: 'tools' };
  const BACK_TO = ['home', 'tools', 'spotify', 'monitor', 'assistant'];
  const all = new Map();
  let cameFrom = '';
  ld.bus.on('view:change', ({ view, from }) => { if (BACK_TO.includes(from) && !BACK_TO.includes(view)) cameFrom = from; });

  /** Asks the main process and never throws: { ok: false, error } when something went wrong. */
  async function ask(name, ...args) {
    try { return (await window.lumadock?.[name]?.(...args)) || { ok: false, error: '' }; } catch (err) { return { ok: false, error: err?.message || '' }; }
  }

  ld.toolPage = function toolPage(spec) {
    const last = new Map(), tabIds = () => (typeof spec.tabs === 'function' ? spec.tabs() : spec.tabs) || [];
    let el = null, fieldKey = null, held = false, waiting = false, glideUntil = 0, armed = '', flagged = '', timers = {};
    const later = (name, ms, fn) => { clearTimeout(timers[name]); timers[name] = setTimeout(fn, ms); };
    const app = () => ld.apps?.view(spec.app || spec.view) || { icon: 'tools', tint: 'var(--ld-accent)' };

    const P = {
      tab: '', data: spec.data || [], busy: new Set(), ask, html, raw, t,
      /** This page's own text: toolPages.<view>.<key> */
      $: (key, params) => t(`toolPages.${spec.view}.${key}`, params),
      get el() { return el; },
      get shown() { return Boolean(el) && el.root.style.display !== 'none'; },

      // ------------------------------------------------------------ building blocks
      /** options: text (label next to the icon), id, on (pressed or not), look (primary | danger | plain), off, sure (asks once more before it acts) */
      btn(act, icon, label, { text = false, id = '', on, look = '', off = false, sure = false } = {}) {
        const key = `${act}|${id}`, busy = P.busy.has(key), asking = sure && armed === key, wide = text || asking;
        const cls = asking ? 'ld-btn--danger' : look === 'plain' ? '' : look ? `ld-btn--${look}` : 'ld-btn--ghost';
        return raw(html`<button type="button" class="ld-btn ld-btn--sm ${wide ? '' : 'ld-btn--icon '}${cls}${on ? ' is-on' : ''}${busy ? ' is-busy' : ''}" data-act="${act}" data-id="${id}" ${sure ? raw('data-sure') : ''} ${off || busy ? raw('disabled') : ''} ${on === undefined ? '' : raw(`aria-pressed="${Boolean(on)}"`)} title="${label}" aria-label="${asking ? `${label}: ${t('toolPages.sure')}` : label}">${icon || busy ? raw(html`<ld-icon name="${busy ? 'refresh' : flagged === key ? 'check' : icon}"></ld-icon>`) : ''}${wide ? raw(html`<span>${asking ? t('toolPages.sure') : label}</span>`) : ''}</button>`);
      },
      /** A list line. trail: buttons and values on the right; act makes the whole line clickable. */
      row({ icon = '', tint = '', title, sub = '', trail = '', act = '', id = '', hint = '' }) {
        return raw(html`<ld-row ${icon ? raw(html`icon="${icon}"`) : ''} ${tint ? raw(html`tint="${tint}"`) : ''} heading="${title}" sub="${sub}" title="${hint}" ${act ? raw(html`interactive data-act="${act}" data-id="${id}"`) : ''}>${trail}</ld-row>`);
      },
      list: (rows, cls = '') => raw(html`<div class="tk-list ${cls}" data-scroll>${rows}</div>`),
      empty: (icon, heading, text = '', action = '') => raw(html`<ld-empty icon="${icon}" heading="${heading}" text="${text}">${action}</ld-empty>`),
      /** A number that matters, with its name above and a detail below. */
      stat: ({ label, value, sub = '', icon = '', tint = '', bar }) => raw(html`<div class="tk-stat" ${tint ? raw(html`style="--tint:${tint}"`) : ''}><span class="tk-stat__label">${icon ? raw(html`<ld-icon name="${icon}" size="13"></ld-icon>`) : ''}${label}</span><b class="ld-num">${value}</b>${sub ? raw(html`<small>${sub}</small>`) : ''}${bar === undefined ? '' : raw(html`<ld-progress value="${bar}" max="100" ${tint ? raw(html`tint="${tint}"`) : ''}></ld-progress>`)}</div>`),
      select: (name, value, options, label) => raw(html`<select class="ld-input tk-select" data-on="${name}" aria-label="${label}" title="${label}">${options.map(([v, text]) => raw(html`<option value="${v}" ${String(v) === String(value) ? raw('selected') : ''}>${text}</option>`))}</select>`),
      toggle: (name, on, label, id = '') => raw(html`<ld-toggle data-on="${name}" data-id="${id}" label="${label}" ${on ? raw('checked') : ''}></ld-toggle>`),
      /** "3 hours ago" in your language */
      ago(at) {
        const f = new Intl.RelativeTimeFormat(window.__lumadockLocale?.() || 'en', { numeric: 'auto', style: 'short' }), m = Math.round((at - Date.now()) / 60000), a = Math.abs(m);
        return !Number.isFinite(m) ? '' : a < 60 ? f.format(m, 'minute') : a < 1440 ? f.format(Math.round(m / 60), 'hour') : f.format(Math.round(m / 1440), 'day');
      },
      caps: (text, trail = '') => raw(html`<div class="tk-caps"><span class="ld-caps">${text}</span>${trail}</div>`),
      loading: () => raw(html`<div class="tk-loading"><ld-progress indeterminate></ld-progress></div>`),

      // ------------------------------------------------------------ telling you something
      say(text, bad = false, ms = bad ? 5000 : 1800) {
        if (!text) return;
        if (!P.shown) { window.__lumadockFlash?.(text, Math.min(ms, 3000)); return; }
        el.say.textContent = text; el.say.classList.toggle('is-bad', bad); el.say.classList.add('is-on');
        later('say', ms, () => el.say.classList.remove('is-on'));
      },
      /** Runs one request; what went wrong is shown, and only a good answer comes back. */
      async get(name, ...args) {
        const r = await ask(name, ...args);
        if (r.ok) return r;
        P.say(r.error || t('toolPages.failed'), true);
        return null;
      },
      /** The button that did it shows a check mark for a moment. */
      flag(act, id = '') { flagged = `${act}|${id}`; P.update(); later('flag', 1300, () => { flagged = ''; P.update(); }); },
      async copy(text, act = 'copy', id = '') {
        if (!text) return false;
        if (!await P.get('copyText', String(text))) return false;
        P.flag(act, id); P.say(t('common.copiedCheck'));
        return true;
      },

      // ------------------------------------------------------------ moving around
      open(tab) { if (tab && tabIds().includes(tab)) P.tab = tab; if (P.shown && (spec.views || [spec.view]).includes(currentView)) { refreshTab(); return; } ld.pages.open(spec.view); }, // (a page you just left is still on the screen for a frame)
      /** The value of a text field, also when it was never touched. */
      value: name => el?.field.querySelector(`[name="${name}"]`)?.value ?? '',
      setValue(name, value) { const f = el?.field.querySelector(`[name="${name}"]`); if (f && f.value !== value) f.value = value; },
      focus: name => el?.field.querySelector(name ? `[name="${name}"]` : 'input,textarea')?.focus({ preventScroll: true }),
      /** Builds the input row again (after sending it off, for example). */
      resetField() { fieldKey = null; P.update(); },
      update
    };

    function patch(name, markup, fresh = false) {
      const text = markup?.__raw ? markup.value : String(markup || '');
      if (last.get(name) === text) return;
      last.set(name, text);
      const box = el[name], scroller = box.querySelector('[data-scroll]'), top = fresh ? 0 : scroller?.scrollTop || 0;
      const focus = box.contains(document.activeElement) ? document.activeElement.closest('[data-act],[data-on]') : null, was = focus && { act: focus.dataset.act, id: focus.dataset.id, on: focus.dataset.on };
      box.innerHTML = text; box.hidden = !text;
      const again = box.querySelector('[data-scroll]'); if (again && top) again.scrollTop = top;
      // Working with the keyboard: the same button keeps the focus when its list is drawn again.
      const same = (was?.act || was?.on) && [...box.querySelectorAll('[data-act],[data-on]')].find(n => n.dataset.act === was.act && n.dataset.id === was.id && n.dataset.on === was.on);
      if (same) (same.input || same).focus({ preventScroll: true });
    }

    let shownTab = '';
    function update() {
      if (!P.shown || performance.now() < glideUntil) return; // a switch is moving: it draws again when it arrived
      // Never swap a button or slider while the mouse is pressing it: the click would get lost.
      if (held) { waiting = true; return; }
      const ids = tabIds(), a = app();
      if (ids.length && !ids.includes(P.tab)) P.tab = ids[0];
      const fresh = shownTab !== P.tab; shownTab = P.tab;
      patch('title', html`<span class="tk-app" style="--tint:${a.tint}"><ld-icon name="${spec.icon || a.icon}" size="16"></ld-icon></span><h2>${P.$('title')}</h2>`);
      patch('tabs', ids.length > 1 ? html`<ld-segmented data-tabs>${ids.map(id => raw(html`<button type="button" value="${id}">${P.$('tabs.' + id)}</button>`))}</ld-segmented>` : '');
      const tabs = el.tabs.firstElementChild; if (tabs && tabs.getAttribute('value') !== P.tab) tabs.setAttribute('value', P.tab);
      patch('tools', spec.tools?.(P));
      el.root.classList.toggle('is-split', spec.split?.(P) || false); // input on the left, result on the right
      const key = `${P.tab}/${spec.fieldKey?.(P) ?? ''}/${window.__lumadockLocale?.()}`;
      if (key !== fieldKey) { fieldKey = key; const f = spec.field?.(P) || ''; el.field.innerHTML = f.__raw ? f.value : f; el.field.hidden = !el.field.firstElementChild; }
      patch('panel', spec.panel?.(P), fresh);
      patch('bar', spec.bar?.(P));
      spec.drawn?.(P);
      if (fresh) ld.motion.enter(el.panel);
    }
    function refreshTab() { armed = ''; update(); spec.load?.(P.tab); }

    async function run(b) {
      const { act, id = '' } = b.dataset, key = `${act}|${id}`, fn = spec.acts?.[act];
      if (!fn || P.busy.has(key)) return;
      if (b.dataset.sure !== undefined && armed !== key) { armed = key; update(); later('sure', 3500, () => { armed = ''; update(); }); return; }
      armed = '';
      const r = fn(id, b);
      if (typeof r?.then === 'function') {
        P.busy.add(key);
        const slow = setTimeout(update, 140); // quick answers should not make the button blink
        try { await r; } catch (err) { P.say(err?.message || t('toolPages.failed'), true); } finally { clearTimeout(slow); P.busy.delete(key); }
      }
      update();
    }

    function render(root) {
      root.classList.add('tk'); if (spec.css) root.classList.add(`tk-${spec.view}`);
      root.innerHTML = html`<header class="tk-head"><button type="button" class="ld-btn ld-btn--ghost ld-btn--sm ld-btn--icon" data-back><ld-icon name="back"></ld-icon></button><div class="tk-title"></div><div class="tk-tabs"></div><span class="ld-grow"></span><div class="tk-tools"></div></header><div class="tk-field"></div><div class="tk-panel"></div><div class="tk-bar"></div><div class="tk-say" role="status" aria-live="polite"></div>`;
      const q = name => root.querySelector(`.tk-${name}`);
      el = { root, title: q('title'), tabs: q('tabs'), tools: q('tools'), field: q('field'), panel: q('panel'), bar: q('bar'), say: q('say') };
      root.addEventListener('click', e => {
        if (e.target.closest('[data-back]')) { setView(cameFrom && cameFrom !== spec.view ? cameFrom : SECTION_VIEW[app().section] || 'tools'); return; }
        const b = e.target.closest('[data-act]'); if (b && !b.disabled) run(b);
      });
      root.addEventListener('keydown', e => { // a clickable line works with the keyboard as well
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('ld-row[data-act]')) { e.preventDefault(); run(e.target); }
      });
      root.addEventListener('change', e => {
        if (e.target.dataset.tabs !== undefined) { P.tab = e.target.value; refreshTab(); return; }
        const fn = spec.picks?.[e.target.dataset.on]; if (!fn) return;
        const toggle = e.target.tagName === 'LD-TOGGLE', value = toggle ? e.target.checked : e.target.value;
        if (toggle) glideUntil = performance.now() + 200;
        // Draw everything again after a switch, or when it did not work (false): it must never show what is not true.
        Promise.resolve(fn(value, e.target)).catch(err => { P.say(err?.message || t('toolPages.failed'), true); return false; })
          .then(r => { if (r === false || toggle) last.clear(); later('pick', toggle ? Math.max(0, glideUntil - performance.now()) + 10 : 0, update); });
      });
      root.addEventListener('input', e => { const fn = spec.inputs?.[e.target.dataset.on || e.target.name]; if (fn) { fn(e.target.value, e.target); update(); } });
      root.addEventListener('submit', e => {
        e.preventDefault();
        const form = e.target, fn = spec.forms?.[form.dataset.form]; if (!fn || form.classList.contains('is-busy')) return;
        form.classList.add('is-busy');
        Promise.resolve(fn(Object.fromEntries(new FormData(form)), form)).catch(err => P.say(err?.message || t('toolPages.failed'), true)).finally(() => { form.classList.remove('is-busy'); update(); });
      });
      root.addEventListener('focusin', e => { if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range') { projectInputFocused = true; sendInteractive(true); } });
      root.addEventListener('focusout', () => setTimeout(() => { if (!root.contains(document.activeElement)) projectInputFocused = false; }, 0));
      root.addEventListener('pointerdown', () => { held = true; });
      spec.render?.(P);
    }
    const released = () => { if (!held) return; setTimeout(() => { held = false; if (waiting) { waiting = false; update(); } }, 0); }; // after the click
    for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, released, true);

    ld.pages.define(spec.view, {
      views: spec.views, height: spec.height || 330, render, shouldShow: spec.shouldShow,
      onEnter: (_root, view) => { held = false; fieldKey = null; if (!P.tab) P.tab = tabIds()[0] || ''; shownTab = P.tab; spec.enter?.(view); labelBack(); refreshTab(); },
      onLeave: () => { armed = ''; el.say.classList.remove('is-on'); spec.leave?.(); if (el.root.contains(document.activeElement)) document.activeElement.blur(); projectInputFocused = false; },
      onTick: spec.tick ? () => spec.tick(P) : undefined
    });
    const labelBack = () => { const b = el.root.querySelector('[data-back]'); b.title = t('common.back'); b.setAttribute('aria-label', t('common.back')); };
    window.__lumadockI18n?.onChange?.(() => { if (!el) return; last.clear(); fieldKey = null; labelBack(); update(); });
    if (spec.css) css(spec.css);
    all.set(spec.view, P);
    return P;
  };

  ld.bus.on('tools:data', ({ what }) => { for (const [, P] of all) if (P.data.includes(what)) P.update(); });

  /** Open a tool page, on a tab if you like: ld.tools.open('ports', 'docker') */
  ld.tools = { page: view => all.get(view) || null, open(view, tab) { const P = all.get(view); if (P) P.open(tab); else ld.pages.open(view); } };

  function css(text) { const style = document.createElement('style'); style.textContent = text; document.head.appendChild(style); }
  css(`
.tk{flex-direction:column}.tk>*{flex:none}
.ld-island-page.tk[style*="block"]{display:flex!important;flex-direction:column;gap:9px}
.tk [hidden]{display:none!important}
.tk-head{display:flex;align-items:center;gap:8px;height:32px}.tk-title{display:flex;align-items:center;gap:9px;min-width:0;margin-right:8px}
.tk-title h2{font-size:var(--ld-fs-lg);font-weight:var(--ld-fw-bold);color:var(--ld-text-strong);letter-spacing:-.02em;white-space:nowrap}
.tk-app{display:grid;place-items:center;width:28px;height:28px;flex:none;border-radius:9px;color:var(--tint);background:color-mix(in srgb,var(--tint) 15%,transparent)}
.tk-tools{display:flex;align-items:center;gap:4px;min-width:0}
.tk .tk-panel{position:relative;flex:1 1 0;min-height:0;display:flex;flex-direction:column}
.tk-list{display:flex;flex-direction:column;gap:6px;flex:1 1 0;min-height:0;overflow:auto;padding:1px 6px 1px 1px}
.tk-list ld-row{min-height:42px;padding:5px 8px 5px 10px;flex:none}.tk-list ld-row+ld-row{margin-top:0}.tk-list.is-tight{gap:4px}.tk-list.is-tight ld-row{min-height:0;height:42px;padding-block:2px}.tk ld-row .ld-row__trail{gap:4px}
.tk ld-row[interactive]:focus-visible{box-shadow:inset 0 0 0 2px var(--ld-accent-line)}
.tk .ld-btn.is-on{color:var(--ld-accent)}.tk .ld-btn.is-busy ld-icon svg{animation:tk-spin .9s linear infinite}@keyframes tk-spin{to{transform:rotate(1turn)}}
.tk form.is-busy .ld-btn--primary{opacity:.55}
.tk-stat{display:flex;flex-direction:column;justify-content:flex-start;gap:1px;min-width:0;padding:9px 13px;border-radius:var(--ld-radius-md);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1)}
.tk-stat__label{display:flex;align-items:center;gap:5px;font-size:var(--ld-fs-xs);color:var(--ld-text-3)}.tk-stat__label ld-icon{color:var(--tint,var(--ld-text-3))}
.tk-stat b{font-size:var(--ld-fs-xl);line-height:1.3;font-weight:var(--ld-fw-bold);color:var(--ld-text-strong);letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tk-stat small{font-size:var(--ld-fs-xs);color:var(--ld-text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tk-stat ld-progress{margin-top:5px}
.tk-select{width:auto;max-width:210px;text-overflow:ellipsis;cursor:pointer}.tk-select option{background:var(--ld-surface-2);color:var(--ld-text)}
.tk-cols{display:grid;grid-template-columns:var(--cols,1fr 1fr);gap:12px;flex:1 1 0;min-height:0}.tk-cols>*{min-width:0;min-height:0;display:flex;flex-direction:column;gap:6px}
.tk-code{flex:1 1 0;min-height:0;margin:0;padding:9px 12px;overflow:auto;border-radius:var(--ld-radius-md);background:var(--ld-surface-1);box-shadow:inset 0 0 0 1px var(--ld-line);font:12px/1.5 var(--ld-font-mono);color:var(--ld-text);white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
.tk-code.is-empty{color:var(--ld-text-4);font-family:var(--ld-font)}
.tk textarea.ld-input{resize:none;min-height:0;font-size:var(--ld-fs-sm);user-select:text}
.tk ld-empty{padding:0 24px;gap:6px}.tk-loading{width:140px;margin:auto}
.tk-bar{display:flex;align-items:center;gap:8px;min-height:28px;font-size:var(--ld-fs-xs);color:var(--ld-text-3)}
.tk-caps{display:flex;align-items:center;justify-content:space-between;gap:8px;flex:none;min-height:18px;padding:0 3px}
.ld-island-page.tk.is-split[style*="block"]{display:grid!important;grid-template:"head head" auto "bar bar" auto "field panel" minmax(0,1fr)/minmax(0,1fr) minmax(0,1fr);gap:9px 12px}
.is-split>.tk-head{grid-area:head}.is-split>.tk-bar{grid-area:bar}.is-split>.tk-field{grid-area:field;display:flex;flex-direction:column;gap:8px;min-height:0}.is-split>.tk-panel{grid-area:panel}
.is-split>.tk-field textarea{flex:1 1 0;min-height:0}
.tk-hint{font-size:var(--ld-fs-xs);color:var(--ld-text-3);line-height:1.35}
.tk-say{position:absolute;left:50%;bottom:4px;z-index:3;max-width:88%;padding:7px 14px;border-radius:var(--ld-radius-pill);background:var(--ld-surface-3);box-shadow:var(--ld-shadow-2);color:var(--ld-text-strong);font-size:var(--ld-fs-sm);line-height:1.3;text-align:center;opacity:0;transform:translate(-50%,8px);transition:opacity var(--ld-dur),transform var(--ld-dur) var(--ld-ease-out);pointer-events:none}
.tk-say.is-on{opacity:1;transform:translate(-50%,0)}.tk-say.is-bad{color:var(--ld-bad);border-radius:var(--ld-radius-md)}`);
})();
