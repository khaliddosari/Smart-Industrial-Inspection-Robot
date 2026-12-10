#!/usr/bin/env node
'use strict';
/**
 * Wrote the first versions of docs/Project-Report.docx. Run `npm run screenshots` and `node tools/figures.js` first so the
 * pictures are current.
 *
 *   node tools/build-report.js --force
 *
 * Since then the report has been edited in Word: wording, font sizes, a cropped figure and a QR code on the cover. This
 * script does not have those edits, so it only replaces an existing report when --force is given.
 * The report is laid out as fixed pages (a page break before each one) so that it stays under the 15 page limit.
 * Anything only the team can write is highlighted in yellow and starts with GROUP TO COMPLETE.
 */
const fs = require('node:fs');
const path = require('node:path');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType, AlignmentType,
  ImageRun, Footer, PageNumber, BorderStyle, LevelFormat, VerticalAlign
} = require('docx');
const { buildFlow } = require('../src/build-flow');
const { makeConfig, DEFAULT_SUFFIX } = require('../src/config');
const { SystemRig } = require('../test/helpers/system-rig');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const FIGS = path.join(ROOT, 'docs', 'figures');
const OUT = path.join(ROOT, 'docs', 'Project-Report.docx');
if (fs.existsSync(OUT) && !process.argv.includes('--force')) {
  console.error('docs/Project-Report.docx has been edited in Word and this script would undo those edits. Add --force to replace it anyway.');
  process.exit(1);
}

const TERM = 'First Semester 1448 AH';
const DUE_DATE = 'December 11, 2026';
const DEMO_URL = 'https://iot.khalid-ai.dev';
const MEMBERS = [
  ['Khalid Al Dosari', '443018297'],
  ['Mohammad Alhawas', '443017764'],
  ['Zeyad bin Nazir', '444000368'],
  ['Muhannad Alhumaidi', '444000432']
];
// test counts from the last `npm test`
const TESTS = { unit: 120, integration: 30, ui: 24, web: 35 };

const cfg = makeConfig({});
const flow = buildFlow({ suffix: DEFAULT_SUFFIX, broker: 'broker.emqx.io', port: 1883, flavor: 'classic' });
/** a node name used in the text; fails if the flow has no such node */
const N = (name) => { if (!flow.nodes.some((n) => n.name === name)) throw new Error(`no node named "${name}" in the flow`); return name; };

// layout
const FONT = 'Calibri';
const MONO = 'Consolas';
const INK = '1F1F23';
const MUTED = '6B6B73';
const HAIR = 'D4D4D8';
const FILL = 'F4F4F5';
const PAGE = { width: 11906, height: 16838 };
const MARGIN = { top: 1080, bottom: 1080, left: 1134, right: 1134 };
const WIDTH = PAGE.width - MARGIN.left - MARGIN.right; // text width in DXA
const CM = 37.8; // pixels per cm in docx-js

/** text with **bold**, `code` and [[highlighted]] parts */
function runs(text, o = {}) {
  const size = o.size || 21;
  return String(text).split(/(\*\*[^*]+\*\*|`[^`]+`|\[\[[^\]]+\]\])/).filter(Boolean).map((part) => {
    if (part.startsWith('**')) return new TextRun({ text: part.slice(2, -2), bold: true, font: FONT, size, color: o.color || INK });
    if (part.startsWith('`')) return new TextRun({ text: part.slice(1, -1), font: MONO, size: size - 2, color: o.color || INK });
    if (part.startsWith('[[')) return new TextRun({ text: part.slice(2, -2), font: FONT, size, highlight: 'yellow' });
    return new TextRun({ text: part, font: FONT, size, color: o.color || INK, bold: o.bold, italics: o.italics });
  });
}
const P = (text, o = {}) => new Paragraph({ spacing: { after: o.after === undefined ? 120 : o.after, line: 264 }, alignment: o.align, keepNext: o.keepNext, children: runs(text, o) });
const H1 = (text, pageBreak = true) => new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: pageBreak, children: [new TextRun(text)] });
const H2 = (text, pageBreak = false) => new Paragraph({ heading: HeadingLevel.HEADING_2, pageBreakBefore: pageBreak, children: [new TextRun(text)] });
const bullets = (items) => items.map((t) => new Paragraph({ numbering: { reference: 'bullets', level: 0 }, spacing: { after: 60, line: 260 }, children: runs(t) }));
const gap = (after = 120) => new Paragraph({ spacing: { after }, children: [] });
const center = (text, size, o = {}) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: o.before || 0, after: o.after || 80 }, children: runs(text, { size, bold: o.bold, color: o.color }) });

