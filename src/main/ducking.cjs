'use strict';
// Music gets quieter while you are in a call or an assistant waits for you, and goes back to where it was.
// The old levels are written down first: when LumaDock stops in between, a later start puts them back.
const MUSIC = /^(?:spotify|music|itunes|vlc|foobar2000|chrome|chromium|msedge|firefox|brave|rhythmbox)$/i;
const FILE = 'ducked-levels.json';
const KEEP = 7 * 86400000; // a program that is not open any more: wait this long for it

/**
 * sessions()          → [{ pid, process, volume }], what makes sound now
 * setVolume(pid, vol)
 */
function createDucker({ sessions, setVolume, readJson, writeJson, toast = () => {}, clock = Date.now }) {
  const good = v => v && [v.was, v.now, v.at].every(Number.isFinite) && v.was >= 0 && v.was <= 100 && clock() - v.at < KEEP;
  const levels = new Map(Object.entries(readJson(FILE, {}) || {}).filter(([, v]) => good(v))); // name → { was, now, at }
  const remember = () => writeJson(FILE, Object.fromEntries(levels));
  let queue = Promise.resolve(); // one after the other: "louder" never overtakes "quieter"

  async function quieter() {
    const loud = (await sessions()).filter(s => MUSIC.test(s.process) && s.volume > 25).slice(0, 4);
    if (!loud.length) return;
    for (const s of loud) levels.set(s.process, { was: s.volume, now: Math.max(15, Math.round(s.volume * 0.35)), at: clock() });
    remember();
    for (const s of loud) await setVolume(s.pid, levels.get(s.process).now);
    toast('studio.duckedToast');
  }
  async function back(quietly) {
    if (!levels.size) return;
    const open = await sessions();
    let changed = 0;
    for (const [name, level] of [...levels]) {
      const mine = open.filter(s => s.process === name);
      if (!mine.length && good(level)) continue; // closed at the moment
      for (const s of mine) if (Math.abs(s.volume - level.now) <= 2) { await setVolume(s.pid, level.was); changed++; } // else you turned it yourself
      levels.delete(name);
    }
    remember();
    if (changed && !quietly) toast('studio.restoredAudioToast');
  }
  const run = job => { queue = queue.then(job).catch(() => {}); return queue; };
  return {
    set: (on, quietly = false) => run(() => (on ? quieter() : back(quietly))),
    /** Something was left quiet the last time. */
    get left() { return levels.size > 0; }
  };
}

module.exports = { createDucker };
