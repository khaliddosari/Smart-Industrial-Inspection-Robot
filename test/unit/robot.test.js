'use strict';
/**
 * Unit tests for the robot / environment side. Each test names the section of the course spec it checks.
 * They run the real function-node files through test/helpers/robot-rig.js (no Node-RED process needed).
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { RobotRig } = require('../helpers/robot-rig');

const STATES = ['MOVING', 'INSPECTING', 'HALTED', 'EMERGENCY HALT', 'RETURNING', 'CHARGING'];

let rig;
beforeEach(() => { rig = new RobotRig(); });
afterEach(() => { rig.dispose(); });

/** drive the robot until it is INSPECTING at the given station */
function goTo(station) {
  rig.cmd('GO');
  return rig.until((r) => r.state.state === 'INSPECTING' && r.state.location === station);
}

describe('Section 3 - inspection route', () => {
  it('starts docked at Station A in CHARGING and charges while waiting for GO', () => {
    assert.equal(rig.state.state, 'CHARGING');
    assert.equal(rig.state.location, 'Station A');
    const before = rig.tel.battery;
    rig.tick();
    assert.equal(rig.tel.battery, before + 2);
    assert.equal(rig.state.state, 'CHARGING');
  });

  it('follows A -> B -> C -> D, inspects at each station, returns to A and docks', () => {
    rig.cmd('GO');
    const seen = [];
    let guard = 0;
    while (!(rig.state.state === 'CHARGING' && guard > 0) && guard++ < 300) {
      const key = `${rig.state.state}@${rig.state.location}`;
      if (seen[seen.length - 1] !== key) seen.push(key);
      rig.tick();
    }
    seen.push(`${rig.state.state}@${rig.state.location}`);
    const order = (s) => seen.indexOf(s);
    // visited in route order
    assert.ok(order('INSPECTING@Station B') > -1 && order('INSPECTING@Station C') > order('INSPECTING@Station B'));
    assert.ok(order('INSPECTING@Station D') > order('INSPECTING@Station C'));
    assert.ok(order('RETURNING@Station D') > order('INSPECTING@Station D'));
    assert.equal(seen[seen.length - 1], 'CHARGING@Station A');
    assert.equal(rig.state.missions_completed, 1);
    // every state published along the way is one of the six legal states
    for (const rec of rig.published) assert.ok(STATES.includes(rec.state.state), rec.state.state);
  });

  it('after the route the robot returns to Station A (RETURNING), then CHARGES', () => {
    goTo('Station D');
    const back = rig.untilState('RETURNING');
    assert.equal(back.state.reason, 'ROUTE COMPLETE');
    rig.untilState('CHARGING');
    assert.equal(rig.state.location, 'Station A');
  });

  it('location is always one of the four stations and state telemetry carries it', () => {
    rig.cmd('GO');
    for (let i = 0; i < 80; i++) {
      const rec = rig.tick();
      assert.match(rec.telemetry.location, /^Station [ABCD]$/);
      assert.equal(rec.telemetry.location, rec.state.location);
    }
  });

  it('GO starts the route, STOP pauses it at the current location, GO resumes it', () => {
    goTo('Station B');
    rig.until((r) => r.state.state === 'MOVING'); // leaving B
    rig.tick();
    const posBefore = rig.state.route.position;
    const stopped = rig.cmd('STOP');
    assert.equal(stopped.state.state, 'HALTED');
    assert.equal(stopped.state.reason, 'OPERATOR STOP');
    rig.ticks(10);
    assert.equal(rig.state.route.position, posBefore, 'robot must not move while HALTED');
    assert.equal(rig.state.state, 'HALTED');
    const resumed = rig.cmd('GO');
    assert.equal(resumed.state.last_command.result, 'ACCEPTED');
    assert.equal(resumed.state.state, 'MOVING');
    rig.until((r) => r.state.state === 'INSPECTING');
    assert.equal(rig.state.location, 'Station C');
  });

  it('HOME sends the robot back to Station A (RETURNING) and it docks and charges', () => {
    goTo('Station C');
    rig.until((r) => r.state.state === 'MOVING');
    const res = rig.cmd('HOME');
    assert.equal(res.state.state, 'RETURNING');
    assert.equal(res.state.reason, 'HOME COMMAND');
    rig.untilState('CHARGING');
    assert.equal(rig.state.location, 'Station A');
  });

  it('GO while returning on HOME cancels the return and resumes the route toward the next station', () => {
    goTo('Station B');
    rig.until((r) => r.state.state === 'MOVING');
    rig.ticks(2);
    rig.cmd('HOME');
    rig.ticks(2);
    const res = rig.cmd('GO');
    assert.equal(res.state.last_command.result, 'ACCEPTED');
    assert.equal(res.state.state, 'MOVING');
    rig.until((r) => r.state.state === 'INSPECTING');
    assert.equal(rig.state.location, 'Station C');
  });
});

