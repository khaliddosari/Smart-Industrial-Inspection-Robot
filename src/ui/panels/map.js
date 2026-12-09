// Route (spec 8.3): the four stations A to D. The station the robot is at is filled, and a pointer rides along the line.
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
    d.innerHTML = '<div class="ncc-st-node">' + NCC.esc(s.id) + '</div><div class="ncc-st-name">' + NCC.esc(s.name) + '</div><div class="ncc-st-area">' + NCC.esc(s.area) + '</div>';
    host.appendChild(d);
    stationEls.push(d);
  }
  built = true;
}

function render(root, view) {
  var R = view.robot;
  if (!built || stationEls.length !== view.stations.length) { build(root, view.stations); }

  NCC.attr(NCC.ref(root, 'route'), 'data-tone', R.known ? NCC.stateTone(R.state) : 'IDLE');
  NCC.text(NCC.ref(root, 'statusText'), R.known ? R.statusText : 'Waiting for the robot');

  var route = R.route;
  var bot = NCC.ref(root, 'bot');
  if (!R.known || !route || !R.location) { NCC.show(bot, false); return; }
  NCC.show(bot, true);

  var frac = route.length > 0 ? Math.max(0, Math.min(1, route.position / route.length)) : 0;
  NCC.ref(root, 'fill').style.width = (frac * 100) + '%';
  bot.style.left = (frac * 100) + '%';

  for (var i = 0; i < stationEls.length; i++) {
    NCC.attr(stationEls[i], 'data-current', view.stations[i].name === R.location ? '1' : '0');
  }
}
