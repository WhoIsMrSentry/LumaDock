#!/usr/bin/env node
'use strict';
// Writes latest-mac.json for a release and signs it, so that installed copies on macOS can update themselves (src/main/mac-updater.cjs):
//
//   LUMADOCK_UPDATE_KEY=<private key, PEM> node scripts/ci/mac-update-manifest.cjs <folder with the zips> <version>
//
// Without the key nothing is written: LumaDock then only says on macOS that there is a new version, and links it.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { readManifest, publicKey, MANIFEST, SIGNATURE, APP_ID } = require('../../src/main/mac-updater.cjs');

function makeManifest(dir, version, privateKey) {
  const files = {};
  for (const arch of ['arm64', 'x64']) {
    const name = `LumaDock-${version}-mac-${arch}.zip`, data = fs.readFileSync(path.join(dir, name));
    files[arch] = { name, size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex') };
  }
  const text = JSON.stringify({ app: APP_ID, version, files }, null, 2) + '\n';
  return { text, signature: crypto.sign(null, Buffer.from(text, 'utf8'), crypto.createPrivateKey(privateKey)).toString('base64') + '\n' };
}

if (require.main === module) {
  const [dir, version] = process.argv.slice(2), secret = String(process.env.LUMADOCK_UPDATE_KEY || '').trim();
  if (!secret) { console.log('::warning::LUMADOCK_UPDATE_KEY is not set: this release does not update installed copies on macOS by itself'); process.exit(0); }
  const { text, signature } = makeManifest(dir, version, secret);
  for (const arch of ['arm64', 'x64']) readManifest(text, signature, publicKey(), { version, arch }); // the key in the app must be the other half of this one
  fs.writeFileSync(path.join(dir, MANIFEST), text); fs.writeFileSync(path.join(dir, SIGNATURE), signature);
  console.log(`[mac] ${MANIFEST} for ${version} written and signed`);
}

module.exports = { makeManifest };
