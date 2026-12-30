import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createSettings, InputError } from './config.mjs';
import { createChat } from './chat.mjs';
import { complete, listLocalModels, ProviderError } from './providers.mjs';
import { ChatGPTError } from './chatgpt.mjs';

const assets = new Map([
  ['/', 'text/html'], ['/app.js', 'text/javascript'], ['/style.css', 'text/css'], ['/mark.svg', 'image/svg+xml'],
].map(([path, type]) => [path, { type, data: readFileSync(new URL('../web' + (path === '/' ? '/index.html' : path), import.meta.url)) }]));

const newToken = () => randomBytes(24).toString('base64url');

function authenticated(req, token) {
  const given = Buffer.from(req.headers.authorization ?? '');
  const expected = Buffer.from('Bearer ' + token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function body(req, limit = 16_384) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new InputError('Send JSON.', 415);
  }
  const chunks = [];
  let size = 0;
  if (Number(req.headers['content-length']) > limit) throw new InputError('Request too large.', 413);
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new InputError('Request too large.', 413);
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* Don't return any part of the submitted data. */ }
  throw new InputError('Send a JSON object.');
}

function json(res, code, value) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(value === undefined ? undefined : JSON.stringify(value));
}

const missing = res => json(res, 404, { error: 'Route not found.' });

export function createGateway({ origin, env = {}, chatgpt, provider = complete, links = [], now }) {
  const host = new URL(origin).host;
  const settings = createSettings(env, chatgpt);
  const chat = createChat({ settings, chatgpt, complete: provider, now });
  const timer = setInterval(chat.expire, 60_000).unref();
  let token = newToken();
  let requestCount = 0;
  let activeBodies = 0;
  let resetAt = 0;
  let authBusy = false;
  const state = () => ({ ...settings.describe(), links });

  async function handle(req, res, devicesOnly = false) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'");
    const local = !devicesOnly && req.socket.remoteAddress === '127.0.0.1' && req.headers.host === host;
    if (!req.url.startsWith('/') || req.url.startsWith('//')) return missing(res);
    const path = req.url.split('?')[0];
    const route = req.method + ' ' + path;
    if (local && route === 'GET /auth/callback') {
      let result = 'failed';
      try {
        if (authBusy) throw new Error();
        authBusy = true;
        try {
          await chatgpt.callback(new URL(req.url, origin));
          settings.select({ provider: 'chatgpt' });
          chat.clear();
          result = 'connected';
        } finally { authBusy = false; }
      } catch { /* A callback may contain sensitive parameters. */ }
      res.writeHead(303, { Location: '/?connection=' + result });
      return res.end();
    }
    const source = req.headers['sec-fetch-site'];
    if ((req.headers.origin && req.headers.origin !== origin) || (source && !['none', 'same-origin'].includes(source))) {
      // Allow the post-OAuth top-level navigation, never cross-origin service calls.
      if (!(route === 'GET /' && local && req.headers['sec-fetch-mode'] === 'navigate')) {
        return json(res, 403, { error: 'Open the local address printed at startup.' });
      }
    }
    if (local && req.method === 'GET' && assets.has(path)) {
      const file = assets.get(path);
      res.writeHead(200, { 'Content-Type': file.type + '; charset=utf-8' });
      return res.end(file.data);
    }
    const desktop = local && req.headers['x-stark-vision'] === 'desktop';
    if (!desktop && !authenticated(req, token)) {
      return json(res, 401, { error: 'Pair this device with the current gateway token.' });
    }
    const owner = desktop ? 'desktop' : 'device';
    if (desktop) {
      if (route === 'GET /admin/state') return json(res, 200, state());
      if (route === 'POST /admin/models') {
        const input = await body(req);
        return json(res, 200, { models: await listLocalModels(settings.connection(input)) });
      }
      if (route === 'PUT /admin/config') {
        const input = await body(req);
        if (input.revision !== settings.current().revision) throw new InputError('Settings changed. Reload this page.', 409);
        settings.select(input);
        chat.clear();
        return json(res, 200, state());
      }
      if (route === 'POST /admin/pair' || route === 'POST /admin/rotate') {
        if (route.endsWith('/rotate')) {
          token = newToken();
          chat.clear();
        }
        return json(res, 200, { token, links });
      }
      if (route === 'POST /admin/connect' || route === 'POST /admin/disconnect') {
        if (authBusy) throw new InputError('Finish the current sign-in first.', 409);
        authBusy = true;
        try {
          if (route.endsWith('/connect')) {
            const { id } = await body(req);
            if (id !== undefined && typeof id !== 'string') throw new InputError('Choose an account.');
            return json(res, 200, { url: await chatgpt.start(id) });
          }
          if (settings.current().provider === 'chatgpt') {
            settings.select({ provider: 'ollama' });
            chat.clear();
          }
          await chatgpt.disconnect();
          return json(res, 200, state());
        } finally { authBusy = false; }
      }
    }

    if (route === 'GET /health') return json(res, 200, { status: 'ok', ...settings.current() });
    if (/^DELETE \/conversations\/[0-9a-f-]{36}$/.test(route)) {
      chat.remove(owner, path.split('/').pop());
      return json(res, 204);
    }
    if (route !== 'POST /chat') return missing(res);
    if (Date.now() >= resetAt) {
      requestCount = 0;
      resetAt = Date.now() + 60_000;
    }
    if (++requestCount > 30 || activeBodies >= 3) throw new InputError('Too many requests. Wait a moment.', 429);
    activeBodies++;
    const abort = new AbortController();
    res.once('close', () => { if (!res.writableEnded) abort.abort(); });
    try {
      const revision = settings.current().revision;
      const input = await body(req, 6 * 1024 * 1024);
      if (!desktop && !authenticated(req, token)) throw new InputError('Pair this device again.', 401);
      input.revision ??= revision;
      return json(res, 200, await chat.send(owner, input, abort.signal));
    } finally { activeBodies--; }
  }

  function listener(devicesOnly) {
    return (req, res) => {
      handle(req, res, devicesOnly).catch(error => {
        if (res.destroyed || res.headersSent) return;
        const safe = error instanceof InputError || error instanceof ProviderError || error instanceof ChatGPTError;
        if (!req.complete) res.setHeader('Connection', 'close');
        json(res, safe ? error.status : 500, { error: safe ? error.message : 'The request could not be completed.' });
      });
    };
  }
  return {
    handle: listener(false),
    devices: listener(true),
    close() { clearInterval(timer); chat.clear(); },
  };
}
