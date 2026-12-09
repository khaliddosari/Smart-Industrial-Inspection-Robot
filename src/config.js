'use strict';
/**
 * Every number the system uses: topics, stations, thresholds, battery and timing.
 * The build turns this object into the "Load System Configuration" function node (tab 0), which publishes it as global.cfg.
 * All function nodes read their thresholds from there.
 *
 * The spec prints the temperature WARNING band as "< 50 >= 65", which can never be true. It is read as above 50 and up to 65,
 * the only reading that fits NORMAL <= 50 and CRITICAL > 65.
 */

// The public broker is shared, so every topic ends in a suffix: industrial/robot01_<suffix>/...
const DEFAULT_SUFFIX = 'gc753';

function sanitizeSuffix(suffix) {
  const s = String(suffix || DEFAULT_SUFFIX).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return s || DEFAULT_SUFFIX;
}

function makeConfig(opts = {}) {
  const suffix = sanitizeSuffix(opts.suffix);
  const topicBase = `industrial/robot01_${suffix}`;

  return {
    version: '1.0.0',
    suffix,
    topicBase,
    topics: {
      telemetry: `${topicBase}/telemetry`,
      state: `${topicBase}/state`,
      alerts: `${topicBase}/alerts`,
      control: `${topicBase}/control`
    },

    // The four inspection stations, in route order.
    stations: [
      { id: 'A', name: 'Station A', area: 'Charging Dock', purpose: 'Robot starting point and charging location' },
      { id: 'B', name: 'Station B', area: 'Equipment Area', purpose: 'Equipment inspection' },
      { id: 'C', name: 'Station C', area: 'Pipeline Area', purpose: 'Gas / leak inspection' },
      { id: 'D', name: 'Station D', area: 'Storage Area', purpose: 'Final inspection point' }
    ],

    // Timing in ticks (one tick is one run of the 1 second Inject node)
    route: {
      legTicks: 4, // ticks needed to drive from one station to the next
      inspectTicks: 5 // ticks spent in INSPECTING at each station
    },

    // Temperature (°C)
    temperature: { min: 20, max: 80, warnAbove: 50, critAbove: 65, unit: '°C' },
    // Gas
    gas: { min: 0, max: 100, warnAtOrAbove: 50, critAtOrAbove: 70, unit: '' },
    // Battery (%)
    battery: {
      startPct: 60, // starts docked and charging
      warnAtOrBelow: 30, // 21 to 30 %: low battery warning
      returnAtOrBelow: 20, // 20 % or less: automatic return to base, the operator cannot override it
      resumeAbove: 30, // the lock is released once the battery is above 30 % while charging
      drainPerTick: 1.0, // % lost per tick while MOVING or RETURNING
      lowReturnDrainPerTick: 0.5, // slower drain during the automatic return
      chargePerTick: 2.0 // % gained per tick while CHARGING
    },

    // Automatic readings random-walk around a baseline per station (the equipment area runs warm, the pipeline has more gas)
    auto: {
      profiles: [
        { temp: 31, gas: 6 }, // Station A - Charging Dock
        { temp: 43, gas: 14 }, // Station B - Equipment Area
        { temp: 38, gas: 27 }, // Station C - Pipeline Area
        { temp: 34, gas: 12 } // Station D - Storage Area
      ],
      tempBand: [24, 48], // automatic readings stay in the NORMAL band
      gasBand: [2, 40],
      hazard: {
        // the optional "random hazard events" switch in the Simulation Lab
        chancePerTick: 0.025,
        minTicks: 6,
        maxTicks: 12
      }
    },

    // Control center: seconds without telemetry before the link counts as lost, and how many alerts are kept
    link: { watchdogSec: 5, alertHistory: 8 }
  };
}

module.exports = { makeConfig, sanitizeSuffix, DEFAULT_SUFFIX };