function code(lines) {
  return lines.map((l, i) => new Paragraph({
    spacing: { after: 0, line: 232 }, keepLines: true, keepNext: i < lines.length - 1,
    shading: { type: ShadingType.CLEAR, fill: FILL, color: 'auto' }, indent: { left: 120, right: 120 },
    children: [new TextRun({ text: l.length ? l : ' ', font: MONO, size: 16, color: INK })]
  })).concat([gap(140)]);
}

function table(headers, rows, widths) {
  const border = { style: BorderStyle.SINGLE, size: 4, color: HAIR };
  const borders = { top: border, bottom: border, left: border, right: border };
  const cell = (text, w, head) => new TableCell({
    width: { size: w, type: WidthType.DXA }, borders, verticalAlign: VerticalAlign.TOP,
    shading: head ? { type: ShadingType.CLEAR, fill: FILL, color: 'auto' } : undefined,
    margins: { top: 50, bottom: 50, left: 100, right: 100 },
    children: String(text).split('\n').map((line) => new Paragraph({ spacing: { after: 20, line: 250 }, children: runs(line, { size: 18, bold: head }) }))
  });
  return [new Table({
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths,
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: headers.map((h, i) => cell(h, widths[i], true)) }),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, widths[i], false)) }))
    ]
  }), gap(140)];
}

let figNo = 0;
/** a numbered picture, scaled to fit maxW x maxH centimetres */
function figure(file, caption, maxW, maxH, pageBreak = false) {
  if (!fs.existsSync(file)) throw new Error(`missing picture ${file}: run npm run screenshots and node tools/figures.js`);
  figNo += 1;
  const png = fs.readFileSync(file);
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  let wc = maxW; let hc = (wc * h) / w;
  if (hc > maxH) { hc = maxH; wc = (hc * w) / h; }
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER, keepNext: true, pageBreakBefore: pageBreak, spacing: { before: 60, after: 60 },
      children: [new ImageRun({ type: 'png', data: png, transformation: { width: Math.round(wc * CM), height: Math.round(hc * CM) }, altText: { title: `Figure ${figNo}`, description: caption, name: `figure${figNo}` } })]
    }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 160 }, children: runs(`**Figure ${figNo}.** ${caption}`, { size: 18, color: MUTED }) })
  ];
}
const shot = (name, caption, pageBreak = false) => figure(path.join(SHOTS, `${name}.png`), caption, 13.2, 10.2, pageBreak);

// example messages taken from the running function nodes
function examples() {
  const sys = new SystemRig();
  try {
    sys.goTo('Station C');
    const telemetry = [...sys.mqtt].reverse().find((m) => m.topic.endsWith('/telemetry')).payload;
    sys.override({ gas: 76 });
    return { telemetry, alert: sys.alerts[sys.alerts.length - 1] };
  } finally { sys.dispose(); }
}
const ex = examples();
const json = (o, skip = []) => ['{', ...Object.entries(o).filter(([k]) => !skip.includes(k)).map(([k, v], i, a) => `  "${k}": ${JSON.stringify(v)}${i < a.length - 1 ? ',' : ''}`), '}'];
const generic = (topic) => topic.replace(/robot01_\w+/, 'robot01_[suffix]');

// pages
const pages = [];
const add = (...x) => pages.push(...x.flat());
const T = cfg.topics;

// cover
add(
  center('Al Imam Mohammad Ibn Saud Islamic University', 30, { bold: true, before: 700 }),
  center('College of Computer and Information Sciences', 24),
  center('Computer Science Department', 24, { after: 900 }),
  center('Project Report', 40, { bold: true, after: 80 }),
  center('CS1434 Internet of Things', 28, { color: MUTED, after: 700 }),
  center('Smart Industrial Inspection Robot', 48, { bold: true, after: 0 }),
  center('with Node-RED and MQTT', 32, { after: 500 }),
  center(`${TERM}.  Due date: ${DUE_DATE}`, 23, { color: MUTED, after: 800 }),
  ...table(['Member', 'Student ID'], MEMBERS, [WIDTH - 2600, 2600]),
  center(`Online demo: ${DEMO_URL}`, 21, { color: MUTED, before: 300 })
);

