# Architecture and design reference

This document is the technical reference for the flow: how the pieces fit, the exact MQTT messages, the rules the robot
enforces, and every place where the course specification was ambiguous and a decision had to be made.

![System architecture](figures/architecture.png)

## 1. Two sides that only talk MQTT

| | Robot / environment side (editor tab 1) | Control-center side (editor tab 2) |
|---|---|---|
| Role | The simulated world: sensors, battery, robot behaviour, safety rules | What a remote operator would run: safety/alert logic, dashboard, commands |
| MQTT out | `.../state`, `.../telemetry` | `.../alerts`, `.../control` |
| MQTT in | `.../control` | `.../telemetry`, `.../state`, `.../alerts` |
| Memory (flow context) | `robot` | `cc` |
| MQTT client | "MQTT broker (robot client)" | "MQTT broker (control-center client)" |

The sides are separate **MQTT clients** and keep separate memory. A unit test fails the build if any robot-side function node reads
the control center's memory (or the other way round), so the only coupling is the four topics plus the read-only configuration
node on tab 0 (`global.cfg`: thresholds, timings, topic names).

### Flow tabs and groups

* **0. Overview & Configuration** &ndash; comment nodes (architecture, MQTT table, instructor cheat-sheet, spec notes) and the node
  **Load System Configuration**, the single source of truth for every number.
* **1. Robot & Environment (Simulation)** &ndash; groups: Start-up &middot; Clock, simulated sensors & battery &middot; Safety rules & navigation &middot;
  Publish to MQTT &middot; Operator commands (MQTT IN) &middot; Instructor overrides &middot; Simulation Lab.
* **2. Control Center (Dashboard)** &ndash; groups: MQTT IN &middot; Process incoming data &middot; Safety & alert logic &rarr; MQTT &middot; Dashboard view model &middot;
  Dashboard widgets &middot; Operator control panel &rarr; MQTT OUT &middot; Start-up & telemetry link watchdog.

Colours: teal = robot, amber = simulated environment, indigo = control center. Every node has a descriptive name, every function node
documents itself in its Info tab, and wires always run left to right (both rules are enforced by `test/unit/flow-structure.test.js`).

### Robot-side data path (one simulation tick = 1 second)

```
Simulation tick --> Generate Sensor Readings --> Battery Model --> Robot Safety Monitor --> Operator Command Gate
                                                                          ^                         |
 MQTT IN .../control --> Parse Operator Command ----------------------------+                       v
 Apply Manual Overrides (inject nodes / Simulation Lab) ---------------------+      Navigation & State Machine
 Initialize Robot State (on deploy) -----------------------------------------+                       |
                                                                                                      v
                                          MQTT OUT .../state  <---  Build State & Telemetry  --->  MQTT OUT .../telemetry
```

Ticks, commands, overrides and start-up all enter the same chain (`msg.event` = `TICK`, `COMMAND`, `OVERRIDE`, `INIT`), so the robot
reacts to a command or an overridden sensor value immediately instead of at the next tick, and the safety rules are written once.

## 2. MQTT contract

Broker: `broker.emqx.io:1883` (public, no account; a local Mosquitto also works). Namespace: `industrial/robot01_<suffix>/` (the suffix is unique, see below).
Nothing is retained; every connection uses a random client id.

| Topic | Direction | QoS | Payload |
|---|---|---|---|
| `.../telemetry` | robot &rarr; control center | 0 | JSON, one sample per tick |
| `.../state` | robot &rarr; control center | 1 | JSON, every tick and immediately after each command |
| `.../alerts` | control center &rarr; all (also read back by the control center) | 1 | JSON, only when a condition changes level |
| `.../control` | control center &rarr; robot | 1 | plain text: `GO`, `STOP`, `HOME`, `RESET` |

Within one sample the **state message is sent before the telemetry message**, so a subscriber already knows the robot's reaction
by the time it sees the reading that caused it. Telemetry also carries the current `state`, so every sample is self-describing
even if messages arrive out of order.

**Telemetry**

