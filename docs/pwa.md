# Use Stark Vision with smart glasses

**For live Meta preview on your phone**, pair your glasses in Meta AI and use the native Stark Vision app for [iPhone](../ios/README.md) or [Android](../android/META.md). Allow camera access in Meta AI. The developer builds require a verified Meta developer account and Developer Mode. No desktop gateway is required.

The [web app](https://joencrypts.github.io/stark-vision/) can work with an imported glasses photo or a camera that the browser exposes. Installing the web app on a phone does not pair it with Meta glasses.

## Choose a source

- **A photo from your glasses** — Save it to your device using Meta AI or your glasses’ companion app. Tap **Import photo** and select a JPEG, PNG or WebP up to 20 MiB.
- **Glasses listed as a browser camera** — Open [Set up glasses](https://joencrypts.github.io/stark-vision/#glasses), select the glasses by name under **Camera source** and tap **Start preview**. Some browsers hide device names until camera permission is granted in site settings. Stark Vision only requests the chosen device. If it disconnects, preview stops. Use **Change camera** to end a live preview and choose another source.
- **Browsing directly on display glasses** — Where camera access is available, choose **Default camera on this device** and tap **Start preview**. An [experimental glasses view](https://joencrypts.github.io/stark-vision/display.html) is also available for testing. [Meta’s on-glasses web camera support](https://developers.meta.com/blog/submissions-open-ai-glasses/) depends on the device, app eligibility, permissions and review.
- **Fallback** — On a phone or computer, selecting **Default camera on this device** and tapping **Start preview** uses the browser’s default camera. Check the preview before sending. The app never tries the default camera when a named camera fails.

## Install the web app

Installation is optional. The installed app uses the same URL.

- **iPhone** — In Safari, tap Share, choose Add to Home Screen, leave Open as Web App enabled if shown and tap Add.
- **Android** — In Chrome, open the menu and choose Install app or Add to Home screen. If offered, you can also tap **Install web app → Install Stark Vision** in the app.
- **Desktop** — Use the app in a tab or choose the browser's install option.

## Experimental view for Meta Ray-Ban Display

Open [the glasses view](https://joencrypts.github.io/stark-vision/display.html) on the display glasses themselves. A browser on another device uses that device’s own camera. For regular Ray-Ban Meta glasses, follow the native instructions above.

For personal testing, [Meta’s camera guidance](https://github.com/meta/meta-wearables-webapp/blob/654a812aee1909945355dc9dd227e553b3598b95/plugins/meta-wearables-webapp/skills/ai-glasses-webapp-device/SKILL.md#camera-and-microphone) specifies software v131 or newer, a verified Wearables developer account linked to the wearer’s Meta account and Developer Mode in Meta AI. Open the HTTPS page directly. A shortcut or QR code alone does not grant camera permission. Production access needs Meta eligibility, configuration and approval. This view has been tested with a synthetic browser camera. Hardware compatibility, permission prompts and input on the glasses still need verification.

1. Use **Up** and **Down** to move focus and **Select** to activate a control. **Left** and **Right** change the provider or task when its button has focus. Use the system **Back** action to leave a screen.
2. Choose **Set up model**, check the provider and model ID, enter a restricted API key privately and choose **Use model**. Avoid speaking keys aloud. The display view has its own in-memory session. **Clear keys** or leaving the page removes credentials. If text entry is unavailable, you can still test camera access without a key.
3. Choose **Start camera** and allow access. The page requests video only. Use **Stop camera** to end preview or **Capture** to stop and review one still. Hiding the page ends capture and discards an unsent frame. If prompted access fails, check app permissions, software and Developer Mode, end other calls and start again manually.
4. Choose **Describe scene**, **Read text**, **Translate to English** or **Ask a question**. Check the destination. **Discard** removes the frame. Only **Send frame** sends a JPEG and prompt to the selected provider. Each request is independent. Use **Down** to read a longer answer and **Done** to return.

## Ask about a photo

1. Tap [Connect a model](https://joencrypts.github.io/stark-vision/#settings). Choose a provider and verify its hostname. Enter a vision model ID and your own API key. Check your API balance and use a restricted key. Save with **Use this connection**. Saving does not test the key or send a request.
2. Select your photo or camera as described above. For a live preview, tap **Freeze frame** to keep one still and turn off the camera. Hiding the page also stops live capture.
3. Check the image, ask a question and tap the arrow, or tap a shortcut to send immediately. Each send shares one frame while the preview or image is visible. Close the source with **×** for a text-only follow-up. There is no continuous upload.
4. Use **New conversation** to clear the chat. Reload to clear all provider keys, photos and messages. To remove an individual key, select its provider in Settings and choose **Clear this key on save → Use this connection**.

## What stays on this device

The app holds keys and recent text in tab memory. Its service worker caches a fixed list of static files. It never saves API calls, replies, photos or keys. Reloading, leaving the page or the operating system discarding the tab can end a session. The app can reopen offline after a successful online visit. It never queues a question to send later.

The selected provider receives your key, the current prompt, up to six recent text turns and any attached image via HTTPS. GitHub Pages serves the app files. It does not relay model requests. Your provider may store inputs or outputs. Browser dictation may send audio to a separate speech service. Review [security guidance](../SECURITY.md) before entering credentials.

## If a request fails

- **Camera blocked** — Use the HTTPS app address, allow site camera access and close other camera apps. Try **Import photo** if your browser lacks camera support.
- **Browser cannot reach the provider** — A service can allow direct native requests while disallowing web requests from a different origin. Check connectivity and try the native app. GLM and Grok endpoints in particular may block browsers. For custom APIs, use a trusted HTTPS endpoint that allows this app's origin, POST, Content-Type and Authorization. Avoid public CORS proxies.
- **Key or model rejected** — Check API billing, region, the exact [model ID](providers.md#hosted-apis) and image support. Consumer plan sign-in is separate and available through the [optional desktop gateway](chatgpt.md).

## Build a copy

With Node.js 22.13 or newer, run `npm run build:pwa` in the project root. Host only `dist/pwa/` at an HTTPS directory ending in a slash. Serve JavaScript modules including .mjs as JavaScript. Keep the service worker at the app's own directory scope. Do not publish a key, .env file or the gateway.

Run `npm run test:pwa -- --webkit` then `node test/display.mjs` after installing the [test dependencies](../CONTRIBUTING.md#run-the-checks). The tests exercise the static site in a subdirectory using a synthetic camera and intercepted requests. The WebKit check shuts down the static server and reopens the app from both launcher shortcuts. The display checks cover a 600 × 600 viewport, directional focus, explicit capture, permission failures, interrupted sessions and provider requests. The [deployment workflow](../.github/workflows/pages.yml) publishes only the tested static output from the main branch.
