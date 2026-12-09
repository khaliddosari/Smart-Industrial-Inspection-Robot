#!/usr/bin/env node
'use strict';
/**
 * Starts the project: builds the flow, installs it as the flow of the bundled Node-RED instance, and runs Node-RED.
 *
 *   npm start                       public broker (broker.emqx.io), classic dashboard    -> http://localhost:1880  and  /ui
 *   npm run start:local             local broker started for you (no internet needed)
 *   node tools/start.js --dashboard v2          Dashboard 2.0 variant                    -> /dashboard
 *   node tools/start.js --suffix g07 --port 1881        use another topic suffix (industrial/robot01_g07/...)
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { buildFlow } = require('../src/build-flow');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);

(async () => {
  const local = flag('--local');
  const flavor = value('--dashboard', 'classic');
  const suffix = value('--suffix', undefined);
  const uiPort = Number(value('--port', 1880));
  const mqttPort = local ? 1883 : 1883;
  const host = local ? 'localhost' : value('--broker', 'broker.emqx.io');

  let broker = null;
  if (local) {
    const { startBroker } = require('./local-broker');
    broker = await startBroker({ port: mqttPort });
    console.log(`Local MQTT broker listening on mqtt://localhost:${mqttPort}`);
  }

  const flow = buildFlow({ suffix: suffix || require('../src/config').DEFAULT_SUFFIX, broker: host, port: mqttPort, flavor });
  const userDir = path.join(ROOT, 'node-red');
  fs.mkdirSync(userDir, { recursive: true });
  fs.writeFileSync(path.join(userDir, 'flows.json'), JSON.stringify(flow.toJSON(), null, 4));

  const dash = flavor === 'v2' ? '/dashboard/control-center' : '/ui';
  console.log(`Flow installed (${flow.nodes.length} nodes, ${flavor} dashboard, broker ${host}:${mqttPort}).`);
  console.log(`Editor:     http://localhost:${uiPort}/`);
  console.log(`Dashboard:  http://localhost:${uiPort}${dash}`);

  const red = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'node-red', 'red.js'), '--userDir', userDir, '--settings', path.join(userDir, 'settings.js'), '--port', String(uiPort), 'flows.json'], {
    cwd: ROOT, stdio: 'inherit', env: { ...process.env, PORT: String(uiPort) }
  });
  const stop = async () => { red.kill(); if (broker) await broker.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  red.on('exit', async (code) => { if (broker) await broker.close(); process.exit(code || 0); });
})().catch((e) => { console.error(e); process.exit(1); });
