#!/usr/bin/env node
'use strict';
/**
 * Builds the Node-RED flow JSON.
 *
 *   node src/build-flow.js                         writes flows/*.json (classic dashboard and Dashboard 2.0)
 *   node src/build-flow.js --suffix g07            topics become industrial/robot01_g07/...
 *   node src/build-flow.js --broker localhost      points both MQTT clients at a local broker
 *   node src/build-flow.js --dashboard classic --out x.json
 *
 * Sources: src/config.js, src/functions/*.js (one file per Function node), src/ui/** (dashboard panels).
 */
const fs = require('node:fs');
const path = require('node:path');
const { makeConfig, DEFAULT_SUFFIX } = require('./config');
const { Flow } = require('./lib/flow-builder');
const { loadPanels, loadRuntime, loadTheme, loadShell } = require('./ui/panels');
const { createClassic } = require('./ui/classic');

const ROOT = path.resolve(__dirname, '..');

// colours of the editor groups: robot side teal, simulated world amber, control center indigo
const COLOR = { robot: '#0f766e', world: '#b45309', cc: '#3730a3', cfg: '#475569' };

function parseArgs(argv) {
  const args = { dashboard: 'both', broker: 'broker.emqx.io', port: 1883, suffix: DEFAULT_SUFFIX, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--suffix') args.suffix = next();
    else if (a === '--broker') args.broker = next();
    else if (a === '--port') args.port = Number(next());
    else if (a === '--dashboard') args.dashboard = next();
    else if (a === '--out') args.out = next();
    else if (a === '--help' || a === '-h') { console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0]); process.exit(0); }
    else throw new Error(`unknown argument ${a}`);
  }
  return args;
}

