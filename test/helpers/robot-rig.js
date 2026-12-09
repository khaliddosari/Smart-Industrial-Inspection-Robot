'use strict';
/**
 * A rig that wires the robot-side function nodes together exactly like the flow does, so a test can say
 * rig.tick(), rig.cmd('GO'), rig.override({ gas: 75 }) and look at what would be published over MQTT.
 *
 *   TICK     : sensors -> battery -> safety -> command gate -> navigation -> build messages
 *   COMMAND  : parse command ------> safety -> command gate -> navigation -> build messages
 *   OVERRIDE : apply overrides ----> safety -> command gate -> navigation -> build messages
 *   INIT     : initialise state ---> safety -> command gate -> navigation -> build messages
 */
const { makeConfig } = require('../../src/config');
const { FunctionHost, Store } = require('./fn-runner');

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rnd() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class RobotRig {
  constructor({ seed = 12345, cfgOverrides } = {}) {
    this.cfg = makeConfig({ suffix: 'test' });
    if (cfgOverrides) cfgOverrides(this.cfg);
    this.global = new Store();
    this.global.set('cfg', this.cfg);
    this.flow = new Store();
    this.host = new FunctionHost(this.global, this.flow);
    this.published = []; // every {state, telemetry, sim} produced, in order
    this._realRandom = Math.random;
    Math.random = mulberry32(seed);
    this.init();
  }

  dispose() { Math.random = this._realRandom; }

  get robot() { return this.flow.get('robot'); }
  get last() { return this.published[this.published.length - 1]; }
  get state() { return this.last.state; }
  get tel() { return this.last.telemetry; }

  _tail(msg) {
    let m = msg;
    for (const fn of ['robot-04-safety-monitor', 'robot-05-command-gate', 'robot-06-navigation-state-machine']) {
      const out = this.host.run(fn, m);
      if (!out[0] || !out[0][0]) return null;
      m = out[0][0];
    }
    const outs = this.host.run('robot-07-build-messages', m);
    const rec = { state: outs[0][0].payload, telemetry: outs[1][0].payload, sim: outs[2][0].payload, msg: m };
    this.published.push(rec);
    return rec;
  }

  init() {
    const out = this.host.run('robot-01-init-state', { payload: 'start' });
    return this._tail(out[0][0]);
  }

  tick() {
    let m = { event: 'TICK', payload: 'tick' };
    for (const fn of ['robot-02-sensor-generator', 'robot-03-battery-model']) {
      m = this.host.run(fn, m)[0][0];
    }
    return this._tail(m);
  }

  ticks(n) { let rec; for (let i = 0; i < n; i++) rec = this.tick(); return rec; }

  /** tick until predicate(rec) is true (max n ticks); returns the matching record or throws */
  until(pred, max = 400) {
    for (let i = 0; i < max; i++) {
      const rec = this.tick();
      if (pred(rec)) return rec;
    }
    throw new Error(`condition not reached within ${max} ticks; last state ${JSON.stringify(this.last.state)}`);
  }

  cmd(command, as = 'string') {
    const payload = as === 'json' ? JSON.stringify({ command }) : command;
    const parsed = this.host.run('robot-08-parse-command', { payload });
    return this._tail(parsed[0][0]);
  }

  override(obj) {
    const out = this.host.run('robot-09-apply-overrides', { payload: obj });
    if (!out[0] || !out[0][0]) return null;
    return this._tail(out[0][0]);
  }

  /** Run ticks until the robot reaches the named state (max n). */
  untilState(name, max = 400) { return this.until((rec) => rec.state.state === name, max); }
}

module.exports = { RobotRig, mulberry32 };
