#!/usr/bin/env node
'use strict';
/**
 * Captures the screenshots required by the project deliverables ("normal, warning, emergency, and return/charging behaviour")
 * from the REAL running system: local MQTT broker + Node-RED + the dashboard, driven through the dashboard's own buttons and the
 * Simulation Lab, exactly like an operator and an instructor would. It waits for real conditions instead of sleeping blindly.
 *
 *   npm run screenshots                       classic dashboard  ->  docs/screenshots/
 *   node tools/screenshots.js --dashboard v2  Dashboard 2.0      ->  docs/screenshots/dashboard2/
 *   node tools/screenshots.js --fast          run the simulation 2x faster (screens look the same, takes about half the time)
 */
const fs = require('node:fs');
const path = require('node:path');
const { startSystem, sleep } = require('../test/integration/rig');
const { findBrowser } = require('./browser');

const args = process.argv.slice(2);
const flavor = args.includes('--dashboard') ? args[args.indexOf('--dashboard') + 1] : 'classic';
const fast = args.includes('--fast');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots', flavor === 'classic' ? '' : 'dashboard2');
const UI_PORT = 18960;
const BASE = `http://127.0.0.1:${UI_PORT}`;
const URL_CONTROL = flavor === 'classic' ? `${BASE}/ui/` : `${BASE}/dashboard/control-center`;
const URL_LAB = flavor === 'classic' ? `${BASE}/ui/#!/1` : `${BASE}/dashboard/simulation-lab`;

async function until(fn, what, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { try { if (await fn()) return; } catch (e) { /* retry */ } await sleep(150); }
  throw new Error(`timed out waiting for ${what}`);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { chromium } = require('playwright-core');
  const sys = await startSystem({ flavor, tickSeconds: fast ? 0.5 : 1, uiPort: UI_PORT, mqttPort: 18961, suffix: 'demo' });
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const lab = await ctx.newPage();
  const text = async (sel) => ((await page.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();
  const waitText = (sel, re, what, t) => until(async () => re.test(await text(sel)), what || `${sel} ~ ${re}`, t);
  const press = (key) => page.locator(`.ncc-btn-${key} button, button.ncc-btn-${key}`).first().click();
  const labClick = (name) => lab.getByRole('button', { name }).first().click();
  const shot = async (name, note) => {
    await page.mouse.move(5, 5);
    await sleep(700);
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
    console.log(`  saved ${path.relative(ROOT, path.join(OUT, name))}.png  ${note || ''}`);
  };

  try {
    await page.goto(URL_CONTROL, { waitUntil: 'networkidle' });
    await lab.goto(URL_LAB, { waitUntil: 'networkidle' });
    await waitText('.ncc-overview [data-ref="linkText"]', /Telemetry live/, 'telemetry link', 30000);

    console.log('1/8 normal operation');
    await press('go');
    await waitText('.ncc-overview [data-ref="station"]', /Station B/, 'robot at Station B');
    await waitText('.ncc-overview [data-ref="state"]', /INSPECTING/, 'inspection at Station B');
    await until(async () => (await page.locator('.ncc-sensors [data-sensor="gas"] svg path').first().getAttribute('d') || '').split('L').length > 18, 'sparkline history', 90000);
    await shot('01-normal-inspecting', '(robot inspecting Station B, everything normal)');

    console.log('2/8 warning');
    await waitText('.ncc-overview [data-ref="station"]', /Station C/, 'robot at Station C', 90000);
    await labClick('Warning 55');
    await labClick('Warning 58');
    await waitText('.ncc-overview [data-ref="safety"]', /WARNING/, 'WARNING status');
    await waitText('.ncc-overview [data-ref="alertLine"]', /^WARNING/, 'warning alert');
    await sleep(1500);
    await shot('02-warning', '(gas 55 and temperature 58: WARNING alerts, robot keeps working)');

    console.log('3/8 emergency (critical gas)');
    await labClick('Critical 75');
    await waitText('.ncc-overview [data-ref="state"]', /EMERGENCY HALT/, 'EMERGENCY HALT');
    await waitText('.ncc-overview [data-ref="alertLine"]', /Hazardous gas detected/, 'critical gas alert');
    await sleep(1200);
    await shot('03-emergency-gas', '(critical gas: EMERGENCY HALT, alert, pop-up)');

    console.log('4/8 RESET rejected while the hazard is still present');
    await sleep(6000); // let the pop-up go away
    await press('reset');
    await waitText('.ncc-feedback [data-ref="line"]', /RESET .* REJECTED/, 'RESET rejection');
    await shot('04-reset-rejected', '(RESET refused: gas still above the critical threshold)');

    console.log('5/8 recover, then obstacle');
    await labClick('Normal 20');
    await labClick('Normal 38');
    await sleep(1500);
    await press('reset');
    await waitText('.ncc-overview [data-ref="state"]', /HALTED/, 'HALTED after RESET');
    await shot('05-reset-accepted', '(RESET accepted: robot HALTED, waits for GO)');
    await press('go');
    await waitText('.ncc-overview [data-ref="state"]', /MOVING|INSPECTING/, 'robot moving again');
    await labClick('Obstacle ahead');
    await waitText('.ncc-ophead [data-ref="statusText"]', /^HALTED — OBSTACLE DETECTED$/, 'obstacle halt');
    await sleep(1200);
    await shot('06-obstacle', '(HALTED — OBSTACLE DETECTED)');
    await labClick('Path clear');
    await sleep(1000);
    await press('go');
    await waitText('.ncc-overview [data-ref="state"]', /MOVING|INSPECTING/, 'robot moving after the obstacle cleared');
    await lab.getByRole('button', { name: 'Release all sensors to AUTO' }).click();

    console.log('6/8 low battery: automatic return to base');
    await labClick('Return 18');
    await waitText('.ncc-overview [data-ref="state"]', /RETURNING/, 'RETURNING');
    await sleep(2500);
    await shot('07-low-battery-returning', '(battery 18%: abort, ignore GO, RETURNING to Station A)');

    console.log('7/8 charging at the dock');
    await press('go');
    await waitText('.ncc-feedback [data-ref="line"]', /GO .* REJECTED/, 'GO ignored during the return');
    await waitText('.ncc-overview [data-ref="state"]', /CHARGING/, 'CHARGING at the dock', 120000);
    await sleep(4000);
    await shot('08-charging', '(back at Station A, CHARGING; GO stays locked until the battery exceeds 30%)');

    console.log('8/8 simulation lab');
    await labClick('Warning 55');
    await sleep(1500);
    await lab.setViewportSize({ width: 1440, height: 760 });
    await lab.mouse.move(5, 5);
    await sleep(600);
    await lab.screenshot({ path: path.join(OUT, '09-simulation-lab.png'), fullPage: true });
    console.log(`  saved ${path.relative(ROOT, path.join(OUT, '09-simulation-lab'))}.png`);
    await lab.getByRole('button', { name: 'Release all sensors to AUTO' }).click();
  } finally {
    await browser.close();
    await sys.stop();
  }
  console.log(`Done. Screenshots are in ${path.relative(ROOT, OUT)}`);
})().catch((e) => { console.error(e); process.exit(1); });
