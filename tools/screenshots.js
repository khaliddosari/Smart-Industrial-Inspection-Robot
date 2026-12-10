#!/usr/bin/env node
'use strict';
/**
 * Takes the screenshots for the report from the running system: the classic dashboard in each situation the spec asks for,
 * the Node-RED editor, and the browser edition. The pictures go to docs/screenshots/.
 *
 *   node tools/screenshots.js                 dashboard and editor
 *   node tools/screenshots.js --web           also the browser edition (needs the public broker, or add --loopback)
 */
const fs = require('node:fs');
const path = require('node:path');
const { startSystem, sleep } = require('../test/integration/rig');
const { findBrowser } = require('./browser');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const args = process.argv.slice(2);
const UI_PORT = 18960;
const BASE = `http://127.0.0.1:${UI_PORT}`;

async function until(fn, what, timeout = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { try { if (await fn()) return; } catch (e) { /* try again */ } await sleep(150); }
  throw new Error(`timed out waiting for ${what}`);
}

async function dashboard(browser) {
  const sys = await startSystem({ flavor: 'classic', tickSeconds: 1, uiPort: UI_PORT, mqttPort: UI_PORT + 1, suffix: 'demo' });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1180 } });
    const page = await ctx.newPage();
    const lab = await ctx.newPage();
    const text = async (sel) => ((await page.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();
    const waitText = (sel, re, what, timeout) => until(async () => re.test(await text(sel)), what || `${sel} ${re}`, timeout);
    const press = (key) => page.locator(`.ncc-btn-${key} button`).first().click();
    const labClick = (name) => lab.getByRole('button', { name }).first().click();
    const shot = async (name) => {
      await page.mouse.move(5, 5);
      await sleep(1800); // lets the button tooltip fade
      await page.screenshot({ path: path.join(OUT, `${name}.png`) });
      console.log(`docs/screenshots/${name}.png`);
    };

    await page.goto(`${BASE}/ui/`, { waitUntil: 'networkidle' });
    await lab.goto(`${BASE}/ui/#!/1`, { waitUntil: 'networkidle' });
    await waitText('.ncc-overview [data-ref="linkText"]', /Telemetry live/, 'telemetry', 30000);

    await press('go');
    await waitText('.ncc-overview [data-ref="state"]', /INSPECTING/, 'inspection at Station B');
    await shot('normal');

    await waitText('.ncc-overview [data-ref="station"]', /Station C/, 'Station C');
    await labClick('Warning 55');
    await labClick('Warning 58');
    await waitText('.ncc-overview [data-ref="safety"]', /Warning/, 'warning');
    await sleep(1500);
    await shot('warning');

    await labClick('Normal 38');
    await labClick('Critical 75');
    await waitText('.ncc-overview [data-ref="state"]', /EMERGENCY HALT/, 'emergency halt');
    await press('go');
    await waitText('.ncc-result [data-ref="line"]', /GO rejected/, 'GO rejected');
    await shot('emergency'); // the pop-up is still up, and the last command shows the rejection

    await labClick('Normal 20');
    await labClick('Normal 38');
    await sleep(1500);
    await press('reset');
    await waitText('.ncc-overview [data-ref="state"]', /HALTED/, 'HALTED after RESET');
    await press('go');
    await waitText('.ncc-overview [data-ref="state"]', /MOVING|INSPECTING/, 'moving again');
    await labClick('Obstacle ahead');
    await waitText('.ncc-map [data-ref="statusText"]', /^HALTED: OBSTACLE DETECTED$/, 'obstacle halt');
    await sleep(1200);
    await shot('obstacle');
    await labClick('Path clear');
    await sleep(1000);
    await press('go');
    await lab.getByRole('button', { name: 'Release all sensors' }).click();

    await labClick('Return 18');
    await waitText('.ncc-overview [data-ref="state"]', /RETURNING/, 'returning');
    await sleep(2500);
    await shot('returning');

    await press('go');
    await waitText('.ncc-result [data-ref="line"]', /GO rejected/, 'GO ignored during the return');
    await waitText('.ncc-overview [data-ref="state"]', /CHARGING/, 'charging', 120000);
    await sleep(4000);
    await shot('charging');

    await labClick('Warning 55');
    await sleep(9000); // lets the pop-up go away
    await lab.setViewportSize({ width: 1440, height: 520 });
    await lab.mouse.move(5, 5);
    await sleep(600);
    await lab.screenshot({ path: path.join(OUT, 'simulation-lab.png') });
    console.log('docs/screenshots/simulation-lab.png');
  } finally { await sys.stop(); }
}

