'use strict';
/**
 * Mutation check: proves the unit tests can actually fail.
 * For each mutation it edits ONE rule in a function-node source file, runs the unit tests, and expects them to go red.
 * The original file is always restored afterwards. A mutation that the tests do not catch ("survived") is reported
 * and makes the script exit with code 1.
 *
 *   node test/mutation/run.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const F = (name) => path.join(ROOT, 'src', 'functions', `${name}.js`);
const LIB = path.join(ROOT, 'src', 'lib', 'common.js');

const MUTATIONS = [
  // ---- threshold boundaries ------------------------------------------------------------------------------------
  { name: 'gas CRITICAL boundary: >= 70 becomes > 70', file: LIB, find: 'g >= c.gas.critAtOrAbove', repl: 'g > c.gas.critAtOrAbove' },
  { name: 'gas WARNING boundary: >= 50 becomes > 50', file: LIB, find: 'g >= c.gas.warnAtOrAbove', repl: 'g > c.gas.warnAtOrAbove' },
  { name: 'temperature CRITICAL boundary: > 65 becomes >= 65', file: LIB, find: 't > c.temperature.critAbove', repl: 't >= c.temperature.critAbove' },
  { name: 'temperature WARNING boundary: > 50 becomes >= 50', file: LIB, find: 't > c.temperature.warnAbove', repl: 't >= c.temperature.warnAbove' },
  { name: 'battery return boundary: <= 20 becomes < 20', file: LIB, find: 'b <= c.battery.returnAtOrBelow', repl: 'b < c.battery.returnAtOrBelow' },
  { name: 'battery warning boundary: <= 30 becomes < 30', file: LIB, find: 'b <= c.battery.warnAtOrBelow', repl: 'b < c.battery.warnAtOrBelow' },
  // ---- latches and safety rules ---------------------------------------------------------------------------------
  { name: 'low-battery lock released at 30 instead of ABOVE 30', file: F('robot-04-safety-monitor'), find: 'batt > cfg.battery.resumeAbove', repl: 'batt >= cfg.battery.resumeAbove' },
  { name: 'low-battery lock released anywhere, not only while docked/charging', file: F('robot-04-safety-monitor'), find: "r.lowBatt && r.activity === 'DOCKED' &&", repl: 'r.lowBatt &&' },
  { name: 'obstacle no longer halts the robot', file: F('robot-04-safety-monitor'), find: 'r.paused = true;\n    r.haltCause = \'OBSTACLE\';', repl: 'r.haltCause = \'OBSTACLE\';' },
  { name: 'emergency latch never set', file: F('robot-04-safety-monitor'), find: 'if (!r.emergency && criticalNow) {', repl: 'if (false) {' },
  { name: 'RESET accepted even while the sensor is still critical', file: F('robot-05-command-gate'), find: '} else if (sf.criticalNow) {', repl: '} else if (false) {' },
  { name: 'GO can override an EMERGENCY HALT', file: F('robot-05-command-gate'), find: "if (r.emergency) {\n            reject('EMERGENCY HALT is active. Clear the hazard", repl: "if (false) {\n            reject('EMERGENCY HALT is active. Clear the hazard" },
  { name: 'GO can override the low-battery return', file: F('robot-05-command-gate'), find: '} else if (r.lowBatt) {\n            reject(\'Low-battery return is in progress', repl: '} else if (false) {\n            reject(\'Low-battery return is in progress' },
  { name: 'GO can override an obstacle', file: F('robot-05-command-gate'), find: '} else if (sf.obstacle) {\n            reject(\'Obstacle still detected', repl: '} else if (false) {\n            reject(\'Obstacle still detected' },
  { name: 'STOP allowed during the low-battery return', file: F('robot-05-command-gate'), find: '} else if (r.lowBatt) {\n            reject(\'The low-battery return cannot be overridden', repl: '} else if (false) {\n            reject(\'The low-battery return cannot be overridden' },
  { name: 'RESET leaves the robot MOVING instead of HALTED', file: F('robot-05-command-gate'), find: "r.emergency = null; r.paused = true; r.haltCause = 'RESET';", repl: "r.emergency = null; r.paused = false; r.haltCause = null;" },
  // ---- state machine priority ----------------------------------------------------------------------------------
  { name: 'priority swapped: low battery beats emergency', file: F('robot-06-navigation-state-machine'), find: 'if (r.emergency) {\n    state = \'EMERGENCY HALT\';', repl: 'if (r.emergency && !r.lowBatt) {\n    state = \'EMERGENCY HALT\';' },
  { name: 'priority swapped: obstacle/pause beats low battery', file: F('robot-06-navigation-state-machine'), find: '} else if (r.lowBatt) {\n    if (r.p > 0)', repl: '} else if (r.lowBatt && !r.paused) {\n    if (r.p > 0)' },
  { name: 'robot keeps moving during EMERGENCY HALT', file: F('robot-06-navigation-state-machine'), find: 'if (tick && !r.emergency) {', repl: 'if (tick) {' },
  { name: 'robot keeps moving while HALTED', file: F('robot-06-navigation-state-machine'), find: '} else if (!r.paused) {\n        switch', repl: '} else if (true) {\n        switch' },
  { name: 'docking does not clear the pause/halt latch', file: F('robot-06-navigation-state-machine'), find: 'r.paused = false; r.haltCause = null;\n}', repl: '}' },
  { name: 'inspection takes no time', file: F('robot-06-navigation-state-machine'), find: "r.activity = 'INSPECT'; r.inspectLeft = I;", repl: "r.activity = 'INSPECT'; r.inspectLeft = 1;" },
  // ---- battery & sensors ----------------------------------------------------------------------------------------
  { name: 'battery does not drain while moving', file: F('robot-03-battery-model'), find: 'r.battery = Math.max(0, r.battery - (r.lowBatt ? b.lowReturnDrainPerTick : b.drainPerTick));', repl: '' },
  { name: 'battery does not charge', file: F('robot-03-battery-model'), find: 'r.battery = Math.min(100, r.battery + b.chargePerTick);', repl: '' },
  { name: 'battery drains while INSPECTING too', file: F('robot-03-battery-model'), find: "r.state === 'MOVING' || r.state === 'RETURNING'", repl: "r.state === 'MOVING' || r.state === 'RETURNING' || r.state === 'INSPECTING'" },
  { name: 'gas readings never change (constant value every cycle)', file: F('robot-02-sensor-generator'), find: 's.gas = Math.round(clamp(s.gas + (target - s.gas) * (leak ? 0.5 : 0.25) + gauss() * 1.8, lo, hi));', repl: 's.gas = s.gas;' },
  { name: 'manual override is not held (reverts after one tick)', file: F('robot-02-sensor-generator'), find: 'if (ovr.gas !== null) {\n    s.gas = ovr.gas;', repl: 'if (false) {\n    s.gas = ovr.gas;' },
  // ---- messages --------------------------------------------------------------------------------------------------
  { name: 'telemetry location missing', file: F('robot-07-build-messages'), find: '    location: here.name,\n    state: r.state, // each sample', repl: '    state: r.state, // each sample' },
  { name: 'obstacle status text changed', file: F('robot-06-navigation-state-machine'), find: "reason = 'OBSTACLE DETECTED'", repl: "reason = 'BLOCKED'" }
];

function runTests() {
  const res = spawnSync(process.execPath, ['--test', 'test/unit/robot.test.js'], { cwd: ROOT, encoding: 'utf8' });
  return res.status === 0;
}

let survived = 0;
let invalid = 0;
console.log(`Baseline (unmodified code): ${runTests() ? 'tests pass' : 'TESTS ALREADY FAIL - fix them first'}`);
if (!runTests()) process.exit(2);

for (const m of MUTATIONS) {
  const original = fs.readFileSync(m.file, 'utf8');
  const normalised = original.replace(/\r\n/g, '\n');
  if (!normalised.includes(m.find)) {
    console.log(`  ?  INVALID mutation (text not found): ${m.name}`);
    invalid++;
    continue;
  }
  try {
    fs.writeFileSync(m.file, normalised.replace(m.find, m.repl));
    const passed = runTests();
    if (passed) { console.log(`  X  SURVIVED : ${m.name}`); survived++; } else { console.log(`  ok killed   : ${m.name}`); }
  } finally {
    fs.writeFileSync(m.file, original);
  }
}
console.log(`\n${MUTATIONS.length - survived - invalid}/${MUTATIONS.length} mutations killed, ${survived} survived, ${invalid} invalid.`);
process.exit(survived || invalid ? 1 : 0);