// 1. objective and overview
add(
  H1('1. Objective and overview'),
  P('The project simulates an industrial inspection robot with Node-RED and MQTT. The robot drives through four stations of a facility, measures temperature, gas, obstacles and its own battery, and reports to a remote control center. The operator watches a dashboard, receives alerts and sends commands back. No hardware is involved: the sensors and the robot are simulated inside Node-RED.'),
  ...table(['Station', 'Area', 'Purpose'], cfg.stations.map((s) => [s.name, s.area, s.purpose]), [1800, 2600, WIDTH - 4400]),
  H2('How the requirements are met'),
  ...table(['Requirement', 'Where it is met'], [
    ['Simulate the sensors and the robot', `Tab 1: ${N('Generate Sensor Readings')}, ${N('Battery Model')}, ${N('Navigation & State Machine')}. Values change every second. Inject nodes and the Simulation Lab set specific values.`],
    ['Publish and subscribe over MQTT', 'Four topics (section 3). The robot side and the control center are two separate MQTT clients.'],
    ['Process data with Function nodes', '18 Function nodes, 9 on each side, each with its documentation in the Info tab.'],
    ['Track location, movement, battery and state', `${N('Navigation & State Machine')} and ${N('Battery Model')}. Six states, one at a time.`],
    ['Detect hazards and react automatically', `${N('Robot Safety Monitor')} and ${N('Operator Command Gate')}: emergency halt, low battery return, obstacle halt.`],
    ['Operator control', `Four dashboard buttons, ${N('Build Operator Command')}, MQTT out on the control topic.`],
    ['Real-time dashboard', 'Five panels for sections 8.1 to 8.5 of the specification (section 6).'],
    ['Alerts', `${N('Alert Logic')} publishes them, ${N('Process Alert')} reads them back for the dashboard and the pop-up.`]
  ], [3300, WIDTH - 3300]),
  H2('Deliverables'),
  ...bullets([
    'The Node-RED flow as JSON, in `flows/`. There is one file for each dashboard package, classic `node-red-dashboard` and Dashboard 2.0.',
    'This report, the dashboard screenshots (section 7) and the live demo.',
    `A browser edition of the same flow at ${DEMO_URL} (section 8).`
  ])
);

// 2. architecture
add(
  H1('2. System architecture'),
  ...figure(path.join(FIGS, 'architecture.png'), 'The robot side and the control center share nothing except four MQTT topics.', 16.6, 7),
  P('The flow has two sides that talk only through MQTT, as they would on two machines. Tab 1 simulates the robot and its surroundings. Tab 2 is the control center: it reads what the robot publishes, decides what is an alert, drives the dashboard and sends the operator\'s commands back. A third tab holds the configuration.'),
  ...table(['Tab', 'Groups', 'Function nodes'], [
    ['0. Overview and Configuration', 'Configuration', N('Load System Configuration')],
    ['1. Robot and Environment', 'start-up; clock, sensors and battery; safety rules and navigation; publish to MQTT; operator commands; manual overrides; Simulation Lab',
      ['Initialize Robot State', 'Generate Sensor Readings', 'Battery Model', 'Robot Safety Monitor', 'Operator Command Gate', 'Navigation & State Machine', 'Build State & Telemetry', 'Parse Operator Command', 'Apply Manual Overrides'].map(N).join(', ')],
    ['2. Control Center', 'MQTT in; process incoming data; alert logic; dashboard view model; dashboard widgets; operator buttons; start-up and watchdog',
      ['Process Telemetry', 'Process Robot State', 'Process Alert', 'Alert Logic', 'Compose Dashboard View', 'Build Operator Command', 'Initialize Control Center State', 'Telemetry Link Watchdog'].map(N).join(', ')]
  ], [2100, 3400, WIDTH - 5500]),
  H2('The simulation'),
  P(`A one second Inject node drives the robot. Between two stations it needs ${cfg.route.legTicks} ticks and at each station it inspects for ${cfg.route.inspectTicks} ticks, so one full route takes about 39 seconds. The battery loses ${cfg.battery.drainPerTick} % per tick while moving and gains ${cfg.battery.chargePerTick} % per tick while charging. Temperature and gas are random walks around a baseline for the current station (the equipment area runs warm, the pipeline has more gas). They stay in the normal range unless someone sets a value by hand.`)
);

