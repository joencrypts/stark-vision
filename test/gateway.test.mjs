import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { createGateway } from '../src/server.mjs';
import { ProviderError } from '../src/providers.mjs';
import { imageLimit } from '../src/chat.mjs';

const desktopHeaders = { 'x-stark-vision': 'desktop' };
const frame = Buffer.from([255, 216, 255, 224, 0, 4, 0, 0, 255, 217]).toString('base64');
const apiKey = 'synthetic-provider-key';
const loginUrl = 'https://auth.example.invalid/authorize';

// Two real loopback listeners share one gateway. Only the model and identity
// services are replaced. No credentials, account discovery or outbound fetch.
async function fixture(t, { env, answer = () => 'A blue mug.', now } = {}) {
  const calls = [];
  const auth = { connected: false, started: [], callbacks: [], turns: [] };
  const chatgpt = {
    status: () => ({ connected: auth.connected, model: 'test-chatgpt' }),
    async start(id) { auth.started.push(id); return loginUrl; },
    async callback(url) {
      auth.callbacks.push(url.pathname);
      if (url.searchParams.get('code') !== 'accepted') throw new Error('confidential-callback-detail');
      auth.connected = true;
    },
    async complete(input) { auth.turns.push(input); return 'Plan answer'; },
    async disconnect() { auth.connected = false; },
  };
  const provider = async (settings, input) => {
    calls.push({ settings, input });
    return answer(input);
  };
  const desktop = createServer();
  const devices = createServer();
  let gateway;
  t.after(() => {
    gateway?.close();
    for (const server of [desktop, devices]) {
      server.close();
      server.closeAllConnections();
    }
  });
  for (const server of [desktop, devices]) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  const origin = 'http://127.0.0.1:' + desktop.address().port;
  gateway = createGateway({ origin, env, chatgpt, provider, now });
  desktop.on('request', gateway.handle);
  devices.on('request', gateway.devices);

  // Use native HTTP so tests exercise explicit Host values and inspect OAuth
  // redirects without following them.
  function send(path, { device = false, token, admin = !device, body, raw, method, headers, signal } = {}) {
    const data = body === undefined ? raw : JSON.stringify(body);
    const options = {
      host: '127.0.0.1', port: (device ? devices : desktop).address().port, path, signal,
      method: method ?? (data === undefined ? 'GET' : 'POST'),
      headers: {
        ...(admin && desktopHeaders),
        ...(token && { authorization: 'Bearer ' + token }),
        ...(data !== undefined && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }),
        ...headers,
      },
    };
    return new Promise((resolve, reject) => {
      const req = request(options, res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { text += chunk; });
        res.on('error', reject);
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
      });
      req.on('error', reject);
      req.end(data);
    });
  }
  async function api(path, options = {}, expected = 200) {
    const response = await send(path, options);
    assert.equal(response.status, expected, path + ' returned ' + response.status);
    assert.equal(response.headers['cache-control'], 'no-store');
    if (expected === 204) return assert.equal(response.text, '');
    assert.match(response.headers['content-type'], /^application\/json/);
    return JSON.parse(response.text);
  }
  const pair = async () => (await api('/admin/pair', { method: 'POST' })).token;
  const chat = (body, status = 200, options = {}) => api('/chat', { ...options, body }, status);
  const select = (body, status = 200) => api('/admin/config', { method: 'PUT', body }, status);
  return { origin, devices, calls, auth, send, api, pair, chat, select };
}

test('only same-origin desktop requests can load settings, pair, or change providers', async t => {
  const { send, api, origin, pair } = await fixture(t);
  const page = await send('/', { admin: false });
  assert.equal(page.status, 200);
  assert.equal(page.headers['x-frame-options'], 'DENY');
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(page.headers['cache-control'], 'no-store');
  assert.equal((await send('/app.js', { admin: false })).status, 200);
  await api('/admin/state', { admin: false }, 401);
  await api('/admin/state', { headers: { host: 'localhost:1' } }, 401);
  await api('/admin/state', { headers: { origin } });
  await api('/admin/state', { headers: { origin: 'https://other.invalid' } }, 403);
  await api('/admin/state', { headers: { 'sec-fetch-site': 'cross-site' } }, 403);
  await api('/admin/pair', { method: 'POST', headers: { origin: 'null' } }, 403);
  const token = await pair();
  const device = { device: true, token };
  const pretendDesktop = { device: true, admin: true, headers: { host: new URL(origin).host } };
  await api('/admin/state', pretendDesktop, 401);
  await api('/admin/state', { ...pretendDesktop, token }, 404);
  await api('/admin/rotate', { ...device, method: 'POST' }, 404);
  await api('/admin/config', { ...device, method: 'PUT', body: { provider: 'openai' } }, 404);
  await api('/auth/callback?code=accepted', device, 404);
  await api('/', device, 404);
  await api('/health', { device: true, token: 'wrong-token' }, 401);
  const health = await api('/health', device);
  assert.equal(health.provider, 'ollama');
  assert.equal(health.configured, true);
  assert.deepEqual(Object.keys(health).sort(), ['configured', 'model', 'provider', 'revision', 'status']);
});

