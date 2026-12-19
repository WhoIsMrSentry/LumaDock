/*
 * widgets/notif_badge — Notifications -- app-badge style: Pip's face is the icon, the unread count rides in a hexagon badge top-right.
 * Ported from esplink-mcp-robot src/faces/widgets/notif_badge.py (onboard twin: widgets/notif_badge.cpp).
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { pmod } = LC.prim;

  const F = LC.font(10);
  const BX = 115;                     // hex badge centre + radius, top-right corner
  const BY = 11;
  const R = 10;
  const DING = 1.4;                   // s between "new message" beats (pulse + wink)
  const NOTIF = () => 3;              // notifCount() -> int (PIP_NOTIF, default 3)

  function count(now) {               // unread count; bad data -> 0 (a calm, plain face)
    try {
      const n = Math.trunc(+LC.provider(now, 'notifCount', NOTIF)());
      return Number.isFinite(n) ? Math.max(0, n) : 0;
    } catch (e) {
      return 0;
    }
  }

  function hex(cx, cy, r) {           // flat-top hexagon -> a techy, faceted badge that stays crisp small
    const pts = [];
    for (let k = 0; k < 6; k++) pts.push([cx + r * Math.cos((k * Math.PI) / 3), cy + r * Math.sin((k * Math.PI) / 3)]);
    return pts;
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    const n = count(now);
    if (!n) return;                                              // nothing unread -> plain face
    const ph = pmod(now, DING) / DING;
    if (ph < 0.6) d.polygon(hex(BX, BY, R + (ph / 0.6) * 17), { outline: LC.ACCENT });   // a hex pulse radiates on each beat
    const r = R * (1.0 + 0.22 * Math.max(0.0, 1 - ph / 0.18));   // badge pops on arrival, then settles
    d.polygon(hex(BX, BY, r), { fill: LC.ACCENT });
    d.polygon(hex(BX, BY, r), { outline: 0 });                   // dark rim, sets it off the eye
    const txt = n < 100 ? String(n) : '99+';
    d.text([BX - d.textlength(txt, { font: F }) / 2, BY - 6], txt, { font: F, fill: 0 });
  }

  /** A gentle glance up toward the badge; the wink itself is the `tic` gesture below. */
  function pose(now) {
    if (!count(now)) return [0.0, 0.0, 1.0];
    const look = Math.max(0.0, 1 - pmod(now, DING) / DING / 0.5);
    return [4.0 * look, -2.0 * look, 1.0];
  }

  const tic = [(now) => (count(now) ? 'wink_right' : null), DING];   // wink the near eye each beat

  return LC.widget('notif_badge', { mood: 'neutral', pose, overlay, tic });
});
