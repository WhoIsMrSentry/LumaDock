'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createShelf, copyInto, freeName, MAX_FILES } = require('../src/shared/shelf-store.cjs');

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

test('copying to a folder never overwrites what is there', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-shelf-')), from = path.join(dir, 'from'), to = path.join(dir, 'to');
  try {
    fs.mkdirSync(path.join(from, 'folder'), { recursive: true }); fs.mkdirSync(to);
    fs.writeFileSync(path.join(from, 'a.txt'), 'new'); fs.writeFileSync(path.join(from, 'folder', 'in.txt'), 'in'); fs.writeFileSync(path.join(to, 'a.txt'), 'mine');
    const made = await copyInto(to, [path.join(from, 'a.txt'), path.join(from, 'folder'), path.join(from, 'a.txt')]);
    assert.deepEqual(made.map(p => path.basename(p)), ['a (2).txt', 'folder', 'a (3).txt']);
    assert.equal(fs.readFileSync(path.join(to, 'a.txt'), 'utf8'), 'mine');
    assert.equal(fs.readFileSync(path.join(to, 'folder', 'in.txt'), 'utf8'), 'in');
    assert.equal(fs.readFileSync(path.join(from, 'a.txt'), 'utf8'), 'new');
    await assert.rejects(copyInto(path.join(from, 'folder'), [path.join(from, 'folder')]), 'a folder does not go into itself');
    assert.equal(path.basename(freeName(to, 'new.txt')), 'new.txt');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
