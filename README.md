# Stark Vision

Ask a vision model about what you see through your smart glasses. Read a sign, translate a menu or describe a scene. **The camera is on your glasses.** Your iPhone or Android companion handles permissions, shows the preview and sends one still to your chosen model. You can listen to the answer on your glasses. No computer needs to stay running.

**Development preview · Physical glasses testing pending.** Pairing, live capture and audio routing still need verification on a real Ray-Ban Meta and iPhone or Android phone. The iOS download runs in Simulator only.

[**Set up Ray-Ban Meta on iPhone**](ios/README.md#first-use-with-ray-ban-meta) · [**Connect Meta glasses on Android**](android/META.md) · [Models and keys](docs/providers.md) · [Report a glasses test](https://github.com/joencrypts/stark-vision/issues/new?template=glasses-compatibility.yml)

## Connect Meta glasses

1. **Pair in Meta AI.** Update the app and glasses, enable Bluetooth and put on your glasses. Development builds require a [verified Meta developer account](https://developers.meta.com/blog/submissions-open-ai-glasses/). In the Meta AI app, open **Settings → App Info**, tap the app version number five times and choose **Enable**. [Check verification](https://wearables.developer.meta.com/docs/develop/verification) if the option is missing.
2. **Install the native companion.** On [iPhone](ios/README.md#build-the-app), use the Debug build with your Apple Personal Team. It uses Bluetooth Classic for personal testing. On [Android](android/README.md), install the debug APK. See [builds and requirements](#native-apps) below.
3. **Approve Stark Vision.** Choose **Connect in Meta AI** on iPhone or **Connect glasses** on Android. Return after registration. Start the glasses preview and approve glasses camera access when asked. Preview works before you enter a model key.
4. **Choose a model.** On iPhone, use **Choose provider → Direct**. On Android, open **Settings**. Select OpenAI, OpenRouter, Claude, Gemini, Grok, GLM or your own OpenAI-compatible HTTPS endpoint. Enter your vision model and its API key on the device.
5. **Look at something and ask.** Choose **Read**, **Describe**, **Translate** or **Ask**. Capture a frame, check it, then send. The separate **Capture and send** action sends one frame immediately. Both stop the preview. To listen on the glasses, choose them as your Bluetooth audio output and enable spoken replies.

Try covering the phone lens and looking at a printed word through the glasses. The preview should still show the word. If you lose the glasses connection, the preview stops. Use **Use iPhone camera instead** or **Phone fallback** only if you want to switch.

## Native apps

The [glasses-first preview](https://github.com/joencrypts/stark-vision/releases/tag/v0.1.0-glasses-preview.1) has public downloads. Choose the build for your device.

| Platform | Install | Local key storage |
| --- | --- | --- |
| iPhone · iOS 17.2+ | [Build and sign with Xcode](ios/README.md#build-the-app) for live glasses access. Debug uses Bluetooth Classic and Release uses Wi-Fi. | Device-only iOS Keychain |
| Android 12+ | [Download the debug APK](https://github.com/joencrypts/stark-vision/releases/download/v0.1.0-glasses-preview.1/StarkVision-debug.apk) · [Verify and install](android/README.md#start-with-your-glasses) · [Build from source](android/README.md#build-and-test) | Android Keystore protects the encrypted profile |
| Xcode Simulator | [Download the simulator ZIP](https://github.com/joencrypts/stark-vision/releases/download/v0.1.0-glasses-preview.1/StarkVision-simulator.zip) for UI testing only. It cannot run on an iPhone or pair with glasses. | Simulator only |

Before installing or extracting a download, compare its SHA-256 digest with the row for that filename in [SHA256SUMS.txt](https://github.com/joencrypts/stark-vision/releases/download/v0.1.0-glasses-preview.1/SHA256SUMS.txt). The [Android instructions](android/README.md#verify-the-download) include commands for checking one file.

[Meta's SDK](https://developers.meta.com/wearables/device-access-toolkit/) handles compatible models, registration and permissions. [Personal Bluetooth testing](https://github.com/meta/meta-wearables-dat-ios/issues/276) has lower bandwidth than the Wi-Fi build. This project has no store listing or public Meta approval. The phone must run the companion for a live preview on standard Ray-Ban Meta glasses. It does not replace the built-in wake word.

## Other glasses and the web app

To self-host, extract the [web ZIP](https://github.com/joencrypts/stark-vision/releases/download/v0.1.0-glasses-preview.1/StarkVision-web.zip) and serve its contents over HTTPS. Keep `index.html` at the root of the extracted site.

The [web app](https://joencrypts.github.io/stark-vision/) supports imported glasses photos and cameras the browser exposes by name. Open **Set up glasses** to pick an available camera. For a photo saved from your glasses' companion app, choose **Import photo**. A phone browser cannot pair with Ray-Ban Meta through the native SDK. Other glasses with proprietary camera protocols need a compatible integration.

<p>
  <img src="docs/pwa.png" width="246" alt="Web app for importing a glasses photo and asking a vision model">
  <img src="docs/setup.png" width="246" alt="Set up glasses with native app links and an explicit browser camera picker">
</p>

For eligible display glasses with a browser, try the [experimental glasses view](https://joencrypts.github.io/stark-vision/display.html) on the glasses themselves. Its camera control always refers to the device running the page. [Setup and compatibility](docs/pwa.md) covers Developer Mode and browser restrictions.

The web app keeps keys in this tab's memory. Reloading clears them. Hosted models need internet access. Some providers may block browser requests. Use the native apps for those services.

## Optional desktop gateway

Use this for a local model, eligible ChatGPT plan sign-in, a desktop webcam or a [custom wearable client](docs/device-api.md). Direct mobile and web connections use provider APIs independently.

![Desktop view showing the local Ollama model selected](docs/desktop.png)

Install [Node.js](https://nodejs.org/) 22.13 or later. Node 24 is a good starting point.

```sh
git clone https://github.com/joencrypts/stark-vision.git
cd stark-vision
npm ci --omit=dev --ignore-scripts
npm start
```

Open [127.0.0.1:8787](http://127.0.0.1:8787) on that computer. Choose **Settings** to select a connection. The gateway starts with an Ollama preset. It does not install or download a model.

| Connection | Setup |
| --- | --- |
| Local inference | Start [Ollama](https://ollama.com/) and run `ollama pull qwen3.5:4b-q4_K_M`, or start the LM Studio server and enter the ID of a loaded vision model. |
| ChatGPT plan | Select **ChatGPT plan → Continue with ChatGPT**. Review the requested permissions. Eligible plans and credits can be used after consent. [Sign-in and limits](docs/chatgpt.md) |
| Provider API key | Choose OpenAI, Claude, OpenRouter, Z.AI GLM, Zhipu GLM, xAI Grok or Gemini. Enter the key for that service and a vision-capable model ID. [Provider setup](docs/providers.md) |
| Custom server | Choose **OpenAI-compatible**. Enter the API root, model ID and optional key. The server must accept Chat Completions with JPEG data URLs. |

A consumer subscription does not automatically include API access. Check the provider's [available models and billing](docs/providers.md) before sending a frame. [OpenAI bills API use separately from ChatGPT](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform).

### Pair a client to the optional gateway

The default gateway accepts only local connections. For a phone, use a certificate trusted by the device and matching the gateway address.

```sh
npm start -- --cert fullchain.pem --key private-key.pem
```

The device endpoint uses port 8788. The desktop stays on port 8787. For temporary testing on a private, trusted network, `npm start -- --lan` exposes the device API on port 8787 over **unencrypted HTTP**. Anyone monitoring that network could read the pairing token, messages and images. Never forward these ports to the internet.

On the computer, open **Pair device** to reveal the address and token. Enter both under **Desktop** in the iPhone app. Keep the computer awake with the gateway running. Tap **Capture frame** to review before sending or **Capture and send** to send immediately.

## Data and control

- Cloud inference shares your question, the current attachment and recent text with your chosen service. Check the destination before sending. Browser and Android speech services may process audio separately. See [security and privacy](SECURITY.md).
- Use a separate, restricted API key with a spending limit where available. Never put keys into source files, mobile builds or issue reports. Remove or revoke lost keys at the provider.
- The optional gateway holds keys in memory. For desktop defaults only, copy [`.env.example`](.env.example) to `.env` and restrict file access. Local processes on that computer can access the desktop controls. Revoke paired devices from **Pair device** or restart the gateway.
- Ask permission before photographing others. Verify important details independently. Model output may be inaccurate and should never guide safety-critical decisions.

## Development

See [architecture](ARCHITECTURE.md), [contribution and test instructions](CONTRIBUTING.md) and [security guidance](SECURITY.md).

## Origin and license

Stark Vision is an independent open-source adaptation of [VisionClaude by MR Dula Solutions](https://github.com/mrdulasolutions/visionclaude/tree/a6e9cc37f46b912cee987d068edf13625e1b5998). It replaces the Claude Code channel and desktop tool execution with standalone mobile clients, an installable web app and an optional provider-neutral gateway. The original copyright and permission notice are preserved in the [MIT license](LICENSE). Third-party SDKs and services have their own terms.
