// Panel "Robot location" (Section 8.3): the four-station route A -> B -> C -> D. The station the robot is at is highlighted,
// a robot icon rides along the track (its position follows the telemetry, and it is tagged with the robot state),
// inspected stations carry a check mark, and the station being approached has a ring.
var built = false;
var stationEls = [];

function build(root, stations) {
  var host = NCC.ref(root, 'stations');
  host.innerHTML = '';
  stationEls = [];
  for (var i = 0; i < stations.length; i++) {
    var s = stations[i];
    var d = document.createElement('div');
    d.className = 'ncc-station';
    d.style.left = (i / (stations.length - 1) * 100) + '%';
    d.innerHTML = '<div class="ncc-st-node">' + NCC.esc(s.id) + '</div><div class="ncc-st-name">' + NCC.esc(s.name) + '</div><div class="ncc-st-area">' + NCC.esc(s.area) + '</div><div class="ncc-st-here"></div>';
    host.appendChild(d);
    stationEls.push(d);
  }
  built = true;
}

function init(root, send) { void send; }

function render(root, view) {
  var R = view.robot;
  if (!built || stationEls.length !== view.stations.length) { build(root, view.stations); }

  var tone = R.known ? NCC.stateTone(R.state) : 'IDLE';
  NCC.attr(NCC.ref(root, 'route'), 'data-tone', tone);
  NCC.attr(NCC.ref(root, 'status'), 'data-tone', tone);
  NCC.attr(NCC.ref(root, 'dot'), 'class', 'ncc-dot' + (tone === 'RUN' ? ' ncc-ping' : ''));
  NCC.text(NCC.ref(root, 'statusText'), R.known ? R.statusText : 'Waiting for the robot');

  var route = R.route;
  var bot = NCC.ref(root, 'bot');
  if (!R.known || !route || !R.location) { NCC.show(bot, false); return; }
  NCC.show(bot, true);

  var frac = route.length > 0 ? Math.max(0, Math.min(1, route.position / route.length)) : 0;
  NCC.ref(root, 'fill').style.width = (frac * 100) + '%';
  bot.style.left = (frac * 100) + '%';
  NCC.text(NCC.ref(root, 'botTag'), R.state);

  var visitedNames = [];
  for (var i = 0; i < stationEls.length; i++) {
    var st = view.stations[i];
    var here = st.name === R.location;
    var visited = route.visited.indexOf(i) !== -1;
    var target = R.heading === st.name && !here;
    var d = stationEls[i];
    NCC.attr(d, 'data-current', here ? '1' : '0');
    NCC.attr(d, 'data-visited', visited ? '1' : '0');
    NCC.attr(d, 'data-target', target ? '1' : '0');
    NCC.text(d.querySelector('.ncc-st-here'), here ? 'Robot here' : (target ? 'Heading here' : ''));
    if (visited) { visitedNames.push(st.id); }
  }
  NCC.text(NCC.ref(root, 'heading'), R.heading || '–');
  NCC.text(NCC.ref(root, 'visited'), visitedNames.length ? visitedNames.join(' · ') : 'none yet');
  NCC.text(NCC.ref(root, 'missions'), R.missions);
}
