'use strict';
// Command Palette slash-command parser & Electron globalShortcut accelerator validator.

const VIEW_ALIASES = {
  '2fa': { action: 'view', view: 'vault', label: '2FA & Vault' },
  totp: { action: 'view', view: 'vault', label: '2FA & Vault' },
  vault: { action: 'view', view: 'vault', label: '2FA & Vault' },
  port: { action: 'view', view: 'ports', label: 'Ports & Docker' },
  ports: { action: 'view', view: 'ports', label: 'Ports & Docker' },
  docker: { action: 'view', view: 'ports', label: 'Ports & Docker' },
  note: { action: 'note', view: 'note', label: 'Quick Note' },
  not: { action: 'note', view: 'note', label: 'Quick Note' },
  focus: { action: 'focus', view: 'focus', label: 'Focus Timer' },
  odak: { action: 'focus', view: 'focus', label: 'Focus Timer' },
  snip: { action: 'snip', label: 'Screen Snip' },
  sticky: { action: 'sticky', label: 'New Sticky Note' },
  hide: { action: 'hide', label: 'Hide Island Briefly' },
  gizle: { action: 'hide', label: 'Hide Island Briefly' },
  github: { action: 'view', view: 'github', label: 'GitHub' },
  net: { action: 'view', view: 'net', label: 'System & Network' },
  spotify: { action: 'view', view: 'spotify', label: 'Spotify' }
};

function parseSlashCommand(raw) {
  const s = String(raw || '').trim();
  if (!s.startsWith('/')) return null;
  const parts = s.slice(1).trim().split(/\s+/);
  const cmd = (parts[0] || '').toLowerCase();
  const rest = s.slice(1).trim().slice(cmd.length).trim();
  if (!cmd) return { action: 'help', cmd: '', arg: '', label: '/2fa · /port · /snip · /note · /focus 25 · /sticky · /tr ...' };
  if (cmd === 'tr' || cmd === 'translate') {
    const langMatch = /^(tr|en|de|fr|es)\s+(.+)$/i.exec(rest);
    return {
      action: 'translate',
      cmd,
      to: langMatch ? langMatch[1].toLowerCase() : '',
      text: langMatch ? langMatch[2] : rest,
      label: rest ? `Translate: ${rest}` : 'Translate...'
    };
  }
  const hit = VIEW_ALIASES[cmd];
  if (!hit) return null;
  if (hit.action === 'focus') {
    const mins = /^\d+$/.test(rest) ? Math.max(1, Math.min(180, Number(rest))) : 0;
    return { ...hit, cmd, minutes: mins, arg: rest, label: mins ? `Focus (${mins} min)` : hit.label };
  }
  return { ...hit, cmd, arg: rest };
}

const MODIFIER_RE = /^(CommandOrControl|CmdOrCtrl|Ctrl|Control|Alt|AltGr|Option|Shift|Super|Meta)$/i;
const KEY_RE = /^([A-Z0-9]|F[1-9]|F1[0-2]|Space|Tab|Up|Down|Left|Right|Backspace|Delete|Insert|Return|Enter|Home|End|PageUp|PageDown|Plus|Minus)$/i;

function normalizeAccelerator(raw) {
  const s = String(raw || '').trim();
  if (!s) return { valid: true, value: '' };
  const parts = s.split('+').map(p => p.trim()).filter(Boolean);
  if (parts.length < 2) return { valid: false, value: '' };
  const mods = parts.slice(0, -1);
  const key = parts.at(-1);
  if (!mods.every(m => MODIFIER_RE.test(m)) || !KEY_RE.test(key)) {
    return { valid: false, value: '' };
  }
  const normalizedMods = mods.map(m => {
    const low = m.toLowerCase();
    if (low === 'ctrl' || low === 'control' || low === 'cmdorctrl' || low === 'commandorcontrol') return 'CommandOrControl';
    if (low === 'alt' || low === 'option') return 'Alt';
    if (low === 'shift') return 'Shift';
    if (low === 'super' || low === 'meta') return 'Super';
    return 'AltGr';
  });
  const uniqueMods = [...new Set(normalizedMods)];
  const normKey = key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1);
  return { valid: true, value: [...uniqueMods, normKey].join('+') };
}

module.exports = { parseSlashCommand, normalizeAccelerator, VIEW_ALIASES };
