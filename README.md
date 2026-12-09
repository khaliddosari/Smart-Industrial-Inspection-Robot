# Smart Industrial Inspection Robot with Node-RED and MQTT

CS1434 Internet of Things term project (Al Imam Mohammad Ibn Saud Islamic University, first semester 1448 AH).

A **simulated** inspection robot drives a four-station route (A charging dock, B equipment, C pipeline, D storage),
monitors temperature, gas, obstacles and battery, and reports to a remote **control center** over MQTT. The operator
watches a live dashboard, receives alerts and sends GO / STOP / HOME / RESET commands. No hardware is needed:
sensors and robot behaviour are generated inside Node-RED.

![Dashboard while the robot inspects Station B](docs/screenshots/01-normal-inspecting.png)

```
Robot / sensors --MQTT--> Control Center --> Dashboard        Dashboard --MQTT--> Robot
   (Node-RED tab 1)                              (Node-RED tab 2)
```

## What is in the box

| Deliverable (spec section 10) | Where |
|---|---|
| **Node-RED flow JSON** | [`flows/`](flows/) &ndash; one file per dashboard generation, see below |
| **Project report** (objective, architecture, MQTT design, screenshots, reflection, AI disclosure) | [`docs/Project-Report.docx`](docs/Project-Report.docx) |
| **Dashboard screenshots** (normal, warning, emergency, return/charging, ...) | [`docs/screenshots/`](docs/screenshots/) |
| **Live demo** | [`docs/DEMO_GUIDE.md`](docs/DEMO_GUIDE.md): script, expected results, and answers to likely questions |
| *Online demo (extra)* | <https://iot.khalid-ai.dev>: the same flow running in the browser, see below |

### Which flow file do I import?

Node-RED has two dashboard generations. Import the file that matches the dashboard installed in your Node-RED
(palette manager: `node-red-dashboard` = classic, `@flowfuse/node-red-dashboard` = Dashboard 2.0):

| File | Dashboard package | Dashboard URL |
|---|---|---|
| `flows/smart-industrial-inspection-robot-classic-dashboard.json` | `node-red-dashboard` | `http://localhost:1880/ui` |
| `flows/smart-industrial-inspection-robot-dashboard2.json` | `@flowfuse/node-red-dashboard` | `http://localhost:1880/dashboard/control-center` |

Both contain the identical robot simulation, safety logic and alert logic; only the dashboard widgets differ.
Import (Menu &rarr; Import &rarr; select the file), install the dashboard package if Node-RED asks for it, **Deploy**, and open the dashboard.
The flow connects to the public broker `broker.emqx.io:1883` (no account needed).

> **Topic suffix.** The public broker is shared, so every topic ends in a unique suffix, e.g. `industrial/robot01_<suffix>/telemetry`.
> The files are built with the default suffix `gc753`. To use another one: `npm run build -- --suffix abc12`, or open the
> JSON in a text editor and *Replace All* `robot01_gc753` with `robot01_<yourSuffix>`.

## Run it from this folder (recommended for the demo)

Requires Node.js 22.9 or newer.

```bash
npm install
npm start               # public broker (broker.emqx.io), classic dashboard  -> http://localhost:1880/ui
npm run start:local     # same, but with a local MQTT broker started for you (works offline)
npm run start:d2        # Dashboard 2.0 variant                              -> http://localhost:1880/dashboard/control-center
```

`npm start` builds the flow, installs it into the bundled Node-RED instance and starts it. The editor is at
<http://localhost:1880/>. The dashboard has two tabs: **Control Center** (what the operator sees) and
**Simulation Lab** (instructor tools to set sensor values; also reachable from the "Simulation Lab" link in the overview header).

## Online demo (browser edition)

<https://iot.khalid-ai.dev> (also <https://iot-inspection-robot.vercel.app>) runs the project in any browser, with nothing to install.

