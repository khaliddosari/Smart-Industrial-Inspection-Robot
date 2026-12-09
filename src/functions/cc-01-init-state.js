// Initialize control center state
// Runs once at deploy. Creates the control center's memory (flow context "cc"): the latest telemetry and robot state received
// over MQTT, the level of each sensor, the alert list and the command log. It shares nothing with the robot side.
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
