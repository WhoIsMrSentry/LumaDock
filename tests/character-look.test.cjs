'use strict';
// What the character looks like (src/ui/character/look.js) and the texts the Character Studio needs for it.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'src', 'ui', 'character');
const LC = require(path.join(DIR, 'core.js'));
const look = require(path.join(DIR, 'look.js'));
const { SLOTS } = require(path.join(DIR, 'accessories.js'));
const { SPECIES_LIST, SPECIES_META, extent } = require(path.join(DIR, 'species.js'));
const en = require('../src/locales/en.json').characterStudio, tr = require('../src/locales/tr.json').characterStudio;

test('an older version keeps its look: outfit, body and eye colour become the new fields once', () => {
  const old = { name: 'Robi', body: 'rose', eye: 'gold', outfit: 'shades', speciesColor: '#123456', accessories: {} };
  const next = look.migrate(old);
  assert.equal(next.name, 'Robi');
  for (const gone of ['body', 'eye', 'outfit', 'speciesColor']) assert.ok(!(gone in next), gone);
  assert.deepEqual(next.colors.robo, { body: '#fff0f6', eye: '#ffd23f', accent: '#ffd23f' });
  assert.deepEqual(next.accessories, { face: 'sunglasses' });
  assert.deepEqual(look.migrate(next), next, 'doing it again changes nothing');
  assert.deepEqual(look.migrate({ body: '#ABCDEF', eye: 'mint', outfit: 'crown' }).accessories, { head: 'crown' });
  assert.equal(look.colours(look.migrate({ body: '#ABCDEF' }), 'robo').body, '#abcdef', 'your own HEX colour survives');
  assert.deepEqual(look.migrate({ outfit: 'auto' }), {}, 'nothing chosen: nothing worn');
  assert.equal(look.migrate({ outfit: 'crown', accessories: { head: 'cap' } }).accessories.head, 'cap', 'what you chose later wins');
  assert.equal(old.outfit, 'shades', 'the original is not touched');
});

test('only a valid look is kept', () => {
  const l = look.normalize({ species: 'dragon', charSize: 'XXL', accessories: { head: 'crown', face: 'crown', neck: 'none', tail: 'bow' }, colors: { fox: { body: 'red', eye: '#FFFFFF' }, dragon: { body: '#000000' }, robo: { body: SPECIES_META.robo.body } } });
  assert.deepEqual(l, { species: 'robo', charSize: 'M', seasonal: true, accessories: { head: 'crown' }, colors: { fox: { eye: '#ffffff' } } });
  assert.deepEqual(look.normalize(null), { species: 'robo', colors: {}, accessories: {}, charSize: 'M', seasonal: true });
  assert.deepEqual(look.normalize(l), l);
});

test('every character has its own paint, and the glow follows the eyes until you choose one', () => {
  const prefs = { species: 'cat', colors: { cat: { eye: '#112233' }, owl: { body: '#445566' } } };
  assert.equal(look.colours(prefs).eye, '#112233');
  assert.equal(look.colours(prefs).glow, '#112233');
  assert.equal(look.colours(prefs).body, SPECIES_META.cat.body);
  assert.equal(look.colours(prefs, 'owl').body, '#445566');
  assert.notEqual(look.colours(prefs, 'owl').body2, SPECIES_META.owl.body2, 'its shadow side follows');
  for (const id of SPECIES_LIST) for (const c of Object.values(look.colours({}, id))) assert.match(c, /^#[0-9a-f]{6}$/i);
  for (const p of look.PALETTES) for (const key of look.COLOR_KEYS) assert.ok(look.isHex(p[key]), `${p.id} ${key}`);
});

test('a seasonal hat only sits on a free head, on its days', () => {
  const on = (m, d, prefs = {}) => look.wearing(prefs, new Date(2026, m - 1, d)).head || '';
  assert.deepEqual([on(12, 1), on(12, 26), on(12, 27), on(12, 31), on(1, 1), on(1, 2), on(10, 23), on(10, 31)], ['santa', 'santa', '', 'party', 'party', '', '', 'witch']);
  assert.equal(on(12, 24, { accessories: { head: 'cap' } }), 'cap');
  assert.equal(on(12, 24, { seasonal: false }), '');
});

test('the room a character needs grows with what it wears', () => {
  for (const id of SPECIES_LIST) {
    const bare = extent(id, {});
    assert.ok(extent(id, { head: 'party' }).top > bare.top, id);
    assert.ok(extent(id, { back: 'wings' }).left > bare.left, id);
    for (const [slot, items] of Object.entries(SLOTS)) for (const item of items) for (const v of Object.values(extent(id, { [slot]: item }))) assert.ok(v >= 30 && v <= 80, `${id} ${slot} ${item}`);
  }
});

test('the Studio has a name for everything, in English and Turkish', () => {
  for (const [lang, t] of [['en', en], ['tr', tr]]) {
    const has = (value, what) => assert.ok(typeof value === 'string' && value, `${lang}: ${what}`);
    for (const id of SPECIES_LIST) { has(t.species[id], id); has(t.traits[id], id); }
    for (const [slot, items] of Object.entries(SLOTS)) { has(t.slots[slot], slot); for (const item of items) if (item !== 'none') has(t.items[slot][item], `${slot} ${item}`); }
    for (const p of look.PALETTES) has(t.palettes[p.id], p.id);
    for (const key of look.COLOR_KEYS) { has(t.colours[key], key); has(t.colours[key + 'Sub'], key); }
    const names = LC.TYPES.flatMap(type => LC.ORDER[type]);
    assert.equal(names.length, 110);
    for (const name of names) has(t.effects[name], name);
    assert.equal(new Set(Object.values(t.effects)).size, 110, `${lang}: no two expressions share a name`);
  }
});
