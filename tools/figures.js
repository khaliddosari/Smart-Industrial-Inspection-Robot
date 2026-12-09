#!/usr/bin/env node
'use strict';
/**
 * Draws the report's two diagrams (system architecture, robot state machine + safety priority) as SVG and renders them to PNG
 * with the same headless browser used for the dashboard screenshots.
 *
 *   node tools/figures.js          ->  docs/figures/architecture.png, docs/figures/state-machine.png
 */
const fs = require('node:fs');
const path = require('node:path');
const { findBrowser } = require('./browser');
const { makeConfig } = require('../src/config');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'figures');
const T = makeConfig({ suffix: 'SUFFIX' }).topics;

const FONT = "font-family=\"'Segoe UI','Helvetica Neue',Arial,sans-serif\"";
const defs = `
<defs>
  <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#1e4798"/></marker>
  <marker id="arrRed" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#c0272a"/></marker>
  <marker id="arrAmber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#b45f00"/></marker>
  <marker id="arrGrey" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#5b6785"/></marker>
</defs>`;

const box = (x, y, w, h, title, sub, opts = {}) => {
  const fill = opts.fill || '#ffffff'; const stroke = opts.stroke || '#4e6486'; const color = opts.color || '#0b1733';
  const t = sub
    ? `<text x="${x + w / 2}" y="${y + h / 2 - 4}" text-anchor="middle" font-size="${opts.size || 17}" font-weight="700" fill="${color}">${title}</text>
       <text x="${x + w / 2}" y="${y + h / 2 + 17}" text-anchor="middle" font-size="13.5" fill="${opts.subColor || '#3a4a66'}">${sub}</text>`
    : `<text x="${x + w / 2}" y="${y + h / 2 + 6}" text-anchor="middle" font-size="${opts.size || 17}" font-weight="600" fill="${color}">${title}</text>`;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${opts.rx || 12}" fill="${fill}" stroke="${stroke}" stroke-width="${opts.sw || 1.6}" ${opts.dash ? 'stroke-dasharray="6 5"' : ''}/>${t}`;
};
const arrow = (d, opts = {}) => `<path d="${d}" fill="none" stroke="${opts.color || '#1e4798'}" stroke-width="${opts.w || 2.2}" ${opts.dash ? 'stroke-dasharray="7 5"' : ''} marker-end="url(#${opts.marker || 'arr'})"/>`;
const label = (x, y, text, opts = {}) => `<text x="${x}" y="${y}" text-anchor="${opts.anchor || 'middle'}" font-size="${opts.size || 14}" font-weight="${opts.weight || 600}" fill="${opts.color || '#1e4798'}">${text}</text>`;

