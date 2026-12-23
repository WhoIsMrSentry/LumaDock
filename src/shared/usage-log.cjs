'use strict';
// What Claude Code used, per day and per project. No screen and no files in here: tests read it.
//
// Claude Code reports a running total per session (its own estimate, at API prices). What counts for a day is how
// much that total grew. A total that got smaller started again at zero.
const KEEP_DAYS = 35, MAX_SESSIONS = 80, MAX_PROJECTS = 40;
const FIELDS = ['cost', 'added', 'removed'];

/** The day on this computer's clock: 2026-12-22. */
const dayOf = at => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const amount = v => (Number.isFinite(v) && v >= 0 && v < 1e9 ? v : 0);
const isObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function createUsageLog({ read = () => null, write = () => {}, now = Date.now } = {}) {
  let days = {}, last = {};
  const saved = read();
  if (isObject(saved)) {
    for (const [day, d] of Object.entries(isObject(saved.days) ? saved.days : {})) {
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || !isObject(d)) continue;
      days[day] = { cost: amount(d.cost), added: amount(d.added), removed: amount(d.removed), projects: Object.fromEntries(Object.entries(isObject(d.projects) ? d.projects : {}).slice(0, MAX_PROJECTS).map(([name, cost]) => [name, amount(cost)])) };
    }
    for (const [id, s] of Object.entries(isObject(saved.last) ? saved.last : {})) if (isObject(s)) last[id] = { cost: amount(s.cost), added: amount(s.added), removed: amount(s.removed), at: amount(s.at) || 0 };
  }
  function tidy() {
    const oldest = dayOf(now() - KEEP_DAYS * 86400000);
    for (const day of Object.keys(days)) if (day < oldest) delete days[day];
    const ids = Object.keys(last); if (ids.length > MAX_SESSIONS) for (const id of ids.sort((a, b) => last[b].at - last[a].at).slice(MAX_SESSIONS)) delete last[id];
  }
  return {
    /** The totals of a session so far. True when something was added. */
    record({ session, project = '', cost, added, removed, ageMs = 0 }) {
      const id = String(session || '').slice(0, 80); if (!id || !Number.isFinite(cost)) return false;
      const total = { cost: amount(cost), added: amount(added), removed: amount(removed) };
      // New to us, but it began before today: what it used until now belongs to days we did not see.
      if (!last[id] && ageMs > 0 && dayOf(now() - ageMs) !== dayOf(now())) { last[id] = { ...total, at: now() }; tidy(); write({ days, last }); return false; }
      const before = last[id] || { cost: 0, added: 0, removed: 0 };
      const grew = Object.fromEntries(FIELDS.map(f => [f, total[f] >= before[f] ? total[f] - before[f] : total[f]]));
      last[id] = { ...total, at: now() };
      if (FIELDS.every(f => !grew[f])) return false;
      const day = (days[dayOf(now())] ||= { cost: 0, added: 0, removed: 0, projects: {} });
      for (const f of FIELDS) day[f] += grew[f];
      const name = String(project || '').slice(0, 60);
      if (name && grew.cost && (Object.hasOwn(day.projects, name) || Object.keys(day.projects).length < MAX_PROJECTS)) day.projects[name] = (day.projects[name] || 0) + grew.cost;
      tidy(); write({ days, last }); return true;
    },
    /** The last seven days, today last, and where it went. */
    view() {
      const today = new Date(now()), projects = new Map(), week = [];
      for (let i = 6; i >= 0; i--) {
        const key = dayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i, 12).getTime()), d = days[key];
        week.push({ day: key, cost: d?.cost || 0, added: d?.added || 0, removed: d?.removed || 0 });
        for (const [name, cost] of Object.entries(d?.projects || {})) projects.set(name, (projects.get(name) || 0) + cost);
      }
      return { week, total: week.reduce((sum, d) => sum + d.cost, 0), projects: [...projects].map(([name, cost]) => ({ name, cost })).sort((a, b) => b.cost - a.cost).slice(0, 3) };
    }
  };
}

module.exports = { createUsageLog, dayOf, KEEP_DAYS };
