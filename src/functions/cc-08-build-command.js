// BUILD OPERATOR COMMAND  (dashboard buttons -> MQTT  .../control)
// Each dashboard button sends its command word as the payload (GO, STOP, HOME or RESET). This node validates it, remembers it
// as "pending" so the Operator Control Panel can show "sent, waiting for the robot", and publishes the plain-text command.
// The robot decides whether to obey: its answer (ACCEPTED or REJECTED + reason) comes back in the next state message.
//   output 1 -> MQTT OUT  .../control        output 2 -> Compose Dashboard View
const cfg = global.get('cfg');
const cc = flow.get('cc');
if (!cfg || !cc) { return null; }

const cmd = String(msg.payload === undefined ? '' : msg.payload).trim().toUpperCase();
if (['GO', 'STOP', 'HOME', 'RESET'].indexOf(cmd) === -1) {
    node.warn('Ignored unknown dashboard command: ' + cmd);
    return null;
}

cc.cmd.pending = { command: cmd, ts: Date.now() };
flow.set('cc', cc);
node.status({ fill: 'blue', shape: 'dot', text: 'sent ' + cmd });
return [
    { topic: cfg.topics.control, payload: cmd, qos: 1, retain: false },
    { event: 'command-sent' }
];