function architecture() {
  const W = 1520; const H = 902;
  const badge = (x, y, n, fill) => `<circle cx="${x}" cy="${y}" r="13" fill="${fill}"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" font-weight="800" fill="#ffffff">${n}</text>`;
  const items = (x, color, list) => list.map(([t, sub], i) => {
    const y = 128 + i * 64;
    return `${badge(x + 14, y, i + 1, color)}<text x="${x + 40}" y="${y - 2}" font-size="16.5" font-weight="700" fill="#0b1733">${t}</text><text x="${x + 40}" y="${y + 17}" font-size="13.5" fill="#3a4a66">${sub}</text>`;
  }).join('');
  const lane = (y, name, sub, left, right, color) => {
    // left / right = arrow direction between panel and the broker pill: '>' towards the right, '<' towards the left, null = none
    const dir = (d, x1, x2) => (d === '>' ? arrow(`M${x1} ${y} L${x2} ${y}`, { color }) : arrow(`M${x2} ${y} L${x1} ${y}`, { color }));
    return `${left ? dir(left.d, 552, 640) : ''}${right ? dir(right.d, 880, 968) : ''}
      <rect x="640" y="${y - 24}" width="240" height="48" rx="11" fill="#1e4798"/>
      <text x="760" y="${y - 3}" text-anchor="middle" font-size="16" font-weight="700" font-family="Consolas,'Courier New',monospace" fill="#ffffff">.../${name}</text>
      <text x="760" y="${y + 14}" text-anchor="middle" font-size="12" fill="#cfe4fc">${sub}</text>`;
  };
  return `<svg id="fig" xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>${defs}
  <rect width="${W}" height="${H}" fill="#ffffff"/>

  <!-- robot / environment side -->
  <rect x="20" y="30" width="532" height="824" rx="20" fill="#e8f5f2" stroke="#0f766e" stroke-width="2.2"/>
  <text x="44" y="64" font-size="20" font-weight="800" fill="#0f766e">ROBOT / ENVIRONMENT SIDE</text>
  <text x="44" y="88" font-size="14" fill="#0f766e">Node-RED tab 1: simulated sensors, battery, safety rules, navigation</text>
  ${items(44, '#0f766e', [
    ['Simulation tick', 'Inject node, every second'],
    ['Generate sensor readings + battery model', 'temperature, gas, obstacle; drain / charge'],
    ['Robot safety monitor', 'latches: EMERGENCY, LOW BATTERY, OBSTACLE'],
    ['Operator command gate', 'GO / STOP / HOME / RESET checked against the rules'],
    ['Navigation and state machine', 'A, B, C, D, back to A; one published state'],
    ['Build state and telemetry messages', 'JSON; the state is sent before the telemetry'],
    ['Instructor overrides (not MQTT)', 'inject nodes / Simulation Lab set sensor values']
  ])}
  <line x1="40" y1="566" x2="532" y2="566" stroke="#0f766e" stroke-opacity="0.35" stroke-dasharray="3 5"/>
  <text x="44" y="592" font-size="12.5" font-weight="700" fill="#0f766e">MQTT CONNECTIONS (numbers refer to the components above)</text>
  ${badge(528, 628, 6, '#0f766e')}${badge(528, 688, 6, '#0f766e')}${badge(528, 818, 4, '#0f766e')}

  <!-- broker -->
  <rect x="600" y="110" width="320" height="744" rx="22" fill="#0d2a61"/>
  <text x="760" y="160" text-anchor="middle" font-size="22" font-weight="800" fill="#ffffff">MQTT BROKER</text>
  <text x="760" y="188" text-anchor="middle" font-size="14" fill="#b9d6f8">broker.emqx.io : 1883</text>
  <text x="760" y="208" text-anchor="middle" font-size="14" fill="#b9d6f8">(a local Mosquitto works too)</text>
  <text x="760" y="262" text-anchor="middle" font-size="14" font-weight="700" fill="#ffffff">one unique topic namespace</text>
  <text x="760" y="288" text-anchor="middle" font-size="15" font-family="Consolas,'Courier New',monospace" fill="#9cc2ea">industrial/robot01_&lt;suffix&gt;/</text>
  <text x="760" y="330" text-anchor="middle" font-size="13" fill="#b9d6f8">Two separate MQTT clients connect to it:</text>
  <text x="760" y="350" text-anchor="middle" font-size="13" fill="#b9d6f8">one for the robot side, one for the control center.</text>
  <text x="760" y="410" text-anchor="middle" font-size="13" fill="#b9d6f8">Each arrow below is one publish or</text>
  <text x="760" y="430" text-anchor="middle" font-size="13" fill="#b9d6f8">subscribe hop through the broker.</text>
  ${lane(628, 'telemetry', 'robot to control center  (QoS 0)', { d: '>' }, { d: '>' }, '#0f766e')}
  ${lane(688, 'state', 'robot to control center  (QoS 1)', { d: '>' }, { d: '>' }, '#0f766e')}
  ${lane(752, 'alerts', 'control center, read back  (QoS 1)', null, null, '#3730a3')}
  ${arrow('M968 740 L880 740', { color: '#3730a3' })}
  ${arrow('M880 766 L968 766', { color: '#3730a3' })}
  ${lane(818, 'control', 'control center to robot  (QoS 1)', { d: '<' }, { d: '<' }, '#6b4c93')}

  <!-- control center side -->
  <rect x="968" y="30" width="532" height="824" rx="20" fill="#ecebfb" stroke="#3730a3" stroke-width="2.2"/>
  <text x="992" y="64" font-size="20" font-weight="800" fill="#3730a3">CONTROL CENTER SIDE</text>
  <text x="992" y="88" font-size="14" fill="#3730a3">Node-RED tab 2: safety and alert logic, dashboard, commands</text>
  ${items(992, '#3730a3', [
    ['MQTT IN', 'subscribes to telemetry, state and alerts'],
    ['Process telemetry, state and alerts', 'validate, merge partial payloads, status levels'],
    ['Alert logic', 'threshold crossings become alerts (published)'],
    ['Telemetry link watchdog', 'no data for 5 s: CRITICAL "link lost"'],
    ['Compose dashboard view', 'one view model: levels, safety verdict, wording'],
    ['Dashboard widgets + operator buttons', 'overview, sensors, location, alerts, log'],
    ['Build operator command', 'GO / STOP / HOME / RESET, published as plain text']
  ])}
  <line x1="988" y1="566" x2="1480" y2="566" stroke="#3730a3" stroke-opacity="0.35" stroke-dasharray="3 5"/>
  <text x="992" y="592" font-size="12.5" font-weight="700" fill="#3730a3">MQTT CONNECTIONS (numbers refer to the components above)</text>
  ${badge(980, 628, 1, '#3730a3')}${badge(980, 688, 1, '#3730a3')}${badge(980, 740, 3, '#3730a3')}${badge(980, 766, 1, '#3730a3')}${badge(980, 818, 7, '#3730a3')}

  <text x="760" y="884" text-anchor="middle" font-size="13.5" fill="#3a4a66">The two sides share nothing except these topics (and the read-only configuration node). The operator's browser talks only to the control center.</text>
</svg>`;
}

