'use strict';
// Rules for the whole code: every name exists, helper scripts are found in an installed copy, links are only links,
// and English and Turkish say the same things.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { nativeFile } = require('../src/main/bundled-runtime.cjs');
const { isSafeLink } = require('../src/shared/safe-link.cjs');

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const files = dir => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);

test('nothing calls a function that does not exist', () => {
  const run = spawnSync(process.execPath, ['--expose-internals', path.join(ROOT, 'scripts/dev/check-names.cjs')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
});

test('helper scripts are handed to other programs with their real path, never one inside app.asar', () => {
  for (const name of fs.readdirSync(path.join(ROOT, 'src/native')).filter(f => f.endsWith('.ps1'))) assert.ok(fs.existsSync(nativeFile(name)), name);
  for (const file of files('src/main').filter(f => /\.(js|cjs)$/.test(f) && !f.endsWith('bundled-runtime.cjs'))) {
    assert.doesNotMatch(read(file), /'native',\s*'[\w-]+\.ps1'/, `${file}: use nativeFile()`);
  }
  assert.ok(JSON.parse(read('package.json')).build.asarUnpack.includes('src/native/**/*'));
});

test('the island opens web pages, and nothing else', () => {
  for (const ok of ['https://github.com/a/b/pull/1', 'http://localhost:5173', 'http://127.0.0.1:8000/x?y=1', ' https://example.com ']) assert.ok(isSafeLink(ok), ok);
  for (const bad of ['', null, 'example.com', 'file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'ms-settings:display', 'https://user:secret@example.com', 'C:\\a.exe', '\\\\server\\share']) assert.ok(!isSafeLink(bad), String(bad));
});

test('the main process and the pages speak through channels that exist', () => {
  const main = ['main.js', ...files('src/main'), ...files('src/shared')].filter(f => /\.(js|cjs)$/.test(f) && !/preload/.test(f)).map(read).join('\n');
  for (const bridge of ['preload.js', 'buddy-preload.js', 'settings-app-preload.js', 'src/main/overlay-preload.js']) {
    for (const [, channel] of read(bridge).matchAll(/ipcRenderer\s*\.(?:invoke|send|sendSync)\(\s*'([\w:-]+)'/g)) {
      assert.ok(main.includes(`'${channel}'`) || main.includes(`"${channel}"`), `${bridge} asks for "${channel}", nobody answers`);
    }
  }
});

// ---------- translations ----------

const en = JSON.parse(read('src/locales/en.json')), tr = JSON.parse(read('src/locales/tr.json'));
const flat = (o, at = '', out = new Map()) => { for (const [k, v] of Object.entries(o)) v && typeof v === 'object' ? flat(v, `${at}${k}.`, out) : out.set(at + k, v); return out; };
const EN = flat(en), TR = flat(tr);

test('English and Turkish have the same texts', () => {
  assert.deepEqual([...EN.keys()].filter(k => !TR.has(k)), [], 'missing in Turkish');
  assert.deepEqual([...TR.keys()].filter(k => !EN.has(k)), [], 'missing in English');
  for (const [lang, all] of [['en', EN], ['tr', TR]]) for (const [key, text] of all) assert.ok(typeof text === 'string' && (text.trim() || !EN.get(key)), `${lang}: ${key} is empty`);
});

test('one is not many: "1 file", "2 files"', () => {
  const { t } = require('../src/shared/i18n.cjs');
  assert.deepEqual([0, 1, 2].map(count => t('toolPages.github.days', { count }, 'en')), ['0 days', '1 day', '2 days']);
  assert.deepEqual([...EN.keys()].filter(k => k.endsWith('_one') && !EN.has(k.slice(0, -4)) && !EN.has(k.slice(0, -4) + '_other')), []);
});

test('a translation fills in the same names and numbers', () => {
  const blanks = text => [...new Set([...text.matchAll(/\{\s*(\w+)\s*\}/g)].map(m => m[1]))].sort().join();
  assert.deepEqual([...EN].filter(([k, text]) => blanks(text) !== blanks(TR.get(k) || '')).map(([k]) => k), []);
});

test('no text was left in the other language', () => {
  const turkish = /[çğışÇĞİŞ]|(?<![\w'’])(ve|bir|için|değil|yok|var)\b/;
  assert.deepEqual([...EN].filter(([k, text]) => k !== 'options.values.lang.tr' && turkish.test(text)).map(([k, text]) => `${k}: ${text}`), [], 'Turkish in the English file');
  const english = /\b(the|and|with|your|this|is|are|not|from)\b/i; // names and code may stay English
  assert.deepEqual([...TR].filter(([k, text]) => english.test(text) && text === EN.get(k)).map(([k, text]) => `${k}: ${text}`), [], 'English in the Turkish file');
  assert.deepEqual([...TR].filter(([, text]) => /(?<!\p{L})(sen|seni|senin|sana|misin|musun|\p{L}+(?:abilirsin|ebilirsin|[dt][ıiuü]klerin|[dt][ıiuü]klar[ıi]n|[dt][ıiuü]ğ[ıiuü]n))(?!\p{L})/iu.test(text)).map(([k, text]) => `${k}: ${text}`), [], 'Turkish speaks with "siz"');
});

// Everything that can name a text: 'a.b.c' as it stands, or a beginning that something is added to ('a.b.' + x, `a.b.${x}`).
const code = [...fs.readdirSync(ROOT).filter(f => /\.(js|html)$/.test(f)), ...files('src')].filter(f => /\.(js|cjs|html)$/.test(f)).map(read).join('\n');
const named = new Set([...code.matchAll(/['"`](\w+(?:\.\w+)+)['"`]/g)].map(m => m[1]));
const begun = new Set([...code.matchAll(/['"`]((?:\w+\.)+)['"`]\s*\+/g), ...code.matchAll(/['"`]((?:\w+\.)+\w*)\$\{/g)].map(m => m[1]));

test('every text the code asks for is there', () => {
  const sections = new Set(Object.keys(en)), groups = new Set([...EN.keys()].flatMap(k => k.split('.').map((_, i, all) => all.slice(0, i).join('.'))));
  const missing = [...named].filter(k => sections.has(k.split('.')[0]) && !EN.has(k) && !EN.has(k + '_other') && !groups.has(k) && !/\.(js|cjs|json|log|html|css|png|exe)$/.test(k));
  assert.deepEqual(missing, []);
});

test('no text is left over that nothing shows', () => {
  assert.deepEqual([...EN.keys()].filter(k => !named.has(k) && !named.has(k.replace(/_(one|other)$/, '')) && ![...begun].some(b => k.startsWith(b))), []);
});
