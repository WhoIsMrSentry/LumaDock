'use strict';
// Draws the picture behind the disk image, with the steps for the first start (packaging/mac/background.png and @2x):
//
//   npm run mac:picture
//
// The free strip at the bottom is as high as Finder's title bar, which takes its room from the window.
// It stays light: Finder writes the names under the icons in black. The places of the two icons are in package.json ("dmg").
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..'), OUT = path.join(ROOT, 'packaging/mac'), W = 720, H = 500;
const font = (f, range) => `@font-face { font-family: Inter; src: url("file:///${path.join(ROOT, 'assets/fonts', f).replace(/\\/g, '/')}"); font-weight: 100 900; ${range} }`;
const TEXT = {
  en: ['The first time', ['Drag LumaDock onto <b>Applications</b> and open it there. macOS says it cannot check it: press <b>Done</b>.', 'Open <b>System Settings → Privacy &amp; Security</b>, scroll down and press <b>Open Anyway</b>.', 'Press <b>Open Anyway</b> once more. After that LumaDock opens like any other app.']],
  tr: ['İlk açılış', ['LumaDock’u <b>Applications</b> klasörüne sürükleyip oradan açın. macOS denetleyemediğini söyler: <b>Bitti</b>’ye basın.', '<b>Sistem Ayarları → Gizlilik ve Güvenlik</b> sayfasında aşağı inip <b>Yine de Aç</b>’a basın.', 'Bir kez daha <b>Yine de Aç</b>’ı seçin. Sonrasında LumaDock diğer uygulamalar gibi açılır.']]
};
const column = ([title, steps]) => `<section><h2>${title}</h2><ol>${steps.map(s => `<li><span>${s}</span></li>`).join('')}</ol></section>`;
const page = `<!doctype html><meta charset="utf-8"><style>
  ${font('inter-latin-ext-wght-normal.woff2', 'unicode-range: U+0100-02FF;')}
  ${font('inter-latin-wght-normal.woff2', 'unicode-range: U+0000-00FF, U+0131, U+2000-22FF;')}
  * { box-sizing: border-box; margin: 0; } html { zoom: 2; } body { width: ${W}px; height: ${H}px; overflow: hidden; }
  body { font: 12.5px/1.42 Inter; color: #2b2e35; background: radial-gradient(520px 260px at 50% 0, #fff, transparent), linear-gradient(#f3f5f1, #e6e9e3); }
  svg { position: absolute; left: 315px; top: 128px; }
  main { position: absolute; left: 28px; right: 28px; bottom: 44px; display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  section { background: rgba(255,255,255,.78); border: 1px solid rgba(20,24,30,.08); border-radius: 14px; padding: 14px 16px 15px; }
  h2 { font-size: 13px; font-weight: 700; color: #14161a; margin-bottom: 9px; }
  ol { list-style: none; padding: 0; counter-reset: n; display: grid; gap: 8px; }
  li { counter-increment: n; display: grid; grid-template-columns: 19px 1fr; gap: 9px; }
  li::before { content: counter(n); width: 19px; height: 19px; border-radius: 50%; background: #1b1e22; color: #c6e994; font: 700 11px/19px Inter; text-align: center; }
  b { font-weight: 650; color: #14161a; }
</style><svg width="90" height="44" viewBox="0 0 90 44" fill="none" stroke="#8d9586" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22h78M66 7l16 15-16 15"/></svg>
<main>${column(TEXT.en)}${column(TEXT.tr)}</main>`;

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const html = path.join(app.getPath('temp'), `lumadock-dmg-${process.pid}.html`); fs.writeFileSync(html, page);
  const win = new BrowserWindow({ width: W * 2, height: H * 2, useContentSize: true, show: false, frame: false, webPreferences: { offscreen: true } });
  await win.loadFile(html);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => new Promise(r => setTimeout(r, 300)))');
  const image = await win.webContents.capturePage();
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'background@2x.png'), image.toPNG());
  fs.writeFileSync(path.join(OUT, 'background.png'), image.resize({ width: W, height: H, quality: 'best' }).toPNG());
  fs.rmSync(html, { force: true }); app.quit();
});
