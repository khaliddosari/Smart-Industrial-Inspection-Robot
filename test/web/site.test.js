'use strict';
/**
 * Browser tests of the browser edition (the static site in web/public): a real Chromium opens the page and uses it like an
 * operator would. Three situations are covered:
 *
 *   - in-page broker      what a visitor gets when the network blocks the public broker (and what ?broker=loopback forces)
 *   - real MQTT broker    the same page over MQTT-on-WebSocket to a local Aedes broker, with an outside MQTT client driving it
 *   - unreachable broker  the page must fall back to the in-page broker and say so
 *
 * The page is served by tools/serve-web.js. Nothing here needs the internet.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mqtt = require('mqtt');
const { build } = require('../../tools/build-web');
const { startServer } = require('../../tools/serve-web');
const { startBroker } = require('../../tools/local-broker');
const { findBrowser } = require('../../tools/browser');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser; let server; let executablePath;
const SPEED = 4; // the simulation clock runs 4 times faster so that a route takes about ten seconds

/** poll until fn() returns something truthy */
async function until(fn, { timeout = 20000, what = 'condition' } = {}) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < timeout) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what} (last: ${last && last.message ? last.message : JSON.stringify(last)})`);
}

async function openPage(query, { viewport = { width: 1440, height: 1700 } } = {}) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const problems = []; const requests = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('request', (r) => requests.push(r.url()));
  page.on('dialog', (d) => { problems.push(`dialog: ${d.message()}`); d.dismiss(); });
  await page.goto(`${server.url}/${query}`, { waitUntil: 'load' });
  const text = async (sel) => ((await page.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();
  const textIs = (sel, re, opts) => until(async () => re.test(await text(sel)), { what: `${sel} ~ ${re}`, ...opts });
  return { ctx, page, problems, requests, text, textIs };
}

before(async () => {
  try { executablePath = findBrowser(); } catch (e) { console.log(`SKIPPED: ${e.message}`); process.exit(0); }
  build();
  server = await startServer({ port: 0 });
  const { chromium } = require('playwright-core');
  browser = await chromium.launch({ executablePath, headless: true });
}, { timeout: 60000 });

after(async () => {
  if (browser) await browser.close();
  if (server) await server.close();
});

const T = { timeout: 90000 };

describe('browser edition with the in-page broker', () => {
  let p;
  before(async () => {
    p = await openPage(`?broker=loopback&speed=${SPEED}&ns=sitetest`);
    await p.textIs('.ncc-overview [data-ref="linkText"]', /Telemetry live/, { timeout: 30000 });
  }, { timeout: 60000 });
  after(async () => { if (p) await p.ctx.close(); });

  it('builds the dashboard from the flow\'s own dashboard nodes: every panel, the four operator buttons, three pages', T, async () => {
    for (const cls of ['overview', 'sensors', 'map', 'ophead', 'feedback', 'alerts', 'log']) assert.equal(await p.page.locator(`.ncc-root.ncc-${cls}`).count(), 1, `panel ${cls}`);
    assert.equal(await p.page.locator('.ncc-root.ncc-simlab').count(), 1);
    const labels = await p.page.locator('button.wbtn').allTextContents();
    assert.deepEqual(labels.map((l) => l.replace(/^\S+\s+/, '').trim()), ['GO', 'STOP', 'RETURN HOME', 'RESET']);
    assert.deepEqual(await p.page.locator('#tabs a').allTextContents(), ['Control Center', 'Simulation Lab', 'MQTT & flow']);
    assert.match(await p.text('#app-title'), /Industrial Robot Control Center/);
    assert.match(await p.text('#conn-text'), /In-page MQTT broker/);
  });

  it('a short hint explains how to use the page, belongs to the dashboard page only, and can be dismissed for the visit', T, async () => {
    assert.equal(await p.page.locator('#hint').isVisible(), true);
    assert.match(await p.text('#hint'), /Press GO/);
    await p.page.evaluate(() => { location.hash = '#!/2'; });
    await until(async () => !(await p.page.locator('#hint').isVisible()), { what: 'the hint to hide on the MQTT page' });
    await p.page.evaluate(() => { location.hash = '#!/0'; });
    await until(async () => p.page.locator('#hint').isVisible(), { what: 'the hint to return' });
    await p.page.locator('#hint-close').click();
    assert.equal(await p.page.locator('#hint').isVisible(), false);
    await p.page.evaluate(() => { location.hash = '#!/1'; location.hash = '#!/0'; });
    await sleep(300);
    assert.equal(await p.page.locator('#hint').isVisible(), false, 'it stays dismissed');
  });

  it('is self-contained: every request goes to the site itself (no CDN, no web fonts, no trackers)', T, async () => {
    const foreign = p.requests.filter((u) => !u.startsWith(server.url));
    assert.deepEqual(foreign, []);
  });

  it('overview: Telemetry live, the robot is CHARGING at Station A, and the topic chip names this visit\'s namespace', T, async () => {
    assert.match(await p.text('.ncc-overview [data-ref="state"]'), /CHARGING/);
    assert.match(await p.text('.ncc-overview [data-ref="station"]'), /Station A/);
    assert.match(await p.text('.ncc-overview [data-ref="battery"]'), /^\d+$/);
    assert.match(await p.text('.ncc-overview [data-ref="safety"]'), /NORMAL/);
    assert.match(await p.text('.ncc-overview [data-ref="topic"]'), /industrial\/robot01_sitetest/);
  });

  it('sensor values change from second to second', T, async () => {
    const sel = '.ncc-sensors [data-sensor="temperature"] [data-ref="value"]';
    const t1 = await p.text(sel);
    assert.match(t1, /^\d+\.\d$/);
    await until(async () => (await p.text(sel)) !== t1, { what: 'temperature to change' });
  });

  it('GO: the command is accepted, the robot moves, the dashboard shows the result and the map follows', T, async () => {
    await p.page.locator('button.ncc-btn-go').click();
    await p.textIs('.ncc-feedback [data-ref="line"]', /GO .* ACCEPTED/);
    await p.textIs('.ncc-overview [data-ref="state"]', /MOVING|INSPECTING/);
    await until(async () => /Station [BC]/.test(await p.text('.ncc-map .ncc-station[data-current="1"] .ncc-st-name')), { what: 'robot reaches Station B' });
  });

  it('the pages are reachable by link and by hash, and the panels\' own links work', T, async () => {
    const visible = (n) => until(async () => (await p.page.locator(`#view-${n}`).isVisible()) && !(await p.page.locator(`#view-${(n + 1) % 2}`).isVisible()), { what: `page ${n} to be the only one shown` });
    await p.page.locator('#tabs a', { hasText: 'Simulation Lab' }).click();
    await visible(1);
    await p.page.locator('.ncc-lab-help a', { hasText: 'Control Center' }).click(); // a link written for the Node-RED dashboard (#!/0)
    await visible(0);
    await p.page.locator('.ncc-overview a', { hasText: 'Simulation Lab' }).click();
    await visible(1);
    await p.page.locator('#tabs a', { hasText: 'Control Center' }).click();
    await visible(0);
    assert.equal(await p.page.locator('#tabs a[aria-current="page"]').textContent(), 'Control Center');
  });

  it('critical gas from the Simulation Lab: EMERGENCY HALT, the alert in the specification\'s one-line format, a pop-up; RESET is refused, then recovery', T, async () => {
    await until(async () => (await p.text('.ncc-map .ncc-station[data-current="1"] .ncc-st-name')) === 'Station C', { what: 'robot at Station C', timeout: 60000 });
    await p.page.locator('#tabs a', { hasText: 'Simulation Lab' }).click();
    await p.page.locator('[data-sensor="gas"] button[data-v="75"]').click();
    await p.page.locator('#tabs a', { hasText: 'Control Center' }).click();

    await p.textIs('.ncc-overview [data-ref="state"]', /EMERGENCY HALT/);
    await p.textIs('.ncc-overview [data-ref="safety"]', /CRITICAL/);
    await p.textIs('.ncc-alerts [data-ref="title"]', /Hazardous gas detected/);
    await p.textIs('.ncc-overview [data-ref="alertLine"]', /CRITICAL — Hazardous gas detected — Station C — Gas Level: 75 — Robot: EMERGENCY HALT/);
    assert.match(await p.text('.toast'), /CRITICAL.*Hazardous gas detected — Station C/);

    await p.page.locator('button.ncc-btn-go').click();
    await p.textIs('.ncc-feedback [data-ref="line"]', /GO .* REJECTED/);
    await p.page.locator('button.ncc-btn-reset').click();
    await p.textIs('.ncc-feedback [data-ref="line"]', /RESET .* REJECTED/);
    assert.match(await p.text('.ncc-overview [data-ref="state"]'), /EMERGENCY HALT/);

    await p.page.locator('#tabs a', { hasText: 'Simulation Lab' }).click();
    await p.page.locator('[data-sensor="gas"] button[data-v="20"]').click();
    await p.page.locator('#tabs a', { hasText: 'Control Center' }).click();
    await p.page.locator('button.ncc-btn-reset').click();
    await p.textIs('.ncc-feedback [data-ref="line"]', /RESET .* ACCEPTED/);
    await p.textIs('.ncc-overview [data-ref="state"]', /HALTED/);
  });

  it('the MQTT page lists the traffic (telemetry, state, the alert, the commands) and every Function node of the flow with live counters', T, async () => {
    await p.page.locator('#tabs a', { hasText: 'MQTT & flow' }).click();
    await until(async () => (await p.page.locator('#traffic tbody tr').count()) > 8, { what: 'traffic rows' });
    const kinds = new Set(await p.page.locator('#traffic tbody tr').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-kind'))));
    for (const k of ['telemetry', 'state', 'alerts', 'control']) assert.ok(kinds.has(k), `traffic includes ${k} (saw ${[...kinds].join(', ')})`);
    assert.match(await p.text('#facts'), /industrial\/robot01_sitetest/);
    const rows = await p.page.locator('#monitor tbody tr').count();
    assert.ok(rows >= 18 + 8, `18 Function nodes and 8 MQTT nodes are listed (got ${rows})`);
    const counts = await p.page.locator('#monitor tbody tr td:nth-child(3)').allTextContents();
    assert.ok(counts.filter((c) => Number(c) > 0).length >= 20, 'most nodes have handled messages');
    await p.page.locator('#tabs a', { hasText: 'Control Center' }).click();
  });

  it('text that arrives over MQTT is shown as text: an alert full of HTML injects nothing', T, async () => {
    await p.page.evaluate(() => {
      const c = window.__ncc.transport.externalClient('someone else on the broker');
      c.publish(`${window.__ncc.topicBase}/alerts`, JSON.stringify({
        id: 'X1', severity: 'CRITICAL', type: 'GAS', station: '<img src=x onerror="window.__xss=1">', title: '<script>window.__xss=2</script>',
        reading: '<b>bold</b>', robot_state: '<i>x</i>', message: '<img src=x onerror="window.__xss=3"> hello'
      }), { qos: 1 });
    });
    await until(async () => /hello/.test(await p.text('.toast')), { what: 'the pop-up' });
    assert.match(await p.text('.toast'), /<img src=x/, 'the markup is displayed literally');
    assert.equal(await p.page.evaluate(() => window.__xss), undefined);
    assert.equal(await p.page.locator('.toasts img, .ncc-alerts img, .ncc-overview img, .ncc-log img').count(), 0);
    assert.equal(await p.page.locator('.ncc-alerts b:text("bold")').count(), 0);
  });

  it('shows no console error', T, async () => { assert.deepEqual(p.problems, []); });
});