function buildFlow({ suffix, broker, port, flavor, tickSeconds = 1 }) {
  const cfg = makeConfig({ suffix });
  const flow = new Flow();
  const panels = loadPanels();
  const runtime = loadRuntime();
  for (const p of panels) p.runtime = runtime;

  // dashboard pages and groups (widths are grid columns)
  const ui = createUi(flavor, flow);
  ui.tab('control', 'Industrial Robot Control Center', 'dashboard');
  ui.tab('sim', 'Simulation Lab', 'build');
  ui.group('status', 'control', 'Status', 12);
  ui.group('route', 'control', 'Route', 12);
  ui.group('ops', 'control', 'Controls', 6);
  ui.group('alerts', 'control', 'Alerts', 6);
  ui.group('simlab', 'sim', 'Simulation Lab', 12);

  // tab 0: overview and configuration
  const t0 = flow.tab('tab0', '0. Overview and Configuration',
    'A simulated industrial inspection robot (tab 1), a control center with a dashboard (tab 2) and the MQTT link between them.');
  const t1 = flow.tab('tab1', '1. Robot and Environment',
    'The robot side: simulated sensors, battery, safety rules, navigation and the MQTT messages the robot publishes. It talks to the control center only through MQTT.');
  const t2 = flow.tab('tab2', '2. Control Center',
    'The control center side: receives telemetry, state and alerts over MQTT, applies the alert logic, drives the dashboard and publishes operator commands.');

  const T = cfg.topics;
  const c0 = [];
  c0.push(flow.comment('c0-title', t0, 'Smart Industrial Inspection Robot: Node-RED and MQTT (CS1434)', 560, 40,
    `A simulated robot visits four inspection stations (A charging dock, B equipment, C pipeline, D storage), watches temperature, gas, obstacles and battery, and reports to a control center over MQTT. The operator sees a dashboard, gets alerts and sends GO, STOP, HOME and RESET.\n\n* Tab 1: the robot and its environment.\n* Tab 2: the control center, its dashboard and the operator controls.\n* Dashboard: \`/ui\` (classic) or \`/dashboard\` (Dashboard 2.0), with the pages Control Center and Simulation Lab.`));
  c0.push(flow.comment('c0-topics', t0, `MQTT topics: ${cfg.topicBase}/...  (broker ${broker}:${port})`, 560, 90,
    `The broker is public, so every topic ends in a suffix (**${cfg.suffix}**) that keeps other people's messages out.\n\n* \`${T.telemetry}\`: robot to control center, sensor values and location.\n* \`${T.state}\`: robot to control center, state, reason and the result of the last command.\n* \`${T.alerts}\`: published by the control center, read by the dashboard.\n* \`${T.control}\`: control center to robot, plain text GO, STOP, HOME or RESET.\n\nExample alert payload:\n\n    {"severity":"CRITICAL","type":"GAS","station":"Station C","message":"CRITICAL | Hazardous gas detected | Station C | Gas Level: 76 | Robot: EMERGENCY HALT"}\n\nTo use another suffix, run \`npm run build -- --suffix <text>\` and import the new file.`));
  c0.push(flow.comment('c0-notes', t0, 'Notes on the specification', 560, 140,
    `* The spec prints the temperature WARNING band as \`< 50 >= 65\`, which can never be true. Used: NORMAL up to 50, WARNING above 50 up to 65, CRITICAL above 65.\n* The status icons in the spec file are corrupted, so green, yellow and red dots are used.\n* After RESET the robot is HALTED and waits for GO. GO never overrides an EMERGENCY HALT, and RESET is only valid once the critical reading is back below its threshold.\n* After any halt (STOP, obstacle, RESET) the robot moves again only on GO. An obstacle must be gone before GO is accepted.\n* A battery at 20 % or less aborts the route and sends the robot to Station A. GO, STOP and HOME cannot override it. It is released above 30 % while charging.\n* Alerts are made by the control center from the telemetry it receives and published to the alerts topic.`));
  const cfgInject = flow.inject('cfg-load', t0, { name: 'Load configuration (on deploy)', x: 190, y: 250, payload: 'load', once: true, onceDelay: 0.1 });
  const cfgFn = flow.fnSource('cfg-load', t0, {
    name: 'Load System Configuration', x: 490, y: 250,
    source: `// LOAD SYSTEM CONFIGURATION\n// Publishes the configuration object both sides read (global.cfg): MQTT topics, thresholds, battery model and route timing.\n// Change a number here, deploy, and the robot and the control center both follow.\nconst cfg = ${JSON.stringify(cfg, null, 4)};\n\nglobal.set('cfg', cfg);\nnode.status({ fill: 'green', shape: 'dot', text: 'loaded: ' + cfg.topicBase });\nreturn null;\n`
  });
  flow.wire(cfgInject, 0, cfgFn);
  c0.push(cfgInject, cfgFn);
  flow.group('g0-cfg', t0, 'Configuration (thresholds, timing and MQTT topics)', [cfgInject, cfgFn], { color: COLOR.cfg });

  // one MQTT connection per side, so the two halves are independent clients
  const brokerRobot = flow.mqttBroker('robot', 'MQTT broker (robot client)', { host: broker, port });
  const brokerCc = flow.mqttBroker('cc', 'MQTT broker (control-center client)', { host: broker, port });

  // tab 1: robot and environment, left to right: clock, sensors, battery, safety, navigation, MQTT
  const Y = 170; // the main chain
  const startInject = flow.inject('r-start', t1, { name: 'Start robot (on deploy)', x: 230, y: 60, payload: 'start', once: true, onceDelay: 0.5 });
  const initFn = flow.fn('r-init', t1, { name: 'Initialize Robot State', file: 'robot-01-init-state', x: 560, y: 60 });
  const tickInject = flow.inject('r-tick', t1, { name: tickSeconds === 1 ? 'Simulation tick (every 1 s)' : `Simulation tick (every ${tickSeconds} s, TEST SPEED)`, x: 230, y: Y, payload: 'tick', repeat: tickSeconds, once: true, onceDelay: 1.5, extra: { event: 'TICK' } });
  const sensorFn = flow.fn('r-sensors', t1, { name: 'Generate Sensor Readings', file: 'robot-02-sensor-generator', x: 560, y: Y });
  const batteryFn = flow.fn('r-battery', t1, { name: 'Battery Model', file: 'robot-03-battery-model', x: 820, y: Y });
  const safetyFn = flow.fn('r-safety', t1, { name: 'Robot Safety Monitor', file: 'robot-04-safety-monitor', x: 1090, y: Y });
  const gateFn = flow.fn('r-gate', t1, { name: 'Operator Command Gate', file: 'robot-05-command-gate', x: 1370, y: Y });
  const navFn = flow.fn('r-nav', t1, { name: 'Navigation & State Machine', file: 'robot-06-navigation-state-machine', x: 1670, y: Y });
  const buildFn = flow.fn('r-build', t1, {
    name: 'Build State & Telemetry', file: 'robot-07-build-messages', x: 1970, y: Y, outputs: 3,
    labels: ['to state topic', 'to telemetry topic', 'to Simulation Lab']
  });
  const outState = flow.mqttOut('r-out-state', t1, { name: 'MQTT OUT: .../state', topic: T.state, qos: 1, broker: brokerRobot, x: 2290, y: Y - 40 });
  const outTel = flow.mqttOut('r-out-tel', t1, { name: 'MQTT OUT: .../telemetry', topic: T.telemetry, qos: 0, broker: brokerRobot, x: 2290, y: Y + 10 });
  const linkSimOut = flow.linkOut('r-link-sim-out', t1, { name: 'to Simulation Lab', x: 2230, y: Y + 65 });

  flow.wire(startInject, 0, initFn);
  flow.wire(initFn, 0, safetyFn);
  flow.wire(tickInject, 0, sensorFn);
  flow.wire(sensorFn, 0, batteryFn);
  flow.wire(batteryFn, 0, safetyFn);
  flow.wire(safetyFn, 0, gateFn);
  flow.wire(gateFn, 0, navFn);
  flow.wire(navFn, 0, buildFn);
  flow.wire(buildFn, 0, outState);
  flow.wire(buildFn, 1, outTel);
  flow.wire(buildFn, 2, linkSimOut);

  // operator commands arriving from the control center
  const inControl = flow.mqttIn('r-in-control', t1, { name: 'MQTT IN: .../control', topic: T.control, qos: 1, broker: brokerRobot, x: 230, y: 320 });
  const parseFn = flow.fn('r-parse', t1, { name: 'Parse Operator Command', file: 'robot-08-parse-command', x: 560, y: 320 });
  flow.wire(inControl, 0, parseFn);
  flow.wire(parseFn, 0, safetyFn);

  // manual overrides for the live demo: click an inject node to set a sensor value
  const overrides = [
    ['Gas 20 (normal)', '{"gas":20}'], ['Gas 55 (warning)', '{"gas":55}'], ['Gas 75 (critical)', '{"gas":75}'],
    ['Temperature 38 \u00b0C (normal)', '{"temperature":38}'], ['Temperature 58 \u00b0C (warning)', '{"temperature":58}'], ['Temperature 70 \u00b0C (critical)', '{"temperature":70}'],
    ['Obstacle on', '{"obstacle":true}'], ['Obstacle off (path clear)', '{"obstacle":false}'],
    ['Battery 64 %', '{"battery":64}'], ['Battery 28 % (low warning)', '{"battery":28}'], ['Battery 18 % (auto return)', '{"battery":18}'],
    ['Release all sensors to auto', '{"auto":true}'],
    ['Custom override (edit me)', '{"gas":75,"temperature":40}']
  ];
  const overrideNodes = overrides.map(([name, payload], i) => flow.inject(`r-ovr-${i}`, t1, { name, x: 260, y: 500 + i * 40, payload, payloadType: 'json' }));
  const applyFn = flow.fn('r-apply', t1, { name: 'Apply Manual Overrides', file: 'robot-09-apply-overrides', x: 760, y: 680 });
  overrideNodes.forEach((n) => flow.wire(n, 0, applyFn));
  flow.wire(applyFn, 0, safetyFn);

  // the Simulation Lab dashboard page feeds the same override node, so a slider and an inject node do the same thing
  const linkSimIn = flow.linkIn('r-link-sim-in', t1, { name: 'from robot: status', x: 230, y: 1110 });
  flow.linkPair(linkSimOut, linkSimIn);
  const labPanel = panels.find((p) => p.key === 'simlab');
  const labNode = ui.template(t1, 'simlab', labPanel, { x: 480, y: 1110, outputs: 1 });
  flow.wire(linkSimIn, 0, labNode);
  flow.wire(labNode, 0, applyFn);

  flow.group('g1-start', t1, 'Robot: start-up', [startInject, initFn], { color: COLOR.robot });
  flow.group('g1-env', t1, 'Environment: clock, sensors and battery', [tickInject, sensorFn, batteryFn], { color: COLOR.world });
  flow.group('g1-brain', t1, 'Robot: safety rules and navigation (priority: emergency, low battery, obstacle, operator)', [safetyFn, gateFn, navFn], { color: COLOR.robot });
  flow.group('g1-pub', t1, 'Robot: publish to MQTT', [buildFn, outState, outTel, linkSimOut], { color: COLOR.robot });
  flow.group('g1-cmd', t1, 'Robot: operator commands (MQTT in)', [inControl, parseFn], { color: COLOR.robot });
  flow.group('g1-ovr', t1, 'Environment: manual overrides (click an inject node to set a sensor value)', [...overrideNodes, applyFn], { color: COLOR.world });
  flow.group('g1-lab', t1, 'Environment: Simulation Lab (dashboard page)', [linkSimIn, labNode], { color: COLOR.world });

  // tab 2: control center
  const inTel = flow.mqttIn('c-in-tel', t2, { name: 'MQTT IN: .../telemetry', topic: T.telemetry, qos: 0, broker: brokerCc, x: 250, y: 90 });
  const inState = flow.mqttIn('c-in-state', t2, { name: 'MQTT IN: .../state', topic: T.state, qos: 1, broker: brokerCc, x: 250, y: 220 });
  const inAlerts = flow.mqttIn('c-in-alerts', t2, { name: 'MQTT IN: .../alerts', topic: T.alerts, qos: 1, broker: brokerCc, x: 250, y: 350 });
  const dbgTel = flow.debug('c-dbg-tel', t2, { name: 'DEBUG telemetry (disabled)', x: 560, y: 470 });
  const dbgState = flow.debug('c-dbg-state', t2, { name: 'DEBUG state (disabled)', x: 560, y: 510 });
  const dbgAlerts = flow.debug('c-dbg-alerts', t2, { name: 'DEBUG alerts (disabled)', x: 560, y: 550 });
  [[inTel, dbgTel], [inState, dbgState], [inAlerts, dbgAlerts]].forEach(([a, b]) => flow.wire(a, 0, b));

  const procTel = flow.fn('c-proc-tel', t2, { name: 'Process Telemetry', file: 'cc-02-process-telemetry', x: 600, y: 90, outputs: 2, labels: ['to Alert Logic', 'to dashboard view'] });
  const procState = flow.fn('c-proc-state', t2, { name: 'Process Robot State', file: 'cc-03-process-state', x: 600, y: 220 });
  const procAlert = flow.fn('c-proc-alert', t2, { name: 'Process Alert', file: 'cc-05-process-alert', x: 600, y: 350, outputs: 2, labels: ['to dashboard view', 'to operator pop-up'] });
  flow.wire(inTel, 0, procTel);
  flow.wire(inState, 0, procState);
  flow.wire(inAlerts, 0, procAlert);

  const alertFn = flow.fn('c-alert', t2, { name: 'Alert Logic', file: 'cc-04-alert-logic', x: 900, y: 90 });
  const outAlerts = flow.mqttOut('c-out-alerts', t2, { name: 'MQTT OUT: .../alerts', topic: T.alerts, qos: 1, broker: brokerCc, x: 1180, y: 90 });
  flow.wire(procTel, 0, alertFn);
  flow.wire(alertFn, 0, outAlerts);

  const composeFn = flow.fn('c-compose', t2, { name: 'Compose Dashboard View', file: 'cc-06-compose-view', x: 1180, y: 300 });
  flow.wire(procTel, 1, composeFn);
  flow.wire(procState, 0, composeFn);
  flow.wire(procAlert, 0, composeFn);

  // start-up and the telemetry link watchdog
  const ccStart = flow.inject('c-start', t2, { name: 'Start control center (on deploy)', x: 250, y: 690, payload: 'start', once: true, onceDelay: 0.6 });
  const ccInit = flow.fn('c-init', t2, { name: 'Initialize Control Center State', file: 'cc-01-init-state', x: 600, y: 690 });
  const wdTick = flow.inject('c-wd-tick', t2, { name: 'Watchdog tick (every 1 s)', x: 250, y: 770, payload: 'tick', repeat: 1, once: true, onceDelay: 2 });
  const wdFn = flow.fn('c-wd', t2, { name: 'Telemetry Link Watchdog', file: 'cc-07-link-watchdog', x: 600, y: 770, outputs: 2, labels: ['to Alert Logic', 'to dashboard view'] });
  flow.wire(ccStart, 0, ccInit);
  flow.wire(ccInit, 0, composeFn);
  flow.wire(wdTick, 0, wdFn);
  flow.wire(wdFn, 0, alertFn);
  flow.wire(wdFn, 1, composeFn);

  // operator control panel: dashboard buttons -> MQTT
  const btnDefs = [
    { key: 'go', name: 'Button: GO', label: 'GO', payload: 'GO', bgcolor: '#ececee', color: '#111113', tooltip: 'Start or resume the inspection route' },
    { key: 'stop', name: 'Button: STOP', label: 'STOP', payload: 'STOP', bgcolor: '#202024', color: '#ececee', tooltip: 'Pause the robot where it is' },
    { key: 'home', name: 'Button: RETURN HOME', label: 'RETURN HOME', payload: 'HOME', bgcolor: '#202024', color: '#ececee', tooltip: 'Send the robot back to Station A' },
    { key: 'reset', name: 'Button: RESET', label: 'RESET', payload: 'RESET', bgcolor: '#202024', color: '#ececee', tooltip: 'Clear an EMERGENCY HALT (only valid once the hazard is gone)' }
  ];
  const buildCmd = flow.fn('c-cmd', t2, { name: 'Build Operator Command', file: 'cc-08-build-command', x: 740, y: 960, outputs: 2, labels: ['to control topic', 'to dashboard view'] });
  const outControl = flow.mqttOut('c-out-control', t2, { name: 'MQTT OUT: .../control', topic: T.control, qos: 1, broker: brokerCc, x: 1040, y: 940 });
  const buttons = btnDefs.map((d, i) => {
    const b = ui.button(t2, 'ops', { ...d, order: i + 2, width: 3 }, { x: 290, y: 880 + i * 50 });
    flow.wire(b, 0, buildCmd);
    return b;
  });
  flow.wire(buildCmd, 0, outControl);
  flow.wire(buildCmd, 1, composeFn);

  // dashboard widgets (one panel per requirement of section 8)
  const theme = ui.globalStyle(t2, 'status', [loadTheme(), loadShell(ui.flavor === 'v2' ? 'd2' : 'classic'), ...(ui.flavor === 'v2' ? panels.map((p) => p.css) : [])].join('\n'), { x: 1580, y: 60 });
  const ccPanels = panels.filter((p) => p.key !== 'simlab');
  const panelNodes = ccPanels.map((p, i) => {
    const n = ui.template(t2, p.group, p, { x: 1580, y: 160 + i * 50 });
    flow.wire(composeFn, 0, n);
    return n;
  });
  const toast = ui.toast(t2, { name: 'Operator pop-up (warning and critical alerts)', displayTime: 8 }, { x: 1580, y: 160 + ccPanels.length * 50 + 40 });
  flow.wire(procAlert, 1, toast);

  flow.group('g2-sub', t2, 'Control center: MQTT in', [inTel, inState, inAlerts], { color: COLOR.cc });
  flow.group('g2-dbg', t2, 'Control center: debug taps (disabled, enable to inspect traffic)', [dbgTel, dbgState, dbgAlerts], { color: COLOR.cfg });
  flow.group('g2-proc', t2, 'Control center: process incoming data', [procTel, procState, procAlert], { color: COLOR.cc });
  flow.group('g2-alert', t2, 'Control center: alert logic, MQTT out', [alertFn, outAlerts], { color: COLOR.cc });
  flow.group('g2-view', t2, 'Control center: dashboard view model', [composeFn], { color: COLOR.cc });
  flow.group('g2-widgets', t2, 'Control center: dashboard widgets', [theme, ...panelNodes, toast], { color: COLOR.cc });
  flow.group('g2-ops', t2, 'Control center: operator buttons, MQTT out', [...buttons, buildCmd, outControl], { color: COLOR.cc });
  flow.group('g2-wd', t2, 'Control center: start-up and telemetry link watchdog', [ccStart, ccInit, wdTick, wdFn], { color: COLOR.cc });

  return flow;
}

