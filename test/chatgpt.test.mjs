import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { ChatGPTError, createChatGPT } from '../src/chatgpt.mjs';

const origin = 'http://127.0.0.1:41234';
const issuer = 'https://auth.openai.com';
const api = 'https://api.openai.com/v1';
const keys = await generateKeyPair('RS256');
const jwk = { ...await exportJWK(keys.publicKey), alg: 'RS256', kid: 'sample-key' };
const discovery = {
  issuer,
  authorization_endpoint: issuer + '/api/accounts/authorize',
  token_endpoint: issuer + '/api/accounts/oauth/token',
  revocation_endpoint: issuer + '/api/accounts/oauth/revoke',
  jwks_uri: issuer + '/.well-known/jwks.json',
};
const success = { type: 'response.completed' };
const delta = text => ({ type: 'response.output_text.delta', delta: text });

function stream(...events) {
  const bytes = new TextEncoder().encode(events.map(e =>
    'event: ' + e.type + '\r\ndata: ' + JSON.stringify(e) + '\r\n\r\n'
  ).join(''));
  const body = new ReadableStream({
    start(controller) {
      // Split CRLFs, JSON and multi-byte characters across arbitrary boundaries.
      for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3));
      controller.close();
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream', 'x-request-id': 'test-request' } });
}

function setup(t, overrides = {}) {
  const stateDir = mkdtempSync(join(tmpdir(), 'stark-siwc-'));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  const calls = [];
  let auth;
  const options = {
    stateDir, origin,
    async fetchImpl(url, init) {
      url = String(url);
      calls.push({ url, ...init });
      if (url === issuer + '/.well-known/openid-configuration') return Response.json(overrides.discovery ?? discovery);
      if (url === discovery.jwks_uri) return Response.json({ keys: [jwk] });
      if (url === discovery.revocation_endpoint) return overrides.revoke?.() ?? new Response('');
      if (url === discovery.token_endpoint) {
        if (init.body.get('grant_type') === 'refresh_token') {
          return overrides.refresh?.() ?? Response.json({
            access_token: 'fresh-access', refresh_token: 'rotated-refresh', token_type: 'Bearer', expires_in: 3600,
          });
        }
        if (overrides.exchange) return overrides.exchange();
        const now = Math.floor(Date.now() / 1000);
        const id_token = await new SignJWT({
          iss: issuer, aud: init.body.get('client_id'), sub: 'synthetic-subject', iat: now,
          exp: now + 3600, nonce: auth.get('nonce'), ...overrides.claims,
        }).setProtectedHeader({ alg: 'RS256', kid: jwk.kid }).sign(overrides.key ?? keys.privateKey);
        return Response.json({
          access_token: 'fake-access', refresh_token: 'fake-refresh', token_type: 'Bearer',
          id_token, expires_in: 3600, scope: auth.get('scope'), ...overrides.tokens,
        });
      }
      if (url === api + '/models') return Response.json({ models: overrides.models ?? [
        { visibility: 'hidden', slug: 'nonpublic' },
        { visibility: 'list', slug: 'text-only', input_modalities: ['text'] },
        { visibility: 'list', slug: 'vision', display_name: 'Sample model', input_modalities: ['text', 'image'] },
      ] });
      if (url === api + '/responses') return overrides.answer?.() ?? stream(delta('Hi'), delta(' 🎵'), success);
      throw new Error('Unmocked network request');
    },
  };
  const client = createChatGPT(options);
  async function begin(id, target = client) {
    const url = new URL(await target.start(id));
    assert.equal(url.origin + url.pathname, discovery.authorization_endpoint);
    auth = url.searchParams;
    const callback = new URL(auth.get('redirect_uri'));
    callback.searchParams.set('state', auth.get('state'));
    callback.searchParams.set('code', 'one-time-code');
    if (auth.get('client_id') === 'dynamic_agent_client') callback.searchParams.set('client_id', 'issued-client');
    return { callback, auth };
  }
  return { client, calls, begin, options, login: async () => client.callback((await begin()).callback) };
}

test('loopback sign-in uses dynamic registration, PKCE and a single-use callback', async t => {
  for (const bad of ['https://127.0.0.1:41234', 'http://localhost:41234', 'http://0.0.0.0:41234', origin + '/not-root']) {
    assert.throws(() => createChatGPT({ stateDir: tmpdir(), origin: bad }), ChatGPTError);
  }
  const { client, calls, begin } = setup(t);
  const { auth, callback } = await begin();
  assert.equal(auth.get('client_id'), 'dynamic_agent_client');
  assert.equal(auth.get('agent_name_hint'), 'Stark Vision');
  assert.equal(auth.get('resource'), api);
  assert.equal(auth.get('scope'), 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct');
  assert.equal(auth.get('redirect_uri'), origin + '/auth/callback');
  assert.match(auth.get('ext_agent_host_id'), /^urn:uuid:/);
  assert.equal(auth.get('code_challenge_method'), 'S256');
  for (const invalid of [callback.href.replace('127.0.0.1', 'localhost'), callback.href + '&state=other',
    callback.href + '&iss=https://example.test', callback.href.replace('state=', 'state=bad')]) {
    const copy = new URL(invalid);
    await assert.rejects(client.callback(copy), ChatGPTError);
  }
  assert.equal(calls.length, 1);
  await client.callback(callback);
  await assert.rejects(client.callback(callback), ChatGPTError);
  const grant = calls.find(c => c.url === discovery.token_endpoint).body;
  assert.equal(grant.get('client_id'), 'issued-client');
  assert.equal(grant.get('redirect_uri'), auth.get('redirect_uri'));
  assert.equal(grant.get('resource'), api);
  assert.equal(grant.has('client_secret'), false);
  assert.equal(createHash('sha256').update(grant.get('code_verifier')).digest('base64url'), auth.get('code_challenge'));
  assert.ok(calls.every(c => c.redirect === 'error'));
  assert.equal(client.status().connected, true);
  assert.equal(client.status().model, 'Sample model');
});

test('rejects hostile discovery, denied consent and unverified ID tokens before inference', async t => {
  const hostile = setup(t, { discovery: { ...discovery, token_endpoint: 'https://example.test/other' } });
  await assert.rejects(hostile.client.start(), ChatGPTError);
  const denied = setup(t);
  const { callback } = await denied.begin();
  callback.searchParams.set('error', 'access_denied');
  await assert.rejects(denied.client.callback(callback), /not approved/);
  assert.equal(denied.calls.length, 1);
  const otherKey = await generateKeyPair('RS256');
  for (const options of [{ claims: { iss: 'https://example.test' } }, { claims: { exp: 1 } },
    { claims: { nonce: 'wrong' } }, { claims: { aud: 'wrong' } }, { claims: { sub: '' } },
    { key: otherKey.privateKey }, { tokens: { scope: 'openid profile email' } }]) {
    const { client, calls, login } = setup(t, options);
    await assert.rejects(login(), ChatGPTError);
    assert.equal(client.status().connected, false);
    await assert.rejects(client.complete({ text: 'test' }), ChatGPTError);
    assert.ok(!calls.some(c => c.url.startsWith(api)));
  }
});

test('only opaque registration data survives restart and account switching is bound to the verified subject', async t => {
  const overrides = {};
  const { client, options, begin } = setup(t, overrides);
  const first = await begin();
  await client.callback(first.callback);
  const [{ id }] = client.status().accounts;
  const [file] = readdirSync(options.stateDir);
  const path = join(options.stateDir, file);
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.doesNotMatch(readFileSync(path, 'utf8'), /token|fake-|synthetic-subject|one-time-code/);
  const restarted = createChatGPT({ ...options, origin: 'http://127.0.0.1:42222' });
  assert.equal(restarted.status().connected, false);
  const next = await begin(id, restarted);
  assert.equal(next.auth.get('client_id'), 'issued-client');
  assert.equal(next.auth.has('agent_name_hint'), false);
  assert.equal(next.auth.get('ext_agent_host_id'), first.auth.get('ext_agent_host_id'));
  for (const key of ['state', 'nonce', 'code_challenge']) assert.notEqual(next.auth.get(key), first.auth.get(key));
  await restarted.callback(next.callback);
  const swapped = (await begin(id, restarted)).callback;
  swapped.searchParams.set('client_id', 'unexpected');
  await assert.rejects(restarted.callback(swapped), ChatGPTError);
  overrides.claims = { sub: 'someone-else' };
  await assert.rejects(restarted.callback((await begin(id, restarted)).callback), ChatGPTError);
  assert.equal(restarted.status().connected, true);
  const second = (await begin('new', restarted)).callback;
  second.searchParams.set('client_id', 'second-client');
  await restarted.callback(second);
  assert.deepEqual(restarted.status().accounts.map(a => a.active), [false, true]);
});

test('sends only the selected account’s streamed Responses request, with one JPEG and explicit text history', async t => {
  const { client, calls, login } = setup(t);
  await login();
  const history = [{ role: 'assistant', content: 'Previous reply' }];
  const jpeg = '/9j/AAAAAAB//9k=';
  const text = await client.complete({ text: 'Describe this', history, images: [jpeg], system: 'Be brief.' });
  assert.equal(text, 'Hi 🎵');
  const sent = calls.at(-1);
  assert.equal(sent.url, api + '/responses');
  assert.equal(sent.headers.Authorization, 'Bearer fake-access');
  assert.deepEqual(JSON.parse(sent.body), {
    model: 'vision', instructions: 'Be brief.', stream: true, store: false,
    input: [...history, { role: 'user', content: [
      { type: 'input_text', text: 'Describe this' }, { type: 'input_image', image_url: 'data:image/jpeg;base64,' + jpeg },
    ] }],
  });
  await assert.rejects(client.complete({ text: 'x', images: [jpeg, jpeg] }), ChatGPTError);
  await assert.rejects(client.complete({ text: 'x', signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(calls.filter(c => c.url === api + '/responses').length, 1);
});

test('never returns partial text, silently retries, or exposes provider diagnostics', async t => {
  for (const answer of [
    () => stream(delta('partial')),
    () => stream(delta('partial'), { type: 'response.incomplete' }),
    () => stream(delta('partial'), { type: 'response.failed', response: {
      error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'SECRET' },
    } }),
    () => Response.json({ detail: 'SECRET' }, { status: 403 }),
    () => { throw new Error('SECRET'); },
  ]) {
    const { client, calls, login } = setup(t, { answer });
    await login();
    await assert.rejects(client.complete({ text: 'test' }), error => {
      assert.ok(error instanceof ChatGPTError);
      assert.doesNotMatch(error.message, /SECRET|partial/);
      return true;
    });
    assert.equal(calls.filter(c => c.url === api + '/responses').length, 1);
  }
});

test('concurrent requests share a refresh and disconnect revokes the newest refresh token', async t => {
  const { client, calls, login } = setup(t, { tokens: { expires_in: 30 } });
  await login();
  await Promise.all(['one', 'two'].map(text => client.complete({ text })));
  const grants = calls.filter(c => c.url === discovery.token_endpoint);
  assert.equal(grants.length, 2);
  assert.equal(grants[1].body.get('refresh_token'), 'fake-refresh');
  assert.equal(grants[1].body.has('scope'), false);
  assert.ok(calls.filter(c => c.url === api + '/responses').every(c => c.headers.Authorization === 'Bearer fresh-access'));
  await client.disconnect();
  assert.equal(client.status().connected, false);
  assert.equal(calls.at(-1).url, discovery.revocation_endpoint);
  assert.equal(calls.at(-1).body.get('token'), 'rotated-refresh');
  assert.equal(calls.at(-1).body.get('token_type_hint'), 'refresh_token');
  await assert.rejects(client.complete({ text: 'test' }), ChatGPTError);
});

test('invalid refresh ends local access, while transient failures keep the session', async t => {
  for (const code of ['invalid_grant', 'server_error']) {
    const { client, login } = setup(t, {
      tokens: { expires_in: 30 }, refresh: () => Response.json({ error: code }, { status: 400 }),
    });
    await login();
    await assert.rejects(client.complete({ text: 'test' }), ChatGPTError);
    assert.equal(client.status().connected, code === 'server_error');
  }
});

test('incomplete initial registrations and superseded attempts cannot exchange a code', async t => {
  const { client, calls, begin } = setup(t);
  const old = await begin();
  const missing = await begin();
  await assert.rejects(client.callback(old.callback), ChatGPTError);
  missing.callback.searchParams.delete('client_id');
  await assert.rejects(client.callback(missing.callback), ChatGPTError);
  const placeholder = await begin();
  placeholder.callback.searchParams.set('client_id', 'dynamic_agent_client');
  await assert.rejects(client.callback(placeholder.callback), ChatGPTError);
  const cancelled = await begin();
  await client.disconnect();
  await assert.rejects(client.callback(cancelled.callback), ChatGPTError);
  assert.equal(calls.length, 1);
});

test('retrying an expired code reuses the issued ID and generates new PKCE values', async t => {
  const overrides = { exchange: () => Response.json({ error: 'invalid_grant' }, { status: 400 }) };
  const { client, begin } = setup(t, overrides);
  const first = await begin();
  await assert.rejects(client.callback(first.callback), ChatGPTError);
  delete overrides.exchange;
  const second = await begin();
  assert.equal(second.auth.get('client_id'), 'issued-client');
  assert.notEqual(first.auth.get('code_challenge'), second.auth.get('code_challenge'));
  await client.callback(second.callback);
  assert.equal(client.status().connected, true);
});

test('declining plan scope keeps a registration for explicit re-consent', async t => {
  const overrides = { tokens: { scope: 'openid email', access_token: undefined, refresh_token: undefined } };
  const { client, begin, login } = setup(t, overrides);
  await assert.rejects(login(), ChatGPTError);
  const [{ id, active }] = client.status().accounts;
  assert.equal(active, false);
  const next = await begin(id);
  assert.equal(next.auth.get('client_id'), 'issued-client');
  assert.equal(next.auth.get('prompt'), 'consent');
  delete overrides.tokens;
  await client.callback(next.callback);
  assert.equal((await begin(id)).auth.has('prompt'), false);
});

test('a known text-only model never silently drops an image', async t => {
  const { client, calls, login } = setup(t, { models: [
    { slug: 'text-only', visibility: 'list', input_modalities: ['text'] },
  ] });
  await login();
  await assert.rejects(client.complete({ text: 'Describe this', images: ['/9j/AAAAAAB//9k='] }), /does not accept images/);
  assert.equal(calls.at(-1).url, api + '/models');
});

test('sign-out clears local access even when remote revocation is unconfirmed', async t => {
  const { client, login } = setup(t, { revoke: () => new Response(null, { status: 400 }) });
  await login();
  await assert.rejects(client.disconnect(), /Signed out locally/);
  assert.equal(client.status().connected, false);
  assert.equal(client.status().accounts.length, 1);
});