async function editor(browser) {
  const sys = await startSystem({ flavor: 'classic', tickSeconds: 1, uiPort: UI_PORT, mqttPort: UI_PORT + 1, suffix: 'demo' });
  try {
    const page = await browser.newPage({ viewport: { width: 2000, height: 1180 }, deviceScaleFactor: 1.5 });
    await page.goto(`http://127.0.0.1:${UI_PORT}/`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.RED && RED.nodes && RED.nodes.getWorkspaceOrder && RED.nodes.getWorkspaceOrder().length >= 3, null, { timeout: 30000 });
    await sleep(1500);
    await page.evaluate(() => { RED.actions.invoke('core:toggle-palette'); RED.actions.invoke('core:toggle-sidebar'); });
    await sleep(600);
    const ids = await page.evaluate(() => RED.nodes.getWorkspaceOrder());
    const names = { 1: 'flow-robot', 2: 'flow-control-center' };
    for (const i of [1, 2]) {
      await page.evaluate((id) => RED.workspaces.show(id), ids[i]);
      await sleep(1200);
      await page.evaluate(() => RED.actions.invoke('core:zoom-fit'));
      await sleep(1200);
      await page.locator('#red-ui-workspace-chart').screenshot({ path: path.join(OUT, `${names[i]}.png`) });
      console.log(`docs/screenshots/${names[i]}.png`);
    }
  } finally { await sys.stop(); }
}

async function web(browser) {
  const { build } = require('./build-web');
  const { startServer } = require('./serve-web');
  build();
  const server = await startServer({ port: 0 });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 1100 } })).newPage();
    const broker = args.includes('--loopback') ? 'loopback' : 'public';
    await page.goto(`${server.url}/?broker=${broker}&ns=shot${Math.random().toString(36).slice(2, 7)}`, { waitUntil: 'load' });
    await page.waitForSelector('.ncc-overview [data-ref="linkText"]:has-text("Telemetry live")', { timeout: 30000 });
    await page.locator('button.ncc-btn-go').click();
    await page.waitForFunction(() => document.querySelector('.ncc-map .ncc-station[data-current="1"] .ncc-st-name')?.textContent === 'Station C', null, { timeout: 90000, polling: 250 });
    await page.locator('#tabs a', { hasText: 'Simulation Lab' }).click();
    await page.locator('[data-sensor="gas"] button[data-v="75"]').click();
    await page.locator('#tabs a', { hasText: 'Control Center' }).click();
    await page.waitForSelector('.ncc-overview [data-ref="state"]:has-text("EMERGENCY HALT")', { timeout: 15000 });
    await page.waitForSelector('#warn[data-tone="CRITICAL"]', { timeout: 15000 });
    await page.locator('button.ncc-btn-reset').click();
    await page.waitForSelector('.ncc-result [data-ref="line"]:has-text("RESET rejected")', { timeout: 15000 });
    await sleep(1200);
    await page.screenshot({ path: path.join(OUT, 'web-edition.png') });
    console.log('docs/screenshots/web-edition.png');
  } finally { await server.close(); }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  try {
    await dashboard(browser);
    await editor(browser);
    if (args.includes('--web')) await web(browser);
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
