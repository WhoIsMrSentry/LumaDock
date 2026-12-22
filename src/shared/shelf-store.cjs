'use strict';
// The shelf: files you put on the island to use them somewhere else. It only remembers where they are; the
// files themselves stay where they are, unless you move them into a folder. Unpinned files leave the shelf after a while.
// No Electron in here (tests/shelf.test.cjs); windows, icons and dialogs are in src/main/shelf-main.cjs.
const fs = require('node:fs');
const path = require('node:path');

const MAX_FILES = 40, MAX_FOLDERS = 3;
const KEEP_HOURS = [24, 168, 0]; // a day (default), a week, until you remove them
const HOUR = 3600000;

function createShelf({ read = () => null, write = () => {}, now = Date.now, ignoreCase = process.platform === 'win32' } = {}) {
  const key = p => (ignoreCase ? path.normalize(p).toLowerCase() : path.normalize(p));
  const valid = p => typeof p === 'string' && p.length < 4096 && !p.includes('\0') && path.isAbsolute(p);
  const saved = read();
  let items = [], keepHours = KEEP_HOURS[0], keepSince = now(), folders = [], moving = false, seen = [];
  if (Array.isArray(saved)) items = saved.filter(valid).map(p => ({ path: p, at: now(), pinned: true })); // up to 1.x: a plain list of paths that never left by themselves
  else if (saved && typeof saved === 'object') {
    items = (Array.isArray(saved.items) ? saved.items : []).filter(i => valid(i?.path)).map(i => ({ path: i.path, at: Number(i.at) || now(), pinned: Boolean(i.pinned) }));
    if (KEEP_HOURS.includes(saved.keepHours)) keepHours = saved.keepHours;
    if (Number(saved.keepSince) > 0) keepSince = Number(saved.keepSince);
    folders = (Array.isArray(saved.folders) ? saved.folders : []).filter(f => valid(f?.path)).slice(0, MAX_FOLDERS).map(f => ({ path: f.path, used: Number(f.used) || 0 }));
    moving = saved.moving === true; seen = (Array.isArray(saved.seen) ? saved.seen : []).filter(s => typeof s === 'string').slice(0, 20);
  }
  let removed = null; // what "Undo" brings back: [{ item, index }]

  const find = p => (valid(p) ? items.find(i => key(i.path) === key(p)) : undefined);
  const chosen = paths => new Set((Array.isArray(paths) ? paths : [paths]).filter(valid).map(key));
  const save = () => write({ keepHours, keepSince, items, folders, moving, seen });
  const folder = p => (valid(p) ? folders.find(f => key(f.path) === key(p)) : undefined);
  /** When an unpinned file leaves; 0 = never. A new time limit starts counting when you choose it. */
  const leavesAt = i => (i.pinned || !keepHours ? 0 : Math.max(i.at, keepSince) + keepHours * HOUR);

  return {
    has: p => Boolean(find(p)),
    list: () => items.map(i => ({ ...i, leavesAt: leavesAt(i) })),
    keepHours: () => keepHours,
    canUndo: () => Boolean(removed?.length),
    /** Newest first; a file that is already there moves to the front. Returns the paths that are on the shelf now. */
    add(paths) {
      const incoming = [];
      for (const p of Array.isArray(paths) ? paths : []) if (valid(p) && !incoming.some(i => key(i.path) === key(p))) incoming.push({ path: path.normalize(p), at: now(), pinned: Boolean(find(p)?.pinned) });
      if (!incoming.length) return [];
      const names = new Set(incoming.map(i => key(i.path)));
      items = [...incoming, ...items.filter(i => !names.has(key(i.path)))];
      // Full: the oldest unpinned files make room, pinned ones stay.
      while (items.length > MAX_FILES) { const last = items.findLastIndex(i => !i.pinned); items.splice(last < 0 ? 0 : last, 1); }
      save();
      return incoming.map(i => i.path).filter(p => find(p));
    },
    remove(paths) {
      const gone = chosen(paths), was = items;
      items = items.filter(i => !gone.has(key(i.path)));
      const taken = was.map((item, index) => ({ item, index })).filter(x => gone.has(key(x.item.path)));
      if (taken.length) { removed = taken; save(); }
      return taken.length;
    },
    undo() {
      const back = removed || []; removed = null; let count = 0;
      for (const { item, index } of back) if (!find(item.path)) { items.splice(Math.min(index, items.length), 0, { ...item, at: now() }); count++; }
      if (count) save();
      return count;
    },
    pin(paths, on) {
      const which = chosen(paths);
      // Unpinned again: its time starts now, otherwise an old file would vanish at once.
      items = items.map(i => (which.has(key(i.path)) && i.pinned !== Boolean(on) ? { ...i, pinned: Boolean(on), at: on ? i.at : now() } : i));
      save();
    },
    /** A file was moved: it stays on the shelf, at its new place. */
    moved(from, to) {
      const item = find(from); if (!item || !valid(to)) return;
      items = items.filter(i => i === item || key(i.path) !== key(to)).map(i => (i === item ? { ...i, path: path.normalize(to) } : i)); save();
    },
    // ---- the folders you put files into: they keep their order, the one you have not used for longest makes room ----
    folders: () => folders.map(f => f.path),
    hasFolder: p => Boolean(folder(p)),
    useFolder(p) {
      if (!valid(p)) return;
      const known = folder(p); if (known) known.used = now(); else folders.push({ path: path.normalize(p), used: now() });
      while (folders.length > MAX_FOLDERS) { const others = folders.slice(0, -1), oldest = others.reduce((a, b) => (b.used < a.used ? b : a)); folders = folders.filter(f => f !== oldest); }
      save();
    },
    forgetFolder(p) { const known = folder(p); if (known) { folders = folders.filter(f => f !== known); save(); } },
    /** Into a folder means: move (true) or copy (false, to begin with). */
    moving: () => moving,
    setMoving(on) { moving = Boolean(on); save(); },
    /** Tips that are shown once. */
    seen: id => seen.includes(id),
    see(id) { if (!seen.includes(id)) { seen.push(id); save(); } },
    setKeep(hours) { if (!KEEP_HOURS.includes(hours) || hours === keepHours) return false; keepHours = hours; keepSince = now(); save(); return true; },
    /** Takes out what is past its time; returns how many. */
    expire() {
      const before = items.length;
      items = items.filter(i => { const end = leavesAt(i); return !end || end > now(); });
      if (items.length !== before) save();
      return before - items.length;
    }
  };
}

