// Compose dashboard view
// Builds one plain object (the view model) from the control center's memory. The dashboard panels only draw it:
// levels, wording and the overall safety verdict are decided here.
// Runs on every telemetry, state or alert message, on the link watchdog tick and when a command is sent.
/* @include common */
const cfg = global.get('cfg');
const cc = flow.get('cc');
if (!cfg || !cc) { return null; }

const now = Date.now();
const tel = cc.tel;
const st = cc.state || {};
const lv = cc.levels;
const haveTelemetry = cc.telTs !== null;
const SAFETY_TEXT = { NORMAL: 'All systems normal', WARNING: 'Attention required', CRITICAL: 'Critical condition' };

function val(v) { return v === undefined ? null : v; }

// sensors (8.2)
const sensors = {
    temperature: { label: 'Temperature', unit: '°C', value: val(tel.temperature), level: lv.temperature, status: lv.temperature },
    gas: { label: 'Gas', unit: '', value: val(tel.gas), level: lv.gas, status: lv.gas },
    obstacle: {
        label: 'Obstacle', unit: '', value: tel.obstacle === undefined ? null : tel.obstacle, level: lv.obstacle,
        status: tel.obstacle === undefined ? 'NO DATA' : (tel.obstacle ? 'OBSTACLE DETECTED' : 'PATH CLEAR')
    },
    battery: {
        label: 'Battery', unit: '%', value: val(tel.battery), level: lv.battery,
        status: lv.battery === 'NORMAL' ? 'NORMAL' : (lv.battery === 'WARNING' ? 'LOW BATTERY WARNING' : 'AUTO RETURN TO BASE'),
        charging: st.state === 'CHARGING' || tel.state === 'CHARGING',
        lock: !!st.low_battery_lock
    }
};

// robot (8.1, 8.3)
const stateName = st.state || tel.state || null;
const robot = {
    known: !!stateName,
    state: stateName || 'UNKNOWN',
    reason: st.reason || '',
    statusText: st.status_text || stateName || 'Waiting for the robot',
    location: st.location || tel.location || null,
    area: st.area || '',
    heading: st.heading || null,
    route: st.route || null
};

// overall safety status
let level = 'NORMAL';
const reasons = [];
function bump(l, why) {
    if (RANK[l] > RANK[level]) { level = l; }
    if (l !== 'NORMAL') { reasons.push(why); }
}
if (stateName === 'EMERGENCY HALT') { bump('CRITICAL', 'Emergency halt' + (st.emergency ? ' at ' + st.emergency.station : '')); }
if (cc.link.status === 'LOST') { bump('CRITICAL', 'Telemetry link lost'); }
if (haveTelemetry) {
    if (lv.gas !== 'NORMAL') { bump(lv.gas, 'Gas level ' + tel.gas); }
    if (lv.temperature !== 'NORMAL') { bump(lv.temperature, 'Temperature ' + tel.temperature + ' °C'); }
    if (lv.battery !== 'NORMAL') { bump(lv.battery, lv.battery === 'CRITICAL' ? 'Battery ' + tel.battery + '%, returning to base' : 'Low battery ' + tel.battery + '%'); }
    if (lv.obstacle !== 'NORMAL') { bump('WARNING', 'Obstacle detected'); }
}
const safety = { level: level, label: level, text: SAFETY_TEXT[level], reasons: reasons };

// alerts (8.1, 8.5)
const active = Object.keys(cc.active).map(function (k) { return cc.active[k]; });
active.sort(function (a, b) {
    return (RANK[b.severity] - RANK[a.severity]) || (a.ts < b.ts ? 1 : (a.ts > b.ts ? -1 : 0));
});
const alert = {
    latest: cc.alerts[0] || null,
    latestActive: active[0] || null,
    activeCount: active.length,
    recent: cc.alerts.slice(0, cfg.link.alertHistory)
};

// operator commands (8.4)
let pending = null;
if (cc.cmd.pending) {
    const age = (now - cc.cmd.pending.ts) / 1000;
    if (age > 12) { cc.cmd.pending = null; }
    else { pending = { command: cc.cmd.pending.command, ageSec: Math.round(age), timedOut: age > 4 }; }
}
const command = { last: cc.cmd.log[0] || null, log: cc.cmd.log, pending: pending };

// telemetry link
const ageSec = haveTelemetry ? Math.round((now - cc.telTs) / 1000) : null;
const link = {
    status: cc.link.status,
    ageSec: ageSec,
    text: cc.link.status === 'WAITING' ? 'Waiting for the robot'
        : (cc.link.status === 'LOST' ? 'Link lost, no telemetry for ' + ageSec + ' s' : 'Telemetry live')
};

flow.set('cc', cc);
return {
    payload: {
        ts: new Date(now).toISOString(),
        meta: { title: 'Industrial Robot Control Center', topicBase: cfg.topicBase, suffix: cfg.suffix },
        link: link,
        robot: robot,
        sensors: sensors,
        safety: safety,
        alert: alert,
        command: command,
        stations: cfg.stations
    }
};
