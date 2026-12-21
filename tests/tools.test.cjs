'use strict';
// The tool pages without the app: what they calculate, that every text and icon they name exists, and that
// every request they make is one the main process offers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../src/ui/pages/tool-logic.js');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const pages = fs.readdirSync(path.join(ROOT, 'src/ui/pages')).filter(f => f.endsWith('-page.js'))
  .map(f => ({ file: `src/ui/pages/${f}`, view: f.replace('-page.js', ''), code: read(`src/ui/pages/${f}`) })).filter(p => p.code.includes('ld.toolPage({'));
const locales = ['en', 'tr'].map(l => JSON.parse(read(`src/locales/${l}.json`)));
const at = (dict, key) => key.split('.').reduce((o, k) => o?.[k], dict);

test('searching finds words in any spelling, best match first', () => {
  const items = [{ name: 'Screen ruler' }, { name: 'Çeviri' }, { name: 'Rules', sub: 'screen' }, { name: 'My screen' }];
  assert.deepEqual(L.search(items, 'ceviri').map(x => x.name), ['Çeviri']);
  assert.deepEqual(L.search(items, 'ÇEVIRI').map(x => x.name), ['Çeviri']);
  assert.deepEqual(L.search(items, 'screen').map(x => x.name), ['Screen ruler', 'My screen', 'Rules']);
  assert.deepEqual(L.search(items, 'nothing'), []);
  assert.equal(L.search(items, '  ').length, 4);
});

test('money: any pair through the dollar, commas allowed, nothing made up', () => {
  const rates = { USD: 1, TRY: 40, EUR: 0.8, BTC: 0.00001 };
  assert.equal(L.convert('100', 'USD', 'TRY', rates), 4000);
  assert.equal(L.convert('1,5', 'EUR', 'TRY', rates), 75);
  assert.equal(L.convert('', 'USD', 'TRY', rates), null);
  assert.equal(L.convert('abc', 'USD', 'TRY', rates), null);
  assert.equal(L.convert('1', 'USD', 'SOL', rates), null, 'an unknown rate is no answer, not zero');
  assert.equal(L.money(4000, 'en-US'), '4,000');
  assert.equal(L.money(0.0000123456, 'en-US'), '0.00001235');
});

test('slash commands', () => {
  assert.deepEqual(L.slash('/focus 25'), { action: 'focus', minutes: 25 });
  assert.equal(L.slash('/focus 999').minutes, 180);
  assert.deepEqual(L.slash('/tr de good morning'), { action: 'translate', to: 'de', text: 'good morning' });
  assert.deepEqual(L.slash('/tr merhaba'), { action: 'translate', to: '', text: 'merhaba' });
  assert.equal(L.slash('/2fa').view, 'vault');
  assert.equal(L.slash('/docker').tab, 'docker');
  assert.equal(L.slash('/').action, 'help');
  assert.equal(L.slash('focus'), null);
  assert.equal(L.slash('/unknown'), null);
});

