#!/usr/bin/env node
'use strict';
/**
 * Builds the browser edition into web/public/, a static site that Vercel serves.
 *
 *   node tools/build-web.js
 *
 * Node-RED is a server program and cannot run on a static host, so the page runs the project's own generated flow (Dashboard 2.0
 * variant) with a small Node-RED-compatible runtime (web/src/engine.js). Nothing is rewritten here:
 *
 *   flow nodes   from src/build-flow.js
 *   panels       from src/ui/panels and src/ui/theme.css, the same as the Node-RED dashboard
 *   downloads    flows/*.json
 *   MQTT.js      web/vendor/mqtt.min.js, committed so the build needs no npm install
 *
 * The site is built with a placeholder topic suffix and every visit swaps in its own.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { buildFlow } = require('../src/build-flow');
const { makeId } = require('../src/lib/flow-builder');
const { loadPanels, loadRuntime, loadTheme } = require('../src/ui/panels');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'web', 'src');
const VENDOR = path.join(ROOT, 'web', 'vendor');
const OUT = path.join(ROOT, 'web', 'public');
const PLACEHOLDER = 'webdemo';
const PUBLIC_BROKER = 'wss://broker.emqx.io:8084/mqtt'; // a page served over https can only use wss://

const must = (cond, msg) => { if (!cond) throw new Error(`build-web: ${msg}`); };

// fields that only matter to the Node-RED editor
const DROP = new Set(['info', 'format', 'libs', 'initialize', 'finalize', 'x', 'y', 'g', 'w', 'h', 'style', 'nodes', 'outputLabels', 'timeout', 'noerr', 'icon', 'env']);
const NOT_RUNTIME = new Set(['comment', 'group']);

function slim(node) {
  const out = {};
  for (const [k, v] of Object.entries(node)) if (!DROP.has(k)) out[k] = v;
  return out;
}

/** everything the page needs, as plain data (the tests also use it without a browser) */
function buildWebData() {
  const flow = buildFlow({ suffix: PLACEHOLDER, broker: 'broker.emqx.io', port: 1883, flavor: 'v2' });
  const panels = loadPanels();
  const panelOf = new Map(panels.map((p) => [makeId(`d2:template:${p.key}`), p.key]));

  const nodes = flow.nodes.filter((n) => !NOT_RUNTIME.has(n.type)).map(slim);
  for (const n of nodes) {
    if (n.type === 'ui-template' && n.group) {
      must(panelOf.has(n.id), `dashboard template "${n.name}" is not one of the known panels`);
      n.panel = panelOf.get(n.id);
    }
  }
  must(nodes.filter((n) => n.panel).length === panels.length, 'every panel is used by exactly one dashboard template');

  const base = nodes.find((n) => n.type === 'ui-base');
  const ui = {
    title: base.name,
    pages: nodes.filter((n) => n.type === 'ui-page').map((p) => ({ id: p.id, name: p.name, path: p.path, order: p.order })),
    groups: nodes.filter((n) => n.type === 'ui-group').map((g) => {
      const key = (String(g.className).match(/ncc-group-(\w+)/) || [])[1];
      must(key, `dashboard group "${g.name}" has no key class`);
      return { id: g.id, name: g.name, page: g.page, width: Number(g.width), order: g.order, key };
    })
  };

  const count = (t) => nodes.filter((n) => n.type === t).length;
  return {
    flow: nodes,
    ui,
    panels: Object.fromEntries(panels.map((p) => [p.key, { key: p.key, name: p.name, markup: p.markup, script: p.script }])),
    runtime: loadRuntime(),
    css: [loadTheme(), ...panels.map((p) => p.css), fs.readFileSync(path.join(SRC, 'shell.css'), 'utf8')].join('\n'),
    meta: {
      placeholderSuffix: PLACEHOLDER,
      publicBroker: PUBLIC_BROKER,
      built: new Date().toISOString().slice(0, 10),
      counts: { function: count('function'), inject: count('inject'), mqttIn: count('mqtt in'), mqttOut: count('mqtt out'), nodes: nodes.length }
    }
  };
}

const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#121214"/>'
  + '<circle cx="32" cy="32" r="16" fill="none" stroke="#6e9bff" stroke-width="6"/><circle cx="32" cy="32" r="6" fill="#6e9bff"/></svg>\n';

function build() {
  const data = buildWebData();
  // the one third-party file is committed (see tools/vendor-mqtt.js), so this build needs nothing from node_modules
  const mqttDist = path.join(VENDOR, 'mqtt.min.js');
  must(fs.existsSync(mqttDist), 'web/vendor/mqtt.min.js is missing: run "npm run vendor:mqtt" once (it needs npm install)');

  const assets = {
    'assets/style.css': data.css,
    'assets/data.js': `window.NCC_DATA = ${JSON.stringify({ flow: data.flow, ui: data.ui, panels: data.panels, runtime: data.runtime, meta: data.meta })};\n`,
    'assets/engine.js': fs.readFileSync(path.join(SRC, 'engine.js')),
    'assets/transports.js': fs.readFileSync(path.join(SRC, 'transports.js')),
    'assets/app.js': fs.readFileSync(path.join(SRC, 'app.js')),
    'assets/mqtt.min.js': fs.readFileSync(mqttDist),
    'assets/licenses/mqtt.js-LICENSE.txt': fs.readFileSync(path.join(VENDOR, 'mqtt.js-LICENSE.txt')),
    'favicon.svg': FAVICON
  };
  for (const f of fs.readdirSync(path.join(ROOT, 'flows')).filter((x) => x.endsWith('.json'))) assets[`downloads/${f}`] = fs.readFileSync(path.join(ROOT, 'flows', f));

  // the query string changes whenever any script or style changes
  const hash = crypto.createHash('sha1');
  for (const k of Object.keys(assets).sort()) hash.update(k).update(assets[k]);
  const version = hash.digest('hex').slice(0, 10);
  assets['index.html'] = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8').replace(/__V__/g, version);

  fs.rmSync(OUT, { recursive: true, force: true });
  for (const [rel, content] of Object.entries(assets)) {
    const file = path.join(OUT, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  const total = Object.values(assets).reduce((a, c) => a + Buffer.byteLength(c), 0);
  console.log(`wrote web/public (${Object.keys(assets).length} files, ${Math.round(total / 1024)} KB, version ${version}); flow ${data.meta.counts.nodes} nodes, ${data.meta.counts.function} Function nodes`);
  return { version, dir: OUT };
}

if (require.main === module) build();
module.exports = { buildWebData, build, PLACEHOLDER, PUBLIC_BROKER, OUT };
