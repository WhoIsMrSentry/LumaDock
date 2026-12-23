/*
 * widgets/sponsor — A thank-you screen -- an inverted GitHub Sponsors QR with Pip's kawaii face -- "sponsor".
 * Ported from esplink-mcp-robot src/faces/widgets/sponsor.py (onboard twin: widgets/sponsor.cpp).
 *
 * A QR linking to https://github.com/sponsors/HamzaYslmn, drawn inverted (lit on the black screen,
 * so the black field is the quiet zone), with the kawaii face resized into the free right half.
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('../../core.js') : root.LumaCharacter;
  const def = LC.register(factory(LC));
  if (isNode) module.exports = def;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (LC) {
  'use strict';
  const { roundedRect, smoothstep, pmod } = LC.prim;
  const { sparkle } = LC.painters;

  // v3 QR (29x29, ECC-M) of https://github.com/sponsors/HamzaYslmn -- one int per row, bit c
  // (LSB = leftmost column) set = a dark module, drawn LIT (inverted) so the black screen is the quiet zone.
  const QR = [
    0x1fc44f7f, 0x104a2741, 0x1754f75d, 0x175ba25d, 0x174b795d, 0x10447a41, 0x1fd5557f,
    0x0018e200, 0x1d3aaff9, 0x0daec02a, 0x0581c0db, 0x12eb1f1f, 0x10c86dec, 0x1fc14a0e,
    0x157ec1f1, 0x158d7a2f, 0x0238967a, 0x0d0a9db1, 0x130dee77, 0x0648b51b, 0x0ff623cb,
    0x0316a700, 0x0359b17f, 0x011a2f41, 0x13fb255d, 0x1027ed5d, 0x1db4985d, 0x16c55441,
    0x0158e57f,
  ];
  const N = QR.length;
  const S = 2;                        // px per module (29*2 = 58, the largest uniform size that fits 64px)
  const QR_PX = N * S;

  /** The code as a sprite, baked once per play and scale/palette (the modules never change). Kept in
   *  now.store rather than LC.memo so every play draws the same call sequence (deterministic). */
  function qrSprite(now) {
    const st = now.store;
    if (st.qr && st.qrKey === LC.FRAME.key) return st.qr;
    const im = LC.newImage('1', [QR_PX, QR_PX], 0, { persistent: true });
    for (let r = 0; r < N; r++) {
      const bits = QR[r];
      for (let c = 0; c < N; c++) {
        if ((bits >>> c) & 1) {
          const px = c * S;
          const py = r * S;
          im.draw.rectangle([px, py, px + S - 1, py + S - 1], { fill: 1 });   // inverted: dark module = LIT pixel
        }
      }
    }
    st.qr = im;
    st.qrKey = LC.FRAME.key;
    return im;
  }

  /** Pip's kawaii mood resized to the right -- excited, eyeing the QR, glancing at you now and then. */
  function kawaiiFace(d, W, H, now) {
    const cx = W - 28;
    const cy = Math.floor(H / 2);
    const ew = 22;
    const eh = 22;
    const gap = 8;
    // gaze: mostly left at the QR with an excited side-to-side dart; a brief eye-contact glance to centre
    const contact = smoothstep(Math.max(0.0, 1.0 - Math.abs(pmod(now, 5.5) - 4.7) / 0.5));   // 0 = at the QR, 1 = at you
    const sway = Math.sin(now * 4.0) * 4.0 + Math.sin(now * 13.0) * 1.0;                     // side-to-side + a tremor
    const gx = Math.max(-10.0, Math.min(0.0, (-6.0 + sway) * (1.0 - contact)));             // left by default
    const bob = -Math.abs(Math.sin(now * 6.0)) * 2.0;                                        // little excited hops
    const ph = pmod(now, 3.4) / 3.4;                                                         // blink once per cycle
    const oh = ph < 0.93 ? 1.0 : 1.0 - Math.sin(((ph - 0.93) / 0.07) * Math.PI);
    const h = Math.max(3.0, eh * oh);
    const half = Math.floor((ew + gap) / 2);
    for (const ecx of [cx - half, cx + half]) {                                              // two round eyes, moved by the gaze
      const ex = ecx - ew / 2 + gx;
      const ey = cy - h / 2 + bob;
      roundedRect(d, ex, ey, ew, h, 7, 1);
      for (let i = 0; i < 3; i++) {                                                          // rosy blush hatch under it
        const bx = ex + 5 + i * 4;
        d.line([bx, cy + eh / 2 + 4, bx + 3, cy + eh / 2 + 9], { fill: 1, width: 1 });
      }
    }
    for (const [fx, fy, base, off] of [[cx + 24, cy - 16, 3, 0.0], [cx, cy - 20, 2, 2.1], [cx - 22, cy - 16, 2, 4.0]]) {
      const s = base * (0.55 + 0.45 * Math.sin(now * 8.0 + off));                            // excited twinkle pulse
      if (s > base * 0.5) sparkle(d, fx, fy, s);                                             // ... that winks on and off
    }
  }

  function overlay(d, W, H, now, ox = 0, oy = 0) {
    d.rectangle([0, 0, W - 1, H - 1], { fill: 0 });              // black field -- doubles as the dark quiet zone
    const o = Math.floor((H - QR_PX) / 2);                       // centre the code in the 64px height
    LC.prim.frame(d).paste(qrSprite(now), [o, o]);
    kawaiiFace(d, W, H, now);                                    // Pip's kawaii face, resized to the right
  }

  // mood is hidden under the full-screen QR; matches the kawaii face the overlay draws
  return LC.widget('sponsor', { mood: 'kawaii', overlay });
});
