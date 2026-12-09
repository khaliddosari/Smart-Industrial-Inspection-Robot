'use strict';
/**
 * Tests of the browser edition's flow runtime (web/src/engine.js), run in Node with a virtual clock.
 *
 * They execute the REAL generated flow (the Dashboard 2.0 variant: every Function node, Inject node, MQTT node and dashboard node)
 * through the runtime and the in-page broker, and drive it like the dashboard does: buttons, the Simulation Lab and an outside
 * MQTT client. So they check two things at once: that the runtime behaves like Node-RED, and that the browser edition obeys the
 * specification exactly like the Node-RED flow does.
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildWebData, PLACEHOLDER } = require('../../tools/build-web');
const { Engine } = require('../../web/src/engine');
const { LoopbackTransport } = require('../../web/src/transports');
const { clock } = require('../helpers/clock');
const { mulberry32 } = require('../helpers/robot-rig');

const DATA = buildWebData();
const SUFFIX = 'wtest';
const BASE = `industrial/robot01_${SUFFIX}`;
const FLOW = JSON.parse(JSON.stringify(DATA.flow).split(PLACEHOLDER).join(SUFFIX)); // what the page does at start-up

/** a virtual scheduler: timers fire in order of their due time while advance() moves the (fake) clock */
class FakeTimers {
  constructor() { this.t = 0; this.ids = 0; this.seq = 0; this.q = []; }
  setTimeout(fn, ms) { const id = ++this.ids; this.q.push({ id, due: this.t + Math.max(0, ms), seq: ++this.seq, fn, every: 0 }); return id; }
  setInterval(fn, ms) { const id = ++this.ids; this.q.push({ id, due: this.t + ms, seq: ++this.seq, fn, every: ms }); return id; }
  clearTimeout(id) { this.q = this.q.filter((x) => x.id !== id); }
  clearInterval(id) { this.clearTimeout(id); }
  advance(ms) {
    const target = this.t + ms;
    for (;;) {
      this.q.sort((a, b) => a.due - b.due || a.seq - b.seq);
      const next = this.q[0];
      if (!next || next.due > target) break;
      this.q.shift();
      this.setNow(next.due);
      if (next.every) { next.due += next.every; next.seq = ++this.seq; this.q.push(next); }
      next.fn();
    }
    this.setNow(target);
  }
  setNow(t) { clock.advance(t - this.t); this.t = t; }
}

class WebRig {
  constructor() {
    clock.install();
    this.realRandom = Math.random;
    Math.random = mulberry32(2026);
    this.timers = new FakeTimers();
    this.transport = new LoopbackTransport({ timers: this.timers });
    this.mqtt = []; // everything an outside subscriber to industrial/robot01_wtest/# sees
    this.outside = this.transport.externalClient('outside MQTT client');
    this.outside.subscribe(`${BASE}/#`, 1);
    this.outside.onMessage((topic, payload, qos) => this.mqtt.push({ topic, payload, qos, json: tryJson(payload) }));
    this.panelMsgs = {}; this.toasts = []; this.errors = [];
    this.engine = new Engine({
      nodes: FLOW, transport: this.transport, timers: this.timers,
      ui: {
        panel: (id, msg, def) => { this.panelMsgs[def.panel] = msg.payload; if (def.panel === 'overview') this.views = (this.views || 0) + 1; },
        toast: (id, msg) => this.toasts.push(msg)
      },
      hooks: { onError: (node, e) => this.errors.push(`${node.name}: ${e.message}`) }
    });
    this.engine.start();
  }

  get view() { return this.panelMsgs.overview; }
  get robot() { return this.view.robot; }
  get state() { return this.view.robot.state; }
  get lastCommand() { return this.view.command.last; }

  advance(seconds) { this.timers.advance(seconds * 1000); return this; }
  /** advance one second at a time until pred() is true (max `max` seconds) */
  until(pred, max = 120, what = 'condition') {
    for (let i = 0; i < max; i++) { if (pred()) return this; this.advance(1); }
    if (pred()) return this;
    throw new Error(`${what} not reached within ${max} s; robot: ${this.view && this.robot.statusText}`);
  }

