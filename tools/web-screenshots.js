#!/usr/bin/env node
'use strict';
/**
 * Captures the two screenshots of the browser edition that the report shows (docs/screenshots/10-*.png and 11-*.png):
 * the upper part of the Control Center during an emergency, and the "MQTT & flow" page. The page is driven like an operator would use it (GO, then the
 * Simulation Lab) and talks to the real public broker, so the connection chip in the header says what it really is.
 *
 *   node tools/web-screenshots.js                              build and serve locally, then capture
 *   node tools/web-screenshots.js --url https://iot.khalid-ai.dev     capture the deployed site instead
 *   node tools/web-screenshots.js --broker loopback            use the in-page broker (no network)
 */
const fs = require('node:fs');
const path = require('node:path');
const { findBrowser } = require('./browser');
const { build } = require('./build-web');
const { startServer } = require('./serve-web');
const { randomId } = require('../web/src/transports');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let local = null; let base = opt('--url', null);
  if (!base) { build(); local = await startServer({ port: 0 }); base = local.url; }
  const broker = opt('--broker', 'public');
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

  const ns = `shot${randomId(5)}`; // a private topic suffix: nobody else's traffic can appear in the pictures
  await page.goto(`${base.replace(/\/$/, '')}/?broker=${broker}&ns=${ns}`, { waitUntil: 'load' });
  if (broker === 'public') await page.waitForSelector('#conn[data-state="connected"]', { timeout: 25000 });
  await page.waitForSelector('.ncc-overview [data-ref="linkText"]:has-text("Telemetry live")', { timeout: 30000 });
  await page.locator('#hint-close').click();

  await page.locator('button.ncc-btn-go').click();
  await page.waitForSelector('.ncc-feedback [data-ref="line"]:has-text("ACCEPTED")', { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('.ncc-map .ncc-station[data-current="1"] .ncc-st-name')?.textContent === 'Station C', null, { timeout: 90000, polling: 250 });
  await page.locator('#tabs a', { hasText: 'Simulation Lab' }).click();
  await page.locator('[data-sensor="gas"] button[data-v="75"]').click();
  await page.locator('#tabs a', { hasText: 'Control Center' }).click();
  await page.waitForSelector('.ncc-overview [data-ref="state"]:has-text("EMERGENCY HALT")', { timeout: 15000 });
  await page.waitForSelector('.toast', { timeout: 10000 });
  await page.locator('button.ncc-btn-reset').click(); // refused while the gas is still critical: the feedback card shows it
  await page.waitForSelector('.ncc-feedback [data-ref="line"]:has-text("RESET"):has-text("REJECTED")', { timeout: 15000 });
  await sleep(1200);
  fs.mkdirSync(OUT, { recursive: true });
  // the upper part of the page tells the story (overview, sensors, route, operator panel with the refused RESET): crop below the operator panel
  const bottom = await page.evaluate(() => Math.ceil(document.querySelector('.ncc-group-ops').getBoundingClientRect().bottom + window.scrollY));
  await page.screenshot({ path: path.join(OUT, '10-browser-edition-emergency.png'), fullPage: true, clip: { x: 0, y: 0, width: 1440, height: bottom + 14 } });

  await page.locator('#tabs a', { hasText: 'MQTT & flow' }).click();
  await page.waitForFunction(() => ['telemetry', 'state', 'alerts', 'control'].every((k) => document.querySelector(`#traffic tbody tr[data-kind="${k}"]`)), null, { timeout: 15000 });
  await sleep(800);
  await page.screenshot({ path: path.join(OUT, '11-browser-edition-mqtt.png'), fullPage: true });

  console.log(`captured docs/screenshots/10-browser-edition-emergency.png and 11-browser-edition-mqtt.png from ${base} (broker: ${broker}, topic suffix ${ns})`);
  console.log(problems.length ? `console errors: ${problems.join(' | ')}` : 'no console errors');
  await browser.close();
  if (local) await local.close();
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
