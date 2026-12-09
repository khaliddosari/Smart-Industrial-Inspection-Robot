'use strict';
/**
 * Integration rig: a real Node-RED process running the generated flow, a real (local) MQTT broker, and a test MQTT client.
 * Tests observe and drive the system exactly like the instructor would: by listening to / publishing on the MQTT topics,
 * and by clicking the inject buttons (through Node-RED's admin API).
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const mqtt = require('mqtt');
const { startBroker } = require('../../tools/local-broker');
const { buildFlow } = require('../../src/build-flow');
const { makeConfig } = require('../../src/config');

const ROOT = path.resolve(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startSystem({ flavor = 'classic', mqttPort = 18830, uiPort = 18900, suffix = 'itest', tickSeconds = 0.25 } = {}) {
  const broker = await startBroker({ port: mqttPort });
  const flow = buildFlow({ suffix, broker: 'localhost', port: mqttPort, flavor, tickSeconds });
  const cfg = makeConfig({ suffix });

  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-itest-'));
  fs.writeFileSync(path.join(userDir, 'flows.json'), JSON.stringify(flow.toJSON()));
  fs.writeFileSync(path.join(userDir, 'settings.js'),
    `module.exports = { flowFile: 'flows.json', credentialSecret: false, uiPort: ${uiPort}, uiHost: '127.0.0.1', functionExternalModules: false,\n` +
    "  telemetry: { enabled: false, updateNotification: false },\n" +
    "  logging: { console: { level: 'info', metrics: false, audit: false } }, editorTheme: { projects: { enabled: false }, tours: false } };\n");

  const log = [];
  const red = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'node-red', 'red.js'), '--userDir', userDir, '--settings', path.join(userDir, 'settings.js'), 'flows.json'], { cwd: ROOT });
  red.stdout.on('data', (d) => log.push(String(d)));
  red.stderr.on('data', (d) => log.push(String(d)));
  const started = Date.now();
  while (!log.join('').includes('Started flows')) {
    if (red.exitCode !== null) throw new Error('Node-RED exited early:\n' + log.join(''));
    if (Date.now() - started > 40000) throw new Error('Node-RED did not start in 40 s:\n' + log.join(''));
    await sleep(100);
  }

  // test client: record everything under the namespace
  const messages = [];
  const client = mqtt.connect(`mqtt://localhost:${mqttPort}`, { clientId: 'itest-observer', reconnectPeriod: 0 });
  await new Promise((resolve, reject) => { client.once('connect', resolve); client.once('error', reject); });
  await new Promise((resolve, reject) => client.subscribe(`${cfg.topicBase}/#`, { qos: 1 }, (e) => (e ? reject(e) : resolve())));
  client.on('message', (topic, payload) => {
    const text = payload.toString();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* plain text */ }
    messages.push({ t: Date.now(), topic, text, json, kind: topic.slice(cfg.topicBase.length + 1) });
  });

  const nodeByName = (name) => {
    const n = flow.nodes.find((x) => x.name === name);
    if (!n) throw new Error(`no node named "${name}"`);
    return n;
  };

  const sys = {
    broker, flow, cfg, log, messages, userDir, uiPort,
    mark: () => messages.length,
    of: (kind, since = 0) => messages.slice(since).filter((m) => m.kind === kind),
    last: (kind) => [...messages].reverse().find((m) => m.kind === kind),
    /**
     * Enable or disable a node by name and deploy only that change (Node-RED "modified nodes" deploy, so every other node keeps its
     * memory). This is what an instructor does in the editor by double-clicking a node, ticking "Disabled" and pressing Deploy.
     */
    async setNodeDisabled(name, disabled) {
      const nodes = JSON.parse(JSON.stringify(flow.nodes));
      const n = nodes.find((x) => x.name === name);
      if (!n) throw new Error(`no node named "${name}"`);
      if (disabled) n.d = true; else delete n.d;
      const res = await fetch(`http://127.0.0.1:${uiPort}/flows`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Node-RED-Deployment-Type': 'nodes' }, body: JSON.stringify(nodes)
      });
      if (!res.ok) throw new Error(`deploy failed: HTTP ${res.status} ${await res.text()}`);
    },
    /** click an inject node by its name (what the instructor does in the editor) */
    async inject(name) {
      const id = nodeByName(name).id;
      const res = await fetch(`http://127.0.0.1:${uiPort}/inject/${id}`, { method: 'POST' });
      if (!res.ok) throw new Error(`inject "${name}" failed: HTTP ${res.status}`);
    },
    /** publish an operator command the way another MQTT client would */
    command(text) {
      return new Promise((resolve, reject) => client.publish(cfg.topics.control, text, { qos: 1 }, (e) => (e ? reject(e) : resolve())));
    },
    publish(topic, payload) {
      return new Promise((resolve, reject) => client.publish(topic, typeof payload === 'string' ? payload : JSON.stringify(payload), { qos: 1 }, (e) => (e ? reject(e) : resolve())));
    },
    /** wait until a message of this kind (state | telemetry | alerts | control) arrives that satisfies pred; looks at messages after `since` */
    async waitFor(kind, pred, { since = sys.mark(), timeout = 15000, what = '' } = {}) {
      const deadline = Date.now() + timeout;
      let i = since;
      while (Date.now() < deadline) {
        while (i < messages.length) {
          const m = messages[i++];
          if (m.kind === kind && (!pred || pred(m.json ?? m.text, m))) return m;
        }
        await sleep(25);
      }
      const recent = messages.slice(-6).map((m) => `${m.kind}: ${m.text.slice(0, 140)}`).join('\n  ');
      throw new Error(`timed out after ${timeout} ms waiting for ${kind} ${what}\n  last messages:\n  ${recent}`);
    },
    waitState: (name, opts = {}) => sys.waitFor('state', (s) => s.state === name, { what: `state ${name}`, ...opts }),
    errors: () => log.join('').split('\n').filter((l) => /\[(error|warn)\]/.test(l) && !/Using unencrypted credentials|Projects disabled/.test(l)),
    async stop() {
      try { client.end(true); } catch (e) { /* ignore */ }
      red.kill();
      await sleep(300);
      try { await broker.close(); } catch (e) { /* ignore */ }
      try { fs.rmSync(userDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  };
  return sys;
}

module.exports = { startSystem, sleep };
