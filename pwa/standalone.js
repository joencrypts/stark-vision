// Static site entry point. The desktop API names are internal UI actions here.
// Only providerFetch may transmit a prompt, key or photo, and only on Send.
import { createSettings } from './config.mjs';
import { createChat } from './chat.mjs';
import { complete, ProviderError } from './providers.mjs';

const settings = createSettings({ VISION_PROVIDER: 'openai' }, { status: () => ({ connected: false }) });
const describe = () => {
  const snapshot = settings.describe();
  snapshot.providers = snapshot.providers.filter(p => !p.local);
  return snapshot;
};

async function providerFetch(url, options) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || target.origin === location.origin) {
    throw new ProviderError(400, 'Choose a separate HTTPS provider.');
  }
  if (settings.current().provider === 'anthropic') {
    options.headers['anthropic-dangerous-direct-browser-access'] = 'true';
  }
  try {
    return await fetch(target, {
      ...options, referrerPolicy: 'no-referrer', mode: 'cors', cache: 'no-store', credentials: 'omit', redirect: 'error',
    });
  } catch {
    throw new ProviderError(502, 'The browser could not reach the provider. Check your connection or use the native app if the service blocks browser requests.');
  }
}

const chat = createChat({
  settings,
  complete: (profile, input) => complete(profile, input, providerFetch),
});
setInterval(chat.expire, 60_000);

export function action(path, method, data, signal) {
  if (path === '/admin/state' && method === 'GET') return describe();
  if (path === '/admin/config' && method === 'PUT') {
    if (!describe().providers.some(p => p.id === data.provider)) throw new Error('Choose a listed API provider.');
    const { baseUrl } = settings.connection(data);
    const endpoint = new URL(baseUrl);
    if (endpoint.protocol !== 'https:' || endpoint.origin === location.origin) {
      throw new Error('Choose a separate HTTPS provider.');
    }
    settings.select(data);
    chat.clear();
    return describe();
  }
  if (path === '/chat' && method === 'POST') {
    if (!navigator.onLine) throw new Error('Reconnect to send a request. Nothing will be sent automatically.');
    return chat.send('browser', data, signal);
  }
  if (method === 'DELETE' && path.startsWith('/conversations/')) {
    return chat.remove('browser', path.split('/').pop());
  }
  throw new Error('This feature requires the optional desktop app.');
}

export function forgetAll() {
  chat.clear();
  for (const p of describe().providers) {
    if (p.hasKey) settings.select({ provider: p.id, apiKey: '' });
  }
  settings.select({ provider: 'openai' });
}

let prompt;
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); prompt = event; });
window.addEventListener('appinstalled', () => { prompt = undefined; });

export function guide(panel) {
  const append = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    panel.append(node);
    return node;
  };
  panel.replaceChildren();
  append('h3', 'Stark Vision on your phone');
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
    append('p', 'This web app is installed. A connection is required to send a question to a cloud model.');
  } else if (prompt) {
    const install = append('button', 'Install Stark Vision');
    install.className = 'primary wide';
    install.onclick = async () => {
      const current = prompt;
      prompt = undefined;
      try { await current?.prompt(); } finally { guide(panel); }
    };
  } else {
    append('p', 'On iPhone, open in Safari and choose Share → Add to Home Screen. In Chrome on Android, open the menu and choose Install app or Add to Home screen.');
  }
  append('h3', 'Using Meta glasses');
  append('p', 'For a live glasses camera, use Stark Vision for iPhone or Android. In this web app, import a photo from Meta AI into your phone’s library, then choose Open image.');
  const link = append('a', 'Native apps and setup guide ↗');
  link.href = 'https://github.com/joencrypts/stark-vision#native-apps';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  append('p', 'Your API key is held in this tab while it is open. Preview stays on your device. Sending shares the current frame and recent text with your selected provider.');
}

export function setupHint(profile) {
  if (profile.id === 'custom') {
    return 'Use a trusted HTTPS API root with browser access (CORS). It receives the key and request. Enter the key again if you change the server.';
  }
  const warning = ['zai', 'zhipu', 'xai'].includes(profile.id)
    ? ' This endpoint may block browser access. Use the native app if it does.' : '';
  return 'Your key and requests go directly to ' + new URL(profile.baseUrl).host + '. API charges may apply.' + warning;
}
