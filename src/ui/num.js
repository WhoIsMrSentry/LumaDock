'use strict';
// Numbers the way your language writes them: ld.num.pct(62) is "62%" in English and "%62" in Turkish,
// ld.num.size(2.4e9) is "2.2 GB" and "2,2 GB".
(function (root, factory) {
  const make = factory();
  if (typeof module === 'object' && module.exports) module.exports = make;
  else (root.ld ||= {}).num = make(() => root.__lumadockLocale?.() || 'en-US');
})(typeof window !== 'undefined' ? window : globalThis, () => locale => {
  const made = new Map();
  const format = (key, options) => {
    const l = locale(), id = `${l}|${key}`;
    if (!made.has(id)) made.set(id, new Intl.NumberFormat(l, options));
    return made.get(id);
  };
  const n = (v, digits = 0) => format('n' + digits, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(v) || 0);
  const GB = 1073741824, MB = 1048576;
  return {
    n,
    /** 0 to 100 */
    pct: (v, digits = 0) => format('pct' + digits, { style: 'percent', maximumFractionDigits: digits }).format((Number(v) || 0) / 100),
    /** A price as the main process writes it, "40.00" or "100,000" */
    price: text => n(String(text).replace(/,/g, ''), String(text).includes('.') ? 2 : 0),
    /** Bytes */
    size: b => (b >= GB ? `${n(b / GB, 1)} GB` : b >= MB ? `${n(b / MB, 1)} MB` : b >= 1024 ? `${n(b / 1024)} KB` : `${n(b)} B`),
    /** Bytes a second */
    speed: b => (b >= MB ? `${n(b / MB, 1)} MB/s` : b >= 1024 ? `${n(b / 1024)} KB/s` : `${n(b)} B/s`),
    /** Megabytes */
    memory: mb => (mb >= 1024 ? `${n(mb / 1024, 1)} GB` : `${n(mb)} MB`),
    seconds: (s, digits = 1) => `${n(s, digits)} ${locale().startsWith('tr') ? 'sn' : 's'}`,
    /** Dollars; no cents from a hundred on */
    money(usd) {
      const digits = usd >= 100 ? 0 : 2;
      return format('usd' + digits, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(usd) || 0);
    }
  };
});
