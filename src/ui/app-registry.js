'use strict';
// The one list of LumaDock apps. Every surface (Tools launcher, home widgets, shortcuts, command palette,
// Settings → Apps, compact live activities) reads apps from here instead of keeping its own copy.
//
//   ld.apps.register({ id, name, icon, canvasIcon, tint, section, group, view | run, key, status, live, order })
//   ld.apps.list({ section, group, includeDisabled })   ld.apps.get(id)   ld.apps.byKey(key)   ld.apps.open(id)
//
// section: where it lives in the island ('media' | 'ai' | 'shelf' | 'tools' | 'system').
// group:   for the Tools launcher ('dev' | 'screen' | 'everyday').
// name/status/tint/live may be functions: they are read when drawn, so they can follow live state and language.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.ld ||= {}).apps = api.createRegistry({
    navigate: view => root.setView?.(view),
    disabled: () => root.__lumadockAppsOff?.() || new Set()
  });
})(typeof window !== 'undefined' ? window : globalThis, () => {
  const SECTIONS = ['media', 'ai', 'shelf', 'tools', 'system'];
  const GROUPS = ['dev', 'screen', 'everyday'];
  const read = v => (typeof v === 'function' ? v() : v);

  function createRegistry({ navigate = () => {}, disabled = () => new Set() } = {}) {
    const apps = new Map();
    let seq = 0;

    function register(def) {
      if (!def || typeof def.id !== 'string' || !def.id) throw new Error('app needs an id');
      if (apps.has(def.id)) throw new Error(`app "${def.id}" is already registered`);
      if (def.section && !SECTIONS.includes(def.section)) throw new Error(`app "${def.id}": unknown section "${def.section}"`);
      if (def.group && !GROUPS.includes(def.group)) throw new Error(`app "${def.id}": unknown group "${def.group}"`);
      if (!def.view && typeof def.run !== 'function') throw new Error(`app "${def.id}" needs a view or run()`);
      const app = { section: 'tools', order: 100, canDisable: true, aliases: [], ...def, seq: seq++ };
      apps.set(app.id, app);
      return app;
    }

    const resolve = id => apps.get(id) || [...apps.values()].find(a => a.aliases.includes(id)) || null;
    const isEnabled = id => { const a = resolve(id); return Boolean(a) && (!a.canDisable || !disabled().has(a.id)); };
    // Section, then Tools group, then the app's own order (registration order breaks ties).
    const rank = (list, value) => (value ? list.indexOf(value) : -1);
    const sort = list => list.sort((a, b) => (rank(SECTIONS, a.section) - rank(SECTIONS, b.section))
      || (rank(GROUPS, a.group) - rank(GROUPS, b.group)) || (a.order - b.order) || (a.seq - b.seq));

    function list({ section, group, includeDisabled = false } = {}) {
      return sort([...apps.values()].filter(a =>
        (!section || a.section === section) && (!group || a.group === group) && (includeDisabled || isEnabled(a.id))));
    }

    /** A plain snapshot for drawing: functions resolved now. */
    function view(id) {
      const a = resolve(id);
      if (!a) return null;
      let status = '';
      try { status = String(read(a.status) ?? ''); } catch { status = ''; }
      return { id: a.id, name: String(read(a.name) ?? a.id), icon: a.icon, canvasIcon: a.canvasIcon || a.icon, tint: read(a.tint) || '#c6e994',
        status, section: a.section, group: a.group || '', key: a.key || `${a.id}App`, view: a.view || '' };
    }

    function open(id, ...args) {
      const a = resolve(id);
      if (!a || !isEnabled(a.id)) return false;
      if (typeof a.run === 'function') a.run(...args); else navigate(a.view, ...args);
      return true;
    }

    /** Live activity of an app for the compact island, or null. */
    function live(id) {
      const a = resolve(id);
      if (!a || typeof a.live !== 'function' || !isEnabled(a.id)) return null;
      try { return a.live() || null; } catch { return null; }
    }

    return {
      SECTIONS, GROUPS, register, list, view, open, live, isEnabled,
      get: id => resolve(id),
      byKey: key => [...apps.values()].find(a => (a.key || `${a.id}App`) === key) || null,
      byView: v => [...apps.values()].find(a => a.view === v) || null,
      ids: () => sort([...apps.values()]).map(a => a.id)
    };
  }

  return { createRegistry, SECTIONS, GROUPS };
});
