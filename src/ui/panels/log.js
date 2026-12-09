// Panel "Telemetry log": the table-view twin of the sensor sparklines. Values at WARNING / CRITICAL level are tinted and also
// carry a marker, so colour is never the only cue.
function init(root, send) { void send; }

function cell(value, level, digits) {
  var txt = value === null || value === undefined ? '–' : NCC.num(value, digits);
  var cls = level === 'WARNING' || level === 'CRITICAL' ? ' class="num lv-' + level + '"' : ' class="num"';
  var mark = level === 'CRITICAL' ? ' ▲' : (level === 'WARNING' ? ' ▴' : '');
  return '<td' + cls + '>' + NCC.esc(txt) + mark + '</td>';
}

function render(root, view) {
  var log = view.telemetryLog;
  var rows = '';
  for (var i = 0; i < log.length; i++) {
    var r = log[i];
    var lv = r.levels || {};
    rows += '<tr><td>' + NCC.esc(NCC.clock(r.ts)) + '</td><td>' + NCC.esc(r.location) + '</td><td>' + NCC.esc(r.state) + '</td>' +
      cell(r.temperature, lv.temperature, 1) + cell(r.gas, lv.gas, 0) + cell(r.battery, lv.battery, 0) +
      '<td' + (lv.obstacle === 'WARNING' ? ' class="lv-WARNING"' : '') + '>' + (r.obstacle === undefined ? '–' : (r.obstacle ? 'DETECTED ▴' : 'clear')) + '</td></tr>';
  }
  // always exactly 8 rows, so the table never changes height (the dashboard measures the panel only once)
  var blank = '<tr><td>–</td><td>–</td><td>–</td><td class="num">–</td><td class="num">–</td><td class="num">–</td><td>–</td></tr>';
  for (var j = log.length; j < 8; j++) { rows += blank; }
  var body = NCC.ref(root, 'rows');
  if (body.getAttribute('data-sig') !== rows) { body.innerHTML = rows; body.setAttribute('data-sig', rows); }
}