  button(key) {
    const def = FLOW.find((n) => n.type === 'ui-button' && String(n.className).includes(`ncc-btn-${key}`));
    assert.ok(def, `button ${key} exists`);
    this.engine.pressButton(def.id);
    return this.advance(0.2); // the command travels through the broker and the robot answers
  }
  lab(payload) {
    const def = FLOW.find((n) => n.panel === 'simlab');
    this.engine.panelSend(def.id, payload);
    return this.advance(0.2);
  }
  publish(topic, payload) { this.outside.publish(topic, payload, { qos: 1 }); return this.advance(0.2); }

  alerts() { return this.mqtt.filter((m) => m.topic === `${BASE}/alerts`).map((m) => m.json); }

  dispose() { this.engine.stop(); Math.random = this.realRandom; clock.uninstall(); }
}

function tryJson(s) { try { return JSON.parse(s); } catch (e) { return undefined; } }

let rig;
beforeEach(() => { rig = new WebRig(); });
afterEach(() => { rig.dispose(); });

describe('browser edition: the flow runtime', () => {
  it('starts like Node-RED: configuration first, then robot and control center; telemetry reaches the dashboard through the broker', () => {
    rig.advance(5);
    assert.equal(rig.errors.length, 0, rig.errors.join('\n'));
    assert.equal(rig.view.link.status, 'OK');
    assert.equal(rig.view.link.text, 'Telemetry live');
    assert.equal(rig.state, 'CHARGING');
    assert.equal(rig.robot.location, 'Station A');
    assert.equal(rig.view.meta.topicBase, BASE);
    assert.equal(rig.engine.globalContext.get('cfg').suffix, SUFFIX);
    const kinds = new Set(rig.mqtt.map((m) => m.topic.split('/').pop()));
    assert.ok(kinds.has('telemetry') && kinds.has('state'));
  });

  it('uses the flow\'s own MQTT contract: four topics, QoS 0 for telemetry and 1 for the rest, two separate clients', () => {
    const qos = {};
    for (const n of FLOW.filter((x) => x.type === 'mqtt in' || x.type === 'mqtt out')) qos[n.topic.split('/').pop()] = n.qos;
    assert.deepEqual(qos, { telemetry: '0', state: '1', alerts: '1', control: '1' });
    assert.equal(FLOW.filter((n) => n.type === 'mqtt-broker').length, 2);
    rig.advance(3);
    const tel = rig.mqtt.find((m) => m.topic === `${BASE}/telemetry`);
    const st = rig.mqtt.find((m) => m.topic === `${BASE}/state`);
    assert.deepEqual(Object.keys(tel.json).slice(0, 5), ['temperature', 'gas', 'battery', 'obstacle', 'location']);
    assert.equal(tel.json.location, 'Station A');
    assert.ok(st.json.state && st.json.reason);
    // the robot's client and the control center's client are different broker clients
    const publishers = new Set(); rig.transport.onTraffic((e) => publishers.add(e.from));
    rig.button('go');
    rig.advance(3);
    assert.ok(publishers.size >= 2, `both sides publish: ${[...publishers].join(' / ')}`);
  });

  it('GO runs the whole inspection route A, B, C, D and back to A, where the robot charges', () => {
    rig.advance(4);
    rig.button('go');
    assert.equal(rig.lastCommand.result, 'ACCEPTED');
    const seen = []; const states = [];
    const t0 = rig.timers.t;
    rig.until(() => {
      const key = `${rig.state}@${rig.robot.location}`;
      if (seen[seen.length - 1] !== key) seen.push(key);
      if (states[states.length - 1] !== rig.state) states.push(rig.state);
      return rig.state === 'CHARGING' && seen.some((k) => k.startsWith('INSPECTING@Station D'));
    }, 90, 'route complete');
    const inspected = seen.filter((k) => k.startsWith('INSPECTING')).map((k) => k.split('@')[1]);
    assert.deepEqual(inspected, ['Station B', 'Station C', 'Station D']);
    assert.ok(states.includes('MOVING') && states.includes('RETURNING'));
    assert.equal(rig.robot.location, 'Station A');
    const seconds = (rig.timers.t - t0) / 1000;
    assert.ok(seconds >= 36 && seconds <= 46, `a route takes about 39 ticks, took ${seconds} s`);
    assert.equal(rig.errors.length, 0, rig.errors.join('\n'));
  });

  it('critical gas: EMERGENCY HALT, a CRITICAL alert in the specification\'s format, GO and an early RESET refused, then RESET and GO accepted', () => {
    rig.advance(4); rig.button('go');
    rig.until(() => rig.state === 'INSPECTING' && rig.robot.location === 'Station C', 60, 'inspecting Station C');
    rig.lab({ gas: 76 });
    assert.equal(rig.state, 'EMERGENCY HALT');
    assert.match(rig.robot.statusText, /CRITICAL GAS AT STATION C/);
    const alert = rig.alerts().find((a) => a.severity === 'CRITICAL' && a.type === 'GAS');
    assert.ok(alert, 'a CRITICAL GAS alert was published on the alerts topic');
    assert.equal(alert.message, 'CRITICAL | Hazardous gas detected | Station C | Gas Level: 76 | Robot: EMERGENCY HALT');
    assert.ok(rig.toasts.some((t) => /Critical/.test(t.topic) && t.ui_update.color === '#e5484d'), 'the operator pop-up was raised');
    assert.equal(rig.view.safety.level, 'CRITICAL');

    rig.button('go');
    assert.equal(rig.lastCommand.result, 'REJECTED'); assert.equal(rig.state, 'EMERGENCY HALT');
    rig.button('reset');
    assert.equal(rig.lastCommand.result, 'REJECTED'); assert.equal(rig.state, 'EMERGENCY HALT');
    assert.match(rig.lastCommand.reason, /gas/i);

    rig.lab({ gas: 20 });
    rig.button('reset');
    assert.equal(rig.lastCommand.result, 'ACCEPTED');
    assert.equal(rig.state, 'HALTED');
    rig.button('go');
    assert.equal(rig.lastCommand.result, 'ACCEPTED');
    rig.until(() => rig.state === 'MOVING' || rig.state === 'INSPECTING', 10, 'moving again');
    assert.equal(rig.errors.length, 0, rig.errors.join('\n'));
  });

  it('warning thresholds raise WARNING alerts without stopping the robot', () => {
    rig.advance(4); rig.button('go'); rig.advance(3);
    rig.lab({ gas: 55, temperature: 58 });
    rig.advance(2);
    const warnings = rig.alerts().filter((a) => a.severity === 'WARNING').map((a) => a.type).sort();
    assert.deepEqual(warnings, ['GAS', 'TEMPERATURE']);
    assert.ok(['MOVING', 'INSPECTING'].includes(rig.state), `robot keeps going, state ${rig.state}`);
    assert.equal(rig.view.safety.level, 'WARNING');
  });

  it('an obstacle halts the robot with the exact status text; GO is refused until the path is clear', () => {
    rig.advance(4); rig.button('go'); rig.advance(2);
    rig.lab({ obstacle: true });
    assert.equal(rig.state, 'HALTED');
    assert.equal(rig.robot.statusText, 'HALTED: OBSTACLE DETECTED');
    rig.button('go');
    assert.equal(rig.lastCommand.result, 'REJECTED');
    rig.lab({ obstacle: false });
    rig.button('go');
    assert.equal(rig.lastCommand.result, 'ACCEPTED');
  });

  it('low battery (18 %) aborts the mission and returns to Station A; GO is refused until the battery exceeds 30 % while charging', () => {
    rig.advance(4); rig.button('go'); rig.advance(3);
    rig.lab({ battery: 18 });
    rig.advance(1.2);
    assert.equal(rig.state, 'RETURNING');
    rig.button('go');
    assert.equal(rig.lastCommand.result, 'REJECTED');
    rig.until(() => rig.state === 'CHARGING', 40, 'docked');
    assert.equal(rig.robot.location, 'Station A');
    rig.button('go');
    assert.equal(rig.lastCommand.result, 'REJECTED');
    rig.until(() => rig.view.sensors.battery.value > 30, 30, 'battery above 30 %');
    rig.button('go');
    assert.equal(rig.lastCommand.result, 'ACCEPTED');
  });

  it('an outside MQTT client can drive the robot: STOP and GO published on the control topic are obeyed and answered on the state topic', () => {
    rig.advance(4);
    rig.publish(`${BASE}/control`, 'GO');
    rig.until(() => rig.state === 'MOVING', 5, 'moving after an MQTT GO');
    rig.publish(`${BASE}/control`, 'stop'); // lower case is accepted
    assert.equal(rig.state, 'HALTED');
    const answer = [...rig.mqtt].reverse().find((m) => m.topic === `${BASE}/state`).json;
    assert.equal(answer.last_command.command, 'STOP');
    assert.equal(answer.last_command.source, 'mqtt');
    assert.ok(rig.mqtt.some((m) => m.topic === `${BASE}/control` && m.payload === 'stop'));
  });

  it('the telemetry watchdog marks the link LOST when the robot goes silent, raises a CRITICAL alert, and resolves it when data resumes', () => {
    rig.advance(5);
    const tick = FLOW.find((n) => n.type === 'inject' && n.name.startsWith('Simulation tick'));
    rig.engine.stopNode(tick.id); // the robot's clock stops
    rig.advance(8);
    assert.equal(rig.view.link.status, 'LOST');
    assert.ok(rig.alerts().some((a) => a.type === 'COMMUNICATION' && a.severity === 'CRITICAL'), 'link-lost alert');
    rig.engine.nodes[tick.id].start();
    rig.advance(4);
    assert.equal(rig.view.link.status, 'OK');
    assert.ok(rig.alerts().some((a) => a.type === 'COMMUNICATION' && a.status === 'RESOLVED'), 'link-restored notice');
  });

  it('"Reset simulation" in the Simulation Lab puts the robot back at Station A, docked, with every sensor released', () => {
    rig.advance(4); rig.button('go'); rig.advance(8);
    rig.lab({ gas: 60 });
    rig.lab({ reset: true });
    rig.advance(1.5);
    assert.equal(rig.state, 'CHARGING');
    assert.equal(rig.robot.location, 'Station A');
    assert.ok(rig.panelMsgs.simlab.pins.gas === null, 'the held gas value was released');
  });

  it('values vary between ticks (nothing is the same every cycle)', () => {
    rig.advance(3);
    const temps = new Set();
    for (let i = 0; i < 8; i++) { rig.advance(1); temps.add(rig.view.sensors.temperature.value); }
    assert.ok(temps.size >= 4, `temperature varied: ${[...temps].join(', ')}`);
  });
});

