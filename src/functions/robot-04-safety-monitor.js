// ROBOT SAFETY MONITOR
// Runs for EVERY event (tick, operator command, manual override, init) so the robot reacts to a hazard immediately.
// It classifies the sensors against the thresholds in global.cfg and maintains the three safety latches:
//
//   1. EMERGENCY  - CRITICAL gas (>= 70) or CRITICAL temperature (> 65 °C). Latched: stays until a valid RESET.
//   2. LOW BATTERY - battery <= 20 %. Latched: released only when the battery EXCEEDS 30 % while charging at Station A.
//   3. OBSTACLE   - holds the robot (paused) unless EMERGENCY or LOW BATTERY already controls it.
//
// SAFETY PRIORITY (Section 5):  EMERGENCY HALT  >  LOW-BATTERY RETURN  >  OBSTACLE  >  OPERATOR COMMANDS.
// The Operator Command Gate and the Navigation node later in the chain apply that ordering.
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

// 1. EMERGENCY latch ------------------------------------------------------------------------------------------
if (!r.emergency && criticalNow) {
    const cause = levels.gas === 'CRITICAL' ? 'GAS' : 'TEMPERATURE';
    r.emergency = {
        cause: cause,
        station: where,
        value: cause === 'GAS' ? s.gas : s.temperature,
        ts: new Date().toISOString()
    };
}

// 2. LOW-BATTERY latch ----------------------------------------------------------------------------------------
if (!r.lowBatt && batt <= cfg.battery.returnAtOrBelow) {
    r.lowBatt = true;
} else if (r.lowBatt && r.activity === 'DOCKED' && !r.emergency && batt > cfg.battery.resumeAbove) {
    r.lowBatt = false; // "Once battery exceeds 30% while charging, the robot automatically returns to NORMAL"
}

// 3. OBSTACLE hold --------------------------------------------------------------------------------------------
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
