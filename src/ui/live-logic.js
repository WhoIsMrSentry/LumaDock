'use strict';
// The rules behind the live cards (live-ui.js) and the activities of the small island. No screen in here: tests read it.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LumaLive = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  /** What is more important may take the place of what is less important. How long a card stays (ms). */
  const KINDS = {
    ask: [100, 12000], error: [90, 7000], timer: [80, 12000], meeting: [75, 12000], battery: [70, 6000], warn: [65, 7000],
    done: [60, 5000], update: [55, 12000], file: [45, 6000], device: [40, 3500], award: [35, 5000], note: [30, 4500], song: [10, 3500]
  };
  const LENGTH = { short: 0.6, normal: 1, long: 1.7 };
  const WAIT_MS = 30000, MAX_WAITING = 4;   // what waited longer is old news
  const HOLD_MS = 1200;                     // it stays this long after the mouse has left it

  const rank = item => KINDS[item?.kind]?.[0] ?? KINDS.note[0];
  const time = (kind, length = 'normal') => Math.round((KINDS[kind] || KINDS.note)[1] * (LENGTH[length] || 1));
  const valid = item => { try { return item.valid ? Boolean(item.valid()) : true; } catch { return false; } };

  /** One card at a time; the others wait in line. item: { id, kind, ms, valid?() } */
  function createQueue() {
    let current = null, until = 0, waiting = [];
    const order = () => { waiting.sort((a, b) => rank(b.item) - rank(a.item) || a.at - b.at); waiting = waiting.slice(0, MAX_WAITING); };
    return {
      get current() { return current; },
      get waiting() { return waiting.map(w => w.item); },
      push(item, now) {
        if (current?.id === item.id) { current = item; until = now + item.ms; return; } // the same thing, newer
        waiting = waiting.filter(w => w.item.id !== item.id);
        if (item.kind === 'song' && (current || waiting.length)) return; // a song never waits: by then you have heard it
        waiting.push({ item, at: now }); order();
      },
      drop(id) { if (current?.id === id) current = null; waiting = waiting.filter(w => w.item.id !== id); },
      /** free: the small island can show a card right now. held: the mouse is on the card. */
      tick(now, { free = true, held = false } = {}) {
        waiting = waiting.filter(w => now - w.at < WAIT_MS && valid(w.item));
        if (current) {
          if (!free || !valid(current)) current = null;
          else if (held) until = Math.max(until, now + HOLD_MS);
          else if (now >= until) current = null;
        }
        const next = waiting[0];
        if (!free || !next || (current && (held || rank(next.item) <= rank(current)))) return current;
        waiting.shift();
        if (current && current.kind !== 'song' && until - now > 1000) { waiting.push({ item: { ...current, ms: until - now }, at: now }); order(); }
        current = next.item; until = now + current.ms;
        return current;
      }
    };
  }

  /** May this kind of news come now? fullscreen: a game or film with "quiet in full screen". focusing: "quiet while focusing". */
  function allowed(kind, { on = true, song = true, ai = true, fullscreen = false, focusing = false } = {}) {
    if (!on || fullscreen) return false;
    if (kind === 'song') return song && !focusing;
    if (['ask', 'error', 'done'].includes(kind) && !ai) return false;
    return !focusing || ['ask', 'timer', 'meeting', 'battery', 'warn'].includes(kind);
  }

  /** The same song from two sources ("Song (feat. X)" and "Song") is one song. */
  const songKey = track => String(track?.name || '').toLowerCase().replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, '').replace(/\s+/g, ' ').trim();

  /** What the small island shows and what waits next to it. alive: { media, timer, meeting, download }. */
  function activities(alive, picked = '') {
    const list = ['media', 'timer', 'meeting', 'download'].filter(kind => alive[kind]);
    const main = list.includes(picked) ? picked : list[0] || '';
    return { list, main, other: list.find(kind => kind !== main) || '' };
  }

  return { KINDS, createQueue, allowed, time, songKey, activities };
});