// 3. MQTT
add(
  H1('3. MQTT design'),
  P(`The broker is \`broker.emqx.io\`, port 1883. Every topic starts with \`industrial/robot01_[suffix]/\`, and the suffix keeps other groups on the shared broker out of our topics. The flow files use \`${DEFAULT_SUFFIX}\`.`),
  ...table(['Topic', 'Direction', 'QoS', 'Content'], [
    ['telemetry', 'robot to control center', '0', 'temperature, gas, battery, obstacle, location, state, time'],
    ['state', 'robot to control center', '1', 'state, reason, status text, location, route position, result of the last command'],
    ['alerts', 'control center, read back by the control center', '1', 'severity, type, station, reading, robot state and a one-line message'],
    ['control', 'control center to robot', '1', 'GO, STOP, HOME or RESET as plain text']
  ], [1300, 2900, 600, WIDTH - 4800]),
  P('Telemetry as the robot publishes it, and the alert that follows a critical gas reading:', { keepNext: true }),
  ...code([`// ${generic(T.telemetry)}`, ...json(ex.telemetry, ['ts', 'seq'])]),
  ...code([`// ${generic(T.alerts)}`, ...json(ex.alert, ['id', 'ts', 'status', 'area', 'value'])]),
  H2('Design decisions'),
  ...bullets([
    '**Two MQTT clients.** The robot and the control center each have their own broker connection, so they really only communicate through the broker.',
    '**QoS.** Telemetry is QoS 0 because the next sample replaces it a second later. State, alerts and commands are QoS 1 because losing one changes what the operator sees or does.',
    '**State before telemetry.** In each cycle the robot publishes its state first, so the control center knows the robot\'s reaction before it sees the reading that caused it.',
    '**Plain text commands.** Any MQTT client can drive the robot. It accepts lower case and JSON such as `{"command":"GO"}`, and applies the same safety rules to all of them.'
  ])
);

// 4. behavior
add(
  H1('4. Robot behavior and safety'),
  H2('4.1 Sensors and states'),
  ...table(['Sensor', 'Normal', 'Warning', 'Critical', 'Reaction'], [
    ['Temperature (°C)', `${cfg.temperature.warnAbove} or less`, `above ${cfg.temperature.warnAbove} up to ${cfg.temperature.critAbove}`, `above ${cfg.temperature.critAbove}`, 'Warning alert. Critical: EMERGENCY HALT.'],
    ['Gas', `0 to ${cfg.gas.warnAtOrAbove - 1}`, `${cfg.gas.warnAtOrAbove} to ${cfg.gas.critAtOrAbove - 1}`, `${cfg.gas.critAtOrAbove} or more`, 'Warning alert. Critical: EMERGENCY HALT.'],
    ['Obstacle', 'path clear', 'not used', 'obstacle detected', 'HALTED: OBSTACLE DETECTED, warning alert.'],
    ['Battery (%)', `above ${cfg.battery.warnAtOrBelow}`, `${cfg.battery.returnAtOrBelow + 1} to ${cfg.battery.warnAtOrBelow}`, `${cfg.battery.returnAtOrBelow} or less`, 'Low battery warning. Critical: return to Station A, then CHARGING.']
  ], [1500, 1300, 1900, 1500, WIDTH - 6200]),
  ...figure(path.join(FIGS, 'states.png'), 'The six robot states. The robot is in exactly one of them at any time.', 16.6, 7.2),
  P('The robot decides its state from three latches, in this order: **EMERGENCY HALT** (critical gas or temperature, cleared only by a valid RESET), **LOW BATTERY RETURN** (battery 20 % or less, released above 30 % while charging) and **OBSTACLE** (the robot stays halted until the path is clear and the operator sends GO). Operator commands come last. The Robot Safety Monitor sets the latches, the Operator Command Gate checks commands and the Navigation and State Machine publishes the one state that results.')
);

