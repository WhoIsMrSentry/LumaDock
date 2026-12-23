'use strict';
// Isolated always-on-top desktop Sticky Notes backed by sticky-notes.json.
const crypto = require('node:crypto');
const path = require('node:path');

// (the levels below the taskbar lose their place on Windows: desk-main.cjs)
const LEVEL = process.platform === 'win32' ? 'pop-up-menu' : 'floating';

const COLORS = {
  mint: { bg: '#162019', border: 'rgba(198,233,148,.42)', accent: '#c6e994' },
  amber: { bg: '#211c12', border: 'rgba(255,179,92,.45)', accent: '#ffb35c' },
  blue: { bg: '#131b24', border: 'rgba(122,184,255,.45)', accent: '#7ab8ff' },
  rose: { bg: '#23161b', border: 'rgba(255,138,162,.45)', accent: '#ff8aa2' }
};

function setupStickyNotes(electron, deps) {
  const { app, BrowserWindow, ipcMain, screen } = electron;
  const { handle, readJson, writeJson, onAppQuit } = deps;

  const PRELOAD = path.join(__dirname, 'overlay-preload.js');
  const HTML = path.join(__dirname, '..', 'ui', 'sticky-note.html');
  const MAX_NOTES = 8;

  let saved = readJson('sticky-notes.json', []);
  if (!Array.isArray(saved)) saved = [];
  const openWins = new Map(); // id -> BrowserWindow

  const persist = () => writeJson('sticky-notes.json', saved.slice(0, MAX_NOTES));

  function openNoteWindow(note) {
    const existing = openWins.get(note.id);
    if (existing && !existing.isDestroyed()) {
      existing.show();
      existing.focus();
      return existing;
    }
    const primary = screen.getPrimaryDisplay().workArea;
    const x = Number.isFinite(note.x) ? note.x : Math.round(primary.x + primary.width - 280 - openWins.size * 24);
    const y = Number.isFinite(note.y) ? note.y : Math.round(primary.y + 84 + openWins.size * 28);
    const win = new BrowserWindow({
      x,
      y,
      width: Math.max(210, Math.min(480, Number(note.width) || 256)),
      height: Math.max(160, Math.min(480, Number(note.height) || 220)),
      minWidth: 200,
      minHeight: 150,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: note.pinned !== false,
      skipTaskbar: true,
      resizable: true,
      hasShadow: true,
      webPreferences: {
        preload: PRELOAD,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    if (note.pinned !== false) {
      try { win.setAlwaysOnTop(true, LEVEL); } catch {}
    }
    win.loadFile(HTML);
    win.webContents.once('did-finish-load', () => {
      if (!win.isDestroyed()) win.webContents.send('sticky:init', { note, colors: COLORS });
    });
    const saveBounds = () => {
      if (win.isDestroyed()) return;
      const b = win.getBounds();
      const target = saved.find(n => n.id === note.id);
      if (target) {
        target.x = b.x; target.y = b.y; target.width = b.width; target.height = b.height;
        persist();
      }
    };
    win.on('moved', saveBounds);
    win.on('resized', saveBounds);
    win.on('closed', () => { openWins.delete(note.id); });
    openWins.set(note.id, win);
    return win;
  }

  function createStickyNote(initial = {}) {
    if (saved.length >= MAX_NOTES) {
      const oldest = saved[saved.length - 1];
      openNoteWindow(oldest);
      return oldest;
    }
    const note = {
      id: 'st-' + crypto.randomBytes(4).toString('hex'),
      text: String(initial.text || '').slice(0, 6000),
      color: COLORS[initial.color] ? initial.color : 'mint',
      opacity: 0.96,
      pinned: true,
      open: true,
      updatedAt: Date.now()
    };
    saved.unshift(note);
    persist();
    openNoteWindow(note);
    return note;
  }

  const fromSticky = (event, id) => {
    const win = openWins.get(String(id || ''));
    return Boolean(win && !win.isDestroyed() && event?.sender?.id === win.webContents.id);
  };

  ipcMain.handle('sticky:update', async (event, payload) => {
    const id = String(payload?.id || '');
    if (!fromSticky(event, id)) return { ok: false };
    const note = saved.find(n => n.id === id);
    if (!note) return { ok: false };
    if (typeof payload.text === 'string') note.text = payload.text.slice(0, 6000);
    if (payload.color && COLORS[payload.color]) note.color = payload.color;
    if (payload.opacity !== undefined) note.opacity = Math.max(0.45, Math.min(1, Number(payload.opacity) || 1));
    if (payload.pinned !== undefined) {
      note.pinned = Boolean(payload.pinned);
      const win = openWins.get(id);
      if (win && !win.isDestroyed()) {
        try { win.setAlwaysOnTop(note.pinned, note.pinned ? LEVEL : 'normal'); } catch {}
      }
    }
    if (payload.opacity !== undefined) {
      const win = openWins.get(id);
      if (win && !win.isDestroyed()) {
        try { win.setOpacity(note.opacity); } catch {}
      }
    }
    note.updatedAt = Date.now();
    persist();
    return { ok: true, note };
  });

  ipcMain.handle('sticky:action', async (event, payload) => {
    const id = String(payload?.id || '');
    if (!fromSticky(event, id)) return { ok: false };
    const win = openWins.get(id);
    if (payload.action === 'close') {
      const note = saved.find(n => n.id === id);
      if (note) { note.open = false; persist(); }
      if (win && !win.isDestroyed()) win.close();
      return { ok: true };
    }
    if (payload.action === 'delete') {
      saved = saved.filter(n => n.id !== id);
      persist();
      if (win && !win.isDestroyed()) win.close();
      return { ok: true };
    }
    if (payload.action === 'new') {
      createStickyNote({});
      return { ok: true };
    }
    return { ok: false };
  });

  handle('extras:sticky-create', async payload => ({ note: createStickyNote(payload || {}), notes: saved }));
  handle('extras:sticky-list', async () => ({ notes: saved }));
  handle('extras:sticky-open', async payload => {
    const note = saved.find(n => n.id === payload?.id);
    if (!note) throw new Error('Sticky note not found.');
    note.open = true;
    persist();
    openNoteWindow(note);
    return { notes: saved };
  });
  handle('extras:sticky-delete', async payload => {
    const id = String(payload?.id || '');
    const win = openWins.get(id);
    if (win && !win.isDestroyed()) try { win.close(); } catch {}
    saved = saved.filter(n => n.id !== id);
    persist();
    return { notes: saved };
  });

  app.lumadockCreateStickyNote = createStickyNote;
  app.whenReady().then(() => {
    for (const n of saved) {
      if (n.open !== false && n.text?.trim()) openNoteWindow(n);
    }
  });
  onAppQuit?.(() => {
    for (const win of openWins.values()) {
      if (win && !win.isDestroyed()) try { win.close(); } catch {}
    }
    openWins.clear();
  });

  return { createStickyNote, list: () => saved };
}

module.exports = { setupStickyNotes, COLORS };