describe('Section 4 - sensor simulation', () => {
  it('sensor values vary from cycle to cycle and stay in the NORMAL band during normal operation', () => {
    rig.cmd('GO');
    const temps = new Set();
    const gases = new Set();
    for (let i = 0; i < 40; i++) {
      const t = rig.tick().telemetry;
      temps.add(t.temperature);
      gases.add(t.gas);
      assert.ok(t.temperature >= 20 && t.temperature <= 50, `temperature ${t.temperature} left the NORMAL band`);
      assert.ok(t.gas >= 0 && t.gas < 50, `gas ${t.gas} left the NORMAL band`);
      assert.equal(typeof t.obstacle, 'boolean');
    }
    assert.ok(temps.size >= 25, `temperature produced only ${temps.size} distinct values in 40 cycles`);
    assert.ok(gases.size >= 8, `gas produced only ${gases.size} distinct values in 40 cycles`);
  });

  it('telemetry payload has the documented shape', () => {
    const t = rig.tick().telemetry;
    for (const key of ['temperature', 'gas', 'battery', 'obstacle', 'location']) assert.ok(key in t, `missing ${key}`);
    assert.equal(typeof t.temperature, 'number');
    assert.equal(typeof t.gas, 'number');
    assert.equal(typeof t.battery, 'number');
  });

  it('4.1 temperature: NORMAL <= 50, WARNING 50..65, CRITICAL > 65 (boundaries)', () => {
    const cases = [[49.9, 'NORMAL'], [50, 'NORMAL'], [50.1, 'WARNING'], [58, 'WARNING'], [65, 'WARNING'], [65.1, 'CRITICAL'], [80, 'CRITICAL']];
    for (const [value, level] of cases) {
      rig.dispose(); rig = new RobotRig();
      rig.cmd('GO');
      const rec = rig.override({ temperature: value });
      assert.equal(rec.msg.safety.levels.temperature, level, `temperature ${value}`);
      assert.equal(rec.state.state === 'EMERGENCY HALT', level === 'CRITICAL', `halt expected only when CRITICAL (temperature ${value})`);
    }
  });

  it('4.2 gas: NORMAL 0-49, WARNING 50-69, CRITICAL >= 70 (boundaries)', () => {
    const cases = [[0, 'NORMAL'], [49, 'NORMAL'], [50, 'WARNING'], [69, 'WARNING'], [70, 'CRITICAL'], [75, 'CRITICAL']];
    for (const [value, level] of cases) {
      rig.dispose(); rig = new RobotRig();
      rig.cmd('GO');
      const rec = rig.override({ gas: value });
      assert.equal(rec.msg.safety.levels.gas, level, `gas ${value}`);
      assert.equal(rec.state.state === 'EMERGENCY HALT', level === 'CRITICAL', `halt expected only when CRITICAL (gas ${value})`);
    }
  });

  it('WARNING-level readings do not stop the robot', () => {
    goTo('Station B');
    rig.override({ gas: 55 });
    rig.override({ temperature: 58 });
    rig.ticks(3);
    assert.notEqual(rig.state.state, 'EMERGENCY HALT');
    assert.ok(['MOVING', 'INSPECTING'].includes(rig.state.state), rig.state.state);
  });

  it('manual overrides are pinned (held exactly) until released, then sensors return to automatic values', () => {
    rig.override({ gas: 33 });
    for (let i = 0; i < 6; i++) assert.equal(rig.tick().telemetry.gas, 33);
    rig.override({ gas: null });
    const values = new Set();
    for (let i = 0; i < 12; i++) values.add(rig.tick().telemetry.gas);
    assert.ok(values.size > 1, 'gas should vary again once released');
    rig.override({ temperature: 44.4, obstacle: false });
    rig.override({ auto: true });
    assert.deepEqual([rig.robot.ovr.temperature, rig.robot.ovr.gas, rig.robot.ovr.obstacle], [null, null, null]);
  });

  it('Simulation Lab reset puts the robot back at Station A, CHARGING, with every override released', () => {
    goTo('Station C');
    rig.override({ gas: 80 });
    rig.override({ hazards: true });
    assert.equal(rig.state.state, 'EMERGENCY HALT');
    const rec = rig.override({ reset: true });
    assert.equal(rec.state.state, 'CHARGING');
    assert.equal(rec.state.location, 'Station A');
    assert.equal(rec.state.emergency, null);
    assert.equal(rec.state.last_command, null);
    assert.deepEqual([rig.robot.ovr.gas, rig.robot.ovr.hazards, rig.robot.battery], [null, false, 60]);
    assert.equal(rig.cmd('GO').state.state, 'MOVING', 'fully operational again');
  });

  it('random hazard events (Simulation Lab switch) eventually raise warnings / emergencies and the robot reacts', () => {
    rig.override({ hazards: true });
    let sawWarning = false;
    let sawEmergency = false;
    let sawObstacle = false;
    for (let i = 0; i < 1500 && !(sawWarning && sawEmergency && sawObstacle); i++) {
      const rec = rig.tick();
      const lv = rec.msg.safety.levels;
      if (lv.gas === 'WARNING' || lv.temperature === 'WARNING') sawWarning = true;
      if (rec.state.state === 'EMERGENCY HALT') {
        sawEmergency = true;
        // the operator clears the incident: wait for the event to end, RESET, then send the robot on again
        rig.override({ hazards: false });
        rig.override({ auto: true });
        assert.equal(rig.cmd('RESET').state.last_command.result, 'ACCEPTED');
        rig.cmd('GO');
        rig.override({ hazards: true });
      }
      if (rec.state.state === 'HALTED' && rec.state.reason === 'OBSTACLE DETECTED') {
        sawObstacle = true;
        assert.equal(rec.telemetry.obstacle, true);
        rig.override({ hazards: false });
        rig.override({ auto: true });
        rig.cmd('GO');
        rig.override({ hazards: true });
      }
    }
    assert.ok(sawWarning, 'no warning event');
    assert.ok(sawEmergency, 'no emergency event');
    assert.ok(sawObstacle, 'no obstacle event');
  });
});

