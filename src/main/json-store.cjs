'use strict';
// Small files in the app's own folder, and text kept with the system's own encryption (secrets.cjs).
const fs = require('node:fs');
const safeStorage = require('./secrets.cjs').vaultFor(require('electron'));
const i18n = require('../shared/i18n.cjs');

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function readJson(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}

function encryptString(value) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error(i18n.t('spotify.errors.dpapiUnavailable'));
  return safeStorage.encryptString(value).toString('base64');
}

function decryptString(value) {
  if (!value || !safeStorage.isEncryptionAvailable()) return '';
  try { return safeStorage.decryptString(Buffer.from(value, 'base64')); } catch { return ''; }
}

/** The answer of a web request: JSON when it is JSON, else the plain text; null when there is none. */
async function readResponse(response) {
  const text = await response.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}

module.exports = { writeJson, readJson, readResponse, encryptString, decryptString };