function createUi(flavor, flow) {
  const theme = { titlebar: '#0e0e10', page: '#121214', groupText: '#ececee', sx: 90, sy: 8 }; // grid unit size in px
  if (flavor === 'classic') return createClassic(flow, { title: 'Industrial Robot Control Center', theme });
  if (flavor === 'v2') {
    const { createDashboard2 } = require('./ui/dashboard2');
    return createDashboard2(flow, { title: 'Industrial Robot Control Center', theme });
  }
  throw new Error(`unknown dashboard flavour "${flavor}"`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const flavors = args.dashboard === 'both' ? ['classic', 'v2'] : [args.dashboard];
  for (const flavor of flavors) {
    let flow;
    try {
      flow = buildFlow({ suffix: args.suffix, broker: args.broker, port: args.port, flavor });
    } catch (e) {
      if (flavor === 'v2' && /Cannot find module '.\/ui\/dashboard2'/.test(String(e.message))) { console.log('(Dashboard 2.0 adapter not written yet: skipped)'); continue; }
      throw e;
    }
    const name = flavor === 'classic' ? 'smart-industrial-inspection-robot-classic-dashboard.json' : 'smart-industrial-inspection-robot-dashboard2.json';
    const out = args.out && flavors.length === 1 ? path.resolve(args.out) : path.join(ROOT, 'flows', name);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(flow.toJSON(), null, 4) + '\n');
    console.log(`wrote ${path.relative(ROOT, out)}  (${flow.nodes.length} nodes, topic suffix "${makeConfig({ suffix: args.suffix }).suffix}", broker ${args.broker}:${args.port})`);
  }
}

if (require.main === module) main();
module.exports = { buildFlow };
