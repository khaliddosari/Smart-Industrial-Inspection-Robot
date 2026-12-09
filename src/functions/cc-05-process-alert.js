// Process alert (MQTT in .../alerts)
// Reads every alert from the broker (the ones Alert Logic published, or any other client's), keeps the history and the set of
// active alerts, and raises a pop-up for WARNING and CRITICAL ones.
//   output 1 -> Compose Dashboard View        output 2 -> dashboard notification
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
    message: a.message || [sev, a.title, a.station, a.reading, a.robot_state ? 'Robot: ' + a.robot_state : ''].filter(Boolean).join(' | ')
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
    topic: (alert.severity === 'CRITICAL' ? 'Critical alert' : 'Warning') + ': ' + String(alert.type || '').toLowerCase(),
    highlight: alert.severity === 'CRITICAL' ? '#e5484d' : '#e5a83b',
    timeout: alert.severity === 'CRITICAL' ? 12 : 7, // seconds on screen
    ui_update: { color: alert.severity === 'CRITICAL' ? '#e5484d' : '#e5a83b', displayTime: alert.severity === 'CRITICAL' ? 12 : 7 }, // Dashboard 2.0
    severity: alert.severity
};
return [view, toast];
