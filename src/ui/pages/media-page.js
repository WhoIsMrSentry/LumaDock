'use strict';
// The Media section: cover and song on the left; on the right the lyrics (sung along, line by line), your
// playlists or the devices; the player along the bottom. Data and actions: window.__lumadockMedia (spotify-ui.js).
// Without lyrics the character takes that space and dances: the canvas draws it, and the sound bars, under this page.
(function mediaPage() {
  const ld = window.ld, media = window.__lumadockMedia;
  if (!ld?.pages || !media) return;
  const { html } = ld, raw = html.raw;
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const st = (key, params) => t('spotify.' + key, params);
  const HEIGHT = 330, PANELS = ['lyrics', 'playlists', 'devices'];
  const DEVICE_ICON = { Smartphone: 'speaker', Speaker: 'speaker', CastAudio: 'speaker', AVR: 'speaker', TV: 'monitor', CastVideo: 'monitor', Automobile: 'speaker' };
  const time = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  let el = null, panel = 'lyrics', connectError = '';
  const last = new Map();
  function patch(name, markup) {
    if (last.get(name) === markup) return false;
    last.set(name, markup); el[name].innerHTML = markup; return true;
  }

  function render(root) {
    root.innerHTML = html`<div class="md">
      <div class="md-left"><div data-song></div><div class="md-bars" data-bars></div></div>
      <div class="md-right">
        <div class="md-top"><ld-segmented value="${panel}" data-panels>${PANELS.map(p => raw(html`<button type="button" value="${p}">${t('mediaPage.' + p)}</button>`))}</ld-segmented><span class="ld-grow"></span><div class="ld-inline" data-tools style="--gap:4px"></div></div>
        <div class="md-panel" data-panel></div>
        <div class="md-player">
          <button type="button" class="ld-btn ld-btn--ghost ld-btn--icon" data-act="previous" aria-label="${t('nowPage.prev')}"><ld-icon name="prev" size="17"></ld-icon></button>
          <button type="button" class="md-play" data-act="toggle" aria-label="${t('nowPage.playPause')}"><ld-icon data-playicon name="play" size="18"></ld-icon></button>
          <button type="button" class="ld-btn ld-btn--ghost ld-btn--icon" data-act="next" aria-label="${t('nowPage.next')}"><ld-icon name="next" size="17"></ld-icon></button>
          <span class="ld-num" data-now>0:00</span><ld-slider class="ld-grow" data-seek min="0" max="1000" step="1" value="0" label="${t('mediaPage.position')}"></ld-slider><span class="ld-num" data-left>0:00</span>
        </div>
      </div></div>`;
    const q = name => root.querySelector(`[data-${name}]`);
    el = { root, song: q('song'), bars: q('bars'), tools: q('tools'), panel: q('panel'), panels: q('panels'), icon: q('playicon'), now: q('now'), left: q('left'), seek: q('seek') };
    last.clear();
    el.panels.addEventListener('change', e => { if (e.target === el.panels) show(el.panels.value); });
    // Dragging the bar previews the time, letting go jumps there.
    const wanted = () => el.seek.value / 1000 * (media.state().duration_ms || 0);
    el.seek.addEventListener('input', () => media.previewSeek(wanted()));
    el.seek.addEventListener('change', () => media.seek(wanted()));
    root.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act, b); });
    root.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true); // a cover that can't load: the icon behind it shows
    root.addEventListener('wheel', e => media.wheelSwipe(e), { passive: true });
    let from = null;
    el.song.addEventListener('pointerdown', e => { from = { x: e.clientX, y: e.clientY }; });
    el.song.addEventListener('pointerup', e => { if (!from) return; const dx = e.clientX - from.x, dy = e.clientY - from.y; from = null; if (Math.abs(dx) > 48 && Math.abs(dy) < 36) { swiped = performance.now(); media.swipe(dx < 0 ? 1 : -1); } });
  }
  let swiped = -1e9;

  function show(next) {
    panel = next;
    if (panel === 'playlists' && !media.lists.items.length) media.loadPlaylists(false);
    if (panel === 'devices') media.loadDevices();
    update(); ld.motion.enter(el.panel);
  }
  function act(name, b) {
    const m = media, id = b.dataset.id;
    if (['previous', 'toggle', 'next'].includes(name)) { m.control(name); window.__lumadockHaptic?.('level'); }
    else if (name === 'open') { if (performance.now() - swiped > 300) m.control('open'); }
    else if (name === 'line') m.seekToLine(Number(id));
    else if (name === 'offset') m.setOffset(id === '0' ? 0 : m.offset() + Number(id));
    else if (name === 'in-island') m.setInIsland(!m.inIsland());
    else if (name === 'mixer') ld.apps.open('mixer');
    else if (name === 'sleep') ld.tools.open('focus', 'sleep');
    else if (name === 'list') m.openPlaylist(id);
    else if (name === 'back') m.closePlaylist();
    else if (name === 'play-all') m.playPlaylist();
    else if (name === 'track') m.playPlaylist(id);
    else if (name === 'refresh') { if (panel === 'devices') m.loadDevices(); else if (m.lists.open) m.openPlaylist(m.lists.open.id, true); else m.loadPlaylists(true); }
    else if (name === 'add') m.addFromClipboard();
    else if (name === 'remove') m.removePlaylist(id);
    else if (name === 'authorize') m.authorize();
    else if (name === 'settings') window.lumadock?.settingsOpen?.('connect');
    else if (name === 'device') m.moveTo(id);
    else if (name === 'connect') { connectError = ''; m.connect().then(error => { connectError = error; }); }
    update();
  }

  // ---------------------------------------------------------------- parts
  function song(s) {
    const tr = s.track;
    return html`<button type="button" class="md-cover" data-act="open" title="${st('openInSpotify')}"><ld-icon name="music" size="44"></ld-icon>${tr?.image_url ? raw(html`<img src="${tr.image_url}" alt="">`) : ''}${tr && s.device?.name && !s.device.here ? raw(html`<span class="md-where ld-ellipsis"><ld-icon name="speaker" size="12"></ld-icon>${s.device.name}</span>`) : ''}</button>
      <div class="md-title ld-ellipsis" title="${tr?.name || ''}">${tr?.name || st('nothingPlayingTitle')}</div>
      <div class="ld-muted ld-ellipsis">${tr ? tr.artist || '' : st('nothingPlayingPrompt')}</div>`;
  }
  function tools() {
    const l = media.lyrics(), icon = (name, act, label, on) => raw(html`<button type="button" class="ld-btn ld-btn--ghost ld-btn--icon ld-btn--sm${on ? ' is-on' : ''}" data-act="${act}" ${on === undefined ? '' : raw(`aria-pressed="${on}"`)} title="${label}" aria-label="${label}"><ld-icon name="${name}"></ld-icon></button>`);
    const mixer = raw(html`${ld.clocks?.sleep.state.able ? icon('moon', 'sleep', t('toolPages.focus.sleep'), ld.clocks.sleep.state.on) : ''}${icon('mixer', 'mixer', t('appsDir.mixerName'))}`);
    if (panel === 'lyrics') {
      const o = media.offset();
      return html`${l?.synced ? raw(html`<div class="md-sync" title="${t('mediaPage.syncHelp')}"><button type="button" data-act="offset" data-id="-500">−</button><button type="button" class="ld-num" data-act="offset" data-id="0">${o > 0 ? '+' : ''}${ld.num.seconds(o / 1000)}</button><button type="button" data-act="offset" data-id="500">+</button></div>`) : ''}${icon('pin', 'in-island', t('mediaPage.inIsland'), media.inIsland())}${mixer}`;
    }
    if (panel === 'playlists') return html`${media.lists.open ? '' : icon('plus', 'add', st('pasteLinkBtn'))}${icon('refresh', 'refresh', t('common.refresh'))}${mixer}`;
    return html`${icon('refresh', 'refresh', t('common.refresh'))}${mixer}`;
  }
  /** 'lyrics' content is built once per song; the running line is only moved along (follow()). */
  function content(s) {
    if (!media.connected() && !s.track) return html`<ld-empty icon="music" heading="${st('connectTitle')}" text="${connectError || st('connectSub')}"><button type="button" class="ld-btn ld-btn--primary" data-act="connect">${st('connectBtn')}</button></ld-empty>`;
    if (panel === 'devices') return deviceList();
    if (panel === 'playlists') return media.lists.open ? trackList() : playlistGrid();
    const l = media.lyrics();
    if (!l?.lines?.length) return ''; // the character dances here (stage)
    return html`<div class="md-lyrics${l.synced ? ' is-synced' : ''}" data-lyrics>${l.lines.map((line, i) => raw(l.synced
      ? html`<button type="button" data-act="line" data-id="${i}">${line.text?.trim() || '♪'}</button>`
      : html`<p>${line.text}</p>`))}</div>`;
  }
  const note = text => (text ? raw(html`<p class="md-note">${text}</p>`) : '');
  function playlistGrid() {
    const p = media.lists;
    if (p.needsAuth || !p.items.length) {
      if (p.loading) return html`<div class="md-grid">${Array.from({ length: 10 }, () => raw('<span class="md-tile is-loading"></span>'))}</div>`;
      return html`<ld-empty icon="music" heading="${t('mediaPage.playlists')}" text="${p.note || st(p.needsAuth ? 'permissionNeededSub' : 'copyOrClientIdHint')}">
        ${p.needsAuth ? raw(html`<button type="button" class="ld-btn ld-btn--primary" data-act="authorize">${st('authorizeBtn')}</button>`) : raw(html`<button type="button" class="ld-btn" data-act="settings">${st('connectionsBtn')}</button>`)}
        <button type="button" class="ld-btn" data-act="add" title="${st('tipCopyLink')}">${st('pasteLinkBtn')}</button></ld-empty>`;
    }
    return html`${note(p.note)}<div class="md-grid">${p.items.map(x => raw(html`<div class="md-tile"><button type="button" data-act="list" data-id="${x.id}" title="${x.name || ''}"><ld-icon name="music" size="22"></ld-icon>${x.image_url ? raw(html`<img src="${x.image_url}" alt="" loading="lazy">`) : ''}<span class="ld-ellipsis">${x.name || ''}</span></button>${x.custom ? raw(html`<button type="button" class="md-remove" data-act="remove" data-id="${x.id}" aria-label="${t('mediaPage.remove')}" title="${t('mediaPage.remove')}"><ld-icon name="close" size="11"></ld-icon></button>`) : ''}</div>`))}</div>`;
  }
  function trackList() {
    const p = media.lists;
    return html`<div class="md-listhead"><button type="button" class="ld-btn ld-btn--ghost ld-btn--icon ld-btn--sm" data-act="back" aria-label="${t('common.back')}"><ld-icon name="back"></ld-icon></button><b class="ld-ellipsis ld-grow">${p.open.name || ''}</b><button type="button" class="ld-btn ld-btn--primary ld-btn--sm" data-act="play-all"><ld-icon name="play"></ld-icon>${st('playAll')}</button></div>
      ${note(p.tracksLoading && !p.tracks.length ? st('loadingTracks') : p.tracksNote)}
      <div class="md-tracks">${p.tracks.map(x => raw(html`<button type="button" data-act="track" data-id="${x.uri}"><span class="md-thumb"><ld-icon name="music" size="13"></ld-icon>${x.image_url ? raw(html`<img src="${x.image_url}" alt="" loading="lazy">`) : ''}</span><b class="ld-ellipsis">${x.name}</b><small class="ld-ellipsis">${x.artist || ''}</small><span class="ld-num">${x.duration_ms ? time(x.duration_ms) : ''}</span></button>`))}</div>`;
  }
  function deviceList() {
    const d = media.devices;
    return html`<div class="md-devices">${d.items.map(x => raw(html`<ld-row icon="${DEVICE_ICON[x.type] || 'monitor'}" tint="${x.active ? 'var(--md-tint)' : '#8a8b93'}" heading="${x.name}" sub="${x.here ? st('thisPcBadge') : ''}" ${x.active ? '' : raw('interactive data-act="device"')} data-id="${x.id}">${x.active ? raw(html`<span class="ld-badge" style="--tint:var(--md-tint)">${st('playingNowBadge')}</span>`) : ''}</ld-row>`))}</div>${note(d.loading && !d.items.length ? '…' : d.note)}`;
  }

  // ---------------------------------------------------------------- update
  let slow = 0, sungLine = -2, handsOff = 0, second = -1;
  function update() {
    if (!el) return;
    const s = media.state();
    patch('song', song(s)); patch('tools', tools());
    const scroller = el.panel.querySelector('.md-grid,.md-tracks'), top = scroller?.scrollTop || 0;
    if (patch('panel', content(s))) {
      sungLine = -2; handsOff = 0;
      const again = el.panel.querySelector('.md-grid,.md-tracks'); if (again && scroller?.className === again.className) again.scrollTop = top;
      const box = el.panel.querySelector('[data-lyrics]');
      if (box) for (const type of ['wheel', 'pointerdown']) box.addEventListener(type, () => { handsOff = performance.now() + 4000; }, { passive: true }); // you scroll: it waits before following again
    }
    el.icon.setAttribute('name', s.is_playing ? 'pause' : 'play');
    el.root.style.setProperty('--md-tint', window.__lumadockAlbumColour || '#1ed760');
    el.root.classList.toggle('has-track', Boolean(s.track));
  }
  function follow() {
    const box = el.panel.querySelector('.md-lyrics.is-synced'); if (!box) return;
    const lines = media.lyrics()?.lines || [], i = media.activeLine(), now = performance.now();
    if (i !== sungLine) {
      box.children[sungLine]?.classList.remove('is-now');
      const line = box.children[i]; line?.classList.add('is-now');
      if (now > handsOff) { const jump = sungLine === -2; sungLine = i; const y = line ? line.offsetTop - box.clientHeight / 2 + line.offsetHeight / 2 : 0; box.scrollTo({ top: y, behavior: jump || ld.motion.reduced() ? 'auto' : 'smooth' }); } else if (line) sungLine = i;
    }
    // The line fills while it is sung (there are no word times: evenly until the next line, at most 7 s).
    const line = box.children[i]; if (!line) return;
    const from = lines[i].timeMs, to = Math.min(lines[i + 1]?.timeMs ?? from + 4000, from + 7000);
    line.style.setProperty('--k', `${Math.max(0, Math.min(100, (media.lyricPosition() - from) / Math.max(1, to - from) * 100)).toFixed(1)}%`);
  }
  function tick() {
    const now = performance.now(), s = media.state();
    if (now - slow > 250) { slow = now; update(); }
    follow();
    const at = media.position(), dur = s.duration_ms || 0, sec = Math.floor(at / 1000);
    el.seek.setAttribute('value', String(dur ? Math.round(at / dur * 1000) : 0));
    if (sec !== second) { second = sec; el.now.textContent = time(at); el.left.textContent = dur ? '-' + time(dur - at) : '0:00'; }
  }

  // ---------------------------------------------------------------- under the page: glow, sound bars, the dancing character
  /* global drawSpotify:writable, drawExpanded:writable, ctx, islandBounds, islandPath, visual, contentRect, hit, drawGhost, currentView */
  // The cover's colour glows through the whole island, also behind the header (page content is clipped, so: before it).
  const baseExpanded = drawExpanded;
  drawExpanded = function (alpha) {
    if (currentView === 'spotify' && media.state().track) {
      const ib = islandBounds, area = contentRect(), x = area.x + 110, y = area.y + 90, g = ctx.createRadialGradient(x, y, 20, x, y, ib.width * 0.62);
      g.addColorStop(0, window.__lumadockAlbumColour || '#1ed760'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save(); islandPath(ib.x, 0, visual.width, visual.height, visual.radius); ctx.clip();
      ctx.globalAlpha = alpha * 0.4; ctx.fillStyle = g; ctx.fillRect(ib.x, 0, ib.width, visual.height); ctx.restore();
    }
    baseExpanded(alpha);
  };
  drawSpotify = function (area) {
    hit.ghost = null;
    const s = media.state();
    if (!el || el.root.style.display === 'none') return;
    const left = parseFloat(el.root.style.left) || 0, top = parseFloat(el.root.style.top) || 0;
    if (s.track && el.bars.offsetWidth) window.__lumadockBars?.(left + el.bars.offsetLeft, left + el.bars.offsetLeft + el.bars.offsetWidth, top + el.bars.offsetTop + el.bars.offsetHeight / 2, 24, el.bars.offsetHeight);
    if (last.get('panel') === '') { // no lyrics: he dances
      const p = el.panel, size = Math.min(128, p.offsetHeight * 0.72), x = left + p.offsetLeft + p.offsetWidth / 2, y = top + p.offsetTop + p.offsetHeight / 2 + 6;
      drawGhost(x, y, size);
      hit.ghost = { x: x - size / 2, y: y - size / 2, width: size, height: size };
    }
  };

  const style = document.createElement('style');
  style.textContent = `
.md{--md-tint:#1ed760;position:relative;display:grid;grid-template-columns:172px minmax(0,1fr);gap:var(--ld-space-5);height:100%}
.md-left{display:flex;flex-direction:column;min-width:0}
.md-cover{position:relative;display:grid;place-items:center;width:172px;height:172px;padding:0;border:0;border-radius:var(--ld-radius-lg);background:var(--ld-surface-3);color:var(--ld-text-4);cursor:pointer;overflow:hidden;box-shadow:0 12px 34px rgba(0,0,0,.5);transition:transform var(--ld-dur) var(--ld-ease-out);touch-action:pan-y}
.md-cover:hover{transform:scale(1.015)}.md-cover:active{transform:scale(.985)}
.md img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;-webkit-user-drag:none}
.md-where{position:absolute;left:8px;bottom:8px;max-width:calc(100% - 16px);padding:4px 9px;border-radius:99px;background:rgba(0,0,0,.72);color:#fff;font-size:var(--ld-fs-2xs);font-weight:var(--ld-fw-semibold)}.md-where ld-icon{margin-right:5px;vertical-align:-2px}
.md-title{margin-top:10px;font-size:var(--ld-fs-lg);font-weight:var(--ld-fw-bold);color:var(--ld-text-strong)}
.md-left .ld-muted{font-size:var(--ld-fs-sm);color:var(--ld-text-2)}
.md-bars{flex:1;min-height:14px;max-height:26px;margin-top:4px}
.md-right{display:flex;flex-direction:column;gap:8px;min-width:0;min-height:0}
.md-top{display:flex;align-items:center;gap:8px;flex:none}.md-top .ld-btn.is-on{color:var(--md-tint)}
.md-sync{display:inline-flex;align-items:center;border-radius:99px;background:rgba(0,0,0,.3);font-size:var(--ld-fs-2xs)}.md-sync button{border:0;background:none;color:var(--ld-text-2);cursor:pointer;padding:5px 8px;border-radius:99px;font-weight:var(--ld-fw-semibold)}.md-sync button:hover{color:var(--ld-text-strong);background:rgba(255,255,255,.08)}
.md-panel{position:relative;flex:1 1 0;min-height:0;display:flex;flex-direction:column;gap:8px}.md-panel:empty{pointer-events:none}
.md-lyrics{flex:1;min-height:0;overflow:auto;scrollbar-width:none;--fade:7%;padding:10px 0;-webkit-mask:linear-gradient(transparent,#000 var(--fade),#000 calc(100% - var(--fade)),transparent);mask:linear-gradient(transparent,#000 var(--fade),#000 calc(100% - var(--fade)),transparent)}
.md-lyrics.is-synced{--fade:22%;padding:6px 0}
.md-lyrics::-webkit-scrollbar{display:none}
.md-lyrics.is-synced::before,.md-lyrics.is-synced::after{content:'';display:block;height:64px}
.md-lyrics button,.md-lyrics p{display:block;width:100%;margin:0;padding:4px 6px;border:0;border-radius:8px;background:none;text-align:left;font-size:var(--ld-fs-lg);font-weight:var(--ld-fw-semibold);line-height:1.35;color:rgba(255,255,255,.34);transition:color var(--ld-dur-slow),font-size var(--ld-dur-slow) var(--ld-ease-out)}
.md-lyrics p{color:var(--ld-text-2);font-size:var(--ld-fs-md);font-weight:var(--ld-fw-regular)}
.md-lyrics button{cursor:pointer}.md-lyrics button:hover{color:rgba(255,255,255,.7)}
.md-lyrics button.is-now{font-size:21px;font-weight:var(--ld-fw-bold);letter-spacing:-.015em;color:transparent;background:linear-gradient(90deg,#fff var(--k,0%),rgba(255,255,255,.5) calc(var(--k,0%) + 7%)) text;-webkit-background-clip:text;background-clip:text}
.md-note{margin:0;font-size:var(--ld-fs-xs);color:var(--ld-text-2)}
.md-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(82px,1fr));gap:9px;overflow:auto;min-height:0;padding:2px 6px 2px 2px;align-content:start}
.md-tile{position:relative;aspect-ratio:1;border-radius:13px;background:var(--ld-surface-3)}
.md-tile>button:first-child{position:absolute;inset:0;display:grid;place-items:center;width:100%;padding:0;border:0;border-radius:inherit;background:none;color:var(--ld-text-4);overflow:hidden;cursor:pointer;transition:transform var(--ld-dur-fast) var(--ld-ease-out)}.md-tile>button:first-child:hover{transform:scale(1.04)}
.md-tile span{position:absolute;left:0;right:0;bottom:0;padding:14px 7px 5px;background:linear-gradient(transparent,rgba(0,0,0,.85));color:#fff;font-size:var(--ld-fs-2xs);font-weight:var(--ld-fw-semibold);text-align:left;opacity:0;transition:opacity var(--ld-dur-fast)}.md-tile:hover span,.md-tile button:focus-visible span{opacity:1}
.md-remove{position:absolute;top:4px;right:4px;display:grid;place-items:center;width:20px;height:20px;padding:0;border:0;border-radius:50%;background:rgba(0,0,0,.75);color:#fff;cursor:pointer;opacity:0}.md-tile:hover .md-remove,.md-remove:focus-visible{opacity:1}
.md-tile.is-loading{animation:md-load 1.2s ease-in-out infinite alternate}@keyframes md-load{to{opacity:.45}}
.md-listhead{display:flex;align-items:center;gap:8px;flex:none}
.md-tracks{display:flex;flex-direction:column;overflow:auto;min-height:0;padding-right:6px}
.md-tracks button{display:grid;grid-template-columns:30px minmax(0,1.4fr) minmax(0,1fr) auto;align-items:center;gap:10px;flex:none;padding:4px 8px 4px 5px;border:0;border-radius:9px;background:none;text-align:left;cursor:pointer;font-size:var(--ld-fs-sm)}.md-tracks button:hover{background:rgba(255,255,255,.08)}
.md-tracks b{font-weight:var(--ld-fw-semibold);color:var(--ld-text-strong)}.md-tracks :is(small,.ld-num){color:var(--ld-text-2);font-size:var(--ld-fs-xs)}
.md-thumb{position:relative;display:grid;place-items:center;width:30px;height:30px;border-radius:7px;background:var(--ld-surface-3);overflow:hidden;color:var(--ld-text-4)}
.md-devices{overflow:auto;min-height:0;padding-right:6px}.md-devices ld-row{background:rgba(18,19,21,.75)}
.md-player{display:flex;align-items:center;gap:6px;flex:none;font-size:var(--ld-fs-xs);color:var(--ld-text-2)}.md-player ld-slider{--tint:#fff;margin:0 4px}.md-player:hover ld-slider{--tint:var(--md-tint)}.md-player [data-now]{margin-left:8px}
.md-play{display:grid;place-items:center;width:38px;height:38px;padding:0;border:0;border-radius:50%;background:#fff;color:#0b0c0d;cursor:pointer;transition:transform var(--ld-dur-fast) var(--ld-ease-out)}.md-play:hover{transform:scale(1.06)}.md-play:active{transform:scale(.95)}.md-play ld-icon svg{fill:currentColor}
.ld-island-page:not(.has-track) .md-player{opacity:.4;pointer-events:none}
:root[data-motion=reduced] .md *{animation:none!important}`;
  document.head.appendChild(style);

  ld.pages.define('spotify', { height: HEIGHT, render, onEnter: () => { slow = 0; if (!media.connected()) refreshSpotify(); update(); }, onTick: tick });
})();
