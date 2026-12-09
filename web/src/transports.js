/*
 * MQTT transports for the browser edition. A transport gives the flow runtime one MQTT client per "MQTT broker" config node:
 *
 *     client.subscribe(topic, qos)    client.publish(topic, payload, { qos, retain })    client.onMessage(fn(topic, payloadString, qos))
 *
 *   - WebSocketTransport  the real thing: every client is an MQTT.js connection to a public broker over (secure) WebSocket. A
 *                         page served over https can only use wss://, which is why the default is wss://broker.emqx.io:8084/mqtt.
 *   - LoopbackTransport   an in-page broker with the same semantics (topic filters with + and #, a client also receives what it
 *                         published itself, nothing retained). It is the fallback when the network blocks the public broker, and
 *                         it is what the automated tests use.
 *
 * Both report connection state and every published message, so the page can show the MQTT traffic.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NccTransports = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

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

  function randomId(n) {
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789'; var out = '';
    var c = typeof crypto !== 'undefined' && crypto.getRandomValues ? crypto : null;
    var bytes = c ? c.getRandomValues(new Uint8Array(n)) : null;
    for (var i = 0; i < n; i++) out += chars[(bytes ? bytes[i] : Math.floor(Math.random() * 256)) % chars.length];
    return out;
  }

  /** shared by both transports: listeners for state changes and for published messages */
  function Base(mode, label) {
    this.mode = mode;
    this.label = label;
    this.state = 'connecting'; // connecting | connected | reconnecting | offline
    this.detail = '';
    this.statusListeners = [];
    this.trafficListeners = [];
  }
  Base.prototype.onStatus = function (fn) { this.statusListeners.push(fn); };
  Base.prototype.onTraffic = function (fn) { this.trafficListeners.push(fn); };
  Base.prototype.setState = function (state, detail) {
    this.state = state; this.detail = detail || '';
    var self = this;
    this.statusListeners.forEach(function (fn) { fn({ mode: self.mode, state: state, detail: self.detail, label: self.label }); });
  };
  Base.prototype.traffic = function (entry) { this.trafficListeners.forEach(function (fn) { fn(entry); }); };

  // ---- in-page broker ------------------------------------------------------------------------------------------------------
  function LoopbackTransport(opts) {
    Base.call(this, 'loopback', 'in-page broker');
    this.timers = (opts && opts.timers) || { setTimeout: function (f, ms) { return setTimeout(f, ms); } };
    this.clients = [];
    this.byBroker = {};
    this.state = 'connected';
  }
  LoopbackTransport.prototype = Object.create(Base.prototype);
  LoopbackTransport.prototype.create = function (def) {
    if (this.byBroker[def.id]) return this.byBroker[def.id];
    var c = new LoopbackClient(this, def.name || def.id);
    this.clients.push(c);
    this.byBroker[def.id] = c;
    return c;
  };
  LoopbackTransport.prototype.whenConnected = function () { return Promise.resolve(true); };
  LoopbackTransport.prototype.close = function () { this.clients = []; this.byBroker = {}; };
  /** a client that is not part of the flow (the page, a test) */
  LoopbackTransport.prototype.externalClient = function (label) {
    var c = new LoopbackClient(this, label || 'external client');
    this.clients.push(c);
    return c;
  };
  LoopbackTransport.prototype.dispatch = function (from, topic, payload, opts) {
    var self = this;
    this.traffic({ ts: Date.now(), from: from.label, topic: topic, payload: payload, qos: opts.qos || 0, retain: !!opts.retain });
    this.clients.forEach(function (c) {
      c.subs.forEach(function (s) {
        if (!topicMatches(s.topic, topic)) return;
        // delivered asynchronously, like a network hop; QoS of the delivery is the lower of publish and subscription QoS
        self.timers.setTimeout(function () { c.handlers.forEach(function (h) { h(topic, payload, Math.min(opts.qos || 0, s.qos)); }); }, 0);
      });
    });
  };

  function LoopbackClient(transport, label) { this.transport = transport; this.label = label; this.subs = []; this.handlers = []; }
  LoopbackClient.prototype.subscribe = function (topic, qos) { this.subs.push({ topic: topic, qos: qos || 0 }); };
  LoopbackClient.prototype.publish = function (topic, payload, opts) { this.transport.dispatch(this, topic, String(payload), opts || {}); };
  LoopbackClient.prototype.onMessage = function (fn) { this.handlers.push(fn); };
  LoopbackClient.prototype.end = function () { this.subs = []; this.handlers = []; };

  // ---- real broker over WebSocket ---------------------------------------------------------------------------------------------
  /** @param {{mqtt: object, url: string}} opts  mqtt = the MQTT.js library (global `mqtt` in the page, require('mqtt') in Node) */
  function WebSocketTransport(opts) {
    Base.call(this, 'public', opts.url);
    this.mqtt = opts.mqtt;
    this.url = opts.url;
    this.clients = [];
    this.byBroker = {};
    this.lastError = '';
  }
  WebSocketTransport.prototype = Object.create(Base.prototype);
  WebSocketTransport.prototype.create = function (def) {
    if (this.byBroker[def.id]) return this.byBroker[def.id];
    var c = new WebSocketClient(this, def.name || def.id);
    this.clients.push(c);
    this.byBroker[def.id] = c;
    return c;
  };
  WebSocketTransport.prototype.refresh = function () {
    var up = this.clients.filter(function (c) { return c.connected; }).length;
    if (this.clients.length && up === this.clients.length) this.setState('connected', up + ' of ' + this.clients.length + ' clients connected');
    else if (this.everConnected) this.setState('reconnecting', this.lastError || (up + ' of ' + this.clients.length + ' clients connected'));
    else this.setState('connecting', this.lastError);
    if (up === this.clients.length && this.clients.length) this.everConnected = true;
  };
  /** resolves true once every client is connected, false after `timeoutMs` */
  WebSocketTransport.prototype.whenConnected = function (timeoutMs) {
    var self = this;
    return new Promise(function (resolve) {
      var done = false;
      var finish = function (ok) { if (!done) { done = true; clearTimeout(timer); resolve(ok); } };
      var timer = setTimeout(function () { finish(false); }, timeoutMs);
      var check = function () { if (self.clients.length && self.clients.every(function (c) { return c.connected; })) finish(true); };
      self.onStatus(check);
      check();
    });
  };
  WebSocketTransport.prototype.close = function () { this.clients.forEach(function (c) { c.end(); }); this.clients = []; this.byBroker = {}; };

  function WebSocketClient(transport, label) {
    var self = this;
    this.transport = transport; this.label = label; this.connected = false; this.subs = []; this.handlers = [];
    this.mq = transport.mqtt.connect(transport.url, {
      clientId: 'ncc_' + label.replace(/[^a-z0-9]+/gi, '_').toLowerCase().slice(0, 24) + '_' + randomId(8),
      clean: true, keepalive: 30, connectTimeout: 8000, reconnectPeriod: 3000, protocolVersion: 4, resubscribe: false
    });
    this.mq.on('connect', function () {
      self.connected = true;
      self.subs.forEach(function (s) { self.mq.subscribe(s.topic, { qos: s.qos }); }); // (re)subscribe on every connection
      transport.lastError = '';
      transport.refresh();
    });
    this.mq.on('close', function () { self.connected = false; transport.refresh(); });
    this.mq.on('offline', function () { self.connected = false; transport.refresh(); });
    this.mq.on('error', function (err) { transport.lastError = err && err.message ? err.message : String(err); transport.refresh(); });
    this.mq.on('message', function (topic, payload, packet) {
      var text = typeof payload === 'string' ? payload : payload.toString('utf8');
      self.handlers.forEach(function (h) { h(topic, text, packet && packet.qos); });
    });
  }
  WebSocketClient.prototype.subscribe = function (topic, qos) {
    this.subs.push({ topic: topic, qos: qos || 0 });
    if (this.connected) this.mq.subscribe(topic, { qos: qos || 0 });
  };
  WebSocketClient.prototype.publish = function (topic, payload, opts) {
    var self = this; opts = opts || {};
    this.transport.traffic({ ts: Date.now(), from: this.label, topic: topic, payload: String(payload), qos: opts.qos || 0, retain: !!opts.retain });
    this.mq.publish(topic, String(payload), { qos: opts.qos || 0, retain: !!opts.retain }, function (err) {
      if (err) { self.transport.lastError = err.message || String(err); }
    });
  };
  WebSocketClient.prototype.onMessage = function (fn) { this.handlers.push(fn); };
  WebSocketClient.prototype.end = function () { this.connected = false; try { this.mq.end(true); } catch (e) { /* already closed */ } };

  return { LoopbackTransport: LoopbackTransport, WebSocketTransport: WebSocketTransport, topicMatches: topicMatches, randomId: randomId };
});
