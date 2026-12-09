// Panel "Sensor monitoring" (Section 8.2): temperature, gas concentration, obstacle status and battery percentage as stat tiles.
// Each numeric tile = the value, a status pill (emoji + word), a threshold-zone meter and a 60-second sparkline with a hover
// read-out. One axis per tile (no dual axes); the zone bands in the sparkline show where WARNING / CRITICAL begin.
var SENSORS = [
  { key: 'temperature', digits: 1 },
  { key: 'gas', digits: 0 },
  { key: 'obstacle', flag: true },
  { key: 'battery', digits: 0 }
];
var SVGNS = 'http://www.w3.org/2000/svg';
var tiles = {};
var latestView = null;

function el(name, attrs) {
  var e = document.createElementNS(SVGNS, name);
  for (var k in attrs) { if (attrs.hasOwnProperty(k)) { e.setAttribute(k, attrs[k]); } }
  return e;
}

function init(root, send) {
  void send;
  window.addEventListener('resize', function () { if (latestView) { render(root, latestView); } });
  for (var i = 0; i < SENSORS.length; i++) {
    var s = SENSORS[i];
    var art = root.querySelector('[data-sensor="' + s.key + '"]');
    tiles[s.key] = { root: art, def: s, svg: null, tip: null, values: [], sensor: null };
    if (!s.flag) { buildSpark(tiles[s.key]); }
  }
}

// ---- sparkline ---------------------------------------------------------------------------------------------------------
function buildSpark(t) {
  var box = NCC.ref(t.root, 'spark');
  var svg = el('svg', { role: 'img', tabindex: '0', 'aria-label': 'trend, last 60 seconds' });
  t.zones = el('g', {});
  t.area = el('path', { fill: 'rgba(30,71,152,0.10)', stroke: 'none' });
  t.base = el('line', { stroke: 'rgba(78,100,134,0.28)', 'stroke-width': '1' });
  t.line = el('path', { fill: 'none', stroke: '#1e4798', 'stroke-width': '2', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
  t.dot = el('circle', { r: '4', fill: '#1e4798', stroke: '#ffffff', 'stroke-width': '2' });
  t.cross = el('line', { stroke: 'rgba(13,42,97,0.45)', 'stroke-width': '1', visibility: 'hidden' });
  t.hov = el('circle', { r: '4', fill: '#ffffff', stroke: '#1e4798', 'stroke-width': '2', visibility: 'hidden' });
  t.hit = el('rect', { x: '0', y: '0', width: '100%', height: '100%', fill: 'transparent' });
  svg.appendChild(t.zones); svg.appendChild(t.area); svg.appendChild(t.base); svg.appendChild(t.line);
  svg.appendChild(t.dot); svg.appendChild(t.cross); svg.appendChild(t.hov); svg.appendChild(t.hit);
  box.appendChild(svg);
  var tip = document.createElement('div');
  tip.className = 'ncc-tip';
  tip.setAttribute('hidden', '');
  box.appendChild(tip);
  t.svg = svg; t.tip = tip; t.box = box;

  function at(clientX) {
    var r = svg.getBoundingClientRect();
    var n = t.values.length;
    if (!n || r.width <= 0) { return null; }
    var frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
    var idx = Math.round(frac * (t.max - 1)) - (t.max - n);
    return Math.max(0, Math.min(n - 1, idx));
  }
  function showAt(idx) {
    if (idx === null || idx === undefined) { return; }
    var n = t.values.length;
    var x = t.xs[idx];
    var v = t.values[idx];
    t.cross.setAttribute('x1', x); t.cross.setAttribute('x2', x); t.cross.setAttribute('y1', 0); t.cross.setAttribute('y2', t.h);
    t.cross.setAttribute('visibility', 'visible');
    t.hov.setAttribute('cx', x); t.hov.setAttribute('cy', t.ys[idx]); t.hov.setAttribute('visibility', 'visible');
    var ago = n - 1 - idx;
    t.tip.textContent = NCC.num(v, t.def.digits) + (t.sensor.unit ? ' ' + t.sensor.unit : '') + '  ·  ' + (ago === 0 ? 'now' : ago + ' s ago');
    t.tip.style.left = Math.max(40, Math.min(t.w - 40, x)) + 'px';
    t.tip.style.top = '-4px';
    t.tip.removeAttribute('hidden');
  }
  function hide() { t.cross.setAttribute('visibility', 'hidden'); t.hov.setAttribute('visibility', 'hidden'); t.tip.setAttribute('hidden', ''); }
  svg.addEventListener('pointermove', function (e) { showAt(at(e.clientX)); });
  svg.addEventListener('pointerdown', function (e) { showAt(at(e.clientX)); });
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('blur', hide);
  svg.addEventListener('focus', function () { showAt(t.values.length - 1); });
  svg.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') { return; }
    t.kb = (t.kb === undefined ? t.values.length - 1 : t.kb) + (e.key === 'ArrowLeft' ? -1 : 1);
    t.kb = Math.max(0, Math.min(t.values.length - 1, t.kb));
    showAt(t.kb); e.preventDefault();
  });
}

