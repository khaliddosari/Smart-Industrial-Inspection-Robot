#!/usr/bin/env node
'use strict';
/**
 * Runs every test suite once and records the real numbers in docs/test-results.json and docs/TEST-RESULTS.md,
 * which the report generator reads. Nothing in the report's test section is typed by hand.
 *
 *   node tools/test-summary.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const run = (args, env = {}) => {
  const t0 = Date.now();
  const res = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
  return { out: (res.stdout || '') + (res.stderr || ''), status: res.status, seconds: (Date.now() - t0) / 1000 };
};
const num = (out, label) => { const m = out.match(new RegExp(`ℹ ${label} (\\d+)`)); return m ? Number(m[1]) : 0; };

const suites = [
  { id: 'unit', title: 'Unit tests (robot logic, control-center logic, flow structure)', args: ['--test', 'test/unit/*.test.js'] },
  { id: 'web-engine', title: 'Browser edition: the flow runtime runs the real flow (virtual clock); the site builds from a clean checkout', args: ['--test', 'test/web/engine.test.js', 'test/web/vendor.test.js'] },
  { id: 'web-site', title: 'Browser edition: the site in a real browser (in-page broker, real MQTT over WebSocket, broker unreachable)', args: ['--test', '--test-concurrency=1', 'test/web/site.test.js'] },
  { id: 'integration-classic', title: 'Integration over MQTT: real Node-RED + broker (classic dashboard flow)', args: ['--test', '--test-concurrency=1', 'test/integration/*.test.js'], env: { DASHBOARD: 'classic' } },
  { id: 'integration-v2', title: 'Integration over MQTT: real Node-RED + broker (Dashboard 2.0 flow)', args: ['--test', '--test-concurrency=1', 'test/integration/*.test.js'], env: { DASHBOARD: 'v2' } },
  { id: 'ui-classic', title: 'UI tests in a real browser (classic dashboard)', args: ['--test', '--test-concurrency=1', 'test/ui/*.test.js'], env: { DASHBOARD: 'classic' } },
  { id: 'ui-v2', title: 'UI tests in a real browser (Dashboard 2.0)', args: ['--test', '--test-concurrency=1', 'test/ui/*.test.js'], env: { DASHBOARD: 'v2' } }
];

const results = [];
for (const s of suites) {
  process.stdout.write(`running ${s.id} ... `);
  const r = run(s.args, s.env);
  const row = { id: s.id, title: s.title, tests: num(r.out, 'tests'), pass: num(r.out, 'pass'), fail: num(r.out, 'fail'), seconds: Math.round(r.seconds * 10) / 10 };
  results.push(row);
  console.log(`${row.pass}/${row.tests} passed, ${row.fail} failed (${row.seconds} s)`);
  if (row.fail) console.log(r.out.split('\n').filter((l) => /✖|Error/.test(l)).slice(0, 12).join('\n'));
}

process.stdout.write('running mutation check ... ');
const mut = run(['test/mutation/run.js']);
const mm = mut.out.match(/(\d+)\/(\d+) mutations killed, (\d+) survived/);
const mutation = { id: 'mutation', title: 'Mutation check: deliberate breakages of the safety rules', killed: mm ? Number(mm[1]) : 0, total: mm ? Number(mm[2]) : 0, survived: mm ? Number(mm[3]) : -1, seconds: Math.round(mut.seconds * 10) / 10 };
console.log(`${mutation.killed}/${mutation.total} killed, ${mutation.survived} survived (${mutation.seconds} s)`);

const summary = {
  date: new Date().toISOString(),
  node: process.version,
  versions: {
    'node-red': require('node-red/package.json').version,
    'node-red-dashboard': require('node-red-dashboard/package.json').version,
    '@flowfuse/node-red-dashboard': require('@flowfuse/node-red-dashboard/package.json').version
  },
  suites: results,
  mutation,
  totalTests: results.reduce((a, r) => a + r.tests, 0),
  totalFailed: results.reduce((a, r) => a + r.fail, 0)
};
fs.writeFileSync(path.join(ROOT, 'docs', 'test-results.json'), JSON.stringify(summary, null, 2) + '\n');

const md = [
  '# Test results', '',
  `Run on ${summary.date.slice(0, 10)} with Node ${summary.node}, Node-RED ${summary.versions['node-red']}, node-red-dashboard ${summary.versions['node-red-dashboard']}, @flowfuse/node-red-dashboard ${summary.versions['@flowfuse/node-red-dashboard']}.`, '',
  '| Suite | Tests | Passed | Failed | Time |', '|---|---:|---:|---:|---:|',
  ...results.map((r) => `| ${r.title} | ${r.tests} | ${r.pass} | ${r.fail} | ${r.seconds} s |`),
  `| ${mutation.title} | ${mutation.total} breakages | ${mutation.killed} caught | ${mutation.survived} survived | ${mutation.seconds} s |`, '',
  `Total: ${summary.totalTests} automated tests, ${summary.totalFailed} failing; ${mutation.killed} of ${mutation.total} mutations caught.`, '',
  'Reproduce with `node tools/test-summary.js` (or the individual `npm run test...` scripts).', ''
].join('\n');
fs.writeFileSync(path.join(ROOT, 'docs', 'TEST-RESULTS.md'), md);
console.log(`\nTotal: ${summary.totalTests} tests, ${summary.totalFailed} failing. Written to docs/test-results.json and docs/TEST-RESULTS.md`);
process.exit(summary.totalFailed || mutation.survived ? 1 : 0);