// 4, continued
add(
  H2('4.2 Operator commands', true),
  ...table(['Command', 'Accepted when', 'Rejected when'], [
    ['GO', 'docked, halted, or returning on the operator\'s HOME command', 'EMERGENCY HALT is active; a low battery return is running; an obstacle is still detected'],
    ['STOP', 'the robot is moving, inspecting or returning', 'EMERGENCY HALT is active (already stopped); a low battery return is running'],
    ['HOME (RETURN HOME)', 'the robot is away from the dock', 'EMERGENCY HALT is active; an obstacle is detected'],
    ['RESET', 'an emergency is active and the reading is below the critical level', 'no emergency is active; gas or temperature is still critical']
  ], [1700, 3600, WIDTH - 5300]),
  P('Every command gets an explicit answer, ACCEPTED or REJECTED with the reason, in the next state message. The dashboard shows it, including the rejections.'),
  H2('4.3 Alerts and the telemetry link'),
  P(`${N('Alert Logic')} compares each reading with its thresholds and publishes an alert when a condition changes level, so a hazard that stays does not repeat. Warning and critical alerts raise a pop-up on the dashboard. When the reading is normal again a RESOLVED alert is published. Every alert has a type, a severity, the station, the reading and the robot state, and one line: \`CRITICAL | Hazardous gas detected | Station C | Gas Level: 76 | Robot: EMERGENCY HALT\`. The ${N('Telemetry Link Watchdog')} raises a critical alert when no telemetry arrives for ${cfg.link.watchdogSec} seconds, and resolves it when data returns.`),
  H2('4.4 Where we read the specification'),
  ...bullets([
    'The temperature warning band is printed as `< 50 >= 65`, which can never be true. We use above 50 up to 65, so that normal (50 or less), warning and critical (above 65) cover every value.',
    'The status symbols in the specification file are corrupted. The dashboard shows green, yellow and red dots, each with a word.',
    'After a RESET the robot is HALTED and moves again only on GO, so it never starts moving by itself after an emergency.',
    'The example alert in the specification separates its fields with dashes. We use a vertical bar between the fields instead.'
  ])
);

// 5. Node-RED flow
add(
  H1('5. The Node-RED flow'),
  P('Every node has a descriptive name, the flow reads from left to right, and related nodes sit in labelled groups. On tab 1 the clock, sensors, battery, safety rules and navigation lead to the MQTT out nodes. On tab 2 the MQTT in nodes lead through processing and alert logic to the dashboard.'),
  ...figure(path.join(SHOTS, 'flow-robot.png'), 'Tab 1, the robot and its environment. The thirteen inject nodes on the left set sensor values for the demo.', 15.4, 8.6),
  ...figure(path.join(SHOTS, 'flow-control-center.png'), 'Tab 2, the control center: MQTT in, processing, alert logic, dashboard widgets and the operator buttons.', 15.4, 8.6)
);

// 6. dashboard
add(
  H1('6. The dashboard'),
  P('The Industrial Robot Control Center is one page with five panels, in the order of section 8 of the specification.'),
  ...table(['Panel', 'Spec', 'Shows'], [
    ['Overview', '8.1', 'robot state, current station, battery, safety status and the latest active alert'],
    ['Sensors', '8.2', 'temperature, gas, obstacle and battery, updated as telemetry arrives'],
    ['Route', '8.3', 'the four stations with the current one filled, and a pointer that moves along the line'],
    ['Controls', '8.4', 'GO, STOP, RETURN HOME and RESET, the answer to the last command and the state it led to, also when a safety rule rejects it'],
    ['Alerts', '8.5', 'the most recent alert with type, severity, station and reading, and a short history']
  ], [1400, 700, WIDTH - 2100]),
  P('The design is dark and quiet. Surfaces are graphite, text has three levels, and green, amber and red appear only on status. Every status has a dot and a word, never colour alone. The panels are the same for both dashboard packages. A second page, the Simulation Lab, lets the instructor set temperature, gas, obstacle and battery. Values stay until they are released. It sends the same JSON as the inject nodes on tab 1.'),
  ...figure(path.join(SHOTS, 'simulation-lab.png'), 'The Simulation Lab page with gas held at 55.', 16.2, 7.4)
);

