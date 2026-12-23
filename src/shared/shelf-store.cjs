'use strict';
// The shelf: files you put on the island to use them somewhere else. It only remembers where they are; the
// files themselves are never moved, changed or deleted. Unpinned files leave the shelf after a while.
// No Electron in here (tests/shelf.test.cjs); windows, icons and dialogs are in src/main/shelf-main.cjs.
const fs = require('node:fs');
const path = require('node:path');

const MAX_FILES = 40;
const KEEP_HOURS = [24, 168, 0]; // a day (default), a week, until you remove them
const HOUR = 3600000;

function createShelf({ read = () => null, write = () => {}, now = Date.now, ignoreCase = process.platform === 'win32' } = {}) {
  const key = p => (ignoreCase ? path.normalize(p).toLowerCase() : path.normalize(p));
  const valid = p => typeof p === 'string' && p.length < 4096 && !p.includes('\0') && path.isAbsolute(p);
  const saved = read();
  let items = [], keepHours = KEEP_HOURS[0], keepSince = now();
  if (Array.isArray(saved)) items = saved.filter(valid).map(p => ({ path: p, at: now(), pinned: true })); // up to 1.x: a plain list of paths that never left by themselves
  else if (saved && typeof saved === 'object') {
    items = (Array.isArray(saved.items) ? saved.items : []).filter(i => valid(i?.path)).map(i => ({ path: i.path, at: Number(i.at) || now(), pinned: Boolean(i.pinned) }));
    if (KEEP_HOURS.includes(saved.keepHours)) keepHours = saved.keepHours;
    if (Number(saved.keepSince) > 0) keepSince = Number(saved.keepSince);
  }
  let removed = null; // what "Undo" brings back: [{ item, index }]

  const find = p => (valid(p) ? items.find(i => key(i.path) === key(p)) : undefined);
  const chosen = paths => new Set((Array.isArray(paths) ? paths : [paths]).filter(valid).map(key));
  const save = () => write({ keepHours, keepSince, items });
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

/** Copies files and folders into a folder. Never overwrites: a taken name gets a number. Returns the new paths. */
async function copyInto(dir, paths) {
  const made = [];
  for (const from of paths) {
    const target = freeName(dir, path.basename(from));
    await fs.promises.cp(from, target, { recursive: true, force: false, errorOnExist: true });
    made.push(target);
  }
  return made;
}

module.exports = { createShelf, copyInto, freeName, MAX_FILES, KEEP_HOURS };
