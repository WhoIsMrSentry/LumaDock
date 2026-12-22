'use strict';
// Files dragged over the island, also while it is small: it opens, shows where the files can go (the shelf, a ZIP,
// your phone, your AI, one of your folders) and the character walks under the mouse with a basket and catches them.
(function shelfDrop() {
  const api = window.lumadock, S = window.__lumadockShelf;
  if (!S) return;
  /* global ctx, hit, text, tone, mode, currentView, setView, islandBounds, contentRect, drawHeader, drawExpanded:writable */
  const t = (key, params) => (window.__lumadockT ? window.__lumadockT(key, params) : key);
  const CAUGHT_MS = 1500;
  const drag = { on: false, seen: 0, x: 0, y: 0, move: false };
  const robo = { x: null, y: null, vx: 0 };
  let caughtAt = -1e9, caught = null, zoneIn = -1e9, zoneOut = -1e9, wasOn = false;
  const since = () => performance.now() - caughtAt;

  // Robo being carried (buddy-ui.js) and files being dragged both keep the island catching the mouse.
  const carried = window.__lumadockDragging;
  window.__lumadockDragging = () => drag.on || Boolean(carried?.());
  /** The basket in his hands (lumadock-fun.js draws it): while catching, and on the empty shelf. */
  window.__lumadockBasket = () => {
    const k = since(), catching = k < 700;
    return { show: drag.on || catching || (currentView === 'tray' && mode === 'expanded' && S.emptyShown), wobble: catching ? Math.sin(k / 45) * (1 - k / 700) : 0, vx: robo.vx };
  };
  /** The page hides while files hover or land. */
  S.catching = () => drag.on || (Boolean(caught) && since() < CAUGHT_MS - 120);

  // ---- where files can go ----
  const TARGETS = [
    { id: 'shelf', icon: 'shelf', tint: '#c6e994', label: () => t('shelfPage.toShelf') },
    { id: 'zip', icon: 'archive', tint: '#ffd166', label: () => t('shelfPage.toZip') },
    { id: 'phone', icon: 'phone', tint: '#7ab8ff', label: () => t('shelfPage.toPhone') },
    { id: 'ai', icon: 'bot', tint: '#c9b3ff', label: () => t('shelfPage.toAi') }
  ];
  const pictures = new Map(); // the design system's line icons as pictures for the canvas
  function icon(name, x, y, size, colour) {
    let img = pictures.get(name + colour);
    if (!img) { img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="${colour}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${window.ld?.icons?.[name] || ''}</svg>`); pictures.set(name + colour, img); }
    if (img.complete && img.naturalWidth) ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
  }
  const FOLDER = '#8fe3c8', ROW = 52;
  for (const target of TARGETS) icon(target.icon, 0, -99, 1, target.tint); // ready before the first drag
  icon('folder', 0, -99, 1, FOLDER); icon('plus', 0, -99, 1, FOLDER);
  /** Your folders, and while there is room for another: choose one. */
  function folderTiles() {
    const mine = S.folders.filter(f => !f.missing).map(f => ({ id: 'folder', folder: f.path, icon: 'folder', label: () => f.name, sub: () => t(drag.move ? 'shelfPage.move' : 'shelfPage.copy') }));
    return S.folders.length < 3 ? [...mine, { id: 'folder', folder: '', icon: mine.length ? 'plus' : 'folder', label: () => t(mine.length ? 'shelfPage.otherFolder' : 'shelfPage.intoFolder'), sub: () => t(drag.move ? 'shelfPage.move' : 'shelfPage.copy') }] : mine;
  }
  function zones() {
    const b = islandBounds, notch = window.__lumadockNotch?.(), top = (notch?.active ? notch.headerBottom || 36 : 0) + 14, pad = 14, gap = 8;
    const w = b.width - pad * 2, h = Math.max(60, b.height - top - pad), side = Math.min(200, w * 0.32), small = (h - gap * 2) / 3;
    const wide = w - side - gap, tiles = folderTiles(), one = (wide - gap * (tiles.length - 1)) / Math.max(1, tiles.length), high = tiles.length ? h - ROW - gap : h;
    return [
      ...TARGETS.map((target, i) => ({ ...target, box: i === 0 ? { x: b.x + pad, y: top, width: wide, height: high } : { x: b.x + pad + w - side, y: top + (i - 1) * (small + gap), width: side, height: small } })),
      ...tiles.map((tile, i) => ({ ...tile, tint: FOLDER, box: { x: b.x + pad + i * (one + gap), y: top + high + gap, width: one, height: ROW } }))
    ];
  }
  const inBox = (b, x, y) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
  const targetAt = (x, y) => { const all = zones(); return all.find(z => inBox(z.box, x, y)) || all[0]; };
  /** For the tests: the middle of a target. */
  S.targetSpot = (id, folder = '') => { const z = zones().find(z => z.id === id && (!z.folder && !folder || z.folder === folder)); return z && { x: z.box.x + z.box.width / 2, y: z.box.y + z.box.height / 2 }; };

  function drawZones(now) {
    if (drag.on !== wasOn) { if (drag.on) zoneIn = now; else zoneOut = now; wasOn = drag.on; }
    const k = drag.on ? Math.min(1, (now - zoneIn) / 240) : Math.max(0, 1 - (now - zoneOut) / 220);
    if (k <= 0) return false;
    const e = 1 - Math.pow(1 - k, 3), all = zones(), over = all.find(z => inBox(z.box, drag.x, drag.y)) || all[0];
    ctx.save();
    for (const z of all) {
      const { x, y, width, height } = z.box, hot = drag.on && z === over, big = z.id === 'shelf', cx = x + width / 2, cy = big ? y + 38 : y + height / 2;
      ctx.save(); ctx.globalAlpha *= e; ctx.translate(cx, y + height / 2); ctx.scale(0.96 + 0.04 * e, 0.96 + 0.04 * e); ctx.translate(-cx, -(y + height / 2));
      ctx.beginPath(); ctx.roundRect(x, y, width, height, big ? 24 : 16);
      ctx.save(); ctx.globalAlpha *= hot ? 0.16 : 0.05; ctx.fillStyle = z.tint; ctx.fill(); ctx.restore();
      ctx.setLineDash(hot ? [] : [8, 7]); ctx.lineDashOffset = -now / 34; ctx.lineWidth = hot ? 2 : 1.4; ctx.strokeStyle = z.tint; ctx.globalAlpha *= hot ? 1 : 0.45; ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = e * (hot ? 1 : 0.8);
      icon(z.icon, big ? cx : x + 26, cy, big ? 32 : 19, z.tint);
      if (big) text(z.label(), cx, cy + 37, 17, '#ffffff', 700, 'center', width - 24);
      else if (z.sub) { text(z.label(), x + 46, cy - 1, 12, '#ffffff', 650, 'left', width - 54); text(z.sub(), x + 46, cy + 14, 10.5, 'rgba(255,255,255,.6)', 500, 'left', width - 54); }
      else text(z.label(), x + 46, cy + 4, 12, '#ffffff', 650, 'left', width - 54);
      ctx.restore();
    }
    ctx.restore();
    return true;
  }

  // After a drop: the file falls into a card, a bar fills, a check pops.
  function drawCaught(area, k) {
    const ease = v => 1 - Math.pow(1 - Math.max(0, Math.min(1, v)), 3), back = v => { v = Math.max(0, Math.min(1, v)); return 1 + 2.4 * Math.pow(v - 1, 3) + 1.4 * Math.pow(v - 1, 2); };
    const out = Math.max(0, Math.min(1, (CAUGHT_MS - k) / 220)), appear = back(k / 260), W = 300, H = 92;
    const cx = area.x + area.width / 2, cy = area.y + area.height / 2 - 18, x = cx - W / 2, y = cy - H / 2;
    ctx.save(); ctx.globalAlpha = out; ctx.translate(cx, cy); ctx.scale(0.85 + 0.15 * appear, 0.85 + 0.15 * appear); ctx.translate(-cx, -cy);
    ctx.beginPath(); ctx.roundRect(x, y, W, H, 20); ctx.fillStyle = '#16181a'; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 24; ctx.fill(); ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(198,233,148,.35)'; ctx.lineWidth = 1.2; ctx.stroke();
    const drop = ease(k / 380), bounce = k > 380 && k < 640 ? Math.sin((k - 380) / 260 * Math.PI) * 6 : 0;
    const fx = x + 26, fy = y + 18 - (1 - drop) * 70 - bounce, fw = 40, fh = 52;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, W, H); ctx.clip();
    ctx.fillStyle = '#f4f7f2'; ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + fw - 12, fy); ctx.lineTo(fx + fw, fy + 12); ctx.lineTo(fx + fw, fy + fh); ctx.lineTo(fx, fy + fh); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c9d4cf'; ctx.beginPath(); ctx.moveTo(fx + fw - 12, fy); ctx.lineTo(fx + fw - 12, fy + 12); ctx.lineTo(fx + fw, fy + 12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#9fb0a9'; for (let i = 0; i < 3; i++) ctx.fillRect(fx + 8, fy + 22 + i * 8, fw - 16 - (i === 2 ? 8 : 0), 3);
    ctx.restore();
    const { names } = caught, bx = x + 84, by = y + 50, bw = W - 108, fill = ease((k - 300) / 650);
    text(names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0], bx, y + 34, 13, '#f4f7f2', 700, 'left', W - 104);
    ctx.beginPath(); ctx.roundRect(bx, by, bw, 6, 3); ctx.fillStyle = 'rgba(255,255,255,.1)'; ctx.fill();
    const g = ctx.createLinearGradient(bx, 0, bx + bw, 0); g.addColorStop(0, '#c6e994'); g.addColorStop(1, '#7fd8ff');
    if (fill > 0) { ctx.beginPath(); ctx.roundRect(bx, by, Math.max(6, bw * fill), 6, 3); ctx.fillStyle = g; ctx.fill(); }
    if (k > 980) {
      const p = back((k - 980) / 220); ctx.save(); ctx.translate(bx + 10, by + 26); ctx.scale(p, p);
      ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fillStyle = '#c6e994'; ctx.fill();
      ctx.strokeStyle = '#10180c'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(-1, 3); ctx.lineTo(4.5, -3.5); ctx.stroke(); ctx.restore();
      text(caught.folder ? t('shelfPage.onItsWay') : t('trayApp.caughtInTray'), bx + 26, by + 30, 11.5, '#c6e994', 700);
      if (!caught.chimed) { caught.chimed = true; tone(880, 1320, 0.09, 0.016); }
    } else text(names.length > 1 ? t('trayApp.processingFiles', { count: names.length }) : t('trayApp.processingFile'), bx, by + 30, 11, '#8f998d', 600);
    ctx.restore();
  }

  const PAGE = window.__lumadockPage, baseExpanded = drawExpanded;
  drawExpanded = function (alpha) {
    if (currentView !== 'tray') return baseExpanded(alpha);
    const now = performance.now(), area = contentRect(), k = since();
    if (drag.on && now - drag.seen > 900) stop(); // no word from the drag any more: it ended somewhere else
    if (!drag.on) drawHeader(alpha);
    drawZones(now);
    if (caught && k < CAUGHT_MS) drawCaught(area, k);
    const holding = drag.on || k < 1100;
    if (!holding && S.emptyShown) { // the empty shelf: he waits there with his basket
      robo.x = null; robo.vx = 0;
      const size = 118, x = area.x + 150, y = area.y + area.height / 2 + 14;
      window.drawGhost(x, y, size); hit.ghost = { x: x - size / 2, y: y - size / 2, width: size, height: size };
      return;
    }
    if (!holding) { robo.x = null; return; }
    // Walks in from below, follows the mouse along the bottom of the big target, catches, and walks out again.
    const field = zones()[0].box, to = { x: Math.min(field.x + field.width - 60, Math.max(field.x + 60, drag.x)), y: !drag.on && k > 650 ? islandBounds.height + 60 : field.y + field.height - 46 };
    if (robo.x == null) { robo.x = to.x; robo.y = islandBounds.height + 40; }
    const nx = robo.x + (to.x - robo.x) * 0.18; robo.vx = nx - robo.x; robo.x = nx; robo.y += (to.y - robo.y) * 0.18;
    PAGE.drawGhost(area, { x: robo.x, y: robo.y });
  };

  // ---- the drag itself ----
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  let leaving = null;
  function stop() { drag.on = false; clearTimeout(leaving); leaving = null; }
  window.addEventListener('dragover', e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (S.outgoing) { e.dataTransfer.dropEffect = 'none'; return; } // our own files on their way out
    e.dataTransfer.dropEffect = 'copy'; clearTimeout(leaving); leaving = null;
    if (!drag.on) { drag.on = true; caught = null; window.__lumadockFeel?.('surprised', 500); }
    Object.assign(drag, { seen: performance.now(), x: e.clientX, y: e.clientY, move: e.shiftKey ? true : e.ctrlKey ? false : S.moving }); // the keys mean what they mean in Explorer
    if (currentView !== 'tray' || mode !== 'expanded') setView('tray');
  });
  window.addEventListener('dragleave', e => { if (!e.relatedTarget && drag.on) { clearTimeout(leaving); leaving = setTimeout(stop, 160); } });
  window.addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (S.outgoing) { S.outgoing = false; return; }
    const target = targetAt(e.clientX, e.clientY), { move } = drag; stop();
    const paths = [...e.dataTransfer.files].map(f => api.pathForFile(f)).filter(Boolean);
    if (!paths.length) { S.say(t('shelfPage.notAFile'), { bad: true }); return; } // e.g. a picture dragged from a web page
    await land(paths, target, move);
  });
  async function land(paths, { id: target, folder }, move) {
    caughtAt = performance.now(); caught = { names: paths.map(p => p.split(/[\\/]/).pop()), folder: target === 'folder', chimed: false };
    const added = await S.add(paths); if (!added.length) return;
    window.__lumadockCheer?.();
    if (target === 'shelf') { window.__lumadockOnNotchDrop?.(added); await S.showTip(); }
    else if (target === 'folder') await S.put(added, { folder, move, passing: true }); // not chosen a folder after all: they stay on the shelf
    else if (target === 'zip') await S.zip(added);
    else if (target === 'phone') await S.toPhone(added);
    else if (target === 'ai') setTimeout(() => S.askAi(added), CAUGHT_MS - 300);
  }
  window.__lumadockTestDrop = names => { caught = { names, chimed: false }; caughtAt = performance.now(); }; // test mode and videos
})();
