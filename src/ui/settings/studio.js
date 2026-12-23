'use strict';
// The Character Studio in the Settings window: who lives on the island, its colours, clothes, size, voice and its 110 expressions.
// It draws with the same code as the island (src/ui/character/), so what you see here is what you get there.
//
//   LumaStudio.mount(host, { get, t, info, toast })   get = settingsApp.get (the draft in settings-bridge-ui.js), t = translate
//   LumaStudio.unmount()                              stops drawing
//   LumaStudio.refresh()                              read the look again (after Save, Cancel or a change somewhere else)
(function (root) {
  const LC = root.LumaCharacter, ld = root.ld, LOOK = LC.look, html = ld.html;
  const SLOTS = LC.accessories.SLOTS, SPECIES = LC.species.SPECIES_LIST;
  const PANELS = ['character', 'colours', 'clothes', 'faces'];
  const GROUPS = { moods: ['moods'], moves: ['gestures', 'reactions'], actions: ['actions'], vibes: ['vibes'], widgets: ['widgets'] };
  const EFFECTS = Object.entries(GROUPS).flatMap(([group, types]) => types.flatMap(type => LC.ORDER[type].map(name => ({ name, type, group }))));
  const EFFECT = new Map(EFFECTS.map(e => [e.name, e]));
  // The moment an expression is easiest to recognise, in seconds (everything else: see poster()).
  const POSTER_AT = { warp: 3, ascii_morph: 1.2, emp_pulse: 0.45, supernova_pulsar: 3, solarflare: 3, boot_draw: 1.9, target_release: 0.2, energy_blast: 2.6, nuke: 3.2, game_of_life: 0.5, quantum: 0.6, tesseract: 1.7, snore: 2.2, smoking: 3, thinking: 2.2, building: 3, glitch: 1, ping_pong: 0.5 };
  const TAPS = ['pop', 'excited', 'laugh', 'wink_left', 'wink_right', 'nod', 'double_blink', 'cross_eyes'];
  const clock = () => performance.now() / 1000;
  const remembered = key => { try { return localStorage.getItem('studio:' + key); } catch { return null; } };
  const remember = (key, value) => { try { localStorage.setItem('studio:' + key, value); } catch { /* private mode */ } };

  let host = null, deps = null, look = null, packs = [], effectsReady = false, raf = 0, frame = 0;
  let panel = PANELS.includes(remembered('panel')) ? remembered('panel') : 'character';
  let group = 'all', query = '', onIsland = remembered('onIsland') !== 'false';
  const t = (key, params) => deps.t('characterStudio.' + key, params);
  const $ = sel => host.querySelector(sel);

  // ---------------------------------------------------------------- the look: a draft on the island, sent as you change it
  let pending = null, sending = false, undo = [], undoKey = '', undoAt = 0;

  function change(patch, key = '') {
    if (key !== undoKey || !key || clock() - undoAt > 1.2) undo = [...undo.slice(-39), JSON.stringify(look)];
    undoKey = key; undoAt = clock();
    apply(patch);
  }
  function apply(patch) {
    look = { ...look, ...patch };
    look = { ...look, ...LOOK.normalize(look) };
    pending = { ...pending, ...patch };
    send(); sync();
  }
  async function send() {
    if (sending || !pending) return;
    sending = true;
    const patch = pending; pending = null;
    const r = await deps.get({ kind: 'look', look: patch }).catch(() => null);
    sending = false;
    if (r?.ok) deps.info(r.info);
    if (pending) send();
  }
  function undoLast() {
    const last = undo.pop(); if (!last) return;
    undoKey = '';
    apply(JSON.parse(last));
    react('look_left');
  }
  const own = id => LC.species.SPECIES_META[id];
  const colours = (id = look.species) => LOOK.colours(look, id);
  const paletteColours = p => ({ body: p.body, eye: p.eye, accent: p.accent, ...(p.glow !== p.eye && { glow: p.glow }) });
  const setColours = (mine, key) => change({ colors: { ...look.colors, [look.species]: mine } }, key);
  const pick = list => list[Math.floor(Math.random() * list.length)];

  function surprise() {
    const chance = { head: 0.8, face: 0.35, neck: 0.5, hand: 0.25, back: 0.35, aura: 0.3 }, accessories = {};
    for (const slot of Object.keys(SLOTS)) if (Math.random() < chance[slot]) accessories[slot] = pick(SLOTS[slot].slice(1));
    const species = pick(SPECIES.filter(id => id !== look.species));
    change({ species, accessories, colors: { ...look.colors, [species]: paletteColours(pick(LOOK.PALETTES)) } });
    react('excited');
  }

  // ---------------------------------------------------------------- drawing
  /** The character in w × h px, as big as fits (hat included) but not bigger than `size`; it only leaves the middle for a big tail or wings. */
  function drawCharacter(ctx, w, h, o) {
    const on = o.accessories || {}, k = o.colours, e = LC.species.extent(o.species, on);
    const size = Math.min(o.size || 1e4, (h * 84) / (e.top + e.bottom + 4), (w * 84) / (e.left + e.right + 4)), u = size / 84;
    const x = w / 2 - Math.max(0, w / 2 + e.right * u - (w - 2)) + Math.max(0, 2 - (w / 2 - e.left * u));
    LC.species.drawCharacter(ctx, {
      species: o.species, size, x, y: h / 2 + ((e.top - e.bottom) / 2) * u, view: o.view || size, nowSec: o.time || 0, face: o.face, accessories: on,
      bodyColor: k.body, bodyColor2: k.body2, eyeColor: k.eye, accentColor: k.accent, glowColor: k.glow
    });
  }
  /** A 2D context whose units are CSS px, cleared; null while the canvas is not on screen. */
  function surface(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return null;
    const dpr = Math.min(3, root.devicePixelRatio || 1), W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }
  const calmFaces = new Map();
  /** A face that just looks at you, one per size so its layers are not rebuilt all the time. */
  function calm(key) {
    if (!calmFaces.has(key)) { const f = LC.createFace({ random: () => 0.99 }); f.update(0); calmFaces.set(key, f); }
    return calmFaces.get(key);
  }

  // Small pictures (species, palettes, clothes, expressions): drawn when something changed and they are in view, a few per frame.
  // The one under the mouse moves.
  let tiles = [], hovered = null, seen = null;
  function drawTiles(time) {
    const start = performance.now();
    for (const one of tiles) {
      const live = one === hovered;
      if (!one.inView || !(live || one.dirty || (one.always && frame % 2 === 0))) continue;
      if (!live && !one.always && performance.now() - start > 7) continue;
      const s = surface(one.canvas); if (!s) continue;
      one.dirty = false;
      one.draw(s.ctx, s.w, s.h, time, live, one);
    }
  }
  const repaint = () => { for (const one of tiles) one.dirty = true; };

  // ---------------------------------------------------------------- the stage
  const face = LC.createFace({});
  let mouse = { x: 0, y: 0, at: -10 }, squish = -10, playing = null, queue = null;

  function drawStage(time) {
    const s = surface($('[data-stage]')); if (!s) return;
    if (!playing && time - mouse.at < 1.6) face.lookAt(mouse.x, mouse.y);
    face.update(time);
    const { ctx, w, h } = s, k = Math.max(0, 1 - (time - squish) / 0.42), q = Math.sin(k * Math.PI * 2.4) * k * 0.12;
    ctx.translate(w / 2, h - 18); ctx.scale(1 + q, 1 - q); ctx.translate(-w / 2, -(h - 18));
    drawCharacter(ctx, w, h - 14, { species: look.species, size: LOOK.SIZE[look.charSize].stage * 1.52, time, face, accessories: LOOK.wearing(look), colours: colours() });
    const p = surface($('[data-pill]'));
    if (p) {
      const pw = 136, ph = 40, x = (p.w - pw) / 2;
      p.ctx.beginPath(); p.ctx.roundRect(x, -12, pw, ph + 12, 18); p.ctx.fillStyle = '#050607'; p.ctx.fill();
      p.ctx.translate(x, 1); const dia = 34 * LOOK.SIZE[look.charSize].small;
      drawCharacter(p.ctx, pw, ph - 2, { species: look.species, size: dia * (84 / 82), view: dia, time, face, accessories: LOOK.wearing(look), colours: colours() });
    }
  }

  // ---------------------------------------------------------------- expressions
  const label = name => t('effects.' + name);
  const lasts = e => { const d = LC.registry[e.type].get(e.name)?.dur; return d ? d + 0.7 : 0; };

  /** Play it on the stage; `island`: the real one joins in. */
  function show(name, seconds, island = onIsland) {
    const e = EFFECT.get(name); if (!e || !effectsReady) return;
    const time = clock(), length = lasts(e) || seconds;
    face.update(time);
    if (face.state().mood !== 'neutral' || face.state().activity) face.setMood('neutral');
    face.play(name);
    playing = { name, start: time, until: time + length };
    if (island) deps.get({ kind: 'play', name, ms: Math.round(length * 1000) }).catch(() => {});
    syncPlaying();
  }
  const react = name => { if (!queue) show(name, 2.4, false); };
  function stop() { queue = null; playing = null; face.setMood('neutral'); syncPlaying(); }
  function playAll() {
    if (queue) return stop();
    const names = shown().map(e => e.name); if (!names.length) return;
    queue = { names, i: 0 }; show(names[0], 2.8);
  }
  function tickPlaying(time) {
    if (!playing) return;
    if (queue) $('[data-bar]').style.transform = `scaleX(${(queue.i + Math.min(1, (time - playing.start) / (playing.until - playing.start))) / queue.names.length})`;
    if (time < playing.until) return;
    if (queue && ++queue.i < queue.names.length) return show(queue.names[queue.i], 2.8);
    stop();
  }
  function syncPlaying() {
    const box = $('[data-now]'); if (!box) return;
    box.classList.toggle('is-on', Boolean(playing));
    if (playing) $('[data-now-name]').textContent = label(playing.name);
    $('[data-now-count]').textContent = queue ? t('faces.progress', { n: queue.i + 1, total: queue.names.length }) : '';
    $('[data-now-bar]').hidden = !queue;
    const all = $('[data-play-all]');
    if (all) { all.querySelector('ld-icon').setAttribute('name', queue ? 'stop' : 'play'); all.querySelector('span').textContent = t(queue ? 'faces.stop' : 'faces.playAll'); }
    host.querySelectorAll('[data-face]').forEach(b => { const on = b.dataset.face === playing?.name; b.classList.toggle('is-playing', on); if (on && queue) b.scrollIntoView({ block: 'nearest', behavior: ld.motion.reduced() ? 'auto' : 'smooth' }); });
  }

  /** Dark eyes (penguin, honey…) would vanish on the dark little screens. */
  function screenColours() {
    const k = colours(), bright = c => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 255000; };
    const eye = bright(k.eye) > 0.4 ? k.eye : LOOK.mix(k.eye, '#ffffff', 0.72);
    return { eye, glow: bright(k.glow) > 0.4 ? k.glow : eye, accent: bright(k.accent) > 0.3 ? k.accent : LOOK.mix(k.accent, '#ffffff', 0.5), background: 'transparent' };
  }
  function drawFace(ctx, w, h, f, palette) { const fw = Math.min(w - 12, (h - 8) * 2); f.draw(ctx, { x: (w - fw) / 2, y: (h - fw / 2) / 2, width: fw, height: fw / 2, palette, glow: 0.8 }); }
  /** One still picture of an expression at its best moment. Scenes build up step by step, so they are played up to that point. */
  function poster(ctx, w, h, e) {
    const f = LC.createFace({ random: LC.mulberry32(11) }), effect = LC.registry[e.type].get(e.name), palette = screenColours();
    const at = POSTER_AT[e.name] || (effect.dur ? effect.dur * 0.45 : e.type === 'moods' ? 1.1 : 1.6), steps = Math.ceil(at * 20);
    f.update(0); f.play(e.name);
    for (let i = 1; i <= steps; i++) { f.update((at * i) / steps); if (e.type === 'vibes' && i < steps) { drawFace(ctx, w, h, f, palette); ctx.clearRect(0, 0, w, h); } }
    drawFace(ctx, w, h, f, palette);
  }
  function faceTile(e) {
    return (ctx, w, h, time, live, one) => {
      if (!live) { one.face = null; return poster(ctx, w, h, e); }
      if (!one.face) { one.face = LC.createFace({}); one.face.update(time); one.face.play(e.name); one.again = lasts(e) ? time + lasts(e) : 0; }
      if (one.again && time > one.again) { one.face.play(e.name); one.again = time + lasts(e); }
      one.face.update(time); drawFace(ctx, w, h, one.face, screenColours());
    };
  }
  const fold = s => s.toLocaleLowerCase(root.__lumadockLang?.() || 'en').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
  function shown() {
    const q = fold(query.trim());
    return EFFECTS.filter(e => (group === 'all' || e.group === group) && (!q || fold(label(e.name)).includes(q) || e.name.replace(/_/g, ' ').includes(q)));
  }

  // ---------------------------------------------------------------- the panels
  const raw = html.raw;
  const picture = attrs => raw(`<canvas ${attrs} aria-hidden="true"></canvas>`);
  const heading = (title, sub = '') => raw(html`<div class="st-head"><h3>${title}</h3>${sub ? raw(html`<p>${sub}</p>`) : ''}</div>`);
  const segments = (name, value, options) => raw(html`<ld-segmented data-choice="${name}" value="${value}">${options.map(([v, text, count]) => raw(html`<button value="${v}">${text}${count ? raw(html`<small>${count}</small>`) : ''}</button>`))}</ld-segmented>`);

  const DRAW = {
    character() {
      return html`<div class="st-species">${SPECIES.map(id => raw(html`<button class="st-card" data-species="${id}">${picture(`data-tile="${id}"`)}<b>${t('species.' + id)}</b><small>${t('traits.' + id)}</small></button>`))}</div>
        <div class="st-setting">${heading(t('size.title'), t('size.sub'))}${segments('charSize', look.charSize, LOOK.SIZES.map(s => [s, s]))}</div>
        <div class="st-setting">${heading(t('sound.title'), t('sound.sub'))}${segments('pack', look.pack, packs.map(p => [p, deps.t('fun.packs.' + p)]))}</div>`;
    },
    colours() {
      return html`${heading(t('colours.palettes'), t('colours.note'))}
        <div class="st-grid st-grid--palettes"><button class="st-tile" data-palette="">${picture('data-tile=""')}<b>${t('colours.own')}</b></button>
          ${LOOK.PALETTES.map(p => raw(html`<button class="st-tile" data-palette="${p.id}">${picture(`data-tile="${p.id}"`)}<b>${t('palettes.' + p.id)}</b></button>`))}</div>
        ${heading(t('colours.custom'))}
        <div class="st-colours">${LOOK.COLOR_KEYS.map(key => raw(html`<div class="st-colour" data-colour="${key}"><label class="st-swatch"><input type="color" aria-label="${t('colours.' + key)}"></label>
          <div class="st-colour__text"><b>${t('colours.' + key)}</b><small>${t(`colours.${key}Sub`)}</small></div>
          <button class="ld-btn ld-btn--ghost ld-btn--icon ld-btn--sm" data-revert="${key}" title="${t('colours.revert')}" aria-label="${t('colours.revert')}"><ld-icon name="reset"></ld-icon></button>
          <input class="ld-input ld-mono" data-hex maxlength="7" spellcheck="false" autocomplete="off" aria-label="${t('colours.' + key)}: ${t('colours.hex')}"></div>`))}</div>`;
    },
    clothes() {
      return html`${Object.entries(SLOTS).map(([slot, items]) => raw(html`<section class="st-slot"><div class="st-head"><h3>${t('slots.' + slot)}</h3><p data-worn="${slot}"></p></div>
          <div class="st-grid">${items.map(item => raw(html`<button class="st-tile" data-item="${slot}:${item}">${picture(`data-tile="${slot}:${item}"`)}<b>${item === 'none' ? t('slots.none') : t(`items.${slot}.${item}`)}</b></button>`))}</div></section>`))}
        <div class="st-setting">${heading(t('clothes.seasonal'), t('clothes.seasonalSub'))}<ld-toggle data-seasonal label="${t('clothes.seasonal')}"></ld-toggle></div>
        <div class="st-foot"><p>${t('clothes.music')}</p><button class="ld-btn" data-take-off><ld-icon name="close"></ld-icon>${t('clothes.takeOff')}</button></div>`;
    },
    faces() {
      const count = g => (g === 'all' ? EFFECTS : EFFECTS.filter(e => e.group === g)).length;
      return html`<div class="st-bar">${segments('group', group, ['all', ...Object.keys(GROUPS)].map(g => [g, t('faces.' + g), count(g)]))}</div>
        <div class="st-bar"><label class="st-search"><ld-icon name="search"></ld-icon><input class="ld-input" type="search" data-find placeholder="${t('faces.search')}" aria-label="${t('faces.search')}" value="${query}" autocomplete="off" spellcheck="false"></label>
          <label class="st-check"><ld-toggle data-on-island label="${t('faces.onIsland')}"></ld-toggle><span>${t('faces.onIsland')}</span></label>
          <button class="ld-btn ld-btn--primary" data-play-all><ld-icon name="play"></ld-icon><span>${t('faces.playAll')}</span></button></div>
        <div class="st-faces" data-faces></div>`;
    }
  };

  const TILES = {
    character: id => (ctx, w, h, time, live, one) => {
      one.face ||= LC.createFace({}); one.face.update(time);
      drawCharacter(ctx, w, h, { species: id, size: 92, time, face: one.face, accessories: LOOK.wearing(look), colours: colours(id) });
    },
    colours: id => (ctx, w, h, time, live) => {
      const p = LOOK.PALETTES.find(x => x.id === id);
      drawCharacter(ctx, w, h, { species: look.species, time: live ? time : 0, face: calm('palette'), colours: LOOK.colours({ colors: p ? { [look.species]: paletteColours(p) } : {} }, look.species) });
    },
    clothes: key => (ctx, w, h, time, live) => {
      const [slot, item] = key.split(':');
      drawCharacter(ctx, w, h, { species: look.species, time: live ? time : 0.8, face: calm('clothes'), accessories: { [slot]: item }, colours: colours() });
    },
    faces: name => faceTile(EFFECT.get(name))
  };
  /** Gives every canvas in the open panel its picture. */
  function hang() {
    seen?.disconnect(); hovered = null;
    const byCanvas = new Map([...host.querySelectorAll('[data-body] canvas[data-tile]')].map(canvas =>
      [canvas, { canvas, draw: TILES[panel](canvas.dataset.tile), always: panel === 'character', dirty: true, inView: false }]));
    tiles = [...byCanvas.values()];
    seen = new IntersectionObserver(list => { for (const e of list) byCanvas.get(e.target).inView = e.isIntersecting; }, { rootMargin: '120px' });
    for (const one of tiles) seen.observe(one.canvas);
  }
  function drawPanel() {
    const body = $('[data-body]');
    body.innerHTML = DRAW[panel]();
    if (panel === 'faces') drawFaces(); else hang();
    sync();
  }
  function drawFaces() {
    const list = shown();
    $('[data-faces]').innerHTML = !effectsReady ? '' : list.length
      ? list.map(e => html`<button class="st-face" data-face="${e.name}">${picture(`data-tile="${e.name}"`)}<b>${label(e.name)}</b></button>`).join('')
      : html`<ld-empty icon="search" heading="${t('faces.none')}"></ld-empty>`;
    hang(); syncPlaying();
  }

  /** Brings every control in line with the look, without rebuilding anything (you may be typing or dragging). */
  function sync() {
    if (!host || !look) return;
    const mark = (sel, on) => host.querySelectorAll(sel).forEach(b => { const yes = on(b); b.classList.toggle('is-on', yes); b.setAttribute('aria-pressed', String(yes)); });
    const type = el => el && document.activeElement !== el;
    if (type($('[data-name]'))) $('[data-name]').value = look.name;
    $('[data-kind]').textContent = t('species.' + look.species);
    $('[data-undo]').disabled = !undo.length;
    mark('[data-species]', b => b.dataset.species === look.species);
    host.querySelectorAll('[data-choice="charSize"],[data-choice="pack"]').forEach(s => { if (s.value !== look[s.dataset.choice]) s.value = look[s.dataset.choice]; });
    const k = colours(), mine = look.colors[look.species] || {}, now = LOOK.PALETTES.find(p => LOOK.COLOR_KEYS.every(key => p[key] === k[key]));
    mark('[data-palette]', b => (b.dataset.palette ? b.dataset.palette === now?.id && Object.keys(mine).length > 0 : !Object.keys(mine).length));
    host.querySelectorAll('[data-colour]').forEach(row => {
      const key = row.dataset.colour, [color, hex] = [row.querySelector('[type=color]'), row.querySelector('[data-hex]')];
      if (type(color) || color.value !== k[key]) color.value = k[key];
      if (type(hex)) { hex.value = k[key].toUpperCase(); hex.classList.remove('is-bad'); }
      row.style.setProperty('--c', k[key]);
      row.querySelector('[data-revert]').disabled = !mine[key];
    });
    mark('[data-item]', b => { const [slot, item] = b.dataset.item.split(':'); return (look.accessories[slot] || 'none') === item; });
    const season = LOOK.seasonHat(), worn = LOOK.wearing(look);
    host.querySelectorAll('[data-worn]').forEach(el => {
      const slot = el.dataset.worn, item = look.accessories[slot];
      el.textContent = item ? t(`items.${slot}.${item}`) : slot === 'head' && season && worn.head === season ? t('clothes.seasonalToday', { hat: t('items.head.' + season) }) : '';
    });
    const seasonal = $('[data-seasonal]'); if (seasonal) seasonal.checked = look.seasonal;
    const island = $('[data-on-island]'); if (island) island.checked = onIsland;
    repaint();
  }

  // ---------------------------------------------------------------- the page
  function build() {
    host.innerHTML = html`<div class="studio ld">
      <section class="st-stage" aria-label="${t('tabs.character')}">
        <div class="st-show"><canvas data-stage title="${t('tapHint')}"></canvas></div>
        <input class="st-name" data-name maxlength="18" spellcheck="false" autocomplete="off" aria-label="${t('name')}">
        <div class="st-now" data-now role="status"><span data-kind></span><b><ld-icon name="smile"></ld-icon><span data-now-name></span> <small class="ld-num" data-now-count></small></b><i data-now-bar hidden><i data-bar></i></i></div>
        <div class="st-actions"><button class="ld-btn" data-random><ld-icon name="dice"></ld-icon>${t('random')}</button>
          <button class="ld-btn ld-btn--icon" data-undo title="${t('undo')}" aria-label="${t('undo')}"><ld-icon name="undo"></ld-icon></button>
          <button class="ld-btn ld-btn--icon" data-reset title="${t('reset')}" aria-label="${t('reset')}"><ld-icon name="reset"></ld-icon></button></div>
        <div class="st-real"><canvas data-pill></canvas><p>${t('onIsland')}</p></div>
      </section>
      <section class="st-panel">
        <div class="st-tabs"><ld-tabs data-choice="panel" value="${panel}">${PANELS.map(p => raw(html`<button value="${p}" data-panel="${p}">${t('tabs.' + p)}</button>`))}</ld-tabs></div>
        <div class="st-body" data-body></div>
      </section></div>`;
    drawPanel(); syncPlaying();
  }

  function onClick(e) {
    const b = e.target.closest('button, canvas[data-stage]'); if (!b || !look) return;
    const d = b.dataset;
    if (b.tagName === 'CANVAS') { squish = clock(); return react(pick(TAPS)); }
    if (d.species) { if (d.species !== look.species) { change({ species: d.species }); squish = clock(); react('excited'); } return; }
    if ('palette' in d) { const p = LOOK.PALETTES.find(x => x.id === d.palette); setColours(p ? paletteColours(p) : {}); return react('happy'); }
    if (d.revert) { const mine = { ...look.colors[look.species] }; delete mine[d.revert]; return setColours(mine); }
    if (d.item) {
      const [slot, item] = d.item.split(':'), worn = look.accessories[slot] || 'none';
      if (item === worn && item === 'none') return;
      change({ accessories: { ...look.accessories, [slot]: item === worn ? 'none' : item } }); squish = clock();
      return react(item === 'none' || item === worn ? 'blink' : pick(['pop', 'happy', 'nod']));
    }
    if ('takeOff' in d) { change({ accessories: {} }); return react('surprised'); }
    if (d.face) { queue = null; return playing?.name === d.face ? stop() : show(d.face, 5); }
    if ('playAll' in d) return playAll();
    if ('random' in d) { squish = clock(); return surprise(); }
    if ('undo' in d) return undoLast();
    if ('reset' in d) { change({ colors: { ...look.colors, [look.species]: {} }, accessories: {} }); return react('blink'); }
  }
  function onChange(e) {
    const el = e.target, d = el.dataset; if (!look) return;
    if (d.choice === 'panel') { panel = el.value; remember('panel', panel); drawPanel(); const s = host.closest('.scroll'); if (s) s.scrollTop = 0; return; }
    if (d.choice === 'group') { group = el.value; queue = null; return drawFaces(); }
    if (d.choice === 'charSize') return change({ charSize: el.value });
    if (d.choice === 'pack') { deps.get({ kind: 'sound', id: el.value }).catch(() => {}); return change({ pack: el.value }); }
    if ('seasonal' in d) return change({ seasonal: el.checked });
    if ('onIsland' in d) { onIsland = el.checked; return remember('onIsland', String(onIsland)); }
  }
  function onInput(e) {
    const el = e.target; if (!look) return;
    if ('name' in el.dataset) return change({ name: el.value }, 'name');
    if ('find' in el.dataset) { query = el.value; return drawFaces(); }
    const key = el.closest('[data-colour]')?.dataset.colour; if (!key) return;
    const value = el.type === 'color' ? el.value : '#' + el.value.trim().replace(/^#/, '');
    el.classList.toggle('is-bad', !LOOK.isHex(value));
    if (LOOK.isHex(value)) setColours({ ...look.colors[look.species], [key]: value.toLowerCase() }, 'colour:' + key);
  }
  const onLeave = e => { if (e.target.matches?.('[data-hex],[data-name]')) setTimeout(sync, 0); };
  function onOver(e) {
    const canvas = e.target.closest?.('button')?.querySelector('canvas[data-tile]'), next = canvas ? tiles.find(x => x.canvas === canvas) : null;
    if (next === hovered) return;
    if (hovered) hovered.dirty = true;
    hovered = next || null;
  }
  function onMove(e) {
    const r = $('[data-stage]')?.getBoundingClientRect(); if (!r) return;
    mouse = { x: Math.tanh((e.clientX - r.x - r.width / 2) / 320), y: Math.tanh((e.clientY - r.y - r.height / 2) / 260), at: clock() };
  }

  function loop() {
    raf = requestAnimationFrame(loop);
    if (!look) return;
    frame++;
    const time = clock();
    tickPlaying(time); drawStage(time); drawTiles(time);
  }

  // ---------------------------------------------------------------- in and out
  async function load() {
    const r = await deps.get({ kind: 'look' }).catch(() => null);
    if (!host) return;
    if (!r?.ok || !r.look) { setTimeout(() => host && !look && load(), 1500); return; }
    packs = r.packs || []; deps.info(r.info);
    if (look && JSON.stringify(look) === JSON.stringify(r.look)) return;
    if (look && (pending || sending || host.contains(document.activeElement) && /^INPUT$/.test(document.activeElement.tagName))) return;
    const first = !look; look = r.look;
    if (first) build(); else sync();
  }
  function mount(element, options) {
    if (host) unmount();
    host = element; deps = options; look = null; undo = []; pending = null;
    host.addEventListener('click', onClick); host.addEventListener('change', onChange); host.addEventListener('input', onInput);
    host.addEventListener('pointerover', onOver); host.addEventListener('focusout', onLeave); addEventListener('pointermove', onMove);
    load(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
    LC.loadEffects('./src/ui/character/').then(() => { effectsReady = true; if (host && look && panel === 'faces') drawFaces(); });
  }
  function unmount() {
    if (!host) return;
    cancelAnimationFrame(raf); seen?.disconnect(); tiles = []; hovered = null; queue = null; playing = null; face.setMood('neutral');
    host.removeEventListener('click', onClick); host.removeEventListener('change', onChange); host.removeEventListener('input', onInput);
    host.removeEventListener('pointerover', onOver); host.removeEventListener('focusout', onLeave); removeEventListener('pointermove', onMove);
    host.innerHTML = ''; host = null; look = null;
  }

  root.LumaStudio = {
    mount, unmount,
    refresh: () => (host ? load() : undefined),
    /** Other language: everything written again. */
    relabel: () => { if (host && look) build(); },
    get active() { return Boolean(host); }
  };
})(window);