describe('Section 4.2 / 5 - critical gas and temperature -> EMERGENCY HALT', () => {
  it('critical gas at Station C: EMERGENCY HALT, movement stops, station recorded', () => {
    goTo('Station C');
    const posBefore = rig.state.route.position;
    const rec = rig.override({ gas: 76 });
    assert.equal(rec.state.state, 'EMERGENCY HALT');
    assert.equal(rec.state.emergency.cause, 'GAS');
    assert.equal(rec.state.emergency.station, 'Station C');
    assert.equal(rec.state.emergency.value, 76);
    assert.match(rec.state.status_text, /^EMERGENCY HALT — CRITICAL GAS AT STATION C$/);
    rig.ticks(12);
    assert.equal(rig.state.route.position, posBefore, 'normal movement must stop');
    assert.equal(rig.state.state, 'EMERGENCY HALT');
  });

  it('critical temperature: EMERGENCY HALT with cause TEMPERATURE', () => {
    goTo('Station B');
    const rec = rig.override({ temperature: 70 });
    assert.equal(rec.state.state, 'EMERGENCY HALT');
    assert.equal(rec.state.emergency.cause, 'TEMPERATURE');
  });

  it('the emergency is latched: bringing the reading back to normal does NOT clear it', () => {
    goTo('Station C');
    rig.override({ gas: 80 });
    rig.override({ gas: 20 });
    rig.ticks(5);
    assert.equal(rig.state.state, 'EMERGENCY HALT');
  });

  it('GO cannot override an EMERGENCY HALT (rejected, state unchanged)', () => {
    goTo('Station C');
    rig.override({ gas: 80 });
    const rec = rig.cmd('GO');
    assert.equal(rec.state.last_command.result, 'REJECTED');
    assert.match(rec.state.last_command.reason, /EMERGENCY HALT/);
    assert.equal(rec.state.state, 'EMERGENCY HALT');
    rig.override({ gas: 20 });
    assert.equal(rig.cmd('GO').state.state, 'EMERGENCY HALT', 'still locked even after the gas is normal');
  });

  it('RESET is refused while the critical condition is still present', () => {
    goTo('Station C');
    rig.override({ gas: 76 });
    const rec = rig.cmd('RESET');
    assert.equal(rec.state.last_command.result, 'REJECTED');
    assert.match(rec.state.last_command.reason, /gas 76/);
    assert.equal(rec.state.state, 'EMERGENCY HALT');
  });

  it('RESET is accepted only once the reading is below the critical threshold (69 is below 70)', () => {
    goTo('Station C');
    rig.override({ gas: 76 });
    rig.override({ gas: 69 });
    const rec = rig.cmd('RESET');
    assert.equal(rec.state.last_command.result, 'ACCEPTED');
    assert.equal(rec.state.state, 'HALTED');
    assert.equal(rec.state.reason, 'EMERGENCY CLEARED, AWAITING GO');
    assert.equal(rec.state.emergency, null);
  });

  it('with both gas and temperature critical, RESET needs BOTH to be below their thresholds', () => {
    goTo('Station C');
    rig.override({ gas: 76 });
    rig.override({ temperature: 70 });
    rig.override({ gas: 20 });
    assert.equal(rig.cmd('RESET').state.last_command.result, 'REJECTED');
    rig.override({ temperature: 40 });
    assert.equal(rig.cmd('RESET').state.last_command.result, 'ACCEPTED');
  });

  it('after RESET the robot stays HALTED (position kept) and resumes the route on GO', () => {
    goTo('Station C');
    rig.override({ gas: 76 });
    rig.override({ gas: 20 });
    rig.cmd('RESET');
    rig.ticks(4);
    assert.equal(rig.state.state, 'HALTED');
    assert.equal(rig.state.location, 'Station C');
    const rec = rig.cmd('GO');
    assert.equal(rec.state.last_command.result, 'ACCEPTED');
    rig.until((r) => r.state.state === 'INSPECTING' && r.state.location === 'Station D');
  });

  it('RESET with no emergency active is rejected', () => {
    const rec = rig.cmd('RESET');
    assert.equal(rec.state.last_command.result, 'REJECTED');
    assert.match(rec.state.last_command.reason, /No EMERGENCY HALT/);
  });

  it('HOME and STOP are rejected during an EMERGENCY HALT', () => {
    goTo('Station B');
    rig.override({ gas: 90 });
    assert.equal(rig.cmd('HOME').state.last_command.result, 'REJECTED');
    assert.equal(rig.cmd('STOP').state.last_command.result, 'REJECTED');
    assert.equal(rig.state.state, 'EMERGENCY HALT');
  });

  it('an emergency can start while the robot is mid-leg and keeps that position', () => {
    rig.cmd('GO');
    rig.ticks(2); // two ticks into the A->B leg
    const pos = rig.state.route.position;
    assert.equal(pos, 2);
    rig.override({ gas: 99 });
    rig.ticks(5);
    assert.equal(rig.state.route.position, pos);
    assert.equal(rig.state.location, 'Station A', 'location = last station passed');
  });
});

