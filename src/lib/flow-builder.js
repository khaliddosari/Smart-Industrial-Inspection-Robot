'use strict';
/**
 * Tiny helper library for generating a Node-RED flow file. It exists so the flow can be produced by code (and therefore
 * reproduced, reviewed and diffed) instead of being hand-edited JSON.
 *
 *  - ids are derived from a stable key, so rebuilding gives identical ids (clean diffs, no churn in the editor)
 *  - x / y are the CENTRE of a node, as in Node-RED; group boxes are computed from the nodes they contain
 */
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const { loadFunctionSource } = require('./includes');

const FN_DIR = path.join(__dirname, '..', 'functions');

function makeId(key) {
  return crypto.createHash('sha1').update(String(key)).digest('hex').slice(0, 16);
}

/** Rough width Node-RED gives a node with this label (it snaps to a 20px grid, minimum 100). */
function estimateWidth(label, extra = 0) {
  const w = Math.ceil((String(label).length * 7.1 + 52 + extra) / 20) * 20;
  return Math.max(100, w);
}

/** Convert the leading // comment block of a function file into Markdown for the node's Info tab. */
function headerToMarkdown(source) {
  const lines = source.split('\n');
  const out = [];
  for (const line of lines) {
    const m = line.match(/^\/\/ ?(.*)$/);
    if (!m) break;
    out.push(m[1]);
  }
  if (out.length === 0) return '';
  const [title, ...rest] = out;
  const body = rest.join('\n').replace(/^\n+/, '');
  return `### ${title.replace(/\s+$/, '')}\n\n${body.split('\n').map((l) => (/^\s{3,}\S/.test(l) ? '    ' + l.trim() : l)).join('\n')}`.trim();
}

class Flow {
  constructor() {
    this.nodes = [];
    this.index = new Map();
  }

  add(node) {
    if (this.index.has(node.id)) throw new Error(`duplicate node id for ${node.type} "${node.name || node.label || ''}"`);
    this.nodes.push(node);
    this.index.set(node.id, node);
    return node;
  }

  /** Append `to` to output `port` of `from`. */
  wire(from, port, to) {
    from.wires = from.wires || [];
    while (from.wires.length <= port) from.wires.push([]);
    from.wires[port].push(to.id);
  }

  // ---- node factories -----------------------------------------------------------------------------------------
  tab(key, label, info) {
    return this.add({ id: makeId(`tab:${key}`), type: 'tab', label, disabled: false, info: info || '', env: [] });
  }

  comment(key, tab, name, x, y, info) {
    return this.add({ id: makeId(`comment:${key}`), type: 'comment', z: tab.id, name, info: info || '', x, y, wires: [] });
  }

  inject(key, tab, { name, x, y, payload, payloadType = 'str', topic = '', repeat = '', once = false, onceDelay = 0.1, extra = {} }) {
    return this.add({
      id: makeId(`inject:${key}`), type: 'inject', z: tab.id, name,
      props: [{ p: 'payload' }, { p: 'topic', vt: 'str' }, ...Object.entries(extra).map(([p, v]) => ({ p, v, vt: 'str' }))],
      repeat: String(repeat), crontab: '', once, onceDelay: String(onceDelay), topic,
      payload: payload === undefined ? '' : payload, payloadType, x, y, wires: [[]]
    });
  }

  fn(key, tab, { name, file, x, y, outputs = 1, labels, info }) {
    const source = loadFunctionSource(path.join(FN_DIR, `${file}.js`));
    const node = {
      id: makeId(`function:${key}`), type: 'function', z: tab.id, name,
      func: source, outputs, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [],
      info: info !== undefined ? info : headerToMarkdown(source),
      x, y, wires: Array.from({ length: outputs }, () => [])
    };
    if (labels) node.outputLabels = labels;
    return this.add(node);
  }

  /** a function node whose code is given directly (used for the generated configuration node) */
  fnSource(key, tab, { name, source, x, y, outputs = 1, info }) {
    return this.add({
      id: makeId(`function:${key}`), type: 'function', z: tab.id, name,
      func: source, outputs, timeout: 0, noerr: 0, initialize: '', finalize: '', libs: [],
      info: info !== undefined ? info : headerToMarkdown(source),
      x, y, wires: Array.from({ length: outputs }, () => [])
    });
  }

