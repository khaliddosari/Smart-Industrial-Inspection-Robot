// Overview (spec 8.1): robot state, current station, battery, safety status and the latest active alert.
function render(root, view) {
  var R = view.robot;
  var b = view.sensors.battery;
  var link = view.link;
  var active = view.alert.latestActive;

  NCC.attr(NCC.ref(root, 'link'), 'data-tone', link.status === 'OK' ? 'NORMAL' : (link.status === 'LOST' ? 'CRITICAL' : 'IDLE'));
  NCC.text(NCC.ref(root, 'linkText'), link.text);

  NCC.attr(NCC.ref(root, 'stateBox'), 'data-tone', R.known ? NCC.stateTone(R.state) : 'IDLE');
  NCC.text(NCC.ref(root, 'state'), R.known ? R.state : 'WAITING');
  NCC.text(NCC.ref(root, 'reason'), R.known ? NCC.sentence(R.reason) : 'No state received yet');

  NCC.text(NCC.ref(root, 'station'), R.location || 'n/a');
  NCC.text(NCC.ref(root, 'area'), R.location ? R.area : '');

  NCC.attr(NCC.ref(root, 'batteryBox'), 'data-tone', b.value === null ? 'IDLE' : b.level);
  NCC.text(NCC.ref(root, 'battery'), b.value === null ? 'n/a' : b.value);
  var note = [];
  if (b.value === null) { note.push('No data'); }
  else {
    note.push(b.charging ? 'Charging' : NCC.sentence(b.status));
    if (b.lock) { note.push('GO locked until above 30%'); }
  }
  NCC.text(NCC.ref(root, 'batteryNote'), note.join(', '));

  var safety = view.safety;
  NCC.attr(NCC.ref(root, 'safetyBox'), 'data-tone', safety.level);
  NCC.text(NCC.ref(root, 'safety'), NCC.sentence(safety.label));
  NCC.text(NCC.ref(root, 'safetyText'), safety.reasons.length ? safety.reasons.slice(0, 2).join(', ') : safety.text);

  var line = NCC.ref(root, 'alertLine');
  NCC.attr(NCC.ref(root, 'alertBox'), 'data-tone', active ? active.severity : 'NORMAL');
  NCC.text(line, active ? active.message : 'No active alerts');
  NCC.attr(line, 'title', active ? active.message : '');
}