describe('Section 4.3 - obstacle', () => {
  it('obstacle while MOVING: robot stops and reports exactly "HALTED — OBSTACLE DETECTED"', () => {
    rig.cmd('GO');
    rig.ticks(2);
    const pos = rig.state.route.position;
    const rec = rig.override({ obstacle: true });
    assert.equal(rec.state.state, 'HALTED');
    assert.equal(rec.state.status_text, 'HALTED — OBSTACLE DETECTED');
    rig.ticks(6);
    assert.equal(rig.state.route.position, pos);
  });

  it('obstacle while INSPECTING also halts the robot', () => {
    goTo('Station B');
    assert.equal(rig.override({ obstacle: true }).state.status_text, 'HALTED — OBSTACLE DETECTED');
  });

  it('GO and HOME are rejected while the obstacle is still there', () => {
    rig.cmd('GO'); rig.ticks(2);
    rig.override({ obstacle: true });
    const go = rig.cmd('GO');
    assert.equal(go.state.last_command.result, 'REJECTED');
    assert.match(go.state.last_command.reason, /Obstacle/);
    assert.equal(rig.cmd('HOME').state.last_command.result, 'REJECTED');
    assert.equal(rig.state.state, 'HALTED');
  });

  it('when the obstacle clears the robot stays HALTED until the operator sends GO', () => {
    rig.cmd('GO'); rig.ticks(2);
    rig.override({ obstacle: true });
    rig.override({ obstacle: false });
    rig.ticks(4);
    assert.equal(rig.state.state, 'HALTED');
    assert.equal(rig.state.reason, 'OBSTACLE CLEARED, AWAITING GO');
    const rec = rig.cmd('GO');
    assert.equal(rec.state.last_command.result, 'ACCEPTED');
    assert.equal(rec.state.state, 'MOVING');
  });

  it('obstacle outranks nothing above it: EMERGENCY HALT stays EMERGENCY HALT', () => {
    goTo('Station C');
    rig.override({ gas: 80 });
    const rec = rig.override({ obstacle: true });
    assert.equal(rec.state.state, 'EMERGENCY HALT');
  });
});