// 7. screenshots, two to a page
add(
  H1('7. Dashboard screenshots'),
  ...shot('normal', 'Normal operation: the robot inspects Station B and every status is normal.'),
  ...shot('warning', 'Warning: gas is 55, a warning alert and a pop-up appear, and the robot keeps working.'),
  ...shot('emergency', 'Emergency: critical gas halts the robot, the alert names the station, and GO is rejected, as the last command shows.', true),
  ...shot('obstacle', 'Obstacle: the status reads HALTED: OBSTACLE DETECTED and the safety status is Warning.'),
  ...shot('returning', 'Low battery: at 18 % the robot returns to Station A on its own and ignores GO.', true),
  ...shot('charging', 'Charging: back at Station A. GO stays locked until the battery is above 30 %.')
);

// 8. testing and browser edition
add(
  H1('8. Testing and the browser edition'),
  P('`npm test` runs four kinds of tests. The Node-RED ones run once for each dashboard package.', { keepNext: true }),
  ...table(['Tests', 'What they check', 'Count'], [
    ['Unit', 'The Function nodes in a small rig with a fake clock: robot rules, control center logic and the structure of the flow.', String(TESTS.unit)],
    ['Integration', 'A real Node-RED and a local broker. A test MQTT client drives and watches the system only through the topics.', String(TESTS.integration)],
    ['UI', 'A real browser on each dashboard: the panels show the right values and the buttons work.', String(TESTS.ui)],
    ['Browser edition', 'The static site in a browser, with the in-page broker and with a real broker over WebSocket.', String(TESTS.web)]
  ], [1700, WIDTH - 2600, 900]),
  P('The integration tests found the most serious problem: with every unit test passing, the robot did not move in the real flow (section 9.1).'),
  H2('The browser edition'),
  P(`Node-RED needs a server, so the flow cannot run on a static host. \`web/\` contains a small Node-RED compatible runtime that runs the same flow in the page: the Function nodes with their source code, the inject timers, the wiring, and the four topics with their QoS. The robot and the control center are still two separate MQTT clients. They talk through the public broker over WebSocket, and every visit gets its own topic suffix. If the network blocks the broker, the page falls back to a broker inside the page and says so.`),
  P(`The site is at ${DEMO_URL}. It is deployed on Vercel from the GitHub repository, and every push redeploys it. The submitted deliverable is still the Node-RED flow JSON.`),
  ...figure(path.join(SHOTS, 'web-edition.png'), 'The browser edition during an emergency, connected to the public broker.', 12, 8.8)
);

// 9. reflection
add(
  H1('9. Reflection'),
  P('These are the obstacles and dead ends we ran into while building the project with an AI assistant.'),
  H2('9.1 Obstacle: all unit tests passed, but the robot did not move'),
  P('**What happened.** With 86 unit tests passing, the first run in a real Node-RED with a real broker failed 5 of 14 integration tests. The robot stayed in MOVING at Station A and every telemetry sample had the same values.', { after: 60 }),
  P('**What was tried.** The failing tests had one thing in common: nothing progressed. So the way a tick reaches the Function nodes was compared with what the unit test rig does.', { after: 60 }),
  P('**Why it failed.** The rig built the tick message itself, with an event field `TICK`. The real Inject node sent only the payload "tick". The sensor, battery and navigation nodes treated every message as not a tick. The tests were right about a different wiring than the flow had.', { after: 60 }),
  P('**What was done instead.** The Inject node now sets `msg.event = TICK`. A structural test checks that property and the node chain the rig assumes, so the rig and the flow cannot drift apart again.'),
  H2('9.2 Obstacle: the classic dashboard clipped and overlapped panels'),
  P('**What happened.** After the first real render the panels showed only their headers. Later, in a redesign, a full width group was drawn on top of the group above it.', { after: 60 }),
  P('**What was tried.** Fixed heights per panel in grid units, which wasted space and broke at other widths, and then the dashboard\'s own group padding.', { after: 60 }),
  P('**Why it failed.** The classic dashboard measures an auto height widget once, right after linking, and places the next group from those numbers. Content added later by JavaScript is cut off, and a full width group is placed under the shorter group of the row above, not the taller one.', { after: 60 }),
  P('**What was done instead.** Every panel has static markup and a fixed height, with a reserved row for every list. The page is made of full width rows or one half width pair, so no full width group ever follows an uneven row.'),
  H2('9.3 Obstacle: Dashboard 2.0 and a hidden global'),
  P('A panel without an `init` function called a function of that name from a charting library that Dashboard 2.0 loads, which wiped the panel. Before, every panel had an empty `init` that hid this. Now the wrapper declares `init` and `render` itself, so a missing one can never resolve to a global. A button with an icon also had a dead spot in the middle, because Dashboard 2.0 only sends a click when the pointer is inside the element that received it. The buttons are text only.')
);

