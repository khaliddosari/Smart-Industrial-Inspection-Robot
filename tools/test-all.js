#!/usr/bin/env node
'use strict';
/**
 * Runs every test suite and prints a short summary. The Node-RED suites run once for each dashboard generation.
 *
 *   npm test
 */
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const suites = [
  { name: 'unit', files: 'test/unit/*.test.js' },
  { name: 'browser edition', files: 'test/web/*.test.js' },
  { name: 'integration, classic dashboard', files: 'test/integration/*.test.js', dashboard: 'classic' },
  { name: 'integration, Dashboard 2.0', files: 'test/integration/*.test.js', dashboard: 'v2' },
  { name: 'UI, classic dashboard', files: 'test/ui/*.test.js', dashboard: 'classic' },
  { name: 'UI, Dashboard 2.0', files: 'test/ui/*.test.js', dashboard: 'v2' }
];
const count = (out, label) => Number((out.match(new RegExp(`ℹ ${label} (\\d+)`)) || [])[1] || 0);

let total = 0; let failed = 0;
for (const s of suites) {
  const res = spawnSync(process.execPath, ['--test', '--test-concurrency=1', s.files], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...(s.dashboard ? { DASHBOARD: s.dashboard } : {}) }
  });
  const out = (res.stdout || '') + (res.stderr || '');
  const [tests, pass, fail] = [count(out, 'tests'), count(out, 'pass'), count(out, 'fail')];
  total += tests; failed += fail;
  console.log(`${s.name.padEnd(34)} ${pass}/${tests} passed`);
  if (fail || res.status) console.log(out.split('\n').filter((l) => /✖|Error/.test(l)).slice(0, 12).join('\n'));
}
console.log(`\n${total} tests, ${failed} failing`);
process.exit(failed ? 1 : 0);
