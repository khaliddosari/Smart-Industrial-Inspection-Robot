// Header of the Operator Control Panel: always shows the robot's current status text, e.g. "HALTED — OBSTACLE DETECTED".
function init(root, send) { void send; }

function render(root, view) {
  var R = view.robot;
  var tone = R.known ? NCC.stateTone(R.state) : 'IDLE';
  NCC.attr(NCC.ref(root, 'pill'), 'data-tone', tone);
  NCC.attr(NCC.ref(root, 'dot'), 'class', 'ncc-dot' + (tone === 'RUN' ? ' ncc-ping' : ''));
  NCC.text(NCC.ref(root, 'statusText'), R.known ? R.statusText : 'WAITING FOR THE ROBOT');
}
