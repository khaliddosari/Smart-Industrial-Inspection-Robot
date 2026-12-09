// Command feedback (Section 8.4): after every command the dashboard shows what the robot answered (ACCEPTED, or REJECTED by a
// safety rule, with the reason) and the robot state that resulted. While the robot has not answered yet the command is "pending".
function init(root, send) { void send; }

function render(root, view) {
  var cmd = view.command;
  var main = NCC.ref(root, 'main');
  var icon = NCC.ref(root, 'icon');
  var after = NCC.ref(root, 'afterRow');

  if (cmd.pending) {
    NCC.attr(main, 'data-tone', cmd.pending.timedOut ? 'WARNING' : 'RUN');
    NCC.text(icon, cmd.pending.timedOut ? '!' : '…');
    NCC.text(NCC.ref(root, 'line'), cmd.pending.command + ' — ' + (cmd.pending.timedOut ? 'NO ANSWER FROM THE ROBOT' : 'SENT, WAITING FOR THE ROBOT'));
    NCC.text(NCC.ref(root, 'reason'), cmd.pending.timedOut ? 'No state message has confirmed this command after ' + cmd.pending.ageSec + ' s. Check the telemetry link.' : 'Published on the control topic; the robot answers on the state topic.');
    NCC.show(after, false);
  } else if (cmd.last) {
    var ok = cmd.last.result === 'ACCEPTED';
    NCC.attr(main, 'data-tone', ok ? 'NORMAL' : 'CRITICAL');
    NCC.text(icon, ok ? '✓' : '✕');
    NCC.text(NCC.ref(root, 'line'), cmd.last.command + ' — ' + cmd.last.result + (ok ? '' : ' BY A SAFETY RULE'));
    NCC.text(NCC.ref(root, 'reason'), cmd.last.reason);
    NCC.text(NCC.ref(root, 'after'), cmd.last.state_after + (cmd.last.state_after !== view.robot.state ? '  (now: ' + view.robot.state + ')' : ''));
    NCC.show(after, true);
  } else {
    NCC.attr(main, 'data-tone', 'IDLE');
    NCC.text(icon, '·');
    NCC.text(NCC.ref(root, 'line'), 'No command sent yet');
    NCC.text(NCC.ref(root, 'reason'), 'Use GO, STOP, RETURN HOME or RESET. The robot checks every command against its safety rules and answers here.');
    NCC.show(after, false);
  }

  // earlier commands, newest first (the latest one is shown above)
  var log = NCC.ref(root, 'log');
  var rows = '';
  for (var i = 1; i < cmd.log.length && i < 4; i++) {
    var c = cmd.log[i];
    var good = c.result === 'ACCEPTED';
    rows += '<li data-tone="' + (good ? 'NORMAL' : 'CRITICAL') + '"><span class="ncc-mark">' + (good ? '✓' : '✕') + '</span><b>' + NCC.esc(c.command) + '</b><span class="ncc-why">' + NCC.esc(good ? 'accepted' : 'rejected') + ' · ' + NCC.esc(NCC.clock(c.ts)) + ' · ' + NCC.esc(c.state_after) + '</span></li>';
  }
  if (log.getAttribute('data-sig') !== rows) { log.innerHTML = rows; log.setAttribute('data-sig', rows); }
}
