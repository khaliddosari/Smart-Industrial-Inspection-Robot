// BUILD STATE, TELEMETRY AND SIMULATION-LAB MESSAGES
// Last node of the robot chain. Turns the robot object into the three outgoing messages:
//   output 1 -> MQTT OUT  .../state       what the robot is doing and why (+ result of the last operator command)
//   output 2 -> MQTT OUT  .../telemetry   sensor data, battery and location   {"temperature":38,"gas":20,"battery":64,"obstacle":false,"location":"Station C"}
//   output 3 -> Simulation Lab panel      local only (not MQTT): which sensors are pinned, so the instructor can see them
// The state message is sent BEFORE the telemetry message of the same sample, so a subscriber always knows the robot's
// reaction by the time it sees the reading that caused it.
/* @include common */
const cfg = global.get('cfg');
const r = flow.get('robot');
if (!cfg || !r) { return null; }

const L = cfg.route.legTicks;
const lastIdx = cfg.stations.length - 1;
const here = cfg.stations[stationIndex(cfg, r)];
const goalStation = cfg.stations[Math.min(r.target, lastIdx)];
const batt = Math.round(r.battery);
const ts = new Date().toISOString();
r.seq += 1;

// where is the robot heading?
let heading;
if (r.lowBatt || r.activity === 'RETURN' || r.activity === 'DOCKED') { heading = cfg.stations[0].name; }
else if (r.activity === 'TRAVEL') { heading = goalStation.name; }
else { heading = here.name; }

// stations already inspected in the current mission (B..) - used by the dashboard's route map
const visited = [];
for (let i = 1; i < Math.min(r.target, lastIdx + 1); i++) { visited.push(i); }

const telemetry = {
    temperature: r.sensors.temperature,
    gas: r.sensors.gas,
    battery: batt,
    obstacle: r.sensors.obstacle,
    location: here.name,
    state: r.state, // each sample also carries the robot's mode, so it is self-describing
    ts: ts,
    seq: r.seq
};

const state = {
    state: r.state,
    reason: r.reason,
    status_text: r.reason ? r.state + ' — ' + r.reason : r.state,
    location: here.name,
    area: here.area,
    heading: heading,
    route: { position: r.p, length: lastIdx * L, visited: visited, target: Math.min(r.target, lastIdx) },
    emergency: r.emergency ? { cause: r.emergency.cause, station: r.emergency.station, value: r.emergency.value, since: r.emergency.ts } : null,
    low_battery_lock: r.lowBatt,
    missions_completed: r.missions,
    last_command: r.lastCommand,
    ts: ts,
    seq: r.seq
};

const sim = {
    pins: { temperature: r.ovr.temperature, gas: r.ovr.gas, obstacle: r.ovr.obstacle },
    hazards: r.ovr.hazards,
    hazard: r.hazard ? r.hazard.kind : null,
    values: { temperature: r.sensors.temperature, gas: r.sensors.gas, obstacle: r.sensors.obstacle, battery: batt },
    state: r.state,
    location: here.name,
    note: msg.overrideNote || null,
    ts: ts
};

flow.set('robot', r);
return [
    { topic: cfg.topics.state, payload: state, qos: 1, retain: false },
    { topic: cfg.topics.telemetry, payload: telemetry, qos: 0, retain: false },
    { payload: sim }
];
