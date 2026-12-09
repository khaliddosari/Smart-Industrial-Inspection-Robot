// Battery model
// Runs on every simulation tick, using the state from the end of the previous tick:
//   MOVING or RETURNING  the battery falls (slower during the automatic low battery return)
//   CHARGING             the battery rises, up to 100 %
//   anything else        unchanged
//
// A battery level set in the Simulation Lab is applied at once by the override node, not here.
/* @include common */
const cfg = global.get('cfg');
const r = flow.get('robot');
if (!cfg || !r) { return null; }
if (msg.event !== 'TICK') { return msg; }

const b = cfg.battery;
if (r.state === 'CHARGING') {
    r.battery = Math.min(100, r.battery + b.chargePerTick);
} else if (r.state === 'MOVING' || r.state === 'RETURNING') {
    r.battery = Math.max(0, r.battery - (r.lowBatt ? b.lowReturnDrainPerTick : b.drainPerTick));
}

flow.set('robot', r);
const pct = Math.round(r.battery);
node.status({ fill: levelBattery(cfg, pct) === 'NORMAL' ? 'green' : (levelBattery(cfg, pct) === 'WARNING' ? 'yellow' : 'red'), shape: 'dot', text: 'battery ' + pct + '% (' + r.state + ')' });
return msg;
