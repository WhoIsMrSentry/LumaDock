// Grab the character out of the island: press on it and drag. Let go over a window and it looks at that and the chat
// opens; let go at the bottom of the screen or over the bare desktop and it stays there (desk-ui.js, buddy-main.cjs).
// While it is out, the island does not draw it (there is only one). Dropping it back on the island puts it home.
(() => {
  // out: the character is not in the island. dragging: the mouse button is still down.
  let down = null, out = false, dragging = false, swallowClick = false, lastFrame = 0;
  const box = 200, face = document.createElement('canvas'), fctx = face.getContext('2d');
  window.__lumadockCarried = () => out;
  window.__lumadockBuddyOut = on => { out = Boolean(on); if (out) window.__lumadockNoBurst?.(); };
  // Only while dragging does the island keep the mouse (so letting go anywhere reaches us).
  // Once it is out, the island goes back to normal and lets your clicks through.
  window.__lumadockDragging = () => dragging;
  window.__lumadockBuddyDrawing = false;

  // Pages lie over the canvas (Now, chat), so this asks where the mouse is, not what it hit; buttons and fields keep their clicks.
  window.__lumadockOnCharacter = e => Boolean(hit.ghost && inside(e.clientX, e.clientY, hit.ghost) && (e.target === canvas || !e.target.closest?.('button, a, input, textarea, select, [contenteditable], .ld-card, .ld-peek')));
  addEventListener('pointerdown', e => {
    swallowClick = false;
    if (e.button !== 0 || out || window.__lumadockHomeEditing?.() || window.__lumadockAppsOff?.().has('buddy') || !window.__lumadockOnCharacter(e)) return;
    down = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  addEventListener('pointermove', e => {
    if (!down || out) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 14) return; // a small wiggle is still a poke
    window.__lumadockBuddyOut(true); dragging = true; swallowClick = true;
    try { canvas.setPointerCapture(down.id); } catch {}
    window.__lumadockFeel?.('happy', 1200); window.__lumadockDeskSend?.();
    window.lumadock.buddyGrab({ lang: window.__lumadockPrefs?.().lang === 'tr' ? 'tr' : 'en' });
  });
  const release = () => { // where he lands comes from Windows (the real cursor), see buddy-main.cjs
    if (!down) return;
    try { canvas.releasePointerCapture(down.id); } catch {}
    down = null;
    if (dragging) { dragging = false; window.lumadock.buddyDrop(); }
  };
  addEventListener('pointerup', release);
  // (losing the mouse is not letting go: once Robo's layer is up it catches the release itself)
  // a drag is not a poke
  addEventListener('click', e => { if (swallowClick) { swallowClick = false; e.stopImmediatePropagation(); } }, true);

  window.lumadock.onBuddy?.((kind, data) => {
    if (kind === 'dropped') { if (down) { try { canvas.releasePointerCapture(down.id); } catch {} } down = null; dragging = false; }
    if (kind === 'home') { out = false; dragging = false; down = null; window.__lumadockFeel?.('happy', 900); }
    if (kind === 'collapse' && typeof setMode === 'function' && mode !== 'rest') setMode('rest', false); // fold the island away while he is out
    if (kind === 'mood' && data?.mood) window.__lumadockFeel?.(data.mood, Math.min(120000, +data.ms || 1000));
  });

  // Draw Robo once more in a free corner of the canvas, copy him out, and put the corner back.
  // The screen only updates after this frame, so nobody ever sees it.
  // It is for the Settings window: its own character, drawn from the settings you are trying out (lumadock-fun.js).
  function sendFace(now) {
    requestAnimationFrame(sendFace);
    const forApp = window.__lumadockFaceForSettings;
    if (!forApp || now - lastFrame < 66) return;
    lastFrame = now; window.lumadock.settingsFrame?.(drawFace());
  }
  function drawFace() {
    const dpr = canvas.width / (canvas.clientWidth || canvas.width) || 1, px = Math.ceil(box * dpr);
    if (face.width !== px) { face.width = px; face.height = px; }
    const backup = ctx.getImageData(0, 0, px, px);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, px, px); ctx.restore();
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    window.__lumadockBuddyDrawing = true;
    try { window.__lumadockDrawPreview(() => drawGhost(box / 2, box / 2 + 17, 112)); }
    finally { window.__lumadockBuddyDrawing = false; ctx.restore(); }
    fctx.clearRect(0, 0, px, px); fctx.drawImage(canvas, 0, 0, px, px, 0, 0, px, px);
    ctx.putImageData(backup, 0, 0);
    return face.toDataURL('image/png');
  }
  requestAnimationFrame(sendFace);
})();
