// Produce only the static browser application. No environment, native build,
// server, registration or development files are copied to the public root.
import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const base = new URL('../', import.meta.url);
const output = new URL('dist/pwa/', base);
const read = file => readFile(new URL(file, base));
const digest = createHash('sha256');
const paths = [];
async function emit(name, data) {
  paths.push('./' + name);
  digest.update(name).update(data);
  await writeFile(new URL(name, output), data);
}

await rm(output, { recursive: true, force: true });
await mkdir(new URL('icons/', output), { recursive: true });
const html = (await read('web/index.html')).toString()
  .replace('<html lang="en">', '<html lang="en" data-standalone>')
  .replace('<title>Stark Vision</title>', [
    '<title>Stark Vision</title>',
    '<meta name="theme-color" content="#0d1011">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="referrer" content="no-referrer">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; object-src \'none\'; frame-src \'none\'; base-uri \'none\'; form-action \'none\'; img-src \'self\' blob: data:; media-src \'self\' blob:; connect-src \'self\' https:">',
    '<link rel="manifest" href="./manifest.webmanifest">',
    '<link rel="apple-touch-icon" href="./icons/mark-180.png">',
  ].join('\n  '))
  .replaceAll('href="/', 'href="./').replaceAll('src="/', 'src="./')
  .replace('Pair device', 'Install web app')
  .replace('<!-- on-glasses -->', '<p>Already browsing on supported display glasses? <a href="./display.html">Open the experimental glasses view</a>.</p>')
  .replace('Choose model', 'Connect a model')
  .replace('These settings last until the gateway restarts.', 'The app holds keys in this tab’s memory. Reload to clear them. Use a separate, restricted key with a spending limit.');
if (!html.includes('data-standalone')) throw new Error('Missing standalone entry point.');
await emit('index.html', html);
for (const name of ['app.js', 'mark.svg', 'style.css']) await emit(name, await read('web/' + name));
for (const name of ['providers.mjs', 'config.mjs', 'chat.mjs']) await emit(name, await read('src/' + name));
for (const name of ['standalone.js', 'manifest.webmanifest', 'icons/mark-180.png', 'icons/mark-192.png', 'icons/mark-512.png']) {
  await emit(name, await read('pwa/' + name));
}
for (const name of ['display.html', 'display.css', 'display.js']) await emit(name, await read('display/' + name));
const worker = (await read('pwa/sw.js')).toString();
const version = digest.update(worker).digest('hex').slice(0, 20);
await writeFile(new URL('sw.js', output), worker.replace('__VERSION__', version)
  .replace('__SHELL__', JSON.stringify(['./', ...paths])));
console.log('Built Stark Vision in dist/pwa · ' + version);
