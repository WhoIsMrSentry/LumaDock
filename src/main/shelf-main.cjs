'use strict';
// The shelf in the main process: icons and previews, open, show in folder, copy or move to a folder, drag out.
// Every action takes only files that are on the shelf (src/shared/shelf-store.cjs), never any other path.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createShelf, putInto, putBack } = require('../shared/shelf-store.cjs');

const BLANK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const within = (ms, promise, fallback) => Promise.race([promise, new Promise(resolve => { const timer = setTimeout(() => resolve(fallback), ms); timer.unref?.(); })]).catch(() => fallback);

function setupShelf(electron, { handle, send, trusted, readJson, writeJson }) {
  const { app, ipcMain, shell, nativeImage, dialog, clipboard } = electron;
  const i18n = require('../shared/i18n.cjs');
  // shelf.json since 2.0. tray.json (up to 1.x) is read once and left as it is, so an older version still works.
  const shelf = createShelf({ read: () => readJson('shelf.json', null) || readJson('tray.json', []), write: data => writeJson('shelf.json', data) });
  shelf.expire();

  // Windows 11 (24H2 and later) opens a box of its own at the top of the screen when you drag files: Drag Tray, now called
  // Drop Tray. It can lie over the island, so the shelf says once where to turn it off. Only you change that setting.
  const dropTray = process.platform === 'win32' && Number(os.release().split('.')[2]) >= 26100;
  const folderName = p => path.basename(p) || p;

  // ---- what the page shows ----
  const looks = new Map(); // path|time → { icon, preview }
  async function look(p, stat) {
    const id = `${p}|${stat.mtimeMs}`, known = looks.get(id);
    if (known) return known;
    const icon = stat.isDirectory() ? null : await within(1500, app.getFileIcon(p, { size: 'normal' }), null); // (a folder would get a drive's icon)
    // Pictures, videos, PDFs… have a real preview in the system (Windows, macOS); everything else shows its icon.
    let preview = process.platform !== 'linux' ? await within(1500, nativeImage.createThumbnailFromPath(p, { width: 192, height: 128 }), null) : null;
    if (!preview && process.platform === 'linux' && /\.(png|jpe?g)$/i.test(p) && stat.size < 12e6) { const img = nativeImage.createFromPath(p); if (!img.isEmpty()) preview = img.resize({ width: 192 }); }
    const made = { image: icon || preview, icon: icon?.toDataURL() || '', preview: preview && !preview.isEmpty() ? preview.toDataURL() : '' };
    looks.set(id, made); while (looks.size > 120) looks.delete(looks.keys().next().value);
    return made;
  }
  async function view(more = {}) {
    const files = await Promise.all(shelf.list().map(async item => {
      const stat = await within(1500, fs.promises.stat(item.path), null); // a drive that is gone must not hold everything up
      const seen = stat ? await look(item.path, stat) : null;
      return {
        path: item.path, name: path.basename(item.path) || item.path, pinned: item.pinned, at: item.at, leavesAt: item.leavesAt,
        missing: !stat, folder: Boolean(stat?.isDirectory()), size: stat?.isFile() ? stat.size : 0, icon: seen?.icon || '', preview: seen?.preview || ''
      };
    }));
    const folders = await Promise.all(shelf.folders().map(async p => ({ path: p, name: folderName(p), missing: !(await within(1500, fs.promises.stat(p), null))?.isDirectory() })));
    return { files, folders, moving: shelf.moving(), keepHours: shelf.keepHours(), canUndo: shelf.canUndo(), tip: dropTray && !shelf.seen('dropTray') ? 'dropTray' : '', ...more };
  }
  const changed = () => view().then(v => send('extras:tray', v)).catch(() => {});
  const add = paths => { const added = shelf.add(paths); if (added.length) changed(); return added; };

  /** Only what is on the shelf and still there. Throws when nothing is left. */
  function mine(paths) {
    const list = (Array.isArray(paths) ? paths : [paths]).filter(p => shelf.has(p)).slice(0, 40);
    if (!list.length) throw new Error(i18n.t('extras.fileNotInTray'));
    const there = list.filter(p => fs.existsSync(p));
    if (!there.length) throw new Error(i18n.t('shelfPage.missing'));
    return there;
  }
  const existing = paths => (Array.isArray(paths) ? paths : []).slice(0, 40).filter(p => typeof p === 'string' && path.isAbsolute(p) && fs.existsSync(p));

  handle('extras:tray-get', async () => { shelf.expire(); return view(); });
  handle('extras:tray-add', async payload => view({ added: shelf.add(existing(payload?.paths)) }));
  handle('extras:tray-pick-files', async () => {
    const pick = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'] });
    if (pick.canceled || !pick.filePaths?.length) return view({ cancelled: true });
    return view({ added: shelf.add(existing(pick.filePaths)) });
  });
  handle('extras:tray-remove', async payload => { const count = shelf.remove(payload?.paths); return view({ removed: count }); });
  handle('extras:tray-undo', async () => { shelf.undo(); return view(); });
  handle('extras:tray-pin', async payload => { shelf.pin(payload?.paths, payload?.on); return view(); });
  handle('extras:tray-keep', async payload => { shelf.setKeep(payload?.hours); return view(); });
  handle('extras:tray-open', async payload => {
    const [p] = mine(payload?.path), problem = await shell.openPath(p);
    if (problem) throw new Error(problem);
    return {};
  });
  handle('extras:tray-reveal', async payload => { shell.showItemInFolder(mine(payload?.path)[0]); return {}; });
  handle('extras:tray-copy-path', async payload => { clipboard.writeText(mine(payload?.paths).join('\n')); return {}; });
  let lastMove = [];
  const trash = p => shell.trashItem(p);
  /** Into one of your folders, or one you choose now. passing: dropped straight onto a folder, so it does not stay on the shelf. */
  handle('extras:tray-put', async payload => {
    const paths = mine(payload?.paths); let dir = payload?.folder;
    if (dir) { if (!shelf.hasFolder(dir)) throw new Error(i18n.t('common.accessDenied')); if (!fs.existsSync(dir)) throw new Error(i18n.t('shelfPage.folderGone')); }
    else {
      const pick = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
      if (pick.canceled || !pick.filePaths?.[0]) return view({ cancelled: true });
      dir = pick.filePaths[0];
    }
    const move = typeof payload.move === 'boolean' ? payload.move : shelf.moving();
    // Big files take a while: the small island says so.
    const sizes = await Promise.all(paths.map(p => fs.promises.stat(p).then(s => (s.isFile() ? s.size : NaN), () => NaN)));
    const busy = setTimeout(() => send('extras:tray-busy', { count: paths.length, bytes: sizes.reduce((a, b) => a + b, 0) || 0, folder: folderName(dir), move }), 700);
    const { done, failed } = await putInto(dir, paths, { move, trash }).finally(() => { clearTimeout(busy); send('extras:tray-busy', null); });
    if (!done.length) throw new Error(i18n.t('shelfPage.putFailed', { names: failed.join(', ') }));
    shelf.useFolder(dir);
    if (move) { for (const d of done) if (!d.kept) shelf.moved(d.from, d.to); lastMove = done.filter(d => !d.kept && d.from !== d.to); }
    if (payload.passing) shelf.remove(done.map(d => (move && !d.kept ? d.to : d.from)));
    return view({ put: { count: done.length, failed, folder: folderName(dir), move, kept: done.some(d => d.kept), canUndo: move && lastMove.length > 0 } });
  });
  handle('extras:tray-put-undo', async () => {
    const back = await putBack(lastMove, { trash }); lastMove = [];
    for (const d of back) shelf.moved(d.to, d.from);
    return view({ back: back.length });
  });
  handle('extras:tray-folder-forget', async payload => { shelf.forgetFolder(payload?.folder); return view(); });
  handle('extras:tray-moving', async payload => { shelf.setMoving(payload?.on); return view(); });
  handle('extras:tray-tip', async payload => { shelf.see('dropTray'); if (payload?.open) await shell.openExternal('ms-settings:multitasking'); return view(); });
  // Drag out, one file or several. On Windows startDrag returns when you let go.
  ipcMain.on('extras:tray-drag', async (event, wanted) => {
    if (!trusted(event)) return;
    try {
      const files = mine(wanted), stat = fs.statSync(files[0]), seen = looks.get(`${files[0]}|${stat.mtimeMs}`);
      event.sender.startDrag({ file: files[0], files, icon: seen?.image && !seen.image.isEmpty() ? seen.image : nativeImage.createFromDataURL(BLANK_PNG) });
    } catch {} finally { if (!event.sender.isDestroyed()) event.sender.send('extras:tray-drag-end'); }
  });

  // Files leave on time also while the island just sits there.
  const timer = setInterval(() => { if (shelf.expire()) changed(); }, 5 * 60000); timer.unref?.();
  return { has: shelf.has, paths: () => shelf.list().map(i => i.path), add, mine };
}

module.exports = { setupShelf };
