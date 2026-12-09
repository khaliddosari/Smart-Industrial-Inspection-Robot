// INITIALIZE ROBOT STATE
// Runs once at deploy (Inject "Start robot"). Creates the single object that describes the robot and its environment; every
// other robot-side node reads and updates it through flow context ("robot"). The Simulation Lab "Reset simulation" button
// builds the same object again (via the Apply Manual Overrides node).
//
//   activity : DOCKED | TRAVEL | INSPECT | RETURN       what the robot is doing (the published STATE is derived from it)
//   p, dir   : position along the route in ticks (0 = Station A, 3 x legTicks = Station D) and last direction
//   target   : next station index to inspect (1 = B, 2 = C, 3 = D, 4 = route complete)
//   homing   : null | 'HOME' (operator command) | 'ROUTE_COMPLETE' (finished D, driving back to A)
//   paused   : true after STOP / obstacle / RESET - the robot stays HALTED until the operator sends GO
//   emergency: null or {cause, station, value}  latched by a CRITICAL gas / temperature reading, cleared only by a valid RESET
//   lowBatt  : latched when battery <= 20 %, released when the battery exceeds 30 % while charging
const cfg = global.get('cfg');
if (!cfg) {
    node.status({ fill: 'yellow', shape: 'ring', text: 'waiting for configuration' });
    return null;
}
/* @include robot-init */
const robot = newRobot(cfg);
flow.set('robot', robot);

node.status({ fill: 'green', shape: 'dot', text: 'robot ready at Station A, battery ' + robot.battery + '%' });
msg.event = 'INIT';
msg.payload = 'robot initialised';
return msg;
