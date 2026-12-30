// Run after npm run build:pwa. No hardware, real credentials or online requests.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { chromium } from 'playwright';

const mime = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const match = /^\/stark-vision\/([a-z-]+\.[a-z]+)$/.exec(req.url);
  if (!match || req.method !== 'GET' || req.headers.authorization) return res.writeHead(404).end();
  try {
    const file = await readFile(new URL('../dist/pwa/' + match[1], import.meta.url));
    res.writeHead(200, { 'Content-Type': mime[extname(match[1])] }).end(file);
  } catch { res.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const requests = [], errors = [];
let browser;
try {
  browser = await chromium.launch({ args: [
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ] });
  const page = await browser.newPage({ viewport: { width: 600, height: 600 }, permissions: ['camera'] });
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  let fail = false;
  await page.context().route('https://**/*', route => {
    const req = route.request();
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    requests.push({ url: req.url(), headers: req.headers(), body: req.postDataJSON() });
    if (fail) return route.fulfill({ status: 401, headers });
    return route.fulfill({ headers, json: {
      choices: [{ message: { content: '<b>Plain text</b> ' + 'Long reply. '.repeat(60) } }],
    } });
  });
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    const open = devices.getUserMedia.bind(devices);
    window.captures = [];
    devices.getUserMedia = async constraints => {
      window.captures.push(constraints);
      if (window.failure) throw new DOMException('Synthetic rejection', window.failure);
      if (window.delay) {
        return new Promise(resolve => {
          window.resolvePrompt = () => resolve({
            getTracks: () => [{ stop() { window.released = true; } }],
          });
        });
      }
      const stream = await open(constraints);
      window.track = stream.getVideoTracks()[0];
      return stream;
    };
    window.hidePage = () => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete document.hidden;
    };
  });

  const visible = selector => page.locator(selector).waitFor();
  const focus = async id => assert.equal(await page.evaluate(() => document.activeElement.id), id);
  const press = key => page.keyboard.press(key);
  async function fit() {
    assert(await page.locator('section:visible').evaluate(section =>
      section.scrollWidth <= section.clientWidth && section.scrollHeight <= section.clientHeight &&
      document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight
    ), 'Screen should fit 600 × 600');
  }

  await page.goto(origin + '/stark-vision/display.html');
  await visible('#settings:focus');
  await fit();
  assert.match(await page.innerText('#home'), /phone or computer/);
  await press('Enter');
  await focus('provider');
  const providers = new Set();
  for (let i = 0; i < 8; i++) {
    providers.add(await page.innerText('#provider'));
    await fit();
    await press('ArrowRight');
  }
  assert.equal(providers.size, 8);
  assert.match(await page.innerText('#provider'), /OpenAI$/);
  await press('ArrowDown');
  await focus('model');
  await press('ArrowDown');
  await focus('key');
  assert.equal(await page.getAttribute('#key', 'type'), 'password');
  await page.keyboard.type('synthetic-only');
  await press('ArrowDown');
  await press('ArrowRight');
  await focus('save');
  await press('Enter');
  await visible('#start:focus');
  assert.match(await page.innerText('#destination'), /api\.openai\.com/);
  assert.equal(await page.inputValue('#key'), '');
  assert.deepEqual(await page.evaluate(() => window.captures), []);
  await press('Enter');
  await visible('#capture:focus');
  await fit();
  assert.deepEqual(await page.evaluate(() => window.captures), [{ video: true, audio: false }]);
  assert.equal(await page.evaluate(() => window.track.readyState), 'live');
  await press('Enter');
  await visible('#task:focus');
  await fit();
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
  assert.equal(await page.evaluate(() => document.querySelector('#video').srcObject), null);
  assert.match(await page.innerText('#recipient'), /api\.openai\.com/);
  await press('ArrowLeft');
  await visible('#question');
  await fit();
  await press('ArrowRight');
  await press('ArrowRight');
  assert.match(await page.innerText('#task'), /Read text/);
  await press('ArrowDown');
  await press('ArrowRight');
  await focus('send');
  assert.equal(requests.length, 0);
  await press('Enter');
  await visible('#reply:focus');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(requests[0].headers.authorization, 'Bearer synthetic-only');
  assert.equal(requests[0].headers.referer, undefined);
  assert.equal(JSON.stringify(requests[0].body).match(/data:image\/jpeg;base64,/g)?.length, 1);
  assert.match(JSON.stringify(requests[0].body), /Transcribe/);
  assert.equal(await page.locator('#reply b').count(), 0);
  await press('ArrowDown');
  assert(await page.locator('#reply').evaluate(node => node.scrollTop > 0));
  await press('ArrowRight');
  await press('Enter');
  await visible('#start:focus');

  for (const [failure, explanation] of [
    ['NotAllowedError', 'denied'], ['NotFoundError', 'unavailable'],
    ['NotReadableError', 'busy'], ['OverconstrainedError', 'Unsupported'],
  ]) {
    await page.evaluate(name => { window.failure = name; }, failure);
    await page.click('#start');
    await visible('#error');
    assert((await page.innerText('#error')).includes(explanation));
    await focus('start');
  }
  assert.equal(await page.evaluate(() => window.captures.length), 5, 'No automatic retry');
  await page.evaluate(() => { window.failure = null; });
  for (const exit of ['stop', 'back', 'hidden', 'ended']) {
    await page.click('#start');
    await visible('#capture:enabled');
    if (exit === 'stop') await page.click('#stop');
    if (exit === 'back') await page.goBack();
    if (exit === 'hidden') await page.evaluate(() => window.hidePage());
    if (exit === 'ended') await page.evaluate(() => window.track.dispatchEvent(new Event('ended')));
    await visible('#start:focus');
    assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
    assert.equal(await page.evaluate(() => document.querySelector('#video').srcObject), null);
  }
  await page.evaluate(() => { window.delay = true; });
  await page.click('#start');
  await page.waitForFunction(() => window.resolvePrompt);
  await page.click('#stop');
  await visible('#home');
  await page.evaluate(() => window.resolvePrompt());
  await page.waitForFunction(() => window.released);
  await page.evaluate(() => { window.delay = false; });
  assert.equal(requests.length, 1);

  await page.click('#forget');
  await page.click('#start');
  await page.click('#capture:enabled');
  assert(await page.isHidden('#send'));
  await page.click('#connect');
  assert.equal(await page.getAttribute('#key', 'placeholder'), 'Required');
  await press('ArrowLeft');
  await page.fill('#base', 'https://models.example/v1');
  await page.fill('#key', 'old-key');
  await page.fill('#base', 'https://new.example/v1');
  assert.equal(await page.inputValue('#key'), '');
  await page.fill('#model', 'test-vision');
  await page.click('#save');
  await visible('#review');
  assert.match(await page.innerText('#recipient'), /new\.example/);
  assert.equal(requests.length, 1);
  fail = true;
  await page.click('#send');
  await visible('#error');
  assert.equal(requests[1].headers.authorization, undefined);
  assert.equal(requests[1].url, 'https://new.example/v1/chat/completions');
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
  await page.click('#discard');
  await visible('#home');

  await page.evaluate(() => {
    const fetch = window.fetch;
    window.fetch = (url, options) => {
      if (options?.method !== 'POST') return fetch(url, options);
      window.pending = options.signal;
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
      });
    };
  });
  await page.click('#start');
  await page.click('#capture:enabled');
  await page.click('#send');
  await page.waitForFunction(() => window.pending && !window.pending.aborted);
  await page.click('#cancelSend');
  await visible('#home');
  assert(await page.evaluate(() => window.pending.aborted));
  assert.equal(await page.evaluate(() => document.querySelector('#photo').width), 0);
  assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie, history.state]), [0, 0, '', null]);
  await page.reload();
  await visible('#settings:focus');
  assert.equal(await page.inputValue('#key'), '');
  assert(await page.isHidden('#forget'));
  assert.equal(requests.length, 2);
  assert.deepEqual(errors, []);
  console.log('Display passed 600 × 600 layout, directional controls, capture consent, teardown, key isolation and single-frame requests.');
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
