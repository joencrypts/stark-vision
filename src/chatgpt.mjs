import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose';
import { EventSourceParserStream } from 'eventsource-parser/stream';

const issuer = 'https://auth.openai.com';
const resource = 'https://api.openai.com/v1';
const dynamic = 'dynamic_agent_client';
const planScope = 'chatgpt.tokens.use.direct';
const scopes = `openid profile email offline_access resource.invoke ${planScope}`;
const random = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('base64url');
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const invalidRefresh = new Set([
  'invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired',
  'refresh_token_invalidated', 'refresh_token_reused',
]);

// Only locally authored messages cross the HTTP boundary. Never relay an OAuth
// response, callback URL, raw transport error or model-provider error description.
export class ChatGPTError extends Error {
  constructor(message, status = 400, code = 'chatgpt_error', requestId) {
    super(message);
    this.name = 'ChatGPTError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

function providerError(status, body, requestId) {
  const err = body?.error ?? body;
  const code = typeof err === 'string' ? err : err?.code;
  const messages = {
    subscription_sharing_user_not_eligible: 'This account or workspace is ineligible for ChatGPT plan usage.',
    subscription_sharing_usage_limit_exceeded: 'ChatGPT usage limit reached. Check the app and plan limits in ChatGPT Settings → Usage.',
    subscription_sharing_usage_unavailable: 'ChatGPT usage is temporarily unavailable. Try again later.',
    subscription_sharing_unsupported_capability: 'This ChatGPT model or plan does not support the requested input.',
    subscription_sharing_route_not_supported: 'This request is unavailable through your ChatGPT plan.',
    invalid_grant: 'Sign-in expired. Start a new sign-in with ChatGPT.',
    invalid_client: 'ChatGPT could not verify this app registration.',
  };
  const message = Object.hasOwn(messages, code) ? messages[code]
    : status === 401 ? 'ChatGPT did not accept the session. Sign in again.'
    : status === 403 ? 'ChatGPT denied this request. Check account and workspace permissions.'
    : status === 429 ? 'ChatGPT is rate limited. Try again later.'
    : 'ChatGPT could not complete this request. Try again later.';
  return new ChatGPTError(message, status, code, requestId);
}

function safeError(error) {
  if (error instanceof ChatGPTError) return error;
  if (error?.name === 'AbortError') return new DOMException('Request cancelled.', 'AbortError');
  return new ChatGPTError('Unable to reach ChatGPT. Check your connection and try again.', 502);
}

function loadRegistration(path) {
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    if (!saved.host?.startsWith('urn:uuid:') || !Array.isArray(saved.accounts)
      || saved.accounts.some(a => !nonempty(a.id) || !nonempty(a.clientId)
        || a.clientId === dynamic || !nonempty(a.identity))) throw Error();
    return saved;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new ChatGPTError('Unable to read the local ChatGPT account list.', 500);
  }
}

function planAllowed(scope) {
  const permissions = new Set(typeof scope === 'string' ? scope.split(' ') : []);
  return permissions.has(planScope) && permissions.has('resource.invoke');
}

function sessionTokens(tokens, previous) {
  const granted = tokens.scope ?? previous?.scope;
  if (!nonempty(tokens.access_token) || tokens.token_type?.toLowerCase() !== 'bearer'
    || !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0
    || (previous && !nonempty(tokens.refresh_token))) {
    throw new ChatGPTError('ChatGPT returned an invalid session. Sign in again.', 401);
  }
  return {
    access: tokens.access_token, refresh: tokens.refresh_token, scope: granted,
    expiry: Date.now() + tokens.expires_in * 1000,
  };
}

function selectModel(catalog) {
  const visible = catalog.models?.filter(m => m.visibility === 'list' && nonempty(m.slug)) ?? [];
  const model = visible.find(m => m.input_modalities?.includes('image'))
    ?? visible.find(m => !Array.isArray(m.input_modalities)) ?? visible[0];
  if (!model) throw new ChatGPTError('No model is available for this ChatGPT account.', 403);
  return model;
}

async function readCompletion(response) {
  if (!response.body) throw new ChatGPTError('ChatGPT returned an empty stream.', 502);
  const events = response.body.pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream({ maxBufferSize: 4 * 1024 * 1024 }));
  let text = '';
  for await (const { data } of events) {
    if (data === '[DONE]') break;
    const event = JSON.parse(data);
    if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
      text += event.delta;
      if (text.length > 1024 * 1024) throw new ChatGPTError('ChatGPT sent too much text.', 502);
    } else if (event.type === 'response.completed') {
      if (!text.trim()) throw new ChatGPTError('ChatGPT returned no text.', 502);
      return text;
    } else if (event.type === 'response.failed' || event.type === 'error') {
      const body = event.response ?? event;
      const code = body.error?.code ?? body.code;
      throw providerError(code === 'subscription_sharing_usage_limit_exceeded' ? 429 : 502,
        body, response.headers.get('x-request-id'));
    } else if (event.type === 'response.incomplete') {
      throw new ChatGPTError('ChatGPT could not finish this response.', 502);
    }
  }
  throw new ChatGPTError('The ChatGPT stream ended before completion.', 502);
}

