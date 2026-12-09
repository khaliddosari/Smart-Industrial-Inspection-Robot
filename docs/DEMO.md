# Live demo notes

Start with `npm start`. Open the dashboard at `http://localhost:1880/ui` and, in a second tab, the Simulation Lab page (hamburger menu, then Simulation Lab).

## Steps

1. Press **GO**. The last command shows "GO accepted", the state is MOVING and then INSPECTING at Station B for 5 seconds, and the pointer moves along the route.
2. Press **STOP**. The route panel says `HALTED: OPERATOR STOP` and the robot stays where it is. **GO** continues.
3. In the Simulation Lab press **Warning 55** (gas). A warning alert appears and the safety status turns to Warning, but the robot keeps going.
4. Press **Critical 75**. The robot goes to EMERGENCY HALT at the station it was at, the alert names that station, and a pop-up appears.
5. Press **GO**. It is rejected, because GO cannot override an emergency. Press **RESET**. It is rejected too, because the gas is still 70 or more.
6. In the Simulation Lab press **Normal 20**, then **RESET** on the dashboard. The robot is HALTED and waits for GO. **GO** starts the route again.
7. Press **Obstacle ahead**. The status is `HALTED: OBSTACLE DETECTED` and GO is rejected. After **Path clear**, GO works.
8. Press **Return 18** (battery). The robot returns to Station A, ignores GO on the way, and charges. GO works again once the battery is above 30 %.

## Where things are in the flow

* **Safety rules:** tab 1, group "Robot: safety rules and navigation". Robot Safety Monitor holds the latches, Operator Command Gate accepts or rejects commands, Navigation and State Machine decides the one published state.
* **Alerts:** tab 2. Alert Logic compares the telemetry with the thresholds and publishes to the alerts topic. Process Alert reads it back for the dashboard and the pop-up.
* **Thresholds and timing:** the Load System Configuration node on tab 0 (the values come from `src/config.js`).
* **Setting a sensor without the dashboard:** tab 1, group "Environment: manual overrides". Click an inject node such as Gas 75 (critical), or edit Custom override and send any of `{"temperature": 58}`, `{"gas": 75}`, `{"obstacle": true}`, `{"battery": 18}`. `{"auto": true}` hands every sensor back to the simulation.
* **Commands from outside:** publish GO, STOP, HOME or RESET to `industrial/robot01_<suffix>/control` with any MQTT client. The robot checks it against the same rules.

## Questions to expect

**Why is the temperature warning band odd in the spec?** It prints `< 50 >= 65`, which can never be true. We read it as above 50 up to 65, so that normal (50 or less), warning and critical (above 65) cover every value.

**What if the robot stops sending data?** The Telemetry Link Watchdog marks the link lost after 5 seconds without telemetry and a critical alert is published. It is resolved when data returns.

**Why does RESET leave the robot halted?** A reset only clears the emergency. The robot moves again when the operator sends GO, so it never starts moving on its own after an emergency.

**Why two MQTT connections?** The robot side and the control center are separate clients, as they would be on two machines. They share nothing but the four topics.
