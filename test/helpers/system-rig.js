'use strict';
/**
 * The whole system without Node-RED or a broker: the robot rig and the control-center function nodes, joined by an
 * in-memory "broker". It mirrors the wiring of the flow:
 *
 *   robot  --state/telemetry-->  control center  --alerts-->  (broker)  -->  control center (Process Alert)
 *   control center  --control-->  robot
 *
 * Time is fake (see clock.js): every sys.tick() advances one second.
 */
const { RobotRig } = require('./robot-rig');
const { FunctionHost, Store } = require('./fn-runner');
const { clock } = require('./clock');

class SystemRig {
  constructor(opts = {}) {
    clock.install();
    this.robot = new RobotRig(opts);
    this.ccFlow = new Store();
    this.cc = new FunctionHost(this.robot.global, this.ccFlow);
    this.alerts = []; // every alert published to the alerts topic (payload objects)
    this.toasts = []; // every dashboard notification
    this.mqtt = []; // log of {topic, payload} published by either side, in order
    this.view = null; // latest dashboard view model
    this.views = [];

    this.cc.run('cc-01-init-state', { payload: 'start' });
    this._compose({ event: 'INIT' });
    // the robot's very first publish (done in the RobotRig constructor)
    this._deliverRobot(this.robot.published[this.robot.published.length - 1]);
  }

  dispose() { this.robot.dispose(); clock.uninstall(); }

  get ccState() { return this.ccFlow.get('cc'); }

  _compose(msg) {
    const out = this.cc.run('cc-06-compose-view', msg);
    if (out[0] && out[0][0]) { this.view = out[0][0].payload; this.views.push(this.view); }
    return this.view;
  }

  _publishAlerts(alertMsgs) {
    for (const a of alertMsgs) {
      this.mqtt.push({ topic: a.topic, payload: a.payload, qos: a.qos });
      this.alerts.push(a.payload);
      // the broker delivers it back to the control center's own subscription
      const out = this.cc.run('cc-05-process-alert', { topic: a.topic, payload: JSON.stringify(a.payload) });
      if (out[1] && out[1][0]) this.toasts.push(out[1][0]);
      if (out[0] && out[0][0]) this._compose(out[0][0]);
    }
  }

  /** deliver one robot publication (state first, then telemetry) to the control center */
  _deliverRobot(rec) {
    this.mqtt.push({ topic: this.robot.cfg.topics.state, payload: rec.state }, { topic: this.robot.cfg.topics.telemetry, payload: rec.telemetry });
    const st = this.cc.run('cc-03-process-state', { topic: this.robot.cfg.topics.state, payload: JSON.stringify(rec.state) });
    if (st[0] && st[0][0]) this._compose(st[0][0]);
    const tl = this.cc.run('cc-02-process-telemetry', { topic: this.robot.cfg.topics.telemetry, payload: JSON.stringify(rec.telemetry) });
    if (tl[0] && tl[0][0]) {
      const al = this.cc.run('cc-04-alert-logic', tl[0][0]);
      if (al[0] && al[0].length) this._publishAlerts(al[0]);
    }
    if (tl[1] && tl[1][0]) this._compose(tl[1][0]);
  }

  _watchdog() {
    const out = this.cc.run('cc-07-link-watchdog', { payload: 'tick' });
    if (out[0] && out[0][0]) {
      const al = this.cc.run('cc-04-alert-logic', out[0][0]);
      if (al[0] && al[0].length) this._publishAlerts(al[0]);
    }
    if (out[1] && out[1][0]) this._compose(out[1][0]);
  }

  /** one simulated second: the robot ticks and publishes, the control center receives, the watchdog runs */
  tick({ robotOnline = true } = {}) {
    clock.advance(1000);
    if (robotOnline) this._deliverRobot(this.robot.tick());
    this._watchdog();
    return this.view;
  }

  ticks(n, opts) { for (let i = 0; i < n; i++) this.tick(opts); return this.view; }

  /** advance time without the robot publishing anything (link outage) */
  silence(seconds) { for (let i = 0; i < seconds; i++) this.tick({ robotOnline: false }); return this.view; }

  /** robot-side manual override (Simulation Lab / inject node); the robot publishes at once */
  override(obj) { const rec = this.robot.override(obj); if (rec) this._deliverRobot(rec); return this.view; }

  /** the operator presses a dashboard button; the command travels over "MQTT" to the robot and the answer comes back */
  press(command) {
    const out = this.cc.run('cc-08-build-command', { payload: command });
    if (!out[0] || !out[0][0]) return this.view;
    this.mqtt.push({ topic: out[0][0].topic, payload: out[0][0].payload, qos: out[0][0].qos });
    this._compose(out[1][0]); // "command sent, waiting for the robot"
    this.pendingView = this.view;
    const rec = this.robot.cmd(out[0][0].payload);
    this._deliverRobot(rec);
    return this.view;
  }

  /** run seconds until predicate(view) is true */
  until(pred, max = 400) {
    for (let i = 0; i < max; i++) { this.tick(); if (pred(this.view)) return this.view; }
    throw new Error('condition not reached; robot state ' + this.view.robot.statusText);
  }

  /** drive the robot until it inspects the given station */
  goTo(station) {
    this.press('GO');
    return this.until((v) => v.robot.state === 'INSPECTING' && v.robot.location === station);
  }
}

module.exports = { SystemRig };