describe('Section 4.4 - battery', () => {
  it('battery decreases while moving, holds while inspecting and rises while charging', () => {
    rig.override({ battery: 80 });
    rig.cmd('GO');
    const b0 = rig.tel.battery;
    rig.tick(); rig.tick();
    assert.equal(rig.tel.battery, b0 - 2, 'drains 1 % per tick while MOVING');
    rig.until((r) => r.state.state === 'INSPECTING');
    const bi = rig.tel.battery;
    rig.ticks(3);
    assert.equal(rig.tel.battery, bi, 'no drain while INSPECTING');
    rig.cmd('HOME');
    rig.untilState('CHARGING');
    const bc = rig.tel.battery;
    rig.ticks(3);
    assert.equal(rig.tel.battery, Math.min(100, bc + 6), 'charges 2 % per tick');
  });

  it('battery is capped at 100 % while charging', () => {
    rig.ticks(40);
    assert.equal(rig.tel.battery, 100);
    assert.equal(rig.state.reason, 'FULLY CHARGED, AWAITING GO');
    assert.equal(rig.state.state, 'CHARGING');
  });

  it('thresholds: > 30 NORMAL, 21-30 WARNING (robot keeps working), <= 20 CRITICAL (boundaries)', () => {
    const cases = [[31, 'NORMAL'], [30, 'WARNING'], [21, 'WARNING'], [20, 'CRITICAL'], [5, 'CRITICAL']];
    for (const [value, level] of cases) {
      rig.dispose(); rig = new RobotRig();
      goTo('Station B');
      const rec = rig.override({ battery: value });
      assert.equal(rec.msg.safety.levels.battery, level, `battery ${value}`);
      assert.equal(rec.state.state === 'RETURNING' && rec.state.low_battery_lock, value <= 20, `auto-return expected only at <= 20 % (battery ${value})`);
    }
  });

  it('battery <= 20 %: abort inspection, ignore GO, return to Station A, then CHARGING', () => {
    goTo('Station B');
    const rec = rig.override({ battery: 18 });
    assert.equal(rec.state.state, 'RETURNING');
    assert.equal(rec.state.status_text, 'RETURNING — LOW BATTERY AUTO RETURN TO BASE');
    const go = rig.cmd('GO');
    assert.equal(go.state.last_command.result, 'REJECTED');
    assert.match(go.state.last_command.reason, /ignored/);
    assert.equal(go.state.state, 'RETURNING');
    rig.untilState('CHARGING');
    assert.equal(rig.state.location, 'Station A');
    assert.equal(rig.state.low_battery_lock, true);
  });

  it('the operator cannot override the low-battery return (STOP and HOME do not change it)', () => {
    goTo('Station C');
    rig.override({ battery: 15 });
    assert.equal(rig.cmd('STOP').state.last_command.result, 'REJECTED');
    assert.equal(rig.state.state, 'RETURNING');
    const home = rig.cmd('HOME');
    assert.equal(home.state.state, 'RETURNING');
  });

  it('GO stays ignored while charging until the battery EXCEEDS 30 %, then the robot is NORMAL and GO works', () => {
    goTo('Station B');
    rig.override({ battery: 18 });
    rig.untilState('CHARGING');
    // charge in steps of 2 from wherever it is
    rig.override({ battery: 28 });
    assert.equal(rig.cmd('GO').state.last_command.result, 'REJECTED');
    rig.override({ battery: 30 });
    assert.equal(rig.cmd('GO').state.last_command.result, 'REJECTED', '30 % is not "exceeds 30 %"');
    assert.equal(rig.state.low_battery_lock, true);
    rig.tick(); // 32 %
    assert.equal(rig.tel.battery, 32);
    assert.equal(rig.state.low_battery_lock, false);
    const rec = rig.cmd('GO');
    assert.equal(rec.state.last_command.result, 'ACCEPTED');
    assert.equal(rec.state.state, 'MOVING');
  });

  it('the low-battery lock is released only while docked and charging: topping the battery up mid-return does not cancel the return', () => {
    goTo('Station C');
    rig.override({ battery: 18 });
    assert.equal(rig.state.state, 'RETURNING');
    rig.override({ battery: 90 }); // the battery is "fixed" while the robot is still driving back
    assert.equal(rig.state.state, 'RETURNING');
    assert.equal(rig.state.low_battery_lock, true);
    rig.ticks(3);
    assert.equal(rig.state.state, 'RETURNING');
    rig.untilState('CHARGING');
    rig.tick(); // first tick docked: the monitor now sees battery > 30 % while charging
    assert.equal(rig.state.low_battery_lock, false);
    assert.equal(rig.cmd('GO').state.last_command.result, 'ACCEPTED');
  });

  it('a STOP that was in force when the low-battery return took over does not come back after docking', () => {
    goTo('Station B');
    rig.cmd('STOP');
    assert.equal(rig.state.state, 'HALTED');
    rig.override({ battery: 15 });
    assert.equal(rig.state.state, 'RETURNING', 'low battery outranks the operator STOP');
    rig.untilState('CHARGING');
    rig.override({ battery: 50 });
    rig.tick();
    assert.equal(rig.state.state, 'CHARGING', 'docking cleared the old STOP');
    assert.equal(rig.cmd('GO').state.last_command.result, 'ACCEPTED');
  });

  it('an aborted inspection restarts as a fresh route from Station B after recharging', () => {
    goTo('Station C');
    rig.override({ battery: 19 });
    rig.untilState('CHARGING');
    rig.override({ battery: 40 });
    rig.tick();
    rig.cmd('GO');
    assert.equal(rig.state.heading, 'Station B');
  });

  it('low-battery return uses the gentler 0.5 %/tick drain (normal driving uses 1 %/tick) and still reaches the dock', () => {
    goTo('Station D');
    rig.override({ battery: 20 });
    rig.tick();
    assert.equal(rig.robot.battery, 19.5);
    rig.tick();
    assert.equal(rig.robot.battery, 19);
    rig.untilState('CHARGING');
    assert.ok(rig.robot.battery > 0);
    assert.equal(rig.state.location, 'Station A');
    // the whole D -> A trip is 12 ticks: it cost 6 % (not 12 %), and charging starts on the tick AFTER docking
    assert.equal(rig.robot.battery, 14);
  });

  it('battery never leaves 0..100', () => {
    rig.override({ battery: 150 });
    assert.equal(rig.tel.battery, 100);
    rig.override({ battery: -20 });
    assert.equal(rig.tel.battery, 0);
  });

  it('battery warning (21-30 %) does not interrupt the mission', () => {
    goTo('Station B');
    rig.override({ battery: 27 });
    rig.ticks(3);
    assert.notEqual(rig.state.state, 'RETURNING');
    assert.ok(['MOVING', 'INSPECTING'].includes(rig.state.state));
  });
});

