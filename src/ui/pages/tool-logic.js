'use strict';
// What the tool pages work out themselves, without the island or the main process, so it can be tested in Node:
// money conversion, the slash commands, the developer kit, a line diff, password strength and searching.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.ld ||= {}).toolLogic = api;
})(typeof window !== 'undefined' ? window : globalThis, () => {
  // ---------------------------------------------------------------- searching
  /** "Çeviri", "ceviri" and "ÇEVIRI" are the same word to someone who is looking for it. */
  const fold = s => String(s ?? '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
  /** Items whose name starts with the words come first, then names that contain them, then everything else about them. */
  function search(items, query, text = x => [x.name, x.sub, x.id]) {
    const q = fold(query).trim(); if (!q) return items.slice();
    const words = q.split(/\s+/);
    return items.map((item, i) => {
      const [name = '', ...rest] = text(item).map(fold), all = [name, ...rest].join(' ');
      if (!words.every(w => all.includes(w))) return null;
      return { item, i, rank: name.startsWith(q) ? 0 : name.split(/[\s&]+/).some(w => w.startsWith(q)) ? 1 : name.includes(q) ? 2 : 3 };
    }).filter(Boolean).sort((a, b) => a.rank - b.rank || a.i - b.i).map(x => x.item);
  }

  // ---------------------------------------------------------------- money
  const FX_CODES = ['USD', 'TRY', 'EUR', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD', 'SAR', 'AED', 'RUB', 'CNY', 'GAU', 'XAU', 'BTC', 'ETH', 'SOL'];
  /** rates: how much of each one US dollar buys. null when one of the two is unknown. */
  function convert(amount, from, to, rates) {
    const n = Number(String(amount ?? '').trim().replace(',', '.')), of = code => (code === 'USD' ? 1 : Number(rates?.[code]));
    if (!String(amount ?? '').trim() || !Number.isFinite(n) || !of(from) || !of(to)) return null;
    return n * (of(to) / of(from));
  }
  function money(value, locale = 'en-US') {
    if (value === null || !Number.isFinite(value)) return '';
    const abs = Math.abs(value);
    return value.toLocaleString(locale, abs === 0 || abs >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 });
  }

  // ---------------------------------------------------------------- slash commands
  const VIEWS = { '2fa': 'vault', totp: 'vault', vault: 'vault', kasa: 'vault', port: 'ports', ports: 'ports', docker: 'ports', github: 'github', net: 'net', spotify: 'spotify', note: 'note', not: 'note' };
  const SLASH = ['/focus 25', '/tr', '/2fa', '/port', '/note', '/snip', '/sticky', '/hide'];
  /** "/focus 25" → { action: 'focus', minutes: 25 }; null when it is no command. */
  function slash(text) {
    const s = String(text ?? '').trim(); if (!s.startsWith('/')) return null;
    const [, word = '', rest = ''] = /^\/\s*(\S*)\s*([\s\S]*)$/.exec(s), cmd = fold(word);
    if (!cmd) return { action: 'help' };
    if (cmd === 'tr' || cmd === 'translate' || cmd === 'cevir') {
      const m = /^(tr|en|de|fr|es|ja)\s+([\s\S]+)$/i.exec(rest);
      return { action: 'translate', to: m ? m[1].toLowerCase() : '', text: (m ? m[2] : rest).trim() };
    }
    if (cmd === 'focus' || cmd === 'odak') return { action: 'focus', minutes: /^\d{1,4}$/.test(rest) && Number(rest) ? Math.min(180, Number(rest)) : 0 };
    if (VIEWS[cmd]) return { action: 'view', view: VIEWS[cmd], tab: cmd === 'docker' ? 'docker' : '' };
    return { snip: { action: 'snip' }, sticky: { action: 'sticky' }, hide: { action: 'hide' }, gizle: { action: 'hide' } }[cmd] || null;
  }

  // ---------------------------------------------------------------- developer kit
  /** Lines of two texts next to each other: what stayed (' '), went ('-') and came ('+'). */
  function diff(a, b) {
    const x = String(a ?? '').split('\n'), y = String(b ?? '').split('\n'), out = [];
    if (x.length * y.length > 250000) { // too long for a table: compare line by line
      for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] === y[i]) out.push([' ', x[i]]); else { if (x[i] !== undefined) out.push(['-', x[i]]); if (y[i] !== undefined) out.push(['+', y[i]]); }
      return out;
    }
    const len = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) len[i][j] = x[i] === y[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { out.push([' ', x[i]]); i++; j++; }
      else if (j >= y.length || (i < x.length && len[i + 1][j] >= len[i][j + 1])) out.push(['-', x[i++]]);
      else out.push(['+', y[j++]]);
    }
    return out;
  }
  const toBytes = s => new TextEncoder().encode(s), fromBytes = b => new TextDecoder('utf-8', { fatal: true }).decode(b);
  const b64encode = s => btoa(Array.from(toBytes(s), b => String.fromCharCode(b)).join(''));
  const b64decode = s => { const plain = String(s).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/'); return fromBytes(Uint8Array.from(atob(plain), c => c.charCodeAt(0))); };
  const KIT = ['json', 'jwt', 'b64e', 'b64d', 'diff', 'regex', 'cron', 'ts', 'sha256', 'uuid'];
  const TWO_FIELDS = ['diff', 'regex'], NO_FIELD = ['uuid'];
  /**
   * One tool of the kit. Resolves to { text, bad } where bad is the name of what is wrong ('json', 'jwt', …) or a message.
   * `ask` runs the ones that live in the main process (cron, regex).
   */
  async function kit(mode, a = '', b = '', ask = async () => null, now = Date.now()) {
    const input = String(a).trim();
    if (!input && !NO_FIELD.includes(mode) && mode !== 'ts' && !(mode === 'diff' && b)) return { text: '' };
    try {
      if (mode === 'json') return { text: JSON.stringify(JSON.parse(input), null, 2) };
      if (mode === 'jwt') {
        const [head, body] = input.replace(/^Bearer\s+/i, '').split('.');
        const payload = JSON.parse(b64decode(body)), out = { header: JSON.parse(b64decode(head)), payload };
        return { text: JSON.stringify(out, null, 2), expires: Number.isFinite(payload?.exp) ? payload.exp * 1000 : 0 };
      }
      if (mode === 'b64e') return { text: b64encode(a) };
      if (mode === 'b64d') return { text: b64decode(input) };
      if (mode === 'uuid') return { text: crypto.randomUUID() };
      if (mode === 'sha256') return { text: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', toBytes(a))), x => x.toString(16).padStart(2, '0')).join('') };
      if (mode === 'ts') {
        const number = /^\d{9,13}$/.test(input), at = new Date(!input ? now : number ? Number(input) * (input.length > 11 ? 1 : 1000) : input);
        if (Number.isNaN(at.getTime())) return { text: '', bad: 'ts' };
        return { text: `${Math.floor(at.getTime() / 1000)}\n${at.toISOString()}`, at: at.getTime() };
      }
      if (mode === 'diff') return { lines: diff(a, b), text: diff(a, b).map(l => l.join(' ')).join('\n') };
      if (mode === 'cron' || mode === 'regex') {
        const r = await ask(mode === 'cron' ? { mode, expr: input } : { mode, pattern: input, sample: b });
        if (!r || r.ok === false || r.error) return { text: '', bad: r?.error || mode };
        if (mode === 'cron') return { text: [r.summary, '', ...(r.runs || [])].join('\n'), runs: r.runs || [], summary: r.summary };
        return { count: r.count, matches: r.matches || [], text: (r.matches || []).slice(0, 50).map(m => `${m.index}: ${m.match}${m.groups?.length ? `  (${m.groups.map(g => g ?? '').join(', ')})` : ''}`).join('\n') };
      }
    } catch { return { text: '', bad: mode }; }
    return { text: '', bad: mode };
  }

  // ---------------------------------------------------------------- passwords
  /** How many guesses a generated password costs, in bits (what power-tools-main.cjs picks from). */
  function bits({ passphrase = false, words = 4, length = 20, symbols = true } = {}) {
    if (passphrase) return Math.round(words * Math.log2(16 * 5 * 16 * 5 * 16) + Math.log2(90));
    return Math.round(length * Math.log2(24 + 25 + 8 + (symbols ? 18 : 0)));
  }
  const strength = n => (n < 50 ? 'weak' : n < 75 ? 'fine' : 'strong');

  // ---------------------------------------------------------------- numbers for people
  const speed = bps => (bps >= 1048576 ? `${(bps / 1048576).toFixed(1)} MB/s` : bps >= 1024 ? `${Math.round(bps / 1024)} KB/s` : `${Math.round(bps || 0)} B/s`);
  const memory = mb => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb || 0)} MB`);
  /** 75000 → "1:15", an hour and more → "1:01:15" */
  function clock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), two = n => String(n).padStart(2, '0');
    return h ? `${h}:${two(Math.floor(s % 3600 / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
  }
  /** Weather code (WMO) → icon of the icon set. */
  const sky = (code, night = false) => (code === 0 ? (night ? 'moon' : 'sun') : code <= 2 ? (night ? 'cloud' : 'weather') : code <= 48 ? 'cloud' : code <= 67 || (code > 77 && code <= 82) ? 'rain' : code <= 77 || code === 85 || code === 86 ? 'snow' : 'thunder');
  /** The points of a small line chart, 0…1 upwards, as an SVG path in a w × h box. */
  function line(values, w, h, max = Math.max(1, ...values)) {
    if (values.length < 2) return '';
    return values.map((v, i) => `${i ? 'L' : 'M'}${(i * w / (values.length - 1)).toFixed(1)} ${(h - 1 - Math.max(0, Math.min(1, v / max)) * (h - 2)).toFixed(1)}`).join('');
  }

  return { fold, search, FX_CODES, convert, money, SLASH, slash, diff, KIT, TWO_FIELDS, NO_FIELD, kit, bits, strength, speed, memory, clock, sky, line };
});