Node-RED is a server program and cannot run on a static host such as Vercel, so the site does **not** run Node-RED. It runs the project's
own generated flow with a small Node-RED-compatible runtime ([`web/src/engine.js`](web/src/engine.js)): the 18 Function nodes with their
unmodified source, the Inject timers, the wiring, the 8 MQTT nodes with their topics and QoS, and the dashboard panels (the same HTML, CSS and
JavaScript as the Node-RED dashboard). Nothing is re-implemented: a test fails if a Function node differs from `flows/*-dashboard2.json`, and
the runtime refuses to start on a node type it does not know.

* The robot side and the control center are two separate MQTT clients that talk through a real broker (`broker.emqx.io`, secure WebSocket on
  port 8084). If a network blocks it, the page says so and uses an in-page broker with the same topics and messages.
* Every visit uses its own random topic suffix, so visitors never see each other's robot. The **MQTT & flow** page shows the live traffic, the
  topic base and two commands (`mosquitto_sub`, `mosquitto_pub`) with which an outside client can watch and command the robot of that visit.
* The submitted deliverable is still the Node-RED flow in [`flows/`](flows/); the site only makes it easy to see it work.

```bash
npm run start:web      # build and serve it locally: http://localhost:8080
npm run test:web       # runtime tests (virtual clock), browser tests (in-page broker, MQTT over WebSocket, broker unreachable), clean-checkout build
npm run deploy:web     # deploy the working tree to Vercel production with the Vercel CLI (a push does this automatically, see below)
```

**Deployment.** The Vercel project `iot-inspection-robot` is connected to this GitHub repository: **every push redeploys the site** (production
branch `main`; other branches and pull requests get preview deployments). Vercel builds from a clean checkout with `node tools/build-web.js`, as
configured in [`vercel.json`](vercel.json) (which also sets the security headers, including a Content-Security-Policy that the browser tests run
under). The build needs no `npm install`: it uses only Node.js and files of this repository, and the single third-party file it ships, the MQTT.js
browser bundle, is committed in [`web/vendor/`](web/vendor/) (`npm run vendor:mqtt` refreshes it; a test fails when it is out of date). A test also
builds the site from a copy of exactly the files Git would hold, so a push cannot break the build by relying on `node_modules` or on a generated file.
`web/public` is generated and not committed. Set-up from scratch: `npx vercel link`, `npx vercel git connect`, `npx vercel domains add iot.khalid-ai.dev`
(all from the repository root).

The custom domain `iot.khalid-ai.dev` needs one DNS record at the DNS provider of `khalid-ai.dev` (Cloudflare): a CNAME `iot` pointing to the target
shown by `npx vercel domains inspect iot.khalid-ai.dev` (`cname.vercel-dns.com` also works), with the proxy switched off.

> **The repository is public.** Everything that is pushed is public. `docs/Project-Report.docx` and `tools/build-report.js` contain the team
> members' names and student IDs, and the course specification is in the repository root. Make the repository private on GitHub (Vercel
> still deploys it), or keep those files out of Git, before the first push if that is not wanted.

## How the spec is covered

| Spec | Implementation |
|---|---|
| 3 Route A &rarr; B &rarr; C &rarr; D &rarr; A, states MOVING / INSPECTING / HALTED / RETURNING / CHARGING | Node **Navigation & State Machine**; route map panel |
| 4.1&ndash;4.4 Temperature, gas, obstacle, battery (values vary; instructor can set them) | Nodes **Generate Sensor Readings**, **Battery Model**, **Apply Manual Overrides**; Simulation Lab and inject nodes |
| 5 EMERGENCY HALT, low-battery return, obstacle, STOP, HOME, RESET and the safety priority | Nodes **Robot Safety Monitor**, **Operator Command Gate**, **Navigation & State Machine** |
| 6 MQTT topics `telemetry`, `state`, `alerts`, `control` with a unique suffix | 8 MQTT nodes, two separate MQTT clients; see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| 7 Robot side / control-center side separation, named and grouped nodes, left to right | Three editor tabs, colour-coded groups; enforced by an automated test |
| 8.1&ndash;8.5 Overview, sensors, location, operator panel with command feedback, alert panel | Dashboard panels 01&ndash;06 (plus pop-up notifications) |
| 11 Reflection, AI disclosure | In the report; real build history in [docs/DEVELOPMENT_LOG.md](docs/DEVELOPMENT_LOG.md) |

