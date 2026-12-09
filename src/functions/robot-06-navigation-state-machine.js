// NAVIGATION & STATE MACHINE
// 1. On a TICK it moves the robot one step along the route A -> B -> C -> D and back to A:
//      DOCKED --GO--> TRAVEL --arrive--> INSPECT --done--> TRAVEL ... --D done--> RETURN --arrive A--> DOCKED
// 2. On EVERY event it derives the one published state from the latches, in strict priority order:
//
//      EMERGENCY HALT  >  LOW-BATTERY RETURN  >  OBSTACLE / STOP (HALTED)  >  normal activity
//
//    MOVING | INSPECTING | HALTED | EMERGENCY HALT | RETURNING | CHARGING   (Section 5: always exactly one of these)
/* @include common */
const cfg = global.get('cfg');
const r = flow.get('robot');
if (!cfg || !r) { return null; }

const L = cfg.route.legTicks;
const I = cfg.route.inspectTicks;
const lastIdx = cfg.stations.length - 1;
const sf = msg.safety || { obstacle: r.sensors.obstacle };
const tick = msg.event === 'TICK';

function dockArrive() {
    if (r.target > lastIdx) { r.missions += 1; } // a complete A-B-C-D-A route
    r.p = 0; r.dir = 1;
    r.activity = 'DOCKED'; r.homing = null; r.target = 1; r.inspectLeft = 0;
    r.paused = false; r.haltCause = null;
}

// ---- 1. movement ------------------------------------------------------------------------------------------
if (tick && !r.emergency) {
    if (r.lowBatt) {
        // Automatic return to base: outranks the operator, obstacles and any pause.
        if (r.p > 0) { r.p -= 1; r.dir = -1; r.activity = 'RETURN'; }
        if (r.p === 0) { dockArrive(); }
    } else if (!r.paused) {
        switch (r.activity) {
            case 'TRAVEL': {
                const goal = r.target * L;
                if (r.p < goal) { r.p += 1; r.dir = 1; }
                if (r.p >= goal) { r.activity = 'INSPECT'; r.inspectLeft = I; }
                break;
            }
            case 'INSPECT': {
                r.inspectLeft -= 1;
                if (r.inspectLeft <= 0) {
                    if (r.target >= lastIdx) { r.target = lastIdx + 1; r.homing = 'ROUTE_COMPLETE'; r.activity = 'RETURN'; }
                    else { r.target += 1; r.activity = 'TRAVEL'; }
                }
                break;
            }
            case 'RETURN': {
                if (r.p > 0) { r.p -= 1; r.dir = -1; }
                if (r.p === 0) { dockArrive(); }
                break;
            }
            default: break; // DOCKED: waits for GO
        }
    }
}

// ---- 2. derive the single published state ----------------------------------------------------------------
const idx = stationIndex(cfg, r);
const here = cfg.stations[idx];
const goalStation = cfg.stations[Math.min(r.target, lastIdx)];
let state, reason;
if (r.emergency) {
    state = 'EMERGENCY HALT';
    reason = 'CRITICAL ' + r.emergency.cause + ' AT ' + r.emergency.station.toUpperCase();
} else if (r.lowBatt) {
    if (r.p > 0) { state = 'RETURNING'; reason = 'LOW BATTERY AUTO RETURN TO BASE'; }
    else { state = 'CHARGING'; reason = 'LOW BATTERY RECHARGING (GO LOCKED UNTIL ABOVE ' + cfg.battery.resumeAbove + '%)'; }
} else if (r.paused) {
    state = 'HALTED';
    if (sf.obstacle) { reason = 'OBSTACLE DETECTED'; }
    else if (r.haltCause === 'OBSTACLE') { reason = 'OBSTACLE CLEARED, AWAITING GO'; }
    else if (r.haltCause === 'RESET') { reason = 'EMERGENCY CLEARED, AWAITING GO'; }
    else { reason = 'OPERATOR STOP'; }
} else if (r.activity === 'TRAVEL') {
    state = 'MOVING'; reason = 'EN ROUTE TO ' + goalStation.name.toUpperCase();
} else if (r.activity === 'INSPECT') {
    state = 'INSPECTING'; reason = here.name.toUpperCase() + ' (' + here.area.toUpperCase() + ')';
} else if (r.activity === 'RETURN') {
    state = 'RETURNING'; reason = r.homing === 'HOME' ? 'HOME COMMAND' : 'ROUTE COMPLETE';
} else {
    state = 'CHARGING'; reason = r.battery >= 100 ? 'FULLY CHARGED, AWAITING GO' : 'DOCKED AT ' + cfg.stations[0].name.toUpperCase();
}

const changed = state !== r.state || reason !== r.reason;
r.state = state;
r.reason = reason;
if (msg.event === 'COMMAND' && r.lastCommand) { r.lastCommand.state_after = state; }

flow.set('robot', r);
msg.robot = { state: state, reason: reason, location: here.name, changed: changed };
node.status({
    fill: state === 'EMERGENCY HALT' ? 'red' : (state === 'HALTED' || state === 'RETURNING' ? 'yellow' : 'green'),
    shape: 'dot',
    text: state + ' @ ' + here.name + ' (p=' + r.p + ')'
});
return msg;
