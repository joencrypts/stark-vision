import assert from 'node:assert/strict';
import test from 'node:test';
import { PROVIDERS, ProviderError, complete, validateEndpoint } from '../src/providers.mjs';

const key = 'fixture-token';
const config = { provider: 'openai', apiKey: key };
const history = [
  { role: 'user', content: 'Find the tray.' },
  { role: 'assistant', content: 'It is blue.' },
];
const input = { system: 'Describe the scene.', history, text: 'What is on it?', images: ['/9j/AA=='] };
const jpeg = 'data:image/jpeg;base64,' + input.images[0];
const ok = () => Response.json({ choices: [{ message: { content: ' A pen. ' } }] });
const roots = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  zai: 'https://api.z.ai/api/paas/v4',
  zhipu: 'https://open.bigmodel.cn/api/paas/v4',
  xai: 'https://api.grok.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  ollama: 'http://127.0.0.1:11434/v1',
  lmstudio: 'http://127.0.0.1:1234/v1',
  custom: 'https://vision.example.test/service/v1',
};

function safeError(status) {
  return error => {
    assert.ok(error instanceof ProviderError);
    assert.equal(error.status, status);
    assert.doesNotMatch(error.message, /fixture-token|private-model|secret-host|private-frame/);
    assert.equal(error.cause, undefined);
    return true;
  };
}

test('only the two loopback presets are local and each has a public model ID', () => {
  assert.deepEqual(PROVIDERS.map(p => p.id), Object.keys(roots));
  assert.deepEqual(PROVIDERS.filter(p => p.local).map(p => p.id), ['ollama', 'lmstudio']);
  for (const p of PROVIDERS) {
    assert.ok(!('apiKey' in p));
    assert.equal(p.requiresKey, !p.local && p.id !== 'custom');
    assert.equal(p.baseUrl, p.id === 'custom' ? '' : roots[p.id]);
    if (p.id !== 'custom') assert.ok(p.model);
  }
});

for (const preset of PROVIDERS) {
  const provider = preset.id;
  const settings = { provider, apiKey: preset.requiresKey ? key : '' };
  if (provider === 'custom') Object.assign(settings, { model: 'local-vision', baseUrl: roots.custom + '/' });

  test(provider + ' sends the current frame, instructions and text history', async () => {
    const calls = [];
    const answer = await complete(settings, input, async (url, init) => {
      calls.push({ url, init });
      if (provider === 'anthropic') return Response.json({ content: [
        { type: 'thinking', thinking: 'hidden' },
        { type: 'text', text: 'A pen.' },
        { type: 'tool_use', text: 'ignored' },
      ] });
      if (provider === 'xai') return Response.json({ output: [
        { type: 'reasoning', content: [{ type: 'output_text', text: 'hidden' }] },
        { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'A pen.' }] },
      ] });
      return ok();
    });
    assert.equal(answer, 'A pen.');
    assert.equal(calls.length, 1);
    const [{ url, init }] = calls;
    const headers = new Headers(init.headers);
    const body = JSON.parse(init.body);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(headers.get('content-type'), 'application/json');
    assert.equal(body.model, settings.model || preset.model);
    assert.ok(!init.body.includes(key) && !url.includes(key));
    if (provider === 'anthropic') {
      assert.equal(url, roots[provider] + '/messages');
      assert.equal(headers.get('x-api-key'), key);
      assert.equal(headers.get('anthropic-version'), '2026-10-21');
      assert.equal(headers.has('authorization'), false);
      assert.equal(body.system, input.system);
      assert.deepEqual(body.messages, [...history, { role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: input.images[0] } },
        { type: 'text', text: input.text },
      ] }]);
      assert.ok(body.max_tokens > 0);
      return;
    }
    assert.equal(headers.get('authorization'), preset.requiresKey ? 'Bearer ' + key : null);
    const prefix = [{ role: 'system', content: input.system }, ...history];
    if (provider === 'xai') {
      assert.equal(url, roots[provider] + '/responses');
      assert.equal(body.store, false);
      assert.ok(body.max_output_tokens > 0);
      assert.deepEqual(body.input, [...prefix, { role: 'user', content: [
        { type: 'input_image', image_url: jpeg },
        { type: 'input_text', text: input.text },
      ] }]);
      return;
    }
    assert.equal(url, roots[provider] + '/chat/completions');
    assert.equal(body.stream, false);
    assert.ok(body[provider === 'openai' ? 'max_completion_tokens' : 'max_tokens'] > 0);
    assert.deepEqual(body.messages, [...prefix, { role: 'user', content: [
      { type: 'text', text: input.text },
      { type: 'image_url', image_url: { url: provider === 'zhipu' ? input.images[0] : jpeg } },
    ] }]);
    if (provider === 'ollama') assert.equal(body.reasoning_effort, 'none');
  });

  test(provider + ' drops backend errors and never retries', async () => {
    let attempts = 0;
    const task = complete(settings, input, async () => {
      attempts++;
      return Response.json({ error: 'private-model rejected fixture-token' }, { status: 401 });
    });
    await assert.rejects(task, safeError(400));
    assert.equal(attempts, 1);
  });
}

