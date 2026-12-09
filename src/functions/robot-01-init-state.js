// Initialize robot state
// Runs once at deploy. Creates the object that describes the robot and its surroundings (flow context "robot"). Every other
// robot node reads and updates it. The Simulation Lab "Reset simulation" button builds the same object again.
//
//   activity : DOCKED, TRAVEL, INSPECT or RETURN. What the robot is doing; the published state is derived from it
//   p, dir   : position along the route in ticks (0 is Station A, 3 x legTicks is Station D) and the last direction
//   target   : next station to inspect (1 is B, 2 is C, 3 is D, 4 means the route is complete)
//   homing   : null, 'HOME' (operator command) or 'ROUTE_COMPLETE' (finished D, driving back to A)
//   paused   : true after STOP, an obstacle or RESET; the robot stays HALTED until the operator sends GO
//   emergency: null, or {cause, station, value}. Set by a critical gas or temperature reading, cleared only by a valid RESET
//   lowBatt  : set at battery 20 % or less, released above 30 % while charging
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