test('settings redact keys, reject stale writes and never carry a key to another endpoint', async t => {
  const { api, select, chat, calls } = await fixture(t, { env: { OPENAI_API_KEY: apiKey, VISION_PROVIDER: 'openai' } });
  const state = await api('/admin/state');
  assert.equal(JSON.stringify(state).includes(apiKey), false);
  assert.equal(state.providers.find(p => p.id === 'openai').hasKey, true);
  const initial = await chat({ text: 'Start' });
  assert.equal(calls[0].settings.apiKey, apiKey);
  assert.equal(JSON.stringify(initial).includes(apiKey), false);
  await select({ revision: state.revision, provider: 'openai', baseUrl: 'https://other.invalid' }, 400);
  await select({ revision: state.revision, provider: 'custom', model: 'v', baseUrl: 'http://other.invalid' }, 400);
  const profile = { provider: 'custom', model: 'fixture', baseUrl: 'https://one.invalid/v1' };
  const first = await select({ ...profile, apiKey, revision: state.revision });
  assert.equal(JSON.stringify(first).includes(apiKey), false);
  await select({ provider: 'ollama', revision: state.revision }, 409);
  await chat({ revision: state.revision, text: 'Old model' }, 409);
  await chat({ conversation_id: initial.conversation_id, text: 'Old thread' }, 409);
  assert.equal(calls.length, 1);
  const same = await select({ ...profile, model: 'other', revision: first.revision });
  await chat({ text: 'Test' });
  assert.equal(calls.at(-1).settings.apiKey, apiKey);
  const next = await select({ ...profile, baseUrl: 'https://two.invalid/v1', revision: same.revision });
  assert.equal(next.providers.find(p => p.id === 'custom').hasKey, false);
  await chat({ text: 'Test', apiKey, provider: 'openai', baseUrl: 'https://three.invalid' });
  assert.deepEqual(calls.at(-1).settings, { ...profile, apiKey: '', baseUrl: 'https://two.invalid/v1' });
  const unconfigured = await select({ provider: 'openai', apiKey: '', revision: next.revision });
  assert.equal(unconfigured.configured, false);
  await chat({ text: 'Test' }, 409);
  assert.equal(calls.length, 3);
});

test('ChatGPT sign-in redirects without callback secrets, routes turns, and disconnects', async t => {
  const { api, select, chat, send, auth, calls } = await fixture(t);
  const initial = await api('/admin/state');
  await select({ provider: 'chatgpt', revision: initial.revision }, 409);
  await api('/admin/connect', { body: { id: 1 } }, 400);
  assert.deepEqual(await api('/admin/connect', { body: { id: 'test-account' } }), { url: loginUrl });
  assert.deepEqual(auth.started, ['test-account']);
  const redirect = code => send('/auth/callback?code=' + code, { admin: false, headers: { 'sec-fetch-site': 'cross-site' } });
  const failed = await redirect('rejected');
  assert.equal(failed.status, 303);
  assert.equal(failed.headers.location, '/?connection=failed');
  assert.equal(failed.text, '');
  assert.equal((await api('/admin/state')).provider, initial.provider);
  const connected = await redirect('accepted');
  assert.equal(connected.status, 303);
  assert.equal(connected.headers.location, '/?connection=connected');
  assert.equal(connected.text, '');
  const response = await chat({ text: 'Read this', images: [frame] });
  assert.equal(response.provider, 'chatgpt');
  assert.equal(response.text, 'Plan answer');
  assert.deepEqual(auth.turns[0].images, [frame]);
  assert.equal(calls.length, 0);
  const after = await api('/admin/disconnect', { method: 'POST' });
  assert.equal(after.provider, 'ollama');
  assert.equal(after.chatgpt.connected, false);
  await chat({ conversation_id: response.conversation_id, text: 'More' }, 409);
  await chat({ text: 'Start over' });
  assert.equal(calls.length, 1);
});

