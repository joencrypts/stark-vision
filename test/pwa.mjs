// Exercise a static subdirectory with no gateway. Intercept provider calls
// before they leave Chromium. Neither a real key nor a camera is required.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { chromium, webkit } from 'playwright';

const mime = {
  '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.mjs': 'text/javascript', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json',
};
const mount = '/stark-vision/';
const unexpected = [];
const server = createServer(async (req, res) => {
  const name = req.url.slice(mount.length) || 'index.html';
  if (!req.url.startsWith(mount) || !/^(icons\/)?[\w.-]+$/.test(name) ||
      !mime[extname(name)] || req.method !== 'GET' || req.headers.authorization) {
    unexpected.push(req.method + ' ' + req.url);
    return res.writeHead(404).end();
  }
  try {
    const file = await readFile(new URL('../dist/pwa/' + name, import.meta.url));
    res.writeHead(200, { 'Content-Type': mime[extname(name)] }).end(file);
  } catch {
    unexpected.push(name);
    res.writeHead(404).end();
  }
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const requests = [];
let browser;
try {
  browser = await chromium.launch({ args: [
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ] });
  const page = await browser.newPage({ permissions: ['camera'], viewport: { width: 390, height: 844 } });
  page.on('pageerror', error => unexpected.push(error.message));
  page.setDefaultTimeout(7500);
  await page.context().route('https://**/*', route => {
    const req = route.request();
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    requests.push({ url: req.url(), headers: req.headers(), data: req.postDataJSON() });
    return route.fulfill({ headers, json: {
      choices: [{ message: { content: 'Test response <b>literal</b>' } }],
      content: [{ type: 'text', text: 'Claude response' }],
    } });
  });
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    const open = devices.getUserMedia.bind(devices);
    window.captureRequests = [];
    devices.getUserMedia = constraints => {
      window.captureRequests.push(constraints);
      return open(constraints);
    };
  });
  await page.goto(origin + mount);
  const connect = page.locator('#provider:text("Connect a model")');
  await connect.waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // Manifest IDs resolve from the origin. Let the subdirectory start URL
  // supply the ID so installations cannot collide with other hosted projects.
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Page.enable');
  const { manifest, errors } = await devtools.send('Page.getAppManifest');
  assert.deepEqual(errors, []);
  assert.equal(manifest.id, origin + mount);
  assert.equal(manifest.scope, origin + mount);
  assert.equal(manifest.startUrl, origin + mount);
  const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors, []);
  await devtools.detach();
  for (const width of [320, 360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow at ' + width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#pair');
  await page.locator('#title:text("Install web app")').waitFor();
  await page.click('#close');
  await page.click('#glasses');
  await page.locator('#sources a[href="./display.html"]').waitFor();
  await page.locator('#sources a[href$="android/META.md"]').waitFor();
  await page.locator('#sources a[href$="ios/README.md"]').waitFor();
  assert(await page.isDisabled('#start'));
  await page.selectOption('#swap', { label: 'Default camera on this device' });
  assert.deepEqual(await page.evaluate(() => window.captureRequests), []);
  await page.click('#start');
  await page.waitForFunction(() => document.querySelector('#camera').videoWidth > 0);
  assert.deepEqual(await page.evaluate(() => window.captureRequests), [{ audio: false, video: true }]);
  await page.click('#freeze');
  await page.locator('#photo').waitFor();
  await page.fill('#question', 'Read this sign');
  await page.click('#send');
  assert.equal(await page.locator('#providerSelect option').count(), 8);
  assert.equal(await page.locator('#discover').isVisible(), false);
  assert.equal(await page.inputValue('#providerSelect'), 'openai');
  await page.fill('#key', 'synthetic-camera-key');
  await page.click('#save');
  assert.equal(await page.inputValue('#question'), 'Read this sign');
  assert.equal(requests.length, 0);
  await page.click('#send');
  await page.locator('.assistant span:text("Test response")').waitFor();
  assert.equal(await page.locator('.assistant b').count(), 0);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(requests[0].headers.authorization, 'Bearer synthetic-camera-key');
  assert.equal(requests[0].headers.referer, undefined);
  assert.match(JSON.stringify(requests[0].data), /data:image\/jpeg;base64,/);
  await page.click('#clear');
  await page.fill('#question', 'Translate it');
  await page.click('#send');
  await page.locator('.assistant span:text("Test response")').nth(1).waitFor();
  assert.match(JSON.stringify(requests[1].data), /Read this sign/);
  assert.doesNotMatch(JSON.stringify(requests[1].data), /data:image\/jpeg/);

  await page.click('#model');
  assert.equal(await page.inputValue('#key'), '');
  await page.click('#forget');
  await page.click('#save');
  await connect.waitFor();
  await page.click('#settings');
  assert.equal(await page.locator('#key').evaluate(el => el.required), true);
  await page.selectOption('#providerSelect', 'anthropic');
  await page.fill('#key', 'another-fake-key');
  await page.click('#save');
  await page.fill('#question', 'Hello');
  await page.click('#send');
  await page.locator('.assistant span:text("Claude response")').waitFor();
  assert.equal(requests[2].headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(requests[2].headers['x-api-key'], 'another-fake-key');
  assert.doesNotMatch(JSON.stringify(requests[2].data), /Translate it/);

  await page.click('#settings');
  await page.selectOption('#providerSelect', 'custom');
  await page.fill('#modelField', 'vision');
  await page.fill('#base', 'http://localhost:9000/v1');
  await page.click('#save');
  await page.locator('#problem:text("HTTPS")').waitFor();
  await page.fill('#base', 'https://one.example/v1');
  await page.fill('#key', 'custom-key');
  await page.click('#save');
  await page.click('#settings');
  await page.fill('#base', 'https://two.example/v1');
  await page.click('#save');
  await page.fill('#question', 'Check');
  await page.click('#send');
  await page.locator('.assistant span:text("Test response")').waitFor();
  assert.equal(requests[3].url, 'https://two.example/v1/chat/completions');
  assert.equal(requests[3].headers.authorization, undefined);
  assert.deepEqual(await page.evaluate(async () => {
    const entries = [];
    for (const name of await caches.keys()) {
      for (const { url } of await (await caches.open(name)).keys()) {
        if (!url.startsWith(location.href) || url.includes('?')) entries.push(url);
      }
    }
    return [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length, entries];
  }), [0, 0, 0, []]);
  await page.context().setOffline(true);
  await page.reload();
  await connect.waitFor();
  await page.click('#model');
  await page.selectOption('#providerSelect', 'anthropic');
  assert.equal(await page.locator('#forget').isVisible(), false);
  await page.fill('#key', 'offline-only');
  await page.click('#save');
  await page.fill('#question', 'Offline');
  await page.click('#send');
  await page.locator('#feedback:text("Reconnect")').waitFor();
  await page.context().setOffline(false);
  assert.equal(requests.length, 4);
  assert.deepEqual(unexpected, []);
  console.log('Static app passed camera, provider, key isolation, mobile layout and offline checks.');

  if (process.argv.includes('--webkit')) {
    await browser.close();
    browser = await webkit.launch();
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    phone.setDefaultTimeout(10000);
    phone.on('pageerror', e => unexpected.push(e.message));
    await phone.addInitScript(() => {
      // Stub the provider at fetch, before a service worker can handle it.
      const original = window.fetch.bind(window);
      window.sent = [];
      window.fetch = async (target, options = {}) => {
        if (options.method !== 'POST') return original(target, options);
        window.sent.push({ url: String(target), jpeg: options.body.includes('data:image/jpeg;base64,') });
        return Response.json({ choices: [{ message: { content: 'WebKit photo test' } }] });
      };
    });
    await phone.goto(origin + mount + '#settings');
    await phone.waitForFunction(() => !!navigator.serviceWorker.controller);
    await phone.fill('#key', 'synthetic-only');
    await phone.click('#save');
    const [chooser] = await Promise.all([phone.waitForEvent('filechooser'), phone.click('#upload')]);
    assert.equal(await chooser.element().getAttribute('capture'), null, 'Import should open a picker, not require live capture');
    await chooser.setFiles('pwa/icons/mark-512.png');
    await phone.locator('#photo').waitFor();
    assert.deepEqual(await phone.evaluate(() => window.sent), []);
    await phone.click('[data-mode=read]');
    await phone.locator('.assistant span:text("WebKit photo test")').waitFor();
    assert.deepEqual(await phone.evaluate(() => window.sent), [
      { url: 'https://api.openai.com/v1/chat/completions', jpeg: true },
    ]);

    // Remove the static HTTP server completely to test cold offline navigation.
    server.close();
    server.closeAllConnections();
    for (const hash of ['#settings', '#glasses', '']) {
      await phone.goto('about:blank');
      await phone.goto(origin + mount + hash);
      await phone.locator('#modelId:text("Add your own API key")').waitFor();
      if (hash === '#glasses') {
        await phone.locator('#sources a[href$="ios/README.md"]').waitFor();
        assert(await phone.isDisabled('#start'));
      } else {
        if (!hash) await phone.click('#model');
        await phone.locator('#key').waitFor();
        assert.equal(await phone.inputValue('#key'), '');
        assert.equal(await phone.locator('#forget').isVisible(), false);
      }
    }
    assert.deepEqual(unexpected, []);
    console.log('WebKit passed photo input, key clearing and offline launch from both shortcuts.');
  }
} finally {
  await browser?.close();
  if (server.listening) server.close();
}
