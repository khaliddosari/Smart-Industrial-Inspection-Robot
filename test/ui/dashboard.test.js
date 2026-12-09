'use strict';
/**
 * UI tests: a real browser (Chromium via playwright-core) drives the real dashboard, which is fed by the real Node-RED flow and a
 * local MQTT broker. They check Section 8 of the spec on screen: what the operator sees, and that the buttons work.
 *
 *   npm run test:ui                      classic node-red-dashboard
 *   DASHBOARD=v2 npm run test:ui         Dashboard 2.0
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { startSystem, sleep } = require('../integration/rig');
const { findBrowser } = require('../../tools/browser');

const FLAVOR = process.env.DASHBOARD || 'classic';
const UI_PORT = 18950;
const BASE = `http://127.0.0.1:${UI_PORT}`;
const URL_CONTROL = FLAVOR === 'classic' ? `${BASE}/ui/` : `${BASE}/dashboard/control-center`;
const URL_LAB = FLAVOR === 'classic' ? `${BASE}/ui/#!/1` : `${BASE}/dashboard/simulation-lab`;
const BENIGN = [/ngTouch/, /loading\.html/, /SideNav 'left'/, /Failed to load resource: the server responded with a status of 404/];

let sys; let browser; let page; let lab; const problems = [];

/** poll until fn() returns a truthy value */
async function until(fn, { timeout = 15000, what = 'condition' } = {}) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < timeout) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what} (last: ${last && last.message ? last.message : JSON.stringify(last)})`);
}
const text = async (sel) => (await page.locator(sel).first().textContent() || '').replace(/\s+/g, ' ').trim();
const textIs = (sel, re, opts) => until(async () => re.test(await text(sel)), { what: `${sel} ~ ${re}`, ...opts });

before(async () => {
  let executablePath;
  try { executablePath = findBrowser(); } catch (e) { console.log('SKIPPED: ' + e.message); process.exit(0); }
  const { chromium } = require('playwright-core');
  sys = await startSystem({ flavor: FLAVOR, tickSeconds: 0.25, uiPort: UI_PORT, mqttPort: 18951, suffix: 'uitest' });
  browser = await chromium.launch({ executablePath, headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1700 } });
  page = await ctx.newPage();
  lab = await ctx.newPage();
  for (const p of [page, lab]) {
    p.on('console', (m) => { if (['error'].includes(m.type()) && !BENIGN.some((b) => b.test(m.text()))) problems.push(m.text()); });
    p.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
  }
  await page.goto(URL_CONTROL, { waitUntil: 'networkidle' });
  await lab.goto(URL_LAB, { waitUntil: 'networkidle' });
  await textIs('.ncc-overview [data-ref="linkText"]', /Telemetry live/, { timeout: 30000 });
}, { timeout: 120000 });

after(async () => {
  if (browser) await browser.close();
  if (sys) await sys.stop();
});

const T = { timeout: 90000 };
const press = (key) => page.locator(`.ncc-btn-${key} button, button.ncc-btn-${key}`).first().click();
const labClick = (name) => lab.getByRole('button', { name }).first().click();

describe(`dashboard (${FLAVOR}): Section 8 requirements on screen`, () => {
  it('8.1 overview shows state, current station, battery, overall safety status and latest active alert', T, async () => {
    assert.match(await text('.ncc-overview [data-ref="state"]'), /CHARGING/);
    assert.match(await text('.ncc-overview [data-ref="station"]'), /Station A/);
    assert.match(await text('.ncc-overview [data-ref="area"]'), /Charging Dock/);
    assert.match(await text('.ncc-overview [data-ref="battery"]'), /^\d+$/);
    assert.match(await text('.ncc-overview [data-ref="safety"]'), /NORMAL/);
    assert.match(await text('.ncc-overview [data-ref="safetyEmoji"]'), /🟢/);
    assert.match(await text('.ncc-overview [data-ref="alertLine"]'), /No active alerts/);
  });

  it('8.2 sensor panel shows temperature, gas, obstacle and battery, updating live', T, async () => {
    const t1 = await text('.ncc-sensors [data-sensor="temperature"] [data-ref="value"]');
    assert.match(t1, /^\d+\.\d$/);
    await until(async () => (await text('.ncc-sensors [data-sensor="temperature"] [data-ref="value"]')) !== t1, { what: 'temperature to change' });
    assert.match(await text('.ncc-sensors [data-sensor="gas"] [data-ref="value"]'), /^\d+$/);
    assert.match(await text('.ncc-sensors [data-sensor="obstacle"] [data-ref="value"]'), /PATH CLEAR/);
    assert.match(await text('.ncc-sensors [data-sensor="battery"] [data-ref="value"]'), /^\d+$/);
    for (const k of ['temperature', 'gas', 'obstacle', 'battery']) assert.match(await text(`.ncc-sensors [data-sensor="${k}"] [data-ref="status"]`), /NORMAL|PATH CLEAR/);
  });

  it('8.2 sparklines show a read-out on hover (value and age)', T, async () => {
    await until(async () => (await page.locator('.ncc-sensors [data-sensor="temperature"] svg path').count()) > 0, { what: 'sparkline' });
    const box = await page.locator('.ncc-sensors [data-sensor="temperature"] svg').first().boundingBox();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2);
    await until(async () => /°C\s+·\s+(now|\d+ s ago)/.test(await text('.ncc-sensors [data-sensor="temperature"] .ncc-tip')), { what: 'tooltip' });
    await page.mouse.move(5, 5);
  });

  it('8.3 location: four stations A-D are drawn and the robot\'s station is highlighted', T, async () => {
    assert.equal(await page.locator('.ncc-map .ncc-station').count(), 4);
    assert.deepEqual(await page.locator('.ncc-map .ncc-st-name').allTextContents(), ['Station A', 'Station B', 'Station C', 'Station D']);
    assert.equal(await page.locator('.ncc-map .ncc-station[data-current="1"]').count(), 1);
    assert.match(await text('.ncc-map .ncc-station[data-current="1"] .ncc-st-name'), /Station A/);
  });

  it('8.4 GO button: the robot starts, the dashboard shows ACCEPTED and the resulting state, the map follows', T, async () => {
    await press('go');
    await textIs('.ncc-feedback [data-ref="line"]', /GO .* ACCEPTED/);
    await textIs('.ncc-overview [data-ref="state"]', /MOVING|INSPECTING/);
    await textIs('.ncc-feedback [data-ref="after"]', /MOVING/);
    await until(async () => /Station [BC]/.test(await text('.ncc-map .ncc-station[data-current="1"] .ncc-st-name')), { what: 'robot to reach Station B' });
    assert.match(await text('.ncc-ophead [data-ref="statusText"]'), /MOVING|INSPECTING/);
  });

  it('8.4 STOP halts the robot and the panel says so; GO resumes', T, async () => {
    await press('stop');
    await textIs('.ncc-feedback [data-ref="line"]', /STOP .* ACCEPTED/);
    await textIs('.ncc-ophead [data-ref="statusText"]', /^HALTED — OPERATOR STOP$/);
    await press('go');
    await textIs('.ncc-feedback [data-ref="line"]', /GO .* ACCEPTED/);
  });

  it('critical gas from the Simulation Lab: EMERGENCY HALT everywhere, alert in the documented format, station identified', T, async () => {
    // wait until the robot is at a station other than A so the alert names a real inspection station
    await until(async () => /Station [BCD]/.test(await text('.ncc-overview [data-ref="station"]')), { what: 'robot away from the dock' });
    await labClick('Critical 75');
    await textIs('.ncc-overview [data-ref="state"]', /EMERGENCY HALT/);
    await textIs('.ncc-overview [data-ref="safety"]', /CRITICAL/);
    await textIs('.ncc-overview [data-ref="safetyEmoji"]', /🔴/);
    const where = await text('.ncc-overview [data-ref="station"]');
    await textIs('.ncc-overview [data-ref="alertLine"]', new RegExp(`^CRITICAL — Hazardous gas detected — ${where} — Gas Level: 75 — Robot: EMERGENCY HALT$`));
    await textIs('.ncc-alerts [data-ref="msg"]', /^CRITICAL — Hazardous gas detected/);
    assert.match(await text('.ncc-alerts [data-ref="fType"]'), /Gas/);
    assert.match(await text('.ncc-alerts [data-ref="fSeverity"]'), /CRITICAL/);
    assert.match(await text('.ncc-alerts [data-ref="fStation"]'), new RegExp(where));
    assert.match(await text('.ncc-alerts [data-ref="fReading"]'), /Gas Level: 75/);
    assert.match(await text('.ncc-sensors [data-sensor="gas"] [data-ref="status"]'), /CRITICAL/);
    assert.match(await text('.ncc-ophead [data-ref="statusText"]'), /^EMERGENCY HALT — CRITICAL GAS AT STATION [BCD]$/);
    assert.match(await text('.ncc-map [data-ref="statusText"]'), /EMERGENCY HALT/);
    // the operator is notified with a pop-up
    await until(async () => (await page.getByText(/Hazardous gas detected/).count()) > 1, { what: 'pop-up notification' });
  });

  it('8.4 a command rejected by a safety rule is shown with its reason and the resulting state', T, async () => {
    await press('go');
    await textIs('.ncc-feedback [data-ref="line"]', /GO .* REJECTED BY A SAFETY RULE/);
    assert.match(await text('.ncc-feedback [data-ref="reason"]'), /EMERGENCY HALT is active/);
    assert.match(await text('.ncc-feedback [data-ref="after"]'), /EMERGENCY HALT/);
    await press('reset');
    await textIs('.ncc-feedback [data-ref="line"]', /RESET .* REJECTED BY A SAFETY RULE/);
    assert.match(await text('.ncc-feedback [data-ref="reason"]'), /gas 75 >= 70/);
  });

  it('RESET works once the reading is below the critical threshold, and the robot waits for GO', T, async () => {
    await labClick('Normal 20');
    await until(async () => /RESOLVED/.test(await text('.ncc-alerts [data-ref="list"]')), { what: 'resolved alert' });
    assert.match(await text('.ncc-overview [data-ref="state"]'), /EMERGENCY HALT/, 'latched until RESET');
    await press('reset');
    await textIs('.ncc-feedback [data-ref="line"]', /RESET .* ACCEPTED/);
    await textIs('.ncc-overview [data-ref="state"]', /HALTED/);
    await textIs('.ncc-overview [data-ref="safety"]', /NORMAL/);
    await press('go');
    await textIs('.ncc-overview [data-ref="state"]', /MOVING|INSPECTING/);
    await lab.getByRole('button', { name: 'Release all sensors to AUTO' }).click();
  });

  it('obstacle: the status reads exactly "HALTED — OBSTACLE DETECTED" and the operator is notified', T, async () => {
    await labClick('Obstacle ahead');
    await textIs('.ncc-ophead [data-ref="statusText"]', /^HALTED — OBSTACLE DETECTED$/);
    await textIs('.ncc-sensors [data-sensor="obstacle"] [data-ref="value"]', /OBSTACLE DETECTED/);
    await textIs('.ncc-overview [data-ref="safety"]', /WARNING/);
    await textIs('.ncc-overview [data-ref="alertLine"]', /^WARNING — Obstacle detected, robot halted/);
    await press('go');
    await textIs('.ncc-feedback [data-ref="line"]', /GO .* REJECTED/);
    await labClick('Path clear');
    await until(async () => /OBSTACLE CLEARED/.test(await text('.ncc-overview [data-ref="reason"]')), { what: 'cleared state' });
    await press('go');
    await textIs('.ncc-feedback [data-ref="line"]', /GO .* ACCEPTED/);
    await lab.getByRole('button', { name: 'Release all sensors to AUTO' }).click();
  });

  it('low battery: AUTO RETURN TO BASE is shown, GO is ignored, then CHARGING at Station A', T, async () => {
    await labClick('Return 18');
    await textIs('.ncc-overview [data-ref="state"]', /RETURNING/);
    await textIs('.ncc-sensors [data-sensor="battery"] [data-ref="status"]', /AUTO RETURN TO BASE/);
    await press('go');
    await textIs('.ncc-feedback [data-ref="line"]', /GO .* REJECTED/);
    assert.match(await text('.ncc-feedback [data-ref="reason"]'), /ignored/);
    await textIs('.ncc-overview [data-ref="state"]', /CHARGING/, { timeout: 60000 });
    assert.match(await text('.ncc-overview [data-ref="station"]'), /Station A/);
    assert.match(await text('.ncc-overview [data-ref="batteryNote"]'), /charging/);
  });

  it('the telemetry log (table view) always shows 8 rows', T, async () => {
    assert.equal(await page.locator('.ncc-log tbody tr').count(), 8);
  });

  it('the Simulation Lab shows which sensors are held', T, async () => {
    await labClick('Warning 55');
    await until(async () => /HELD at 55/.test(await lab.locator('.ncc-simlab [data-sensor="gas"] [data-ref="pin"]').textContent()), { what: 'HELD pill' });
    await lab.getByRole('button', { name: 'Release all sensors to AUTO' }).click();
    await until(async () => /AUTO/.test(await lab.locator('.ncc-simlab [data-sensor="gas"] [data-ref="pin"]').textContent()), { what: 'AUTO pill' });
  });

  it('no unexpected errors appeared in the browser console', T, () => {
    assert.deepEqual(problems, []);
    assert.deepEqual(sys.errors(), []);
  });
});
