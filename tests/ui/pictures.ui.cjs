'use strict';
// A picture of every state and page of the island (scripts/dev/scenes.cjs): npm run test:pictures
//
// English is compared with the pictures in tests/pictures. When a page is meant to look different now, look at the
// new pictures in shots/pictures and take them over with: npm run pictures:approve
// LUMADOCK_SCENES=chat,guide: only these.
// In both languages no text may be cut off, stick out, or be a key instead of a sentence.
const test = require('node:test');
const { describe } = test;
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { start, scenes, still } = require('../../scripts/dev/scenes.cjs');

const ROOT = path.join(__dirname, '..', '..');
const APPROVED = path.join(ROOT, 'tests', 'pictures'), NEW = path.join(ROOT, 'shots', 'pictures');
const approve = process.env.LUMADOCK_PICTURES === 'approve';
const only = (process.env.LUMADOCK_SCENES || '').split(',').filter(Boolean);
const LIMIT = 0.006; // this share of the picture may differ; scenes where something moves say so themselves

/** What a person would call broken, seen from the page itself. */
const WRONG = `const wrong = [], seen = [...document.body.children].filter(n => n.getClientRects().length), page = seen.find(n => n.matches('.ld-guide')) || seen.find(n => n.matches('.ld-island-page,#lumadock-ai-monitor,#lumadock-chat'));
  if (!page) return wrong;
  const area = page.getBoundingClientRect(), sections = new Set(${JSON.stringify(Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/locales/en.json'), 'utf8'))))});
  const scrolls = n => { for (let x = n; x && x !== page.parentElement; x = x.parentElement) if (/auto|scroll/.test(getComputedStyle(x).overflow)) return true; return false; };
  for (const n of page.querySelectorAll('*')) {
    const said = [...n.childNodes].filter(c => c.nodeType === 3).map(c => c.data.trim()).join(' ').trim(), r = n.getBoundingClientRect();
    if (!said || !r.width || !r.height || n.closest('option,script,style') || getComputedStyle(n).visibility === 'hidden') continue;
    const css = getComputedStyle(n), what = '"' + said.slice(0, 60) + '"';
    if (/^\\w+(\\.\\w+)+$/.test(said) && sections.has(said.split('.')[0])) wrong.push('a key, not a text: ' + what);
    if (/\\bundefined\\b|\\bNaN\\b|\\[object |\\{\\w+\\}/.test(said) && !n.closest('pre,code,textarea')) wrong.push('nothing filled in: ' + what);
    if (n.scrollWidth > n.clientWidth + 1 && css.display !== 'inline' && /hidden|clip/.test(css.overflowX) && css.textOverflow !== 'ellipsis') wrong.push('cut off: ' + what);
    if (!scrolls(n) && (r.right > area.right + 2 || r.left < area.left - 2 || r.bottom > area.bottom + 2)) wrong.push('sticks out: ' + what);
  }
  return [...new Set(wrong)];`;

/** The share of the picture that is clearly different, compared small so that a hair's breadth does not count. */
const compare = (app, now, before) => app.main(`const { nativeImage } = require('electron'); const small = b64 => nativeImage.createFromBuffer(Buffer.from(b64, 'base64')).resize({ width: 215, height: 95, quality: 'best' }).toBitmap();
  const a = small(${JSON.stringify(now)}), b = small(${JSON.stringify(before)}); if (a.length !== b.length) return 1;
  let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 36) n++;
  return n / (a.length / 4);`);

describe('pictures', { concurrency: 2 }, () => { for (const lang of ['en', 'tr']) {
  test(`every state and page, ${lang}`, { timeout: 170000, concurrency: false }, async t => {
    const app = await start(lang);
    t.after(() => app.close());
    fs.mkdirSync(NEW, { recursive: true }); if (approve) fs.mkdirSync(APPROVED, { recursive: true });
    for (const scene of scenes.filter(s => !only.length || only.includes(s.id))) await t.test(scene.id, async () => {
      await scene.run(app); await still(app); await app.sleep(60);
      try {
        const { data } = await app.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(NEW, `${scene.id}.${lang}.png`), Buffer.from(data, 'base64'));
        assert.deepEqual(await app.eval(WRONG), [], 'texts');
        if (lang !== 'en') return;
        const file = path.join(APPROVED, `${scene.id}.jpg`);
        if (approve) { fs.writeFileSync(file, Buffer.from(await app.main(`return require('electron').nativeImage.createFromBuffer(Buffer.from(${JSON.stringify(data)}, 'base64')).resize({ width: 430, height: 190, quality: 'best' }).toJPEG(84).toString('base64')`), 'base64')); return; }
        assert.ok(fs.existsSync(file), `no approved picture yet: npm run pictures:approve`);
        const share = await compare(app, data, fs.readFileSync(file).toString('base64'));
        if (process.env.LUMADOCK_PICTURES === 'numbers') console.log(scene.id, (share * 100).toFixed(2));
        assert.ok(share <= (scene.moves || LIMIT), `${(share * 100).toFixed(1)}% looks different: compare shots/pictures/${scene.id}.en.png with tests/pictures/${scene.id}.jpg`);
      } finally { await scene.after?.(app); }
    });
    assert.deepEqual([...new Set(app.errors)], []);
  });
} });
