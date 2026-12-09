/* ---- robot factory (single source: src/lib/robot-init.js; used by "Initialize Robot State" and the Simulation Lab reset) ---- */
function newRobot(cfg) {
    const home = cfg.auto.profiles[0];
    return {
        seq: 0,
        p: 0,
        dir: 1,
        activity: 'DOCKED',
        target: 1,
        inspectLeft: 0,
        homing: null,
        paused: false,
        haltCause: null,
        emergency: null,
        lowBatt: false,
        battery: cfg.battery.startPct,
        sensors: { temperature: home.temp, gas: home.gas, obstacle: false },
        ovr: { temperature: null, gas: null, obstacle: null, hazards: false }, // manual overrides ("pins") from the Simulation Lab / inject nodes
        hazard: null,
        state: 'CHARGING',
        reason: 'DOCKED AT STATION A',
        lastCommand: null,
        cmdCount: 0,
        missions: 0,
        startedAt: Date.now()
    };
}
/* ---- end of robot factory ---- */
