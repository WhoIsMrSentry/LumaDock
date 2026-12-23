'use strict';
// The character living on the taskbar: a strip over the bottom of the screen (desk-main.cjs) that lets your clicks through
// everywhere except on the character, its bubble and its menu. brain.js decides what it does, figure.js draws it.
(function (root) {
  const D = root.LumaDesk, bridge = root.buddy, $ = id => document.getElementById(id);
  const canvas = $('figure'), bubble = $('bubble'), menu = $('menu'), figure = D.createFigure(canvas);
  const t = (key, params) => root.__lumadockT('desk.' + key, params);
  let state = null, brain = null, shown = false, press = null, cursor = null, floor = 0, last = 0, asleep = 0, sent = '', menuOpen = false, awayAt = 0, answered = '';

  const keyOf = say => (say ? say.id + '\n' + say.text : ''); // you clicked it away; the next question is a new one
  const ground = () => innerHeight - Math.round(figure.size * D.GROUND);
  function use(next) {
    state = next; figure.set(next);
    if (next.lang && next.lang !== root.__lumadockLang?.()) root.__lumadockI18n?.setLang?.(next.lang, { persist: false });
    brain?.set({ species: figure.species, size: next.size }); floor = ground();
    if (asleep && !next.sleeping) wake();
    const say = shown && next.say && keyOf(next.say) !== answered ? next.say : null;
    if (say && bubble.textContent !== say.text) { bubble.textContent = say.text; bubble.dataset.tone = say.tone || ''; }
    bubble.classList.toggle('is-in', Boolean(say)); if (!next.say) answered = '';
  }
  bridge.onDeskState(use);
  bridge.onDeskShow(({ x, speed, hello }) => {
    floor = ground();
    brain = D.createBrain({ species: figure.species, size: figure.size, width: innerWidth, x }); brain.place(x, 0, speed || 0);
    if (hello) brain.poke();
    shown = true; press = null; toggleMenu(false); if (state) use(state); canvas.classList.remove('is-held'); last = 0; wake();
    const drawn = () => (figure.ready ? requestAnimationFrame(() => bridge.deskShown()) : setTimeout(drawn, 30)); requestAnimationFrame(drawn);
  });
  bridge.onDeskHide(() => { shown = false; toggleMenu(false); bubble.classList.remove('is-in'); figure.clear(); report(true); });
  bridge.onDeskCursor(p => {
    cursor = p ? { x: p.x, h: floor - p.y } : null;
    if (menuOpen) { const near = p && over(p, 70); if (near) awayAt = 0; else if (!awayAt) awayAt = performance.now(); else if (performance.now() - awayAt > 700) toggleMenu(false); }
  });
  addEventListener('resize', () => { floor = ground(); brain?.set({ width: innerWidth }); });

  // ---------------------------------------------------------------- every frame
  function wake() { clearTimeout(asleep); asleep = 0; requestAnimationFrame(frame); }
  let queued = 0;
  function frame(now) {
    if (now === queued) return; queued = now; // (two wake-ups in one frame are one)
    if (!shown || !brain || asleep) return;
    const dt = last ? (now - last) / 1000 : 0, calm = brain.act === 'stand' || brain.act === 'work';
    if (calm && now - last < 30 && last) { requestAnimationFrame(frame); return; } // standing still: half the frames
    last = now;
    brain.step(dt, { roam: state?.roam && !menuOpen && !press && !state?.say, sleeping: state?.sleeping, music: state?.music, busy: state?.busy, cursor });
    const pose = brain.pose(), [x, y] = figure.corner(pose.x, floor);
    if (!press?.moved) figure.draw(pose, now / 1000);
    canvas.style.transform = `translate(${x}px, ${y}px)`;
    placeAround(pose); report();
    if (pose.act === 'sleep') asleep = setTimeout(() => { asleep = 0; requestAnimationFrame(frame); }, 70); else requestAnimationFrame(frame);
  }
  function placeAround(pose) {
    if (bubble.classList.contains('is-in')) {
      const w = bubble.offsetWidth, left = Math.max(8, Math.min(innerWidth - w - 8, pose.x - w / 2));
      bubble.style.transform = `translate(${left}px, ${floor - figure.height() - pose.h - bubble.offsetHeight - 14}px)`; bubble.style.setProperty('--tail', `${pose.x - left}px`);
    }
    if (menuOpen) {
      const w = menu.offsetWidth, side = figure.size * 0.52, right = pose.x + side + w < innerWidth - 8;
      menu.style.transform = `translate(${right ? pose.x + side : pose.x - side - w}px, ${floor - menu.offsetHeight - 10}px)`;
    }
  }

  // ---------------------------------------------------------------- the mouse
  const body = () => { const s = figure.size, x = brain.x, top = brain.pose().h; return { x: x - s * 0.44, y: floor - s * 0.9 - top, w: s * 0.88, h: s * 0.9 }; };
  const rectOf = el => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const rects = () => (!shown || !brain ? [] : [body(), ...(bubble.classList.contains('is-in') ? [rectOf(bubble)] : []), ...(menuOpen ? [rectOf(menu)] : [])]);
  const over = (p, room = 0) => rects().some(r => p.x >= r.x - room && p.x <= r.x + r.w + room && p.y >= r.y - room && p.y <= r.y + r.h + room);
  let reportedAt = 0;
  /** desk-main.cjs lets the mouse in where these are. */
  function report(now = false) {
    if (!now && performance.now() - reportedAt < 60) return; reportedAt = performance.now();
    const list = rects().map(r => ({ x: Math.round(r.x / 4) * 4, y: Math.round(r.y / 4) * 4, w: Math.ceil(r.w), h: Math.ceil(r.h) })), key = JSON.stringify(list);
    if (key !== sent) { sent = key; bridge.deskRects(list, brain ? Math.round(brain.x) : 0); }
  }

  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !shown) return;
    const b = body(); if (e.clientX < b.x || e.clientX > b.x + b.w || e.clientY < b.y) return;
    press = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false }; canvas.setPointerCapture(e.pointerId); bridge.deskHold(true);
  });
  canvas.addEventListener('pointermove', e => {
    if (!press) { if (shown && brain.rub(Math.hypot(e.movementX, e.movementY))) bridge.deskTouch('purr'); return; }
    if (press.moved || Math.hypot(e.clientX - press.x, e.clientY - press.y) < 7) return;
    press.moved = true; toggleMenu(false); bubble.classList.remove('is-in');
    bridge.deskGrab({ x: brain.x, y: floor - figure.middle() - brain.pose().h }); // buddy.html takes over
  });
  const release = () => {
    if (!press) return; const { moved } = press; press = null; bridge.deskHold(false);
    if (moved) { bridge.deskDrop(); return; }
    if (menuOpen) { toggleMenu(false); return; }
    wake(); bridge.deskTouch(brain.poke());
  };
  addEventListener('pointerup', release); // wherever that is: the picture may already be gone from here
  addEventListener('pointercancel', release);
  addEventListener('contextmenu', e => { e.preventDefault(); if (shown && !press && !e.target.closest?.('#menu')) toggleMenu(!menuOpen); });
  bubble.addEventListener('click', () => { answered = keyOf(state?.say); bubble.classList.remove('is-in'); bridge.deskMenu('say'); });

  // ---------------------------------------------------------------- right click: its menu
  function toggleMenu(open) {
    menuOpen = open; awayAt = 0; menu.classList.toggle('is-in', open); if (!open) { report(true); return; }
    const row = (id, icon, label) => `<button type="button" role="menuitem" data-id="${id}"><ld-icon name="${icon}" size="15"></ld-icon><span></span></button>`.replace('<span></span>', root.ld.html`<span>${label}</span>`);
    menu.innerHTML = row('chat', 'chat', t('chat')) + row('open', 'expand', t('open')) + row('roam', state?.roam ? 'pin' : 'walk', t(state?.roam ? 'stay' : 'roam')) + row('studio', 'palette', t('studio')) + '<hr>' + row('home', 'back', t('home'));
    wake(); if (brain) placeAround(brain.pose());
  }
  menu.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; toggleMenu(false); bridge.deskMenu(b.dataset.id); });

  root.__lumadockDesk = { get brain() { return brain; }, get state() { return state; }, get shown() { return shown; }, figure, rects }; // for tests
  bridge.deskReady();
})(window);
