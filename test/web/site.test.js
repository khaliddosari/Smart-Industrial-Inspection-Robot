'use strict';
/**
 * Browser tests of the browser edition (the static site in web/public): a real Chromium opens the page and uses it like an
 * operator would. Three situations are covered:
 *
 *   in-page broker       what a visitor gets when the network blocks the public broker (and what ?broker=loopback forces)
 *   real MQTT broker     the same page over MQTT on WebSocket to a local broker, with an outside MQTT client driving it
 *   unreachable broker   the page falls back to the in-page broker and says so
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
    for (const cls of ['overview', 'sensors', 'map', 'controls', 'result', 'alerts', 'simlab']) assert.equal(await p.page.locator(`.ncc-root.ncc-${cls}`).count(), 1, `panel ${cls}`);
    const labels = await p.page.locator('button.wbtn').allTextContents();
    assert.deepEqual(labels.map((l) => l.trim()), ['GO', 'STOP', 'RETURN HOME', 'RESET']);
    assert.deepEqual(await p.page.locator('#tabs a').allTextContents(), ['Control Center', 'Simulation Lab', 'MQTT']);
    assert.match(await p.text('#app-title'), /Industrial Robot Control Center/);
    assert.match(await p.text('#conn-text'), /In-page broker/);
    assert.match(await p.text('#warn'), /^No warnings$/);
    assert.equal(await p.page.locator('#warn').getAttribute('data-tone'), 'NORMAL');
  });

  it('is self-contained: every request goes to the site itself (no CDN, no web fonts, no trackers)', T, async () => {
    const foreign = p.requests.filter((u) => !u.startsWith(server.url));
    assert.deepEqual(foreign, []);
  });

  it('overview: telemetry is live and the robot is CHARGING at Station A', T, async () => {
    assert.match(await p.text('.ncc-overview [data-ref="state"]'), /CHARGING/);
    assert.match(await p.text('.ncc-overview [data-ref="station"]'), /Station A/);
    assert.match(await p.text('.ncc-overview [data-ref="battery"]'), /^\d+$/);
    assert.match(await p.text('.ncc-overview [data-ref="safety"]'), /Normal/);
  });

  it('sensor values change from second to second', T, async () => {
    const sel = '.ncc-sensors [data-sensor="temperature"] [data-ref="value"]';
    const t1 = await p.text(sel);
    assert.match(t1, /^\d+\.\d$/);
    await until(async () => (await p.text(sel)) !== t1, { what: 'temperature to change' });
  });

  it('GO: the command is accepted, the robot moves, the dashboard shows the result and the map follows', T, async () => {
    await p.page.locator('button.ncc-btn-go').click();
    await p.textIs('.ncc-result [data-ref="line"]', /GO accepted/);
    await p.textIs('.ncc-overview [data-ref="state"]', /MOVING|INSPECTING/);
    await until(async () => /Station [BC]/.test(await p.text('.ncc-map .ncc-station[data-current="1"] .ncc-st-name')), { what: 'robot reaches Station B' });
  });

  it('a wide screen uses its whole width: the Simulation Lab is the left third of the Control Center tab, the MQTT messages fill the screen below the connection; a narrower screen keeps a tab for each page', T, async () => {
    const shown = async () => (await Promise.all(['#view-0', '#view-1', '#view-mqtt'].map((s) => p.page.locator(s).isVisible()))).map(Number).join('');
    const shows = (want, what) => until(async () => (await shown()) === want, { what });
    const current = () => p.page.locator('#tabs a[aria-current="page"]').textContent();
    const near = (a, b) => Math.abs(a - b) < 2;
    assert.deepEqual(await p.page.locator('#tabs a:visible').allTextContents(), ['Control Center', 'MQTT']);
    assert.equal(await shown(), '110');
    const lab = await p.page.locator('#view-1').boundingBox();
    const cc = await p.page.locator('#view-0').boundingBox();
    assert.ok(lab.x + lab.width < cc.x, 'the Simulation Lab is on the left');
    assert.ok(near(cc.width, 2 * lab.width), `a third and two thirds (${lab.width} and ${cc.width} px)`);
    assert.ok(near(lab.x, 24) && near(cc.x + cc.width, 1440 - 24), `the columns fill the width (${lab.x} to ${cc.x + cc.width} px)`);
    const bottoms = await p.page.evaluate(() => ['simlab', 'ops', 'alerts'].map((k) => Math.round(document.querySelector(`.split .group[data-key="${k}"]`).getBoundingClientRect().bottom)));
    assert.equal(new Set(bottoms).size, 1, `the lab, Controls and Alerts end on one line (${bottoms.join(', ')})`);
    await p.page.locator('#tabs a', { hasText: 'MQTT' }).click();
    await shows('001', 'the MQTT page alone');
    const conn = await p.page.locator('#connection').boundingBox();
    const msgs = await p.page.locator('#messages').boundingBox();
    assert.ok(near(conn.width, 1440 - 48) && near(msgs.width, conn.width) && msgs.y > conn.y + conn.height, 'the connection row above the messages, both full width');
    assert.ok(near(msgs.y + msgs.height, 1700 - 16), `the messages reach the bottom of the screen (${msgs.y + msgs.height} px)`);
    await p.page.evaluate(() => { location.hash = '#!/1'; }); // a link to the Simulation Lab opens the shared tab
    await shows('110', 'the shared tab');
    assert.equal(await current(), 'Control Center');

    await p.page.setViewportSize({ width: 1024, height: 1700 });
    await shows('010', 'the Simulation Lab alone');
    assert.deepEqual(await p.page.locator('#tabs a:visible').allTextContents(), ['Control Center', 'Simulation Lab', 'MQTT']);
    assert.equal(await current(), 'Simulation Lab');
    await p.page.locator('#tabs a', { hasText: 'Control Center' }).click();
    await shows('100', 'the control center alone');
    await p.page.setViewportSize({ width: 1440, height: 1700 });
    await shows('110', 'the shared tab again');
  });

  it('critical gas from the Simulation Lab: EMERGENCY HALT, the alert in the specification\'s one-line format and in the warning card; RESET is refused, then recovery', T, async () => {
    await until(async () => (await p.text('.ncc-map .ncc-station[data-current="1"] .ncc-st-name')) === 'Station C', { what: 'robot at Station C', timeout: 60000 });
    await p.page.locator('[data-sensor="gas"] button[data-v="75"]').click();

    await p.textIs('.ncc-overview [data-ref="state"]', /EMERGENCY HALT/);
    await p.textIs('.ncc-overview [data-ref="safety"]', /Critical/);
    await p.textIs('.ncc-alerts [data-ref="title"]', /Hazardous gas detected/);
    await p.textIs('.ncc-overview [data-ref="alertLine"]', /CRITICAL \| Hazardous gas detected \| Station C \| Gas Level: 75 \| Robot: EMERGENCY HALT/);
    await p.textIs('#warn', /^Critical Hazardous gas detected at Station C$/);
    assert.equal(await p.page.locator('#warn').getAttribute('data-tone'), 'CRITICAL');
    assert.equal(await p.page.locator('.toast, .toasts').count(), 0, 'no pop-up: the alert is shown in the card');

    await p.page.locator('button.ncc-btn-go').click();
    await p.textIs('.ncc-result [data-ref="line"]', /GO rejected/);
    await p.page.locator('button.ncc-btn-reset').click();
    await p.textIs('.ncc-result [data-ref="line"]', /RESET rejected/);
    assert.match(await p.text('.ncc-overview [data-ref="state"]'), /EMERGENCY HALT/);

    await p.page.locator('[data-sensor="gas"] button[data-v="20"]').click();
    await p.page.locator('button.ncc-btn-reset').click();
    await p.textIs('.ncc-result [data-ref="line"]', /RESET accepted/);
    await p.textIs('.ncc-overview [data-ref="state"]', /HALTED/);
    await p.textIs('#warn', /^No warnings$/); // the gas alert is resolved, so the card is green again
    assert.equal(await p.page.locator('#warn').getAttribute('data-tone'), 'NORMAL');
  });

  it('the MQTT page lists the traffic: telemetry, state, the alert and the commands', T, async () => {
    await p.page.locator('#tabs a', { hasText: 'MQTT' }).click();
    await until(async () => (await p.page.locator('#traffic tbody tr').count()) > 8, { what: 'traffic rows' });
    const kinds = new Set(await p.page.locator('#traffic tbody tr').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-kind'))));
    for (const k of ['telemetry', 'state', 'alerts', 'control']) assert.ok(kinds.has(k), `traffic includes ${k} (saw ${[...kinds].join(', ')})`);
    assert.match(await p.text('#facts'), /industrial\/robot01_sitetest/);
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
    await until(async () => /hello/.test(await p.page.locator('#warn').getAttribute('title')), { what: 'the alert in the warning card' });
    assert.match(await p.text('#warn'), /<script>window\.__xss=2<\/script> at <img src=x/, 'the markup is displayed literally');
    assert.equal(await p.page.evaluate(() => window.__xss), undefined);
    assert.equal(await p.page.locator('#warn img, #warn script, .ncc-alerts img, .ncc-overview img').count(), 0);
    assert.equal(await p.page.locator('.ncc-alerts b:text("bold")').count(), 0);
  });

  it('shows no console error', T, async () => { assert.deepEqual(p.problems, []); });
});

describe('browser edition on a phone-sized screen', () => {
  it('keeps a tab for each page and has no horizontal scrolling at 360 px; the buttons stay usable', T, async () => {
    const m = await openPage(`?broker=loopback&speed=${SPEED}&ns=phone`, { viewport: { width: 360, height: 800 } });
    try {
      await m.textIs('.ncc-overview [data-ref="linkText"]', /Telemetry live/, { timeout: 30000 });
      assert.deepEqual(await m.page.locator('#tabs a:visible').allTextContents(), ['Control Center', 'Simulation Lab', 'MQTT']);
      for (const [hash, view] of [['#!/0', '#view-0'], ['#!/1', '#view-1'], ['#!/2', '#view-mqtt']]) {
        await m.page.evaluate((h) => { location.hash = h; }, hash);
        await sleep(300);
        assert.ok(await m.page.locator(view).isVisible(), `${hash} shows ${view}`);
        assert.equal(await m.page.locator('.view:visible').count(), 1, `${hash} shows one page`);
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
    await p.textIs('#conn-text', /Connected to 127\.0\.0\.1:18982/);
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
    await p.textIs('.ncc-result [data-ref="line"]', /GO accepted/);
    await p.textIs('.ncc-overview [data-ref="state"]', /MOVING|INSPECTING/);
    outside.publish('industrial/robot01_wstest/control', 'STOP', { qos: 1 });
    await p.textIs('.ncc-result [data-ref="line"]', /STOP accepted/);
    await p.textIs('.ncc-overview [data-ref="state"]', /HALTED/);
  });

  it('alerts published by the control center travel through the broker (and back to its own subscription)', T, async () => {
    await p.page.locator('[data-sensor="temperature"] button[data-v="70"]').click();
    await until(() => heard.some((m) => m.topic.endsWith('/alerts') && /CRITICAL/.test(m.payload)), { what: 'a CRITICAL alert on the broker' });
    const alert = JSON.parse(heard.find((m) => m.topic.endsWith('/alerts') && /CRITICAL/.test(m.payload)).payload);
    assert.equal(alert.type, 'TEMPERATURE');
    await p.textIs('.ncc-overview [data-ref="alertLine"]', /CRITICAL \| Critical temperature detected/);
  });

  it('shows no console error', T, async () => { assert.deepEqual(p.problems, []); });
});

describe('browser edition when the broker cannot be reached', () => {
  it('falls back to the in-page broker, tells the visitor, and the robot still runs', T, async () => {
    const f = await openPage(`?broker=ws://127.0.0.1:9/mqtt&speed=${SPEED}&ns=fallback`);
    try {
      await until(async () => await f.page.locator('#banner').isVisible(), { what: 'the notice', timeout: 25000 });
      assert.match(await f.text('#banner'), /Could not reach .*127\.0\.0\.1:9.*in-page broker/);
      await f.textIs('#conn-text', /In-page broker/);
      await f.textIs('.ncc-overview [data-ref="linkText"]', /Telemetry live/, { timeout: 30000 });
      assert.equal(await f.page.evaluate(() => window.__ncc.transport.mode), 'loopback');
    } finally { await f.ctx.close(); }
  });
});
