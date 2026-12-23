'use strict';
// The character's second home: your taskbar (desk-main.cjs, src/ui/desk/). This file is the island's side of it:
//   it sends the character out and calls it back (prefs.desk: Settings, the Now page, a drag, its own menu),
//   it tells the desktop what it looks like and what is going on, many times a second but only when something changed,
//   and while it is out the small island shows the time where the character sat.
(function deskCompanion() {
  /* global mode, visual, islandBounds, text, introFinished, spotifyState, spotifyConnected, setMode, drawSmall:writable */
  const ld = window.ld, api = window.lumadock || {}; if (!api.deskState) return;
  const prefs = () => window.__lumadockPrefs?.() || {}, carried = () => Boolean(window.__lumadockCarried?.());
  const allowed = () => !window.__lumadockAppsOff?.().has('buddy'), wants = () => Boolean(prefs().desk) && allowed();
  const TALKS = { ask: 'warn', error: 'bad', warn: 'warn', battery: 'warn', done: '', timer: '', meeting: '', update: '' }; // live cards it says aloud; titles only
  let where = 'island', since = 0, first = wants(), sent = ''; // island | leaving | desk | coming; first: it was out there when LumaDock closed

  function news() {
    const card = ld.live?.shown; if (!card || !(card.kind in TALKS) || prefs().deskTalk === false) return null;
    return { id: card.id, text: card.title || card.view?.().title || '', tone: TALKS[card.kind] };
  }
  function state() {
    const p = prefs(), who = window.__lumadockCharacter, face = who.decide(), eyes = window.__lumadockEyes?.(), agent = window.__lumadockStatus?.();
    return {
      look: { species: p.species, colors: p.colors, accessories: p.accessories, seasonal: p.seasonal }, size: who.size().buddy, lang: p.lang,
      face: { key: face.key, fx: face.fx }, status: eyes?.color ? { color: eyes.color, blink: Boolean(eyes.blink) } : null,
      music: Boolean(spotifyConnected && spotifyState?.is_playing && p.dance !== false), sleeping: Boolean(window.__lumadockSleeping?.()),
      busy: Boolean(agent && ['running', 'sending'].includes(agent.state)), roam: p.deskWalk !== false, say: news()
    };
  }
  function send() {
    const now = state(), key = JSON.stringify(now); if (key === sent) return;
    sent = key; api.deskState(now);
  }
  window.__lumadockDeskSend = send;
  const want = on => { if (Boolean(prefs().desk) !== on) window.__lumadockTogglePref('desk'); };

  // A game or a film fills the screen: there is no taskbar to stand on, so meanwhile it sits in the island.
  window.__lumadockVisiting = () => where === 'desk' && Boolean(window.__lumadockFullscreenActive);

  setInterval(() => {
    if (!introFinished || window.__lumadockHelloBusy?.()) return;
    // On its way for too long: whatever went wrong, it may not be nowhere.
    if (where === 'leaving' || where === 'coming') { since ||= Date.now(); if (Date.now() - since > 9000 && !window.__lumadockDragging?.()) { since = 0; if (where === 'leaving') want(false); where = 'island'; window.__lumadockBuddyOut(false); } } else since = 0;
    if (carried() || wants()) send();
    if (where === 'island' && wants() && !carried()) { where = 'leaving'; window.__lumadockBuddyOut(true); api.deskOut(first ? 'start' : 'fly'); }
    if (where === 'desk' && !wants()) { where = 'coming'; api.deskHome(); }
    first = false;
  }, 120);

  api.onBuddy?.(kind => { if (kind === 'home') { if (where !== 'island' && where !== 'coming') want(false); where = 'island'; } });
  const MENU = {
    chat: () => ld.pages.open('chat'), open: () => ld.pages.open('home'), roam: () => window.__lumadockTogglePref('deskWalk'),
    studio: () => api.settingsOpen?.('studio'), home: () => want(false), say: () => ld.live?.act()
  };
  api.onDesk?.((kind, what) => {
    if (kind === 'settled') { if (where === 'island') want(true); where = 'desk'; }
    if (kind === 'touch') { window.__lumadockWake?.(); window.__lumadockChime?.(what === 'dizzy' ? 'error' : 'pop'); }
    if (kind === 'menu' && MENU[what]) { MENU[what](); if (['chat', 'open', 'say'].includes(what)) window.__lumadockKeepOpen?.(6000); } // your mouse is far away at the taskbar
  });

  /** For the Now page and the tests. */
  ld.desk = { get out() { return carried(); }, get where() { return where; }, allowed, send: () => want(true), call: () => want(false) };

  // ---- the resting island while nobody is in it: the time ----
  const base = drawSmall;
  drawSmall = function () {
    base(); if (mode !== 'rest' || where === 'island' || !carried() || ld.live?.shown || window.__lumadockRestWords?.()) return;
    const time = new Date().toLocaleTimeString(window.__lumadockLocale?.(prefs().lang) || undefined, { hour: '2-digit', minute: '2-digit' });
    const zones = window.__lumadockNotchZones?.(), x = zones?.active ? (islandBounds.x + zones.notchLeft) / 2 : islandBounds.x + islandBounds.width / 2;
    text(time, x, visual.height / 2 + 4.5, 12.5, 'rgba(244,247,239,.82)', 600, 'center');
  };
})();
