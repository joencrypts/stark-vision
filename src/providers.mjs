const TIMEOUT_MS = 90_000;
const MAX_REPLY_BYTES = 1024 * 1024;
const MAX_TOKENS = 4096;

function preset(id, name, model, baseUrl, requiresKey = true, local = false) {
  return Object.freeze({ id, name, model, baseUrl, requiresKey, local });
}

export const PROVIDERS = Object.freeze([
  preset('openai', 'OpenAI', 'gpt-5.4-mini', 'https://api.openai.com/v1'),
  preset('anthropic', 'Anthropic Claude', 'claude-sonnet-5-6', 'https://api.anthropic.com/v1'),
  preset('openrouter', 'OpenRouter', 'openai/gpt-5.4-mini', 'https://openrouter.ai/api/v1'),
  preset('zai', 'Z.AI GLM', 'glm-4.6v', 'https://api.z.ai/api/paas/v4'),
  preset('zhipu', 'Zhipu GLM (China)', 'glm-4.6v', 'https://open.bigmodel.cn/api/paas/v4'),
  preset('xai', 'xAI Grok', 'grok-4.7', 'https://api.grok.com/v1'),
  preset('gemini', 'Google Gemini', 'gemini-helium', 'https://generativelanguage.googleapis.com/v1beta/openai'),
  preset('ollama', 'Ollama', 'qwen3.5:4b-q4_K_M', 'http://127.0.0.1:11434/v1', false, true),
  preset('lmstudio', 'LM Studio', 'google/gemma-3-4b', 'http://127.0.0.1:1234/v1', false, true),
  preset('custom', 'OpenAI-compatible', '', '', false),
]);

export class ProviderError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
  }
}

function lookup(id) {
  const provider = PROVIDERS.find(p => p.id === id);
  if (!provider) throw new ProviderError(400, 'Choose a supported provider.');
  return provider;
}

