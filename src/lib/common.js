/* ---- shared helpers (single source: src/lib/common.js, inlined into each function node at build time) ---- */
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function round1(v) { return Math.round(v * 10) / 10; }
function gauss() { // standard normal random number (Box-Muller)
    let u = 0, v = 0;
    while (u === 0) { u = Math.random(); }
    while (v === 0) { v = Math.random(); }
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

// Severity levels. NORMAL < WARNING < CRITICAL. Thresholds live in global.cfg (see tab 0).
const RANK = { NORMAL: 0, INFO: 0, WARNING: 1, CRITICAL: 2 };
function levelTemperature(c, t) { return t > c.temperature.critAbove ? 'CRITICAL' : (t > c.temperature.warnAbove ? 'WARNING' : 'NORMAL'); }
function levelGas(c, g) { return g >= c.gas.critAtOrAbove ? 'CRITICAL' : (g >= c.gas.warnAtOrAbove ? 'WARNING' : 'NORMAL'); }
function levelBattery(c, b) { return b <= c.battery.returnAtOrBelow ? 'CRITICAL' : (b <= c.battery.warnAtOrBelow ? 'WARNING' : 'NORMAL'); }
function levelObstacle(o) { return o ? 'WARNING' : 'NORMAL'; }
function worstOf(levels) {
    let w = 'NORMAL';
    for (const k of Object.keys(levels)) { if (RANK[levels[k]] > RANK[w]) { w = levels[k]; } }
    return w;
}

// Robot position is a tick counter p along the straight route A-B-C-D (0 .. 3 * legTicks).
// "Location" is always one of the four stations: the one the robot is at, or the last one it passed.
function stationIndex(c, r) {
    const L = c.route.legTicks;
    if (r.p % L === 0) { return r.p / L; }
    return r.dir > 0 ? Math.floor(r.p / L) : Math.ceil(r.p / L);
}
function stationName(c, r) { return c.stations[stationIndex(c, r)].name; }
/* ---- end of shared helpers ---- */
