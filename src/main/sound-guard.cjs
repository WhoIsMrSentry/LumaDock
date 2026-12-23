'use strict';
// Headphones come off: what plays stops, instead of going on out loud (volume-watch.ps1 notices it and keeps the speakers silent
// for that second). And in a call over the microphone of a Bluetooth headset everything you hear gets worse, because Bluetooth
// then has to send in both directions: the computer's own microphone is suggested, once for each headset.
const CALL_AFTER = 4000; // a word dictated or a voice message is no call

/**
 * enabled()        the setting
 * pauseAll()       → how many players were stopped
 * useMicrophone(id)
 * tell(news)       { what: 'paused' } or { what: 'mic' }
 */
function createSoundGuard({ enabled, pauseAll, useMicrophone, tell, later = setTimeout, drop = clearTimeout }) {
  let mic = null, inCall = false, waiting = null;
  const suggested = new Set();
  const fits = () => enabled() && inCall && mic?.handsFree && mic.other && !suggested.has(mic.id);
  function suggest() {
    drop(waiting); waiting = null;
    if (fits()) waiting = later(() => { waiting = null; if (fits()) { suggested.add(mic.id); tell({ what: 'mic' }); } }, CALL_AFTER);
  }
  return {
    /** The headphones are gone and the sound would go to the speakers. */
    async headphonesGone() { if (enabled() && await pauseAll() > 0) tell({ what: 'paused' }); },
    /** microphone: { handsFree, id, name, other: { id, name } | null } */
    microphone(next) { mic = next; suggest(); },
    call(on) { if (inCall !== Boolean(on)) { inCall = Boolean(on); suggest(); } },
    async useOther() {
      if (!mic?.other) return null;
      const { id, name } = mic.other;
      await useMicrophone(id); return { name };
    }
  };
}

/** "1|{id}|Headset|{id}|Microphone Array" → what microphone() takes */
function parseMicrophone(text) {
  const [handsFree, id = '', name = '', otherId = '', otherName = ''] = String(text).split('|');
  return { handsFree: handsFree === '1', id, name, other: otherId ? { id: otherId, name: otherName } : null };
}

module.exports = { createSoundGuard, parseMicrophone };
