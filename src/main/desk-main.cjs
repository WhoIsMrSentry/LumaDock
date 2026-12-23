// The character living on the desktop: one see-through strip over the bottom of a screen, standing on the taskbar
// (desk.html, src/ui/desk/). It never takes the keyboard, and your clicks go through it everywhere except on the
// character, its bubble and its menu. How it gets there and back is in buddy-main.cjs; the island (desk-ui.js) says
// how it looks and what is going on. While a game or film fills the screen it is away.
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('node:path'), fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..', '..'), HIGH = 440;
const FEET = 36 / 84, GROUND = 0.045; // of its size: from its middle to its feet, and from its feet to the taskbar (figure.js)
// Never one of the levels below the taskbar ('floating' and others) on Windows: Electron then puts the window right behind the
// taskbar, and whenever that is not on top itself (something covered the screen a moment ago) the character ends up behind every window.
const LEVEL = process.platform === 'darwin' ? 'floating' : 'screen-saver';
const TELLS = { species: 1, colors: 1, accessories: 1, seasonal: 1 }; // of its look

module.exports = ({ toIsland, fromIsland, onGrab, onDrop, onLost }) => {
  let win = null, ready = null, state = null, on = false, fullscreen = false, held = false;
  let displayId = 0, lastX = 0, rects = [], timer = null, over = null, sentCursor = '', waiting = [];

  const file = () => path.join(app.getPath('userData'), 'desk.json');
  const remembered = () => { try { const p = JSON.parse(fs.readFileSync(file(), 'utf8')); return { display: Number(p.display) || 0, at: Math.min(1, Math.max(0, Number(p.at))) }; } catch { return null; } };
  const remember = () => { if (!on) return; try { fs.writeFileSync(file(), JSON.stringify({ display: displayId, at: Math.round((lastX / Math.max(1, area().width)) * 1000) / 1000 })); } catch {} };
  const display = () => screen.getAllDisplays().find(d => d.id === displayId) || screen.getPrimaryDisplay();
  const area = () => { const a = display().workArea, height = Math.min(HIGH, a.height); return { x: a.x, y: a.y + a.height - height, width: a.width, height }; };
  const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
  const fromDesk = e => win && !win.isDestroyed() && e.sender === win.webContents;

  function prepare() { // it takes a moment to load, so this starts as soon as you pick it up
    if (win && !win.isDestroyed()) return ready;
    win = new BrowserWindow({
      ...area(), frame: false, transparent: true, backgroundColor: '#00000000', resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false, focusable: false,
      ...(process.platform === 'darwin' ? { type: 'panel', roundedCorners: false } : {}),
      icon: path.join(ROOT, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon-512.png'),
      webPreferences: { preload: path.join(ROOT, 'buddy-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    // No backgroundThrottling: false here. With it, the inner window that takes the mouse stays hidden once this one has been
    // hidden and shown again, and Windows throws away every click on a window that cannot be active (tests/ui/desk.ui.cjs).
    win.setAlwaysOnTop(true, LEVEL);
    win.setVisibleOnAllWorkspaces(true);
    if (process.platform === 'win32') win.setOpacity(0.998); // or windows below it stop drawing (see buddy-main.cjs)
    win.setIgnoreMouseEvents(true);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    ready = new Promise(resolve => { win.once('closed', resolve); waiting.push(resolve); });
    win.on('closed', () => { win = null; clearInterval(timer); timer = null; over = null; if (on && !app.isQuitting) { on = false; onLost?.(); } });
    win.webContents.on('render-process-gone', () => { if (!win.isDestroyed()) win.destroy(); });
    win.loadFile(path.join(ROOT, 'desk.html'));
    return ready;
  }

  /** The strip lets the mouse in only where the character is. (Asking for the cursor works on every system; forwarded mouse events do not.) */
  function watch() {
    clearInterval(timer); over = null; sentCursor = '';
    let turn = 0;
    timer = setInterval(() => {
      if (!win || win.isDestroyed()) return;
      if (++turn % 25 === 0) stayInFront();
      if (!win.isVisible()) return;
      const c = screen.getCursorScreenPoint(), b = win.getBounds(), p = { x: c.x - b.x, y: c.y - b.y };
      const now = held || rects.some(r => p.x >= r.x - 6 && p.x <= r.x + r.w + 6 && p.y >= r.y - 6 && p.y <= r.y + r.h + 6);
      if (now !== over) { over = now; win.setIgnoreMouseEvents(!now); }
      const key = `${p.x >> 2},${p.y >> 2}`; if (key !== sentCursor) { sentCursor = key; send('desk:cursor', p); }
    }, 40);
  }
  /** Something took it off the top, or hid it: once a second it comes back, so it is never lost behind your windows. */
  function stayInFront() {
    if (!on || fullscreen) return;
    if (!win.isAlwaysOnTop()) { win.setAlwaysOnTop(true, LEVEL); win.moveTop(); }
    if (!win.isVisible()) win.showInactive();
  }
  const visible = () => { if (!win || win.isDestroyed()) return; if (on && !fullscreen) { win.setBounds(area()); win.setAlwaysOnTop(true, LEVEL); win.showInactive(); watch(); } else { win.hide(); clearInterval(timer); } };

  /** Stand at this point of the screen (DIP), or where it stood last time. Resolves when it is on the screen. */
  async function show({ point = null, speed = 0, hello = false } = {}) {
    const before = point ? null : remembered();
    if (point) displayId = screen.getDisplayNearestPoint(point).id; else if (before?.display) displayId = before.display;
    await prepare(); if (!win || win.isDestroyed()) return;
    on = true; held = false; const a = area(); lastX = point ? point.x - a.x : a.width * (before && Number.isFinite(before.at) ? before.at : 0.72);
    if (state) send('desk:state', state);
    visible();
    await new Promise(resolve => { let done = false; const end = () => { if (!done) { done = true; resolve(); } }; shownDone = end; setTimeout(end, 1500); send('desk:show', { x: lastX, speed, hello }); });
    remember();
  }
  let shownDone = null;
  function hide() { remember(); on = false; held = false; rects = []; send('desk:hide'); setTimeout(() => { if (!on && win && !win.isDestroyed()) { win.hide(); clearInterval(timer); } }, 60); }
  /** Picked up: nothing to see here any more, but the window stays (it still has the mouse button). */
  function lift() { remember(); on = false; rects = []; send('desk:hide'); }

  const set = next => { state = next; if (win && !win.isDestroyed()) send('desk:state', state); };
  /** Only what the pages know how to use. */
  function clean(s) {
    if (!s || typeof s !== 'object') return null;
    const text = (v, n) => String(v ?? '').slice(0, n), look = Object.fromEntries(Object.entries(s.look || {}).filter(([k]) => TELLS[k]));
    return {
      look, size: Math.min(220, Math.max(64, Number(s.size) || 128)), lang: s.lang === 'tr' ? 'tr' : 'en', roam: Boolean(s.roam), sleeping: Boolean(s.sleeping), music: Boolean(s.music), busy: Boolean(s.busy),
      face: s.face?.key ? { key: text(s.face.key, 60), fx: { ...(s.face.fx?.play ? { play: text(s.face.fx.play, 40) } : {}), ...(s.face.fx?.mood ? { mood: text(s.face.fx.mood, 40) } : {}), ...(s.face.fx?.gesture ? { gesture: text(s.face.fx.gesture, 40) } : {}) } } : null,
      status: s.status?.color ? { color: text(s.status.color, 20), blink: Boolean(s.status.blink) } : null,
      say: s.say?.text ? { id: text(s.say.id, 80), text: text(s.say.text, 90), tone: text(s.say.tone, 8) } : null
    };
  }

  ipcMain.on('desk:ready', e => { if (!fromDesk(e)) return; if (state) send('desk:state', state); for (const done of waiting.splice(0)) done(); });
  ipcMain.on('desk:shown', e => { if (fromDesk(e)) shownDone?.(); });
  ipcMain.on('desk:rects', (e, list, x) => {
    if (!fromDesk(e) || !Array.isArray(list)) return;
    rects = list.slice(0, 4).map(r => ({ x: Number(r?.x) || 0, y: Number(r?.y) || 0, w: Number(r?.w) || 0, h: Number(r?.h) || 0 })); if (on && Number(x)) lastX = Number(x);
  });
  ipcMain.on('desk:hold', (e, yes) => { if (fromDesk(e)) held = Boolean(yes); });
  ipcMain.on('desk:grab', (e, at) => { if (!fromDesk(e) || !on) return; const b = win.getBounds(); onGrab({ x: b.x + (Number(at?.x) || 0), y: b.y + (Number(at?.y) || 0) }); });
  ipcMain.on('desk:drop', e => { if (fromDesk(e)) onDrop(); });
  ipcMain.on('desk:touch', (e, how) => { if (fromDesk(e)) toIsland('desk:touch', String(how)); });
  ipcMain.on('desk:menu', (e, id) => { if (fromDesk(e)) toIsland('desk:menu', String(id)); });
  app.on('lumadock-fullscreen', active => { fullscreen = Boolean(active); if (on) visible(); });
  app.on('before-quit', remember);
  app.whenReady().then(() => { for (const what of ['display-metrics-changed', 'display-removed', 'display-added']) screen.on(what, () => { if (on) visible(); }); });

  return {
    prepare, show, hide, lift, clean, set, get on() { return on; }, get state() { return state; }, get window() { return win; },
    /** It has a window to stand in. */
    get there() { return on && Boolean(win) && !win.isDestroyed(); },
    /** The middle of the character on the screen (DIP). */
    spot() { const a = area(); return { x: a.x + lastX, y: a.y + a.height - (state?.size || 128) * (FEET + GROUND) }; },
    /** Where its feet will be when it is let go at this point. */
    floorAt(point) { const a = screen.getDisplayNearestPoint(point).workArea, room = (state?.size || 128) * 0.62; return { x: Math.min(a.x + a.width - room, Math.max(a.x + room, point.x)), y: a.y + a.height - (state?.size || 128) * GROUND }; }
  };
};
