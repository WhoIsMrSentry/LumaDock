'use strict';
// Takes the pictures of today over as the ones that are right (tests/pictures). Look at them first: git diff shows them.
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const run = spawnSync(process.execPath, ['--test', '--test-name-pattern', 'page, en', path.join(__dirname, '../../tests/ui/pictures.ui.cjs')], { stdio: 'inherit', env: { ...process.env, LUMADOCK_PICTURES: 'approve' } });
process.exitCode = run.status;
