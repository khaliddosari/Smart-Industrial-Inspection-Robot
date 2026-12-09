# Test results

Run on 2026-12-09 with Node v24.14.0, Node-RED 5.0.10, node-red-dashboard 3.6.6, @flowfuse/node-red-dashboard 1.39.0.

| Suite | Tests | Passed | Failed | Time |
|---|---:|---:|---:|---:|
| Unit tests (robot logic, control-center logic, flow structure) | 121 | 121 | 0 | 0.2 s |
| Browser edition: the flow runtime runs the real flow (virtual clock); the site builds from a clean checkout | 18 | 18 | 0 | 0.3 s |
| Browser edition: the site in a real browser (in-page broker, real MQTT over WebSocket, broker unreachable) | 18 | 18 | 0 | 15.7 s |
| Integration over MQTT: real Node-RED + broker (classic dashboard flow) | 15 | 15 | 0 | 17.2 s |
| Integration over MQTT: real Node-RED + broker (Dashboard 2.0 flow) | 15 | 15 | 0 | 17.1 s |
| UI tests in a real browser (classic dashboard) | 14 | 14 | 0 | 11.4 s |
| UI tests in a real browser (Dashboard 2.0) | 14 | 14 | 0 | 11.6 s |
| Mutation check: deliberate breakages of the safety rules | 29 breakages | 29 caught | 0 survived | 5.3 s |

Total: 215 automated tests, 0 failing; 29 of 29 mutations caught.

Reproduce with `node tools/test-summary.js` (or the individual `npm run test...` scripts).