/** "report.pdf" → "report (2).pdf" when that name is taken. */
function freeName(dir, name, taken = p => fs.existsSync(p)) {
  const { name: stem, ext } = path.parse(name);
  for (let n = 1; n < 1000; n++) { const target = path.join(dir, n === 1 ? name : `${stem} (${n})${ext}`); if (!taken(target)) return target; }
  throw new Error('no free name');
}

const fold = p => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
const isInside = (dir, parent) => { const a = fold(dir), b = fold(parent); return a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep); };

/** target is a free name, so what a failed copy left there is ours to remove. */
async function copyOne(from, target) {
  try { await fs.promises.cp(from, target, { recursive: true, force: false, errorOnExist: true }); } catch (error) {
    if (!/EEXIST/.test(error?.code || '')) await fs.promises.rm(target, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}
/** On the same drive this only changes the name. To another drive: a copy, then the original goes to the recycle bin. */
async function moveOne(from, target, { trash, rename = fs.promises.rename } = {}) {
  try { await rename(from, target); return { from, to: target }; } catch (error) { if (error?.code !== 'EXDEV') throw error; }
  await copyOne(from, target);
  try { await trash(from); return { from, to: target }; } catch { return { from, to: target, kept: true }; } // no recycle bin there: the original stays
}

/**
 * Copies or moves files and folders into a folder. Never overwrites: a taken name gets a number.
 * One that fails does not stop the others: { done: [{ from, to, kept? }], failed: [name] }.
 */
async function putInto(dir, paths, { move = false, trash, rename } = {}) {
  const done = [], failed = [];
  for (const from of paths) {
    try {
      if (isInside(dir, from)) throw new Error('a folder cannot go into itself');
      if (move && fold(path.dirname(from)) === fold(dir)) { done.push({ from, to: from }); continue; } // it is there already
      const target = freeName(dir, path.basename(from));
      if (move) done.push(await moveOne(from, target, { trash, rename })); else { await copyOne(from, target); done.push({ from, to: target }); }
    } catch { failed.push(path.basename(from)); }
  }
  return { done, failed };
}
/** Moves them back where they were; what is in the way stays. Returns what is back. */
async function putBack(done, options = {}) {
  const back = [];
  for (const { from, to, kept } of done) if (!kept && from !== to && fs.existsSync(to) && !fs.existsSync(from) && fs.existsSync(path.dirname(from))) try { await moveOne(to, from, options); back.push({ from, to }); } catch {}
  return back;
}

module.exports = { createShelf, putInto, putBack, freeName, MAX_FILES, MAX_FOLDERS, KEEP_HOURS };
