'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createShelf, putInto, putBack, freeName, MAX_FILES, MAX_FOLDERS } = require('../src/shared/shelf-store.cjs');

const ROOT = path.parse(process.cwd()).root, at = name => path.join(ROOT, 'files', name), HOUR = 3600000;
function make(saved, opts = {}) {
  const box = { saved, now: 1e12 };
  const open = () => createShelf({ read: () => box.saved, write: v => { box.saved = JSON.parse(JSON.stringify(v)); }, now: () => box.now, ignoreCase: true, ...opts });
  return Object.assign(box, { open, shelf: open() });
}
const names = shelf => shelf.list().map(i => path.basename(i.path));

test('shelf: newest first, no doubles, only absolute paths, survives a restart', () => {
  const b = make(null);
  assert.deepEqual(b.shelf.add([at('a.txt'), at('b.txt'), at('A.TXT'), 'relative.txt', '', null, at('x') + '\0']), [at('a.txt'), at('b.txt')]);
  b.shelf.add([at('c.txt')]); b.shelf.add([at('b.txt')]);
  assert.deepEqual(names(b.shelf), ['b.txt', 'c.txt', 'a.txt']);
  assert.ok(b.shelf.has(at('B.txt')) && !b.shelf.has(at('d.txt')) && !b.shelf.has(undefined));
  assert.deepEqual(names(b.open()), ['b.txt', 'c.txt', 'a.txt']);
});

test('shelf: the list of 1.x is taken over, and those files stay as they always did', () => {
  const b = make([at('old.txt'), 5, 'nope']);
  assert.deepEqual(names(b.shelf), ['old.txt']);
  b.now += 900 * HOUR; assert.equal(b.shelf.expire(), 0);
  assert.equal(make({ items: 'broken', keepHours: 3 }).shelf.keepHours(), 24);
});

test('shelf: unpinned files leave on time, pinned ones stay, and nothing vanishes by surprise', () => {
  const b = make(null);
  b.shelf.add([at('keep.txt'), at('go.txt')]); b.shelf.pin([at('keep.txt')], true);
  b.now += 23 * HOUR; assert.equal(b.shelf.expire(), 0);
  b.now += 2 * HOUR; assert.equal(b.shelf.expire(), 1);
  assert.deepEqual(names(b.shelf), ['keep.txt']);
  b.shelf.pin([at('keep.txt')], false);
  assert.equal(b.shelf.expire(), 0, 'unpinned: its time starts now');
  b.shelf.setKeep(0); b.now += 900 * HOUR; assert.equal(b.shelf.expire(), 0, 'never');
  b.shelf.setKeep(24); assert.equal(b.shelf.expire(), 0, 'a new limit starts counting when it is chosen');
  b.now += 25 * HOUR; assert.equal(b.shelf.expire(), 1);
  assert.equal(b.shelf.setKeep(5), false);
});

test('shelf: removing can be undone, in the same places', () => {
  const b = make(null);
  b.shelf.add(['1', '2', '3', '4'].map(at));
  assert.equal(b.shelf.remove([at('2'), at('4'), at('9')]), 2);
  assert.deepEqual(names(b.shelf), ['1', '3']); assert.ok(b.shelf.canUndo());
  assert.equal(b.shelf.undo(), 2); assert.deepEqual(names(b.shelf), ['1', '2', '3', '4']);
  assert.equal(b.shelf.undo(), 0); assert.equal(b.shelf.canUndo(), false);
});

test('shelf: when it is full the oldest unpinned file makes room', () => {
  const b = make(null);
  b.shelf.add([at('pinned')]); b.shelf.pin(at('pinned'), true);
  for (let i = 0; i < MAX_FILES + 3; i++) b.shelf.add([at('f' + i)]);
  assert.equal(b.shelf.list().length, MAX_FILES);
  assert.ok(b.shelf.has(at('pinned')) && !b.shelf.has(at('f0')) && b.shelf.has(at('f' + (MAX_FILES + 2))));
});

test('shelf: a moved file keeps its place, its pin and its age', () => {
  const b = make(null); b.shelf.add([at('a.txt'), at('b.txt'), at('c.txt')]); b.shelf.pin([at('b.txt')], true);
  b.shelf.moved(at('B.txt'), at('x/b.txt')); b.shelf.moved(at('nope.txt'), at('x/nope.txt'));
  assert.deepEqual(b.shelf.list().map(i => [i.path, i.pinned]), [[at('a.txt'), false], [path.normalize(at('x/b.txt')), true], [at('c.txt'), false]]);
  b.shelf.moved(at('a.txt'), at('c.txt')); assert.deepEqual(names(b.shelf), ['c.txt', 'b.txt'], 'no doubles');
});