describe('Section 5 - safety priority: EMERGENCY HALT > LOW BATTERY RETURN > OBSTACLE > OPERATOR COMMANDS', () => {
  it('emergency beats low battery: RETURNING becomes EMERGENCY HALT; after RESET the low-battery return resumes', () => {
    goTo('Station C');
    rig.override({ battery: 18 });
    rig.tick();
    assert.equal(rig.state.state, 'RETURNING');
    assert.equal(rig.override({ gas: 80 }).state.state, 'EMERGENCY HALT');
    rig.ticks(3);
    assert.equal(rig.state.state, 'EMERGENCY HALT');
    rig.override({ gas: 10 });
    const reset = rig.cmd('RESET');
    assert.equal(reset.state.last_command.result, 'ACCEPTED');
    assert.equal(reset.state.state, 'RETURNING', 'the next-highest priority (low battery) takes over, not an idle HALTED');
    rig.untilState('CHARGING');
  });

  it('low battery beats an obstacle: the robot keeps returning to the dock', () => {
    goTo('Station B');
    rig.override({ battery: 18 });
    rig.override({ obstacle: true });
    assert.equal(rig.state.state, 'RETURNING');
    rig.untilState('CHARGING');
    assert.equal(rig.state.location, 'Station A');
  });

  it('low battery overrides an obstacle halt that was already in force', () => {
    rig.cmd('GO'); rig.ticks(2);
    rig.override({ obstacle: true });
    assert.equal(rig.state.state, 'HALTED');
    rig.override({ battery: 10 });
    assert.equal(rig.state.state, 'RETURNING');
  });

  it('obstacle beats operator commands (GO rejected) and an obstacle halt cannot be overridden by HOME', () => {
    rig.cmd('GO'); rig.ticks(2);
    rig.override({ obstacle: true });
    assert.equal(rig.cmd('GO').state.last_command.result, 'REJECTED');
    assert.equal(rig.cmd('HOME').state.last_command.result, 'REJECTED');
  });

  it('exactly one of the six legal states is published at all times, in every scenario above', () => {
    goTo('Station C');
    const script = [() => rig.override({ gas: 90 }), () => rig.cmd('GO'), () => rig.override({ gas: 5 }), () => rig.cmd('RESET'), () => rig.cmd('GO'),
      () => rig.override({ obstacle: true }), () => rig.override({ obstacle: false }), () => rig.cmd('GO'), () => rig.override({ battery: 12 })];
    for (const step of script) { step(); rig.ticks(2); }
    rig.untilState('CHARGING');
    for (const rec of rig.published) assert.ok(STATES.includes(rec.state.state), `illegal state ${rec.state.state}`);
  });
});

