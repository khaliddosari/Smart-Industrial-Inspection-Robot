// Telemetry link watchdog (every second)
// If no telemetry arrives for more than cfg.link.watchdogSec seconds the link is marked LOST, so the operator never looks at
// frozen numbers that seem live. Alert Logic raises a critical "link lost" alert and resolves it when telemetry resumes.
//   output 1  Alert Logic        output 2  Compose Dashboard View
const cfg = global.get('cfg');
const cc = flow.get('cc');
if (!cfg || !cc) { return null; }

const now = Date.now();
const limit = cfg.link.watchdogSec;
let changed = false;

if (cc.telTs === null) {
    // never heard from the robot since the control center started
    if ((now - cc.startedAt) / 1000 > limit * 2 && cc.link.status !== 'LOST') {
        cc.link = { status: 'LOST', since: now };
        changed = true;
    }
} else if ((now - cc.telTs) / 1000 > limit && cc.link.status === 'OK') {
    cc.link = { status: 'LOST', since: now };
    changed = true;
}

flow.set('cc', cc);
const lost = cc.link.status === 'LOST';
node.status({ fill: lost ? 'red' : (cc.link.status === 'OK' ? 'green' : 'yellow'), shape: 'dot', text: 'link ' + cc.link.status });

// While LOST keep refreshing the dashboard so the "no telemetry for N s" counter runs.
return [changed ? { event: 'link' } : null, (changed || lost) ? { event: 'link' } : null];