test('text-only follow-ups support model overrides and optional bearer keys', async () => {
  let request;
  const answer = await complete(
    { provider: 'custom', model: 'my-vision-model', apiKey: key, baseUrl: roots.custom },
    { text: 'Repeat that.' },
    async (_, init) => {
      request = init;
      return Response.json({ choices: [{ message: { content: [
        { type: 'text', text: 'First' }, { type: 'reasoning', text: 'hidden' }, { type: 'text', text: 'Next' },
      ] } }] });
    },
  );
  assert.equal(answer, 'First\nNext');
  assert.equal(new Headers(request.headers).get('authorization'), 'Bearer ' + key);
  const body = JSON.parse(request.body);
  assert.equal(body.model, 'my-vision-model');
  assert.deepEqual(body.messages, [{ role: 'user', content: 'Repeat that.' }]);
});

test('base URLs normalize trailing slashes and keep official hosts and regions fixed', () => {
  assert.equal(validateEndpoint('openai'), roots.openai);
  assert.equal(validateEndpoint('openai', '  https://API.OPENAI.COM:443/v1/ '), roots.openai);
  assert.equal(validateEndpoint('custom', roots.custom + '///'), roots.custom);
  assert.equal(validateEndpoint('ollama', 'http://localhost:1234/v1'), 'http://localhost:1234/v1');
  assert.equal(validateEndpoint('lmstudio', 'http://[::1]:8080/v1'), 'http://[::1]:8080/v1');
  assert.equal(validateEndpoint('custom', roots.ollama), roots.ollama);
  for (const [id, root] of [
    ['unknown', ''], ['custom', ''], ['openai', roots.custom], ['zai', roots.zhipu], ['zhipu', roots.zai],
    ['ollama', 'https://secret-host.test/v1'], ['lmstudio', 'http://localhost.example.test/v1'],
    ['custom', 'http://secret-host.test/v1'], ['custom', 'file:///tmp/secret-host'],
    ['custom', 'https://user:fixture-token@example.test'], ['custom', roots.custom + '?key=fixture-token'],
    ['custom', roots.custom + '#fixture-token'], ['custom', roots.custom + '/chat/completions/'],
    ['custom', 'https://secret-host.test/\nprivate-model'], ['custom', 'https:secret-host.test'],
  ]) assert.throws(() => validateEndpoint(id, root), safeError(400));
});

test('invalid configurations fail before fetch', async () => {
  let requests = 0;
  for (const settings of [
    { provider: 'missing' }, { provider: 'gemini', apiKey: ' ' }, { ...config, model: ' ' },
    { ...config, baseUrl: roots.custom }, { ...config, apiKey: 'fixture-token\nother' },
    { provider: 'custom', baseUrl: roots.custom },
  ]) await assert.rejects(complete(settings, input, async () => { requests++; }), safeError(400));
  assert.equal(requests, 0);
});

test('status mapping hides URLs, invalid JSON, model messages and transport errors', async () => {
  for (const [upstream, status] of [[302, 502], [403, 400], [404, 400], [413, 413], [429, 429], [503, 502], [504, 504]]) {
    await assert.rejects(complete(config, input, async () => new Response('private-model', { status: upstream })), safeError(status));
  }
  for (const reply of [
    () => { throw new Error('secret-host fixture-token private-model'); },
    () => new Response('private-frame invalid JSON'),
    () => new Response(null, { status: 204 }),
    () => Response.json({ error: 'fixture-token', choices: [{ message: { content: 'private-model' } }] }),
    () => Response.json({ choices: [{ finish_reason: 'error', message: { content: 'private-model' } }] }),
    () => Response.json({ choices: [{ message: { content: '   ' } }] }),
  ]) await assert.rejects(complete(config, input, reply), safeError(502));
});

test('limits both declared and streamed response sizes and cancels the reader', async () => {
  for (const headers of [{ 'content-length': '1048577' }, {}]) {
    let cancelled = false;
    const body = new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(512 * 1024)); },
      cancel() { cancelled = true; },
    });
    await assert.rejects(complete(config, input, async () => new Response(body, { headers })), safeError(502));
    assert.equal(cancelled, true);
  }
});

test('a truncated transcript is never presented as a complete answer', async () => {
  for (const [provider, result] of [
    ['openai', { choices: [{ finish_reason: 'length', message: { content: 'partial' } }] }],
    ['anthropic', { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'partial' }] }],
    ['xai', { status: 'incomplete', output: [
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'partial' }] },
    ] }],
  ]) {
    await assert.rejects(complete({ ...config, provider }, input, () => Response.json(result)), safeError(502));
  }
});

test('caller cancellation before sending and while reading never exposes its reason', async () => {
  let started = false;
  const signal = AbortSignal.abort(new Error('private-frame'));
  await assert.rejects(complete(config, { ...input, signal }, () => { started = true; }), safeError(499));
  assert.equal(started, false);
  const client = new AbortController();
  let cancelled = false;
  const reply = new ReadableStream({
    start() { setImmediate(() => client.abort(new Error('fixture-token'))); },
    cancel() { cancelled = true; },
  });
  await assert.rejects(complete(config, { ...input, signal: client.signal }, () => new Response(reply)), safeError(499));
  assert.ok(cancelled);
});

test('the adapter timeout reaches fetch and is distinguished from caller cancellation', async t => {
  const clock = new AbortController();
  let delay;
  t.mock.method(AbortSignal, 'timeout', ms => { delay = ms; return clock.signal; });
  await assert.rejects(complete(config, input, async (_, { signal }) => {
    clock.abort(new Error('secret-host'));
    signal.throwIfAborted();
    return ok();
  }), safeError(504));
  assert.equal(delay, 90_000);
});