function drawSpark(t, sensor, values) {
  var box = t.box;
  var w = Math.max(120, box.clientWidth || 240);
  var h = 46;
  var padT = 5; var padB = 5;
  var max = 60;
  t.w = w; t.h = h; t.max = max; t.sensor = sensor; t.values = values;
  t.svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  var lo = sensor.min; var hi = sensor.max;
  function y(v) { return padT + (1 - Math.max(0, Math.min(1, (v - lo) / (hi - lo)))) * (h - padT - padB); }
  // threshold bands
  var zones = '';
  for (var i = 0; i < sensor.zones.length; i++) {
    var z = sensor.zones[i];
    if (z.level === 'NORMAL') { continue; }
    var y1 = y(z.to); var y2 = y(z.from);
    zones += '<rect x="0" y="' + y1.toFixed(1) + '" width="' + w + '" height="' + Math.max(0, y2 - y1).toFixed(1) + '" fill="' + (z.level === 'WARNING' ? 'rgba(251,179,21,0.20)' : 'rgba(220,60,61,0.16)') + '"/>';
  }
  t.zones.innerHTML = zones;
  t.base.setAttribute('x1', 0); t.base.setAttribute('x2', w); t.base.setAttribute('y1', h - 0.5); t.base.setAttribute('y2', h - 0.5);
  var n = values.length;
  t.xs = []; t.ys = [];
  if (n === 0) { t.line.setAttribute('d', ''); t.area.setAttribute('d', ''); t.dot.setAttribute('visibility', 'hidden'); return; }
  var pts = [];
  for (var k = 0; k < n; k++) {
    var x = 4 + ((max - n + k) / (max - 1)) * (w - 8);
    var yy = y(values[k]);
    t.xs.push(x); t.ys.push(yy);
    pts.push((k === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + yy.toFixed(1));
  }
  t.line.setAttribute('d', pts.join(' '));
  t.area.setAttribute('d', pts.join(' ') + ' L' + t.xs[n - 1].toFixed(1) + ' ' + (h - 0.5) + ' L' + t.xs[0].toFixed(1) + ' ' + (h - 0.5) + ' Z');
  t.dot.setAttribute('cx', t.xs[n - 1]); t.dot.setAttribute('cy', t.ys[n - 1]); t.dot.setAttribute('visibility', 'visible');
  t.svg.setAttribute('aria-label', sensor.label + ' trend, last ' + n + ' seconds, now ' + NCC.num(values[n - 1], t.def.digits) + ' ' + sensor.unit);
}

// ---- meter + ticks -----------------------------------------------------------------------------------------------------
function meterHtml(sensor) {
  var html = '';
  for (var i = 0; i < sensor.zones.length; i++) {
    var z = sensor.zones[i];
    var a = NCC.pct(z.from, sensor.min, sensor.max); var b = NCC.pct(z.to, sensor.min, sensor.max);
    html += '<span class="ncc-meter-zone" data-tone="' + z.level + '" style="left:' + a + '%;width:' + (b - a) + '%"></span>';
  }
  if (sensor.value !== null) { html += '<span class="ncc-meter-mark" style="left:' + NCC.pct(sensor.value, sensor.min, sensor.max) + '%"></span>'; }
  return html;
}
function ticksHtml(sensor) {
  var marks = [sensor.min];
  for (var i = 0; i < sensor.zones.length; i++) { marks.push(sensor.zones[i].to); }
  var html = '';
  for (var j = 0; j < marks.length; j++) { html += '<span style="left:' + NCC.pct(marks[j], sensor.min, sensor.max) + '%">' + marks[j] + '</span>'; }
  return html;
}

function render(root, view) {
  latestView = view;
  NCC.text(NCC.ref(root, 'updated'), view.link.status === 'LOST' ? view.link.text : (view.ts ? 'updated ' + NCC.clock(view.ts) : 'no data yet'));
  for (var i = 0; i < SENSORS.length; i++) {
    var s = SENSORS[i];
    var t = tiles[s.key];
    var sensor = view.sensors[s.key];
    if (!t || !sensor) { continue; }
    var has = sensor.value !== null && sensor.value !== undefined;
    var tone = has ? sensor.level : 'IDLE';
    NCC.attr(t.root, 'data-tone', tone);
    NCC.attr(NCC.ref(t.root, 'pill'), 'data-tone', tone);
    NCC.text(NCC.ref(t.root, 'title'), sensor.label);
    NCC.text(NCC.ref(t.root, 'emoji'), has ? NCC.EMOJI[sensor.level] : '⚪');
    NCC.text(NCC.ref(t.root, 'status'), sensor.status);
    NCC.text(NCC.ref(t.root, 'rule'), sensor.rule);
    if (s.flag) {
      NCC.text(NCC.ref(t.root, 'value'), has ? (sensor.value ? 'OBSTACLE DETECTED' : 'PATH CLEAR') : '–');
      NCC.text(NCC.ref(t.root, 'note'), has && sensor.value ? 'Robot halts until the path is clear and the operator sends GO' : 'Robot proceeds along the route');
      var icon = NCC.ref(t.root, 'flagIcon');
      if (icon) { NCC.attr(icon, 'd', has && sensor.value ? 'M16 4 29 27H3L16 4zM16 12v7M16 23v.5' : 'M4 26h24M7 26V14l9-8 9 8v12'); }
      NCC.attr(t.root.querySelector('.ncc-flag-icon'), 'style', 'color:' + (has && sensor.value ? '#9a1a1c' : '#0f4a96'));
      continue;
    }
    NCC.text(NCC.ref(t.root, 'value'), has ? NCC.num(sensor.value, s.digits) : '–');
    NCC.text(NCC.ref(t.root, 'unit'), sensor.unit);
    NCC.ref(t.root, 'meter').innerHTML = meterHtml(sensor);
    NCC.ref(t.root, 'ticks').innerHTML = ticksHtml(sensor);
    drawSpark(t, sensor, view.history[s.key] || []);
  }
}
