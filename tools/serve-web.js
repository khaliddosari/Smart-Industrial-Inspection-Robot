#!/usr/bin/env node
'use strict';
/**
 * Serves web/public/ on http://localhost:8080 (the browser edition, for local checks and for the browser tests).
 *
 *   npm run start:web            build, then serve
 *   node tools/serve-web.js --port 8081 --no-build
 *
 * It mimics what Vercel does for a static site: cleanUrls, a 404 for unknown paths and the response headers of vercel.json
 * (including the Content-Security-Policy), so the browser tests exercise the page under the same rules as production.
 */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { build, OUT } = require('./build-web');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png'
};

/** the "headers" rules of vercel.json as [RegExp, {name: value}] pairs */
function loadHeaderRules() {
  const file = path.resolve(__dirname, '..', 'vercel.json'); // the same file Vercel reads
  if (!fs.existsSync(file)) return [];
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  // a Vercel "source" such as /assets/(.*): every (.*) is a wildcard, everything else is literal
  const toRegExp = (source) => new RegExp(`^${source.split('(.*)').map((part) => part.replace(/[.+?^${}|[\]\\()*]/g, '\\$&')).join('.*')}$`);
  return (config.headers || []).map((rule) => [
    toRegExp(rule.source),
    Object.fromEntries(rule.headers.map((h) => [h.key.toLowerCase(), h.value]))
  ]);
}

function startServer({ port = 8080, host = '127.0.0.1', dir = OUT, vercelHeaders = true } = {}) {
  const rules = vercelHeaders ? loadHeaderRules() : [];
  const server = http.createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    let file = path.join(dir, rel);
    if (!file.startsWith(dir)) { res.writeHead(403); res.end('forbidden'); return; }
    if (!fs.existsSync(file) && fs.existsSync(`${file}.html`)) file += '.html';
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); return; }
    const headers = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' };
    for (const [re, h] of rules) if (re.test(rel)) Object.assign(headers, h);
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve({ server, url: `http://${host}:${server.address().port}`, close: () => new Promise((r) => { server.close(r); server.closeAllConnections?.(); }) }));
  });
}

module.exports = { startServer };

if (require.main === module) {
  const args = process.argv.slice(2);
  const port = args.includes('--port') ? Number(args[args.indexOf('--port') + 1]) : 8080;
  if (!args.includes('--no-build')) build();
  startServer({ port }).then((s) => console.log(`Browser edition: ${s.url}/   (Ctrl+C to stop)`)).catch((e) => { console.error(e.message); process.exit(1); });
}