function stateMachine() {
  const W = 1520; const H = 800;
  const N = (x, y, name, sub, fill, stroke, ink) => box(x, y, 250, 88, name, sub, { fill, stroke, color: ink, size: 20, sw: 2.4, rx: 16, subColor: ink });
  return `<svg id="fig" xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>${defs}
  <rect width="${W}" height="${H}" fill="#ffffff"/>
  ${N(40, 130, 'CHARGING', 'docked at Station A · battery rises', '#dcf5e0', '#0aac23', '#00630f')}
  ${N(410, 130, 'MOVING', 'between stations · battery falls', '#dde9f8', '#1b64be', '#0f4a96')}
  ${N(780, 130, 'INSPECTING', '5 ticks at each station', '#dde9f8', '#1b64be', '#0f4a96')}
  ${N(1190, 130, 'RETURNING', 'driving back to Station A', '#dde9f8', '#1b64be', '#0f4a96')}
  ${N(410, 440, 'HALTED', 'STOP · obstacle · after RESET', '#fff1cc', '#c78a00', '#6b4300')}
  ${N(900, 440, 'EMERGENCY HALT', 'critical gas / temperature', '#fbe0e0', '#dc3c3d', '#9a1a1c')}

  <!-- normal route -->
  ${arrow('M290 174 L410 174')}
  ${label(350, 160, 'GO', {})}
  ${arrow('M660 160 L780 160')}
  ${label(720, 146, 'arrive', { size: 13 })}
  ${arrow('M780 190 L660 190', { color: '#5b6785', marker: 'arrGrey' })}
  ${label(720, 214, 'next station', { size: 13, color: '#5b6785' })}
  ${arrow('M1030 174 L1190 174')}
  ${label(1110, 158, 'done at D', { size: 13 })}
  ${arrow('M1315 130 C1315 40 165 40 165 130')}
  ${label(740, 56, 'arrives at Station A  (route complete, HOME command, or low battery)', { size: 14 })}
  ${arrow('M535 218 L535 294 L1230 294 L1230 218', { color: '#1b64be' })}
  ${label(766, 286, 'HOME command (or low battery): RETURNING', { size: 13, color: '#1b64be' })}

  <!-- halts -->
  ${arrow('M480 218 L480 440', { color: '#b45f00', marker: 'arrAmber' })}
  ${label(380, 360, 'STOP /', { anchor: 'end', color: '#b45f00', size: 13 })}
  ${label(380, 378, 'obstacle', { anchor: 'end', color: '#b45f00', size: 13 })}
  ${arrow('M590 440 L590 218', { color: '#0aac23', marker: 'arr' })}
  ${label(604, 340, 'GO  (path clear,', { anchor: 'start', color: '#00630f', size: 13 })}
  ${label(604, 358, 'no emergency / low battery)', { anchor: 'start', color: '#00630f', size: 13 })}
  ${arrow('M900 484 L660 484', { color: '#c0272a', marker: 'arrRed' }).replace('M900 484 L660 484', 'M900 484 L660 484')}
  ${label(780, 472, 'valid RESET', { color: '#9a1a1c', size: 13.5 })}
  ${label(780, 506, 'only once the reading is back', { color: '#9a1a1c', size: 12 })}
  ${label(780, 522, 'below the critical threshold', { color: '#9a1a1c', size: 12 })}
  ${arrow('M900 218 L1025 440', { color: '#c0272a', marker: 'arrRed' })}
  ${label(1000, 330, 'critical gas (>= 70)', { anchor: 'start', color: '#9a1a1c', size: 13 })}
  ${label(1000, 348, 'or temperature (> 65 °C)', { anchor: 'start', color: '#9a1a1c', size: 13 })}
  ${label(1000, 366, 'from ANY state', { anchor: 'start', color: '#9a1a1c', size: 13, weight: 800 })}

  <!-- low battery note -->
  ${box(1180, 440, 300, 118, 'Battery ≤ 20 %', 'abort mission, ignore GO / STOP / HOME,', { fill: '#fbe0e0', stroke: '#dc3c3d', color: '#9a1a1c', subColor: '#9a1a1c', size: 17, dash: true })}
  <text x="1330" y="530" text-anchor="middle" font-size="13.5" fill="#9a1a1c">return to A, CHARGE until battery &gt; 30 %</text>

  <!-- priority bar -->
  <text x="40" y="640" font-size="16" font-weight="800" fill="#0d2a61">SAFETY PRIORITY  (the higher one always wins)</text>
  ${['EMERGENCY HALT', 'LOW-BATTERY RETURN', 'OBSTACLE', 'OPERATOR COMMANDS'].map((t, i) => {
    const fills = ['#dc3c3d', '#e8743b', '#fbb315', '#1e4798']; const ink = ['#ffffff', '#ffffff', '#0b0b0b', '#ffffff'];
    const x = 40 + i * 365;
    return `<rect x="${x}" y="662" width="335" height="64" rx="12" fill="${fills[i]}"/><text x="${x + 167}" y="700" text-anchor="middle" font-size="19" font-weight="800" fill="${ink[i]}">${t}</text>${i < 3 ? `<text x="${x + 350}" y="702" text-anchor="middle" font-size="28" font-weight="800" fill="#0d2a61">&gt;</text>` : ''}`;
  }).join('')}
  <text x="40" y="758" font-size="13.5" fill="#3a4a66">After any HALT (STOP, obstacle, RESET) the robot moves again only on an explicit GO. GO never overrides an EMERGENCY HALT, a low-battery return or an obstacle.</text>
</svg>`;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  const ctx = await browser.newContext({ deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  for (const [name, svg] of [['architecture', architecture()], ['state-machine', stateMachine()]]) {
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#fff">${svg}</body></html>`);
    const el = page.locator('#fig');
    const file = path.join(OUT, `${name}.png`);
    await el.screenshot({ path: file });
    fs.writeFileSync(path.join(OUT, `${name}.svg`), svg);
    console.log('saved', path.relative(ROOT, file));
  }
  await browser.close();
  void T;
})().catch((e) => { console.error(e); process.exit(1); });