test('shelf: three folders in a steady order, the one not used for longest makes room; copy or move; tips once', () => {
  const b = make({ items: [], folders: [{ path: 'relative' }, { path: at('one') }, 7], moving: 'yes' });
  assert.deepEqual(b.shelf.folders(), [at('one')]); assert.equal(b.shelf.moving(), false, 'copies until you say otherwise');
  for (const f of ['two', 'three', 'one', 'ONE']) { b.now++; b.shelf.useFolder(at(f)); }
  assert.deepEqual(b.shelf.folders(), ['one', 'two', 'three'].map(at)); assert.equal(b.shelf.folders().length, MAX_FOLDERS);
  b.now++; b.shelf.useFolder(at('four')); assert.deepEqual(b.shelf.folders(), ['one', 'three', 'four'].map(at));
  assert.ok(b.shelf.hasFolder(at('Four')) && !b.shelf.hasFolder(at('two')) && !b.shelf.hasFolder(null));
  b.shelf.forgetFolder(at('three')); b.shelf.setMoving(true); b.shelf.see('tip'); b.shelf.see('tip');
  const again = b.open(); assert.deepEqual(again.folders(), ['one', 'four'].map(at)); assert.equal(again.moving(), true); assert.ok(again.seen('tip') && !again.seen('other'));
});

async function box(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-put-')), from = path.join(dir, 'from'), to = path.join(dir, 'to');
  const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
  fs.mkdirSync(from); fs.mkdirSync(to);
  try { await run({ from, to, write, read: file => fs.readFileSync(file, 'utf8'), ls: d => fs.readdirSync(d).sort() }); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('copying into a folder never overwrites, and one that fails does not stop the others', () => box(async ({ from, to, write, read, ls }) => {
  const a = write(path.join(from, 'a.txt'), 'new'), folder = path.join(from, 'folder'); write(path.join(folder, 'in.txt'), 'inside'); write(path.join(to, 'a.txt'), 'old');
  const r = await putInto(to, [a, path.join(from, 'gone.txt'), folder, a]);
  assert.deepEqual(r.failed, ['gone.txt']); assert.deepEqual(r.done.map(d => path.basename(d.to)), ['a (2).txt', 'folder', 'a (3).txt']);
  assert.equal(read(path.join(to, 'a.txt')), 'old'); assert.equal(read(path.join(to, 'a (2).txt')), 'new'); assert.equal(read(path.join(to, 'folder', 'in.txt')), 'inside'); assert.deepEqual(ls(from), ['a.txt', 'folder']);
  for (const move of [false, true]) assert.deepEqual((await putInto(path.join(folder, 'deeper'), [folder], { move })).failed, ['folder'], 'a folder does not go into itself');
  assert.equal(read(path.join(folder, 'in.txt')), 'inside');
}));

test('moving into a folder: never overwrites, can be taken back, and what is there already stays as it is', () => box(async ({ from, to, write, read, ls }) => {
  const a = write(path.join(from, 'a.txt'), 'new'), b = write(path.join(from, 'b.txt'), 'b'), there = write(path.join(to, 'a.txt'), 'old');
  const r = await putInto(to, [a, b, there], { move: true });
  assert.deepEqual(ls(from), []); assert.deepEqual(ls(to), ['a (2).txt', 'a.txt', 'b.txt']); assert.equal(read(there), 'old'); assert.equal(r.done[2].to, there);
  write(b, 'someone else'); // a new file in the old place: it is not touched
  assert.deepEqual((await putBack(r.done)).map(d => d.from), [a]); assert.equal(read(a), 'new'); assert.equal(read(b), 'someone else'); assert.deepEqual(ls(to), ['a.txt', 'b.txt']);
}));

test('moving to another drive: a copy, then the original goes to the recycle bin; without one it stays', () => box(async ({ from, to, write, read, ls }) => {
  const rename = async () => { throw Object.assign(new Error('other drive'), { code: 'EXDEV' }); }, binned = [];
  const a = write(path.join(from, 'a.txt'), 'a'), b = write(path.join(from, 'b.txt'), 'b');
  const first = await putInto(to, [a], { move: true, rename, trash: async p => { binned.push(p); fs.rmSync(p); } });
  assert.deepEqual(binned, [a]); assert.equal(read(first.done[0].to), 'a'); assert.ok(!first.done[0].kept);
  const second = await putInto(to, [b], { move: true, rename, trash: async () => { throw new Error('no recycle bin'); } });
  assert.equal(second.done[0].kept, true); assert.equal(read(b), 'b'); assert.equal(read(second.done[0].to), 'b');
  assert.deepEqual(await putBack(second.done), [], 'nothing to take back: the original never left');
  // An original that is in use cannot be renamed: it stays, and no half copy is left behind.
  const busy = await putInto(to, [b], { move: true, rename: async () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); } });
  assert.deepEqual([busy.failed, ls(to)], [['b.txt'], ['a.txt', 'b.txt']]);
}));
