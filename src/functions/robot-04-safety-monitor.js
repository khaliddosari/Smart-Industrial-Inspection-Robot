// Robot safety monitor
// Runs for every event (tick, command, override, init) so the robot reacts to a hazard at once. It classifies the sensors
// against the thresholds in global.cfg and keeps three latches:
//   1. Emergency: critical gas (70 or more) or critical temperature (above 65). Stays until a valid RESET.
//   2. Low battery: 20 % or less. Released only above 30 % while charging at Station A.
//   3. Obstacle: pauses the robot unless an emergency or the low battery return already controls it.
//
// Priority: EMERGENCY HALT, then LOW BATTERY RETURN, then OBSTACLE, then OPERATOR COMMANDS. The command gate and the
// navigation node later in the chain apply it.
/* @include common */
const cfg = global.get('cfg');
const r = flow.get('robot');
if (!cfg || !r) { return null; }

const s = r.sensors;
const batt = Math.round(r.battery);
const levels = {
    temperature: levelTemperature(cfg, s.temperature),
    gas: levelGas(cfg, s.gas),
    battery: levelBattery(cfg, batt),
    obstacle: levelObstacle(s.obstacle)
};
const criticalNow = levels.temperature === 'CRITICAL' || levels.gas === 'CRITICAL';
const where = stationName(cfg, r);

// 1. EMERGENCY latch
if (!r.emergency && criticalNow) {
    const cause = levels.gas === 'CRITICAL' ? 'GAS' : 'TEMPERATURE';
    r.emergency = {
        cause: cause,
        station: where,
        value: cause === 'GAS' ? s.gas : s.temperature,
        ts: new Date().toISOString()
    };
}

// 2. LOW-BATTERY latch
if (!r.lowBatt && batt <= cfg.battery.returnAtOrBelow) {
    r.lowBatt = true;
} else if (r.lowBatt && r.activity === 'DOCKED' && !r.emergency && batt > cfg.battery.resumeAbove) {
    r.lowBatt = false; // "Once battery exceeds 30% while charging, the robot automatically returns to NORMAL"
}

// 3. OBSTACLE hold
if (s.obstacle && !r.emergency && !r.lowBatt && !r.paused) {
    r.paused = true;
    r.haltCause = 'OBSTACLE';
}

msg.safety = {
    levels: levels,
    battery: batt,
    criticalNow: criticalNow,
    emergency: !!r.emergency,
    lowBatt: r.lowBatt,
    obstacle: s.obstacle,
    station: where
};
flow.set('robot', r);
return msg;
