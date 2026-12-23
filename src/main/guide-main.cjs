'use strict';
// The tour for someone who just installed LumaDock (src/ui/guide-ui.js). It comes by itself once: when there was no LumaDock
// on this computer before. Closed halfway? Then again next time, until you finish or skip it. guide.json keeps that.
const fs = require('node:fs'), path = require('node:path');

/** dir: the folder with your settings. Asked before the first window opens: Chromium makes "Local Storage" there with it. */
function createGuide(dir, session = dir) {
  const file = path.join(dir, 'guide.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).state; } catch { return ''; } };
  const write = state => { try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify({ state })); } catch {} };
  let state = read();
  if (!state) { state = fs.existsSync(path.join(session, 'Local Storage')) ? 'known' : 'new'; write(state); }
  return { due: () => state === 'new', done() { if (state !== 'done') { state = 'done'; write(state); } } };
}
module.exports = { createGuide };

const electron = require('electron');
if (electron?.app?.getPath) {
  const { app, ipcMain } = electron, guide = createGuide(app.getPath('userData'), app.getPath('sessionData'));
  // Every test run starts with an empty folder: there only when asked for.
  ipcMain.handle('guide:due', () => guide.due() && (!app.lumadockIsolated || process.env.LUMADOCK_GUIDE === '1'));
  ipcMain.on('guide:done', () => guide.done());
}
