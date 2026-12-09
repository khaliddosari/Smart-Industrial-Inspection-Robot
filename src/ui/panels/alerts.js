// Panel "Alert panel" (Section 8.5): the most recent alert with its type, severity, station/location and the relevant sensor
// reading, in the documented one-line format, plus a short history. Example of the line:
//   CRITICAL - Hazardous gas detected - Station C - Gas Level: 76 - Robot: EMERGENCY HALT
function init(root, send) { void send; }

var TYPE_NAME = { GAS: 'Gas', TEMPERATURE: 'Temperature', OBSTACLE: 'Obstacle', BATTERY: 'Battery', COMMUNICATION: 'Communication link', GENERAL: 'General' };

function toneOf(a) { return a.severity === 'CRITICAL' ? 'CRITICAL' : (a.severity === 'WARNING' ? 'WARNING' : 'NORMAL'); }

function render(root, view) {
  var al = view.alert;
  var a = al.latest;

  // header chip: how many alerts are active right now
  var chip = NCC.ref(root, 'count');
  if (al.activeCount > 0 && al.latestActive) {
    NCC.attr(chip, 'data-tone', toneOf(al.latestActive));
    NCC.text(NCC.ref(root, 'countText'), al.activeCount + ' active alert' + (al.activeCount > 1 ? 's' : ''));
  } else {
    NCC.attr(chip, 'data-tone', 'NORMAL');
    NCC.text(NCC.ref(root, 'countText'), 'No active alerts');
  }

  var main = NCC.ref(root, 'main');
  if (!a) {
    NCC.attr(main, 'data-tone', 'NORMAL');
    NCC.text(NCC.ref(root, 'emoji'), NCC.EMOJI.NORMAL);
    NCC.text(NCC.ref(root, 'title'), 'No alerts yet. All systems normal.');
    NCC.text(NCC.ref(root, 'time'), '');
    NCC.text(NCC.ref(root, 'fType'), '\u2013'); NCC.text(NCC.ref(root, 'fSeverity'), '\u2013'); NCC.text(NCC.ref(root, 'fStation'), '\u2013'); NCC.text(NCC.ref(root, 'fReading'), '\u2013'); NCC.text(NCC.ref(root, 'fState'), '\u2013');
    NCC.text(NCC.ref(root, 'msg'), 'When something happens it appears here as one line: SEVERITY \u2014 what \u2014 station \u2014 sensor reading \u2014 robot state.');
    NCC.attr(NCC.ref(root, 'msg'), 'class', 'ncc-al-msg ncc-al-placeholder');
  } else {
    var tone = toneOf(a);
    NCC.attr(main, 'data-tone', tone);
    NCC.text(NCC.ref(root, 'emoji'), NCC.EMOJI[a.severity] || NCC.EMOJI.NORMAL);
    NCC.text(NCC.ref(root, 'title'), a.title || a.message);
    NCC.text(NCC.ref(root, 'time'), NCC.clock(a.ts));
    NCC.text(NCC.ref(root, 'fType'), TYPE_NAME[a.type] || a.type);
    NCC.text(NCC.ref(root, 'fSeverity'), a.severity === 'INFO' ? 'RESOLVED' : a.severity);
    NCC.text(NCC.ref(root, 'fStation'), (a.station || '–') + (a.area ? ' · ' + a.area : ''));
    NCC.text(NCC.ref(root, 'fReading'), a.reading || '–');
    NCC.text(NCC.ref(root, 'fState'), a.robot_state || '–');
    var msg = NCC.ref(root, 'msg');
    NCC.text(msg, a.message);
    NCC.attr(msg, 'title', a.message);
    NCC.attr(msg, 'class', 'ncc-al-msg');
  }

  var rows = '';
  for (var i = 0; i < al.recent.length; i++) {
    var r = al.recent[i];
    rows += '<li data-tone="' + toneOf(r) + '"><time>' + NCC.esc(NCC.clock(r.ts)) + '</time><span>' + (NCC.EMOJI[r.severity] || '') + '</span><span class="ncc-al-row">' + NCC.esc(r.message) + '</span></li>';
  }
  var list = NCC.ref(root, 'list');
  if (list.getAttribute('data-sig') !== rows) { list.innerHTML = rows || '<li class="ncc-empty" style="display:block;border:0">Nothing to report.</li>'; list.setAttribute('data-sig', rows); }
}
