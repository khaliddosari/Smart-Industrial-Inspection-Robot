'use strict';
/**
 * Adapter for the classic node-red-dashboard (ui_* nodes, AngularJS): turns the panel definitions into ui_template,
 * ui_button and ui_toast nodes. Dashboard 2.0 has the same contract (dashboard2.js). A panel script defines
 *     function init(root, send) { ... }      optional, called once; send(payload) posts a message out of the node
 *     function render(root, view) { ... }    called for every message; view = msg.payload
 */
const { makeId } = require('../lib/flow-builder');

const FONT = 'system-ui,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif';

function assertNoInterpolation(text, what) {
  // Angular would try to evaluate {{ ... }} in templates, so panel sources must not contain it.
  if (text.includes('{{')) throw new Error(`panel source "${what}" contains "{{", which AngularJS would interpret`);
}

function createClassic(flow, { title, theme }) {
  const base = flow.add({
    id: makeId('ui:base'), type: 'ui_base',
    theme: {
      name: 'theme-custom',
      lightTheme: { default: '#6e9bff', baseColor: '#6e9bff', baseFont: FONT, edited: true, reset: false },
      darkTheme: { default: '#097479', baseColor: '#097479', baseFont: FONT, edited: false },
      customTheme: { name: 'Graphite', default: '#6e9bff', baseColor: '#6e9bff', baseFont: FONT },
      themeState: {
        'base-color': { default: '#6e9bff', value: '#6e9bff', edited: true },
        'page-titlebar-backgroundColor': { value: theme.titlebar, edited: true },
        'page-backgroundColor': { value: theme.page, edited: true },
        'page-sidebar-backgroundColor': { value: theme.titlebar, edited: true },
        'group-textColor': { value: theme.groupText, edited: true },
        'group-borderColor': { value: 'rgba(0,0,0,0)', edited: true },
        'group-backgroundColor': { value: 'rgba(0,0,0,0)', edited: true },
        'widget-textColor': { value: '#ececee', edited: true },
        'widget-backgroundColor': { value: '#6e9bff', edited: true },
        'widget-borderColor': { value: 'rgba(0,0,0,0)', edited: true },
        'base-font': { value: FONT }
      },
      angularTheme: { primary: 'indigo', accents: 'blue', warn: 'red', background: 'grey', palette: 'dark' }
    },
    site: {
      name: title, hideToolbar: 'false', allowSwipe: 'false', lockMenu: 'false', allowTempTheme: 'false', dateFormat: 'DD/MM/YYYY',
      sizes: { sx: theme.sx, sy: theme.sy, gx: 16, gy: 16, cx: 16, cy: 8, px: 0, py: 0 } // gx equals cx so half-width groups line up with full-width ones
    }
  });

  const tabs = {};
  const groups = {};
  let tabOrder = 0;

  function tab(key, name, icon) {
    tabOrder += 1;
    tabs[key] = flow.add({ id: makeId(`ui:tab:${key}`), type: 'ui_tab', name, icon, order: tabOrder, disabled: false, hidden: false });
    return tabs[key];
  }

  let groupOrder = {};
  function group(key, tabKey, name, width) {
    groupOrder[tabKey] = (groupOrder[tabKey] || 0) + 1;
    groups[key] = flow.add({
      id: makeId(`ui:group:${key}`), type: 'ui_group', name, tab: tabs[tabKey].id, order: groupOrder[tabKey],
      disp: false, width: String(width), collapse: false, className: `ncc-group ncc-group-${key}`
    });
    return groups[key];
  }

  function wrap(panel) {
    assertNoInterpolation(panel.markup, `${panel.key}.markup`);
    assertNoInterpolation(panel.css, `${panel.key}.css`);
    assertNoInterpolation(panel.script, `${panel.key}.script`);
    assertNoInterpolation(panel.runtime, 'runtime');
    return [
      `<style>${panel.css}</style>`,
      `<div class="ncc-root ncc-${panel.key}" id="ncc-${panel.key}-{{$id}}">${panel.markup}</div>`,
      '<script>',
      '(function (scope) {',
      `  var rootId = 'ncc-${panel.key}-' + scope.$id;`,
      '  function getRoot() { return document.getElementById(rootId); }',
      '  var init, render; // keeps a panel without init() from picking up a global of that name',
      panel.runtime,
      panel.script,
      '  var ready = false;',
      '  function start(attempt) {',
      '    var root = getRoot();',
      '    if (!root) { if (attempt < 100) { setTimeout(function () { start(attempt + 1); }, 50); } return; }',
      '    if (typeof init === "function") { init(root, function (payload) { scope.send({ payload: payload, topic: "' + panel.key + '" }); }); }',
      '    ready = true;',
      '    if (scope.msg && scope.msg.payload) { render(root, scope.msg.payload); }',
      '  }',
      '  scope.$watch("msg", function (msg) {',
      '    if (!msg || !msg.payload || !ready) { return; }',
      '    var root = getRoot();',
      '    if (root) { render(root, msg.payload); }',
      '  });',
      '  start(0);',
      '})(scope);',
      '</script>'
    ].join('\n');
  }

  function template(flowTab, groupKey, panel, { x, y, outputs = 0 }) {
    return flow.add({
      id: makeId(`ui:template:${panel.key}`), type: 'ui_template', z: flowTab.id, group: groups[groupKey].id,
      name: panel.name, order: panel.order || 1, width: String(panel.width || 12), height: String(panel.height === undefined ? 0 : panel.height), // 0 = automatic height
      format: wrap(panel), storeOutMessages: true, fwdInMessages: false, resendOnRefresh: true,
      templateScope: 'local', className: '', x, y, wires: outputs ? [[]] : []
    });
  }

  /** a template with templateScope "global" that holds the dashboard-wide stylesheet */
  function globalStyle(flowTab, groupKey, css, { x, y }) {
    assertNoInterpolation(css, 'global css');
    return flow.add({
      id: makeId('ui:template:global-style'), type: 'ui_template', z: flowTab.id, group: groups[groupKey].id,
      name: 'Dashboard theme (global CSS)', order: 0, width: '0', height: '0',
      format: `<style>${css}</style>`, storeOutMessages: false, fwdInMessages: false, resendOnRefresh: false,
      templateScope: 'global', className: '', x, y, wires: []
    });
  }

  function button(flowTab, groupKey, def, { x, y }) {
    return flow.add({
      id: makeId(`ui:button:${def.key}`), type: 'ui_button', z: flowTab.id, name: def.name, group: groups[groupKey].id,
      order: def.order, width: String(def.width), height: String(def.height || 4), passthru: false, label: def.label,
      tooltip: def.tooltip || '', color: def.color, bgcolor: def.bgcolor, className: `ncc-btn ncc-btn-${def.key}`,
      icon: '', payload: def.payload, payloadType: 'str', topic: 'control', topicType: 'str', x, y, wires: [[]]
    });
  }

  function toast(flowTab, def, { x, y }) {
    return flow.add({
      id: makeId('ui:toast'), type: 'ui_toast', z: flowTab.id, position: 'top right', displayTime: '',
      highlight: '', sendall: true, outputs: 0, ok: 'OK', cancel: '', raw: false, className: '', topic: '',
      name: def.name, x, y, wires: []
    });
  }

  return { flavor: 'classic', base, tab, group, template, globalStyle, button, toast, tabs, groups };
}

module.exports = { createClassic };