  swtch(key, tab, { name, x, y, property = 'payload', rules, outputs }) {
    return this.add({
      id: makeId(`switch:${key}`), type: 'switch', z: tab.id, name, property, propertyType: 'msg',
      rules, checkall: 'true', repair: false, outputs: outputs || rules.length, x, y,
      wires: Array.from({ length: outputs || rules.length }, () => [])
    });
  }

  debug(key, tab, { name, x, y, active = false, complete = 'payload' }) {
    return this.add({
      id: makeId(`debug:${key}`), type: 'debug', z: tab.id, name, active, tosidebar: true, console: false, tostatus: false,
      complete, targetType: complete === 'true' ? 'full' : 'msg', statusVal: '', statusType: 'auto', x, y, wires: []
    });
  }

  linkOut(key, tab, { name, x, y }) {
    return this.add({ id: makeId(`linkout:${key}`), type: 'link out', z: tab.id, name, mode: 'link', links: [], x, y, wires: [] });
  }

  linkIn(key, tab, { name, x, y }) {
    return this.add({ id: makeId(`linkin:${key}`), type: 'link in', z: tab.id, name, links: [], x, y, wires: [[]] });
  }

  /** connect a link-out node to a link-in node (both directions are stored, like the editor does) */
  linkPair(out, inn) {
    out.links.push(inn.id);
    inn.links.push(out.id);
  }

  mqttBroker(key, name, { host, port, tls = false }) {
    return this.add({
      id: makeId(`broker:${key}`), type: 'mqtt-broker', name, broker: host, port: String(port), clientid: '',
      autoConnect: true, usetls: tls, protocolVersion: '4', keepalive: '60', cleansession: true, autoUnsubscribe: true,
      birthTopic: '', birthQos: '0', birthRetain: 'false', birthPayload: '', birthMsg: {},
      closeTopic: '', closeQos: '0', closeRetain: 'false', closePayload: '', closeMsg: {},
      willTopic: '', willQos: '0', willRetain: 'false', willPayload: '', willMsg: {}, userProps: '', sessionExpiry: ''
    });
  }

  mqttIn(key, tab, { name, topic, qos = '1', broker, x, y }) {
    return this.add({
      id: makeId(`mqttin:${key}`), type: 'mqtt in', z: tab.id, name, topic, qos: String(qos), datatype: 'auto-detect',
      broker: broker.id, nl: false, rap: true, rh: 0, inputs: 0, x, y, wires: [[]]
    });
  }

  mqttOut(key, tab, { name, topic, qos = '1', retain = 'false', broker, x, y }) {
    return this.add({
      id: makeId(`mqttout:${key}`), type: 'mqtt out', z: tab.id, name, topic, qos: String(qos), retain: String(retain),
      respTopic: '', contentType: '', userProps: '', correl: '', expiry: '', broker: broker.id, x, y, wires: []
    });
  }

  /**
   * An editor group (the coloured box). `members` are node objects already added to the flow; the box is computed
   * from their positions. `size(node)` may be supplied to override the width/height estimate for a node.
   */
  group(key, tab, name, members, { color = '#0e7490', pad = 24 } = {}) {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const n of members) {
      const label = n.name || n.label || n.topic || n.type;
      const extra = n.type === 'inject' || n.type === 'ui_button' || n.type === 'ui-button' ? 30 : 0;
      const w = n.type === 'comment' ? estimateWidth(label, -10) : estimateWidth(label, extra);
      const outs = Array.isArray(n.wires) ? n.wires.length : 1;
      const h = Math.max(30, outs * 18);
      x0 = Math.min(x0, n.x - w / 2); y0 = Math.min(y0, n.y - h / 2);
      x1 = Math.max(x1, n.x + w / 2); y1 = Math.max(y1, n.y + h / 2);
    }
    // the group label must fit inside the box (about 7.3 px per character plus padding)
    const wanted = Math.ceil(name.length * 7.3 + 44);
    const width = Math.max(Math.round(x1 - x0 + 2 * pad), wanted);
    const g = {
      id: makeId(`group:${key}`), type: 'group', z: tab.id, name,
      style: { stroke: color, 'stroke-opacity': '0.9', fill: color, 'fill-opacity': '0.08', label: true, 'label-position': 'nw', color },
      nodes: members.map((n) => n.id),
      x: Math.round(x0 - pad), y: Math.round(y0 - pad - 14), w: width, h: Math.round(y1 - y0 + 2 * pad + 14)
    };
    for (const n of members) n.g = g.id;
    return this.add(g);
  }

  toJSON() {
    return this.nodes;
  }
}

module.exports = { Flow, makeId, estimateWidth, headerToMarkdown };
