// INITIALIZE CONTROL CENTER STATE
// Runs once at deploy. Creates the control center's own memory (flow context "cc"): the latest telemetry and robot state it
// has received over MQTT, per-sensor levels, history for the sparklines, the alert list and the command log.
// Nothing here is shared with the robot side - the control center only knows what arrives over MQTT.
const cfg = global.get('cfg');
if (!cfg) {
    node.status({ fill: 'yellow', shape: 'ring', text: 'waiting for configuration' });
    return null;
}

const now = Date.now();
flow.set('cc', {
    startedAt: now,
    tel: {},               // latest value of every telemetry field (partial payloads are merged in)
    telTs: null,           // when telemetry last arrived
    telCount: 0,
    levels: { temperature: 'NORMAL', gas: 'NORMAL', battery: 'NORMAL', obstacle: 'NORMAL' },
    hist: { temperature: [], gas: [], battery: [] },
    histTs: 0,
    telLog: [],
    state: null,           // latest message from .../state
    stateTs: null,
    alertLevels: { temperature: 'NORMAL', gas: 'NORMAL', battery: 'NORMAL', obstacle: 'NORMAL', link: 'NORMAL' }, // what alerts were last raised for
    alertSeq: 0,
    alerts: [],            // most recent first
    active: {},            // alert currently active per type
    cmd: { log: [], pending: null, lastN: 0, baselined: false },
    link: { status: 'WAITING', since: now }
});

node.status({ fill: 'green', shape: 'dot', text: 'ready, waiting for the robot' });
return { event: 'INIT', payload: 'control center initialised' };
