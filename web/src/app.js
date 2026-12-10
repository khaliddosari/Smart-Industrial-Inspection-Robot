/*
 * Browser edition: builds the dashboard from the flow's own dashboard nodes, starts the flow runtime and connects it to MQTT.
 *
 *   ?broker=public                  (default) the public broker over wss://, with the in-page broker as a fallback
 *   ?broker=loopback                the in-page broker only (no network)
 *   ?broker=wss://host:port/path    any other MQTT over WebSocket broker
 *   ?ns=abc12                       use this topic suffix instead of a random one
 *   ?speed=4                        run the simulation clock 4 times faster (testing)
 */
(function () {
  'use strict';

  var DATA = window.NCC_DATA;
  var Engine = window.NccEngine.Engine;
  var Tr = window.NccTransports;
  var params = new URLSearchParams(location.search);

  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, cls, attrs) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clock(ts) { var d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var t = el('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select();
      try { document.execCommand('copy') ? resolve() : reject(new Error('copy failed')); } catch (e) { reject(e); } finally { t.remove(); }
    });
  }

  // this visit's topic suffix: the public broker is shared, so every visit gets its own namespace, industrial/robot01_<suffix>/...
  function pickSuffix() {
    var q = (params.get('ns') || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
    if (q) return q;
    try { var s = sessionStorage.getItem('ncc.suffix'); if (s) return s; } catch (e) { /* storage blocked */ }
    var r = 'w' + Tr.randomId(5);
    try { sessionStorage.setItem('ncc.suffix', r); } catch (e) { /* storage blocked */ }
    return r;
  }
  var suffix = pickSuffix();
  // the flow was built with a placeholder suffix, and every visit swaps in its own
  var nodes = JSON.parse(JSON.stringify(DATA.flow).split(DATA.meta.placeholderSuffix).join(suffix));
  var topicBase = 'industrial/robot01_' + suffix;

  var engine = null;
  var transport = null;
  var panels = {}; // node id -> { root, api }

  // dashboard panels: the same HTML, CSS and JavaScript as in the Node-RED dashboard
  function compilePanel(panel) {
    // eslint-disable-next-line no-new-func
    return new Function('var init, render;\n' + DATA.runtime + '\n' + panel.script + '\nreturn { init: typeof init === "function" ? init : null, render: typeof render === "function" ? render : null };')();
  }

  function mountPanel(def, cell) {
    var panel = DATA.panels[def.panel];
    var root = el('div', 'ncc-root ncc-' + panel.key);
    root.innerHTML = panel.markup;
    cell.appendChild(root);
    var api = compilePanel(panel);
    panels[def.id] = { root: root, api: api };
    if (api.init) api.init(root, function (payload) { engine.panelSend(def.id, payload); });
  }

  function mountButton(def, cell) {
    var b = el('button', 'wbtn ' + (def.className || ''), { type: 'button', title: def.tooltip || '' });
    b.textContent = def.label;
    b.style.background = def.buttonColor || '#1b64be';
    b.style.color = def.textColor || '#fff';
    b.addEventListener('click', function () { engine.pressButton(def.id); });
    cell.appendChild(b);
  }

  var main = $('#app');
  var mqttView = $('#view-mqtt');
  var views = [];
  // a wide screen shows the Simulation Lab and the control center side by side in one tab; a narrower one keeps a tab for each
  var wide = window.matchMedia('(min-width: 1200px)');
  var split = el('div', 'split');

  function buildGroup(g) {
    var gEl = el('section', 'group ncc-group-' + g.key, { 'data-width': g.width, 'data-key': g.key, 'aria-label': g.name });
    var inner = el('div', 'group-grid'); inner.style.setProperty('--cols', g.width);
    nodes.filter(function (n) { return n.group === g.id && (n.type === 'ui-template' || n.type === 'ui-button'); })
      .sort(function (a, b) { return a.order - b.order; })
      .forEach(function (w) {
        var cell = el('div', 'widget'); cell.style.setProperty('--span', w.width);
        if (w.type === 'ui-template') { cell.classList.add('widget-panel'); mountPanel(w, cell); }
        else { cell.classList.add('widget-btn'); (w.className || '').split(/\s+/).filter(Boolean).forEach(function (c) { cell.classList.add(c); }); mountButton(w, cell); }
        inner.appendChild(cell);
      });
    gEl.appendChild(inner);
    return gEl;
  }

  function buildViews() {
    var ui = DATA.ui;
    $('#app-title').textContent = ui.title;
    main.insertBefore(split, mqttView);
    ui.pages.slice().sort(function (a, b) { return a.order - b.order; }).forEach(function (page, i) {
      var view = el('section', 'view', { id: 'view-' + i, 'aria-label': page.name });
      var grid = el('div', 'grid');
      var halves = null; // consecutive half-width groups are stacked in two columns (like the Node-RED dashboard), not aligned in rows
      var flush = function () { if (halves) { grid.appendChild(halves.wrap); halves = null; } };
      ui.groups.filter(function (g) { return g.page === page.id; }).sort(function (a, b) { return a.order - b.order; }).forEach(function (g, idx) {
        var gEl = buildGroup(g);
        gEl.style.order = String(idx + 1); // on a narrow screen the columns dissolve and the groups follow this order
        if (g.width >= 12) { flush(); grid.appendChild(gEl); return; }
        if (!halves) {
          halves = { wrap: el('div', 'halves'), cols: [el('div', 'col'), el('div', 'col')], n: 0 };
          halves.wrap.style.order = gEl.style.order;
          halves.cols.forEach(function (c) { halves.wrap.appendChild(c); });
        }
        halves.cols[halves.n % 2].appendChild(gEl);
        halves.n += 1;
      });
      flush();
      view.appendChild(grid);
      var cc = page.path === '/control-center';
      var lab = page.path === '/simulation-lab';
      if (lab) split.insertBefore(view, split.firstChild); // the left column
      else if (cc) split.appendChild(view);
      else main.insertBefore(view, mqttView);
      views.push({ el: view, label: cc ? 'Control Center' : (lab ? 'Simulation Lab' : page.name), cc: cc, lab: lab });
    });
    views.push({ el: mqttView, label: 'MQTT' });
    var tabs = $('#tabs');
    views.forEach(function (v, i) { var a = el('a', v.lab ? 'tab-lab' : '', { href: '#!/' + i }); a.textContent = v.label; tabs.appendChild(a); });
  }

  function route() {
    var m = /^#!\/(\d+)$/.exec(location.hash);
    var idx = m && Number(m[1]) < views.length ? Number(m[1]) : 0;
    var both = wide.matches && (views[idx].cc || views[idx].lab); // a link to the Simulation Lab opens the shared tab too
    document.body.classList.toggle('wide', wide.matches);
    views.forEach(function (v, i) { v.el.hidden = !(i === idx || (both && (v.cc || v.lab))); });
    var tab = both ? views.findIndex(function (v) { return v.cc; }) : idx;
    Array.prototype.forEach.call($('#tabs').children, function (a, i) { if (i === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }

  // warning card in the top bar, in place of pop-ups: the most serious active alert, or "No warnings" in green.
  // It reads the same view model as the panels, so it clears when the alert is resolved.
  var warnShown = '';
  function showWarnings(alert) {
    var a = alert.latestActive;
    var more = a ? alert.activeCount - 1 : 0;
    var text = a ? (a.title || a.message) + (a.station ? ' at ' + a.station : '') : '';
    var key = [a ? a.severity : '', text, more, a ? a.message : ''].join('\n');
    if (key === warnShown) return; // every panel gets the same view, the card only changes when the alerts do
    warnShown = key;
    var card = $('#warn');
    card.setAttribute('data-tone', a ? a.severity : 'NORMAL');
    card.title = a ? a.message + (more > 0 ? '\n' + more + ' more active' : '') : ''; // textContent and title: alert text may come from any MQTT client
    $('#warn-label').textContent = a ? (a.severity === 'CRITICAL' ? 'Critical' : 'Warning') : 'No warnings';
    $('#warn-text').textContent = text;
    $('#warn-more').textContent = more > 0 ? '+' + more : '';
  }

  // connection status, banner and the connection facts on the MQTT page
  var conn = $('#conn');
  function showConn(state, text, title) { conn.setAttribute('data-state', state); $('#conn-text').textContent = text; conn.title = title || ''; }
  function brokerHost(url) { try { return new URL(url).host; } catch (e) { return url; } }

  function onTransportStatus(s) {
    if (s.mode === 'loopback') { showConn('loopback', 'In-page broker', 'The robot and the control center talk through a broker inside this page, with the same topics and messages as a network broker.'); return; }
    var host = brokerHost(s.label);
    if (s.state === 'connected') showConn('connected', 'Connected to ' + host, 'Both MQTT clients are connected to ' + s.label);
    else if (s.state === 'reconnecting') showConn('reconnecting', 'Reconnecting to ' + host, s.detail || 'The connection to the broker was lost. The control center reports the telemetry link as lost until it returns.');
    else showConn('connecting', 'Connecting to ' + host, s.detail || '');
  }

  var BRIDGE = { telemetry: 'robot to control center', state: 'robot to control center', alerts: 'control center to everyone', control: 'control center to robot' };
  function renderFacts() {
    var facts = $('#facts'); facts.textContent = '';
    var add = function (k, v) { var dt = el('dt'); dt.textContent = k; var dd = el('dd'); if (typeof v === 'string') dd.textContent = v; else dd.appendChild(v); facts.appendChild(dt); facts.appendChild(dd); };
    var code = function (t) { var c = el('code'); c.textContent = t; return c; };
    var isPublic = transport.mode === 'public';
    add('Broker', isPublic ? transport.url : 'in-page broker, no network broker in this visit');
    add('Topic base', code(topicBase + '/'));
    nodes.filter(function (n) { return n.type === 'mqtt out'; }).forEach(function (n) {
      var kind = n.topic.split('/').pop();
      add(kind, 'QoS ' + n.qos + ', ' + (BRIDGE[kind] || ''));
    });
    var tryBox = $('#try'); tryBox.textContent = '';
    if (isPublic) {
      var cmds = ['mosquitto_sub -h broker.emqx.io -t "' + topicBase + '/#" -v', 'mosquitto_pub -h broker.emqx.io -t "' + topicBase + '/control" -m GO'];
      var note = el('small'); note.textContent = 'Any MQTT client can watch these topics, and a command published to the control topic is obeyed by the robot in this page.';
      tryBox.appendChild(note);
      cmds.forEach(function (c) {
        var row = el('div', 'cmd'); var cc = el('code'); cc.textContent = c;
        var b = el('button', 'sbtn', { type: 'button' }); b.textContent = 'Copy';
        b.addEventListener('click', function () { copyText(c).then(function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1500); }); });
        row.appendChild(cc); row.appendChild(b); tryBox.appendChild(row);
      });
    } else {
      var n2 = el('small'); n2.textContent = 'This visit does not use the public broker, so outside MQTT clients cannot join. ';
      var a = el('a', '', { href: '?broker=public' }); a.textContent = 'Try the public broker'; n2.appendChild(a);
      tryBox.appendChild(n2);
    }
  }

  // MQTT traffic table
  var traffic = { rows: [], seq: 0, paused: false, open: {}, kinds: { telemetry: true, state: true, alerts: true, control: true, other: true }, pending: false };
  function kindOf(topic) { var k = topic.split('/').pop(); return traffic.kinds.hasOwnProperty(k) ? k : 'other'; }
  function who(label) { return /robot/i.test(label) ? 'robot' : (/control/i.test(label) ? 'control center' : label); }
  function onTraffic(e) {
    if (traffic.paused) return;
    e.seq = ++traffic.seq;
    traffic.rows.push(e);
    if (traffic.rows.length > 150) traffic.rows.shift();
    if (!traffic.pending) { traffic.pending = true; setTimeout(renderTraffic, 250); }
  }
  function renderTraffic() {
    traffic.pending = false;
    var body = $('#traffic tbody'); var frag = document.createDocumentFragment();
    for (var i = traffic.rows.length - 1; i >= 0; i--) {
      var r = traffic.rows[i]; var kind = kindOf(r.topic);
      if (!traffic.kinds[kind]) continue;
      var tr = el('tr', traffic.open[r.seq] ? 'open' : '', { 'data-kind': kind, 'data-seq': r.seq });
      [clock(r.ts), who(r.from), r.topic.replace(topicBase, '...'), String(r.qos), r.payload].forEach(function (t, c) {
        var td = el('td', c === 3 ? 'num' : ''); td.textContent = t; tr.appendChild(td);
      });
      frag.appendChild(tr);
    }
    body.textContent = ''; body.appendChild(frag);
  }
  function wireTrafficControls() {
    $('#traffic tbody').addEventListener('click', function (e) {
      var tr = e.target.closest('tr'); if (!tr) return;
      var seq = tr.getAttribute('data-seq'); traffic.open[seq] = !traffic.open[seq]; tr.classList.toggle('open', !!traffic.open[seq]);
    });
    Array.prototype.forEach.call(document.querySelectorAll('#traffic-controls input[data-kind]'), function (c) {
      c.addEventListener('change', function () { traffic.kinds[c.getAttribute('data-kind')] = c.checked; renderTraffic(); });
    });
    $('#traffic-pause').addEventListener('click', function () { traffic.paused = !traffic.paused; this.textContent = traffic.paused ? 'Resume' : 'Pause'; });
    $('#traffic-clear').addEventListener('click', function () { traffic.rows = []; traffic.open = {}; renderTraffic(); });
  }

  // start
  function banner(html) { var b = $('#banner'); b.innerHTML = html; b.hidden = false; }

  async function chooseTransport() {
    var mode = params.get('broker') || 'public';
    if (mode === 'loopback') return new Tr.LoopbackTransport();
    var url = mode === 'public' ? DATA.meta.publicBroker : mode;
    if (!/^wss?:\/\//.test(url) || !window.mqtt) { banner('The MQTT library could not be started, so this visit uses the in-page broker.'); return new Tr.LoopbackTransport(); }
    var t = new Tr.WebSocketTransport({ mqtt: window.mqtt, url: url });
    t.onStatus(onTransportStatus);
    onTransportStatus({ mode: 'public', state: 'connecting', label: url, detail: '' });
    nodes.filter(function (n) { return n.type === 'mqtt-broker'; }).forEach(function (n) { t.create(n); }); // connect now; the flow starts once both clients are up
    var ok = await t.whenConnected(7000);
    if (ok) return t;
    var why = t.lastError ? ' (' + t.lastError + ')' : '';
    t.close();
    banner('Could not reach <b>' + brokerHost(url).replace(/[<>&]/g, '') + '</b> from this network' + why.replace(/[<>&]/g, '') + ', so the robot and the control center talk through the <b>in-page broker</b> instead. Outside MQTT clients cannot join. <a href="?broker=public">Try the public broker again</a>.');
    return new Tr.LoopbackTransport();
  }

  async function boot() {
    buildViews();
    wireTrafficControls();
    route();
    window.addEventListener('hashchange', route);
    wide.addEventListener('change', route);

    transport = await chooseTransport();
    transport.onStatus(onTransportStatus);
    onTransportStatus({ mode: transport.mode, state: transport.state, label: transport.label || transport.url, detail: '' });
    transport.onTraffic(onTraffic);

    var speed = Math.max(1, Math.min(20, Number(params.get('speed')) || 1));
    engine = new Engine({
      nodes: nodes, transport: transport, tickScale: speed,
      ui: {
        panel: function (id, msg) {
          var p = panels[id];
          if (!p || !p.api.render || !msg || !msg.payload) return;
          if (msg.payload.alert) showWarnings(msg.payload.alert);
          try { p.api.render(p.root, msg.payload); } catch (e) { console.error('panel render failed', e); }
        }
      },
      hooks: { onError: function (node, e) { console.error('flow node "' + node.name + '" failed:', e); } }
    });
    renderFacts();
    engine.start();
    window.addEventListener('pagehide', function () { engine.stop(); });
    window.__ncc = { engine: engine, transport: transport, suffix: suffix, topicBase: topicBase, traffic: traffic, version: DATA.meta };
    document.documentElement.setAttribute('data-ncc', 'running');
  }

  boot().catch(function (e) {
    console.error(e);
    banner('The simulation could not start: ' + String(e && e.message ? e.message : e).replace(/[<>&]/g, ''));
  });
})();