export function createChatGPT({ stateDir, origin, appName = 'Stark Vision', fetchImpl = globalThis.fetch }) {
  const base = new URL(origin);
  if (base.protocol !== 'http:' || base.hostname !== '127.0.0.1' || !base.port
    || base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
    throw new ChatGPTError('ChatGPT sign-in requires a local 127.0.0.1 HTTP listener.');
  }
  if (!nonempty(appName)) throw new ChatGPTError('Provide the application name for ChatGPT sign-in.');
  const redirect = new URL('/auth/callback', base).href;
  const path = join(stateDir, 'chatgpt-registrations.json');
  let registration = loadRegistration(path);
  let discovery, pending, retryClient, active;
  let generation = 0;

  // Persist only opaque identifiers. The gateway owns one state directory.
  function save(next) {
    try {
      mkdirSync(stateDir, { recursive: true, mode: 0o700 });
      const tmp = `${path}.${randomUUID()}.tmp`;
      writeFileSync(tmp, JSON.stringify(next), { mode: 0o600, flag: 'wx' });
      renameSync(tmp, path);
      registration = next;
    } catch {
      throw new ChatGPTError('Unable to save the local ChatGPT registration.', 500);
    }
  }

  async function request(url, options = {}) {
    try {
      const response = await fetchImpl(url, {
        signal: AbortSignal.timeout(15_000), ...options, redirect: 'error',
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw providerError(response.status, body, response.headers.get('x-request-id'));
      }
      return response;
    } catch (error) {
      throw safeError(error);
    }
  }

  async function provider() {
    if (discovery) return discovery;
    const config = await (await request(issuer + '/.well-known/openid-configuration')).json();
    if (config.issuer !== issuer || !['authorization_endpoint', 'token_endpoint', 'jwks_uri', 'revocation_endpoint']
      .every(key => {
        if (!URL.canParse(config[key])) return false;
        const url = new URL(config[key]);
        return url.origin === issuer && !url.username && !url.password && !url.hash;
      })) throw new ChatGPTError('ChatGPT sign-in metadata could not be verified.', 502);
    const keys = createRemoteJWKSet(new URL(config.jwks_uri), {
      [customFetch]: (url, options) => fetchImpl(url, { ...options, redirect: 'error' }),
    });
    discovery = { ...config, keys };
    return discovery;
  }

  async function start(id) {
    const version = ++generation;
    pending = undefined;
    if (!registration) save({ host: 'urn:uuid:' + randomUUID(), accounts: [] });
    const target = id || registration.selected;
    const account = registration.accounts.find(a => a.id === target);
    if (target && target !== 'new' && !account) throw new ChatGPTError('Unknown ChatGPT account.');
    const config = await provider().catch(error => { throw safeError(error); });
    if (version !== generation) throw new ChatGPTError('This sign-in attempt was replaced.');
    const clientId = (!id && retryClient) || account?.clientId || dynamic;
    retryClient = undefined;
    const state = random(), nonce = random(), verifier = random();
    pending = { state, nonce, verifier, clientId, version, expires: Date.now() + 600_000 };
    const url = new URL(config.authorization_endpoint);
    url.search = new URLSearchParams({
      client_id: clientId, ext_agent_host_id: registration.host,
      ...(clientId === dynamic && { agent_name_hint: appName }),
      ...(account?.needsConsent && { prompt: 'consent' }),
      response_type: 'code', redirect_uri: redirect, scope: scopes, resource,
      state, nonce, code_challenge_method: 'S256', code_challenge: digest(verifier),
    }).toString();
    return url.href;
  }

  async function grant(values) {
    const config = await provider();
    return (await request(config.token_endpoint, {
      method: 'POST', body: new URLSearchParams({ resource, ...values }),
    })).json();
  }

  async function callback(url) {
    const attempt = pending;
    const query = url.searchParams;
    if (!attempt || Date.now() >= attempt.expires || url.origin + url.pathname !== redirect
      || url.username || url.password || url.hash || query.get('state') !== attempt.state
      || ['code', 'state', 'client_id', 'error', 'iss'].some(k => query.getAll(k).length > 1)
      || (query.has('iss') && query.get('iss') !== issuer)) {
      throw new ChatGPTError('This sign-in is invalid or expired. Please start again.');
    }
    pending = undefined;
    if (query.has('error')) throw new ChatGPTError('ChatGPT sign-in was not approved.');
    const clientId = query.get('client_id') ?? attempt.clientId;
    if (!nonempty(query.get('code')) || !nonempty(clientId) || clientId === dynamic
      || (attempt.clientId !== dynamic && attempt.clientId !== clientId)) {
      throw new ChatGPTError('ChatGPT did not return the expected registration.');
    }

    try {
      const tokens = await grant({
        grant_type: 'authorization_code', client_id: clientId, code: query.get('code'),
        code_verifier: attempt.verifier, redirect_uri: redirect,
      });
      const { payload } = await jwtVerify(tokens.id_token, discovery.keys, {
        issuer, audience: clientId, algorithms: ['RS256'], clockTolerance: 5,
        requiredClaims: ['sub', 'exp', 'iat', 'nonce'],
      }).catch(() => { throw new ChatGPTError('The ChatGPT identity could not be verified.', 401); });
      const identity = digest(clientId + '\0' + payload.sub);
      const known = registration.accounts.find(a => a.clientId === clientId);
      if (payload.nonce !== attempt.nonce || !nonempty(payload.sub)
        || payload.iat > Date.now() / 1000 + 5 || (payload.sid !== undefined && !nonempty(payload.sid))
        || ((payload.azp !== undefined || (Array.isArray(payload.aud) && payload.aud.length > 1))
          && payload.azp !== clientId) || (known && known.identity !== identity)) {
        throw new ChatGPTError('The ChatGPT account did not match this sign-in.', 401);
      }
      const account = known ?? { id: randomUUID(), clientId, identity };
      const needsConsent = !planAllowed(tokens.scope);
      if (attempt.version !== generation) throw new ChatGPTError('This sign-in attempt was replaced.');
      const accounts = known ? registration.accounts : [...registration.accounts, account];
      save({ host: registration.host, selected: account.id, accounts: accounts.map(a =>
        a.id === account.id ? { ...a, needsConsent } : a) });
      if (needsConsent) {
        if (active?.account.id === account.id) {
          active.controller.abort();
          active = undefined;
        }
        throw new ChatGPTError('Sign in again and allow this app to use your ChatGPT plan.', 403);
      }
      const session = sessionTokens(tokens);
      const catalog = await (await request(resource + '/models', {
        headers: { Authorization: 'Bearer ' + session.access },
      })).json();
      const model = selectModel(catalog);
      if (attempt.version !== generation) throw new ChatGPTError('This sign-in attempt was replaced.');
      active?.controller.abort();
      active = { ...session, model, account, controller: new AbortController() };
    } catch (error) {
      if (attempt.version === generation && error.code === 'invalid_grant') retryClient = clientId;
      throw safeError(error);
    }
  }

  function status() {
    return {
      connected: Boolean(active && (active.refresh || active.expiry > Date.now())),
      model: active?.model.display_name || active?.model.slug || '',
      accounts: (registration?.accounts ?? []).map(({ id }, index) => ({
        id, label: `ChatGPT account ${index + 1}`, active: id === active?.account.id,
      })),
    };
  }

  async function renew(session) {
    try {
      const tokens = await grant({
        grant_type: 'refresh_token', client_id: session.account.clientId, refresh_token: session.refresh,
      });
      const next = sessionTokens(tokens, session);
      if (!planAllowed(next.scope)) throw new ChatGPTError('ChatGPT plan permission was withdrawn. Sign in again.', 401, 'invalid_grant');
      Object.assign(session, next);
    } catch (error) {
      if (invalidRefresh.has(error?.code)) {
        if (active === session) active = undefined;
        session.controller.abort();
        throw new ChatGPTError('The ChatGPT session expired. Sign in again.', 401);
      }
      throw safeError(error);
    } finally {
      session.renewal = undefined;
    }
  }

  async function complete({ system, history = [], text, images = [], signal }) {
    const session = active;
    if (!session) throw new ChatGPTError('Continue with ChatGPT to use your plan.', 401);
    if (!Array.isArray(history) || history.some(m => !['user', 'assistant'].includes(m?.role)
      || typeof m.content !== 'string') || !Array.isArray(images) || images.length > 1
      || images.some(image => typeof image !== 'string' || !image.startsWith('/9j/')
        || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) || (!nonempty(text) && !images.length)) {
      throw new ChatGPTError('Provide text and at most one base64 JPEG image.');
    }
    if (images.length && Array.isArray(session.model.input_modalities)
      && !session.model.input_modalities.includes('image')) {
      throw new ChatGPTError('This ChatGPT model does not accept images.');
    }
    const content = [];
    if (nonempty(text)) content.push({ type: 'input_text', text });
    if (images.length) content.push({ type: 'input_image', image_url: 'data:image/jpeg;base64,' + images[0] });
    const input = history.map(({ role, content }) => ({ role, content }));
    input.push({ role: 'user', content });
    try {
      signal?.throwIfAborted();
      if (session.refresh && session.expiry <= Date.now() + 60_000) {
        session.renewal ??= renew(session);
        await session.renewal;
      }
      if (active !== session || session.expiry <= Date.now()) {
        if (active === session) active = undefined;
        throw new ChatGPTError('The ChatGPT session expired. Sign in again.', 401);
      }
      const combined = AbortSignal.any([session.controller.signal, AbortSignal.timeout(120_000),
        ...(signal ? [signal] : [])]);
      combined.throwIfAborted();
      const response = await request(resource + '/responses', {
        method: 'POST', signal: combined,
        headers: { Authorization: 'Bearer ' + session.access, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: session.model.slug, instructions: system, input, store: false, stream: true }),
      });
      return await readCompletion(response);
    } catch (error) {
      throw safeError(error);
    }
  }

  async function disconnect() {
    generation++;
    const session = active;
    active = pending = retryClient = undefined;
    if (!session) return;
    session.controller.abort();
    await session.renewal?.catch(() => {});
    if (!session.refresh) return;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await request(discovery.revocation_endpoint, {
          method: 'POST', signal: AbortSignal.timeout(4000),
          body: new URLSearchParams({ token: session.refresh, token_type_hint: 'refresh_token',
            client_id: session.account.clientId }),
        });
        if (response.status === 200) return;
      } catch (error) {
        if (error.status < 500) break;
      }
      if (!attempt) await delay(300);
    }
    throw new ChatGPTError('Signed out locally. Revocation was not confirmed. Disconnect the app in ChatGPT Settings.', 502);
  }

  return { start, callback, status, complete, disconnect };
}
