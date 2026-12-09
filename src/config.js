'use strict';
/**
 * Single source of truth for every number the system uses.
 *
 * The build script turns this object into the "Load System Configuration" function node
 * (flow tab "0. Overview & Configuration"), which publishes it as global.cfg at deploy time.
 * Every function node reads its thresholds/timings from global.cfg, so changing a value here
 * (or in that node, inside the editor) changes the behaviour of the robot AND the control center.
 *
 * Interpretation notes (the course spec has two typos that we resolved as follows):
 *  - Temperature WARNING is printed as "< 50°C >= 65°C", which can never be true. We read it as
 *    "above 50 °C and up to 65 °C", which is the only reading consistent with NORMAL <= 50 and
 *    CRITICAL > 65.
 *  - The status icons in the spec file are corrupted (U+FFFD); we use green / yellow / red circles.
 */

// The public broker is shared with everybody, so every topic ends in a unique suffix (industrial/robot01_<suffix>/...).
// This default is random: two copies of the project can never receive each other's robot unless they use the same suffix.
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

    // The four inspection stations, in route order (Section 3 of the spec).
    stations: [
      { id: 'A', name: 'Station A', area: 'Charging Dock', purpose: 'Robot starting point and charging location' },
      { id: 'B', name: 'Station B', area: 'Equipment Area', purpose: 'Equipment inspection' },
      { id: 'C', name: 'Station C', area: 'Pipeline Area', purpose: 'Gas / leak inspection' },
      { id: 'D', name: 'Station D', area: 'Storage Area', purpose: 'Final inspection point' }
    ],

    // Simulation timing, measured in ticks. One tick = one run of the 1-second Inject node.
    route: {
      legTicks: 4, // ticks needed to drive from one station to the next
      inspectTicks: 5 // ticks spent in INSPECTING at each station
    },

    // Section 4.1 - Temperature (°C)
    temperature: { min: 20, max: 80, warnAbove: 50, critAbove: 65, unit: '°C' },
    // Section 4.2 - Gas concentration
    gas: { min: 0, max: 100, warnAtOrAbove: 50, critAtOrAbove: 70, unit: '' },
    // Section 4.4 - Battery (%)
    battery: {
      startPct: 60, // the robot starts docked and charging, so the charging behaviour is visible from the first second
      warnAtOrBelow: 30, // 21-30 % -> LOW BATTERY WARNING
      returnAtOrBelow: 20, // <= 20 % -> AUTO RETURN TO BASE (cannot be overridden by the operator)
      resumeAbove: 30, // the low-battery lock is released once the battery EXCEEDS 30 % while charging
      drainPerTick: 1.0, // % lost per tick while MOVING / RETURNING
      lowReturnDrainPerTick: 0.5, // gentler drain during the automatic low-battery return (limp-home mode)
      chargePerTick: 2.0 // % gained per tick while CHARGING
    },

    // Section 4 - "values must vary during normal operation": the simulator random-walks around a
    // per-station baseline. Baselines differ by area so the data looks like a real facility
    // (equipment area runs warm, pipeline area has a little more background gas).
    auto: {
      profiles: [
        { temp: 31, gas: 6 }, // Station A - Charging Dock
        { temp: 43, gas: 14 }, // Station B - Equipment Area
        { temp: 38, gas: 27 }, // Station C - Pipeline Area
        { temp: 34, gas: 12 } // Station D - Storage Area
      ],
      tempBand: [24, 48], // automatic readings stay inside the NORMAL band
      gasBand: [2, 40],
      hazard: {
        // optional "random hazard events" switch in the Simulation Lab
        chancePerTick: 0.025,
        minTicks: 6,
        maxTicks: 12
      }
    },

    // Control-center side
    link: { watchdogSec: 5, historyPoints: 60, telemetryLogRows: 8, alertHistory: 8 }
  };
}

module.exports = { makeConfig, sanitizeSuffix, DEFAULT_SUFFIX };