Decisions where the spec is silent or contradicts itself (e.g. the temperature WARNING range is printed as `< 50 >= 65`)
are listed in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#interpretations-of-the-specification).

## Tests

```bash
npm test                  # 100+ unit tests of the real function-node code (instant)
npm run test:integration  # real Node-RED + local broker, driven over MQTT
npm run test:ui           # real browser clicks the real dashboard (DASHBOARD=v2 for Dashboard 2.0)
npm run test:web          # the browser edition: flow runtime on a virtual clock, and the site in a real browser
npm run test:mutation     # breaks the rules on purpose and checks the tests notice
```

## Tools

| Command | Purpose |
|---|---|
| `npm run build` | Regenerate `flows/*.json` from `src/` (`--suffix <text>`, `--broker <host>`, `--dashboard classic\|v2`) |
| `npm run broker` | Local MQTT broker on port 1883 (no internet needed); `node tools/local-broker.js --ws-port 8083` adds MQTT over WebSocket |
| `npm run build:web` / `npm run start:web` / `npm run deploy:web` | Build, serve locally, deploy the browser edition (`web/public`) |
| `npm run vendor:mqtt` | Refresh the committed MQTT.js browser bundle in `web/vendor/` after upgrading the `mqtt` dev dependency |
| `npm run screenshots` | Re-capture all dashboard screenshots from the running system |
| `node tools/editor-screenshots.js` | Screenshots of the three Node-RED editor tabs |
| `node tools/figures.js` | Re-draw the report diagrams |
| `node tools/build-report.js` | Re-generate `docs/Project-Report.docx` |

## Repository map

```
flows/            the deliverable flow JSON files (generated)
src/functions/    the code of every Function node, one file each, with the documentation shown in the node's Info tab
src/ui/           dashboard panels (HTML/CSS/JS written once, wrapped for both dashboard generations)
src/config.js     every threshold, timing and topic in one place
src/build-flow.js assembles the flow (layout, groups, wiring, MQTT nodes)
web/              the browser edition: flow runtime, page and the committed MQTT.js bundle (the built site, web/public, is generated)
vercel.json       how Vercel builds and serves the browser edition (also read by the local test server)
test/             unit, integration, UI, mutation and browser-edition tests
tools/            starter, local broker, screenshot/figure/report generators
docs/             report, screenshots, figures, architecture notes, demo guide, development log
```

## Troubleshooting

* **Dashboard shows "Waiting for the robot" / no data** &ndash; the robot tab and control-center tab must use the same topic suffix
  (they do unless you edited one MQTT topic by hand), and the broker must be reachable. Offline? Use `npm run start:local`, or point both
  *MQTT broker* config nodes at a local Mosquitto.
* **Red "unknown node" boxes after importing** &ndash; install the dashboard package that matches the file (see the table above).
* **Port 1880 is busy** &ndash; `node tools/start.js --port 1881`.
* **Someone else's robot appears on my dashboard** &ndash; two copies of the project share a topic suffix; change yours (`--suffix`).
* **Two warnings at start-up** (`Projects disabled`, `Using unencrypted credentials`) are expected and harmless: the project does not use
  Node-RED projects and stores no credentials (public broker, no account).
* **`npm run start:local` stops with `EADDRINUSE ... 1883`** &ndash; another MQTT broker (for example Mosquitto) already runs on port 1883.
  Use that one instead: `node tools/start.js --broker localhost` (no second broker is started).

## AI assistance

This project was built with Claude Code (Anthropic). The report contains the full disclosure, and
[docs/DEVELOPMENT_LOG.md](docs/DEVELOPMENT_LOG.md) records what was actually tried, what failed and why.
