'use strict';
// Which addresses the island may hand to the browser: ordinary web pages, nothing that starts a program or opens a file.
function isSafeLink(value) {
  let url;
  try { url = new URL(String(value || '').trim()); } catch { return false; }
  return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
}

module.exports = { isSafeLink };