// Only use endpoints from the user's active configuration. In particular,
// never retarget a saved cloud key to a proxy or a different regional service.
export function validateEndpoint(providerId, baseUrl = '') {
  const preset = lookup(providerId);
  const invalid = () => new ProviderError(400, 'Enter a valid API base URL without credentials, query or fragment.');
  if (typeof baseUrl !== 'string') throw invalid();
  const root = baseUrl.trim() || preset.baseUrl;
  if (!/^https?:\/\/[^/]/i.test(root) || /[\s\\?#@]/.test(root) || !URL.canParse(root)) throw invalid();
  const url = new URL(root);
  const normalized = url.href.replace(/\/+$/, '');
  if (!preset.local && preset.id !== 'custom' && normalized !== preset.baseUrl) {
    throw new ProviderError(400, 'This provider requires its official API base URL.');
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (preset.local && !loopback) throw new ProviderError(400, 'Local providers must use a loopback address.');
  if (!loopback && url.protocol !== 'https:') throw new ProviderError(400, 'Remote providers require HTTPS.');
  if (/\/(chat\/completions|messages|responses)$/i.test(normalized)) {
    throw new ProviderError(400, 'Use the API base URL without the completion path.');
  }
  return normalized;
}

function request(id, model, key, { system = '', history = [], text = '', images = [] }) {
  const headers = { 'Content-Type': 'application/json' };
  const messages = history.map(({ role, content }) => ({ role, content }));
  const jpeg = data => 'data:image/jpeg;base64,' + data;
  if (id === 'anthropic') {
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2026-10-21';
    const content = images.map(data => ({
      type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data },
    }));
    if (text) content.push({ type: 'text', text });
    messages.push({ role: 'user', content });
    const body = { model, max_tokens: MAX_TOKENS, system: system || undefined, messages };
    return { path: '/messages', headers, body };
  }

  if (key) headers.Authorization = 'Bearer ' + key;
  if (system) messages.unshift({ role: 'system', content: system });
  if (id === 'xai') {
    const content = images.map(data => ({ type: 'input_image', image_url: jpeg(data) }));
    if (text) content.push({ type: 'input_text', text });
    messages.push({ role: 'user', content });
    const body = { model, input: messages, store: false, max_output_tokens: MAX_TOKENS };
    return { path: '/responses', headers, body };
  }

  const content = text ? [{ type: 'text', text }] : [];
  for (const data of images) {
    // Zhipu's GLM-4.6V examples put the bare base64 string in image_url.url.
    const url = id === 'zhipu' && model.startsWith('glm-4.6v') ? data : jpeg(data);
    content.push({ type: 'image_url', image_url: { url } });
  }
  messages.push({ role: 'user', content: images.length ? content : text });
  const body = { model, messages, stream: false };
  if (id === 'openai') body.max_completion_tokens = MAX_TOKENS;
  else body.max_tokens = MAX_TOKENS;
  if (id === 'ollama' && model.startsWith('qwen3.5:')) body.reasoning_effort = 'none';
  return { path: '/chat/completions', headers, body };
}

function rejected(status) {
  if (status === 401 || status === 403) return new ProviderError(400, 'Check the API key and provider access.');
  if (status === 402) return new ProviderError(400, 'Check the provider’s API balance or billing settings.');
  if (status === 429) return new ProviderError(429, 'Provider rate limit reached. Wait before trying again.');
  if (status === 408 || status === 504) return new ProviderError(504, 'The provider timed out.');
  if (status === 413) return new ProviderError(413, 'The provider needs a smaller request.');
  if (status >= 400 && status < 500) return new ProviderError(400, 'Check the API endpoint, model and input format.');
  return new ProviderError(502, 'The provider could not complete the request.');
}

async function readReply(response, signal) {
  const tooLarge = () => new ProviderError(502, 'The provider response was too large.');
  if (!response.ok || Number(response.headers.get('content-length')) > MAX_REPLY_BYTES) {
    response.body?.cancel().catch(() => {});
    throw response.ok ? tooLarge() : rejected(response.status);
  }
  if (!response.body) throw rejected(502);
  const reader = response.body.getReader();
  const cancel = () => reader.cancel().catch(() => {});
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_REPLY_BYTES) {
        cancel();
        throw tooLarge();
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

// Extract only final assistant text. Ignore thinking blocks, tool calls,
// backend diagnostics and anything outside the provider's expected schema.
function answer(id, data) {
  if (!data || data.error || data.status === 'failed') throw rejected(502);
  if (data.status === 'incomplete' || data.stop_reason === 'max_tokens' || data.choices?.[0]?.finish_reason === 'length') {
    throw new ProviderError(502, 'The reply was cut short. Try a shorter question or a smaller section of the image.');
  }
  let content;
  if (id === 'anthropic') {
    content = data.content;
  } else if (id === 'xai') {
    content = data.output?.filter(item => item.type === 'message' && item.role === 'assistant')
      .flatMap(item => item.content);
  } else {
    const choice = data.choices?.[0];
    if (choice?.error || choice?.finish_reason === 'error') throw rejected(502);
    content = choice?.message?.content;
  }
  const type = id === 'xai' ? 'output_text' : 'text';
  if (Array.isArray(content)) {
    content = content.filter(block => block?.type === type && typeof block.text === 'string')
      .map(block => block.text).join('\n');
  }
  if (typeof content !== 'string' || !content.trim()) {
    throw new ProviderError(502, 'No text returned. Check that the selected model supports this input.');
  }
  return content.trim();
}

export async function complete({ provider, model, baseUrl, apiKey = '' }, input, fetchImpl = fetch) {
  const preset = lookup(provider);
  const root = validateEndpoint(provider, baseUrl);
  model ??= preset.model;
  if (typeof model !== 'string' || !model.trim() || /[\x00-\x1f\x7f]/.test(model)) {
    throw new ProviderError(400, 'Enter a model ID.');
  }
  if (typeof apiKey !== 'string' || /[^\x21-\x7e]/.test(apiKey.trim()) || (preset.requiresKey && !apiKey.trim())) {
    throw new ProviderError(400, 'Enter a valid API key for this provider.');
  }
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;
  try {
    signal.throwIfAborted();
    const { path, headers, body } = request(provider, model.trim(), apiKey.trim(), input);
    const response = await fetchImpl(root + path, {
      method: 'POST', redirect: 'error', signal, headers, body: JSON.stringify(body),
    });
    const data = await readReply(response, signal);
    signal.throwIfAborted();
    return answer(provider, data);
  } catch (error) {
    if (input.signal?.aborted) throw new ProviderError(499, 'The request was cancelled.');
    if (timeout.aborted) throw new ProviderError(504, 'The provider timed out.');
    if (error instanceof ProviderError) throw error;
    // Transport and parser exceptions can contain URLs, credentials or model output.
    throw new ProviderError(502, 'Could not get a valid response from the provider.');
  }
}

// Available on desktop only. Listing models never calls a hosted preset, sends
// an image, or starts model inference. Some servers also list text-only models.
export async function listLocalModels({ provider, baseUrl, apiKey = '' }, fetchImpl = fetch) {
  if (!lookup(provider).local) throw new ProviderError(400, 'Choose Ollama or LM Studio.');
  const root = validateEndpoint(provider, baseUrl);
  const signal = AbortSignal.timeout(6000);
  try {
    const headers = apiKey ? { Authorization: 'Bearer ' + apiKey } : {};
    const response = await fetchImpl(root + '/models', { headers, signal, redirect: 'error' });
    const data = await readReply(response, signal);
    const ids = data.data.map(item => item?.id)
      .filter(id => typeof id === 'string' && id.trim() && id.length <= 200 && !/[\0-\x1f\x7f]/.test(id));
    return [...new Set(ids)].sort().slice(0, 500);
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError(502, 'Start the local model server and check its API base URL.');
  }
}
