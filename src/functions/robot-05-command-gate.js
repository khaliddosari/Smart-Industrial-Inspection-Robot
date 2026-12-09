// OPERATOR COMMAND GATE  (safety rules for GO / STOP / HOME / RESET)
// Only acts on COMMAND events (everything else passes straight through). The robot - not the dashboard - is the
// authority: even a command published by hand from another MQTT client is checked here against the safety priority
//
//        EMERGENCY HALT  >  LOW-BATTERY RETURN  >  OBSTACLE  >  OPERATOR COMMANDS
//
// Every command gets an explicit result (ACCEPTED / REJECTED) plus a human-readable reason. The result is published
// in the next state message (last_command) so the dashboard can show it, including rejections.
/* @include common */
const cfg = global.get('cfg');
const r = flow.get('robot');
if (!cfg || !r) { return null; }
if (msg.event !== 'COMMAND') { return msg; }

const cmd = msg.command;
const sf = msg.safety;
const st = cfg.stations;
let result = 'ACCEPTED';
let reason = '';
function reject(why) { result = 'REJECTED'; reason = why; }
function releaseHold() { r.paused = false; r.haltCause = null; }

switch (cmd) {
    case 'GO': {
        if (r.emergency) {
            reject('EMERGENCY HALT is active. Clear the hazard, then send RESET. GO cannot override an emergency.');
        } else if (r.lowBatt) {
            reject('Low-battery return is in progress. GO is ignored until the battery exceeds ' + cfg.battery.resumeAbove + '%.');
        } else if (sf.obstacle) {
            reject('Obstacle still detected. The path must be clear before the robot can move.');
        } else if (r.activity === 'DOCKED') {
            r.activity = 'TRAVEL'; r.target = 1; r.homing = null; releaseHold();
            reason = 'Route started: heading to ' + st[1].name + '.';
        } else if (r.homing === 'HOME') {
            r.homing = null; r.activity = 'TRAVEL'; releaseHold();
            reason = 'Return cancelled: route resumed toward ' + st[r.target].name + '.';
        } else if (r.paused) {
            releaseHold();
            reason = r.activity === 'RETURN' ? 'Return to ' + st[0].name + ' resumed.' : 'Route resumed.';
        } else if (r.homing === 'ROUTE_COMPLETE') {
            reason = 'Inspection route is complete: the robot is returning to ' + st[0].name + '.';
        } else {
            reason = 'The robot is already running: no change.';
        }
        break;
    }
    case 'STOP': {
        if (r.emergency) {
            reject('The robot is already stopped (EMERGENCY HALT). STOP has no effect.');
        } else if (r.lowBatt) {
            reject('The low-battery return cannot be overridden by the operator.');
        } else if (r.paused) {
            reason = 'The robot is already halted.';
        } else {
            r.paused = true; r.haltCause = 'STOP';
            reason = r.activity === 'DOCKED'
                ? 'Robot halted at the dock. Send GO to start the route or HOME to resume charging.'
                : 'Robot halted at its current position. Send GO to resume.';
        }
        break;
    }
    case 'HOME': {
        if (r.emergency) {
            reject('EMERGENCY HALT is active. Send RESET first.');
        } else if (sf.obstacle) {
            reject('Obstacle detected. The robot cannot move until the path is clear.');
        } else if (r.lowBatt) {
            reason = 'The robot is already returning to ' + st[0].name + ' (low battery).';
        } else if (r.activity === 'DOCKED') {
            if (r.paused) { releaseHold(); reason = 'Robot is docked at ' + st[0].name + ': charging resumed.'; }
            else { reason = 'The robot is already docked at ' + st[0].name + '.'; }
        } else if (r.activity === 'RETURN') {
            if (r.paused) { releaseHold(); reason = 'Return to ' + st[0].name + ' resumed.'; }
            else { reason = 'The robot is already returning to ' + st[0].name + '.'; }
        } else {
            r.homing = 'HOME'; r.activity = 'RETURN'; releaseHold();
            reason = 'Returning to ' + st[0].name + '.';
        }
        break;
    }
    case 'RESET': {
        if (!r.emergency) {
            reject('No EMERGENCY HALT is active. Nothing to reset.');
        } else if (sf.criticalNow) {
            const parts = [];
            if (sf.levels.gas === 'CRITICAL') { parts.push('gas ' + r.sensors.gas + ' >= ' + cfg.gas.critAtOrAbove); }
            if (sf.levels.temperature === 'CRITICAL') { parts.push('temperature ' + r.sensors.temperature + ' °C > ' + cfg.temperature.critAbove); }
            reject('Critical condition still present (' + parts.join(' and ') + '). RESET is refused until it is below the critical threshold.');
        } else {
            r.emergency = null; r.paused = true; r.haltCause = 'RESET';
            reason = 'EMERGENCY HALT cleared. The robot is HALTED: send GO to resume.';
        }
        break;
    }
    default:
        reject('Unknown command "' + cmd + '". Valid commands: GO, STOP, HOME, RESET.');
}

r.cmdCount += 1;
r.lastCommand = {
    n: r.cmdCount,
    command: cmd,
    result: result,
    reason: reason,
    ts: new Date().toISOString(),
    state_after: null, // filled in by the Navigation node once the new state is known
    source: msg.source || 'mqtt'
};
msg.cmdResult = r.lastCommand;
flow.set('robot', r);
node.status({ fill: result === 'ACCEPTED' ? 'green' : 'red', shape: 'dot', text: cmd + ' ' + result });
return msg;
