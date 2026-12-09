/*
 * NccEngine: a small Node-RED-compatible flow runtime for the browser edition of the project.
 *
 * Node-RED is a server program and cannot run on a static host such as Vercel. This runtime executes the SAME generated flow
 * (the nodes of flows/*.json: Inject, Function, MQTT in/out, Link and the dashboard nodes) inside the page:
 *
 *   - Function nodes run the unmodified source of src/functions/*.js with the sandbox Node-RED gives them
 *     (msg, node, context, flow, global, env, RED, Buffer) and the same return-value rules (null, msg, [msg, msg], [[msg, msg], null]);
 *   - Inject nodes fire once after a delay and/or repeat, with the same payload types;
 *   - MQTT in / out nodes talk to a transport (a real broker over WebSocket, or the in-page broker), one client per broker node;
 *   - a message sent to several wires is cloned for all but the first, like Node-RED does;
 *   - Link nodes, dashboard templates (panels), buttons and the notification node are handed to the page through a small `ui` object.
 *
 * Any node type it does not know is an error at start-up, so the browser edition can never silently skip logic that the flow has.
 * Works in a browser (global NccEngine) and in Node (require), which is how the tests run the real flow without a browser.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NccEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // nodes that only describe the flow or the dashboard layout: nothing to execute
  var CONFIG_TYPES = {
    tab: 1, group: 1, comment: 1, 'mqtt-broker': 1,
    'ui-base': 1, 'ui-page': 1, 'ui-group': 1, 'ui-theme': 1, ui_base: 1, ui_tab: 1, ui_group: 1
  };

  function cloneMessage(m) {
    return typeof structuredClone === 'function' ? structuredClone(m) : JSON.parse(JSON.stringify(m));
  }

  /** MQTT topic filter match (+ and # wildcards) */
  function topicMatches(filter, topic) {
    if (filter === topic) return true;
    var f = filter.split('/'); var t = topic.split('/');
    for (var i = 0; i < f.length; i++) {
      if (f[i] === '#') return true;
      if (i >= t.length) return false;
      if (f[i] !== '+' && f[i] !== t[i]) return false;
    }
    return f.length === t.length;
  }

  /** a value of one of Node-RED's typed inputs (the "payloadType" of an Inject node, a button, ...) */
  function typed(value, type) {
    switch (type || 'str') {
      case 'str': return value === undefined || value === null ? '' : String(value);
      case 'json': return JSON.parse(value);
      case 'num': return Number(value);
      case 'bool': return value === true || value === 'true';
      case 'date': return Date.now();
      default: throw new Error('unsupported value type "' + type + '"');
    }
  }

  /** Node-RED's context object: get / set / keys over a plain in-memory store (shared references, like the default memory store) */
  function Store() { this.data = Object.create(null); }
  Store.prototype.get = function (key) {
    if (Array.isArray(key)) { var self = this; return key.map(function (k) { return self.data[k]; }); }
    return this.data[key];
  };
  Store.prototype.set = function (key, value) {
    if (value === undefined) delete this.data[key]; else this.data[key] = value;
  };
  Store.prototype.keys = function () { return Object.keys(this.data); };

  var BufferRef = typeof Buffer !== 'undefined' ? Buffer : {
    isBuffer: function (x) { return typeof Uint8Array !== 'undefined' && x instanceof Uint8Array; },
    from: function (x) { return new TextEncoder().encode(String(x)); }
  };

  // ---------------------------------------------------------------------------------------------------------------------------
  function BaseNode(engine, def) {
    this.engine = engine;
    this.def = def;
    this.id = def.id;
    this.name = def.name || def.label || def.type;
    this.type = def.type;
    this.z = def.z;
    this.wires = def.wires || [];
    this.count = 0; // messages handled
    this.errors = 0;
    this.status = null;
  }

  /** send the result of a node: msg | [outputs] where each output is null | msg | [msg, ...] */
  BaseNode.prototype.emit = function (ret) {
    if (ret === null || ret === undefined) return;
    var outs = Array.isArray(ret) ? ret : [ret];
    for (var port = 0; port < outs.length; port++) {
      var o = outs[port];
      if (o === null || o === undefined) continue;
      var list = Array.isArray(o) ? o : [o];
      var targets = this.wires[port] || [];
      for (var j = 0; j < list.length; j++) {
        var m = list[j];
        if (m === null || m === undefined) continue;
        if (typeof m !== 'object') { this.engine.log(this, 'warn', 'dropped a message that is not an object on output ' + (port + 1)); continue; }
        for (var k = 0; k < targets.length; k++) this.engine.deliver(targets[k], k === 0 ? m : cloneMessage(m));
      }
    }
  };

  BaseNode.prototype.setStatus = function (s) {
    if (typeof s === 'string') s = { text: s };
    this.status = s && typeof s === 'object' ? { fill: s.fill || '', shape: s.shape || '', text: s.text === undefined ? '' : String(s.text) } : null;
    if (this.engine.hooks.onStatus) this.engine.hooks.onStatus(this.id, this.status, this);
  };

  BaseNode.prototype.start = function () {};
  BaseNode.prototype.stop = function () {};

  // ---- Function -----------------------------------------------------------------------------------------------------------
  function FunctionNode(engine, def) {
    BaseNode.call(this, engine, def);
    var self = this;
    try {
      // eslint-disable-next-line no-new-func
      this.fn = new Function('msg', 'node', 'context', 'flow', 'global', 'env', 'RED', 'Buffer', def.func + '\n');
    } catch (e) {
      throw new Error('syntax error in the Function node "' + this.name + '": ' + e.message);
    }
    this.context = new Store();
    this.api = {
      id: def.id,
      name: def.name,
      status: function (s) { self.setStatus(s); },
      warn: function (w) { engine.log(self, 'warn', w); },
      error: function (e) { engine.log(self, 'error', e); },
      log: function (l) { engine.log(self, 'log', l); },
      send: function (m) { self.emit(Array.isArray(m) ? m : [m]); },
      done: function () {}
    };
  }
  FunctionNode.prototype = Object.create(BaseNode.prototype);
  FunctionNode.prototype.receive = function (msg) {
    this.count += 1;
    var e = this.engine;
    this.emit(this.fn(msg, this.api, this.context, e.flowContext(this.z), e.globalContext, e.env, e.RED, BufferRef));
  };

  // ---- Inject -------------------------------------------------------------------------------------------------------------
  function InjectNode(engine, def) { BaseNode.call(this, engine, def); this.timers = []; }
  InjectNode.prototype = Object.create(BaseNode.prototype);
  InjectNode.prototype.message = function () {
    var def = this.def; var msg = {};
    (def.props || []).forEach(function (p) {
      if (p.p === 'payload') msg.payload = typed(def.payload, def.payloadType);
      else if (p.p === 'topic') msg.topic = def.topic === undefined ? '' : def.topic;
      else msg[p.p] = typed(p.v, p.vt);
    });
    return msg;
  };
  InjectNode.prototype.fire = function () {
    this.count += 1;
    try { this.emit([this.message()]); } catch (e) { this.engine.fail(this, e); }
  };
  InjectNode.prototype.start = function () {
    var self = this; var t = this.engine.timers; var scale = this.engine.tickScale;
    var repeat = Number(this.def.repeat) || 0;
    var delay = Number(this.def.onceDelay) || 0.1;
    var every = function () { self.timers.push({ interval: t.setInterval(function () { self.fire(); }, (repeat * 1000) / scale) }); };
    if (this.def.once) {
      this.timers.push({ timeout: t.setTimeout(function () { self.fire(); if (repeat > 0) every(); }, (delay * 1000) / scale) });
    } else if (repeat > 0) {
      every();
    }
  };
  InjectNode.prototype.stop = function () {
    var t = this.engine.timers;
    this.timers.forEach(function (x) { if (x.timeout !== undefined) t.clearTimeout(x.timeout); if (x.interval !== undefined) t.clearInterval(x.interval); });
    this.timers = [];
  };
  InjectNode.prototype.receive = function () { this.fire(); };

  // ---- MQTT in / out ------------------------------------------------------------------------------------------------------
  function MqttInNode(engine, def) { BaseNode.call(this, engine, def); }
  MqttInNode.prototype = Object.create(BaseNode.prototype);
  MqttInNode.prototype.start = function () {
    var self = this; var def = this.def;
    this.client = this.engine.client(def.broker);
    this.client.subscribe(def.topic, Number(def.qos) || 0);
    this.client.onMessage(function (topic, payload, qos) {
      if (!topicMatches(def.topic, topic)) return;
      self.count += 1;
      var value = payload;
      if (def.datatype === 'auto-detect' || def.datatype === 'json') { try { value = JSON.parse(payload); } catch (e) { value = payload; } } // like the Node-RED node
      try { self.emit([{ topic: topic, payload: value, qos: qos || 0, retain: false }]); } catch (e) { self.engine.fail(self, e); }
    });
  };

  function MqttOutNode(engine, def) { BaseNode.call(this, engine, def); }
  MqttOutNode.prototype = Object.create(BaseNode.prototype);
  MqttOutNode.prototype.start = function () { this.client = this.engine.client(this.def.broker); };
  MqttOutNode.prototype.receive = function (msg) {
    this.count += 1;
    var def = this.def;
    var topic = def.topic || msg.topic;
    if (!topic) { this.engine.log(this, 'warn', 'message has no topic: not published'); return; }
    var qos = def.qos !== undefined && def.qos !== '' ? Number(def.qos) : (Number(msg.qos) || 0);
    var retain = def.retain === 'true' || def.retain === true ? true : (def.retain === 'false' || def.retain === false ? false : !!msg.retain);
    var p = msg.payload;
    if (p === undefined || p === null) p = ''; else if (typeof p === 'object') p = JSON.stringify(p); else p = String(p);
    this.client.publish(topic, p, { qos: qos, retain: retain });
  };

  // ---- Debug --------------------------------------------------------------------------------------------------------------
  // The flow's three debug taps are disabled in the delivered flow and the page has no debug sidebar: they only swallow messages
  // (they stay in the engine so that the wires leading to them are valid).
  function DebugNode(engine, def) { BaseNode.call(this, engine, def); }
  DebugNode.prototype = Object.create(BaseNode.prototype);
  DebugNode.prototype.receive = function () {};

  // ---- Link ---------------------------------------------------------------------------------------------------------------
  function LinkInNode(engine, def) { BaseNode.call(this, engine, def); }
  LinkInNode.prototype = Object.create(BaseNode.prototype);
  LinkInNode.prototype.receive = function (msg) { this.count += 1; this.emit([msg]); };

  function LinkOutNode(engine, def) { BaseNode.call(this, engine, def); }
  LinkOutNode.prototype = Object.create(BaseNode.prototype);
  LinkOutNode.prototype.receive = function (msg) {
    this.count += 1;
    var links = this.def.links || [];
    for (var i = 0; i < links.length; i++) this.engine.deliver(links[i], i === 0 ? msg : cloneMessage(msg));
  };

  // ---- dashboard nodes: the page draws them, the engine only routes messages ----------------------------------------------
  function UiTemplateNode(engine, def) { BaseNode.call(this, engine, def); }
  UiTemplateNode.prototype = Object.create(BaseNode.prototype);
  UiTemplateNode.prototype.receive = function (msg) {
    this.count += 1;
    if (this.engine.ui.panel) this.engine.ui.panel(this.id, msg, this.def);
  };
  /** something the user did inside the panel (the Simulation Lab controls) */
  UiTemplateNode.prototype.fromUi = function (payload) {
    this.count += 1;
    this.emit([{ payload: payload, topic: this.def.panel || '' }]);
  };

  function UiButtonNode(engine, def) { BaseNode.call(this, engine, def); }
  UiButtonNode.prototype = Object.create(BaseNode.prototype);
  UiButtonNode.prototype.press = function () {
    this.count += 1;
    var def = this.def;
    this.emit([{ payload: typed(def.payload, def.payloadType), topic: typed(def.topic, def.topicType) }]);
  };

  function UiNotificationNode(engine, def) { BaseNode.call(this, engine, def); }
  UiNotificationNode.prototype = Object.create(BaseNode.prototype);
  UiNotificationNode.prototype.receive = function (msg) {
    this.count += 1;
    if (this.engine.ui.toast) this.engine.ui.toast(this.id, msg, this.def);
  };

  var NODE_TYPES = {
    function: FunctionNode, inject: InjectNode, 'mqtt in': MqttInNode, 'mqtt out': MqttOutNode, debug: DebugNode,
    'link in': LinkInNode, 'link out': LinkOutNode,
    'ui-template': UiTemplateNode, ui_template: UiTemplateNode,
    'ui-button': UiButtonNode, ui_button: UiButtonNode,
    'ui-notification': UiNotificationNode, ui_toast: UiNotificationNode
  };

  // ---------------------------------------------------------------------------------------------------------------------------
  /**
   * @param {object} opts
   *   nodes      flow nodes (the JSON of a Node-RED flow)
   *   transport  { create(brokerNode) -> client }  client: subscribe(topic, qos), publish(topic, payload, {qos, retain}), onMessage(fn), end()
   *   ui         { panel(nodeId, msg, def), toast(nodeId, msg, def) }
   *   timers     { setTimeout, clearTimeout, setInterval, clearInterval } (default: the global ones; tests pass a virtual clock)
   *   tickScale  >1 runs every Inject node faster (tests only)
   *   hooks      { onStatus(nodeId, status, node), onError(node, error), onLog(entry) }
   */
  function Engine(opts) {
    this.transport = opts.transport;
    this.ui = opts.ui || {};
    this.hooks = opts.hooks || {};
    this.tickScale = opts.tickScale || 1;
    var g = typeof globalThis !== 'undefined' ? globalThis : self;
    this.timers = opts.timers || {
      setTimeout: function (f, ms) { return g.setTimeout(f, ms); }, clearTimeout: function (h) { return g.clearTimeout(h); },
      setInterval: function (f, ms) { return g.setInterval(f, ms); }, clearInterval: function (h) { return g.clearInterval(h); }
    };
    this.env = { get: function () { return undefined; } };
    this.RED = { util: { cloneMessage: cloneMessage }, version: function () { return 'browser edition'; } };
    this.globalContext = new Store();
    this.flowContexts = {};
    this.logs = [];
    this.queue = [];
    this.draining = false;
    this.clients = {};
    this.brokers = {};
    this.nodes = {};
    this.order = [];
    var engine = this;

    opts.nodes.forEach(function (def) { if (def.type === 'mqtt-broker') engine.brokers[def.id] = def; });
    opts.nodes.forEach(function (def) {
      if (CONFIG_TYPES[def.type]) return;
      if ((def.type === 'ui-template' || def.type === 'ui_template') && !def.group) return; // the dashboard-wide stylesheet
      var Cls = NODE_TYPES[def.type];
      if (!Cls) throw new Error('the browser edition does not support the node type "' + def.type + '" (node "' + (def.name || def.id) + '")');
      var node = new Cls(engine, def);
      engine.nodes[def.id] = node;
      engine.order.push(node);
    });
    // every wire must lead somewhere that exists (a typo in a generated flow would otherwise lose messages silently)
    this.order.forEach(function (n) {
      n.wires.forEach(function (port) { port.forEach(function (id) { if (!engine.nodes[id]) throw new Error('"' + n.name + '" is wired to a node that does not exist (' + id + ')'); }); });
    });
  }

  Engine.prototype.flowContext = function (z) {
    return this.flowContexts[z] || (this.flowContexts[z] = new Store());
  };

  Engine.prototype.client = function (brokerId) {
    if (!this.clients[brokerId]) {
      var def = this.brokers[brokerId];
      if (!def) throw new Error('unknown MQTT broker node ' + brokerId);
      this.clients[brokerId] = this.transport.create(def);
    }
    return this.clients[brokerId];
  };

  Engine.prototype.start = function () {
    if (this.started) return;
    this.started = true;
    this.order.forEach(function (n) { n.start(); });
  };

  Engine.prototype.stop = function () {
    this.order.forEach(function (n) { n.stop(); });
    var clients = this.clients;
    Object.keys(clients).forEach(function (id) { if (clients[id].end) clients[id].end(); });
    this.clients = {};
    this.started = false;
  };

  Engine.prototype.deliver = function (id, msg) {
    this.queue.push([id, msg]);
    if (!this.draining) this.drain();
  };

  Engine.prototype.drain = function () {
    this.draining = true;
    try {
      var guard = 0;
      while (this.queue.length) {
        var item = this.queue.shift();
        var node = this.nodes[item[0]];
        if (node && node.receive) { try { node.receive(item[1]); } catch (e) { this.fail(node, e); } }
        if (++guard > 50000) { this.queue.length = 0; throw new Error('more than 50000 messages in one burst: probably a loop in the flow'); }
      }
    } finally { this.draining = false; }
  };

  Engine.prototype.fail = function (node, e) {
    node.errors += 1;
    node.setStatus({ fill: 'red', shape: 'ring', text: String(e && e.message ? e.message : e).slice(0, 80) });
    this.log(node, 'error', e && e.stack ? e.stack : e);
    if (this.hooks.onError) this.hooks.onError(node, e);
  };

  Engine.prototype.log = function (node, level, text) {
    var entry = { ts: Date.now(), node: node ? node.name : '', level: level, text: String(text) };
    this.logs.push(entry);
    if (this.logs.length > 200) this.logs.shift();
    if (this.hooks.onLog) this.hooks.onLog(entry);
  };

  // ---- what the page and the tests do from the outside --------------------------------------------------------------------
  Engine.prototype.byName = function (name) {
    for (var i = 0; i < this.order.length; i++) if (this.order[i].name === name) return this.order[i];
    throw new Error('no node named "' + name + '"');
  };
  Engine.prototype.pressButton = function (id) { this.nodes[id].press(); };
  Engine.prototype.panelSend = function (id, payload) { this.nodes[id].fromUi(payload); };
  Engine.prototype.injectNow = function (id) { this.nodes[id].fire(); };
  /** stop one node's timers (tests use it to silence the robot's clock) */
  Engine.prototype.stopNode = function (id) { this.nodes[id].stop(); };

  return { Engine: Engine, Store: Store, cloneMessage: cloneMessage, topicMatches: topicMatches, NODE_TYPES: NODE_TYPES, CONFIG_TYPES: CONFIG_TYPES };
});
