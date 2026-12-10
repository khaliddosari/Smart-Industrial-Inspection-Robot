#!/usr/bin/env node
'use strict';
/**
 * Draws the two diagrams of the report (architecture and robot states) as SVG and saves them as PNG in docs/figures/.
 * It also renders the link preview of the browser edition, web/src/og.svg, to web/src/og.png. That PNG is committed
 * because Vercel builds the site without a browser.
 *
 *   node tools/figures.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { findBrowser } = require('./browser');

const OUT = path.join(__dirname, '..', 'docs', 'figures');
const PREVIEW = path.join(__dirname, '..', 'web', 'src', 'og.svg');
const INK = '#1f1f23';
const MUTED = '#6b6b73';
const LINE = '#b9b9c0';
const ACCENT = '#2f5fd0';
const WRAP = (w, h, body) => `<svg id="fig" xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Segoe UI, Arial, sans-serif">
<defs>
  <marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${ACCENT}"/></marker>
  <marker id="g" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="${MUTED}"/></marker>
</defs>
<rect width="${w}" height="${h}" fill="#ffffff"/>${body}</svg>`;

const text = (x, y, s, o = {}) => `<text x="${x}" y="${y}" text-anchor="${o.anchor || 'start'}" font-size="${o.size || 14}" font-weight="${o.weight || 400}" fill="${o.color || INK}"${o.mono ? ' font-family="Consolas, monospace"' : ''}>${s}</text>`;
const box = (x, y, w, h, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx || 10}" fill="${o.fill || '#ffffff'}" stroke="${o.stroke || LINE}" stroke-width="1.5"/>`;
const arrow = (d, o = {}) => `<path d="${d}" fill="none" stroke="${o.color || ACCENT}" stroke-width="1.8" marker-end="url(#${o.grey ? 'g' : 'a'})"/>`;

function architecture() {
  const lanes = [['telemetry', 'QoS 0', 'out'], ['state', 'QoS 1', 'out'], ['alerts', 'QoS 1', 'cc'], ['control', 'QoS 1', 'in']];
  const side = (x, title, sub, items) => box(x, 40, 330, 310) + text(x + 22, 82, title, { size: 23, weight: 500 }) + text(x + 22, 108, sub, { size: 16, color: MUTED })
    + items.map((t, i) => text(x + 22, 160 + i * 40, t, { size: 17.5 })).join('');
  const lane = ([name, qos, kind], i) => {
    const y = 175 + i * 52;
    const pill = box(430, y - 19, 240, 38, { rx: 8, fill: '#f4f4f5' }) + text(550, y + 6, `${name}, ${qos}`, { anchor: 'middle', size: 16.5, mono: true });
    let arrows;
    if (kind === 'out') arrows = arrow(`M352 ${y} L428 ${y}`) + arrow(`M672 ${y} L748 ${y}`);
    else if (kind === 'in') arrows = arrow(`M748 ${y} L672 ${y}`) + arrow(`M428 ${y} L352 ${y}`);
    else arrows = arrow(`M748 ${y - 6} L672 ${y - 6}`) + arrow(`M672 ${y + 8} L748 ${y + 8}`, { grey: true, color: MUTED });
    return pill + arrows;
  };
  return WRAP(1100, 395, `
    ${side(20, 'Robot and environment', 'Node-RED tab 1', ['Simulated sensors and battery', 'Safety rules and command gate', 'Navigation and state machine', 'Publishes telemetry and state'])}
    ${box(385, 40, 330, 310, { fill: '#fafafa' })}
    ${text(550, 82, 'MQTT broker', { anchor: 'middle', size: 23, weight: 500 })}
    ${text(550, 108, 'broker.emqx.io:1883', { anchor: 'middle', size: 16, color: MUTED })}
    ${lanes.map(lane).join('')}
    ${side(750, 'Control center', 'Node-RED tab 2', ['Process telemetry, state, alerts', 'Alert logic and link watchdog', 'Dashboard and operator buttons', 'Publishes alerts and commands'])}
    ${text(550, 380, 'Every topic starts with industrial/robot01_[suffix]/. The two sides share nothing else.', { anchor: 'middle', size: 16, color: MUTED })}
  `);
}

function states() {
  const S = (x, y, name, o = {}) => box(x, y, o.w || 190, 60, { stroke: o.stroke || LINE, rx: 12 }) + text(x + (o.w || 190) / 2, y + 38, name, { anchor: 'middle', size: 20, weight: 500 });
  const label = (x, y, s, anchor = 'middle') => text(x, y, s, { anchor, size: 17, color: MUTED });
  return WRAP(1100, 360, `
    ${S(20, 70, 'CHARGING')}${S(305, 70, 'MOVING')}${S(590, 70, 'INSPECTING')}${S(875, 70, 'RETURNING')}
    ${S(305, 250, 'HALTED', { stroke: '#d6a642' })}${S(640, 250, 'EMERGENCY HALT', { stroke: '#d9575b', w: 250 })}

    ${arrow('M212 100 L303 100')}${label(257, 90, 'GO')}
    ${arrow('M497 88 L588 88')}${label(542, 78, 'arrive')}
    ${arrow('M588 114 L499 114', { grey: true, color: MUTED })}${label(542, 138, 'next')}
    ${arrow('M782 100 L873 100')}${label(828, 90, 'done at D')}
    ${arrow('M970 68 C970 22 115 22 115 66')}${label(542, 22, 'arrives at Station A after the route, after RETURN HOME or on low battery')}

    ${arrow('M365 132 L365 248')}${label(355, 196, 'STOP or obstacle', 'end')}
    ${arrow('M445 248 L445 132', { grey: true, color: MUTED })}${label(457, 196, 'GO', 'start')}
    ${arrow('M685 132 L685 248')}${label(697, 196, 'critical gas or temperature, from any state', 'start')}
    ${arrow('M638 280 L497 280', { grey: true, color: MUTED })}${label(567, 270, 'valid RESET')}
    ${label(765, 336, 'RESET works only when the reading is below the critical level')}
  `);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  const page = await (await browser.newContext({ deviceScaleFactor: 2 })).newPage();
  for (const [name, svg] of [['architecture', architecture()], ['states', states()]]) {
    await page.setContent(`<!doctype html><body style="margin:0">${svg}</body>`);
    await page.locator('#fig').screenshot({ path: path.join(OUT, `${name}.png`) });
    console.log(`docs/figures/${name}.png`);
  }
  const preview = await (await browser.newContext({ deviceScaleFactor: 1 })).newPage(); // 1200 x 630, the size link previews use
  await preview.setContent(`<!doctype html><body style="margin:0">${fs.readFileSync(PREVIEW, 'utf8').replace('<svg ', '<svg id="fig" ')}</body>`);
  await preview.locator('#fig').screenshot({ path: PREVIEW.replace(/\.svg$/, '.png') });
  console.log('web/src/og.png');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
