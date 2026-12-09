// PROCESS ALERT  (MQTT IN  .../alerts)
// Receives alerts from the broker (the ones published by Alert Logic - and any other alert a third party publishes to the
// topic), keeps the alert history and the set of alerts that are currently ACTIVE, and raises a pop-up for the operator.
//   output 1 -> Compose Dashboard View        output 2 -> dashboard notification (WARNING / CRITICAL only)
const cfg = global.get('cfg');
const cc = flow.get('cc');
if (!cfg || !cc) { return null; }

let a = msg.payload;
if (Buffer.isBuffer(a)) { a = a.toString('utf8'); }
if (typeof a === 'string') {
    try { a = JSON.parse(a); } catch (e) { a = { message: a.trim() }; }
}
if (!a || typeof a !== 'object' || Array.isArray(a)) { return null; }

const sev = String(a.severity || 'INFO').toUpperCase();
const alert = {
    id: a.id || ('X' + Date.now()),
    ts: a.ts || new Date().toISOString(),
    type: String(a.type || 'GENERAL').toUpperCase(),
    severity: (sev === 'CRITICAL' || sev === 'WARNING') ? sev : 'INFO',
    status: a.status || (sev === 'INFO' ? 'RESOLVED' : 'ACTIVE'),
    title: a.title || '',
    station: a.station || '',
    area: a.area || '',
    reading: a.reading || '',
    value: a.value === undefined ? null : a.value,
    robot_state: a.robot_state || '',
    message: a.message || [sev, a.title, a.station, a.reading, a.robot_state ? 'Robot: ' + a.robot_state : ''].filter(Boolean).join(' — ')
};

cc.alerts.unshift(alert);
if (cc.alerts.length > cfg.link.alertHistory) { cc.alerts.length = cfg.link.alertHistory; }
if (alert.severity === 'INFO') { delete cc.active[alert.type]; } else { cc.active[alert.type] = alert; }
flow.set('cc', cc);

node.status({ fill: alert.severity === 'CRITICAL' ? 'red' : (alert.severity === 'WARNING' ? 'yellow' : 'green'), shape: 'dot', text: alert.message.slice(0, 60) });

const view = { event: 'alert', payload: alert };
if (alert.severity === 'INFO') { return [view, null]; }
const toast = {
    payload: alert.message,
    topic: (alert.severity === 'CRITICAL' ? '⛔ CRITICAL ALERT' : '⚠ WARNING') + ' — ' + (alert.type || ''),
    highlight: alert.severity === 'CRITICAL' ? '#dc3c3d' : '#fbb315',
    timeout: alert.severity === 'CRITICAL' ? 12 : 7, // seconds on screen: critical alerts stay longer
    ui_update: { color: alert.severity === 'CRITICAL' ? '#dc3c3d' : '#fbb315', displayTime: alert.severity === 'CRITICAL' ? 12 : 7 }, // same thing for Dashboard 2.0
    severity: alert.severity
};
return [view, toast];
