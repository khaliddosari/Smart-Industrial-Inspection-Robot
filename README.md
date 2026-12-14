# Smart Industrial Inspection Robot

A simulated inspection robot drives through four stations, reads temperature, gas, obstacles and battery, and reports to a control center over MQTT. The control center shows a live dashboard, raises alerts and sends GO, STOP, RETURN HOME and RESET back to the robot. The whole system is one Node-RED flow.

It also runs in the browser, with nothing to install: <https://iot.khalid-ai.dev>

![The control center while the robot inspects Station B](docs/screenshots/web-normal.png)

## Try it

Open the demo, or run it yourself (below), and press GO. Then use the Simulation Lab to push the robot into trouble:

1. Set gas to **Critical 75**. The robot goes to EMERGENCY HALT at the station it was at, an alert is raised and the warning card turns red.
2. Press GO or RESET. Both are rejected while the gas is still 70 or more.
3. Set gas to **Normal 20**, press RESET, then GO. The robot carries on along the route.
4. Try **Obstacle ahead**, or set the battery to **Return 18**. The robot stops, or drives back to Station A and charges, and ignores GO until it is safe.

![Emergency halt: GO and RESET are rejected while the gas is critical](docs/screenshots/web-emergency.png)

The MQTT tab lists every message between the robot and the control center, with commands you can copy to talk to the robot from your own MQTT client.

![The MQTT tab showing alerts and commands](docs/screenshots/web-mqtt.png)

[docs/DEMO.md](docs/DEMO.md) has a longer walkthrough and shows where each rule sits in the flow.

## Run it with Node-RED

You need Node.js 22.9 or newer.

```
npm install
npm start
```

The dashboard is at <http://localhost:1880/ui> and the Node-RED editor at <http://localhost:1880>. The flow talks to the public broker `broker.emqx.io`.

```
npm start -- --local            start a local MQTT broker too, no internet needed
npm start -- --dashboard v2     use Dashboard 2.0 (at /dashboard) instead of the classic dashboard
npm start -- --suffix team7     use another topic suffix
```

## Use the flow in your own Node-RED

`flows/` has the flow for each dashboard package. Import the one that matches what you have installed.

* `smart-industrial-inspection-robot-classic-dashboard.json` needs `node-red-dashboard`
* `smart-industrial-inspection-robot-dashboard2.json` needs `@flowfuse/node-red-dashboard`

The broker is public, so every topic ends in a suffix: `industrial/robot01_gc753/telemetry` and so on. To use your own, run `npm run build -- --suffix myteam` and import the new file, or find and replace `gc753` in the JSON.

## How it works

The flow has two tabs that only talk through MQTT.

* **Robot and environment** simulates the sensors and battery, applies the safety rules and moves the robot along A, B, C, D and back. It publishes `telemetry` and `state`, and listens on `control`.
* **Control center** reads `telemetry`, `state` and `alerts`, turns readings into alerts, builds the dashboard and publishes the operator's commands on `control`.

When rules conflict, the robot follows this order: emergency halt, low battery return, obstacle, operator commands.

## Browser edition

Node-RED needs a server, so `web/` contains a small Node-RED compatible runtime that runs the same flow inside the page. The robot and the control center are still two separate MQTT clients, talking through `broker.emqx.io` over WebSocket, and each visit gets its own topic suffix.

```
npm run build:web     builds web/public
npm run start:web     serves it at http://localhost:8080
```

The site is deployed on Vercel. The project is connected to this repository, so every push to `main` redeploys it.

## Tests

```
npm test
```

Runs the unit tests, the integration tests (real Node-RED and a local broker), the browser tests of both dashboards and of the web edition. The browser tests need Chrome or Edge installed. `npm run test:unit` runs only the fast ones.

## Folders

```
src/       flow generator: Function node code, dashboard panels, configuration
flows/     the generated flow files
test/      unit, integration, UI and browser tests
tools/     start script, local broker, screenshots, report generator
web/       the browser edition
docs/      design report, screenshots, demo walkthrough
```

`npm run build` regenerates `flows/` from `src/`. `npm run screenshots` takes new screenshots of the Node-RED dashboard and editor.
