'use strict';
// The Settings window: its list of options (src/ui/settings/options.js), its files and its texts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const O = require('../src/ui/settings/options.js');
const { normalizeAccelerator } = require('../src/shared/slash-commands.cjs');

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const LANGS = { en: JSON.parse(read('src/locales/en.json')), tr: JSON.parse(read('src/locales/tr.json')) };
const text = (lang, key) => key.split('.').reduce((o, k) => o?.[k], LANGS[lang]);
const html = read('settings-app.html');

test('every option stands on one page, once, and only takes values it knows', () => {
  assert.equal(new Set(O.ALL.map(o => o.key)).size, O.ALL.length);
  for (const o of O.ALL.filter(o => o.type === 'choice' && o.values && o.store !== 'window')) {
    for (const v of o.values) assert.equal(O.check(o.key, v), v);
    assert.equal(O.check(o.key, 'nonsense'), undefined);
    assert.equal(O.check(o.key, String(o.values[0]) + '0'), undefined);
  }
  for (const o of O.ALL.filter(o => o.type === 'toggle')) assert.deepEqual([O.check(o.key, false), O.check(o.key, 'false'), O.check(o.key, 1)], [false, undefined, undefined]);
  for (const o of O.ALL.filter(o => o.needs)) assert.notEqual(O.check(...o.needs), undefined, `${o.key} waits for something that exists`);
  assert.deepEqual([O.check('lightBusy', '#AB12CD'), O.check('lightBusy', '#ab1'), O.check('lightBusy', 'red')], ['#ab12cd', undefined, undefined]);
  assert.deepEqual([-1, 0, 15, 16, -2, 1.5, '1'].map(v => O.check('displayIndex', v)), [-1, 0, 15, undefined, undefined, undefined, undefined]);
  assert.deepEqual([O.check('city', '  Eskişehir '), O.check('city', ''), O.check('city', 'x'.repeat(81))], ['Eskişehir', '', undefined]);
  assert.deepEqual(['', 'https://a.b/c.ics', 'webcal://a.b/c', 'file:///c:/x', 'javascript:alert(1)', 'https://a b'].map(v => O.check('calendarUrl', v)), ['', 'https://a.b/c.ics', 'webcal://a.b/c', undefined, undefined, undefined]);
  assert.equal(O.check('theme', 'dark'), undefined, 'the look of the window is not the business of the island');
  assert.equal(O.check('__proto__', {}), undefined);
});

test('status lights: presets and swatches are colours the options accept, and the first one is the default', () => {
  for (const list of Object.values(O.LIGHTS)) { assert.equal(list.length, 3); list.forEach((c, i) => assert.equal(O.check(['lightBusy', 'lightDone', 'lightError'][i], c), c)); }
  for (const [key, list] of Object.entries(O.SWATCHES)) { list.forEach(c => assert.equal(O.check(key, c), c)); assert.equal(new Set(list).size, list.length); }
  assert.deepEqual(Object.values(O.SWATCHES).map(list => list[0]), O.LIGHTS.classic);
});

