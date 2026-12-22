#!/usr/bin/env node
'use strict';
// Takes the pictures of the README again, in English (docs/screenshots) and Turkish (docs/screenshots/tr):
//
//   npm run pictures:readme
//
// Everything in them is made up (scenes.cjs). Sharp on every screen: they are drawn at twice the size.
const fs = require('node:fs');
const path = require('node:path');
const { start, scenes, still } = require('./scenes.cjs');
const { ROOT } = require('./island.cjs');

const OUT = { en: path.join(ROOT, 'docs/screenshots'), tr: path.join(ROOT, 'docs/screenshots/tr') };
const NEAR = 1.06; // a little room left and right of the island

// Runs in the island page: puts pictures of the island on a soft backdrop and gives back a WebP file.
const COMPOSE = `window.__compose = async (parts, { width, gap = 0 }) => {
  const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const height = parts.reduce((n, p) => n + p.height, 0) + gap * (parts.length - 1), S = 2;
  const c = document.createElement('canvas'); c.width = width * S; c.height = height * S; const g = c.getContext('2d'); g.scale(S, S); g.imageSmoothingQuality = 'high';
  let y = 0;
  for (const p of parts) {
    g.save(); g.beginPath(); g.roundRect(0, y, width, p.height, 18); g.clip(); g.translate(0, y);
    const sky = g.createLinearGradient(0, 0, width, p.height); [['#2b3a67', 0], ['#5a4b8a', 0.45], ['#b06a8c', 0.8], ['#e9a178', 1]].forEach(([k, at]) => sky.addColorStop(at, k));
    g.fillStyle = sky; g.fillRect(0, 0, width, p.height);
    for (const [x, yy, r, k] of [[0.15, 0.1, 0.55, 'rgba(96,165,250,.35)'], [0.9, 0.2, 0.5, 'rgba(244,114,182,.28)'], [0.55, 1.1, 0.6, 'rgba(253,224,160,.30)']]) { const l = g.createRadialGradient(x * width, yy * p.height, 0, x * width, yy * p.height, r * width); l.addColorStop(0, k); l.addColorStop(1, k.replace(/[\\d.]+\\)$/, '0)')); g.fillStyle = l; g.fillRect(0, 0, width, p.height); }
    if (p.src) { const i = await load(p.src), w = i.width / S, h = i.height / S; g.drawImage(i, (width - w) / 2, 0, w, h); }
    if (p.draw) p.draw(g, width, p.height);
    g.restore(); y += p.height + gap;
  }
  return c.toDataURL('image/webp', 0.9).split(',')[1];
};`;

// All six, each with its own clothes and mood.
const CREW = `const L = LumaCharacter, crew = [['robo', 'happy', { head: 'headphones' }, 'cloud'], ['owl', 'attentive', { face: 'monocle', neck: 'bowtie' }, ''], ['cat', 'lovely', { neck: 'bell' }, ''], ['fox', 'cool', { neck: 'scarf' }, ''], ['penguin', 'happy', { head: 'beanie', hand: 'mug' }, ''], ['slime', 'kawaii', { head: 'crown', aura: 'sparkle' }, '']];
  const names = crew.map(([id]) => window.__lumadockI18n.t('characterStudio.species.' + id));
  return await window.__compose([{ height: 236, draw(g, w, h) { crew.forEach(([id, mood, wears], n) => {
    const face = L.createFace({ random: () => 0.6 }); face.update(0); face.play(mood); for (let t = 0; t < 2.4; t += 1 / 30) face.update(t);
    const k = L.look.colours({}, id), step = (w - 60) / crew.length;
    L.species.drawCharacter(g, { species: id, size: 122, x: 30 + step * (n + 0.5), y: h * 0.47, view: 122, nowSec: 2.4, face, accessories: wears, bodyColor: k.body, bodyColor2: k.body2, eyeColor: k.eye, accentColor: k.accent, glowColor: k.glow });
    g.fillStyle = '#fff'; g.font = '600 16px Inter, sans-serif'; g.textAlign = 'center'; g.fillText(names[n], 30 + step * (n + 0.5), h - 20);
  }); } }], { width: 1080 });`;

async function pictures(lang) {
  const app = await start(lang, { scale: 2 }), made = [], began = Date.now();
  const save = (name, b64) => { fs.mkdirSync(OUT[lang], { recursive: true }); const file = path.join(OUT[lang], `${name}.webp`); fs.writeFileSync(file, Buffer.from(b64, 'base64')); made.push(`${path.relative(ROOT, file)} ${Math.round(fs.statSync(file).size / 1024)} KB`); };
  try {
    await app.eval(COMPOSE);
    await app.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    const width = Math.round(await app.eval('return innerWidth') * 1), shots = {};
    const take = async id => {
      const scene = scenes.find(s => s.id === id);
      await scene.run(app); await still(app); await app.sleep(80);
      const { data } = await app.send('Page.captureScreenshot', { format: 'png' });
      shots[id] = { src: 'data:image/png;base64,' + data, height: Math.round(await app.eval('return islandBounds.y + islandBounds.height')) };
      await scene.after?.(app);
    };
    const compose = async (name, ids, room = 34) => save(name, await app.eval(`return await window.__compose(${JSON.stringify(ids.map(id => ({ src: shots[id].src, height: shots[id].height + room })))}, { width: ${Math.round(width * NEAR)}, gap: 14 })`));

    save('characters', await app.eval(CREW));
    for (const id of ['tools', 'github', 'vault', 'studio', 'net', 'shelf']) { await take(id); await compose(id, [id]); }
    for (const id of ['weather', 'ai', 'ai-ask', 'card-ask', 'card-done', 'media', 'now-busy', 'music']) await take(id);
    await compose('ai', ['ai-ask']); await compose('media', ['media']); await compose('now', ['now-busy']);
    await compose('small', ['music', 'card-ask', 'card-done'], 30);

    for (const [name, tab] of [['settings-studio', 'studio'], ['settings-connections', 'connect']]) {
      const win = await app.settings(tab);
      await app.until(() => win.eval(tab === 'studio' ? "return document.querySelectorAll('[data-species]').length === 6" : "return Boolean(document.querySelector('main h1, main h2'))"), 8000, tab);
      const size = await win.eval('return { w: innerWidth, h: innerHeight }');
      await win.send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: 2, mobile: false });
      await app.sleep(1500);
      const { data } = await win.send('Page.captureScreenshot', { format: 'webp', quality: 90 });
      save(name, data);
      await win.eval('window.close()').catch(() => {}); await app.sleep(700);
    }
    console.log(`${lang}: ${made.length} pictures in ${Math.round((Date.now() - began) / 1000)} s\n  ${made.join('\n  ')}`);
    if (app.errors.length) throw new Error([...new Set(app.errors)].join('\n'));
  } finally { await app.close(); }
}

Promise.all(Object.keys(OUT).map(pictures)).catch(error => { console.error(error.message); process.exitCode = 1; });
