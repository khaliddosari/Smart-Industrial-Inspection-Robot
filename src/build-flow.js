#!/usr/bin/env node
'use strict';
/**
 * Builds the Node-RED flow JSON for the Smart Industrial Inspection Robot.
 *
 *   node src/build-flow.js                                 -> flows/*.json  (classic dashboard AND Dashboard 2.0 variants)
 *   node src/build-flow.js --suffix g07                    -> end every MQTT topic base in "g07" (industrial/robot01_g07/...)
 *   node src/build-flow.js --broker localhost              -> point both MQTT clients at a local broker (Mosquitto / Aedes)
 *   node src/build-flow.js --dashboard classic --out x.json
 *
 * Sources: src/config.js (numbers), src/functions/*.js (function-node code), src/ui/** (dashboard panels).
 */
const fs = require('node:fs');
const path = require('node:path');
const { makeConfig, DEFAULT_SUFFIX } = require('./config');
const { Flow } = require('./lib/flow-builder');
const { loadPanels, loadRuntime, loadTheme, loadShell } = require('./ui/panels');
const { createClassic } = require('./ui/classic');

const ROOT = path.resolve(__dirname, '..');

// ---- colours of the editor groups: robot side = teal, simulated world = amber, control center = indigo ----------------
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

// ----------------------------------------------------------------------------------------------------------------------
function buildFlow({ suffix, broker, port, flavor, tickSeconds = 1 }) {
  const cfg = makeConfig({ suffix });
  const flow = new Flow();
  const panels = loadPanels();
  const runtime = loadRuntime();
  for (const p of panels) p.runtime = runtime;

  // ======================================================================================================================
  // dashboard configuration
  // ======================================================================================================================
  const ui = createUi(flavor, flow);
  ui.tab('control', 'Industrial Robot Control Center', 'dashboard');
  ui.tab('sim', 'Simulation Lab (instructor tools)', 'build');
  ui.group('overview', 'control', 'Robot Overview', 12);
  ui.group('sensors', 'control', 'Sensor Monitoring', 12);
  ui.group('map', 'control', 'Robot Location', 6);
  ui.group('ops', 'control', 'Operator Control Panel', 6);
  ui.group('alerts', 'control', 'Alert Panel', 6);
  ui.group('log', 'control', 'Telemetry Log', 6);
  ui.group('simlab', 'sim', 'Simulation Lab', 12);

  // ======================================================================================================================
  // TAB 0 - overview & configuration
  // ======================================================================================================================
  const t0 = flow.tab('tab0', '0. Overview & Configuration',
    'Start here. This flow simulates an industrial inspection robot (tab 1), a control center with a dashboard (tab 2) and the MQTT link between them.');
  const t1 = flow.tab('tab1', '1. Robot & Environment (Simulation)',
    '**ROBOT / ENVIRONMENT SIDE.** Everything the robot and its surroundings do: simulated sensors, battery, safety rules, navigation, and the MQTT messages it publishes. It only talks to the control center through MQTT.');
  const t2 = flow.tab('tab2', '2. Control Center (Dashboard)',
    '**CONTROL CENTER SIDE.** Receives telemetry, state and alerts over MQTT, applies the safety/alert logic, drives the dashboard, and publishes operator commands. It never touches the robot\'s variables directly.');

  const T = cfg.topics;
  const c0 = [];
  c0.push(flow.comment('c0-title', t0, 'SMART INDUSTRIAL INSPECTION ROBOT  -  Node-RED + MQTT  (CS1434 Internet of Things)', 560, 40,
    `## Smart Industrial Inspection Robot\n\nA simulated robot visits four inspection stations (A charging dock, B equipment, C pipeline, D storage), monitors temperature, gas, obstacles and battery, and reports to a remote control center over MQTT. The operator watches a live dashboard, receives alerts and sends GO / STOP / HOME / RESET commands.\n\n* **Tab 1 - Robot & Environment**: the simulated robot and its sensors.\n* **Tab 2 - Control Center**: safety logic, alerts and the dashboard.\n* Dashboard: \`/ui\` (classic) or \`/dashboard\` (Dashboard 2.0). Tabs: *Control Center* and *Simulation Lab*.`));
  c0.push(flow.comment('c0-arch', t0, 'Architecture:  Robot/Sensors --MQTT--> Control Center --> Dashboard   |   Dashboard --MQTT--> Robot', 560, 90,
    `\`\`\`\nTAB 1  ROBOT & ENVIRONMENT                      TAB 2  CONTROL CENTER\n sensors -> battery -> safety -> navigation       Process telemetry / state / alerts\n         |                                         Alert logic -> alerts\n         +--- ${T.state.replace(cfg.topicBase + '/', '.../')}  --->  dashboard widgets\n         +--- ${T.telemetry.replace(cfg.topicBase + '/', '.../')}  -->  operator buttons\n         <--- ${T.control.replace(cfg.topicBase + '/', '.../')}  ----  (GO STOP HOME RESET)\n         +--- alerts are published by the control center: ${T.alerts.replace(cfg.topicBase + '/', '.../')}\n\`\`\`\nThe two sides share nothing except the MQTT topics (and the read-only configuration node below).`));
  c0.push(flow.comment('c0-topics', t0, `MQTT namespace:  ${cfg.topicBase}/...   (broker ${broker}:${port})`, 560, 140,
    `Because broker.emqx.io is public, every topic ends in a unique suffix (**${cfg.suffix}**) so that nobody else's messages mix with ours.\n\n| Topic | Direction | Payload |\n|---|---|---|\n| \`${T.telemetry}\` | robot -> control center | \`{"temperature":38,"gas":20,"battery":64,"obstacle":false,"location":"Station C","state":"MOVING"}\` |\n| \`${T.state}\` | robot -> control center | state, reason, location, route, last command result |\n| \`${T.alerts}\` | control center -> all | \`{"severity":"CRITICAL","type":"GAS","station":"Station C","message":"CRITICAL — Hazardous gas detected — Station C — Gas Level: 76 — Robot: EMERGENCY HALT"}\` |\n| \`${T.control}\` | control center -> robot | plain text: \`GO\`, \`STOP\`, \`HOME\`, \`RESET\` |\n\nTo use another suffix: \`npm run build -- --suffix <text>\` and re-import, or Find & Replace \`robot01_${cfg.suffix}\` in the exported JSON.`));
  c0.push(flow.comment('c0-demo', t0, 'LIVE DEMO CHEAT-SHEET (instructor): how to change sensor values, battery and obstacles', 560, 190,
    `**Fastest:** open the dashboard tab **Simulation Lab**: sliders for temperature / gas / battery, an obstacle switch, presets, "release to AUTO" and "reset simulation".\n\n**In this editor:** tab 1, group *Instructor overrides*: click the button of an inject node, e.g. \`{ "gas": 75 }\`. Edit the node *Custom override* to send any JSON you like:\n\n* \`{"temperature": 58}\`  \`{"gas": 75}\`  \`{"obstacle": true}\`  \`{"battery": 18}\`\n* \`{"gas": null}\` releases one sensor back to automatic values; \`{"auto": true}\` releases all.\n\ntemperature / gas / obstacle are **held** at the value you set (so RESET is refused until you lower it); battery is a one-off set and then charges / drains naturally.\n\nCommands can also be published straight to \`${T.control}\` with any MQTT client.`));
  c0.push(flow.comment('c0-notes', t0, 'Spec interpretation notes (read before grading)', 560, 240,
    `* Temperature WARNING is printed as \`< 50°C >= 65° C\` in the spec, which can never be true. Used: NORMAL <= 50, WARNING > 50 and <= 65, CRITICAL > 65.\n* The 🟢🟡🔴 status icons in the spec file are corrupted; green / yellow / red circles are used.\n* After RESET the robot is **HALTED** and waits for GO (GO never overrides an EMERGENCY HALT; a RESET is only valid once the critical reading is back below its threshold).\n* After any HALT (STOP, obstacle, RESET) the robot only moves again on an explicit GO. An obstacle must be gone before GO is accepted.\n* Low battery: <= 20% aborts the mission and returns to Station A; GO/STOP/HOME cannot override it; the lock is released when the battery exceeds 30% while charging.\n* Alerts are generated by the control center's alert logic from the telemetry it receives and published to the alerts topic.`));
  const cfgInject = flow.inject('cfg-load', t0, { name: 'Load configuration (on deploy)', x: 190, y: 330, payload: 'load', once: true, onceDelay: 0.1 });
  const cfgFn = flow.fnSource('cfg-load', t0, {
    name: 'Load System Configuration', x: 490, y: 330,
    source: `// LOAD SYSTEM CONFIGURATION\n// Publishes the one configuration object that BOTH sides read (global.cfg): MQTT topics, sensor thresholds, battery model and\n// route timing. Change a number here, deploy, and the robot and the control center both follow. The values come from the spec:\n//   temperature  NORMAL <= 50, WARNING <= 65, CRITICAL > 65      gas  NORMAL 0-49, WARNING 50-69, CRITICAL >= 70\n//   battery      > 30 NORMAL, 21-30 WARNING, <= 20 auto-return (released above 30 while charging)\nconst cfg = ${JSON.stringify(cfg, null, 4)};\n\nglobal.set('cfg', cfg);\nnode.status({ fill: 'green', shape: 'dot', text: 'loaded \\u00b7 ' + cfg.topicBase });\nreturn null;\n`
  });
  flow.wire(cfgInject, 0, cfgFn);
  c0.push(cfgInject, cfgFn);
  flow.group('g0-cfg', t0, 'CONFIGURATION  (single source of truth for thresholds, timing and MQTT topics)', [cfgInject, cfgFn], { color: COLOR.cfg });

  // ======================================================================================================================
  // MQTT broker connections: one per side, so the two halves are truly independent MQTT clients
  // ======================================================================================================================
  const brokerRobot = flow.mqttBroker('robot', 'MQTT broker (robot client)', { host: broker, port });
  const brokerCc = flow.mqttBroker('cc', 'MQTT broker (control-center client)', { host: broker, port });

  // ======================================================================================================================
  // TAB 1 - ROBOT & ENVIRONMENT      (everything flows left to right: clock -> sensors -> battery -> safety -> navigation -> MQTT)
  // ======================================================================================================================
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
    labels: ['state -> MQTT', 'telemetry -> MQTT', 'Simulation Lab status']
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
  const noteCmd = flow.comment('r-note-cmd', t1, 'The robot enforces the safety rules', 400, 372);
  flow.wire(inControl, 0, parseFn);
  flow.wire(parseFn, 0, safetyFn);

  // instructor overrides: specific sensor values for the live demo
  const overrides = [
    ['Gas 20 \u00b7 NORMAL', '{"gas":20}'], ['Gas 55 \u00b7 WARNING', '{"gas":55}'], ['Gas 75 \u00b7 CRITICAL', '{"gas":75}'],
    ['Temperature 38 \u00b0C \u00b7 NORMAL', '{"temperature":38}'], ['Temperature 58 \u00b0C \u00b7 WARNING', '{"temperature":58}'], ['Temperature 70 \u00b0C \u00b7 CRITICAL', '{"temperature":70}'],
    ['Obstacle ON', '{"obstacle":true}'], ['Obstacle OFF (path clear)', '{"obstacle":false}'],
    ['Battery 64 %', '{"battery":64}'], ['Battery 28 % \u00b7 LOW WARNING', '{"battery":28}'], ['Battery 18 % \u00b7 AUTO RETURN', '{"battery":18}'],
    ['Release all sensors to AUTO', '{"auto":true}'],
    ['Custom override (edit me)', '{"gas":75,"temperature":40}']
  ];
  const overrideNodes = overrides.map(([name, payload], i) => flow.inject(`r-ovr-${i}`, t1, { name, x: 260, y: 500 + i * 40, payload, payloadType: 'json' }));
  const applyFn = flow.fn('r-apply', t1, { name: 'Apply Manual Overrides', file: 'robot-09-apply-overrides', x: 760, y: 680 });
  overrideNodes.forEach((n) => flow.wire(n, 0, applyFn));
  flow.wire(applyFn, 0, safetyFn);

  // the Simulation Lab dashboard tab feeds the same override node (so a slider and an inject button do exactly the same thing)
  const linkSimIn = flow.linkIn('r-link-sim-in', t1, { name: 'from robot: status', x: 230, y: 1110 });
  flow.linkPair(linkSimOut, linkSimIn);
  const labPanel = panels.find((p) => p.key === 'simlab');
  const labNode = ui.template(t1, 'simlab', labPanel, { x: 480, y: 1110, outputs: 1 });
  flow.wire(linkSimIn, 0, labNode);
  flow.wire(labNode, 0, applyFn);

  flow.group('g1-start', t1, 'ROBOT \u2460 Start-up', [startInject, initFn], { color: COLOR.robot });
  flow.group('g1-env', t1, 'ENVIRONMENT \u2461 Clock, simulated sensors & battery', [tickInject, sensorFn, batteryFn], { color: COLOR.world });
  flow.group('g1-brain', t1, 'ROBOT \u2462 Safety rules & navigation   (priority: EMERGENCY > LOW BATTERY > OBSTACLE > OPERATOR)', [safetyFn, gateFn, navFn], { color: COLOR.robot });
  flow.group('g1-pub', t1, 'ROBOT \u2463 Publish to MQTT', [buildFn, outState, outTel, linkSimOut], { color: COLOR.robot });
  flow.group('g1-cmd', t1, 'ROBOT \u2464 Operator commands (MQTT IN)', [inControl, parseFn, noteCmd], { color: COLOR.robot });
  flow.group('g1-ovr', t1, 'ENVIRONMENT \u2465 Instructor overrides: click an inject button to set a sensor value', [...overrideNodes, applyFn], { color: COLOR.world });
  flow.group('g1-lab', t1, 'ENVIRONMENT \u2466 Simulation Lab (dashboard tab)', [linkSimIn, labNode], { color: COLOR.world });

  // ======================================================================================================================
  // TAB 2 - CONTROL CENTER
  // ======================================================================================================================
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
    { key: 'go', name: 'Button: GO', label: 'GO', payload: 'GO', icon: 'fa-play', symbol: '\u25B6', bgcolor: '#0aac23', color: '#ffffff', tooltip: 'Start or resume the inspection route' },
    { key: 'stop', name: 'Button: STOP', label: 'STOP', payload: 'STOP', icon: 'fa-hand-paper-o', symbol: '\u270B', bgcolor: '#b45f00', color: '#ffffff', tooltip: 'Pause the robot where it is' },
    { key: 'home', name: 'Button: RETURN HOME', label: 'RETURN HOME', payload: 'HOME', icon: 'fa-home', symbol: '\u2302', bgcolor: '#1b64be', color: '#ffffff', tooltip: 'Send the robot back to Station A' },
    { key: 'reset', name: 'Button: RESET', label: 'RESET', payload: 'RESET', icon: 'fa-undo', symbol: '\u21BA', bgcolor: '#dc3c3d', color: '#ffffff', tooltip: 'Clear an EMERGENCY HALT (only valid once the hazard is gone)' }
  ];
  const buildCmd = flow.fn('c-cmd', t2, { name: 'Build Operator Command', file: 'cc-08-build-command', x: 740, y: 960, outputs: 2, labels: ['command -> MQTT', 'to dashboard view'] });
  const outControl = flow.mqttOut('c-out-control', t2, { name: 'MQTT OUT: .../control', topic: T.control, qos: 1, broker: brokerCc, x: 1040, y: 940 });
  const buttons = btnDefs.map((d, i) => {
    const b = ui.button(t2, 'ops', { ...d, order: i + 2, width: 3 }, { x: 290, y: 880 + i * 50 });
    flow.wire(b, 0, buildCmd);
    return b;
  });
  flow.wire(buildCmd, 0, outControl);
  flow.wire(buildCmd, 1, composeFn);

  // dashboard widgets (one panel per requirement of Section 8)
  const theme = ui.globalStyle(t2, 'overview', [loadTheme(), loadShell(ui.flavor === 'v2' ? 'd2' : 'classic'), ...(ui.flavor === 'v2' ? panels.map((p) => p.css) : [])].join('\n'), { x: 1580, y: 60 });
  const ccPanels = panels.filter((p) => p.key !== 'simlab');
  const panelNodes = ccPanels.map((p, i) => {
    const n = ui.template(t2, p.group, p, { x: 1580, y: 160 + i * 50 });
    flow.wire(composeFn, 0, n);
    return n;
  });
  const toast = ui.toast(t2, { name: 'Operator pop-up (WARNING / CRITICAL alerts)', displayTime: 8 }, { x: 1580, y: 160 + ccPanels.length * 50 + 40 });
  flow.wire(procAlert, 1, toast);

  flow.group('g2-sub', t2, 'CC \u2460 MQTT IN (subscribe)', [inTel, inState, inAlerts], { color: COLOR.cc });
  flow.group('g2-dbg', t2, 'CC debug taps (disabled: enable to inspect traffic)', [dbgTel, dbgState, dbgAlerts], { color: COLOR.cfg });
  flow.group('g2-proc', t2, 'CC \u2461 Process incoming data', [procTel, procState, procAlert], { color: COLOR.cc });
  flow.group('g2-alert', t2, 'CC \u2462 Safety & alert logic \u2192 MQTT', [alertFn, outAlerts], { color: COLOR.cc });
  flow.group('g2-view', t2, 'CC \u2463 Dashboard view model', [composeFn], { color: COLOR.cc });
  flow.group('g2-widgets', t2, 'CC \u2464 Dashboard widgets (/ui)', [theme, ...panelNodes, toast], { color: COLOR.cc });
  flow.group('g2-ops', t2, 'CC \u2465 Operator control panel \u2192 MQTT OUT', [...buttons, buildCmd, outControl], { color: COLOR.cc });
  flow.group('g2-wd', t2, 'CC \u2466 Start-up & telemetry link watchdog', [ccStart, ccInit, wdTick, wdFn], { color: COLOR.cc });

  return flow;
}

function createUi(flavor, flow) {
  const theme = { titlebar: '#1c2a6b', page: '#e9eef9', groupText: '#1c2a6b', sx: 96, sy: 12 }; // 12 px rows + 10 px gaps = 22 px height steps, so auto-height panels waste little space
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
