// ALERT LOGIC  (control center safety logic: thresholds -> alerts)
// Compares the latest readings with the thresholds in global.cfg and publishes an alert to MQTT  .../alerts  whenever a
// condition CHANGES level (edge-triggered, so a persistent hazard does not flood the alert panel):
//     NORMAL -> WARNING   WARNING alert         "A WARNING generates an alert"
//     any    -> CRITICAL  CRITICAL alert        (the robot has already put itself into EMERGENCY HALT; the alert names that state)
//     back to NORMAL      RESOLVED alert
// It also watches the telemetry link (raised by the watchdog) as a fifth condition.
// Every alert carries what the operator needs: type, severity, station, the sensor reading and the robot state, e.g.
//     CRITICAL — Hazardous gas detected — Station C — Gas Level: 76 — Robot: EMERGENCY HALT
/* @include common */
const cfg = global.get('cfg');
const cc = flow.get('cc');
if (!cfg || !cc) { return null; }

const tel = cc.tel;
if (cc.telTs === null && cc.link.status !== 'LOST') { return null; } // nothing received yet

const state = tel.state || (cc.state && cc.state.state) || 'UNKNOWN';
const station = tel.location || (cc.state && cc.state.location) || 'unknown location';
const area = (cc.state && cc.state.area) || '';

const current = {};
if (tel.temperature !== undefined) { current.temperature = levelTemperature(cfg, tel.temperature); }
if (tel.gas !== undefined) { current.gas = levelGas(cfg, tel.gas); }
if (tel.battery !== undefined) { current.battery = levelBattery(cfg, tel.battery); }
if (tel.obstacle !== undefined) { current.obstacle = levelObstacle(tel.obstacle); }
current.link = cc.link.status === 'LOST' ? 'CRITICAL' : 'NORMAL';

const TYPE = { temperature: 'TEMPERATURE', gas: 'GAS', battery: 'BATTERY', obstacle: 'OBSTACLE', link: 'COMMUNICATION' };
const TITLE = {
    temperature: { CRITICAL: 'Critical temperature detected', WARNING: 'High temperature warning', NORMAL: 'Temperature back to normal', EASED: 'Temperature reduced, still above normal' },
    gas: { CRITICAL: 'Hazardous gas detected', WARNING: 'Elevated gas concentration', NORMAL: 'Gas level back to normal', EASED: 'Gas level reduced, still elevated' },
    battery: { CRITICAL: 'Battery critically low', WARNING: 'Low battery warning', NORMAL: 'Battery recovered above ' + cfg.battery.resumeAbove + '%', EASED: 'Battery recharging, still low' },
    obstacle: { WARNING: state === 'HALTED' ? 'Obstacle detected, robot halted' : 'Obstacle detected', NORMAL: 'Obstacle cleared, robot awaits GO' },
    link: { CRITICAL: 'Telemetry link lost', NORMAL: 'Telemetry link restored' }
};
function reading(k) {
    switch (k) {
        case 'temperature': return 'Temperature: ' + tel.temperature + ' °C';
        case 'gas': return 'Gas Level: ' + tel.gas;
        case 'battery': return 'Battery: ' + tel.battery + '%';
        case 'obstacle': return 'Obstacle: ' + (tel.obstacle ? 'DETECTED' : 'CLEAR');
        default: return 'No telemetry for ' + Math.round((Date.now() - (cc.telTs || cc.startedAt)) / 1000) + ' s';
    }
}
function valueOf(k) { return k === 'link' ? null : tel[k]; }

const out = [];
const prev = cc.alertLevels;
Object.keys(current).forEach(function (k) {
    const was = prev[k] || 'NORMAL';
    const is = current[k];
    if (was === is) { return; }
    prev[k] = is;

    const eased = RANK[is] < RANK[was] && is !== 'NORMAL'; // CRITICAL -> WARNING: better, but not resolved
    const severity = is === 'NORMAL' ? 'INFO' : is;
    const title = TITLE[k][is === 'NORMAL' ? 'NORMAL' : (eased ? 'EASED' : is)];
    cc.alertSeq += 1;
    const label = severity === 'INFO' ? 'RESOLVED' : severity;
    const read = reading(k);
    out.push({
        topic: cfg.topics.alerts,
        qos: 1,
        retain: false,
        payload: {
            id: 'A' + cc.alertSeq,
            ts: new Date().toISOString(),
            type: TYPE[k],
            severity: severity,
            status: severity === 'INFO' ? 'RESOLVED' : 'ACTIVE',
            title: title,
            station: station,
            area: area,
            reading: read,
            value: valueOf(k),
            robot_state: state,
            message: label + ' — ' + title + ' — ' + station + ' — ' + read + ' — Robot: ' + state
        }
    });
});

flow.set('cc', cc);
if (out.length === 0) { return null; }
node.status({ fill: out[out.length - 1].payload.severity === 'CRITICAL' ? 'red' : 'yellow', shape: 'dot', text: 'published ' + out.length + ' alert(s)' });
return [out];
