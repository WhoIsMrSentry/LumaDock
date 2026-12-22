'use strict';
// Weather with the next event from your calendar, and clocks around the world with a slider to plan a call.
(function weatherPage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html } = ld, raw = html.raw, L = ld.toolLogic, api = window.lumadock;
  const ZONES = [['istanbul', 'Europe/Istanbul'], ['london', 'Europe/London'], ['newyork', 'America/New_York'], ['tokyo', 'Asia/Tokyo'], ['berlin', 'Europe/Berlin'], ['sanfrancisco', 'America/Los_Angeles']];
  let shift = 0, editing = false, city = null, calendar = '', minute = -1;
  const loc = () => window.__lumadockLocale?.();

  function event() {
    const e = window.__lumadockCalendarRaw?.();
    if (!e) return calendar ? P.row({ icon: 'calendar', title: P.$('noEvent') }) : P.row({ icon: 'calendar', title: P.$('noCalendar'), sub: P.$('noCalendarText'), act: 'calendar' });
    const start = new Date(e.start), soon = Math.round((e.start - Date.now()) / 60000), today = start.toDateString() === new Date().toDateString();
    const when = e.allDay ? P.$('allDay') : soon <= 0 ? P.$('now') : soon < 60 ? P.ago(e.start) : start.toLocaleString(loc(), { ...(today ? {} : { weekday: 'long' }), hour: '2-digit', minute: '2-digit' });
    return P.row({ icon: 'calendar', tint: '#ff9a9e', title: e.title || P.$('event'), sub: when, trail: e.url ? raw(html`<button type="button" class="ld-btn ld-btn--sm ld-btn--primary" data-act="join">${P.$('join')}</button>`) : '' });
  }
  function weather() {
    const w = window.__lumadockWeather?.();
    if (!w) return html`${city === null ? P.loading() : city ? P.empty('cloud', P.$('failed', { city }), P.$('failedText')) : P.empty('weather', P.$('noCity'), P.$('noCityText'))}${event()}`;
    const day = d => { const at = new Date(`${d}T12:00:00`); return at.toDateString() === new Date().toDateString() ? P.$('today') : at.toLocaleDateString(loc(), { weekday: 'long' }); };
    const detail = (icon, label, value) => (value === null || value === undefined ? '' : raw(html`<span title="${label}"><ld-icon name="${icon}" size="14"></ld-icon>${value}</span>`));
    return html`<div class="we-top"><ld-icon class="we-icon" name="${L.sky(w.code, !w.day)}" size="58"></ld-icon><b class="ld-num">${w.temp}°</b><div class="we-text"><h3>${w.place}</h3><p>${P.$('sky.' + sky(w.code))} · ${P.$('feels', { temp: w.feelsLike })}</p><div class="we-detail">${detail('drop', P.$('humidity'), w.humidity === null ? null : ld.num.pct(w.humidity))}${detail('wind', P.$('wind'), w.wind === null ? null : `${w.wind} km/h`)}</div></div></div>
      <div class="we-days">${(w.forecast || []).slice(0, 4).map(d => raw(html`<div><span>${day(d.date)}</span><ld-icon name="${L.sky(d.code)}" size="22"></ld-icon><b class="ld-num">${d.max}°</b><small class="ld-num">${d.min}°</small></div>`))}</div>${event()}`;
  }
  const sky = code => ({ sun: 'clear', weather: 'partly', cloud: 'cloudy', rain: 'rain', snow: 'snow', thunder: 'thunder' })[L.sky(code)];
  function clocks() {
    const now = new Date(Date.now() + shift * 3600000), day = (d, zone) => d.toLocaleDateString('en-CA', zone ? { timeZone: zone } : {}), here = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return html`<div class="we-zones">${ZONES.map(([id, zone]) => {
      const hour = Number(now.toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit' }).slice(0, 2)), night = hour < 7 || hour >= 20, apart = Math.round((Date.parse(day(now, zone)) - Date.parse(day(now))) / 86400000);
      return raw(html`<div class="${zone === here ? 'is-here' : ''}"><ld-icon name="${night ? 'moon' : 'sun'}" size="17"></ld-icon><div><span>${P.$('zone.' + id)}</span><small>${apart ? P.$(apart > 0 ? 'dayAfter' : 'dayBefore') : zone === here ? P.$('here') : ' '}</small></div><b class="ld-num">${now.toLocaleTimeString(loc(), { timeZone: zone, hour: '2-digit', minute: '2-digit' })}</b></div>`);
    })}</div>`;
  }
  const P = ld.toolPage({
    view: 'weather', tabs: ['weather', 'clocks'], data: ['weather'],
    tools: () => (P.tab === 'weather' && (city || window.__lumadockWeather?.()) ? html`${P.btn('refresh', 'refresh', P.t('common.refresh'))}${P.btn('edit', editing ? 'close' : 'edit', P.$(editing ? 'cancel' : 'changeCity'))}` : ''),
    fieldKey: () => editing || city === '',
    field: () => (P.tab === 'weather' && (editing || city === '') ? html`<form class="ld-inline" data-form="city"><input class="ld-input ld-grow" name="city" maxlength="80" required value="${city || ''}" placeholder="${P.$('cityHint')}" aria-label="${P.$('changeCity')}"><button class="ld-btn ld-btn--primary">${P.t('common.save')}</button></form>` : ''),
    panel: () => (P.tab === 'clocks' ? clocks() : weather()),
    bar: () => (P.tab === 'clocks' ? html`<span>${P.$('plan')}</span><ld-slider data-on="shift" min="-12" max="12" step="1" value="${shift}" label="${P.$('plan')}" style="flex:1"></ld-slider><b class="ld-num" data-shift>${shiftText()}</b>${P.btn('now', 'reset', P.$('backToNow'), { off: !shift })}` : ''),
    inputs: { shift: v => { shift = Number(v); P.el.bar.querySelector('[data-shift]').textContent = shiftText(); P.el.panel.innerHTML = clocks(); } }, picks: { shift: v => { shift = Number(v); } },
    enter: () => { P.ask('extrasConfig', {}).then(r => { city = r.config?.city || ''; calendar = r.config?.calendarUrl || ''; if (!window.__lumadockWeather?.() && city) window.__lumadockRefreshInfo?.(); P.update(); }); },
    leave: () => { editing = false; shift = 0; },
    tick: () => { const m = new Date().getMinutes(); if (m !== minute) { minute = m; P.update(); } },
    acts: {
      refresh: () => window.__lumadockRefreshInfo?.(), edit: () => { editing = !editing; setTimeout(() => P.focus(), 0); }, now: () => { shift = 0; },
      join: () => { const url = window.__lumadockCalendarRaw?.()?.url; if (url) api.openExternalUrl(url); }, calendar: () => { api.settingsOpen('general'); }
    },
    forms: {
      city: async v => {
        const r = await P.get('extrasConfig', { city: v.city.trim() }); if (!r) return;
        city = r.config.city; editing = false; await window.__lumadockRefreshInfo?.();
        if (!window.__lumadockWeather?.()) { editing = true; P.say(P.$('cityUnknown', { city }), true); }
      }
    },
    css: `
.we-top{display:flex;align-items:center;gap:18px;flex:none;padding:0 6px}.we-icon{color:#ffd470;--stroke:1.4}.we-top>b{font-size:58px;line-height:1;font-weight:var(--ld-fw-semibold);letter-spacing:-.05em;color:var(--ld-text-strong)}.we-text{min-width:0}.we-text h3{font-size:var(--ld-fs-xl);color:var(--ld-text-strong);line-height:1.2}.we-text p{color:var(--ld-text-2);font-size:var(--ld-fs-sm)}
.we-detail{display:flex;gap:14px;margin-top:3px;color:var(--ld-text-3);font-size:var(--ld-fs-xs)}.we-detail span{display:flex;align-items:center;gap:5px}
.we-days{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:8px;margin:14px 0 10px;flex:none}.we-days>div{display:flex;align-items:center;gap:8px;min-width:0;height:44px;padding:0 13px;border-radius:var(--ld-radius-md);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1);font-size:var(--ld-fs-sm)}.we-days span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--ld-text-2)}.we-days ld-icon{color:#ffd470}.we-days b{color:var(--ld-text-strong)}.we-days small{color:var(--ld-text-3)}
.tk-weather .tk-panel>ld-row{margin-top:auto}
.we-zones{display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:1fr;gap:8px;flex:1}.we-zones>div{display:flex;align-items:center;gap:13px;padding:0 17px;border-radius:var(--ld-radius-md);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1)}.we-zones>div>div{flex:1;min-width:0;display:flex;flex-direction:column}.we-zones span{font-weight:var(--ld-fw-semibold);color:var(--ld-text-strong);line-height:1.25}.we-zones small{font-size:var(--ld-fs-xs);color:var(--ld-text-3)}.we-zones b{font-size:var(--ld-fs-xl);color:var(--ld-text-strong);letter-spacing:-.02em}.we-zones ld-icon{color:#ffd470}.we-zones ld-icon[name=moon]{color:#8ab4ff}.we-zones .is-here{box-shadow:inset 0 0 0 1px var(--ld-accent-line)}
.tk-weather .tk-bar b{min-width:52px;text-align:right;color:var(--ld-text-strong)}`
  });
  const shiftText = () => (shift ? P.$('hours', { count: (shift > 0 ? '+' : '−') + Math.abs(shift) }) : P.$('now'));
})();
