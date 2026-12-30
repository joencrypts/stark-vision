// Real browser and HTTP endpoints. No external API or physical camera involved.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { createGateway } from '../src/server.mjs';

const server = createServer().listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const requests = [];
const app = createGateway({
  origin,
  chatgpt: { status: () => ({ connected: false, accounts: [], model: '' }) },
  provider: async ({ provider }, input) => {
    requests.push({ provider, ...input });
    return 'Test response <b>plain text</b>';
  },
});
server.on('request', app.handle);
let browser;
try {
  browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const page = await browser.newPage({ permissions: ['camera'] });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.setDefaultTimeout(7000);
  await page.goto(origin);
  await page.locator('#provider:text("Ollama")').waitFor();
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow at ' + width);
  }
  await page.click('#pair');
  await page.locator('code:text("npm start")').waitFor();
  await page.getByText('Reveal token').click();
  await page.locator('#pairing code').last().waitFor();
  assert.equal((await page.locator('#pairing code').last().innerText()).length, 32);
  await page.keyboard.press('Escape');
  await page.locator('#pairing code').first().waitFor({ state: 'detached' });
  await page.click('#settings');
  await page.route('**/admin/models', route => route.fulfill({ json: { models: ['local-vision'] } }));
  await page.click('#discover');
  await page.selectOption('#modelList', 'local-vision');
  assert.equal(await page.inputValue('#modelField'), 'local-vision');
  await page.selectOption('#providerSelect', 'chatgpt');
  assert.equal(await page.locator('#available').isVisible(), false);
  await page.locator('#login').waitFor();
  await page.selectOption('#providerSelect', 'openai');
  await page.fill('#key', 'synthetic-only');
  await page.click('#save');
  await page.locator('#provider:text("OpenAI")').waitFor();
  await page.click('#settings');
  assert.equal(await page.inputValue('#key'), '');
  await page.click('#close');
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const open = devices.getUserMedia.bind(devices);
    window.captureRequests = [];
    devices.getUserMedia = constraints => {
      window.captureRequests.push(constraints);
      return open(constraints);
    };
  });
  await page.click('#glasses');
  await page.locator('#sources a[href$="ios/README.md"]').waitFor();
  await page.locator('#sources a[href$="android/META.md"]').waitFor();
  assert.equal(await page.locator('#sources a[href$="display.html"]').count(), 0);
  assert(await page.isDisabled('#start'));
  await page.selectOption('#swap', { index: 1 });
  const camera = await page.inputValue('#swap');
  assert(camera, 'A named synthetic camera should be available');
  assert.deepEqual(await page.evaluate(() => window.captureRequests), []);
  await page.click('#start');
  await page.locator('#camera').waitFor();
  assert.deepEqual(await page.evaluate(() => window.captureRequests), [
    { audio: false, video: { deviceId: { exact: camera }, width: { ideal: 1920 } } },
  ]);
  await page.evaluate(() => { window.track = document.querySelector('#camera').srcObject.getVideoTracks()[0]; });
  await page.click('#freeze');
  await page.locator('#photo').waitFor();
  assert.equal(await page.evaluate(() => window.track.readyState), 'ended');
  assert.equal(requests.length, 0);
  await page.click('[data-mode=read]');
  await page.locator('.assistant span:text("Test response")').waitFor();
  assert.equal(requests[0].provider, 'openai');
  assert.equal(requests[0].images.length, 1);
  assert(requests[0].images[0].startsWith('/9j/'));
  assert.equal(await page.locator('.assistant span b').count(), 0);
  await page.click('#clear');
  await page.fill('#question', 'What did that say?');
  await page.press('#question', 'Enter');
  await page.locator('.assistant span:text("Test response")').nth(1).waitFor();
  assert.equal(requests[1].history.length, 2);
  assert.equal(requests[1].images.length, 0);
  await page.click('#reset');
  await page.locator('#intro').waitFor();
  const picture = await page.screenshot({ type: 'png' });
  await page.setInputFiles('#file', { name: 'screenshot.png', mimeType: 'image/png', buffer: picture });
  await page.locator('#photo').waitFor();
  await page.click('[data-mode=translate]');
  await page.locator('.assistant span:text("Test response")').waitFor();
  assert.match(requests[2].system, /Translate/);
  assert.equal(requests[2].history.length, 0);
  assert.equal(requests[2].images.length, 1);
  await page.click('#clear');
  await page.click('#glasses');
  await page.selectOption('#swap', { index: 1 });
  await page.click('#start');
  await page.locator('#camera').waitFor();
  await page.evaluate(() => {
    document.querySelector('#camera').srcObject.getVideoTracks()[0].dispatchEvent(new Event('ended'));
  });
  await page.locator('#feedback:text("Camera disconnected")').waitFor();
  assert.equal(await page.evaluate(() => document.querySelector('#camera').srcObject), null);
  assert.equal(await page.evaluate(() => window.captureRequests.length), 2, 'Never fall back after disconnect');
  await page.evaluate(() => {
    navigator.mediaDevices.enumerateDevices = async () => [
      { kind: 'audioinput', label: 'Microphone', deviceId: 'mic' },
      { kind: 'videoinput', label: '', deviceId: 'redacted' },
      { kind: 'videoinput', label: 'External glasses', deviceId: 'unplugged' },
    ];
  });
  await page.click('#glasses');
  await page.selectOption('#swap', 'unplugged');
  assert.equal(await page.locator('#swap option').count(), 3);
  await page.click('#start');
  await page.locator('#problem:text("Could not open")').waitFor();
  assert.equal(await page.evaluate(() => document.querySelector('#camera').srcObject), null);
  assert.equal(await page.evaluate(() => window.captureRequests.length), 3, 'Never fall back after an exact camera fails');
  await page.click('#close');
  // Browsers can silently ignore unsupported constraints or finish asking
  // for permission after the user has left the chooser.
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    devices.getSupportedConstraints = () => ({});
    devices.getUserMedia = () => new Promise(resolve => {
      window.finishPrompt = () => resolve({
        getTracks: () => [{ stop() { window.stopped = true; } }],
      });
    });
  });
  await page.click('#glasses');
  await page.selectOption('#swap', { label: 'Default camera on this device' });
  assert.equal(await page.locator('#swap option').count(), 2);
  await page.click('#start');
  await page.click('#close');
  await page.locator('#dialog').waitFor({ state: 'hidden' });
  await page.click('#glasses');
  await page.evaluate(() => window.finishPrompt());
  await page.waitForFunction(() => window.stopped);
  assert(await page.isDisabled('#start'));
  assert.equal(await page.evaluate(() => document.querySelector('#camera').srcObject), null);
  assert.deepEqual(errors, []);
  console.log('Browser passed layouts, settings, pairing, explicit camera selection, disconnect, upload, messages and reset.');
} finally {
  await browser?.close();
  app.close();
  server.close();
  server.closeAllConnections();
}
