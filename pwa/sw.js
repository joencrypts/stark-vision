// The build supplies a versioned list of static files. No API responses,
// non-GET traffic, photos, query parameters or provider credentials are cached.
const files = __SHELL__;
const prefix = 'stark-vision:' + self.registration.scope + ':';
const cacheName = prefix + '__VERSION__';
const assets = new Set(files.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    [...assets].map(url => new Request(url, { cache: 'reload', credentials: 'omit' }))
  )));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization')) return;
  // WebKit can include the launcher shortcut fragment on navigation. It
  // identifies an in-page panel, never a separate shell or cache entry.
  const url = new URL(request.url);
  url.hash = '';
  if (!assets.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(url.href) || fetch(request);
  })());
});