test('invalid request shapes, JPEGs and oversized bodies never reach inference', async t => {
  const { api, chat, calls } = await fixture(t);
  await api('/chat', { raw: '{}', headers: { 'content-type': 'text/plain' } }, 415);
  for (const raw of ['{', 'null', '[]', '"text"']) await api('/chat', { raw }, 400);
  for (const body of [
    {}, { text: '   ' }, { text: 1 }, { text: 'a'.repeat(8001) }, { text: 'test', mode: 'unknown' },
    { images: frame }, { images: [123] }, { images: [frame, frame] }, { images: ['data:image/jpeg;base64,' + frame] },
    { images: [Buffer.from('invalid JPEG').toString('base64')] }, { images: [frame + ' '] },
  ]) await chat(body, 400);
  await chat({ images: ['A'.repeat(Math.ceil(imageLimit / 3) * 4 + 4)] }, 413);
  // The byte just past the limit can fit in the same number of base64 characters.
  await chat({ images: [Buffer.alloc(imageLimit + 1).toString('base64')] }, 413);
  // The declared limit is enforced before the client sends its first byte.
  await api('/chat', { raw: '', headers: { 'content-length': 6 * 1024 * 1024 + 1 } }, 413);
  await api('/admin/config', { method: 'PUT', body: { model: 'x'.repeat(16_384) } }, 413);
  assert.equal(calls.length, 0);
});

test('one frame per turn, six text turns of context, isolated owners and expiry', async t => {
  let time = 0;
  const { chat, api, pair, calls } = await fixture(t, { now: () => time });
  const device = { device: true, token: await pair() };
  const first = await chat({ mode: 'read', images: [frame] }, 200, device);
  const id = first.conversation_id;
  assert.match(calls[0].input.system, /transcribe/i);
  assert.ok(calls[0].input.text);
  assert.deepEqual(calls[0].input.images, [frame]);
  const followup = { conversation_id: id, text: 'Again' };
  await chat(followup, 409);
  await api('/conversations/' + id, { method: 'DELETE' }, 204);
  const second = await chat(followup, 200, device);
  assert.equal(second.conversation_id, id);
  assert.deepEqual(calls[1].input.images, []);
  assert.deepEqual(calls[1].input.history, [
    { role: 'user', content: calls[0].input.text }, { role: 'assistant', content: first.text },
  ]);
  for (let n = 1; n <= 7; n++) await chat({ ...followup, text: 'turn-' + n }, 200, device);
  assert.equal(calls.at(-1).input.history.length, 12);
  assert.equal(calls.at(-1).input.history[0].content, 'turn-1');
  time += 30 * 60 * 1000;
  await chat(followup, 409, device);
  const fresh = await chat({ text: 'New' }, 200, device);
  assert.notEqual(fresh.conversation_id, id);
  assert.deepEqual(calls.at(-1).input.history, []);
});

// Hold requests until the gateway cancels them. The barriers let tests change
// state only once inference has actually started, without timing assumptions.
function stalled(count = 1) {
  const started = Promise.withResolvers();
  const cancelled = Promise.withResolvers();
  const signals = [];
  function answer({ text, signal }) {
    if (text !== 'Hold') return 'Ready';
    return new Promise((resolve, reject) => {
      signals.push(signal);
      signal.addEventListener('abort', () => {
        reject(new ProviderError(499, 'Cancelled.'));
        if (signals.every(s => s.aborted)) cancelled.resolve();
      }, { once: true });
      if (signals.length === count) started.resolve();
    });
  }
  return { answer, started: started.promise, cancelled: cancelled.promise, signals };
}

test('a concurrent turn is rejected and deleting the conversation cancels inference', { timeout: 5000 }, async t => {
  const gate = stalled();
  const { chat, api, calls } = await fixture(t, gate);
  const { conversation_id } = await chat({ text: 'Start' });
  const pending = chat({ conversation_id, text: 'Hold' }, 499);
  await gate.started;
  await chat({ conversation_id, text: 'Overlap' }, 429);
  await api('/conversations/' + conversation_id, { method: 'DELETE' }, 204);
  await pending;
  assert.ok(gate.signals[0].aborted);
  await chat({ conversation_id, text: 'Repeat' }, 409);
  assert.equal(calls.length, 2);
});

test('settings changes abort all three in-flight requests and free the slots', { timeout: 5000 }, async t => {
  const gate = stalled(3);
  const { api, chat, select } = await fixture(t, gate);
  const { revision } = await api('/admin/state');
  const requests = Promise.all(Array.from({ length: 3 }, () => chat({ text: 'Hold' }, 499)));
  await gate.started;
  await chat({ text: 'Fourth' }, 429);
  await select({ provider: 'lmstudio', revision });
  await requests;
  assert.ok(gate.signals.every(s => s.aborted));
  assert.equal((await chat({ text: 'New' })).provider, 'lmstudio');
});

