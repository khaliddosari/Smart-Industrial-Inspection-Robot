// Alerts (spec 8.5): the most recent alert with its type, severity, station and sensor reading, and a short history.
var TYPE_NAME = { GAS: 'Gas', TEMPERATURE: 'Temperature', OBSTACLE: 'Obstacle', BATTERY: 'Battery', COMMUNICATION: 'Communication', GENERAL: 'General' };
var SHOWN = 3;

function toneOf(a) { return a.severity === 'CRITICAL' ? 'CRITICAL' : (a.severity === 'WARNING' ? 'WARNING' : 'NORMAL'); }
function severityName(a) { return a.severity === 'INFO' ? 'Resolved' : NCC.sentence(a.severity); }

function render(root, view) {
  var al = view.alert;
  var a = al.latest;

  NCC.attr(NCC.ref(root, 'count'), 'data-tone', al.latestActive ? toneOf(al.latestActive) : 'NORMAL');
  NCC.text(NCC.ref(root, 'countText'), al.activeCount > 0 ? al.activeCount + ' active' : 'No active alerts');

  var main = NCC.ref(root, 'main');
  if (!a) {
    NCC.attr(main, 'data-tone', 'NORMAL');
    NCC.text(NCC.ref(root, 'title'), 'No alerts yet');
    NCC.text(NCC.ref(root, 'time'), '');
  } else {
    NCC.attr(main, 'data-tone', toneOf(a));
    NCC.text(NCC.ref(root, 'title'), a.title || a.message);
    NCC.text(NCC.ref(root, 'time'), NCC.clock(a.ts));
    NCC.text(NCC.ref(root, 'fType'), TYPE_NAME[a.type] || a.type);
    NCC.text(NCC.ref(root, 'fSeverity'), severityName(a));
    NCC.text(NCC.ref(root, 'fStation'), a.station || 'n/a');
    NCC.text(NCC.ref(root, 'fReading'), a.reading || 'n/a');
    NCC.text(NCC.ref(root, 'fState'), a.robot_state || 'n/a');
  }

  var rows = '';
  for (var i = 0; i < al.recent.length && i < SHOWN; i++) {
    var r = al.recent[i];
    rows += '<li data-tone="' + toneOf(r) + '"><time>' + NCC.esc(NCC.clock(r.ts)) + '</time><i class="ncc-dot"></i><span class="ncc-al-row">' + NCC.esc(r.title || r.message) + ' <span>' + NCC.esc(r.station) + '</span></span></li>';
  }
  var list = NCC.ref(root, 'list');
  if (list.getAttribute('data-sig') !== rows) { list.innerHTML = rows || '<li class="ncc-al-empty">Nothing to report</li>'; list.setAttribute('data-sig', rows); }
}
