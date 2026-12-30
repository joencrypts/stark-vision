# Stark Vision

Read a sign, translate a menu or ask a follow-up about a photo. Use your own AI provider on iPhone, Android or the web. **You can send questions straight from your phone without running a computer or a Stark Vision server.**

[**Open Stark Vision**](https://joencrypts.github.io/stark-vision/) · [Install the web app](docs/pwa.md) · [Android](android/README.md) · [iPhone](ios/README.md) · [Models and keys](docs/providers.md)

<p>
  <img src="docs/android.png" width="246" alt="Android app with Camera, Photos and Glasses options">
  <img src="docs/pwa.png" width="246" alt="Stark Vision on a phone showing the camera, image picker and question shortcuts">
  <img src="docs/setup.png" width="246" alt="Connection settings with a provider selector, vision model and empty key field">
</p>

## Start on your phone

1. Open [the web app](https://joencrypts.github.io/stark-vision/). To install, choose **Share → Add to Home Screen** in Safari on iPhone or **Install app** in Chrome on Android.
2. Tap **Connect a model**. Choose OpenAI, OpenRouter, Claude, Gemini, Grok, GLM or a trusted OpenAI-compatible HTTPS endpoint. Select a model with image input and enter your provider key. Review API charges before sending.
3. Choose **Use camera** or **Open image**. Ask a question and send it, or use a shortcut such as **Read the text**. A shortcut sends immediately when an image and a connection are ready. Each browser message includes one frame while the image or camera is open. Close the view for a text-only follow-up.

The browser keeps keys in this tab's memory. Reloading clears them. The app can reopen offline, but hosted models need internet access. Some providers, particularly GLM and Grok endpoints, may block cross-origin browser requests. Use the native apps for those services.

## Native apps

| Platform | Camera options | Where the key lives | Get started |
| --- | --- | --- | --- |
| Android 12+ | Phone camera, photos and compatible Meta glasses | Encrypted with Android Keystore | [Android setup](android/README.md) · [Debug builds](https://github.com/joencrypts/stark-vision/actions/workflows/android.yml) |
| iOS 17.2+ | iPhone camera and compatible Meta glasses | Device-only iOS Keychain | [Sign and run with Xcode](ios/README.md#build-the-app) · [Simulator builds](https://github.com/joencrypts/stark-vision/actions/workflows/ios.yml) |
| [Installable web app](https://joencrypts.github.io/stark-vision/) | Browser cameras and imported photos, including photos saved from Meta AI | Memory until the tab reloads or closes | [Installation and troubleshooting](docs/pwa.md) |

These native builds are for development. For Android, download **StarkVision-Android-debug** from a successful run while signed into GitHub, extract it, verify the SHA-256 file and open the APK. Each CI build may have a different debug signing key. An iPhone needs a signed device build. The simulator archive cannot be installed on a phone. There is no App Store or Play Store release yet.

### Connect Meta glasses

1. Pair compatible glasses in the Meta AI app, update the firmware and enable Bluetooth. The included development builds require a [verified Meta developer account and Developer Mode](https://developers.meta.com/blog/submissions-open-ai-glasses/). An integration for general users requires Meta review.
2. In [Android](android/META.md), choose **Settings** to add your provider, then tap **Glasses**. In [iOS](ios/README.md#connect-ray-ban-meta-glasses), choose **Direct** for the provider and **Ray-Ban Meta → Connect in Meta AI** for the camera.
3. Approve access in Meta AI, start preview and grant the glasses camera permission. Tap **Capture frame** on Android or **Use frame** on iPhone. Check the image before tapping Send. Preview stays on the phone and glasses. The model receives only the frame you send and the conversation text.

Live access uses [Meta's native SDKs](https://developers.meta.com/wearables/device-access-toolkit/). In the web app, import a photo from Meta AI into your phone library and choose **Open image**. You can use the phone camera and model providers without a Meta account.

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

On the computer, open **Pair device** to reveal the address and token. Enter both under **Desktop** in the iPhone app. Keep the computer awake with the gateway running. The app attaches a frame only when you tap **Use frame**, then waits for Send.

## Data and control

- Cloud inference shares your question, the current attachment and recent text with your chosen service. Check the destination before sending. Browser and Android speech services may process audio separately. See [security and privacy](SECURITY.md).
- Use a separate, restricted API key with a spending limit where available. Never put keys into source files, mobile builds or issue reports. Remove or revoke lost keys at the provider.
- The optional gateway holds keys in memory. For desktop defaults only, copy [`.env.example`](.env.example) to `.env` and restrict file access. Local processes on that computer can access the desktop controls. Revoke paired devices from **Pair device** or restart the gateway.
- Ask permission before photographing others. Verify important details independently. Model output may be inaccurate and should never guide safety-critical decisions.

## Development

See [architecture](ARCHITECTURE.md), [contribution and test instructions](CONTRIBUTING.md) and [security guidance](SECURITY.md).

## Origin and license

Stark Vision is an independent open-source adaptation of [VisionClaude by MR Dula Solutions](https://github.com/mrdulasolutions/visionclaude/tree/a6e9cc37f46b912cee987d068edf13625e1b5998). It replaces the Claude Code channel and desktop tool execution with standalone mobile clients, an installable web app and an optional provider-neutral gateway. The original copyright and permission notice are preserved in the [MIT license](LICENSE). Third-party SDKs and services have their own terms.
