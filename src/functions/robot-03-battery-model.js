// BATTERY MODEL  (drain while moving, charge while docked)
// Runs on every simulation TICK, using the state the robot was in at the end of the previous tick:
//   MOVING / RETURNING -> battery falls   (gentler during the automatic low-battery return)
//   CHARGING           -> battery rises   (capped at 100 %)
//   anything else      -> unchanged       (INSPECTING, HALTED and EMERGENCY HALT do not use the drive motors)
// A battery level typed into the Simulation Lab is applied immediately by the override node, not here.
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
