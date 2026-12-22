/*
 * What the character looks like: species, four colours, six accessory slots and the size.
 * One model for the island (island.js), the Character Studio (settings window) and the tests; no drawing here.
 *
 *   prefs.species       'robo' | 'owl' | 'cat' | 'fox' | 'penguin' | 'slime'
 *   prefs.colors        { [species]: { body, eye, accent, glow } } — only what differs from the species' own colours,
 *                       so every character keeps its own paint when you switch
 *   prefs.accessories   { head, face, neck, hand, back, aura } — shared: the clothes stay on when you switch
 *   prefs.charSize      'S' | 'M' | 'L' | 'XL'
 *   prefs.seasonal      a seasonal hat on special days, only while the head is free
 */
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const LC = isNode ? require('./core.js') : (root.LumaCharacter = root.LumaCharacter || {});
  const acc = isNode ? require('./accessories.js') : LC.accessories;
  const species = isNode ? require('./species.js') : LC.species;
  const api = factory(acc, species);
  LC.look = api;
  if (isNode) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (acc, species) {
  'use strict';

  const SIZES = Object.freeze(['S', 'M', 'L', 'XL']);
  // small: the resting and compact island (it only has so much room); stage: the Now page, in px; buddy: outside the island
  const SIZE = Object.freeze({
    S: Object.freeze({ small: 0.88, stage: 118, buddy: 96 }),
    M: Object.freeze({ small: 1, stage: 140, buddy: 128 }),
    L: Object.freeze({ small: 1.1, stage: 160, buddy: 160 }),
    XL: Object.freeze({ small: 1.2, stage: 178, buddy: 192 }),
  });
  const COLOR_KEYS = Object.freeze(['body', 'eye', 'accent', 'glow']);

  const isHex = (v) => /^#[0-9a-f]{6}$/i.test(String(v || '').trim());
  const hex = (v) => (isHex(v) ? String(v).trim().toLowerCase() : '');
  const speciesId = (id) => (species.SPECIES_META[id] ? id : 'robo');

  /** Only known slots and items; 'none' is left out. */
  function cleanAccessories(value) {
    const out = {};
    for (const slot of Object.keys(acc.SLOTS)) {
      const item = value && value[slot];
      if (item && item !== 'none' && acc.SLOTS[slot].includes(item)) out[slot] = item;
    }
    return out;
  }

  /** Only real colours, and only where they differ from the species' own. */
  function cleanColors(value) {
    const out = {};
    for (const id of species.SPECIES_LIST) {
      const own = species.SPECIES_META[id], set = value && value[id], mine = {};
      if (!set || typeof set !== 'object') continue;
      for (const key of COLOR_KEYS) {
        const c = hex(set[key]);
        if (c && c !== (key === 'glow' ? '' : own[key])) mine[key] = c;
      }
      if (Object.keys(mine).length) out[id] = mine;
    }
    return out;
  }

  /** A complete, valid look from whatever is stored. */
  function normalize(prefs) {
    const p = prefs || {};
    return {
      species: speciesId(p.species),
      colors: cleanColors(p.colors),
      accessories: cleanAccessories(p.accessories),
      charSize: SIZES.includes(p.charSize) ? p.charSize : 'M',
      seasonal: p.seasonal !== false,
    };
  }

  // Before the Studio Robo had one outfit, a body and an eye colour, chosen from these lists or as #hex.
  const OLD_EYES = { mint: '#00e5ff', white: '#f0f8ff', teal: '#38f8b2', pink: '#ff5ca8', purple: '#b87aff', gold: '#ffd23f' };
  const OLD_BODIES = { cloud: '#f2f7ff', mint: '#e8fff8', ice: '#e6f4ff', rose: '#fff0f6', classic: '#334458', night: '#1d2432', cobalt: '#234b85', purple: '#4d3382', magenta: '#822970', gold: '#a87e2b' };
  const OLD_OUTFITS = { hat: ['head', 'halo'], shades: ['face', 'sunglasses'], headphones: ['head', 'headphones'], horns: ['head', 'horns'], crown: ['head', 'crown'] };

  /** Stored preferences of an older version → the new fields (the old ones disappear). */
  function migrate(saved) {
    const p = { ...(saved || {}) };
    if ('body' in p || 'eye' in p) {
      const body = hex(p.body) || OLD_BODIES[p.body] || '', eye = hex(p.eye) || OLD_EYES[p.eye] || '';
      // his antenna and ears used to follow the eyes
      p.colors = { ...(p.colors || {}), robo: { ...(body && { body }), ...(eye && { eye, accent: eye }), ...(p.colors?.robo || {}) } };
      delete p.body; delete p.eye;
    }
    if ('outfit' in p) {
      const [slot, item] = OLD_OUTFITS[p.outfit] || [];
      if (slot && !p.accessories?.[slot]) p.accessories = { ...(p.accessories || {}), [slot]: item };
      delete p.outfit;
    }
    delete p.speciesColor;
    return p;
  }

  // ---- colours ----
  function rgb(c) { const n = parseInt(hex(c).slice(1) || 'ffffff', 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const toHex = (v) => '#' + v.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, k) => { const x = rgb(a), y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * k)); };
  /** The darker side of a body colour: light bodies get a cool, coloured shade instead of grey. */
  function shade(body) {
    for (const p of PALETTES) if (p.body === body && p.body2) return p.body2;
    const [r, g, b] = rgb(body), light = (r * 299 + g * 587 + b * 114) / 255000;
    return light > 0.72 ? mix(mix(body, '#5b7fb0', 0.16), toHex([r * r / 255, g * g / 255, b * b / 255]), 0.55) : mix(body, '#05070d', 0.46);
  }

  /** Every colour the drawing needs for one species. */
  function colours(prefs, id) {
    const key = speciesId(id || prefs?.species), own = species.SPECIES_META[key], set = cleanColors(prefs?.colors)[key] || {};
    const body = set.body || own.body, eye = set.eye || own.eye;
    return { body, body2: set.body ? shade(set.body) : own.body2, eye, accent: set.accent || own.accent, glow: set.glow || eye };
  }

  // Ready-made combinations; the last four are for a season but always there.
  const palette = (id, body, eye, accent, glow, body2, season) => Object.freeze({ id, body, body2, eye, accent, glow: glow || eye, ...(season && { season }) });
  const PALETTES = Object.freeze([
    palette('cloud', '#f2f7ff', '#00e5ff', '#00e5ff', '', '#b8cce4'),
    palette('graphite', '#3a4657', '#f0f8ff', '#ffb35c', '#8fb8ff', '#1b2430'),
    palette('midnight', '#4d3382', '#b87aff', '#ff5ca8', '', '#241642'),
    palette('cobalt', '#234b85', '#38f8b2', '#ffd23f', '', '#11274a'),
    palette('sakura', '#fff0f6', '#ff5ca8', '#ff85b3', '', '#f2b6d2'),
    palette('lavender', '#d9ccff', '#7a5cff', '#ffb3e6', '#a48bff', '#a392dd'),
    palette('matcha', '#c6e3a0', '#2f6b3a', '#ffcf6b', '#8fd65a', '#84ab62'),
    palette('lagoon', '#1f8a8c', '#e4fff8', '#ffb35c', '#5ff0e0', '#0d4a52'),
    palette('coral', '#ff8f70', '#fff6d8', '#38d6c4', '#ffb38a', '#c4503a'),
    palette('honey', '#f4c152', '#4a2c0a', '#ff7a3c', '#ffe08a', '#b87a1c'),
    palette('neon', '#1a1c24', '#38f8b2', '#ff2a85', '', '#0b0c12'),
    palette('royal', '#8a1f3d', '#ffd23f', '#ffd23f', '', '#450d20'),
    palette('spring', '#ffd3e2', '#3fa35b', '#ffe066', '#9be8a8', '#e59ab8', 'spring'),
    palette('summer', '#35c3e8', '#fffbe0', '#ffd23f', '#ffe98a', '#1677a5', 'summer'),
    palette('halloween', '#35234a', '#ff9a1f', '#a6e22e', '', '#170d24', 'autumn'),
    palette('winter', '#d8323f', '#ffffff', '#3fbf6b', '#ffd9d9', '#7d1420', 'winter'),
  ]);

  // ---- seasons ----
  /** The hat of today, or '' on an ordinary day. */
  function seasonHat(date = new Date()) {
    const m = date.getMonth() + 1, d = date.getDate();
    if (m === 12 && d <= 26) return 'santa';
    if ((m === 12 && d === 31) || (m === 1 && d === 1)) return 'party';
    if (m === 10 && d >= 24) return 'witch';
    return '';
  }

  /** What the character really wears today. */
  function wearing(prefs, date) {
    const on = cleanAccessories(prefs?.accessories);
    if (!on.head && prefs?.seasonal !== false) { const hat = seasonHat(date); if (hat) on.head = hat; }
    return on;
  }

  return { SIZES, SIZE, COLOR_KEYS, PALETTES, isHex, mix, shade, normalize, migrate, colours, seasonHat, wearing };
});