```json
{ "temperature": 38.4, "gas": 12, "battery": 64, "obstacle": false, "location": "Station C",
  "state": "INSPECTING", "ts": "2026-12-11T09:00:00.000Z", "seq": 123 }
```

The control center also accepts partial payloads such as `{ "gas": 75 }` or `{ "obstacle": true }` (the spec's examples) and merges them
into the last known picture.

**State**

```json
{ "state": "HALTED", "reason": "OBSTACLE DETECTED", "status_text": "HALTED — OBSTACLE DETECTED",
  "location": "Station B", "area": "Equipment Area", "heading": "Station C",
  "route": { "position": 4, "length": 12, "visited": [], "target": 2 },
  "emergency": null, "low_battery_lock": false, "missions_completed": 0,
  "last_command": { "n": 3, "command": "GO", "result": "REJECTED",
                    "reason": "Obstacle still detected. The path must be clear before the robot can move.",
                    "state_after": "HALTED", "ts": "2026-12-11T09:00:07.100Z", "source": "mqtt" },
  "ts": "2026-12-11T09:00:07.101Z", "seq": 124 }
```

`last_command` is how the dashboard shows the result of every command, including a rejection by a safety rule.

**Alert** (published by the control center's *Alert Logic*)

```json
{ "id": "A5", "ts": "2026-12-11T09:00:12.000Z", "type": "GAS", "severity": "CRITICAL", "status": "ACTIVE",
  "title": "Hazardous gas detected", "station": "Station C", "area": "Pipeline Area",
  "reading": "Gas Level: 76", "value": 76, "robot_state": "EMERGENCY HALT",
  "message": "CRITICAL — Hazardous gas detected — Station C — Gas Level: 76 — Robot: EMERGENCY HALT" }
```

`severity` is `WARNING`, `CRITICAL`, or `INFO` (a RESOLVED notice when a condition returns to normal). `type` is `GAS`, `TEMPERATURE`,
`OBSTACLE`, `BATTERY` or `COMMUNICATION`.

**Control** &ndash; the robot parses leniently: `GO`, `go`, `Return Home`, `RETURN_HOME`, and JSON such as `{"command":"STOP"}` all work.
Anything else is rejected with a message.

## 3. The robot

### Simulation model

| Item | Value |
|---|---|
| Tick | 1 s (Inject node) |
| Route | A &rarr; B &rarr; C &rarr; D &rarr; A; 4 ticks per leg; 5 ticks INSPECTING at each station; one full route = 39 ticks (about 39 s) |
| Start | docked at Station A, state CHARGING, battery 60 % |
| Temperature | random walk around a per-station baseline (31 / 43 / 38 / 34 &deg;C), kept inside the NORMAL band; 1 decimal |
| Gas | random walk around 6 / 14 / 27 / 12; integer |
| Battery | &minus;1 %/tick while MOVING or RETURNING (&minus;0.5 %/tick during the automatic low-battery return), +2 %/tick while CHARGING, unchanged otherwise; one route costs about 24 % |
| Location | always one of the four stations: the one the robot is at, or the last one it passed (`route.position/length` and `heading` give the rest) |

Sensor values change every tick. For the live demo, values can be **pinned** (held exactly) from the Simulation Lab or from the inject
nodes in the editor using the spec's own payload shapes: `{"temperature":58}`, `{"gas":75}`, `{"obstacle":true}`, `{"battery":18}`.
`{"gas":null}` releases one sensor, `{"auto":true}` releases all. Battery is a one-off *set*: it then charges or drains naturally.
Pinning matters: a CRITICAL gas value must *stay* CRITICAL so that RESET is refused until the value is lowered.

### Thresholds

| Sensor | NORMAL | WARNING | CRITICAL |
|---|---|---|---|
| Temperature (20&ndash;80 &deg;C) | &le; 50 | &gt; 50 and &le; 65 | &gt; 65 &rarr; EMERGENCY HALT |
| Gas | 0&ndash;49 | 50&ndash;69 | &ge; 70 &rarr; EMERGENCY HALT |
| Obstacle | false | &ndash; | true &rarr; HALTED (shown as WARNING) |
| Battery | &gt; 30 % | 21&ndash;30 % (LOW BATTERY WARNING) | &le; 20 % &rarr; AUTO RETURN TO BASE |

### States and the safety priority

![Robot states and priority](figures/state-machine.png)

The published state is *derived* every time from three latches and the current activity, in strict priority order:

1. **EMERGENCY HALT** &ndash; latched by a CRITICAL gas or temperature reading; cleared only by a valid RESET.
2. **Low-battery return** &ndash; latched at battery &le; 20 %; the robot aborts the mission, ignores GO / STOP / HOME, returns to Station A and
   charges; the latch is released only when the battery **exceeds** 30 % *while charging*.
3. **Obstacle / STOP / post-RESET hold (HALTED)** &ndash; the robot stays put until the operator sends GO.
4. Normal activity: MOVING, INSPECTING, RETURNING (route complete or HOME), CHARGING.

### Command rules (enforced by the robot, not by the dashboard)

| Command | Accepted when | Rejected / ignored when |
|---|---|---|
| **GO** | docked or paused: starts / resumes the route; during a HOME return: cancels it and resumes the route | EMERGENCY HALT active &middot; low-battery return or lock in force &middot; obstacle still detected |
| **STOP** | any normal state: HALTED at the current position (resume with GO) | EMERGENCY HALT (already stopped) &middot; low-battery return |
| **HOME** | MOVING / INSPECTING / HALTED: RETURNING to Station A, then CHARGING | EMERGENCY HALT &middot; obstacle detected |
| **RESET** | EMERGENCY HALT active **and** gas &lt; 70 **and** temperature &le; 65: clears it; the robot is then HALTED and waits for GO | no emergency is active &middot; a critical reading is still present |

Every command produces a result (`ACCEPTED` / `REJECTED`, with a reason) that travels back in the next state message.

## 4. The control center

* **Process Telemetry / Process Robot State / Process Alert** validate and parse incoming JSON (bad payloads are ignored with a warning,
  partial payloads are merged), keep the latest picture in memory, and maintain a 60-point history and an 8-row telemetry log.
* **Alert Logic** compares the current level of each sensor with the previous level and publishes an alert on every *change*
  (edge-triggered, so a persistent hazard does not flood the panel): NORMAL &rarr; WARNING, any &rarr; CRITICAL, CRITICAL &rarr; WARNING ("reduced, still
  above normal") and a RESOLVED notice when back to normal. The alert states the robot's reaction, e.g.
  `CRITICAL — Hazardous gas detected — Station C — Gas Level: 76 — Robot: EMERGENCY HALT`.
* **Telemetry Link Watchdog** &ndash; no telemetry for more than 5 s: the link is marked LOST, a CRITICAL "link lost" alert is published, and the
  overall status becomes CRITICAL so the operator never trusts frozen numbers; a RESOLVED alert follows when data resumes.
* **Compose Dashboard View** &ndash; builds one view-model object (sensor levels, overall safety verdict, alert and command feedback, history)
  that every panel renders. The panels contain no business rules.
* **Build Operator Command** &ndash; validates a button press, marks it *pending* ("sent, waiting for the robot") and publishes the plain-text command.

### Dashboard panels (spec section 8)

| Panel | Spec | Content |
|---|---|---|
| 01 Robot overview | 8.1 | robot state, current station, battery, **overall safety status** (green / yellow / red icon and word), latest active alert, link status |
| 02 Sensor monitoring | 8.2 | temperature, gas, obstacle, battery as stat tiles: value, status pill, threshold-zone meter, 60 s sparkline with hover read-out |
| 03 Robot location | 8.3 | the four stations as a route; current station highlighted, robot icon on the track tagged with its state, inspected stations checked |
| 04 Operator control panel | 8.4 | GO / STOP / RETURN HOME / RESET buttons, current status text (e.g. `HALTED — OBSTACLE DETECTED`), and the last command's result and reason, including rejections |
| 05 Alert panel | 8.5 | most recent alert: type, severity, station, sensor reading, robot state, one-line message; history |
| 06 Telemetry log | (table view) | the last 8 samples as a table (the accessible twin of the sparklines) |

Status colours are never the only cue: every level appears as an icon (🟢 NORMAL, 🟡 WARNING, 🔴 CRITICAL) **and** a word, and warning
or critical values in the log also carry a marker.

### Simulation Lab (dashboard tab 2)

Instructor tools: sliders and presets for temperature, gas and battery, an obstacle switch, "release to AUTO", an optional random hazard
mode and "reset simulation". It sends exactly the same JSON as the inject nodes. It is part of the simulated environment, not of the control center.

## 5. Two dashboard generations from one source

The panels are plain HTML/CSS/JavaScript with one contract (`init(root, send)` / `render(root, view)`), wrapped by a small adapter per
dashboard generation (`src/ui/classic.js`, `src/ui/dashboard2.js`). Lessons that shaped the code are in the development log; in short:

* the classic dashboard measures an "auto height" widget **once**, so every panel has a deterministic height (static skeleton, fixed row
  counts, clamped text);
* Dashboard 2.0 ignores a click that lands where its own icon element and label meet, so the button symbols are part of the label text.

## Interpretations of the specification

| # | Where | What the spec says | What we did and why |
|---|---|---|---|
| 1 | 4.1 | WARNING printed as `< 50°C >= 65° C` (impossible) | WARNING = above 50 and up to 65 &deg;C; consistent with NORMAL &le; 50 and CRITICAL &gt; 65 |
| 2 | 8.1 | status icons in the file are corrupted characters | green / yellow / red circles with the words NORMAL / WARNING / CRITICAL |
| 3 | 5 | RESET "clears EMERGENCY HALT" | after a valid RESET the robot is **HALTED** and needs an explicit GO (GO never overrides an emergency) |
| 4 | 4.3 | obstacle &rarr; HALTED, nothing about clearing | stays HALTED after the obstacle clears ("OBSTACLE CLEARED, AWAITING GO"); GO is rejected while the obstacle is present. Rule of thumb: every HALT ends only with GO |
| 5 | 4.3 | where the obstacle applies | any state except under EMERGENCY HALT or low-battery return (higher priority) |
| 6 | 3, 5 | initial state | docked at Station A, CHARGING, battery 60 % (so charging is visible from the first second) |
| 7 | 4.4 | "returns to NORMAL" after charging above 30 % | the lock is released; the robot stays CHARGING (battery keeps rising) and accepts GO |
| 8 | 5 | STOP "pauses it at its current location" | also valid while docked (HALTED at the dock; HOME resumes charging); refused during the low-battery return (operator cannot override it) |
| 9 | 7 | robot side lists MQTT Out for telemetry and state only | alerts are generated by the control center's alert logic from the telemetry it receives and published to `.../alerts`; the robot reports facts, the control center interprets them |
| 10 | 8.1 | three-level indicators | obstacle = WARNING; battery 21&ndash;30 % = WARNING; battery &le; 20 % = CRITICAL |
| 11 | 3 | robot location while between stations | `location` is always a station (the last one passed); progress along the route and `heading` are extra fields |
| 12 | 4 | sensor values "must vary" but the instructor may "provide specific values" | automatic values vary every tick; manual values are held until released |
| 13 | 6 | telemetry example payload | the telemetry also carries `state`, `ts` and `seq` (superset of the example) |
| 14 | 6 | public broker | every topic ends in a unique suffix; defaults to a random one, set your own with `npm run build -- --suffix <text>` |

## Testing strategy

| Level | What it proves | Where |
|---|---|---|
| Unit | the real function-node source files, wired like the flow, obey every rule in the spec (boundaries, priorities, command rules); control-center alert/format logic with a fake clock | `test/unit/robot.test.js`, `control-center.test.js` |
| Flow structure | naming, grouping, left-to-right wiring, no overlapping groups, topics per tab, side separation, deterministic build | `test/unit/flow-structure.test.js` |
| Integration | real Node-RED + real MQTT broker, driven only over MQTT and the inject buttons; log free of errors | `test/integration/` |
| UI | a real browser clicks the real dashboard (both generations) and reads what the panels show | `test/ui/` |
| Mutation | 29 deliberate breakages of the rules; every one must make the unit tests fail | `test/mutation/run.js` |
