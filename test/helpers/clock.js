'use strict';
/** A controllable clock: replaces the global Date so function nodes (which call Date.now() / new Date()) see fake time. */
const RealDate = Date;
let current = RealDate.UTC(2026, 11, 11, 9, 0, 0); // 11 Dec 2026 09:00:00 UTC, the project due date

class FakeDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(current);
    else super(...args);
  }
  static now() { return current; }
}

const clock = {
  install() { global.Date = FakeDate; },
  uninstall() { global.Date = RealDate; },
  advance(ms) { current += ms; },
  set(ms) { current = ms; },
  now() { return current; }
};

module.exports = { clock };