describe('browser edition: it runs the delivered flow, not a copy of it', () => {
  const normalise = (s) => s.split(PLACEHOLDER).join('X').split('gc753').join('X'); // the topic suffix is the only intended difference

  it('every Function node has exactly the source code of flows/*-dashboard2.json', () => {
    const delivered = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'flows', 'smart-industrial-inspection-robot-dashboard2.json'), 'utf8'));
    const want = delivered.filter((n) => n.type === 'function');
    const got = DATA.flow.filter((n) => n.type === 'function');
    assert.equal(got.length, want.length);
    for (const w of want) {
      const g = got.find((x) => x.id === w.id);
      assert.ok(g, `Function node "${w.name}" is in the browser edition`);
      assert.equal(normalise(g.func), normalise(w.func), `source of "${w.name}"`);
      assert.deepEqual(g.wires, w.wires, `wiring of "${w.name}"`);
    }
  });

  it('the Inject, MQTT, link and dashboard nodes and their wiring are the delivered ones too', () => {
    const delivered = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'flows', 'smart-industrial-inspection-robot-dashboard2.json'), 'utf8'));
    const runtime = new Set(['inject', 'mqtt in', 'mqtt out', 'link in', 'link out', 'ui-button', 'ui-notification', 'ui-template']);
    for (const w of delivered.filter((n) => runtime.has(n.type) && !(n.type === 'ui-template' && !n.group))) {
      const g = DATA.flow.find((x) => x.id === w.id);
      assert.ok(g, `${w.type} "${w.name}" is in the browser edition`);
      assert.deepEqual(g.wires || [], w.wires || [], `wiring of "${w.name}"`);
      if (w.type === 'mqtt in' || w.type === 'mqtt out') assert.deepEqual([normalise(g.topic), g.qos, g.retain], [normalise(w.topic), w.qos, w.retain], `MQTT settings of "${w.name}"`);
      if (w.type === 'inject') assert.deepEqual([g.repeat, g.once, g.onceDelay, g.payload, g.payloadType], [w.repeat, w.once, w.onceDelay, w.payload, w.payloadType], `timing and payload of "${w.name}"`);
    }
  });

  it('refuses node types it cannot run and wires that lead nowhere, instead of silently losing logic', () => {
    const timers = new FakeTimers();
    const transport = new LoopbackTransport({ timers });
    assert.throws(() => new Engine({ nodes: [{ id: 'a', type: 'switch', name: 'route it', wires: [[]] }], transport, timers }), /does not support the node type "switch"/);
    assert.throws(() => new Engine({ nodes: [{ id: 'a', type: 'function', name: 'f', func: 'return msg;', outputs: 1, wires: [['missing']] }], transport, timers }), /wired to a node that does not exist/);
    assert.throws(() => new Engine({ nodes: [{ id: 'a', type: 'function', name: 'broken', func: 'return (;', outputs: 1, wires: [[]] }], transport, timers }), /syntax error in the Function node "broken"/);
  });

  it('follows Node-RED\'s return rules and clones a message that fans out to several wires', () => {
    const timers = new FakeTimers();
    const transport = new LoopbackTransport({ timers });
    const seen = [];
    const sink = (id) => ({ id, type: 'function', name: id, func: `msg.touched = (msg.touched || 0) + 1; flow.get('seen') ; context.set('n', 1); return null;`, outputs: 1, wires: [[]], z: 't' });
    const nodes = [
      { id: 'in', type: 'inject', name: 'in', props: [{ p: 'payload' }], payload: '{"a":1}', payloadType: 'json', repeat: '', once: true, onceDelay: '0.1', wires: [['split']] },
      // output 1 gets two messages, output 2 gets one, output 3 nothing; output 1 fans out to two sinks
      { id: 'split', type: 'function', name: 'split', func: 'return [[{payload: 1}, {payload: 2}], {payload: 3}, null];', outputs: 3, wires: [['s1', 's2'], ['s3'], []], z: 't' },
      sink('s1'), sink('s2'), sink('s3')
    ];
    const engine = new Engine({ nodes, transport, timers, hooks: { onError: (n, e) => { throw e; } } });
    for (const id of ['s1', 's2', 's3']) { const n = engine.nodes[id]; const orig = n.receive.bind(n); n.receive = (m) => { seen.push([id, m.payload, m.touched]); orig(m); }; }
    engine.start(); timers.advance(500);
    assert.deepEqual(seen.map((s) => `${s[0]}:${s[1]}`), ['s1:1', 's2:1', 's1:2', 's2:2', 's3:3']);
    assert.ok(seen.every((s) => s[2] === undefined), 'each sink got its own copy (no shared mutation)');
  });
});
