// PROCESS TELEMETRY  (MQTT IN  .../telemetry)
// Validates the incoming reading, merges it into the control center's picture of the robot and keeps a short history for the
// dashboard. Partial payloads such as {"gas": 75} or {"obstacle": true} are valid: only the fields present are updated.
//   output 1 -> Alert Logic        output 2 -> Compose Dashboard View
/* @include common */
const cfg = global.get('cfg');
const cc = flow.get('cc');
if (!cfg || !cc) { return null; }

let t = msg.payload;
if (Buffer.isBuffer(t)) { t = t.toString('utf8'); }
if (typeof t === 'string') {
    try { t = JSON.parse(t); } catch (e) {
        node.status({ fill: 'red', shape: 'ring', text: 'telemetry is not valid JSON' });
        node.warn('Ignored telemetry that is not valid JSON: ' + t);
        return null;
    }
}
if (!t || typeof t !== 'object' || Array.isArray(t)) {
    node.status({ fill: 'red', shape: 'ring', text: 'telemetry is not an object' });
    return null;
}

function num(v) {
    const n = (typeof v === 'string' && v.trim() !== '') ? Number(v) : v;
    return (typeof n === 'number' && isFinite(n)) ? n : undefined;
}
const tel = cc.tel;
let recognised = 0;
['temperature', 'gas', 'battery'].forEach(function (k) {
    const n = num(t[k]);
    if (n !== undefined) { tel[k] = n; recognised += 1; }
});
if (typeof t.obstacle === 'boolean') { tel.obstacle = t.obstacle; recognised += 1; }
else if (t.obstacle === 'true' || t.obstacle === 'false') { tel.obstacle = (t.obstacle === 'true'); recognised += 1; }
if (typeof t.location === 'string' && t.location) { tel.location = t.location; recognised += 1; }
if (typeof t.state === 'string' && t.state) { tel.state = t.state; }
if (typeof t.ts === 'string') { tel.ts = t.ts; }
if (typeof t.seq === 'number') { tel.seq = t.seq; }

if (recognised === 0) {
    node.status({ fill: 'yellow', shape: 'ring', text: 'telemetry has no known fields' });
    return null;
}

const now = Date.now();
cc.telTs = now;
cc.telCount += 1;
if (cc.link.status !== 'OK') { cc.link = { status: 'OK', since: now }; }

// per-sensor severity for the dashboard indicators
if (tel.temperature !== undefined) { cc.levels.temperature = levelTemperature(cfg, tel.temperature); }
if (tel.gas !== undefined) { cc.levels.gas = levelGas(cfg, tel.gas); }
if (tel.battery !== undefined) { cc.levels.battery = levelBattery(cfg, tel.battery); }
if (tel.obstacle !== undefined) { cc.levels.obstacle = levelObstacle(tel.obstacle); }

// history for the sparklines and the telemetry log (about one point per second)
if (now - cc.histTs >= 900) {
    cc.histTs = now;
    ['temperature', 'gas', 'battery'].forEach(function (k) {
        if (tel[k] !== undefined) {
            cc.hist[k].push(tel[k]);
            if (cc.hist[k].length > cfg.link.historyPoints) { cc.hist[k].shift(); }
        }
    });
    cc.telLog.unshift({
        ts: tel.ts || new Date(now).toISOString(),
        location: tel.location || '-',
        state: tel.state || '-',
        temperature: tel.temperature,
        gas: tel.gas,
        battery: tel.battery,
        obstacle: tel.obstacle,
        levels: { temperature: cc.levels.temperature, gas: cc.levels.gas, battery: cc.levels.battery, obstacle: cc.levels.obstacle }
    });
    if (cc.telLog.length > cfg.link.telemetryLogRows) { cc.telLog.length = cfg.link.telemetryLogRows; }
}

flow.set('cc', cc);
node.status({ fill: 'green', shape: 'dot', text: (tel.location || '?') + ' · T ' + tel.temperature + ' · gas ' + tel.gas + ' · ' + tel.battery + '%' });
return [{ event: 'telemetry', payload: tel }, { event: 'telemetry' }];
