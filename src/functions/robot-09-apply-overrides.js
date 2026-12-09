// APPLY MANUAL OVERRIDES  (live-demo tool: "the instructor may provide specific values")
// Input payload uses the same shapes as the sensor examples in the spec, one or several keys at once:
//     { "temperature": 58 }   { "gas": 75 }   { "obstacle": true }   { "battery": 18 }
//     { "temperature": null } releases that sensor back to AUTO      { "auto": true } releases every sensor
//     { "hazards": true }     switches the random hazard events on/off     { "reset": true } puts the robot back at Station A
//
// temperature, gas, obstacle -> PINNED: held at exactly this value until released or changed (so a CRITICAL gas value stays
//                               CRITICAL and RESET is refused until the value is brought back down).
// battery                    -> a one-off SET: the battery then keeps charging/draining naturally from that level.
// The change is applied to the live sensor values at once, and the event goes through the whole robot chain, so the robot
// reacts and the dashboard updates immediately instead of at the next one-second tick.
/* @include common */
/* @include robot-init */
const cfg = global.get('cfg');
if (!cfg) { return null; }

let p = msg.payload;
if (typeof p === 'string') {
    try { p = JSON.parse(p); } catch (e) { node.warn('Override payload is not valid JSON: ' + p); return null; }
}
if (!p || typeof p !== 'object') { return null; }

// Simulation Lab "Reset simulation": a brand-new robot, docked at Station A, with every pin released.
if (p.reset === true) {
    flow.set('robot', newRobot(cfg));
    node.status({ fill: 'green', shape: 'dot', text: 'simulation reset' });
    return { event: 'INIT', overrideNote: 'simulation reset: robot back at Station A', payload: p };
}

const r = flow.get('robot');
if (!r) { return null; }

const s = r.sensors;
const o = r.ovr;
const profile = cfg.auto.profiles[stationIndex(cfg, r)];
const notes = [];
function num(v) {
    const n = (typeof v === 'string' && v.trim() !== '') ? Number(v) : v;
    return (typeof n === 'number' && isFinite(n)) ? n : undefined;
}
function bool(v) {
    if (typeof v === 'boolean') { return v; }
    if (v === 'true' || v === 1 || v === '1') { return true; }
    if (v === 'false' || v === 0 || v === '0') { return false; }
    return undefined;
}

if (p.auto === true) {
    o.temperature = null; o.gas = null; o.obstacle = null;
    s.temperature = round1(profile.temp); s.gas = profile.gas; s.obstacle = false;
    notes.push('all sensors released to AUTO');
}
if ('temperature' in p) {
    if (p.temperature === null) { o.temperature = null; s.temperature = round1(profile.temp); notes.push('temperature -> AUTO'); }
    else if (num(p.temperature) !== undefined) { o.temperature = clamp(num(p.temperature), -40, 200); s.temperature = o.temperature; notes.push('temperature pinned at ' + o.temperature); }
}
if ('gas' in p) {
    if (p.gas === null) { o.gas = null; s.gas = profile.gas; notes.push('gas -> AUTO'); }
    else if (num(p.gas) !== undefined) { o.gas = clamp(Math.round(num(p.gas)), 0, 500); s.gas = o.gas; notes.push('gas pinned at ' + o.gas); }
}
if ('obstacle' in p) {
    if (p.obstacle === null) { o.obstacle = null; s.obstacle = false; notes.push('obstacle -> AUTO'); }
    else if (bool(p.obstacle) !== undefined) { o.obstacle = bool(p.obstacle); s.obstacle = o.obstacle; notes.push('obstacle pinned: ' + (o.obstacle ? 'DETECTED' : 'path clear')); }
}
if ('battery' in p && num(p.battery) !== undefined) {
    r.battery = clamp(num(p.battery), 0, 100);
    notes.push('battery set to ' + Math.round(r.battery) + '%');
}
if ('hazards' in p && bool(p.hazards) !== undefined) {
    o.hazards = bool(p.hazards);
    notes.push('random hazard events ' + (o.hazards ? 'ON' : 'OFF'));
}

if (notes.length === 0) { return null; }
flow.set('robot', r);
node.status({ fill: 'yellow', shape: 'dot', text: notes.join('; ') });
return { event: 'OVERRIDE', overrideNote: notes.join('; '), payload: p };
