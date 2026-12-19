/*
 * moods/angry — Inner-down glare.
 * Ported from esplink-mcp-robot src/faces/moods/angry.py (onboard twin: moods/angry.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { glare } = LC.painters;

  function paint(d, x, y, w, h, r, ir) {   // glare
    glare(d, x, y, w, h, 0.60, ir);
  }

  return LC.mood('angry', { paint });
});
