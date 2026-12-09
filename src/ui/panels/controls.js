// Controls (spec 8.4), heading: the robot's current state next to the four buttons.
function render(root, view) {
  var R = view.robot;
  NCC.attr(NCC.ref(root, 'state'), 'data-tone', R.known ? NCC.stateTone(R.state) : 'IDLE');
  NCC.text(NCC.ref(root, 'stateText'), R.known ? R.state : 'Waiting for the robot');
}
