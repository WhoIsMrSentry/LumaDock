'use strict';
// Falling asleep to a video: after some minutes, or when it ends, the sound slowly gets quieter, everything stops and the computer
// goes to sleep. The volume you had is put back when nothing plays any more; until then it is also written down, in case LumaDock
// is closed in between. No Electron in here: tests read it.
const FILE = 'sleep-volume.json';
const FADE = { time: 60000, end: 20000 }; // how long the sound takes to go
const NEAR = 15000;       // so close to its end the next video starts by itself; earlier you chose another one
const GONE = 60000;       // a player that is away this long was closed
const MORE = 10;          // minutes, when you turn the sound up again
const LONGEST = 12 * 60;

/**
 * media()      → what plays: { title, playing, length, left } (ms), or null
 * volume       { level() → 0-100 or null, set(level) }
 * pauseAll()   stops everything that plays
 * sounding()   → is something still making sound, although everything was told to stop?
 * sleep()      puts the computer to sleep
 * tell(state)
 */
function createSleepTimer({ media, volume, pauseAll, sounding, sleep, tell, readJson, writeJson, clock = Date.now, repeat = setInterval, stopRepeat = clearInterval, wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  let on = null, ticking = null, sent = null, quietUntil = 0, asleep = readJson(FILE, {})?.sleep !== false, putting = null;
  const state = (more = {}) => ({ on: Boolean(on), mode: on?.mode || '', left: on ? Math.max(0, Math.round(on.left)) : 0, total: on?.total || 0, title: on?.title || '', fading: Boolean(on && on.top !== undefined), sleep: asleep, ...more });
  const say = more => { const s = state(more); tell(s); return s; };

  // ---- the volume you had
  let had = readJson(FILE, {})?.was; // left over: LumaDock was closed while the sound was going
  const remember = was => { had = was; writeJson(FILE, { sleep: asleep, ...(was === undefined ? {} : { was }) }); };
  const set = level => { sent = level; quietUntil = clock() + 2500; volume.set(level); };
  const forget = () => { if (had !== undefined) remember(undefined); if (on) { on.top = undefined; on.sent = []; } };
  const putBack = () => { if (had !== undefined) set(had); forget(); };
  /** When everything is silent. What cannot be stopped (a game) stays quiet: you are asleep. */
  async function putBackLater() {
    for (let i = 0; i < 12 && had !== undefined && !on; i++) {
      await wait(i ? 3000 : 700);
      if (on) return;
      if (sent !== null && volume.level() > sent + 5) { forget(); return; } // you turned it up yourself
      if (!(await sounding().catch(() => false))) { if (!on) putBack(); return; }
    }
  }
  if (Number.isFinite(had)) putting = wait(4000).then(() => { if (!on) putBack(); }); else had = undefined;

  // ---- how long still
  /** "When this ends": follows what plays. → false when there is nothing to wait for any more */
  function follow() {
    const m = media(), now = clock();
    if (!m) {
      if (on.left <= NEAR) { on.left = 0; return true; }
      on.goneAt ||= now; return now - on.goneAt < GONE;
    }
    on.goneAt = 0;
    if (m.title !== on.title) {
      if (on.left <= NEAR) { on.left = 0; return true; } // that was the end, and the next one began
      Object.assign(on, { title: m.title, total: m.length });
    } else if (m.length < on.total - 2000) return true; // an advertisement in the middle: it does not count
    else if (on.left <= NEAR && m.left > on.left + 10000 && m.length < on.total + 2000 && m.left > m.length - 10000) { on.left = 0; return true; } // it plays again from the start
    else on.total = m.length;
    on.left = m.left;
    return true;
  }

  function fade() {
    const span = Math.min(FADE[on.mode], on.total || Infinity);
    if (on.left >= span) { if (on.top !== undefined) putBack(); return; }
    const level = volume.level();
    if (on.top === undefined) {
      if (!Number.isFinite(level)) return;
      on.top = had ?? level; on.sent = []; remember(on.top);
    } else if (on.sent.length > 2 && level > on.sent.at(-3) + 5) { forget(); more(MORE, { woke: true }); return; } // you turned it up: you are still there
    const next = Math.min(on.top, Math.max(1, Math.round(on.top * on.left / span)));
    if (next !== on.sent.at(-1)) set(next);
    on.sent.push(next);
  }

  async function finish() {
    const doze = asleep;
    stopRepeat(ticking); on = null; ticking = null;
    await pauseAll();
    say({ done: true });
    putting = putBackLater();
    if (doze) { await Promise.race([putting, wait(8000)]); if (!on) await sleep(); } // the volume first, when that does not take long
  }

  function tick() {
    if (!on) return;
    if (on.mode === 'time') on.left = on.endAt - clock();
    else if (!follow()) { stop({ lost: true }); return; }
    if (on.left <= 700) {
      // So short, and already over? Perhaps an advertisement before the video: wait for what comes.
      if (on.mode === 'end' && on.total < 60000 && media()?.title === on.title) { on.shortAt ||= clock(); if (clock() - on.shortAt < 6000) return; }
      finish().catch(() => {}); return;
    }
    on.shortAt = 0;
    fade(); say();
  }
  function begin(next) { putBack(); on = { sent: [], ...next }; if (!ticking) { ticking = repeat(tick, 1000); ticking?.unref?.(); } return say(); }

  function start(minutes) {
    const ms = Math.max(1, Math.min(LONGEST, Math.round(Number(minutes) || 0))) * 60000;
    return begin({ mode: 'time', left: ms, total: ms, endAt: clock() + ms });
  }
  /** When what plays now is over. → null when nothing plays, or something without an end (a live stream) */
  function startEnd() { const m = media(); return m?.playing && m.length > 0 ? begin({ mode: 'end', title: m.title, total: m.length, left: m.left }) : null; }
  function more(minutes, why) {
    if (!on) return state();
    const add = Math.max(1, Math.min(120, Math.round(Number(minutes) || MORE))) * 60000;
    putBack();
    const left = Math.min(LONGEST * 60000, Math.max(0, on.left) + add); // (counted from the end of the video too)
    on = { sent: [], mode: 'time', left, total: Math.max(left, on.mode === 'time' ? on.total : 0), endAt: clock() + left };
    return say(why);
  }
  function stop(why) { if (on) { putBack(); stopRepeat(ticking); on = null; ticking = null; } return say(why); }
  function setSleep(yes) { asleep = Boolean(yes); remember(had); return say(); }

  return { start, startEnd, more, stop, setSleep, state, get fading() { return Boolean(on && on.top !== undefined) || had !== undefined || clock() < quietUntil; }, get putting() { return putting; } };
}

module.exports = { createSleepTimer, FADE };
