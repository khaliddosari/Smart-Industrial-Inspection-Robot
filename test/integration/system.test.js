'use strict';
/**
 * End-to-end tests against the REAL generated flow: Node-RED + a local MQTT broker + an MQTT test client.
 * The simulation runs 4x faster than real time here (tick = 0.25 s) so the scenarios finish quickly; the logic is identical.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startSystem, sleep } = require('./rig');

const FLAVOR = process.env.DASHBOARD || 'classic';
let sys;
before(async () => { sys = await startSystem({ flavor: FLAVOR }); }, { timeout: 60000 });
after(async () => { if (sys) await sys.stop(); });

const T = { timeout: 90000 };

describe(`flow runs cleanly in Node-RED (${FLAVOR} dashboard)`, () => {
  it('starts with no errors or missing node types and begins publishing', T, async () => {
    const tel = await sys.waitFor('telemetry', () => true, { since: 0, timeout: 20000 });
    assert.ok(tel.json, 'telemetry is JSON');
    const log = sys.log.join('');
    assert.ok(!/missing/i.test(log), 'no "missing node types"\n' + log);
    assert.deepEqual(sys.errors(), [], 'no [error]/[warn] lines in the Node-RED log');
  });

  it('publishes telemetry in the documented shape, on the suffixed topic', T, async () => {
    const m = await sys.waitFor('telemetry', (t) => typeof t.temperature === 'number', { since: 0 });
    for (const key of ['temperature', 'gas', 'battery', 'obstacle', 'location']) assert.ok(key in m.json, `telemetry.${key}`);
    assert.equal(m.topic, 'industrial/robot01_itest/telemetry');
    assert.match(m.json.location, /^Station [ABCD]$/);
  });

  it('starts docked at Station A in CHARGING, battery rising', T, async () => {
    const s = await sys.waitState('CHARGING', { since: 0 });
    assert.equal(s.json.location, 'Station A');
    const a = sys.of('telemetry').find((t) => t.json.state === 'CHARGING');
    const b = [...sys.of('telemetry')].reverse().find((t) => t.json.state === 'CHARGING');
    assert.ok(b.json.battery >= a.json.battery);
  });

  it('sensor values change from cycle to cycle', T, async () => {
    await sleep(2500);
    const temps = new Set(sys.of('telemetry').map((t) => t.json.temperature));
    assert.ok(temps.size >= 5, `only ${temps.size} distinct temperatures`);
  });
});

describe('operator commands over MQTT (the robot enforces the rules)', () => {
  it('GO starts the route: MOVING, then INSPECTING at Station B', T, async () => {
    await sys.inject('Battery 64 %');
    const mark = sys.mark();
    await sys.command('GO');
    const moving = await sys.waitState('MOVING', { since: mark });
    assert.equal(moving.json.last_command.command, 'GO');
    assert.equal(moving.json.last_command.result, 'ACCEPTED');
    const insp = await sys.waitFor('state', (s) => s.state === 'INSPECTING' && s.location === 'Station B', { since: mark });
    assert.equal(insp.json.area, 'Equipment Area');
  });

  it('accepts lower-case and JSON commands too; STOP halts and GO resumes', T, async () => {
    const mark = sys.mark();
    await sys.command('stop');
    const halted = await sys.waitState('HALTED', { since: mark });
    assert.equal(halted.json.reason, 'OPERATOR STOP');
    const m2 = sys.mark();
    await sys.command(JSON.stringify({ command: 'GO' }));
    await sys.waitFor('state', (s) => s.last_command && s.last_command.command === 'GO' && s.last_command.result === 'ACCEPTED' && s.state !== 'HALTED', { since: m2 });
  });
});

describe('critical gas: EMERGENCY HALT, alert, RESET rules (Sections 4.2 and 5)', () => {
  it('"Gas 75 CRITICAL" -> EMERGENCY HALT within a second, plus the documented alert on the alerts topic', T, async () => {
    const mark = sys.mark();
    await sys.inject('Gas 75 · CRITICAL');
    const halt = await sys.waitState('EMERGENCY HALT', { since: mark, timeout: 4000 });
    assert.equal(halt.json.emergency.cause, 'GAS');
    assert.match(halt.json.emergency.station, /^Station [BCD]$/);
    const alert = await sys.waitFor('alerts', (a) => a.type === 'GAS' && a.severity === 'CRITICAL', { since: mark, timeout: 4000 });
    assert.equal(alert.json.message, `CRITICAL — Hazardous gas detected — ${halt.json.emergency.station} — Gas Level: 75 — Robot: EMERGENCY HALT`);
    assert.equal(alert.topic, 'industrial/robot01_itest/alerts');
  });

  it('GO is rejected, RESET is rejected while gas is still 75', T, async () => {
    let mark = sys.mark();
    await sys.command('GO');
    let s = await sys.waitFor('state', (x) => x.last_command && x.last_command.command === 'GO' && x.last_command.result === 'REJECTED', { since: mark });
    assert.match(s.json.last_command.reason, /EMERGENCY HALT/);
    assert.equal(s.json.state, 'EMERGENCY HALT');
    mark = sys.mark();
    await sys.command('RESET');
    s = await sys.waitFor('state', (x) => x.last_command && x.last_command.command === 'RESET', { since: mark });
    assert.equal(s.json.last_command.result, 'REJECTED');
    assert.match(s.json.last_command.reason, /gas 75/);
  });

  it('after the gas is back to normal the emergency is still latched until a valid RESET, which leaves the robot HALTED', T, async () => {
    let mark = sys.mark();
    await sys.inject('Gas 20 · NORMAL');
    await sys.waitFor('alerts', (a) => a.type === 'GAS' && a.status === 'RESOLVED', { since: mark, timeout: 4000 });
    await sleep(600);
    assert.equal(sys.last('state').json.state, 'EMERGENCY HALT');
    mark = sys.mark();
    await sys.command('RESET');
    const s = await sys.waitState('HALTED', { since: mark });
    assert.equal(s.json.last_command.result, 'ACCEPTED');
    assert.equal(s.json.emergency, null);
  });

  it('GO resumes the route afterwards', T, async () => {
    await sys.inject('Release all sensors to AUTO');
    const mark = sys.mark();
    await sys.command('GO');
    await sys.waitFor('state', (s) => (s.state === 'MOVING' || s.state === 'INSPECTING') && s.last_command.command === 'GO', { since: mark });
  });
});

describe('obstacle (Section 4.3)', () => {
  it('obstacle -> "HALTED — OBSTACLE DETECTED" and a WARNING alert; GO refused until it clears', T, async () => {
    let mark = sys.mark();
    await sys.inject('Obstacle ON');
    const s = await sys.waitState('HALTED', { since: mark, timeout: 4000 });
    assert.equal(s.json.status_text, 'HALTED — OBSTACLE DETECTED');
    const a = await sys.waitFor('alerts', (x) => x.type === 'OBSTACLE', { since: mark, timeout: 4000 });
    assert.equal(a.json.severity, 'WARNING');
    mark = sys.mark();
    await sys.command('GO');
    const rej = await sys.waitFor('state', (x) => x.last_command && x.last_command.command === 'GO' && x.last_command.result === 'REJECTED', { since: mark });
    assert.match(rej.json.last_command.reason, /Obstacle/);
    await sys.inject('Obstacle OFF (path clear)');
    await sleep(600);
    assert.equal(sys.last('state').json.state, 'HALTED', 'stays halted until GO');
    mark = sys.mark();
    await sys.command('GO');
    await sys.waitFor('state', (x) => x.last_command.command === 'GO' && x.last_command.result === 'ACCEPTED', { since: mark });
  });
});

describe('battery (Section 4.4)', () => {
  it('28 % -> WARNING alert only; 18 % -> automatic return, GO ignored, then CHARGING at Station A', T, async () => {
    let mark = sys.mark();
    await sys.inject('Battery 28 % · LOW WARNING');
    const w = await sys.waitFor('alerts', (a) => a.type === 'BATTERY', { since: mark, timeout: 4000 });
    assert.equal(w.json.severity, 'WARNING');
    assert.notEqual(sys.last('state').json.state, 'RETURNING');

    mark = sys.mark();
    await sys.inject('Battery 18 % · AUTO RETURN');
    const ret = await sys.waitState('RETURNING', { since: mark, timeout: 4000 });
    assert.equal(ret.json.low_battery_lock, true);
    const crit = await sys.waitFor('alerts', (a) => a.type === 'BATTERY' && a.severity === 'CRITICAL', { since: mark, timeout: 4000 });
    assert.match(crit.json.message, /Battery critically low .* Battery: 18% .* Robot: RETURNING/);

    mark = sys.mark();
    await sys.command('GO');
    const rej = await sys.waitFor('state', (x) => x.last_command && x.last_command.command === 'GO' && x.last_command.n > ret.json.last_command.n, { since: mark });
    assert.equal(rej.json.last_command.result, 'REJECTED');

    const charging = await sys.waitState('CHARGING', { since: mark, timeout: 60000 });
    assert.equal(charging.json.location, 'Station A');
  });

  it('once the battery exceeds 30 % while charging, GO is accepted again', T, async () => {
    const lockOff = await sys.waitFor('state', (s) => s.state === 'CHARGING' && s.low_battery_lock === false, { timeout: 30000 });
    assert.ok(lockOff);
    const mark = sys.mark();
    await sys.command('GO');
    const s = await sys.waitFor('state', (x) => x.last_command.command === 'GO' && x.last_command.result === 'ACCEPTED', { since: mark });
    assert.equal(s.json.state, 'MOVING');
  });
});

describe('telemetry link watchdog (control center safety logic)', () => {
  it('stopping the robot\'s clock makes the control center report "link lost"; restarting it resolves the alert', T, async () => {
    let mark = sys.mark();
    await sys.setNodeDisabled(`Simulation tick (every ${0.25} s, TEST SPEED)`, true);
    const lost = await sys.waitFor('alerts', (a) => a.type === 'COMMUNICATION' && a.severity === 'CRITICAL', { since: mark, timeout: 20000 });
    assert.match(lost.json.message, /^CRITICAL \u2014 Telemetry link lost/);
    mark = sys.mark();
    await sys.setNodeDisabled(`Simulation tick (every ${0.25} s, TEST SPEED)`, false);
    const back = await sys.waitFor('alerts', (a) => a.type === 'COMMUNICATION' && a.status === 'RESOLVED', { since: mark, timeout: 20000 });
    assert.match(back.json.message, /Telemetry link restored/);
  });
});

describe('end of the run', () => {
  it('no [error] / [warn] lines appeared in the Node-RED log during all of the above', T, () => {
    assert.deepEqual(sys.errors(), []);
  });
});