describe('browser edition on a phone-sized screen', () => {
  it('has no horizontal scrolling at 360 px; the buttons stay usable', T, async () => {
    const m = await openPage(`?broker=loopback&speed=${SPEED}&ns=phone`, { viewport: { width: 360, height: 800 } });
    try {
      await m.textIs('.ncc-overview [data-ref="linkText"]', /Telemetry live/, { timeout: 30000 });
      for (const hash of ['#!/0', '#!/1', '#!/2']) {
        await m.page.evaluate((h) => { location.hash = h; }, hash);
        await sleep(300);
        const over = await m.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(over <= 1, `${hash} is ${over}px wider than the screen`);
      }
      await m.page.evaluate(() => { location.hash = '#!/0'; });
      const box = await m.page.locator('button.ncc-btn-reset').boundingBox();
      assert.ok(box.width >= 120 && box.height >= 44, `RESET is ${box.width}x${box.height}`);
      assert.deepEqual(m.problems, []);
    } finally { await m.ctx.close(); }
  });
});

describe('browser edition over a real MQTT broker (WebSocket)', () => {
  let broker; let p; let outside; const heard = [];
  before(async () => {
    broker = await startBroker({ port: 18981, wsPort: 18982 });
    p = await openPage(`?broker=ws://127.0.0.1:18982/mqtt&speed=${SPEED}&ns=wstest`);
    outside = mqtt.connect('mqtt://127.0.0.1:18981', { clientId: 'outside-test-client' });
    await new Promise((resolve, reject) => { outside.once('connect', resolve); outside.once('error', reject); });
    await new Promise((resolve) => outside.subscribe('industrial/robot01_wstest/#', { qos: 1 }, resolve));
    outside.on('message', (topic, payload) => heard.push({ topic, payload: payload.toString() }));
    await p.textIs('.ncc-overview [data-ref="linkText"]', /Telemetry live/, { timeout: 30000 });
  }, { timeout: 90000 });
  after(async () => {
    if (outside) outside.end(true);
    if (p) await p.ctx.close();
    if (broker) await broker.close();
  });

  it('connects both MQTT clients and says so', T, async () => {
    await p.textIs('#conn-text', /MQTT connected · 127\.0\.0\.1:18982/);
    assert.equal(await p.page.locator('#conn').getAttribute('data-state'), 'connected');
    assert.equal(await p.page.evaluate(() => window.__ncc.transport.mode), 'public');
    assert.equal(await p.page.locator('#banner').isHidden(), true);
  });

  it('an outside MQTT client sees the robot\'s telemetry and state on the visit\'s topics, with the flow\'s QoS', T, async () => {
    await until(() => heard.some((m) => m.topic.endsWith('/telemetry')) && heard.some((m) => m.topic.endsWith('/state')), { what: 'telemetry and state on the broker' });
    const tel = JSON.parse(heard.find((m) => m.topic.endsWith('/telemetry')).payload);
    assert.equal(tel.location, 'Station A');
    assert.ok('temperature' in tel && 'gas' in tel && 'battery' in tel && 'obstacle' in tel);
    assert.ok(heard.every((m) => m.topic.startsWith('industrial/robot01_wstest/')));
  });

  it('an outside MQTT client can command the robot: GO published on the control topic is obeyed and shown on the dashboard', T, async () => {
    outside.publish('industrial/robot01_wstest/control', 'GO', { qos: 1 });
    await p.textIs('.ncc-feedback [data-ref="line"]', /GO .* ACCEPTED/);
    await p.textIs('.ncc-overview [data-ref="state"]', /MOVING|INSPECTING/);
    outside.publish('industrial/robot01_wstest/control', 'STOP', { qos: 1 });
    await p.textIs('.ncc-feedback [data-ref="line"]', /STOP .* ACCEPTED/);
    await p.textIs('.ncc-overview [data-ref="state"]', /HALTED/);
  });

  it('alerts published by the control center travel through the broker (and back to its own subscription)', T, async () => {
    await p.page.evaluate(() => { location.hash = '#!/1'; });
    await p.page.locator('[data-sensor="temperature"] button[data-v="70"]').click();
    await until(() => heard.some((m) => m.topic.endsWith('/alerts') && /CRITICAL/.test(m.payload)), { what: 'a CRITICAL alert on the broker' });
    const alert = JSON.parse(heard.find((m) => m.topic.endsWith('/alerts') && /CRITICAL/.test(m.payload)).payload);
    assert.equal(alert.type, 'TEMPERATURE');
    await p.page.evaluate(() => { location.hash = '#!/0'; });
    await p.textIs('.ncc-overview [data-ref="alertLine"]', /CRITICAL — Critical temperature detected/);
  });

  it('shows no console error', T, async () => { assert.deepEqual(p.problems, []); });
});

describe('browser edition when the broker cannot be reached', () => {
  it('falls back to the in-page broker, tells the visitor, and the robot still runs', T, async () => {
    const f = await openPage(`?broker=ws://127.0.0.1:9/mqtt&speed=${SPEED}&ns=fallback`);
    try {
      await until(async () => await f.page.locator('#banner').isVisible(), { what: 'the notice', timeout: 25000 });
      assert.match(await f.text('#banner'), /Could not reach .*127\.0\.0\.1:9.*in-page broker/);
      await f.textIs('#conn-text', /In-page MQTT broker/);
      await f.textIs('.ncc-overview [data-ref="linkText"]', /Telemetry live/, { timeout: 30000 });
      assert.equal(await f.page.evaluate(() => window.__ncc.transport.mode), 'loopback');
    } finally { await f.ctx.close(); }
  });
});
