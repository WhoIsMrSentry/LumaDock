#!/usr/bin/env node
'use strict';
// Screenshots of the real island, without touching the real installation (see island.cjs).
//
//   node scripts/dev/snap.cjs --out shots/ --shot tools:"setMode('expanded');setView('tools')" --shot home:"setView('home')"
//
// One PNG per --shot. --wait <ms> before each shot (default 900), --boot <ms> after start (default 4500),
// --keep leaves the temporary profile.
const path = require('node:path');
const { launch, sleep, ROOT } = require('./island.cjs');

function parseArgs(argv) {
  const opts = { shots: [], out: path.join(ROOT, 'shots'), wait: 900, boot: 4500, keep: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--shot') { const v = argv[++i], c = v.indexOf(':'); opts.shots.push({ name: v.slice(0, c), js: v.slice(c + 1) }); }
    else if (a === '--out') opts.out = path.resolve(argv[++i]);
    else if (a === '--wait') opts.wait = Number(argv[++i]);
    else if (a === '--boot') opts.boot = Number(argv[++i]);
    else if (a === '--keep') opts.keep = true;
  }
  if (!opts.shots.length) opts.shots.push({ name: 'island', js: '' });
  return opts;
}

(async () => {
  const opts = parseArgs(process.argv.slice(2));
  const app = await launch({ boot: opts.boot, keep: opts.keep });
  try {
    for (const shot of opts.shots) {
      if (shot.js) await app.eval(shot.js).catch(e => console.error(`[snap] ${shot.name}: ${e.message}`));
      await sleep(opts.wait);
      console.log(`[snap] ${await app.shot(path.join(opts.out, `${shot.name}.png`))}`);
    }
    console.log(app.errors.length ? '[snap] page errors:\n  ' + app.errors.map(e => String(e).split('\n').slice(0, 3).join('\n    ')).join('\n  ') : '[snap] no page errors');
    if (opts.keep) console.log(`[snap] profile kept: ${app.profile}`);
  } finally { await app.close(); }
})().catch(error => { console.error('[snap] failed:', error.message); process.exitCode = 1; });
