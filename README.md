# Smart Industrial Inspection Robot

Term project for CS1434 Internet of Things. A simulated robot drives through four inspection stations, reads temperature, gas, obstacles and battery, and reports to a control center over MQTT. The control center shows a dashboard, raises alerts and sends GO, STOP, RETURN HOME and RESET back to the robot. It is all one Node-RED flow.

![The dashboard during an emergency halt](docs/screenshots/emergency.png)

The same flow also runs in the browser at <https://iot.khalid-ai.dev>, with nothing to install.

## Run it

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

## Try it

[docs/DEMO.md](docs/DEMO.md) has the steps for the live demo and where to find each part in the flow. The short version: press GO, then use the Simulation Lab page to set gas to 75 and watch the emergency halt, the alert and the rejected commands.

## How it works

The flow has two tabs that only talk through MQTT.

* **Robot and environment** simulates the sensors and battery, applies the safety rules and moves the robot along A, B, C, D and back. It publishes `telemetry` and `state`, and listens on `control`.
* **Control center** reads `telemetry`, `state` and `alerts`, turns readings into alerts, builds the dashboard and publishes the operator's commands on `control`.

When rules conflict, the robot follows this order: emergency halt, low battery return, obstacle, operator commands. The details are in the report in `docs/Project-Report.docx`.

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
docs/      report, screenshots, demo notes
```

`npm run build` regenerates `flows/` from `src/`. `npm run screenshots` takes new screenshots from the running system.

## Browser edition

Node-RED needs a server, so `web/` contains a small Node-RED compatible runtime that runs the same flow inside the page. The robot and the control center are still two separate MQTT clients, talking through `broker.emqx.io` over WebSocket, and each visit gets its own topic suffix.

```
npm run build:web     builds web/public
npm run start:web     serves it at http://localhost:8080
```

The site is deployed on Vercel. The project is connected to this repository, so every push to `main` redeploys it.
