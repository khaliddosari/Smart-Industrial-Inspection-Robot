// GENERATE SENSOR READINGS  (temperature, gas, obstacle)
// Runs on every simulation TICK. Values random-walk around a baseline that depends on the station the robot is
// at, so they change every cycle but stay realistic and, by default, inside the NORMAL band.
//
// MANUAL OVERRIDES: a value that was pinned from the Simulation Lab or an "Instructor override" inject node
// (e.g. { "gas": 75 }) is used as-is on every tick until it is released (r.ovr.<sensor> = null).
// RANDOM HAZARDS: if the Simulation Lab switch is on, a short WARNING / CRITICAL / obstacle event is injected
// from time to time so the system can be watched reacting without anybody touching it.
/* @include common */
const cfg = global.get('cfg');
const r = flow.get('robot');
if (!cfg || !r) { return null; }
if (msg.event !== 'TICK') { return msg; }

const s = r.sensors;
const ovr = r.ovr;
const profile = cfg.auto.profiles[stationIndex(cfg, r)];
const hz = cfg.auto.hazard;

// ---- optional random hazard events -------------------------------------------------------------------------
if (ovr.hazards) {
    if (!r.hazard && Math.random() < hz.chancePerTick) {
        const kinds = ['GAS_WARNING', 'GAS_CRITICAL', 'TEMP_WARNING', 'TEMP_CRITICAL', 'OBSTACLE', 'OBSTACLE'];
        r.hazard = {
            kind: kinds[Math.floor(Math.random() * kinds.length)],
            ticksLeft: hz.minTicks + Math.floor(Math.random() * (hz.maxTicks - hz.minTicks + 1))
        };
    }
} else {
    r.hazard = null;
}
const kind = r.hazard ? r.hazard.kind : null;

// ---- temperature (°C, one decimal) -------------------------------------------------------------------------
if (ovr.temperature !== null) {
    s.temperature = ovr.temperature;
} else {
    const hot = kind === 'TEMP_WARNING' || kind === 'TEMP_CRITICAL';
    const target = kind === 'TEMP_CRITICAL' ? 72 : (kind === 'TEMP_WARNING' ? 58 : profile.temp);
    const lo = hot ? cfg.temperature.min : cfg.auto.tempBand[0];
    const hi = hot ? cfg.temperature.max : cfg.auto.tempBand[1];
    s.temperature = round1(clamp(s.temperature + (target - s.temperature) * (hot ? 0.5 : 0.2) + gauss() * 0.7, lo, hi));
}

// ---- gas concentration (integer) --------------------------------------------------------------------------
if (ovr.gas !== null) {
    s.gas = ovr.gas;
} else {
    const leak = kind === 'GAS_WARNING' || kind === 'GAS_CRITICAL';
    const target = kind === 'GAS_CRITICAL' ? 80 : (kind === 'GAS_WARNING' ? 58 : profile.gas);
    const lo = leak ? cfg.gas.min : cfg.auto.gasBand[0];
    const hi = leak ? cfg.gas.max : cfg.auto.gasBand[1];
    s.gas = Math.round(clamp(s.gas + (target - s.gas) * (leak ? 0.5 : 0.25) + gauss() * 1.8, lo, hi));
}

// ---- obstacle (boolean) -----------------------------------------------------------------------------------
s.obstacle = ovr.obstacle !== null ? ovr.obstacle : kind === 'OBSTACLE';

if (r.hazard) {
    r.hazard.ticksLeft -= 1;
    if (r.hazard.ticksLeft <= 0) { r.hazard = null; }
}

flow.set('robot', r);
node.status({ fill: 'blue', shape: 'dot', text: 'T ' + s.temperature + '°C · gas ' + s.gas + ' · obstacle ' + (s.obstacle ? 'YES' : 'no') + (r.hazard ? ' · hazard ' + r.hazard.kind : '') });
return msg;