test('the kit tells a mistake from an answer', async () => {
  const ask = async () => ({ ok: false }), kit = (mode, a, b) => L.kit(mode, a, b, ask, Date.UTC(2026, 0, 1));
  assert.equal((await kit('json', '{"a":1}')).text, '{\n  "a": 1\n}');
  assert.equal((await kit('json', '{a:1}')).bad, 'json');
  const there = (await kit('b64e', 'Günaydın')).text;
  assert.equal((await kit('b64d', there)).text, 'Günaydın');
  assert.equal((await kit('b64d', '***')).bad, 'b64d');
  assert.match((await kit('uuid')).text, /^[0-9a-f-]{36}$/);
  assert.equal((await kit('sha256', 'abc')).text, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal((await kit('jwt', 'not.a.token')).bad, 'jwt');
  assert.deepEqual(L.diff('a\nb\nc', 'a\nx\nc'), [[' ', 'a'], ['-', 'b'], ['+', 'x'], [' ', 'c']]);
});

test('numbers for people', () => {
  assert.equal(L.clock(65000), '1:05');
  assert.equal(L.clock(3661000), '1:01:01');
  assert.equal(L.memory(2140), '2.1 GB');
  assert.equal(L.memory(402), '402 MB');
  assert.equal(L.strength(L.bits({ length: 8, symbols: false })), 'weak');
  assert.equal(L.strength(L.bits({ length: 24, symbols: true })), 'strong');
  for (const code of [0, 2, 3, 61, 71, 95]) assert.ok(L.sky(code, false), `weather code ${code}`);
});

test('every text a tool page asks for exists in both languages', () => {
  assert.ok(pages.length >= 14, String(pages.length));
  // Parts that are put together while running, with every value they can take.
  const DYNAMIC = {
    command: ['do.snip', 'do.ruler', 'do.sticky', 'do.hide', 'kind.ssh', 'kind.project', 'kind.app'],
    devtools: L.KIT.flatMap(k => [`kit.${k}`, `kit.bad.${k}`]).concat(['regex', 'sample', 'diff', 'diff2', 'cron', 'ts', 'json', 'jwt', 'b64e', 'b64d', 'sha256'].map(k => `kit.ph.${k}`)),
    focus: ['hours', 'minutes', 'seconds', 'sound.rain', 'sound.cafe', 'sound.brown', 'sound.alpha'],
    github: ['run.success', 'run.failure', 'run.running', 'run.other', 'site.wait', 'site.up', 'site.down'],
    studio: [...['snip', 'record', 'recordStop', 'pick', 'ruler', 'pin', 'unpin', 'awake', 'shield'].map(k => `do.${k}`), ...['left', 'right', 'left65', 'max'].map(k => `snap.${k}`), ...['meetingDuck', 'aiQuestionDuck', 'flowGuard', 'ideMode', 'autoActionStrip'].flatMap(k => [`rule.${k}.title`, `rule.${k}.text`])],
    vault: [0, 1, 2, 3, 4].map(k => `kind.${k}`).concat(['strength.weak', 'strength.fine', 'strength.strong']),
    weather: [...['clear', 'partly', 'cloudy', 'rain', 'snow', 'thunder'].map(k => `sky.${k}`), ...['istanbul', 'london', 'newyork', 'tokyo', 'berlin', 'sanfrancisco'].map(k => `zone.${k}`)]
  };
  for (const { view, code } of pages) {
    const keys = new Set(['title', ...(DYNAMIC[view] || [])]);
    for (const [, tabs] of code.matchAll(/\btabs: \[([^\]]*)\]/g)) for (const [, id] of tabs.matchAll(/'(\w+)'/g)) keys.add(`tabs.${id}`);
    for (const [, first, rest] of code.matchAll(/P\.\$\(\s*'([\w.]+)'(\s*\+)?/g)) if (!rest) keys.add(first);
    for (const [, a, b] of code.matchAll(/P\.\$\([^'()]*\? '([\w.]+)' : (?:[\w.]+ \? '[\w.]+' : )?'([\w.]+)'/g)) { keys.add(a); keys.add(b); }
    for (const key of keys) for (const dict of locales) assert.equal(typeof at(dict, `toolPages.${view}.${key}`), 'string', `toolPages.${view}.${key} (${dict === locales[0] ? 'en' : 'tr'})`);
  }
  const shared = ['src/ui/tools-ui.js', 'src/ui/dock-studio-ui.js', 'src/ui/focus-ui.js', 'src/ui/extras-ui.js', 'src/ui/apps.js', 'src/ui/pages/tool-kit.js', ...pages.map(p => p.file)];
  for (const file of shared) for (const [, key] of read(file).matchAll(/\bt\('([\w]+(?:\.\w+)+)'/g)) for (const dict of locales) assert.equal(typeof at(dict, key), 'string', `${key} in ${file}`);
});

test('no text of the tool pages is left over', () => {
  const code = pages.map(p => p.code).concat(['src/ui/tools-ui.js', 'src/ui/dock-studio-ui.js', 'src/ui/focus-ui.js', 'src/ui/pages/tool-kit.js', 'src/ui/pages/tool-logic.js', 'src/ui/apps.js'].map(read)).join('\n');
  const unused = [];
  const walk = (node, trail) => { for (const [k, v] of Object.entries(node)) if (typeof v === 'object') walk(v, [...trail, k]); else if (!new RegExp(`\\b${k}\\b`).test(code)) unused.push([...trail, k].join('.')); };
  walk(locales[0].toolPages, []); walk(locales[0].appStatus, ['appStatus']);
  assert.deepEqual(unused, []);
});

test('every icon and every request of the tool pages exists', () => {
  const icons = require('../src/ui/ds/icons.js'), preload = read('preload.js');
  const files = [...pages.map(p => p.file), 'src/ui/pages/tool-kit.js', 'src/ui/dock-studio-ui.js', 'src/ui/tools-ui.js', 'src/ui/apps.js'];
  for (const file of files) {
    const code = read(file);
    for (const [, name] of code.matchAll(/(?:icon: '|<ld-icon name="|P\.empty\('|P\.btn\('[\w-]+', ')(\w+)/g)) assert.ok(icons[name], `icon ${name} in ${file}`);
    for (const [, name] of code.matchAll(/P\.(?:get|ask)\('(\w+)'/g)) assert.ok(new RegExp(`\\b${name}:`).test(preload), `${name} in ${file} is not in preload.js`);
    for (const [, name] of code.matchAll(/\bapi\.(\w+)/g)) assert.ok(name === 'platform' || new RegExp(`\\b${name}:`).test(preload), `api.${name} in ${file} is not in preload.js`);
  }
  for (const [, name] of read('src/ui/tools-ui.js').matchAll(/: \['(\w+)', r =>/g)) assert.ok(new RegExp(`\\b${name}:`).test(preload), `${name} is not in preload.js`);
});

test('the island loads every page after what it builds on', () => {
  const order = [...read('mascot.html').matchAll(/<script src="\.\/([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(order).size, order.length, 'nothing twice');
  for (const file of order) assert.ok(fs.existsSync(path.join(ROOT, file)), file);
  const before = (a, b) => assert.ok(order.indexOf(a) >= 0 && order.indexOf(a) < order.indexOf(b), `${a} before ${b}`);
  before('src/ui/shell.js', 'src/ui/pages/tool-kit.js'); before('src/ui/pages/tool-logic.js', 'src/ui/tools-ui.js'); before('src/ui/pages/tool-kit.js', 'src/ui/tools-ui.js'); before('src/ui/tools-ui.js', 'src/ui/dock-studio-ui.js');
  for (const p of pages) { before('src/ui/dock-studio-ui.js', p.file); before('src/ui/focus-ui.js', p.file); }
});
