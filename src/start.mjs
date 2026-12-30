import { createServer } from 'node:http';
import { createServer as createTLS } from 'node:https';
import { readFileSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createChatGPT } from './chatgpt.mjs';
import { createGateway } from './server.mjs';

try {
  process.loadEnvFile('.env');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const { values } = parseArgs({ options: {
  lan: { type: 'boolean' }, cert: { type: 'string' }, key: { type: 'string' },
  port: { type: 'string' }, help: { type: 'boolean' },
} });
if (values.help) {
  console.log('npm start -- [--port 8787] [--lan | --cert fullchain.pem --key private.pem]');
  process.exit(0);
}
const port = Number(values.port ?? process.env.VISION_PORT ?? 8787);
if (!Number.isInteger(port) || port < 1024 || port > 65534) throw new Error('Choose a port from 1024 through 65534.');
if (Boolean(values.cert) !== Boolean(values.key) || (values.lan && values.cert)) {
  throw new Error('Choose --lan or a pair of --cert and --key files.');
}
const origin = 'http://127.0.0.1:' + port;
const links = Object.values(networkInterfaces()).flat()
  .filter(n => n.family === 'IPv4' && !n.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address))
  .map(n => (values.cert ? 'https://' : 'http://') + n.address + ':' + (values.cert ? port + 1 : port));

function listen(server, address, number) {
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.on('error', err => {
    console.error('Cannot open listener on port %d (%s).', number, err.code);
    process.exit(1);
  });
  server.listen(number, address, () => {
    if (number === port) console.log('Stark Vision • Open ' + origin);
    if (address === '0.0.0.0') console.log('Open Pair device on this computer for the address and token.');
  });
  return server;
}

const chatgpt = createChatGPT({ stateDir: join(homedir(), '.stark-vision'), origin, appName: 'Stark Vision' });
const app = createGateway({ origin, env: process.env, chatgpt, links: values.lan || values.cert ? links : [] });
if (values.lan) console.warn('Unencrypted LAN mode. Only use on a private, trusted network. Never forward this port.');
const servers = [listen(createServer(app.handle), values.lan ? '0.0.0.0' : '127.0.0.1', port)];
if (values.cert) {
  const tls = { cert: readFileSync(values.cert), key: readFileSync(values.key), minVersion: 'TLSv1.2' };
  servers.push(listen(createTLS(tls, app.devices), '0.0.0.0', port + 1));
}
function stop() {
  app.close();
  for (const server of servers) {
    server.close();
    server.closeAllConnections();
  }
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
