'use strict';
// System: processor, memory, disk and graphics, what moves over the network, the programs that need the most
// memory, and a connection check with a speed test.
(function netPage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html, data } = ld, raw = html.raw, L = ld.toolLogic;
  const down = [], up = []; // the last minute, one point per reading
  let ping = null, speed = null;
  ld.bus.on('tools:data', ({ what }) => { if (what !== 'telemetry') return; down.push(data.telemetry.rxBps || 0); up.push(data.telemetry.txBps || 0); if (down.length > 40) { down.shift(); up.shift(); } });

  const load = pct => (pct >= 90 ? 'var(--ld-bad)' : pct >= 75 ? 'var(--ld-warn)' : '');
  const meter = (icon, label, pct, sub, tint) => P.stat({ icon, label, value: `${Math.round(pct || 0)}%`, sub, bar: Math.round(pct || 0), tint: load(pct) || tint });
  const flow = (icon, label, values, now, tint) => raw(html`<div class="tk-stat ne-flow" style="--tint:${tint}"><span class="tk-stat__label"><ld-icon name="${icon}" size="13"></ld-icon>${label}</span><b class="ld-num">${L.speed(now)}</b><svg viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true"><path d="${L.line(values, 120, 30, Math.max(65536, ...values))}"/></svg></div>`);
  function summary() {
    const s = window.__lumadockStats?.() || {}, d = data.telemetry, gb = n => Number(n || 0).toLocaleString(window.__lumadockLocale?.(), { maximumFractionDigits: 1 });
    return html`<div class="tk-cols" style="--cols:1fr 262px"><section><div class="ne-grid">${meter('cpu', P.$('cpu'), s.cpuPct, '', '#5ef2b6')}${meter('memory', P.$('memory'), s.memPct, `${gb(s.memUsedGb)} / ${gb(s.memTotalGb)} GB`, '#7fb2ff')}${meter('disk', P.$('disk'), d.diskPct, P.$('free', { count: gb(d.diskFreeGb) }), '#ffd166')}${d.gpuPct === null || d.gpuPct === undefined ? '' : meter('monitor', P.$('gpu'), d.gpuPct, '', '#b98cff')}</div>
      <div class="ne-flows">${flow('arrowDown', P.$('down'), down, d.rxBps, '#5ef2b6')}${flow('arrowUp', P.$('up'), up, d.txBps, '#7fb2ff')}</div></section>
      <section>${P.caps(P.$('programs'))}${data.procs ? P.list(data.procs.slice(0, 8).map(p => raw(html`<div class="ne-proc"><span class="ld-ellipsis" title="PID ${p.pid}">${p.name}</span><b class="ld-num">${L.memory(p.memMb)}</b>${P.btn('end', 'close', P.$('end', { name: p.name }), { id: p.pid, sure: true })}</div>`)), 'ne-procs') : P.loading()}</section></div>`;
  }
  function network() {
    const ms = v => (v === null || v === undefined ? '—' : `${v} ms`), address = (label, value) => raw(html`<div class="ne-ip"><span>${label}</span><code>${value || '—'}</code>${value ? P.btn('copy', 'copy', P.t('common.copy'), { id: value }) : ''}</div>`);
    const testing = P.busy.has('speed|');
    return html`<div class="tk-cols" style="--cols:1fr 262px"><section>${ping ? raw(html`<div class="ne-grid">${P.stat({ icon: 'net', tint: '#ffb35c', label: 'Cloudflare', value: ms(ping.cloudflareMs) })}${P.stat({ icon: 'net', tint: '#8ab4ff', label: 'Google', value: ms(ping.googleMs) })}</div>${address(P.$('localIp'), ping.localIp)}${address(P.$('publicIp'), ping.publicIp)}`) : P.loading()}</section>
      <section class="ne-speed"><ld-icon name="gauge" size="22"></ld-icon>${testing ? raw(html`<ld-progress indeterminate></ld-progress><p class="tk-hint">${P.$('testing')}</p>`) : speed ? raw(html`<b class="ld-num">${speed.mbps.toLocaleString(window.__lumadockLocale?.())}</b><span>Mbit/s</span>`) : raw(html`<p class="tk-hint">${P.$('speedText')}</p>`)}<button type="button" class="ld-btn${speed ? '' : ' ld-btn--primary'}" data-act="speed" ${testing ? raw('disabled') : ''}>${P.$(speed ? 'again' : 'speed')}</button></section></div>`;
  }
  const P = ld.toolPage({
    view: 'net', tabs: ['summary', 'network'], data: ['telemetry', 'procs', 'stats'],
    tools: () => (P.tab === 'network' ? P.btn('ping', 'refresh', P.t('common.refresh')) : ''),
    panel: () => (P.tab === 'network' ? network() : summary()),
    bar: () => (P.tab === 'summary' ? html`<span class="ld-grow">${P.$('hud')}</span>${P.toggle('hud', window.__lumadockPrefs?.().miniHud, P.$('hud'))}` : ''),
    load: tab => { if (tab === 'summary') { data.refresh('telemetry'); data.refresh('procs'); } else if (!ping) P.get('netPing').then(r => { ping = r || {}; P.update(); }); },
    picks: { hud: on => { if (Boolean(window.__lumadockPrefs?.().miniHud) !== on) window.__lumadockTogglePref?.('miniHud'); window.__lumadockSettleSize?.(); } },
    acts: {
      ping: async () => { const r = await P.get('netPing'); if (r) ping = r; }, copy: id => P.copy(id, 'copy', id),
      speed: () => { const job = P.get('speedTest').then(r => { if (r) speed = r; }); setTimeout(() => P.update(), 0); return job; },
      end: async pid => { const r = await P.get('procKill', Number(pid)); if (r) await data.refresh('procs'); }
    },
    css: `
.ne-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;flex:none}.ne-grid .tk-stat{padding:7px 12px}.ne-grid .tk-stat b{font-size:var(--ld-fs-lg)}.ne-grid .tk-stat{position:relative}.ne-grid .tk-stat small{position:absolute;right:13px;bottom:15px}.ne-flows{display:grid;grid-template-columns:1fr 1fr;gap:8px;flex:1 1 0;min-height:52px}
.ne-flow{position:relative;overflow:hidden;justify-content:flex-start;padding-top:7px}.ne-flow b{position:absolute;top:6px;right:13px;font-size:var(--ld-fs-sm)}.ne-flow>svg{position:absolute;inset:auto 0 0;width:100%;height:46%}.ne-flow path{fill:none;stroke:var(--tint);stroke-width:1.6;vector-effect:non-scaling-stroke;opacity:.8}
.ne-procs{gap:3px!important}.ne-proc{display:flex;align-items:center;gap:8px;flex:none;height:28px;padding:0 3px 0 11px;border-radius:var(--ld-radius-xs);background:var(--ld-surface-1);font-size:var(--ld-fs-sm)}.ne-proc span{flex:1}.ne-proc b{color:var(--ld-text-strong);font-weight:var(--ld-fw-semibold)}
.ne-ip{display:flex;align-items:center;gap:8px;min-height:38px;padding:0 6px 0 13px;border-radius:var(--ld-radius-md);background:var(--ld-surface-1);font-size:var(--ld-fs-sm);color:var(--ld-text-3)}.ne-ip code{margin-left:auto;font:13px var(--ld-font-mono);color:var(--ld-text-strong);user-select:text}
.ne-speed{align-items:center;justify-content:center;gap:7px!important;padding:14px;border-radius:var(--ld-radius-lg);background:var(--ld-surface-1);box-shadow:var(--ld-shadow-1);text-align:center}.ne-speed>ld-icon{color:#5ef2b6}.ne-speed>b{font-size:var(--ld-fs-3xl);line-height:1;color:var(--ld-text-strong);letter-spacing:-.03em}.ne-speed>span{color:var(--ld-text-3);font-size:var(--ld-fs-xs)}.ne-speed ld-progress{width:120px;margin:10px 0}.ne-speed .ld-btn{margin-top:8px}`
  });
})();
