'use strict';
// Every option of LumaDock, once: the Settings window draws its pages from this list (pages/options.js), the island checks
// each value with it (settings-bridge-ui.js) and the tests read it. Texts: options.items.<key> in src/locales.
// How the character looks is not in here: that is character/look.js and the Character Studio.
//
//   { key, type, icon, values?, store?, only?, needs?, demo? }
//   type:  toggle | choice (values) | colour | text      store: 'prefs' (default) | 'sleep' | 'login' | 'extras'
//   only:  shown on these systems                        needs: [other option, value it must have]
//   demo:  what the character shows when you change it
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LumaOptions = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const toggle = (key, icon, more) => ({ key, type: 'toggle', icon, ...more });
  const choice = (key, icon, values, more) => ({ key, type: 'choice', icon, values, ...more });

  /** Page → groups → options. A group with `custom` is drawn by the page itself (shortcuts, tests, badges, …), `only` as above. */
  const PAGES = {
    character: [
      { id: 'lights', custom: true, items: ['lightBusy', 'lightDone', 'lightError'].map(key => ({ key, type: 'colour', icon: 'palette', demo: 'lights' })) },
      { id: 'life', items: [
        toggle('faces', 'smile', { demo: 'faces' }), toggle('blink', 'eye', { demo: 'blink' }), toggle('dance', 'music', { demo: 'dance' }),
        toggle('startup', 'wave', { demo: 'hello' }), toggle('hunger', 'battery', { demo: 'hunger' })] },
      { id: 'desk', items: [toggle('desk', 'monitor'), toggle('deskWalk', 'walk', { needs: ['desk', true] }), toggle('deskTalk', 'chat', { needs: ['desk', true] })] },
      { id: 'sleep', items: [
        toggle('sleep', 'moon', { store: 'sleep', demo: 'sleep' }), choice('sleepMin', 'clock', [5, 10, 30], { needs: ['sleep', true], demo: 'sleep' })] },
      { id: 'badges', custom: true, items: [] }
    ],
    general: [
      { id: 'app', items: [
        choice('lang', 'translate', ['en', 'tr'], { now: true }), choice('theme', 'sun', ['system', 'light', 'dark'], { store: 'window' }),
        toggle('login', 'power', { store: 'login' })] },
      { id: 'sound', items: [toggle('headphones', 'headphones', { only: ['win32'] })] },
      { id: 'permissions', custom: true, only: ['darwin'], items: [] },
      { id: 'shortcuts', custom: true, items: [] },
      { id: 'tests', custom: true, items: [toggle('notchSim', 'monitor')] },
      { id: 'more', custom: true, items: [] }
    ],
    island: [
      { id: 'look', items: [
        choice('islandStyle', 'layers', ['aurora', 'glass', 'obsidian']), choice('speed', 'bolt', ['fast', 'normal']),
        toggle('appAnim', 'transition'), toggle('weatherFx', 'weather'), toggle('confetti', 'party', { demo: 'confetti' })] },
      { id: 'place', items: [
        choice('alignment', 'alignTop', ['left', 'center', 'right']), choice('displayIndex', 'monitor', null), choice('topOffset', 'offset', [0, 8, 18, 28]),
        toggle('menuBarFit', 'layers', { only: ['darwin'] }), toggle('haptics', 'wave', { only: ['darwin'] })] },
      { id: 'fullscreen', items: [toggle('fullscreenHide', 'expand'), toggle('fullscreenQuiet', 'mute', { needs: ['fullscreenHide', false] })] },
      { id: 'now', items: [
        { key: 'city', type: 'text', icon: 'weather', store: 'extras', max: 80 }, { key: 'calendarUrl', type: 'text', icon: 'calendar', store: 'extras', max: 2000 }] }
    ],
    notify: [
      { id: 'cards', items: [
        toggle('peek', 'layers', { demo: 'peek' }), toggle('peekSong', 'music', { needs: ['peek', true] }), toggle('peekAi', 'bot', { needs: ['peek', true] }),
        choice('peekTime', 'clock', ['short', 'normal', 'long'], { needs: ['peek', true], demo: 'peek' })] },
      { id: 'alerts', items: [
        toggle('chimes', 'speaker', { demo: 'chimes' }), toggle('notify', 'bell'), choice('warnAt', 'gauge', [70, 80, 90, 0]),
        toggle('batteryWarn', 'battery'), toggle('focusDnd', 'focus')] },
      { id: 'gauges', items: [toggle('volumeHud', 'speaker'), toggle('miniHud', 'cpu')] }
    ]
  };
  const ALL = Object.entries(PAGES).flatMap(([page, groups]) => groups.flatMap(g => g.items.map(o => ({ store: 'prefs', ...o, page, group: g.id }))));
  const BY_KEY = new Map(ALL.map(o => [o.key, o]));

  const LIGHTS = {
    classic: ['#ff9a1f', '#22e05a', '#ff3b3b'],
    soft: ['#ffc27a', '#8ef0a8', '#ff8a8a'],
    contrast: ['#ffb000', '#3d9bff', '#ff5ac8']
  };
  const SWATCHES = {
    lightBusy: ['#ff9a1f', '#ffb000', '#ffd23f', '#ff6b9d', '#c9a7ff', '#00e5ff'],
    lightDone: ['#22e05a', '#38f8b2', '#c6e994', '#00e5ff', '#3d9bff', '#ffffff'],
    lightError: ['#ff3b3b', '#ff8a8a', '#e11d48', '#ff6b00', '#ff5ac8', '#b04bff']
  };

  /** The value as LumaDock keeps it, or undefined when it is not a value for this option. */
  function check(key, value) {
    const o = BY_KEY.get(key); if (!o || o.store === 'window') return undefined;
    if (o.type === 'toggle') return typeof value === 'boolean' ? value : undefined;
    if (o.type === 'colour') return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
    if (key === 'displayIndex') return Number.isInteger(value) && value >= -1 && value < 16 ? value : undefined;
    if (o.type === 'choice') return o.values.includes(value) ? value : undefined;
    if (typeof value !== 'string' || value.length > o.max) return undefined;
    const text = value.trim();
    if (key === 'calendarUrl') return !text || /^(https|webcal):\/\/\S+$/i.test(text) ? text : undefined;
    return text;
  }

  // ---------------------------------------------------------------- keyboard shortcuts
  // The first ones have a row each, the page shortcuts are folded away. The defaults live in extras-main.cjs.
  const SHORTCUTS = { main: ['command', 'snip', 'pin', 'shield', 'hide', 'sticky'], pages: ['home', 'spotify', 'claude', 'focus', 'clips', 'note', 'github', 'weather'] };
  const NAMED = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', '+': 'Plus' };
  /** A pressed key combination as Electron writes it ("CommandOrControl+Alt+K"); '' while only Ctrl, Alt, … are down or the key cannot be used. */
  function accelerator(e) {
    const mods = [(e.ctrlKey || e.metaKey) && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
    // Letters and digits by position: Alt and Shift change what the key would type.
    const key = /^(Key[A-Z]|Digit\d)$/.test(e.code || '') ? e.code.slice(-1) : NAMED[e.key] || (/^F([1-9]|1[0-2])$/.test(e.key) || ['Tab', 'Home', 'End', 'PageUp', 'PageDown', 'Insert'].includes(e.key) ? e.key : '');
    return key && (e.ctrlKey || e.metaKey || e.altKey) ? [...mods, key].join('+') : '';
  }
  const KEYCAPS = { CommandOrControl: ['Ctrl', '⌘'], Alt: ['Alt', '⌥'], Shift: ['Shift', '⇧'], Super: ['Win', '⌃'], Up: '↑', Down: '↓', Left: '←', Right: '→', Plus: '+' };
  /** "CommandOrControl+Alt+K" → ['Ctrl', 'Alt', 'K'] */
  const keycaps = (acc, mac = false) => String(acc || '').split('+').filter(Boolean).map(k => (Array.isArray(KEYCAPS[k]) ? KEYCAPS[k][mac ? 1 : 0] : KEYCAPS[k] || k));

  /** What the test buttons on the General page make the island do. */
  const TESTS = ['hello', 'bye', 'busy', 'question', 'done', 'error', 'music', 'focus', 'clear'];

  return { PAGES, ALL, LIGHTS, SWATCHES, SHORTCUTS, TESTS, get: key => BY_KEY.get(key), check, accelerator, keycaps };
});
