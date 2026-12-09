'use strict';
/**
 * Dashboard adapter for Dashboard 2.0 (@flowfuse/node-red-dashboard: ui-base / ui-page / ui-group / ui-template ... nodes).
 * Same panel contract as the classic adapter (init(root, send) / render(root, view)), so every panel is written once.
 * A panel becomes a Vue single-file component whose markup is marked v-pre (Vue must not touch it) and whose script drives the
 * DOM exactly like in the classic dashboard. All CSS goes into one "CSS (All Pages)" template.
 */
const { makeId } = require('../lib/flow-builder');

function assertNoInterpolation(text, what) {
  if (text.includes('{{')) throw new Error(`panel source "${what}" contains "{{", which Vue would interpret`);
}

function createDashboard2(flow, { title, theme }) {
  const base = flow.add({
    id: makeId('d2:base'), type: 'ui-base', name: title, path: '/dashboard', appIcon: '', includeClientData: true,
    acceptsClientConfig: ['ui-notification', 'ui-control'], showPathInSidebar: false, headerContent: 'page',
    navigationStyle: 'default', titleBarStyle: 'default', showReconnectNotification: true, notificationDisplayTime: 1,
    showDisconnectNotification: true, allowInstall: false
  });
  const themeNode = flow.add({
    id: makeId('d2:theme'), type: 'ui-theme', name: 'Navy glass',
    colors: { surface: '#ffffff', primary: '#1e4798', bgPage: theme.page, groupBg: '#ffffff', groupOutline: '#cbd5e1' },
    sizes: { density: 'default', pagePadding: '12px', groupGap: '12px', groupBorderRadius: '16px', widgetGap: '12px' }
  });

  const pages = {};
  const groups = {};
  let pageOrder = 0;
  const groupOrder = {};

  function tab(key, name, icon) {
    pageOrder += 1;
    pages[key] = flow.add({
      id: makeId(`d2:page:${key}`), type: 'ui-page', name, ui: base.id,
      path: key === 'control' ? '/control-center' : '/simulation-lab', icon: key === 'control' ? 'robot-industrial' : 'tune',
      layout: 'grid', theme: themeNode.id,
      // responsive columns: 3 / 6 / 9 / 12 columns as the window widens (px = minimum window width)
      breakpoints: [
        { name: 'Default', px: 0, cols: 3 },
        { name: 'Tablet', px: 576, cols: 6 },
        { name: 'Small Desktop', px: 768, cols: 9 },
        { name: 'Desktop', px: 1024, cols: 12 }
      ],
      order: pageOrder, className: '', visible: 'true', disabled: 'false'
    });
    void icon;
    return pages[key];
  }

  function group(key, tabKey, name, width) {
    groupOrder[tabKey] = (groupOrder[tabKey] || 0) + 1;
    groups[key] = flow.add({
      id: makeId(`d2:group:${key}`), type: 'ui-group', name, page: pages[tabKey].id, width: String(width), height: '1',
      order: groupOrder[tabKey], showTitle: false, className: `ncc-group ncc-group-${key}`, visible: 'true', disabled: 'false', groupType: 'default'
    });
    return groups[key];
  }

  function wrap(panel) {
    assertNoInterpolation(panel.markup, `${panel.key}.markup`);
    assertNoInterpolation(panel.script, `${panel.key}.script`);
    assertNoInterpolation(panel.runtime, 'runtime');
    return [
      '<template>',
      `<div v-pre class="ncc-root ncc-${panel.key}">${panel.markup}</div>`,
      '</template>',
      '<script>',
      'export default {',
      '  mounted() {',
      '    var self = this;',
      '    var root = this.$el;',
      '    var send = function (payload) { self.send({ payload: payload, topic: "' + panel.key + '" }); };',
      panel.runtime,
      panel.script,
      '    this.nccRoot = root;',
      '    this.nccRender = render;',
      '    if (typeof init === "function") { init(root, send); }',
      '    if (this.msg && this.msg.payload) { render(root, this.msg.payload); }',
      '  },',
      '  watch: {',
      '    msg: function (m) { if (m && m.payload && this.nccRender) { this.nccRender(this.nccRoot, m.payload); } }',
      '  }',
      '}',
      '</script>'
    ].join('\n');
  }

  function template(flowTab, groupKey, panel, { x, y, outputs = 0 }) {
    return flow.add({
      id: makeId(`d2:template:${panel.key}`), type: 'ui-template', z: flowTab.id, group: groups[groupKey].id, page: '', ui: '',
      name: panel.name, order: panel.order || 1, width: String(panel.width || 12), height: String(panel.height === undefined ? 0 : panel.height),
      head: '', format: wrap(panel), storeOutMessages: true, passthru: false, resendOnRefresh: true, templateScope: 'local',
      className: '', x, y, wires: outputs ? [[]] : []
    });
  }

  /** CSS (All Pages): theme + shell + every panel's CSS */
  function globalStyle(flowTab, _groupKey, css, { x, y }) {
    assertNoInterpolation(css, 'global css');
    return flow.add({
      id: makeId('d2:template:global-style'), type: 'ui-template', z: flowTab.id, group: '', page: '', ui: base.id,
      name: 'Dashboard theme (global CSS)', order: 0, width: '0', height: '0', head: '', format: css,
      storeOutMessages: false, passthru: false, resendOnRefresh: false, templateScope: 'site:style', className: '', x, y, wires: []
    });
  }

  function button(flowTab, groupKey, def, { x, y }) {
    return flow.add({
      id: makeId(`d2:button:${def.key}`), type: 'ui-button', z: flowTab.id, group: groups[groupKey].id, name: def.name,
      // NOTE: no separate icon element. In Dashboard 2.0 a click only emits when the pointer is inside the box of the element that
      // received it; with an icon next to the label, the exact centre of the button is the gap between them and the click is
      // silently dropped. Putting the symbol inside the label text keeps the whole button clickable.
      label: `${def.symbol}&nbsp; ${def.label}`, order: def.order, width: String(def.width), height: String(def.height || 1), emulateClick: false,
      tooltip: def.tooltip || '', color: '', bgcolor: '', className: `ncc-btn ncc-btn-${def.key}`, icon: '', iconPosition: 'left',
      payload: def.payload, payloadType: 'str', topic: 'control', topicType: 'str', buttonColor: def.bgcolor, textColor: def.color, iconColor: def.color,
      enableClick: true, enablePointerdown: false, pointerdownPayload: '', pointerdownPayloadType: 'str',
      enablePointerup: false, pointerupPayload: '', pointerupPayloadType: 'str', x, y, wires: [[]]
    });
  }

  function toast(flowTab, def, { x, y }) {
    return flow.add({
      id: makeId('d2:toast'), type: 'ui-notification', z: flowTab.id, ui: base.id, position: 'top right', colorDefault: false,
      color: '#dc3c3d', displayTime: '8', showCountdown: true, outputs: 0, allowDismiss: true, dismissText: 'Close',
      allowConfirm: false, confirmText: 'Confirm', raw: false, className: '', name: def.name, x, y, wires: []
    });
  }

  return { flavor: 'v2', base, tab, group, template, globalStyle, button, toast, pages, groups };
}

module.exports = { createDashboard2 };
