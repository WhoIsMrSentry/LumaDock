'use strict';
// Where a song or video is right now. The player tells it about once a second, in between it is counted here.
// No screen in here: tests read it.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LumaSong = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const SMALL = 250;   // a report this much behind is only the way it came: the lyrics do not hop back for it
  const JUMP = 1500;   // this far back somebody jumped, or the video stood still: believed at once

  /** state: { progress_ms, is_playing, rate }, told at `at` (ms) → ms at `now`. rate: 1.5 = half as fast again, 0 = it is loading. */
  const position = (state, at, now) => (Number(state?.progress_ms) || 0) + (state?.is_playing ? Math.max(0, now - at) * (state.rate ?? 1) : 0);

  function createClock() {
    let doubt = 0;
    return {
      /** counted: where we think it is; told: where the player says it is. same: still the same song, playing before and now. */
      settle(counted, told, same) {
        const late = counted - told;
        if (!same || late <= 0 || late > JUMP) { doubt = 0; return told; }
        if (late < SMALL) { doubt = 0; return counted; }
        if (++doubt < 2) return counted; // once may be a slow message, twice is the truth
        doubt = 0; return told;
      }
    };
  }
  return { position, createClock };
});
