'use strict';
// Ports: what listens on this computer, containers, which program holds a file, and SSH tunnels.
(function portsPage() {
  const ld = window.ld;
  if (!ld?.toolPage) return;
  const { html, data } = ld, raw = html.raw, api = window.lumadock;
  let docker = null, logs = null, file = { path: '', locks: null }, tunnels = null;
  const local = port => `http://localhost:${port}`;

  const draw = {
    ports() {
      if (!data.ports) return P.loading();
      if (!data.ports.length) return P.empty('ports', P.$('noPorts'), P.$('noPortsText'));
      return P.list(data.ports.map(p => P.row({ icon: 'globe', tint: '#ff9d6c', title: `:${p.port}`, sub: `${p.process || '?'} · PID ${p.pid}`, act: 'url', id: p.url || local(p.port), hint: P.$('openPort'),
        trail: raw(html`${P.btn('copy', 'copy', P.$('copyAddress'), { id: p.url || local(p.port) })}${P.btn('kill', 'stop', P.$('stopProgram', { name: p.process || p.pid }), { id: p.pid, sure: true })}`) })));
    },
    docker() {
      if (!docker) return P.loading();
      if (!docker.available) return P.empty('container', P.$('noDocker'), P.$('noDockerText'));
      if (!docker.containers.length) return P.empty('container', P.$('noContainers'));
      const list = P.list(docker.containers.map(c => P.row({ icon: 'container', tint: c.running ? 'var(--ld-good)' : 'var(--ld-text-3)', title: c.name, sub: [c.status, logs ? '' : c.image].filter(Boolean).join(' · '), hint: [c.image, c.ports].filter(Boolean).join('\n'),
        trail: raw(html`${P.btn('logs', 'note', P.$('logs'), { id: c.id, on: logs?.id === c.id })}${c.running ? raw(html`${P.btn('d-restart', 'refresh', P.$('restart'), { id: c.id })}${P.btn('d-stop', 'stop', P.$('stop'), { id: c.id })}`) : P.btn('d-start', 'play', P.$('start'), { id: c.id })}`) })));
      if (!logs) return list;
      return html`<div class="tk-cols"><section>${list}</section><section>${P.caps(P.$('logsOf', { name: logs.name }), raw(html`${P.btn('copy-logs', 'copy', P.t('common.copy'))}${P.btn('logs', 'close', P.t('common.close'), { id: logs.id })}`))}<pre class="tk-code" data-scroll>${logs.text || P.$('noLogs')}</pre></section></div>`;
    },
    files() {
      if (!file.locks) return P.empty('fileLock', P.$('filesTitle'), P.$('filesText'));
      if (!file.locks.length) return P.empty('done', P.$('notLocked'), P.$('notLockedText'));
      return P.list(file.locks.map(l => P.row({ icon: 'fileLock', tint: 'var(--ld-warn)', title: l.name, sub: `PID ${l.pid}`, trail: P.btn('end', 'stop', P.$('endProgram', { name: l.name }), { id: l.pid, sure: true, text: true, look: 'plain' }) })));
    },
    tunnels() {
      if (!tunnels) return P.loading();
      if (!tunnels.length) return P.empty('cable', P.$('noTunnels'), P.$('noTunnelsText'));
      return P.list(tunnels.map(x => P.row({ icon: 'cable', tint: 'var(--ld-good)', title: `localhost:${x.localPort}`, sub: `${x.host} → ${x.remoteHost}:${x.remotePort}`, trail: raw(html`${P.btn('copy', 'copy', P.$('copyAddress'), { id: `localhost:${x.localPort}` })}${P.btn('url', 'external', P.t('common.open'), { id: local(x.localPort) })}${P.btn('t-stop', 'stop', P.$('closeTunnel'), { id: x.id })}`) })));
    }
  };
  const loadDocker = async () => { const r = await P.get('dockerList'); docker = r ? { available: r.available !== false, containers: r.containers || [] } : docker || { available: false, containers: [] }; P.update(); };
  const container = act => async id => { if (await P.get('dockerAction', id, act)) await loadDocker(); };
  const scan = async path => { const r = await P.get('fileLocks', path); if (r) file = { path, locks: r.locks || [] }; };

  const P = ld.toolPage({
    view: 'ports', views: ['dev'], tabs: ['ports', 'docker', 'files', 'tunnels'], data: ['ports', 'launcher'],
    tools: () => (P.tab === 'files' ? '' : P.btn('refresh', 'refresh', P.t('common.refresh'))),
    fieldKey: () => (P.tab === 'files' ? file.path : P.tab === 'tunnels' ? data.launcher.length : ''),
    field: () => {
      if (P.tab === 'files') return html`<form class="ld-inline" data-form="scan"><input class="ld-input ld-grow" name="path" maxlength="500" required value="${file.path}" placeholder="${P.$('filePath')}"><button type="button" class="ld-btn" data-act="pick"><ld-icon name="folder"></ld-icon>${P.$('choose')}</button><button class="ld-btn ld-btn--primary">${P.$('scan')}</button></form>`;
      if (P.tab === 'tunnels') return html`<form class="ld-inline" data-form="tunnel"><input class="ld-input ld-grow" name="host" list="tk-hosts" maxlength="120" required placeholder="${P.$('host')}" aria-label="${P.$('host')}"><datalist id="tk-hosts">${data.launcher.filter(i => i.kind === 'ssh').map(i => raw(html`<option value="${i.target}"></option>`))}</datalist>
        <input class="ld-input" name="localPort" inputmode="numeric" maxlength="5" required value="5432" style="width:74px" title="${P.$('localPort')}" aria-label="${P.$('localPort')}"><ld-icon name="chevronRight" size="14"></ld-icon><input class="ld-input" name="remote" maxlength="120" required value="127.0.0.1:5432" style="width:150px" title="${P.$('remote')}" aria-label="${P.$('remote')}"><button class="ld-btn ld-btn--primary">${P.$('openTunnel')}</button></form>`;
      return '';
    },
    panel: () => draw[P.tab](),
    load: tab => {
      if (tab === 'ports') data.refresh('ports');
      else if (tab === 'docker') loadDocker();
      else if (tab === 'tunnels') { data.refresh('launcher'); P.get('sshTunnelList').then(r => { tunnels = r?.items || tunnels || []; P.update(); }); }
    },
    acts: {
      url: url => { api.openExternalUrl(url); },
      copy: id => P.copy(id, 'copy', id),
      kill: async pid => { const r = await P.get('portKill', Number(pid)); if (r) data.set('ports', r.ports || []); },
      refresh: async () => { if (P.tab === 'docker') return loadDocker(); if (P.tab === 'ports') return data.refresh('ports'); const r = await P.get('sshTunnelList'); if (r) tunnels = r.items || []; },
      'd-start': container('start'), 'd-stop': container('stop'), 'd-restart': container('restart'),
      logs: async id => { if (logs?.id === id) { logs = null; return; } const r = await P.get('dockerLogs', id); if (r) logs = { id, name: docker.containers.find(c => c.id === id)?.name || id, text: r.logs || '' }; },
      'copy-logs': () => P.copy(logs?.text, 'copy-logs'),
      pick: async () => { const r = await P.get('fileLocksPick'); if (r && !r.cancelled) file = { path: r.path || '', locks: r.locks || [] }; },
      end: async pid => { if (await P.get('procKill', Number(pid))) await scan(file.path); },
      't-stop': async id => { const r = await P.get('sshTunnelStop', id); if (r) tunnels = r.items || []; }
    },
    forms: {
      scan: v => scan(v.path.trim()),
      tunnel: async v => {
        const m = /^(.+):(\d{1,5})$/.exec(v.remote.trim()); if (!m) { P.say(P.$('badRemote'), true); return; }
        const r = await P.get('sshTunnelStart', { host: v.host.trim(), localPort: Number(v.localPort), remoteHost: m[1], remotePort: Number(m[2]) });
        if (r) tunnels = r.items || [];
      }
    },
    leave: () => { logs = null; }
  });
})();
