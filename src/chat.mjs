import { randomUUID } from 'node:crypto';
import { InputError, modes, instruction } from './config.mjs';

export const imageLimit = 4 * 1024 * 1024;
const ttl = 30 * 60 * 1000;
const maxThreads = 64;
const maxTurns = 6;
const maxInFlight = 3;

function validateImage(value) {
  if (typeof value !== 'string') throw new InputError('Send a JPEG as raw base64.');
  if (value.length > Math.ceil(imageLimit / 3) * 4) {
    throw new InputError('Use a JPEG smaller than 4 MiB.', 413);
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > imageLimit) throw new InputError('Use a JPEG up to 4 MiB.', 413);
  if (bytes.toString('base64') !== value ||
      bytes.length < 10 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 ||
      bytes.at(-2) !== 255 || bytes.at(-1) !== 217) {
    throw new InputError('Send a single JPEG as raw base64.');
  }
}

// Only short text turns survive a request. Separate clients and settings revisions
// cannot inherit a conversation, even if they reuse an existing ID.
export function createChat({ settings, chatgpt, complete, now = Date.now }) {
  const threads = new Map();
  const running = new Set();

  function expire() {
    const cutoff = now() - ttl;
    for (const [id, row] of threads) {
      if (row.at <= cutoff) threads.delete(id);
    }
  }

  function clear() {
    for (const item of running) item.controller.abort();
    threads.clear();
  }

  function remove(owner, id) {
    if (threads.get(id)?.owner === owner) threads.delete(id);
    for (const item of running) {
      if (item.owner === owner && item.id === id) item.controller.abort();
    }
  }

  async function send(owner, body, signal) {
    expire();
    const { text = '', images = [], mode = 'ask', conversation_id: previous } = body;
    if (!modes.has(mode)) throw new InputError('Unknown vision mode.');
    if (typeof text !== 'string' || text.length > 8000) throw new InputError('Limit your request to 8,000 characters.');
    if (!Array.isArray(images) || images.length > 1) throw new InputError('Send at most one frame at a time.');
    if (!text.trim() && !images.length) throw new InputError('Add a question or a frame.');
    images.forEach(validateImage);
    const { provider, model, configured, revision } = settings.current();
    if (body.revision !== undefined && body.revision !== revision) {
      throw new InputError('The selected model changed. Review it before sending again.', 409);
    }
    if (!configured) throw new InputError('Finish connecting the provider in desktop settings.', 409);
    const prior = threads.get(previous);
    if (previous != null && (!prior || prior.owner !== owner || prior.revision !== revision)) {
      throw new InputError('This conversation expired or the provider changed. Start a new conversation.', 409);
    }
    const id = previous ?? randomUUID();
    if (running.size >= maxInFlight || [...running].some(item => item.id === id)) {
      throw new InputError('A request is in progress. Try again shortly.', 429);
    }
    const pending = { id, owner, controller: new AbortController() };
    running.add(pending);
    try {
      const combined = AbortSignal.any([signal, pending.controller.signal, AbortSignal.timeout(120_000)]);
      const prompt = text.trim() || (mode === 'ask' ? 'What do you see?' : modes.get(mode));
      const input = { system: instruction(mode), history: prior?.history ?? [], text: prompt, images, signal: combined };
      const answer = provider === 'chatgpt' ? await chatgpt.complete(input) : await complete(settings.credentials(), input);
      combined.throwIfAborted();
      if (revision !== settings.current().revision) throw new InputError('Model changed while answering. Try again.', 409);
      const history = [...input.history, { role: 'user', content: prompt },
        { role: 'assistant', content: answer.slice(0, 8000) }].slice(-maxTurns * 2);
      threads.delete(id);
      if (threads.size >= maxThreads) threads.delete(threads.keys().next().value);
      threads.set(id, { owner, revision, history, at: now() });
      return { text: answer, conversation_id: id, provider, model };
    } finally {
      running.delete(pending);
    }
  }
  return { send, clear, remove, expire };
}
