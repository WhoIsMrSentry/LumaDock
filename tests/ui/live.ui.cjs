'use strict';
// What the island says by itself, in the real app: npm run test:ui
const test = require('node:test');
const assert = require('node:assert/strict');
const { launch } = require('../../scripts/dev/island.cjs');

test('messages of the island', { timeout: 120000 }, async t => {
  const app = await launch({ boot: 2000 });
  t.after(() => app.close());
  await app.stub({ 'github:summary': { ok: false } });

  await t.test('a test run cannot send Windows notifications', async () => {
    assert.equal(await app.main("return require('electron').Notification.isSupported()"), false);
    assert.notEqual(await app.eval("return typeof Notification === 'undefined' ? 'none' : Notification.permission"), 'granted');
    assert.equal(await app.eval("return new Promise(done => { try { const n = new Notification('test'); n.onshow = () => done('shown'); n.onerror = () => done('refused'); setTimeout(() => done('nothing'), 1500); } catch { done('refused'); } })"), 'refused');
  });

  await t.test('a test run does not use the GitHub account of the computer', async () => {
    const { hasGhCli, authSource } = await app.eval('return window.lumadock.githubConfigGet()');
    assert.deepEqual({ hasGhCli, gh: authSource === 'gh' }, { hasGhCli: false, gh: false });
  });

  await t.test('achievements: one message for all of them, once, in the island and not in Windows', async () => {
    await app.eval("window.__sent = []; window.Notification = class { constructor(title) { __sent.push(title); } }; localStorage.removeItem('lumadock:badges')");
    const earned = "window.dispatchEvent(new CustomEvent('lumadock:github-stats', { detail: { currentStreak: 40, longestStreak: 40, totalContributions: 900, stargazers: [1], prs: [1] } }))";
    const message = () => app.eval("return String(window.__lumadockCompactMessage?.() || '').trim()");
    const before = await app.eval('return __lumadockLocker().badges');
    await app.eval(earned); await app.eval(earned);
    const now = await app.eval('return __lumadockLocker().badges');
    if (now > before) await app.until(async () => new RegExp(`${now - before} achievements|Achievement:`).test(await message()), 6000, 'the message');
    await app.until(async () => !(await message()), 9000, 'the message gone');
    await app.eval(earned); await app.sleep(2200);
    assert.equal(await message(), '', 'never twice');
    assert.deepEqual(await app.eval('return __sent'), []);
  });

  assert.deepEqual([...new Set(app.errors)], []);
});