describe('Operator commands - parsing and bookkeeping', () => {
  it('accepts lower case, "return home" and JSON payloads', () => {
    assert.equal(rig.cmd('go').state.last_command.command, 'GO');
    assert.equal(rig.cmd('Return Home').state.last_command.command, 'HOME');
    assert.equal(rig.cmd('stop', 'json').state.last_command.command, 'STOP');
  });

  it('unknown commands are rejected with a clear message', () => {
    const rec = rig.cmd('DANCE');
    assert.equal(rec.state.last_command.result, 'REJECTED');
    assert.match(rec.state.last_command.reason, /Unknown command "DANCE"/);
  });

  it('every command is numbered and reports the resulting state', () => {
    const a = rig.cmd('GO').state.last_command;
    const b = rig.cmd('STOP').state.last_command;
    assert.equal(b.n, a.n + 1);
    assert.equal(a.state_after, 'MOVING');
    assert.equal(b.state_after, 'HALTED');
  });

  it('STOP while docked halts, HOME resumes charging, GO starts the route', () => {
    assert.equal(rig.cmd('STOP').state.state, 'HALTED');
    assert.equal(rig.cmd('HOME').state.state, 'CHARGING');
    assert.equal(rig.cmd('GO').state.state, 'MOVING');
  });

  it('commands publish a state immediately (no waiting for the next tick)', () => {
    const before = rig.published.length;
    rig.cmd('GO');
    assert.equal(rig.published.length, before + 1);
  });

  it('state is published before telemetry in each sample (seq numbers match)', () => {
    const rec = rig.tick();
    assert.equal(rec.state.seq, rec.telemetry.seq);
    assert.equal(rec.state.ts, rec.telemetry.ts);
  });
});
