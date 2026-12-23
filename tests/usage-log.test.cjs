'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createUsageLog, dayOf, KEEP_DAYS } = require('../src/shared/usage-log.cjs');
const { tidyNote, MAX } = require('../src/shared/agent-note.cjs');

const HOUR = 3600000, near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
function setup(saved = null) {
  let at = new Date(2026, 11, 22, 15, 0).getTime(), file = saved;
  const log = createUsageLog({ read: () => file, write: data => { file = JSON.parse(JSON.stringify(data)); }, now: () => at });
  return { log, later: ms => { at += ms; }, get file() { return file; }, again: () => createUsageLog({ read: () => file, now: () => at }) };
}

test('a day costs what the running totals of its sessions grew', () => {
  const s = setup(), add = (session, project, cost, more) => s.log.record({ session, project, cost, ...more });
  add('a', 'shop', 0.5, { added: 10, removed: 2 }); add('a', 'shop', 0.5, { added: 10, removed: 2 }); add('a', 'shop', 1.25, { added: 30, removed: 2 }); add('b', 'blog', 0.25);
  let v = s.log.view();
  assert.equal(v.week.length, 7); near(v.week[6].cost, 1.5); assert.deepEqual([v.week[6].added, v.week[6].removed], [30, 2]);
  assert.deepEqual(v.projects.map(p => p.name), ['shop', 'blog']);
  s.later(12 * HOUR); add('a', 'shop', 2.25); // after midnight: only what is new
  v = s.log.view(); near(v.week[5].cost, 1.5); near(v.week[6].cost, 1); near(v.total, 2.5);
  add('a', 'shop', 0.1); near(s.log.view().week[6].cost, 1.1); // the session started again at zero
  near(s.again().view().total, 2.6); // read back from the file
});

test('a session from before today that is new to LumaDock does not land on today as a whole', () => {
  const s = setup();
  assert.equal(s.log.record({ session: 'old', cost: 40, ageMs: 30 * HOUR }), false);
  s.log.record({ session: 'old', cost: 41, ageMs: 31 * HOUR }); near(s.log.view().total, 1);
  s.log.record({ session: 'new', cost: 2, ageMs: HOUR }); near(s.log.view().total, 3);
});

test('old days leave, and nonsense in the file or from the script changes nothing', () => {
  const s = setup({ days: { '2020-01-01': { cost: 5 }, nonsense: { cost: 9 }, '2026-12-21': { cost: 'x', projects: [] } }, last: { z: null } });
  near(s.log.view().total, 0);
  for (const cost of [undefined, null, NaN, '3', Infinity]) assert.equal(s.log.record({ session: 'a', cost }), false);
  assert.equal(s.log.record({ session: '', cost: 1 }), false);
  s.log.record({ session: 'a', project: '__proto__', cost: 1 }); assert.equal(s.file.days['2020-01-01'], undefined);
  near(s.log.view().total, 1); assert.equal({}.cost, undefined);
  for (let i = 0; i < 120; i++) { s.later(1000); s.log.record({ session: 's' + i, project: 'p' + i, cost: 1 }); }
  assert.ok(Object.keys(s.file.last).length <= 80); assert.ok(Object.keys(Object.values(s.file.days).at(-1).projects).length <= 40);
  s.later((KEEP_DAYS + 2) * 24 * HOUR); s.log.record({ session: 'late', cost: 1 }); assert.equal(Object.keys(s.file.days).length, 1);
  assert.equal(dayOf(new Date(2026, 0, 5, 0, 1).getTime()), '2026-01-05');
});

test('a note of an agent shows no folders, keys or passwords, and stays one short line', () => {
  const cases = {
    'Tests are green, 3 files changed': 'Tests are green, 3 files changed',
    'Saved C:\\Users\\jo\\secret project\\src\\main.js now': null,
    'Built /home/jo/work/shop/dist/app.js': 'Built app.js',
    'See ~/work/shop/readme.md and src/main.js': 'See readme.md and src/main.js',
    'Deployed https://jo:pw123@example.com/app?token=abc123#x': 'Deployed example.com/app',
    'Key sk-abcdefghijklmnop1234 works': 'Key ••• works',
    'token: abc': 'token: •••', 'şifre = "gizli bir şey" oldu': 'şifre = ••• oldu', 'The password hunter2 is set': 'The password ••• is set',
    'The password field is fixed': 'The password field is fixed', 'and/or 24/7 yes': 'and/or 24/7 yes',
    'line one\nline two\u202e\u0007 end': 'line one line two end'
  };
  for (const [text, want] of Object.entries(cases)) if (want !== null) assert.equal(tidyNote(text), want);
  assert.ok(!/Users|jo\b/.test(tidyNote(Object.keys(cases)[1])));
  assert.ok(!tidyNote(`x ${'a1B2'.repeat(12)} y`).includes('a1B2')); assert.ok(!tidyNote('eyJhbGciOiJI.eyJzdWIiOiIx.abc-DEF').includes('eyJ'));
  assert.equal(tidyNote('word '.repeat(100)).length <= MAX, true); assert.equal(tidyNote(null), ''); assert.equal(tidyNote('  \n '), '');
});
