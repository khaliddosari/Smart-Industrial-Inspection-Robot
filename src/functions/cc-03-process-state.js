// Process robot state (MQTT in .../state)
// Stores the robot's state and picks out the answer to the last command (ACCEPTED or REJECTED with a reason), which is how the
// dashboard shows a rejection by a safety rule. Accepts the JSON state message, and also a bare state name such as "MOVING".
const cfg = global.get('cfg');
const cc = flow.get('cc');
if (!cfg || !cc) { return null; }

let st = msg.payload;
if (Buffer.isBuffer(st)) { st = st.toString('utf8'); }
if (typeof st === 'string') {
    const text = st.trim();
    try { st = JSON.parse(text); } catch (e) { st = { state: text.toUpperCase() }; }
}
if (!st || typeof st !== 'object' || typeof st.state !== 'string') {
    node.status({ fill: 'red', shape: 'ring', text: 'state message not understood' });
    return null;
}

cc.state = st;
cc.stateTs = Date.now();

// command feedback
const lc = st.last_command;
if (lc && typeof lc.n === 'number') {
    if (!cc.cmd.baselined) {
        cc.cmd.lastN = lc.n; // first state after the control center started: an old command is not news
        cc.cmd.baselined = true;
    } else if (lc.n > cc.cmd.lastN) {
        cc.cmd.lastN = lc.n;
        cc.cmd.log.unshift({
            n: lc.n, command: lc.command, result: lc.result, reason: lc.reason,
            state_after: lc.state_after, ts: lc.ts, source: lc.source || 'mqtt'
        });
        if (cc.cmd.log.length > 8) { cc.cmd.log.length = 8; }
        if (cc.cmd.pending && cc.cmd.pending.command === lc.command) { cc.cmd.pending = null; }
    }
} else {
    cc.cmd.baselined = true;
}

flow.set('cc', cc);
node.status({
    fill: st.state === 'EMERGENCY HALT' ? 'red' : (st.state === 'HALTED' || st.state === 'RETURNING' ? 'yellow' : 'green'),
    shape: 'dot',
    text: st.status_text || st.state
});
return { event: 'state', payload: st };
