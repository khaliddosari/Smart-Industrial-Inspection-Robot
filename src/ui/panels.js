'use strict';
// Loads the dashboard panels from src/ui/panels/<key>.{html,css,js}.
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, 'panels');
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

// where each panel lives on the dashboard (group name and width in grid columns) and its order inside the group
const PANEL_META = [
  { key: 'overview', name: 'Robot Overview', tab: 'control', group: 'status', width: 12, order: 1 },
  { key: 'sensors', name: 'Sensor Monitoring', tab: 'control', group: 'status', width: 12, order: 2 },
  { key: 'map', name: 'Robot Location', tab: 'control', group: 'route', width: 12, order: 1 },
  { key: 'controls', name: 'Operator Controls (robot state)', tab: 'control', group: 'ops', width: 6, order: 1 },
  { key: 'result', name: 'Operator Controls (last command)', tab: 'control', group: 'ops', width: 6, order: 6 },
  { key: 'alerts', name: 'Alert Panel', tab: 'control', group: 'alerts', width: 6, order: 1 },
  { key: 'simlab', name: 'Simulation Lab', tab: 'sim', group: 'simlab', width: 12, order: 1 }
];

function loadPanel(meta) {
  const file = (ext) => path.join(DIR, `${meta.key}.${ext}`);
  return { ...meta, markup: read(file('html')), css: read(file('css')), script: read(file('js')) };
}

module.exports = {
  PANEL_META,
  loadPanels: () => PANEL_META.map(loadPanel),
  loadRuntime: () => read(path.join(__dirname, 'runtime.js')),
  loadTheme: () => read(path.join(__dirname, 'theme.css')),
  /** shell CSS for one dashboard flavour: 'classic' | 'd2' */
  loadShell: (flavor) => read(path.join(__dirname, `shell-${flavor}.css`))
};
