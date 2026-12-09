// Controls (spec 8.4), result: what the robot answered to the last command and the state it ended up in.
function render(root, view) {
  var cmd = view.command;
  var main = NCC.ref(root, 'main');
  var after = NCC.ref(root, 'afterRow');

  if (cmd.pending) {
    NCC.attr(main, 'data-tone', cmd.pending.timedOut ? 'WARNING' : 'RUN');
    NCC.text(NCC.ref(root, 'line'), cmd.pending.command + (cmd.pending.timedOut ? ': no answer from the robot' : ' sent, waiting for the robot'));
    NCC.text(NCC.ref(root, 'reason'), cmd.pending.timedOut ? 'No state message confirmed it after ' + cmd.pending.ageSec + ' s. Check the telemetry link.' : 'The robot answers on the state topic.');
    NCC.show(after, false);
  } else if (cmd.last) {
    var ok = cmd.last.result === 'ACCEPTED';
    NCC.attr(main, 'data-tone', ok ? 'NORMAL' : 'CRITICAL');
    NCC.text(NCC.ref(root, 'line'), cmd.last.command + (ok ? ' accepted' : ' rejected by a safety rule'));
    NCC.text(NCC.ref(root, 'reason'), cmd.last.reason);
    NCC.text(NCC.ref(root, 'after'), cmd.last.state_after + (cmd.last.state_after !== view.robot.state ? ' (now ' + view.robot.state + ')' : ''));
    NCC.show(after, true);
  } else {
    NCC.attr(main, 'data-tone', 'IDLE');
    NCC.text(NCC.ref(root, 'line'), 'No command sent yet');
    NCC.text(NCC.ref(root, 'reason'), 'Press GO to start the route.');
    NCC.show(after, false);
  }
}