test('a pressed key combination becomes a shortcut the island accepts', () => {
  const press = (key, code, mods = '') => O.accelerator({ key, code, ctrlKey: mods.includes('c'), altKey: mods.includes('a'), shiftKey: mods.includes('s'), metaKey: mods.includes('m') });
  assert.equal(press('k', 'KeyK', 'ca'), 'CommandOrControl+Alt+K');
  assert.equal(press('!', 'Digit1', 'cs'), 'CommandOrControl+Shift+1', 'by position, not by what Shift types');
  assert.equal(press('ß', 'KeyS', 'ma'), 'CommandOrControl+Alt+S');
  assert.equal(press(' ', 'Space', 'ca'), 'CommandOrControl+Alt+Space');
  assert.equal(press('ArrowUp', 'ArrowUp', 'a'), 'Alt+Up');
  for (const [key, code, mods] of [['Control', 'ControlLeft', 'c'], ['k', 'KeyK', ''], ['K', 'KeyK', 's'], ['F13', 'F13', 'c'], ['Dead', 'Quote', 'c']]) assert.equal(press(key, code, mods), '', `${mods}+${key} is not one`);
  for (const [key, code] of [['k', 'KeyK'], ['7', 'Digit7'], [' ', 'Space'], ['ArrowLeft', 'ArrowLeft'], ['F5', 'F5'], ['F12', 'F12'], ['Home', 'Home'], ['PageDown', 'PageDown'], ['Tab', 'Tab'], ['Insert', 'Insert']]) {
    const keys = press(key, code, 'ca'); assert.ok(keys && normalizeAccelerator(keys), `${key}: ${keys}`);
  }
  assert.deepEqual(O.keycaps('CommandOrControl+Alt+Up'), ['Ctrl', 'Alt', '↑']);
  assert.deepEqual(O.keycaps('CommandOrControl+Shift+K', true), ['⌘', '⇧', 'K']);
  assert.deepEqual(O.keycaps(''), []);
});

test('the window loads its own files only, and every one of them', () => {
  assert.ok(!/<script\b(?![^>]*\bsrc=)/i.test(html), 'no scripts in the page itself');
  assert.match(html, /script-src 'self'"/);
  const files = [...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map(m => m[1]);
  for (const f of files) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  for (const f of files.filter(f => f.endsWith('.js'))) new vm.Script(read(f), { filename: f });
  for (const f of fs.readdirSync(path.join(ROOT, 'src/ui/settings/pages'))) assert.ok(files.includes(`src/ui/settings/pages/${f}`), `${f} is loaded`);
  assert.equal(files.at(-1), 'src/ui/settings/start.js', 'opens the window when every page is there');
});

test('every option, value, shortcut and test has its text in both languages', () => {
  const keys = [];
  for (const [page, groups] of Object.entries(O.PAGES)) { keys.push(`settings.${page}`, `settings.sub.${page}`); for (const g of groups) if (g.id !== 'tests') keys.push(`options.groups.${g.id}.title`); }
  for (const o of O.ALL) {
    keys.push(`options.items.${o.key}.title`, `options.items.${o.key}.sub`);
    if (o.values) keys.push(...o.values.map(v => `options.values.${o.key}.${v}`));
    if (o.type === 'text') keys.push(`options.items.${o.key}.placeholder`);
  }
  keys.push(...Object.values(O.SHORTCUTS).flat().map(id => `options.shortcuts.names.${id}`), ...O.TESTS.map(id => `options.tests.names.${id}`), ...Object.keys(O.LIGHTS).map(id => `options.lights.${id}`));
  for (const lang of Object.keys(LANGS)) for (const key of keys) assert.equal(typeof text(lang, key), 'string', `${lang}: ${key}`);
});

test('every text the window asks for exists', () => {
  const uses = new Map([...html.matchAll(/data-t="([^"]+)"/g)].map(m => [`settings.${m[1]}`, 'settings-app.html']));
  const add = (f, prefix, re) => { for (const m of read(f).matchAll(re)) uses.set(prefix + m[2], f); };
  for (const name of ['app.js', ...fs.readdirSync(path.join(ROOT, 'src/ui/settings/pages')).map(f => `pages/${f}`)]) {
    const f = `src/ui/settings/${name}`;
    add(f, 'settings.', /(?<![\w$.])(?:W\.)?t\((['"`])([\w.]+)\1/g);
    add(f, '', /(?<![\w$.])(?:W\.)?gt\((['"`])([\w.]+)\1/g);
    add(f, 'options.', /(?<![\w$.])o\((['"`])([\w.]+)\1/g);
  }
  assert.ok(uses.size > 100, `${uses.size} texts found`);
  const missing = [...uses].flatMap(([key, f]) => Object.keys(LANGS).filter(l => !text(l, key.replace(/\.$/, ''))).map(l => `${l}: ${key} (${f})`));
  assert.deepEqual(missing, []);
});
