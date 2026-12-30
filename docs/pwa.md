# Install Stark Vision on your phone

Open [Stark Vision](https://joencrypts.github.io/stark-vision/) in a current browser. No download, account with Stark Vision or desktop process is required. The installed app uses the same URL.

- **iPhone** — In Safari, tap Share, choose Add to Home Screen, leave Open as Web App enabled if shown and tap Add.
- **Android** — In Chrome, open the menu and choose Install app or Add to Home screen. If offered, you can also tap **Install & glasses → Install Stark Vision** in the app.
- **Desktop** — Use the app in a tab or choose the browser's install option. Select a connected webcam from the camera menu.

## Ask about a photo

1. Tap [Connect a model](https://joencrypts.github.io/stark-vision/#settings). Choose a provider and verify its hostname. Enter a vision model ID and your own API key. Check your API balance and use a restricted key. Save with **Use this connection**. Saving does not test the key or send a request.
2. Tap **Use camera** and allow access, or choose **Open image** for a JPEG, PNG or WebP up to 20 MiB. For Meta glasses, import the photo into your phone library using Meta AI first. Direct glasses preview needs the [iPhone or Android app](../README.md#native-apps).
3. Review the view and tap **Freeze frame** for a still. Ask a question and tap the arrow, or tap a shortcut to send immediately. Each send shares one frame while the preview or image is visible. Close the source with **×** for a text-only follow-up. There is no continuous upload.
4. Use **New conversation** to clear the chat. Reload to clear all provider keys, photos and messages. To remove an individual key, select its provider in Settings and choose **Clear this key on save → Use this connection**.

## What stays on this device

The app holds keys and recent text in tab memory. Its service worker caches a fixed list of static files. It never saves API calls, replies, photos or keys. Reloading, leaving the page or the operating system discarding the tab can end a session. The app can reopen offline after a successful online visit. It never queues a question to send later.

The selected provider receives your key, the current prompt, up to six recent text turns and any attached image via HTTPS. GitHub Pages serves the app files. It does not relay model requests. Your provider may store inputs or outputs. Browser dictation may send audio to a separate speech service. Review [security guidance](../SECURITY.md) before entering credentials.

## If a request fails

- **Camera blocked** — Use the HTTPS app address, allow site camera access and close other camera apps. Try **Open image** if your browser lacks camera support.
- **Browser cannot reach the provider** — A service can allow direct native requests while disallowing web requests from a different origin. Check connectivity and try the native app. GLM and Grok endpoints in particular may block browsers. For custom APIs, use a trusted HTTPS endpoint that allows this app's origin, POST, Content-Type and Authorization. Avoid public CORS proxies.
- **Key or model rejected** — Check API billing, region, the exact [model ID](providers.md#hosted-apis) and image support. Consumer plan sign-in is separate and available through the [optional desktop gateway](chatgpt.md).

## Build a copy

With Node.js 22.13 or newer, run `npm run build:pwa` in the project root. Host only `dist/pwa/` at an HTTPS directory ending in a slash. Serve JavaScript modules including .mjs as JavaScript. Keep the service worker at the app's own directory scope. Do not publish a key, .env file or the gateway.

Run `npm run test:pwa -- --webkit` after installing the [test dependencies](../CONTRIBUTING.md#run-the-checks). The test builds the static site, mounts it in a subdirectory and uses a synthetic camera and intercepted requests. The WebKit check shuts down the static server and reopens the app from both launcher shortcuts. The [deployment workflow](../.github/workflows/pages.yml) publishes only the tested static output from the main branch.