// 9, continued, and 10
add(
  H2('9.4 Dead ends', true),
  ...bullets([
    '**Group padding in the classic dashboard.** The dashboard\'s own padding was tried to make each group a panel. It made the half width groups 40 px wider than the full width group above, because padding is not part of the column arithmetic. Abandoned: groups have no padding and each panel pads itself.',
    '**A switch node for "reset simulation".** The first Simulation Lab design sent a reset through a switch node, and one wire in that path ran backwards, which the left to right test rejected. Abandoned: the override node rebuilds the robot with a shared robot factory.'
  ]),
  H2('9.5 What we would do differently'),
  ...bullets([
    'Run the flow end to end in Node-RED from the first day. An integration test would have found the tick problem in minutes.',
    'Build the unit test rig from the flow JSON, so it cannot disagree with the flow.',
    'Ask the instructor which dashboard package the course uses before building for two.',
    'Design every panel for a layout engine that measures once.',
    '[[GROUP TO COMPLETE: add anything your team would change, and any obstacle your team met that is not listed here, for example installing Node-RED or the broker connection.]]'
  ]),
  H2('9.6 Collaboration'),
  P('Working with the AI assistant helped because it made it cheap to test every rule of the specification from several sides and to keep code, tests and documentation consistent. It also hurt in one way, which is the first obstacle: the assistant\'s tests encoded the assistant\'s own assumptions, so nothing could be trusted until a different kind of check, the real runtime, disagreed with them. A design you did not write yourself is also easy to understand too little, which is why `docs/DEMO.md` points to the node behind each behavior in the demo.'),
  P('[[GROUP TO COMPLETE: describe how the group members worked together: who reviewed which part, how the work was divided, one thing that went well and one that went badly, and what each member learned. This has to describe what happened in your team.]]'),
  H1('10. AI disclosure', false),
  P('This project was designed and implemented with **Claude Code**, Anthropic\'s coding assistant (models Claude Sonnet 5.5 and Claude Opus 5.5), working inside the project repository. The assistant:', { after: 60 }),
  ...bullets([
    'read the specification and proposed the architecture, the MQTT design and the readings in section 4;',
    'wrote the Function node code, the flow generator, the dashboard panels for both dashboard packages, the tests and the tools;',
    'built the browser edition, set it up on Vercel, and later redesigned the dashboard and cleaned up the repository;',
    'ran the system to take the screenshots and drew the diagrams, and drafted this report and the demo notes.'
  ]),
  P('[[GROUP TO COMPLETE: state what the group itself did, for example reviewed and ran the system, chose the dashboard package, tried the demo scenarios and edited this report. Confirm that every member has read the code and can explain the system. Correct this section if it does not match how your group worked.]]'),
  P('The project processes no personal data. The only external service it uses is the public MQTT broker, and the topics carry only the suffix and simulated values.')
);

// document
const heading = (size, before, after) => ({ run: { font: FONT, size, bold: true, color: INK }, paragraph: { spacing: { before, after }, keepNext: true, keepLines: true } });
const doc = new Document({
  creator: 'CS1434 project team', title: 'Smart Industrial Inspection Robot: Project Report',
  styles: {
    default: { document: { run: { font: FONT, size: 21 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, ...heading(32, 0, 160), paragraph: { spacing: { before: 0, after: 160 }, keepNext: true, keepLines: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, ...heading(24, 200, 100), paragraph: { spacing: { before: 200, after: 100 }, keepNext: true, keepLines: true, outlineLevel: 1 } }
    ]
  },
  numbering: { config: [{ reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400, hanging: 240 } } } }] }] },
  sections: [{
    properties: { titlePage: true, page: { size: { width: PAGE.width, height: PAGE.height }, margin: MARGIN } },
    footers: {
      default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], font: FONT, size: 16, color: MUTED })] })] }),
      first: new Footer({ children: [new Paragraph({ children: [] })] })
    },
    children: pages
  }]
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  console.log(`wrote docs/Project-Report.docx (${Math.round(buf.length / 1024)} KB, ${figNo} figures)`);
});
