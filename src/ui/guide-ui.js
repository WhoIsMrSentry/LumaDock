'use strict';
// The tour: what is where, for someone who sees the island for the first time. Everything goes dark except one glowing place; your
// character says what it is for; you press it, see what opens, and the light moves on. It comes once by itself (guide-main.cjs)
// and again whenever you ask: Settings → Home or General, or "tour" in the command field.
//
//   ld.guide.start()   ld.guide.stop()   ld.guide.step   the id of the step, '' when it does not run
(function guide() {
  /* global mode, currentView, setMode, setView, hit, islandBounds, visual, leaveStartedAt:writable */
  const ld = window.ld, api = window.lumadock || {}, { html, frame, motion } = ld, raw = html.raw;
  const t = (key, params) => window.__lumadockT?.('guide.' + key, params) ?? key;
  const box = id => hit[id] || null, header = id => ({ at: () => box(id), press: () => document.querySelector(`.ld-keys [data-key=${id}]`)?.click() });

  const character = () => { const b = box('ghost'); return b && { x: b.x, y: b.y - 44, width: b.width, height: b.height + 44 }; }; // with whatever it has on its head

  // at: the glowing place, soft: lit, but without the ring. press: what a click on it does; without it you only read about it. view: the page it belongs on.
  // show: how long you look at what opened. icons: the little pictures next to the text, move: how they move.
  const STEPS = [
    { id: 'hello', view: 'home', big: true, at: character, soft: true },
    { id: 'now', view: 'home', at: () => box('editWidgets'), icons: ['clock', 'weather', 'calendar', 'plus'], tints: ['#8ab4ff', '#ffd166', '#ff9a9e', '#c6e994'] },
    { id: 'character', view: 'home', at: character, pad: 4, icons: ['bot', 'monitor'], tints: ['#7fd8ff', '#c9b6ff'], move: 'carry' },
    { id: 'media', ...header('sec_media'), show: 1500, icons: ['music', 'mixer', 'headphones'], tints: ['#1ed760', '#c9b6ff', '#ffb35c'] },
    { id: 'ai', ...header('sec_ai'), show: 1500, icons: ['terminal', 'chat', 'done'], tints: ['#d97757', '#ffd166', '#c6e994'] },
    { id: 'shelf', ...header('sec_shelf'), show: 1500, icons: ['file', 'tray'], tints: ['#8ab4ff', '#c6e994'], move: 'drop' },
    { id: 'tools', ...header('sec_tools'), show: 1500, icons: ['timer', 'snip', 'translate', 'palette'], tints: ['#ffb35c', '#ff9a9e', '#7fb2ff', '#c9b6ff'] },
    { id: 'search', keys: true },
    { id: 'settings', at: () => box('settings'), icons: ['link', 'music', 'bot'], tints: ['#c6e994', '#1ed760', '#7fd8ff'] },
    { id: 'end', view: 'home', big: true, at: character, soft: true }
  ];
  const COUNTED = STEPS.filter(s => !s.big);

  let at = -1, showing = 0, keys = [], hole = null, plan = null, late = 0;
  const running = () => at >= 0, step = () => STEPS[at];

  // ---------------------------------------------------------------- what it looks like
  const root = document.createElement('section');
  root.className = 'ld ld-guide'; root.hidden = true; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'guideTitle');
  root.innerHTML = '<div class="gd-stage"><div class="gd-veil"></div><button type="button" class="gd-spot" data-do="press"><i></i><i></i><svg class="gd-hand" viewBox="0 0 24 24" aria-hidden="true"><path d="M8.6 3.4a1.7 1.7 0 0 1 3.4 0v6.2l4.9 1a3 3 0 0 1 2.4 3.4l-.7 4.4a3.4 3.4 0 0 1-3.4 2.9h-3.1a4 4 0 0 1-3-1.4l-4-4.7a1.6 1.6 0 0 1 2.3-2.2l1.2 1z"/></svg></button></div><article class="gd-card" aria-live="polite"></article>';
  document.body.appendChild(root);
  const stage = root.querySelector('.gd-stage'), veil = root.querySelector('.gd-veil'), spot = root.querySelector('.gd-spot'), card = root.querySelector('.gd-card');

  const words = text => text.split(/(\s+)/).map((w, i) => (w.trim() ? raw(html`<span class="gd-w" style="--i:${i / 2 | 0}">${w}</span>`) : w)); // it speaks word by word
  function pictures(s) {
    if (s.keys) return html`<div class="gd-art gd-art--keys" aria-hidden="true">${keys.map((k, i) => raw(html`<kbd style="--i:${i}">${k}</kbd>`))}</div>`;
    return s.icons ? html`<div class="gd-art ${s.move ? 'gd-art--' + s.move : ''}" aria-hidden="true">${s.icons.map((n, i) => raw(html`<span style="--i:${i};--tint:${s.tints[i]}"><ld-icon name="${n}"></ld-icon></span>`))}</div>` : '';
  }
  function draw() {
    const s = step(), name = window.__lumadockName?.() || 'LumaDock', n = COUNTED.indexOf(s);
    const button = (act, text, look = '') => raw(html`<button type="button" class="ld-btn ld-btn--sm ${look}" data-do="${act}">${text}</button>`);
    const foot = s.id === 'hello' ? [button('stop', t('no'), 'ld-btn--ghost'), button('next', t('yes'), 'ld-btn--primary')]
      : s.id === 'end' ? [button('connect', t('connect')), button('next', t('finish'), 'ld-btn--primary')]
        : [button('stop', t('skip'), 'ld-btn--ghost'), raw(html`<span class="gd-dots" role="img" aria-label="${t('count', { step: n + 1, total: COUNTED.length })}">${COUNTED.map((_, i) => raw(html`<i class="${i === n ? 'is-on' : i < n ? 'is-past' : ''}"></i>`))}</span>`),
          raw(html`<button type="button" class="ld-btn ld-btn--ghost ld-btn--sm ld-btn--icon" data-do="back" aria-label="${window.__lumadockT?.('common.back')}"><ld-icon name="back"></ld-icon></button>`), button(s.press ? 'press' : 'next', t(s.press ? 'open' : 'next'), s.press ? '' : 'ld-btn--primary')];
    card.className = `gd-card${s.big ? ' is-big' : ''}`; card.dataset.step = s.id;
    card.innerHTML = html`<span class="gd-tail"></span><div class="gd-top"><div class="gd-text"><h2 id="guideTitle">${t(`steps.${s.id}.title`, { name })}</h2><p aria-label="${t(`steps.${s.id}.text`, { name })}">${words(t(`steps.${s.id}.text`, { name }))}</p></div>${raw(pictures(s))}</div>
      ${s.press && raw(html`<p class="gd-do"><i></i>${t('press')}</p>`)}<footer>${foot}</footer>`;
    spot.setAttribute('aria-label', t(`steps.${s.id}.title`, { name })); spot.classList.toggle('is-press', Boolean(s.press)); spot.classList.toggle('is-soft', Boolean(s.soft));
    motion.enter?.(card); setTimeout(() => { if (running() && !showing) card.querySelector('footer .ld-btn--primary, footer [data-do=press]')?.focus({ preventScroll: true }); }, 60);
  }

  // ---------------------------------------------------------------- the light: one hole in the dark that glides to the next place
  const EASE = 0.17;
  function light(s) {
    const b = islandBounds, target = !showing && s.at?.(), pad = s.pad ?? 3;
    const want = target ? { x: target.x - pad, y: Math.max(1, target.y - pad), w: target.width + pad * 2, h: target.height + pad * 2 - Math.max(0, 1 - (target.y - pad)) } : null;
    if (want && !hole) hole = { x: want.x - 40, y: want.y - 40, w: want.w + 80, h: want.h + 80, k: 0 }; // comes from a wide circle and closes in
    if (hole) {
      const to = want || { ...hole }, pull = motion.reduced() ? 1 : EASE;
      for (const key of ['x', 'y', 'w', 'h']) hole[key] += (to[key] - hole[key]) * pull;
      hole.k += ((want ? 1 : 0) - hole.k) * pull; if (!want && hole.k < 0.02) hole = null;
    }
    const r = Math.min(visual.radius, 40), left = b.x, top = 0, right = b.x + b.width, bottom = b.height;
    const outer = `M${left} ${top}H${right}V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}H${left + r}A${r} ${r} 0 0 1 ${left} ${bottom - r}Z`;
    let inner = '';
    if (hole) {
      const { x, y, w, h } = hole, q = Math.min(14, w / 2, h / 2);
      inner = `M${x + q} ${y}H${x + w - q}A${q} ${q} 0 0 1 ${x + w} ${y + q}V${y + h - q}A${q} ${q} 0 0 1 ${x + w - q} ${y + h}H${x + q}A${q} ${q} 0 0 1 ${x} ${y + h - q}V${y + q}A${q} ${q} 0 0 1 ${x + q} ${y}Z`;
      Object.assign(spot.style, { transform: `translate(${x}px,${y}px)`, width: `${w}px`, height: `${h}px`, opacity: hole.k.toFixed(2) });
    }
    spot.hidden = !hole || !target;
    const path = `path(evenodd, "${outer}${inner}")`; if (veil.dataset.path !== path) { veil.dataset.path = path; veil.style.clipPath = path; stage.style.clipPath = `path("${outer}")`; } // the glow stays in the island, too
    veil.classList.toggle('is-light', Boolean(showing));
    if (!showing) place(want, b);
  }
  /** The words: under a button of the header, next to anything lower, in the middle when there is nothing to point at. */
  function place(want, b) {
    const w = card.offsetWidth, h = card.offsetHeight, edge = 14, header = 40; if (!w) return;
    const inX = x => Math.max(b.x + edge, Math.min(b.x + b.width - w - edge, x)), inY = y => Math.max(header, Math.min(b.height - h - edge, y));
    let x, y, tail = '', tx = 0, ty = 0;
    if (!want) { x = b.x + (b.width - w) / 2; y = inY(header + (b.height - header - h) / 2); }
    else if (want.y < header) { x = inX(want.x + want.w / 2 - w / 2); y = want.y + want.h + 16; tail = 'up'; tx = want.x + want.w / 2 - x; }
    else { const after = want.x + want.w + 18 + w < b.x + b.width - edge; x = after ? want.x + want.w + 18 : inX(want.x - 18 - w); y = inY(want.y + want.h / 2 - h / 2); tail = after ? 'left' : 'right'; ty = want.y + want.h / 2 - y; }
    const now = `${Math.round(x)},${Math.round(y)},${tail},${Math.round(tx)},${Math.round(ty)}`; if (card.dataset.at === now) return;
    card.dataset.at = now; card.dataset.tail = tail; card.style.left = `${Math.round(x)}px`; card.style.top = `${Math.round(y)}px`;
    card.style.setProperty('--tx', `${Math.round(tx)}px`); card.style.setProperty('--ty', `${Math.round(ty)}px`);
  }

  // ---------------------------------------------------------------- going on
  function go(next) {
    clearTimeout(plan); showing = 0; root.classList.remove('is-showing');
    if (next >= STEPS.length) { finish(); return; }
    at = Math.max(0, next); const s = step(); late = 0;
    if (s.view && currentView !== s.view) setView(s.view);
    if (window.__lumadockHomeEditing?.()) window.__lumadockHomeEdit?.(false);
    draw(); if (s.id === 'end') window.__lumadockCelebrate?.('done', 60); else window.__lumadockFeel?.('happy', 900);
  }
  /** Press the glowing place: it really opens, you see it for a moment without the dark, and the light goes to the next. */
  function press() {
    const s = step(); if (showing) return;
    if (!s.press) { go(at + 1); return; }
    s.press(); showing = 1; root.classList.add('is-showing'); plan = setTimeout(() => go(at + 1), motion.reduced() ? 700 : s.show);
  }
  function start() {
    if (running()) return;
    at = 0; hole = null;
    setView('home'); setMode('expanded'); root.hidden = false; go(0);
    Promise.resolve(api.shortcutsGet?.()).then(r => { const said = r?.shortcuts?.command || 'Control+Alt+Space'; keys = said.split('+').map(k => ({ Control: 'Ctrl', CommandOrControl: 'Ctrl', Command: 'Cmd', Super: 'Win', Space: t('space') }[k] || k)); if (running() && step().keys) draw(); }).catch(() => {});
  }
  function stop() { clearTimeout(plan); at = -1; showing = 0; hole = null; root.hidden = true; root.classList.remove('is-showing'); if (root.contains(document.activeElement)) document.activeElement.blur(); api.guideDone?.(); }
  function finish() { stop(); setView('home'); }

  root.addEventListener('click', e => {
    e.stopPropagation(); const act = e.target.closest('[data-do]')?.dataset.do; if (!act || !running()) return;
    window.__lumadockHaptic?.('level');
    if (act === 'press') press(); else if (act === 'next') go(at + 1); else if (act === 'back') go(at - 1); else if (act === 'stop') stop();
    else if (act === 'connect') { finish(); api.settingsOpen?.('connect'); }
  });
  for (const type of ['pointerdown', 'pointerup', 'dblclick', 'wheel', 'contextmenu']) root.addEventListener(type, e => e.stopPropagation());
  // While it runs the keys are for the tour: Tab stays in it, arrows go on and back, Esc ends it.
  window.addEventListener('keydown', e => {
    if (!running() || mode !== 'expanded') return;
    const own = [...card.querySelectorAll('footer button')], i = own.indexOf(document.activeElement);
    if (e.key === 'Tab') own[(i + (e.shiftKey ? -1 : 1) + own.length) % own.length]?.focus();
    else if (e.key === 'ArrowRight') press(); else if (e.key === 'ArrowLeft') go(at - 1); else if (e.key === 'Escape') stop();
    else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) return; // the button does it
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  // You found the shortcut of the search step yourself: well done, on we go.
  ld.bus.on('view:change', ({ view }) => { if (running() && !showing && step().keys && view === 'command') { showing = 1; root.classList.add('is-showing'); plan = setTimeout(() => go(at + 1), 1500); } });
  window.__lumadockI18n?.onChange?.(() => { if (running()) draw(); });

  frame.each(() => {
    if (!running()) return;
    // The island folded in (a shortcut, a full-screen app): the tour waits and goes on where it was.
    const open = mode === 'expanded'; if (root.hidden === open) root.hidden = !open; if (!open) return;
    leaveStartedAt = null; light(step()); // it stays open, wherever the mouse is
    if (!showing && step().view && currentView !== step().view && ++late > 90) go(at); // another page came in between
  });

  ld.guide = { start, stop, get step() { return running() ? step().id : ''; }, STEPS: STEPS.map(s => s.id) };

  // The first time: after its hello, by itself.
  Promise.resolve(api.guideDue?.()).then(due => {
    if (!due) return;
    const wait = setInterval(() => { if (!introFinished || window.__lumadockHelloBusy?.()) return; clearInterval(wait); setTimeout(start, 700); }, 200);
  }).catch(() => {});

  const style = document.createElement('style');
  style.textContent = `
.ld-guide{position:absolute;inset:0;z-index:95;background:none}.ld-guide[hidden]{display:none}
.gd-stage{position:absolute;inset:0}
.gd-veil{position:absolute;inset:0;background:rgba(3,5,9,.8);opacity:1;transition:opacity .35s var(--ld-ease-out);animation:gd-in .5s var(--ld-ease-out)}
.gd-veil.is-light{opacity:0}
.gd-spot{position:absolute;left:0;top:0;padding:0;border:0;border-radius:14px;background:none;cursor:pointer;outline:none;box-shadow:0 0 0 2px var(--ld-accent),0 0 26px 5px color-mix(in srgb,var(--ld-accent) 55%,transparent),inset 0 0 14px color-mix(in srgb,var(--ld-accent) 30%,transparent);animation:gd-breathe 1.8s ease-in-out infinite}
.gd-spot[hidden]{display:none}.gd-spot.is-soft{box-shadow:none;animation:none}.gd-spot.is-soft i{display:none}
.gd-spot i{position:absolute;inset:-2px;border-radius:inherit;border:2px solid var(--ld-accent);opacity:0;animation:gd-ring 1.9s var(--ld-ease-out) infinite}.gd-spot i+i{animation-delay:.95s}
.gd-hand{position:absolute;left:58%;top:62%;width:26px;height:26px;fill:#fff;stroke:#10140f;stroke-width:1.4;stroke-linejoin:round;filter:drop-shadow(0 3px 6px rgba(0,0,0,.6));opacity:0;pointer-events:none}
.gd-spot.is-press .gd-hand{opacity:1;animation:gd-tap 1.9s ease-in-out infinite}
.gd-card{position:absolute;width:372px;padding:14px 16px 12px;border-radius:18px;background:#1a1e23;box-shadow:0 18px 44px rgba(0,0,0,.6),inset 0 0 0 1px rgba(255,255,255,.11);transition:left .42s cubic-bezier(.3,1.25,.4,1),top .42s cubic-bezier(.3,1.25,.4,1),opacity .2s;user-select:none}
.is-showing .gd-card,.is-showing .gd-spot{opacity:0!important;pointer-events:none}
.gd-card.is-big{width:400px;padding:20px 22px 16px}
.gd-tail{position:absolute;width:14px;height:14px;background:inherit;transform:rotate(45deg);border-radius:3px 0 0 0;box-shadow:inset 1px 1px 0 rgba(255,255,255,.11);display:none}
.gd-card[data-tail=up] .gd-tail{display:block;left:clamp(16px,calc(var(--tx) - 7px),calc(100% - 30px));top:-7px}
.gd-card[data-tail=left] .gd-tail{display:block;left:-7px;top:clamp(16px,calc(var(--ty) - 7px),calc(100% - 30px));transform:rotate(-45deg)}
.gd-card[data-tail=right] .gd-tail{display:block;right:-7px;top:clamp(16px,calc(var(--ty) - 7px),calc(100% - 30px));transform:rotate(135deg)}
.gd-top{display:flex;align-items:center;gap:14px}.gd-text{flex:1;min-width:0}
.gd-card h2{margin:0 0 3px;font-size:var(--ld-fs-lg);font-weight:var(--ld-fw-bold);color:var(--ld-text-strong);letter-spacing:-.01em}.gd-card.is-big h2{font-size:var(--ld-fs-xl);margin-bottom:6px}
.gd-card p{margin:0;color:var(--ld-text-2);font-size:var(--ld-fs-md);line-height:1.45}
.gd-w{display:inline-block;animation:gd-word .32s var(--ld-ease-out) both;animation-delay:calc(var(--i)*34ms + 120ms)}
.gd-card .gd-do{display:flex;align-items:center;gap:8px;margin-top:8px;color:var(--ld-accent);font-weight:var(--ld-fw-semibold);font-size:var(--ld-fs-sm)}
.gd-do i{width:8px;height:8px;border-radius:50%;background:var(--ld-accent);box-shadow:0 0 0 0 var(--ld-accent);animation:gd-dot 1.4s ease-out infinite}
.gd-card footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;margin-top:12px}.gd-card footer>.ld-btn:first-child{margin-left:-8px}.gd-card.is-big footer>.ld-btn:first-child{margin-left:0}
.gd-dots{display:flex;gap:5px;margin:0 auto 0 4px}.gd-dots i{width:6px;height:6px;border-radius:99px;background:rgba(255,255,255,.18);transition:width .3s var(--ld-ease-out),background .3s}.gd-dots i.is-past{background:color-mix(in srgb,var(--ld-accent) 55%,transparent)}.gd-dots i.is-on{width:18px;background:var(--ld-accent)}
.gd-art{flex:none;display:flex;flex-wrap:wrap;justify-content:center;align-content:center;gap:6px;width:76px;min-height:70px;position:relative}
.gd-art span{display:grid;place-items:center;width:34px;height:34px;border-radius:11px;color:var(--tint);background:color-mix(in srgb,var(--tint) 17%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--tint) 30%,transparent);animation:gd-pop .5s cubic-bezier(.3,1.7,.5,1) both,gd-float 3s ease-in-out infinite;animation-delay:calc(var(--i)*110ms + 160ms),calc(var(--i)*350ms + 700ms)}
.gd-art ld-icon{--size:18px}
.gd-art--drop span:first-child{position:absolute;top:0;animation:gd-drop 2.2s cubic-bezier(.5,0,.6,1) infinite;animation-delay:.3s}.gd-art--drop{align-content:flex-end}.gd-art--drop span:last-child{animation:gd-catch 2.2s ease-in-out infinite;animation-delay:.3s;width:46px;height:36px}
.gd-art--carry{justify-content:flex-end;align-content:flex-end}.gd-art--carry span:first-child{position:absolute;left:0;top:0;z-index:1;animation:gd-carry 2.8s ease-in-out infinite}.gd-art--carry span:last-child{width:56px;height:42px;animation:none}.gd-art--carry span:last-child ld-icon{--size:26px}
.gd-art--keys{width:auto;max-width:176px;flex-wrap:nowrap}.gd-art kbd{display:grid;place-items:center;min-width:34px;height:32px;padding:0 8px;border-radius:9px;background:#2a3038;box-shadow:inset 0 -3px 0 rgba(0,0,0,.4),inset 0 0 0 1px rgba(255,255,255,.12);color:var(--ld-text-strong);font:600 var(--ld-fs-sm) var(--ld-font);animation:gd-key 2.4s ease-in-out infinite;animation-delay:calc(var(--i)*130ms)}
@keyframes gd-in{from{opacity:0}}
@keyframes gd-breathe{50%{box-shadow:0 0 0 2px var(--ld-accent),0 0 40px 11px color-mix(in srgb,var(--ld-accent) 62%,transparent),inset 0 0 20px color-mix(in srgb,var(--ld-accent) 40%,transparent)}}
@keyframes gd-ring{0%{opacity:.85;inset:-2px}100%{opacity:0;inset:-15px;border-radius:26px}}
@keyframes gd-tap{0%,100%{transform:translate(9px,9px)}42%{transform:none}52%{transform:scale(.86)}62%{transform:none}}
@keyframes gd-word{from{opacity:0;transform:translateY(5px)}}
@keyframes gd-dot{to{box-shadow:0 0 0 9px transparent}}
@keyframes gd-pop{from{opacity:0;transform:scale(.4) rotate(-14deg)}}
@keyframes gd-float{50%{translate:0 -3px}}
@keyframes gd-drop{0%{opacity:0;transform:translate(-20px,-12px) rotate(-16deg)}22%{opacity:1}62%{opacity:1;transform:translateY(26px) scale(.8)}74%,100%{opacity:0;transform:translateY(34px) scale(.45)}}
@keyframes gd-catch{0%,58%,100%{transform:none}70%{transform:scale(1.1,.88)}82%{transform:scale(.96,1.05)}}
@keyframes gd-carry{0%,12%{transform:none}45%{transform:translate(30px,2px) rotate(9deg)}62%,84%{transform:translate(31px,24px)}100%{transform:none}}
@keyframes gd-key{0%,30%,100%{transform:none;background:#2a3038}12%{transform:translateY(3px);background:color-mix(in srgb,var(--ld-accent) 45%,#2a3038)}}
[data-motion='reduced'] .ld-guide *{animation:none!important;transition:none!important}
@media (prefers-reduced-motion:reduce){.ld-guide *{animation:none!important;transition:none!important}}`;
  document.head.appendChild(style);
})();
