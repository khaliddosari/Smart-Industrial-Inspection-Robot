'use strict';
/**
 * Unit tests for the control-center side (Sections 7 and 8) and for robot <-> control-center interaction.
 * They use test/helpers/system-rig.js: the real function nodes of both sides joined by an in-memory broker with a fake clock.
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { SystemRig } = require('../helpers/system-rig');

let sys;
beforeEach(() => { sys = new SystemRig(); });
afterEach(() => { sys.dispose(); });

const alertsSince = (n) => sys.alerts.slice(n);

describe('Section 8.5 - alert generation and format', () => {
  it('critical gas at Station C publishes ONE alert in exactly the documented format', () => {
    sys.goTo('Station C');
    const n = sys.alerts.length;
    sys.override({ gas: 76 });
    const [a, ...rest] = alertsSince(n);
    assert.equal(rest.length, 0, 'exactly one alert for the crossing');
    assert.equal(a.message, 'CRITICAL — Hazardous gas detected — Station C — Gas Level: 76 — Robot: EMERGENCY HALT');
    assert.equal(a.type, 'GAS');
    assert.equal(a.severity, 'CRITICAL');
    assert.equal(a.station, 'Station C');
    assert.equal(a.reading, 'Gas Level: 76');
    assert.equal(a.value, 76);
    assert.equal(a.robot_state, 'EMERGENCY HALT');
    assert.equal(a.status, 'ACTIVE');
    const pub = sys.mqtt.filter((m) => m.topic.endsWith('/alerts')).pop();
    assert.equal(pub.topic, 'industrial/robot01_test/alerts');
    assert.equal(pub.qos, 1);
  });

  it('alerts are edge-triggered: a persistent hazard does not repeat the alert every second', () => {
    sys.goTo('Station C');
    sys.override({ gas: 76 });
    const n = sys.alerts.length;
    sys.ticks(10);
    assert.equal(alertsSince(n).length, 0);
  });

  it('WARNING alert at 55, then a separate CRITICAL alert when it reaches 76', () => {
    sys.goTo('Station B');
    const n = sys.alerts.length;
    sys.override({ gas: 55 });
    sys.override({ gas: 76 });
    const got = alertsSince(n);
    assert.deepEqual(got.map((a) => a.severity), ['WARNING', 'CRITICAL']);
    assert.equal(got[0].title, 'Elevated gas concentration');
    assert.match(got[0].message, /^WARNING — Elevated gas concentration — Station B — Gas Level: 55 — Robot: (MOVING|INSPECTING)$/);
  });

  it('a RESOLVED alert is published when the reading returns to normal; the active alert list empties', () => {
    sys.goTo('Station C');
    sys.override({ gas: 76 });
    assert.equal(sys.view.alert.latestActive.type, 'GAS');
    sys.override({ gas: 20 });
    const last = sys.alerts[sys.alerts.length - 1];
    assert.equal(last.severity, 'INFO');
    assert.equal(last.status, 'RESOLVED');
    assert.match(last.message, /^RESOLVED — Gas level back to normal — Station C — Gas Level: 20/);
    assert.equal(sys.view.alert.latestActive, null);
    assert.equal(sys.view.alert.activeCount, 0);
  });

  it('temperature: WARNING at 58, CRITICAL at 70 (with EMERGENCY HALT), eased at 60, resolved at 40', () => {
    sys.goTo('Station B');
    const n = sys.alerts.length;
    sys.override({ temperature: 58 });
    sys.override({ temperature: 70 });
    sys.override({ temperature: 60 });
    sys.override({ temperature: 40 });
    const got = alertsSince(n);
    assert.deepEqual(got.map((a) => `${a.severity}:${a.title}`), [
      'WARNING:High temperature warning',
      'CRITICAL:Critical temperature detected',
      'WARNING:Temperature reduced, still above normal',
      'INFO:Temperature back to normal'
    ]);
    assert.equal(got[1].robot_state, 'EMERGENCY HALT');
    assert.equal(got[1].reading, 'Temperature: 70 °C');
  });

  it('obstacle: WARNING alert naming the station and "HALTED", resolved when cleared', () => {
    sys.goTo('Station B');
    sys.press('STOP'); sys.press('GO');
    const n = sys.alerts.length;
    sys.override({ obstacle: true });
    sys.override({ obstacle: false });
    const [on, off] = alertsSince(n);
    assert.equal(on.message, 'WARNING — Obstacle detected, robot halted — Station B — Obstacle: DETECTED — Robot: HALTED');
    assert.equal(off.status, 'RESOLVED');
    assert.match(off.message, /Obstacle cleared, robot awaits GO/);
  });

  it('battery: WARNING at 28 %, CRITICAL at 18 % (robot RETURNING), eased then resolved while charging above 30 %', () => {
    sys.goTo('Station B');
    const n = sys.alerts.length;
    sys.override({ battery: 28 });
    sys.override({ battery: 18 });
    sys.until((v) => v.robot.state === 'CHARGING');
    sys.until((v) => v.sensors.battery.level === 'NORMAL');
    const got = alertsSince(n);
    assert.deepEqual(got.map((a) => `${a.severity}:${a.title}`), [
      'WARNING:Low battery warning',
      'CRITICAL:Battery critically low',
      'WARNING:Battery recharging, still low',
      'INFO:Battery recovered above 30%'
    ]);
    assert.equal(got[1].robot_state, 'RETURNING');
    assert.equal(got[1].reading, 'Battery: 18%');
  });

  it('every alert has a unique id, a timestamp, a type and a station', () => {
    sys.goTo('Station C');
    sys.override({ gas: 76 }); sys.override({ obstacle: true }); sys.override({ temperature: 70 });
    const ids = new Set(sys.alerts.map((a) => a.id));
    assert.equal(ids.size, sys.alerts.length);
    for (const a of sys.alerts) {
      assert.ok(a.ts && a.type && a.station && a.message, JSON.stringify(a));
    }
  });

  it('the dashboard raises a pop-up for WARNING and CRITICAL alerts but not for RESOLVED ones', () => {
    sys.goTo('Station C');
    const n = sys.toasts.length;
    sys.override({ gas: 55 });
    sys.override({ gas: 76 });
    sys.override({ gas: 20 });
    const t = sys.toasts.slice(n);
    assert.equal(t.length, 2);
    assert.equal(t[1].highlight, '#dc3c3d');
    assert.match(t[1].payload, /^CRITICAL/);
  });

  it('alert history keeps the most recent 8, newest first', () => {
    sys.goTo('Station C');
    for (let i = 0; i < 6; i++) { sys.override({ gas: 76 }); sys.override({ gas: 20 }); sys.press('RESET'); sys.press('GO'); }
    assert.equal(sys.view.alert.recent.length, 8);
    assert.equal(sys.view.alert.latest.id, sys.alerts[sys.alerts.length - 1].id);
  });
});

describe('Section 8.1 / 8.2 / 8.3 - what the dashboard shows', () => {
  it('before the first message the view says "waiting" and shows no invented numbers', () => {
    sys.dispose();
    sys = new SystemRig();
    // rebuild a control center that has heard nothing yet
    sys.cc.run('cc-01-init-state', { payload: 'restart' });
    sys._compose({ event: 'INIT' });
    assert.equal(sys.view.link.status, 'WAITING');
    assert.equal(sys.view.robot.known, false);
    assert.equal(sys.view.sensors.temperature.value, null);
    assert.equal(sys.view.sensors.obstacle.status, 'NO DATA');
    assert.equal(sys.view.safety.level, 'NORMAL');
  });

  it('sensor panel follows the telemetry: values, per-sensor status and zones from the spec thresholds', () => {
    sys.ticks(3);
    const v = sys.view;
    assert.equal(typeof v.sensors.temperature.value, 'number');
    assert.deepEqual(v.sensors.temperature.zones.map((z) => [z.from, z.to, z.level]), [[20, 50, 'NORMAL'], [50, 65, 'WARNING'], [65, 80, 'CRITICAL']]);
    assert.deepEqual(v.sensors.gas.zones.map((z) => [z.from, z.to, z.level]), [[0, 50, 'NORMAL'], [50, 70, 'WARNING'], [70, 100, 'CRITICAL']]);
    assert.deepEqual(v.sensors.battery.zones.map((z) => [z.from, z.to, z.level]), [[0, 20, 'CRITICAL'], [20, 30, 'WARNING'], [30, 100, 'NORMAL']]);
    sys.override({ temperature: 58, gas: 20, obstacle: false });
    assert.equal(sys.view.sensors.temperature.status, 'WARNING');
    assert.equal(sys.view.sensors.gas.status, 'NORMAL');
    assert.equal(sys.view.sensors.obstacle.status, 'PATH CLEAR');
    sys.override({ obstacle: true });
    assert.equal(sys.view.sensors.obstacle.status, 'OBSTACLE DETECTED');
  });

  it('battery status wording follows the spec: NORMAL / LOW BATTERY WARNING / AUTO RETURN TO BASE', () => {
    sys.goTo('Station B');
    sys.override({ battery: 55 });
    assert.equal(sys.view.sensors.battery.status, 'NORMAL');
    sys.override({ battery: 25 });
    assert.equal(sys.view.sensors.battery.status, 'LOW BATTERY WARNING');
    sys.override({ battery: 20 });
    assert.equal(sys.view.sensors.battery.status, 'AUTO RETURN TO BASE');
  });

  it('overview: state, current station, battery, overall safety status and latest active alert', () => {
    sys.goTo('Station C');
    const v = sys.view;
    assert.equal(v.robot.state, 'INSPECTING');
    assert.equal(v.robot.location, 'Station C');
    assert.equal(v.robot.area, 'Pipeline Area');
    assert.equal(v.safety.level, 'NORMAL');
    assert.equal(v.safety.emoji, '🟢');
    assert.equal(v.alert.latestActive, null);
    sys.override({ gas: 55 });
    assert.equal(sys.view.safety.level, 'WARNING');
    assert.equal(sys.view.safety.emoji, '🟡');
    sys.override({ gas: 76 });
    assert.equal(sys.view.safety.level, 'CRITICAL');
    assert.equal(sys.view.safety.emoji, '🔴');
    assert.equal(sys.view.robot.state, 'EMERGENCY HALT');
    assert.equal(sys.view.alert.latestActive.type, 'GAS');
    assert.match(sys.view.alert.latestActive.message, /Station C/);
    assert.equal(sys.view.robot.emergency.station, 'Station C', 'the dashboard identifies the station where the gas hazard was detected');
  });

  it('overall safety is CRITICAL while the robot is in EMERGENCY HALT even after the reading is back to normal, until RESET', () => {
    sys.goTo('Station C');
    sys.override({ gas: 76 });
    sys.override({ gas: 20 });
    assert.equal(sys.view.safety.level, 'CRITICAL');
    sys.press('RESET');
    assert.equal(sys.view.robot.state, 'HALTED');
    assert.equal(sys.view.safety.level, 'NORMAL');
  });

  it('obstacle makes the overall status WARNING; a low battery WARNING makes it WARNING; STOP alone does not', () => {
    sys.goTo('Station B');
    sys.press('STOP');
    assert.equal(sys.view.robot.state, 'HALTED');
    assert.equal(sys.view.safety.level, 'NORMAL');
    sys.override({ obstacle: true });
    assert.equal(sys.view.safety.level, 'WARNING');
    sys.override({ obstacle: false });
    sys.override({ battery: 27 });
    assert.equal(sys.view.safety.level, 'WARNING');
  });

  it('the route model identifies the robot location every time it changes', () => {
    sys.press('GO');
    const seen = new Set();
    for (let i = 0; i < 70; i++) { sys.tick(); seen.add(sys.view.robot.location); }
    assert.deepEqual([...seen].sort(), ['Station A', 'Station B', 'Station C', 'Station D']);
    assert.deepEqual(sys.view.stations.map((s) => s.name), ['Station A', 'Station B', 'Station C', 'Station D']);
  });

  it('sparkline history grows about once a second and is capped at 60 points', () => {
    sys.ticks(75);
    assert.equal(sys.view.history.temperature.length, 60);
    assert.equal(sys.view.history.gas.length, 60);
    assert.equal(sys.view.history.battery.length, 60);
    assert.equal(sys.view.telemetryLog.length, 8);
  });
});

describe('Section 8.4 - operator control panel and command feedback', () => {
  it('pressing GO publishes the plain-text command "GO" on the control topic and shows the robot\'s answer', () => {
    sys.press('GO');
    const pub = sys.mqtt.filter((m) => m.topic.endsWith('/control')).pop();
    assert.equal(pub.topic, 'industrial/robot01_test/control');
    assert.equal(pub.payload, 'GO');
    assert.equal(sys.pendingView.command.pending.command, 'GO', 'while waiting the panel shows the command as pending');
    assert.equal(sys.view.command.pending, null);
    assert.equal(sys.view.command.last.command, 'GO');
    assert.equal(sys.view.command.last.result, 'ACCEPTED');
    assert.equal(sys.view.command.last.state_after, 'MOVING');
    assert.equal(sys.view.robot.state, 'MOVING');
  });

  it('a command rejected by a safety rule is shown with its reason and the resulting robot state', () => {
    sys.goTo('Station C');
    sys.override({ gas: 76 });
    sys.press('GO');
    const last = sys.view.command.last;
    assert.equal(last.command, 'GO');
    assert.equal(last.result, 'REJECTED');
    assert.match(last.reason, /EMERGENCY HALT is active/);
    assert.equal(last.state_after, 'EMERGENCY HALT');
    sys.press('RESET');
    assert.equal(sys.view.command.last.result, 'REJECTED');
    assert.match(sys.view.command.last.reason, /gas 76/);
  });

  it('all four buttons work end to end: GO, STOP, HOME, RESET', () => {
    sys.press('GO'); assert.equal(sys.view.robot.state, 'MOVING');
    sys.press('STOP'); assert.equal(sys.view.robot.state, 'HALTED');
    sys.press('GO'); sys.ticks(2);
    sys.press('HOME'); assert.equal(sys.view.robot.state, 'RETURNING');
    sys.until((v) => v.robot.state === 'CHARGING');
    sys.press('GO'); sys.ticks(2); sys.override({ gas: 90 });
    assert.equal(sys.view.robot.state, 'EMERGENCY HALT');
    sys.override({ gas: 10 });
    sys.press('RESET'); assert.equal(sys.view.robot.state, 'HALTED');
    assert.deepEqual(sys.view.command.log.map((c) => c.command).reverse().slice(0, 7), ['GO', 'STOP', 'GO', 'HOME', 'GO', 'RESET']);
  });

  it('an unknown dashboard command is ignored (nothing is published)', () => {
    const n = sys.mqtt.length;
    sys.press('SELF_DESTRUCT');
    assert.equal(sys.mqtt.length, n);
    assert.ok(sys.cc.warnings.some((w) => /unknown dashboard command/i.test(w.warning)));
  });

  it('commands that were already in the robot log when the dashboard started are not replayed as news', () => {
    sys.press('GO'); sys.press('STOP');
    // control center restarts; the robot's state message still carries last_command #2
    sys.cc.run('cc-01-init-state', { payload: 'restart' });
    sys.tick();
    assert.equal(sys.view.command.log.length, 0);
    sys.press('GO');
    assert.equal(sys.view.command.log.length, 1);
  });

  it('a command that gets no answer is flagged as timed out, then dropped', () => {
    sys.cc.run('cc-08-build-command', { payload: 'GO' }); // published, but this robot never receives or answers it
    sys._compose({ event: 'command-sent' });
    assert.equal(sys.view.command.pending.timedOut, false);
    sys.ticks(5); // telemetry keeps arriving every second, which refreshes the dashboard
    assert.equal(sys.view.command.pending.timedOut, true);
    sys.ticks(10);
    assert.equal(sys.view.command.pending, null);
  });
});

describe('Section 7 - control center safety logic: telemetry link watchdog', () => {
  it('no telemetry for more than 5 s: link LOST, CRITICAL "Telemetry link lost" alert, overall status CRITICAL', () => {
    sys.ticks(3);
    const n = sys.alerts.length;
    sys.silence(5);
    assert.equal(sys.view.link.status, 'OK', '5 s of silence is still within the limit');
    sys.silence(1);
    assert.equal(sys.view.link.status, 'LOST');
    const [a] = alertsSince(n);
    assert.equal(a.type, 'COMMUNICATION');
    assert.equal(a.severity, 'CRITICAL');
    assert.match(a.message, /Telemetry link lost/);
    assert.equal(sys.view.safety.level, 'CRITICAL');
    assert.match(sys.view.link.text, /Link lost/);
  });

  it('when telemetry resumes the link is restored and a RESOLVED alert is published', () => {
    sys.ticks(3);
    sys.silence(8);
    const n = sys.alerts.length;
    sys.tick();
    assert.equal(sys.view.link.status, 'OK');
    const got = alertsSince(n);
    assert.equal(got.length, 1);
    assert.equal(got[0].status, 'RESOLVED');
    assert.match(got[0].message, /Telemetry link restored/);
  });

  it('never hearing from the robot at all is also reported (after 2 x the limit)', () => {
    sys.dispose();
    sys = new SystemRig();
    sys.cc.run('cc-01-init-state', { payload: 'restart' }); // a control center that has heard nothing yet
    sys._compose({ event: 'INIT' }); // (the flow wires the init function to Compose Dashboard View)
    sys.silence(9);
    assert.equal(sys.ccState.link.status, 'WAITING');
    assert.equal(sys.view.link.status, 'WAITING');
    sys.silence(2);
    assert.equal(sys.view.link.status, 'LOST');
    assert.equal(sys.alerts[sys.alerts.length - 1].type, 'COMMUNICATION');
  });
});

describe('Robustness of the MQTT input handling', () => {
  const run = (name, payload) => sys.cc.run(name, { payload });

  it('telemetry that is not valid JSON is ignored with a warning, not a crash', () => {
    const before = JSON.stringify(sys.ccState.tel);
    assert.deepEqual(run('cc-02-process-telemetry', '{ nope'), []);
    assert.equal(JSON.stringify(sys.ccState.tel), before);
    assert.ok(sys.cc.warnings.length > 0);
  });

  it('partial payloads like {"gas": 75} update only that field (the spec\'s single-sensor examples)', () => {
    sys.ticks(2);
    const tBefore = sys.ccState.tel.temperature;
    const out = run('cc-02-process-telemetry', '{"gas": 75}');
    assert.ok(out[0][0], 'accepted');
    assert.equal(sys.ccState.tel.gas, 75);
    assert.equal(sys.ccState.tel.temperature, tBefore);
    run('cc-02-process-telemetry', '{ "obstacle": true }');
    assert.equal(sys.ccState.tel.obstacle, true);
    run('cc-02-process-telemetry', '{ "battery": 64 }');
    assert.equal(sys.ccState.tel.battery, 64);
    run('cc-02-process-telemetry', '{ "temperature": 58 }');
    assert.equal(sys.ccState.tel.temperature, 58);
  });

  it('numbers sent as strings are accepted; junk values and unknown objects are ignored', () => {
    run('cc-02-process-telemetry', '{"gas":"61","temperature":"abc"}');
    assert.equal(sys.ccState.tel.gas, 61);
    assert.notEqual(sys.ccState.tel.temperature, 'abc');
    assert.deepEqual(run('cc-02-process-telemetry', '{"hello":"world"}'), []);
    assert.deepEqual(run('cc-02-process-telemetry', '42'), []);
    assert.deepEqual(run('cc-02-process-telemetry', '[1,2]'), []);
  });

  it('a Buffer payload (what some MQTT clients deliver) is handled', () => {
    const out = run('cc-02-process-telemetry', Buffer.from('{"gas": 33}'));
    assert.ok(out[0][0]);
    assert.equal(sys.ccState.tel.gas, 33);
  });

  it('a bare state name ("MOVING") is accepted as a state message; garbage is not', () => {
    const ok = run('cc-03-process-state', 'moving');
    assert.equal(ok[0][0].payload.state, 'MOVING');
    assert.deepEqual(run('cc-03-process-state', '{"nostate":1}'), []);
    assert.deepEqual(run('cc-03-process-state', 12), []);
  });

  it('alerts published by a third party (plain text or partial JSON) are displayed too', () => {
    const plain = run('cc-05-process-alert', 'Maintenance crew entering Station D');
    assert.equal(plain[0][0].payload.message, 'Maintenance crew entering Station D');
    assert.deepEqual(plain[1], [], 'INFO alerts do not raise a pop-up');
    const crit = run('cc-05-process-alert', JSON.stringify({ severity: 'critical', type: 'fire', message: 'Fire alarm at Station D' }));
    assert.equal(crit[1][0].highlight, '#dc3c3d');
    assert.equal(sys.view === null, false);
  });
});
