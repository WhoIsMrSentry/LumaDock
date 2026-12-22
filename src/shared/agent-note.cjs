'use strict';
// A short text that a coding agent wants to show on your screen (its "notify" tool). Whoever looks over your shoulder
// sees it too: one line, no folders, nothing that looks like a key or a password.
const MAX = 140;

const SECRETS = [
  /-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/g,
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g,                                       // JSON web tokens
  /\b(?:sk|pk|rk)[-_][\w-]{12,}|\bgh[pousr]_\w{16,}|\bgithub_pat_\w{16,}|\bxox[abprs]-[\w-]{10,}|\bA[KS]IA[A-Z0-9]{12,}|\bAIza[\w-]{20,}|\bglpat-[\w-]{12,}/g,
  /\b(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{32,}={0,2}/g // long and random
];
const NAMED = /(?<![\p{L}\d_])(pass(?:word|wd)?|parola|şifre|secret|token|api[ _-]?key|bearer)(\s*[:=]\s*|\s+(?=\S*\d))("[^"]*"|'[^']*'|\S+)/giu;
const FOLDERS = /(?:[A-Za-z]:|\\\\[\w.$-]+|~|(?<![\w:/.-])(?=\/[\w.-]+\/))(?:[\\/][^\\/\s:*?"<>|]+)*[\\/]([^\\/\s:*?"<>|]+)/g;
const LINKS = /\bhttps?:\/\/(?:[^\s/@]*@)?([^\s?#]+)\S*/gi; // the address, without a login, a query or what follows

function tidyNote(value) {
  let text = String(value ?? '').slice(0, 2000).replace(LINKS, (_, address) => address).replace(FOLDERS, (_, name) => name);
  for (const secret of SECRETS) text = text.replace(secret, '•••');
  text = text.replace(NAMED, (_, name, between) => `${name}${between}•••`);
  // eslint-disable-next-line no-control-regex
  text = text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > MAX ? text.slice(0, MAX - 1).trimEnd() + '…' : text;
}

module.exports = { tidyNote, MAX };
