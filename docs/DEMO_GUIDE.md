# Live demo guide

The spec says every group member must understand the whole system and may be questioned individually ("my teammate implemented that
part" is not an answer). This guide is for **learning the system** as much as for running the demo: each step says what to do, what
you should see, and **which node is responsible**, so you can answer "show me where that happens".

## 0. Before the demo (5 minutes)

1. `npm install` once. Start with `npm start` (public broker) or `npm run start:local` (no internet needed).
   Using your own Node-RED instead? Import the matching file from `flows/` (classic dashboard or Dashboard 2.0) and press **Deploy**.
2. Open the **editor** (<http://localhost:1880/>) and the **dashboard** (`/ui`, or `/dashboard/control-center` for Dashboard 2.0) side by side.
3. The dashboard header must say **Telemetry live** (green). If it says *Waiting for the robot*, see *Troubleshooting* in the README.
4. Know your topic suffix: it is at the end of the topic base in every topic (`industrial/robot01_<suffix>/...`) and on the tab-0 comment nodes.

5. Optional backup: open the **online demo** (<https://iot.khalid-ai.dev>) in another browser tab; section 6 explains what it is.

Starting state: robot **CHARGING at Station A**, battery rising from 60 %, safety status NORMAL.

## 1. The script

| # | Do this | You should see | Which node |
|---|---|---|---|
| 1 | Watch for 10 s without touching anything | Temperature and gas change every second, battery rises +2 %/s, telemetry log fills | *Generate Sensor Readings*, *Battery Model* |
| 2 | Press **GO** | Feedback `GO — ACCEPTED`, state MOVING &rarr; INSPECTING at Station B (5 s) &rarr; C &rarr; D; the robot icon follows the track; battery falls 1 %/s while moving, holds while inspecting | *Operator Command Gate*, *Navigation & State Machine* |
| 3 | Press **STOP** while moving | `HALTED — OPERATOR STOP`, robot freezes where it is; **GO** resumes | same |
| 4 | Press **RETURN HOME** mid-route | RETURNING, then CHARGING at Station A; pressing **GO** during the return cancels it and resumes the route | same |
| 5 | Simulation Lab: **Warning 55** and **Warning 58** | Two WARNING alerts, yellow indicators, pop-up; **the robot keeps working** | *Alert Logic* (control center) |
| 6 | Simulation Lab: **Critical 75** (gas) while the robot is at a station | **EMERGENCY HALT**, red everywhere, alert `CRITICAL — Hazardous gas detected — Station C — Gas Level: 75 — Robot: EMERGENCY HALT`, pop-up, the station is named | *Robot Safety Monitor* (robot) &rarr; *Alert Logic* (control center) |
| 7 | Press **GO**, then **RESET** (gas still 75) | Both **rejected by a safety rule** with the reason (shown in the operator panel) | *Operator Command Gate* |
| 8 | Simulation Lab: **Normal 20**, then **RESET** | `RESOLVED` alert; the emergency is still latched until RESET; RESET accepted &rarr; robot **HALTED**; **GO** resumes | latch in *Robot Safety Monitor* |
| 9 | Simulation Lab: **Critical 70** (temperature) | Same as 6, cause TEMPERATURE. Then **Release all sensors to AUTO**, RESET, GO | same |
| 10 | Simulation Lab: **Obstacle ahead** | `HALTED — OBSTACLE DETECTED`, WARNING alert; **GO is rejected** until you click **Path clear**; after that the robot still waits for GO | same |
| 11 | Simulation Lab: battery **Low 28** then **Return 18** | 28 % &rarr; LOW BATTERY WARNING only; 18 % &rarr; the mission is aborted, RETURNING to Station A, **GO ignored**, then CHARGING; GO is refused until the battery **exceeds** 30 % | *Robot Safety Monitor* (low-battery latch) |
| 12 | While RETURNING for low battery, set gas **Critical 75** | EMERGENCY HALT beats the low-battery return. After gas **Normal** + RESET the return **resumes** (not an idle halt) | priority in *Navigation & State Machine* |
| 13 | Show MQTT (see section 3) | The same data on the four topics; a `GO` published by hand is obeyed or rejected by the robot | MQTT nodes |

The four situations the spec asks you to screenshot are in [`docs/screenshots/`](screenshots/): normal (01), warning (02), emergency (03/04),
return and charging (07/08), plus obstacle (06) and the Simulation Lab (09).

## 2. When the instructor changes values

The spec says the instructor "may modify sensor values, battery level, obstacles, and operator commands". Three ways, all equivalent:

1. **Simulation Lab** (dashboard tab 2): presets and sliders.
2. **Inject nodes** in the editor, tab 1, group *Instructor overrides*: click the button on a node such as `Gas 75 · CRITICAL`. Edit **Custom override**
   to send any JSON in the spec's shapes: `{"temperature": 58}`, `{"gas": 75}`, `{"obstacle": true}`, `{"battery": 18}`.
   `{"gas": null}` releases one sensor, `{"auto": true}` releases all.
3. **MQTT** for commands: publish `GO`, `STOP`, `HOME` or `RESET` (any case) to `industrial/robot01_<suffix>/control` from any MQTT client.

Rules of the hand-set values: temperature, gas and obstacle are **held** exactly until released (so RESET stays refused while a critical value is
held); battery is a one-off set that then charges or drains by itself.

## 3. Showing MQTT

Subscribe to `industrial/robot01_<suffix>/#` with any client (MQTT Explorer, `mosquitto_sub -h broker.emqx.io -t "industrial/robot01_<suffix>/#" -v`):
you will see `telemetry` and `state` once a second, `alerts` only when a level changes, and `control` when a button is pressed. In the editor,
the three disabled **DEBUG** nodes on tab 2 can be enabled to print what the control center receives.

## 4. Questions you may get (and where the answer is)

**Architecture**

* *Where is the robot side and where is the control center?* Tab 1 and tab 2. They are different MQTT clients with separate memory; the only
  link is the four topics (a test checks this).
* *Why does the robot, not the dashboard, reject a command?* Defence in depth: a command published by hand from any MQTT client must also be checked.
  The dashboard only displays the robot's answer (`last_command` in the state message).
* *Who creates alerts?* The control center's **Alert Logic** node, from the telemetry it receives; it publishes them to `.../alerts`, and the control
  center's own subscription feeds the alert panel. The robot reports facts; the control center interprets them.
* *Why two MQTT broker config nodes?* So the two halves are genuinely independent clients, as they would be on two machines.
* *Why a unique topic suffix?* `broker.emqx.io` is public: without it, two copies of the project would receive each other's robot.

**Behaviour**

* *What is the safety priority and where is it implemented?* EMERGENCY HALT &gt; LOW-BATTERY RETURN &gt; OBSTACLE &gt; OPERATOR COMMANDS. The state is derived in
  *Navigation & State Machine*; the latches are in *Robot Safety Monitor*; command refusal in *Operator Command Gate*.
* *Why is the emergency "latched"?* The spec requires an operator decision: the reading may drift back to normal, but only a valid RESET clears the halt.
* *What is a valid RESET?* An emergency is active **and** the critical reading is back below its threshold (gas &lt; 70, temperature &le; 65 &deg;C).
* *What happens after RESET?* HALTED; the robot waits for GO. (Every HALT ends only with an explicit GO.)
* *Why can't the operator stop the low-battery return?* The spec: "The operator cannot override the low-battery return." GO, STOP and HOME are refused until the battery exceeds 30 % while charging.
* *How are thresholds defined?* One node, **Load System Configuration** (tab 0), publishes `global.cfg`; both sides read it.
* *Temperature WARNING range?* The spec text is contradictory (`< 50 >= 65`); we use 50 &lt; T &le; 65 (see the interpretation table in docs/ARCHITECTURE.md).

**Implementation**

* *How do values vary?* A random walk with mean reversion around a per-station baseline, clamped to the NORMAL band.
* *How is the robot's position modelled?* A tick counter along the route; a "location" is always a station name (the last one passed).
* *Where do the dashboard numbers come from?* *Compose Dashboard View* turns the control center's memory into one view model; the panels only draw it.
* *What does the watchdog do?* If no telemetry arrives for 5 s it marks the link LOST (CRITICAL alert) so frozen numbers are never mistaken for live ones.
  To see it: in the editor disable the node *Simulation tick (every 1 s)*, deploy, wait 6 s; re-enable to recover.
* *Which QoS and why?* Telemetry 0 (frequent, the next sample replaces it); state, alerts and commands 1 (they must arrive). Nothing is retained.
* *How was it tested?* Unit tests of the real node code, flow-structure rules, integration over MQTT with real Node-RED, UI tests with a real browser
  and mutation tests (see the report, section 7).

## 5. If something goes wrong during the demo

| Symptom | Fix |
|---|---|
| Dashboard says *Waiting for the robot* | Both tabs use the same topic suffix? Broker reachable? `npm run start:local` removes the internet dependency. |
| Buttons do nothing | Check the header says **Telemetry live**; look at the editor status under *Build Operator Command* and *MQTT OUT: .../control* (should say *connected*). |
| Robot stuck in EMERGENCY HALT | Lower the reading (Normal 20 / Normal 38 / Release to AUTO), then RESET, then GO. |
| Everything odd | Simulation Lab &rarr; **Reset simulation** puts the robot back at Station A with all overrides released. |
| Node-RED will not start, or the laptop has no network | Use the online demo (section 6) from any other device; the same script works there. |

## 6. The online demo (browser edition)

<https://iot.khalid-ai.dev> shows the same system without installing anything. **It is not Node-RED**: Node-RED is a server program and cannot run on
a static host such as Vercel. The page runs the project's generated flow in the browser with a small Node-RED-compatible runtime (`web/src/engine.js`):
the Function nodes with their unmodified source, the Inject timers, the wiring, the MQTT nodes with their topics and QoS, and the dashboard panels.
Use it as a backup or to let someone try the system; the Node-RED flow in `flows/` remains the deliverable and the main live demo.

* Everything in section 1 works there: the **Control Center** page is the operator's screen, **Simulation Lab** holds the instructor tools, and
  **MQTT & flow** shows the live MQTT messages, the topic base of that visit, the state of every node (like the status text under a node in the editor)
  and two commands for an outside MQTT client. The top-right chip says which broker is used (`MQTT connected · broker.emqx.io:8084`).
* Every visit gets its own topic suffix, so nobody else's robot appears. To drive the robot of a visit from outside, copy the `mosquitto_pub` command
  from the MQTT & flow page (or use MQTT Explorer / MQTTX with the WebSocket address shown there).
* If the network blocks the public broker, a banner says so and the page switches to an in-page broker (same topics and messages, but no outside client can join).
* Short answers: *Is this the Node-RED flow?* It runs the same generated flow nodes; a test compares every Function node with `flows/*-dashboard2.json`.
  *Why a browser edition?* So the demo is reachable from any device. *Is the MQTT real?* Yes, two separate MQTT clients talk through `broker.emqx.io`.