test('a dropped HTTP client cancels its own request', { timeout: 5000 }, async t => {
  const gate = stalled();
  const { chat } = await fixture(t, gate);
  const controller = new AbortController();
  const pending = chat({ text: 'Hold' }, 200, { signal: controller.signal });
  await gate.started;
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await gate.cancelled;
  assert.equal((await chat({ text: 'Next' })).text, 'Ready');
});

test('rotating a device token aborts the active turn and revokes both the token and thread', { timeout: 5000 }, async t => {
  const gate = stalled();
  const { api, pair, chat } = await fixture(t, gate);
  const device = { device: true, token: await pair() };
  assert.equal(await pair(), device.token);
  const { conversation_id } = await chat({ text: 'Start' }, 200, device);
  const pending = chat({ text: 'Hold', conversation_id }, 499, device);
  await gate.started;
  const { token } = await api('/admin/rotate', { method: 'POST' });
  await pending;
  assert.notEqual(token, device.token);
  await api('/health', device, 401);
  await chat({ text: 'Again' }, 401, device);
  await chat({ text: 'Again', conversation_id }, 409, { device: true, token });
  await chat({ text: 'New' }, 200, { device: true, token });
});

test('an unfinished upload cannot outlive its pairing token or settings revision', { timeout: 5000 }, async t => {
  const { devices, api, pair, select, calls } = await fixture(t);
  async function uploadWhile(change, status) {
    const token = await pair();
    const arrived = once(devices, 'request');
    const upload = request({
      host: '127.0.0.1', port: devices.address().port, method: 'POST', path: '/chat',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    });
    const reply = once(upload, 'response');
    upload.write('{"text":"');
    await arrived;
    await change();
    upload.end('Begin"}');
    const [res] = await reply;
    res.resume();
    assert.equal(res.statusCode, status);
  }
  await uploadWhile(() => api('/admin/rotate', { method: 'POST' }), 401);
  const { revision } = await api('/admin/state');
  await uploadWhile(() => select({ provider: 'lmstudio', revision }), 409);
  assert.equal(calls.length, 0);
});

test('unexpected errors stay private while known provider statuses survive', async t => {
  const { chat } = await fixture(t, {
    answer({ text }) {
      if (text === 'retry') throw new ProviderError(429, 'Please wait.');
      throw new Error('confidential ' + apiKey);
    },
  });
  assert.deepEqual(await chat({ text: 'error' }, 500), { error: 'The request could not be completed.' });
  assert.deepEqual(await chat({ text: 'retry' }, 429), { error: 'Please wait.' });
});

test('the per-minute cap applies across listeners without blocking health checks', async t => {
  const { api, pair, chat, calls } = await fixture(t);
  const device = { device: true, token: await pair() };
  for (let n = 0; n < 30; n++) await chat({ text: 'Turn' }, 200, n % 2 ? device : {});
  await chat({ text: 'Extra' }, 429, device);
  await api('/health', device);
  assert.equal(calls.length, 30);
});

test('model discovery stays on loopback and never forwards saved credentials to a new endpoint', async t => {
  const { api, pair } = await fixture(t, { env: { OLLAMA_API_KEY: apiKey } });
  const calls = [];
  const local = createServer((req, res) => {
    calls.push([req.method, req.url, req.headers.authorization]);
    res.setHeader('content-type', 'application/json');
    const data = ['vision-b', null, 'vision-a', 'vision-a', 'unsafe\nid'].map(id => ({ id }));
    res.end(JSON.stringify({ data }));
  }).listen(0, '127.0.0.1');
  t.after(() => { local.close(); local.closeAllConnections(); });
  await once(local, 'listening');
  const body = { provider: 'ollama', baseUrl: 'http://127.0.0.1:' + local.address().port + '/v1' };
  const path = '/admin/models';
  const before = await api('/admin/state');
  await api(path, { device: true, token: await pair(), body }, 404);
  await api(path, { body: { provider: 'openai' } }, 400);
  await api(path, { body: { provider: 'ollama', baseUrl: 'https://example.invalid/v1' } }, 400);
  assert.deepEqual(await api(path, { body }), { models: ['vision-a', 'vision-b'] });
  await api(path, { body: { ...body, provider: 'lmstudio', apiKey: 'fixture' } });
  assert.deepEqual(calls, [
    ['GET', '/v1/models', undefined], ['GET', '/v1/models', 'Bearer fixture'],
  ]);
  assert.deepEqual(await api('/admin/state'), before);
});
