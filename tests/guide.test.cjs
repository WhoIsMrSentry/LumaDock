'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createGuide } = require('../src/main/guide-main.cjs');

const folder = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumadock-guide-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };

test('the tour comes for someone new, until it is finished or skipped', t => {
  const dir = folder(t); assert.equal(createGuide(dir).due(), true);
  fs.mkdirSync(path.join(dir, 'Local Storage')); assert.equal(createGuide(dir).due(), true, 'closed halfway: again next time');
  const guide = createGuide(dir); guide.done(); assert.equal(guide.due(), false); assert.equal(createGuide(dir).due(), false);
});

test('someone who already had LumaDock does not get it by itself', t => {
  const dir = folder(t); fs.mkdirSync(path.join(dir, 'Local Storage')); assert.equal(createGuide(dir).due(), false); assert.equal(createGuide(dir).due(), false);
});

test('every step has its words in both languages', () => {
  const steps = [...fs.readFileSync(path.join(__dirname, '../src/ui/guide-ui.js'), 'utf8').matchAll(/^ {4}\{ id: '(\w+)'/gm)].map(m => m[1]); assert.ok(steps.length >= 8);
  for (const lang of ['en', 'tr']) {
    const { guide } = JSON.parse(fs.readFileSync(path.join(__dirname, `../src/locales/${lang}.json`), 'utf8'));
    assert.deepEqual(Object.keys(guide.steps).sort(), [...steps].sort()); for (const s of Object.values(guide.steps)) assert.ok(s.title && s.text);
  }
});
