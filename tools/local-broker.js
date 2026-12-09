#!/usr/bin/env node
'use strict';
/**
 * A tiny local MQTT broker (Aedes) so the whole project runs with no internet and no account:
 *
 *     npm run broker            ->  mqtt://localhost:1883
 *     node tools/local-broker.js --port 1884 --ws-port 8083     also accept MQTT over WebSocket (ws://localhost:8083/mqtt)
 *
 * The automated integration tests start their own instance on a private port.
 * (Mosquitto works just as well; this one only needs Node.js, which Node-RED already requires.)
 */
const net = require('node:net');

async function startBroker({ port = 1883, host = '127.0.0.1', log = false, wsPort = null } = {}) {
  const { Aedes } = await import('aedes');
  const aedes = await Aedes.createBroker();
  const server = net.createServer(aedes.handle);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  // optional: the same broker over WebSocket, which is what a browser needs (the browser edition of the project uses it)
  let wsServer = null; let httpServer = null;
  if (wsPort !== null) {
    const http = require('node:http');
    const { WebSocketServer, createWebSocketStream } = require('ws');
    httpServer = http.createServer();
    wsServer = new WebSocketServer({ server: httpServer, handleProtocols: (protocols) => (protocols.has('mqtt') ? 'mqtt' : protocols.values().next().value) });
    wsServer.on('connection', (socket, req) => aedes.handle(createWebSocketStream(socket), req));
    await new Promise((resolve, reject) => { httpServer.once('error', reject); httpServer.listen(wsPort, host, resolve); });
  }
  if (log) {
    aedes.on('client', (c) => console.log(`[broker] client connected: ${c.id}`));
    aedes.on('clientDisconnect', (c) => console.log(`[broker] client disconnected: ${c.id}`));
    aedes.on('subscribe', (subs, c) => console.log(`[broker] ${c && c.id} subscribed: ${subs.map((s) => s.topic).join(', ')}`));
  }
  return {
    aedes,
    port,
    host,
    publish: (topic, payload, opts = {}) => new Promise((resolve, reject) => aedes.publish({ topic, payload: Buffer.from(String(payload)), qos: opts.qos || 0, retain: !!opts.retain, cmd: 'publish', dup: false }, (e) => (e ? reject(e) : resolve()))),
    wsPort,
    close: () => new Promise((resolve) => {
      if (wsServer) { for (const c of wsServer.clients) c.terminate(); wsServer.close(); httpServer.close(); httpServer.closeAllConnections?.(); }
      server.close(() => aedes.close(resolve)); server.closeAllConnections?.();
    })
  };
}

module.exports = { startBroker };

if (require.main === module) {
  const portArg = process.argv.indexOf('--port');
  const port = portArg > -1 ? Number(process.argv[portArg + 1]) : 1883;
  const wsArg = process.argv.indexOf('--ws-port');
  const wsPort = wsArg > -1 ? Number(process.argv[wsArg + 1]) : null;
  startBroker({ port, wsPort, log: true }).then((b) => {
    console.log(`Local MQTT broker listening on mqtt://localhost:${b.port}${wsPort !== null ? ` and ws://localhost:${wsPort}/mqtt` : ''}  (Ctrl+C to stop)`);
  }).catch((e) => {
    console.error(`Could not start the local broker on port ${port}: ${e.message}`);
    process.exit(1);
  });
}
