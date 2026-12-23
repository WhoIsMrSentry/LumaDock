'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRegistry } = require('../src/ui/app-registry.js');

function registry(off = []) {
  const opened = [];
  const reg = createRegistry({ navigate: view => opened.push(view), disabled: () => new Set(off) });
  return { reg, opened };
}

test('apps are listed by section, Tools group, then order; disabled apps are left out', () => {
  const { reg } = registry(['ports']);
  reg.register({ id: 'ports', group: 'dev', order: 20, view: 'ports' });
  reg.register({ id: 'github', group: 'dev', order: 10, view: 'github' });
  reg.register({ id: 'weather', group: 'everyday', order: 10, view: 'weather' });
  reg.register({ id: 'spotify', section: 'media', view: 'spotify' });
  reg.register({ id: 'settings', section: 'system', view: 'settings', canDisable: false });
  assert.deepEqual(reg.list().map(a => a.id), ['spotify', 'github', 'weather', 'settings']);
  assert.deepEqual(reg.list({ includeDisabled: true }).map(a => a.id), ['spotify', 'github', 'ports', 'weather', 'settings']);
  assert.deepEqual(reg.list({ group: 'dev', includeDisabled: true }).map(a => a.id), ['github', 'ports']);
  assert.deepEqual(reg.list({ section: 'media' }).map(a => a.id), ['spotify']);
});

test('open() navigates to the view or runs the action; aliases and legacy keys resolve', () => {
  const { reg, opened } = registry();
  let ran = 0;
  reg.register({ id: 'net', view: 'net', aliases: ['cpu'], key: 'netApp' });
  reg.register({ id: 'picker', run: () => { ran++; } });
  assert.equal(reg.open('cpu'), true);
  assert.equal(reg.open('picker'), true);
  assert.equal(reg.open('nope'), false);
  assert.deepEqual(opened, ['net']);
  assert.equal(ran, 1);
  assert.equal(reg.byKey('netApp').id, 'net');
  assert.equal(reg.byKey('pickerApp').id, 'picker');
  assert.equal(reg.byView('net').id, 'net');
});

test('view() resolves live values and never throws on a broken status', () => {
  const { reg } = registry();
  let n = 1;
  reg.register({ id: 'tray', view: 'tray', name: () => 'Tray', status: () => `${n} files`, tint: () => '#7ab8ff' });
  reg.register({ id: 'broken', view: 'x', status: () => { throw new Error('boom'); } });
  assert.equal(reg.view('tray').status, '1 files');
  n = 3;
  assert.equal(reg.view('tray').status, '3 files');
  assert.equal(reg.view('tray').key, 'trayApp');
  assert.equal(reg.view('broken').status, '');
});

test('live activities come only from enabled apps, and bad definitions are rejected', () => {
  const { reg } = registry(['focus']);
  reg.register({ id: 'focus', view: 'focus', live: () => ({ kind: 'timer', priority: 70 }) });
  reg.register({ id: 'spotify', view: 'spotify', live: () => ({ kind: 'media', priority: 40 }) });
  assert.equal(reg.live('focus'), null);
  assert.deepEqual(reg.live('spotify'), { kind: 'media', priority: 40 });
  assert.throws(() => reg.register({ id: 'spotify', view: 'x' }), /already registered/);
  assert.throws(() => reg.register({ id: 'nowhere' }), /view or run/);
  assert.throws(() => reg.register({ id: 'x', view: 'x', section: 'kitchen' }), /unknown section/);
});

test('the island registers every app once, with an icon from the icon set', () => {
  const icons = require('../src/ui/ds/icons.js');
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const reg = createRegistry();
  const context = { window: { ld: { apps: reg } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'ui', 'apps.js'), 'utf8'), context);
  const ids = reg.ids();
  assert.ok(ids.length >= 20, `only ${ids.length} apps`);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(icons[reg.get(id).icon], `${id} uses unknown icon "${reg.get(id).icon}"`);
  for (const section of ['media', 'ai', 'shelf']) assert.ok(reg.list({ section }).length > 0, `no app in ${section}`);
});
