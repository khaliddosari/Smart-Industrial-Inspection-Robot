// Panel "Robot overview" (Section 8.1): robot state, current station, battery, overall safety status, latest active alert.
function init(root, send) {
  void send;
}

function meterHtml(zones, value, min, max) {
  var html = '';
  for (var i = 0; i < zones.length; i++) {
    var z = zones[i];
    html += '<span class="ncc-meter-zone" data-tone="' + z.level + '" style="left:' + NCC.pct(z.from, min, max) + '%;width:' + (NCC.pct(z.to, min, max) - NCC.pct(z.from, min, max)) + '%"></span>';
  }
  if (value !== null && value !== undefined) {
    html += '<span class="ncc-meter-mark" style="left:' + NCC.pct(value, min, max) + '%"></span>';
  }
  return html;
}

function render(root, view) {
  var R = view.robot;
  var S = view.sensors;
  var safety = view.safety;
  var link = view.link;
  var active = view.alert.latestActive;

  // link + namespace chips
  NCC.attr(NCC.ref(root, 'link'), 'data-tone', link.status === 'OK' ? 'NORMAL' : (link.status === 'LOST' ? 'CRITICAL' : 'IDLE'));
  NCC.text(NCC.ref(root, 'linkText'), link.text);
  NCC.text(NCC.ref(root, 'topic'), view.meta.topicBase + '/…');

  // robot state
  var card = NCC.ref(root, 'stateCard');
  NCC.attr(card, 'data-tone', R.known ? NCC.stateTone(R.state) : 'IDLE');
  NCC.attr(card, 'title', R.statusText);
  NCC.attr(NCC.ref(root, 'stateDot'), 'class', 'ncc-dot' + (R.known && NCC.stateTone(R.state) === 'RUN' ? ' ncc-ping' : ''));
  NCC.text(NCC.ref(root, 'state'), R.known ? R.state : 'WAITING');
  NCC.text(NCC.ref(root, 'reason'), R.known ? R.reason : 'No state received yet');

  // station
  NCC.attr(NCC.ref(root, 'stationCard'), 'data-tone', R.known ? 'RUN' : 'IDLE');
  NCC.text(NCC.ref(root, 'station'), R.location || '–');
  NCC.text(NCC.ref(root, 'area'), R.location ? R.area + (R.heading && R.heading !== R.location ? '  →  heading to ' + R.heading : '') : '');

  // battery
  var b = S.battery;
  NCC.attr(NCC.ref(root, 'batteryCard'), 'data-tone', b.value === null ? 'IDLE' : b.level);
  NCC.text(NCC.ref(root, 'battery'), b.value === null ? '–' : b.value);
  NCC.ref(root, 'meter').innerHTML = meterHtml(b.zones, b.value, 0, 100);
  var note = b.status;
  if (b.value !== null) {
    if (b.charging) { note += '  ·  ⚡ charging'; }
    if (b.lock) { note += '  ·  GO locked until > 30%'; }
  } else { note = 'No data'; }
  NCC.text(NCC.ref(root, 'batteryNote'), note);

  // overall safety status
  NCC.attr(NCC.ref(root, 'safetyCard'), 'data-tone', safety.level);
  NCC.text(NCC.ref(root, 'safetyEmoji'), safety.emoji);
  NCC.text(NCC.ref(root, 'safety'), safety.label);
  NCC.text(NCC.ref(root, 'safetyText'), safety.reasons.length ? safety.text + ': ' + safety.reasons.slice(0, 2).join(', ') : safety.text);

  // latest active alert
  var strip = NCC.ref(root, 'alertStrip');
  if (active) {
    NCC.attr(strip, 'data-tone', active.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING');
    NCC.text(NCC.ref(root, 'alertEmoji'), NCC.EMOJI[active.severity]);
    NCC.text(NCC.ref(root, 'alertLine'), active.message);
    NCC.attr(NCC.ref(root, 'alertLine'), 'title', active.message);
  } else {
    NCC.attr(strip, 'data-tone', 'NORMAL');
    NCC.text(NCC.ref(root, 'alertEmoji'), NCC.EMOJI.NORMAL);
    NCC.text(NCC.ref(root, 'alertLine'), 'No active alerts');
  }
}
