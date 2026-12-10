'use strict';
/**
 * The site is built by Vercel from a clean Git checkout: no node_modules, no "npm install", none of the generated files. These tests
 * guard that: the one third-party file is committed and current, and the build really runs from nothing but the files Git would hold.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');

describe('building the site from a clean checkout (what Vercel does on every push)', () => {
  it('the committed copy of MQTT.js is the version that is installed (run "npm run vendor:mqtt" after upgrading it)', () => {
    const dir = path.dirname(require.resolve('mqtt/package.json'));
    const version = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
    assert.ok(fs.readFileSync(path.join(dir, 'dist', 'mqtt.min.js')).equals(fs.readFileSync(path.join(ROOT, 'web', 'vendor', 'mqtt.min.js'))), 'web/vendor/mqtt.min.js differs from node_modules/mqtt/dist/mqtt.min.js');
    assert.match(fs.readFileSync(path.join(ROOT, 'web', 'vendor', 'README.md'), 'utf8'), new RegExp(`\\| ${version.replace(/\./g, '\\.')} \\|`));
    assert.match(fs.readFileSync(path.join(ROOT, 'web', 'vendor', 'mqtt.js-LICENSE.txt'), 'utf8'), /MIT/);
  });

  it('vercel.json builds with the repository\'s own script, serves what that script writes, and keeps the security headers', () => {
    const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
    const { OUT } = require('../../tools/build-web');
    assert.equal(config.buildCommand, 'node tools/build-web.js');
    assert.equal(path.resolve(ROOT, config.outputDirectory), OUT);
    assert.equal(config.framework, null);
    const csp = config.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value;
    assert.match(csp, /worker-src 'self' blob:/, 'MQTT.js needs a blob worker for its timers');
    assert.match(csp, /connect-src [^;]*wss:/);
  });

  it('the site builds from nothing but the files Git would hold (no node_modules, no generated files)', (t) => {
    let files;
    try {
      files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString().split('\0').filter(Boolean);
    } catch (e) { t.skip('git is not available here'); return; }
    const wanted = (f) => /^(src|tools|web|flows)\//.test(f) || f === 'package.json' || f === 'vercel.json';
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'site-clean-checkout-'));
    try {
      for (const f of files.filter(wanted)) {
        if (!fs.existsSync(path.join(ROOT, f))) continue;
        fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
        fs.copyFileSync(path.join(ROOT, f), path.join(tmp, f));
      }
      assert.ok(!fs.existsSync(path.join(tmp, 'node_modules')) && !fs.existsSync(path.join(tmp, 'web', 'public')), 'the checkout has no node_modules and no built site');
      const out = execFileSync(process.execPath, ['tools/build-web.js'], { cwd: tmp, encoding: 'utf8' });
      assert.match(out, /wrote web\/public/);
      for (const f of ['index.html', 'assets/app.js', 'assets/engine.js', 'assets/transports.js', 'assets/data.js', 'assets/style.css', 'assets/mqtt.min.js', 'favicon.svg', 'og.png',
        'downloads/smart-industrial-inspection-robot-classic-dashboard.json', 'downloads/smart-industrial-inspection-robot-dashboard2.json']) {
        assert.ok(fs.existsSync(path.join(tmp, 'web', 'public', f)), `${f} is built`);
      }
      assert.ok(fs.readFileSync(path.join(tmp, 'web', 'public', 'assets', 'mqtt.min.js')).equals(fs.readFileSync(path.join(ROOT, 'web', 'vendor', 'mqtt.min.js'))));
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
});
