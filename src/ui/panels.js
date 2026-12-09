'use strict';
/**
 * Loads the dashboard panels from src/ui/panels/<key>.{html,css,js}. A panel with no files yet gets a plain JSON stub,
 * so the data path can be tested before the visual design exists.
 */
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, 'panels');
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null);

/** key -> where it lives on the dashboard and which slice of the view model the stub shows */
const PANEL_META = [
  { key: 'overview', name: 'Robot Overview', tab: 'control', group: 'overview', width: 12, order: 1, slice: 'robot' },
  { key: 'sensors', name: 'Sensor Monitoring', tab: 'control', group: 'sensors', width: 12, order: 1, slice: 'sensors' },
  { key: 'map', name: 'Robot Location (route map)', tab: 'control', group: 'map', width: 6, order: 1, slice: 'robot' },
  { key: 'ophead', name: 'Operator Panel Status', tab: 'control', group: 'ops', width: 6, order: 1, slice: 'robot' },
  { key: 'feedback', name: 'Command Feedback', tab: 'control', group: 'ops', width: 6, order: 6, slice: 'command' },
  { key: 'alerts', name: 'Alert Panel', tab: 'control', group: 'alerts', width: 6, order: 1, slice: 'alert' },
  { key: 'log', name: 'Telemetry Log (table view)', tab: 'control', group: 'log', width: 6, order: 1, slice: 'telemetryLog' },
  { key: 'simlab', name: 'Simulation Lab', tab: 'sim', group: 'simlab', width: 12, order: 1, slice: null }
];

function loadPanel(meta) {
  const markup = read(path.join(DIR, `${meta.key}.html`));
  const css = read(path.join(DIR, `${meta.key}.css`)) || '';
  const script = read(path.join(DIR, `${meta.key}.js`));
  if (markup === null || script === null) {
    return {
      ...meta,
      markup: '<pre class="ncc-stub"></pre>',
      css: '.ncc-stub{font:12px/1.4 monospace;margin:0;white-space:pre-wrap}',
      script: `function render(root, view) { root.querySelector('.ncc-stub').textContent = JSON.stringify(${meta.slice ? 'view.' + meta.slice : 'view'}, null, 1); }`
    };
  }
  return { ...meta, markup, css, script };
}

function loadRuntime() {
  return read(path.join(__dirname, 'runtime.js')) || '';
}

function loadTheme() {
  return read(path.join(__dirname, 'theme.css')) || '';
}

/** flavour-specific shell CSS ('classic' | 'd2') */
function loadShell(flavor) {
  return read(path.join(__dirname, `shell-${flavor}.css`)) || '';
}

module.exports = {
  PANEL_META,
  loadPanels: () => PANEL_META.map(loadPanel),
  loadRuntime,
  loadTheme,
  loadShell
};
