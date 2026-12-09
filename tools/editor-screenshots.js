#!/usr/bin/env node
'use strict';
/**
 * Screenshots of the three Node-RED editor tabs (overview, robot side, control-center side), zoomed to fit, from a real running
 * Node-RED. Used for the report's "system architecture" and "flow" figures and to check the layout by eye.
 *
 *   node tools/editor-screenshots.js                -> docs/screenshots/flow-*.png
 */
const fs = require('node:fs');
const path = require('node:path');
const { startSystem, sleep } = require('../test/integration/rig');
const { findBrowser } = require('./browser');

const args = process.argv.slice(2);
const flavor = args.includes('--dashboard') ? args[args.indexOf('--dashboard') + 1] : 'classic';
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const UI_PORT = 18970;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { chromium } = require('playwright-core');
  const sys = await startSystem({ flavor, tickSeconds: 1, uiPort: UI_PORT, mqttPort: 18971, suffix: 'demo' });
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  const VIEW = { width: 2000, height: 1180 };
  // 2x pixel density: the report shows these on a landscape page, and the node labels stay sharp when the reader zooms in
  const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: 2 });
  try {
    await page.goto(`http://127.0.0.1:${UI_PORT}/`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.RED && RED.nodes && RED.nodes.getWorkspaceOrder && RED.nodes.getWorkspaceOrder().length >= 3, null, { timeout: 30000 });
    await sleep(1500);
    // dismiss any start-up dialogs and hide the palette / sidebar so the canvas gets the whole window
    await page.evaluate(() => { try { RED.actions.invoke('core:toggle-palette'); RED.actions.invoke('core:toggle-sidebar'); } catch (e) { /* ignore */ } });
    await sleep(600);

    const names = { 0: 'flow-0-overview', 1: 'flow-1-robot-and-environment', 2: 'flow-2-control-center' };
    const ids = await page.evaluate(() => RED.nodes.getWorkspaceOrder());
    for (let i = 0; i < ids.length; i++) {
      await page.evaluate((id) => { RED.workspaces.show(id); }, ids[i]);
      await sleep(1200); // the editor restores its own scroll position shortly after a tab switch
      await page.evaluate(() => { RED.actions.invoke('core:zoom-fit'); }); // Node-RED's own "zoom to fit"
      await sleep(1200);
      const scale = await page.evaluate(() => RED.view.scale());
      const file = path.join(OUT, `${names[i]}.png`);
      await page.locator('#red-ui-workspace-chart').screenshot({ path: file });
      console.log(`saved ${path.relative(ROOT, file)}  (editor zoom ${scale.toFixed(2)})`);
    }
  } finally {
    await browser.close();
    await sys.stop();
  }
})().catch((e) => { console.error(e); process.exit(1); });
