# Stark Vision

Ask questions about a camera frame, read a sign aloud or translate a menu. Stark Vision works with a webcam, a saved image, an iPhone or compatible Ray-Ban Meta glasses. Pick a local vision model, connect an eligible ChatGPT account or bring a provider API key.

[![Checks](https://github.com/joencrypts/stark-vision/actions/workflows/checks.yml/badge.svg)](https://github.com/joencrypts/stark-vision/actions/workflows/checks.yml) · [iPhone and glasses](ios/README.md) · [Models and keys](docs/providers.md) · [Device API](docs/device-api.md)

![Stark Vision desktop view with camera and image controls, a conversation pane and the local Ollama model selected](docs/desktop.png)

## Start on your computer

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

## Try a frame

1. Choose **Open image** for a JPEG, PNG or WebP. **Use camera** starts a preview. If multiple cameras are available, choose the input and optionally freeze the frame.
2. Select **Read the text**, **Describe this scene** or **Translate to English** to send a request. You can also ask a question in your own words.
3. Close the image or camera for a text-only follow-up. The browser attaches one frame to each message while a view is open. The speaker button reads new answers aloud. Dictation is optional and depends on browser support.

The browser works with cameras the operating system exposes as video inputs. The native iPhone app uses Meta’s SDK for supported glasses. Other wearable apps can send one JPEG through the [device API](docs/device-api.md).

## Connect an iPhone or glasses

Build the [iOS 17.2+ app](ios/README.md) with Xcode. A phone-only build needs no Meta developer credentials. The glasses integration requires a compatible device, Meta AI, an authorized Meta app and device provisioning.

The default gateway accepts only local connections. For a phone, use a certificate trusted by the device and matching the gateway address.

```sh
npm start -- --cert fullchain.pem --key private-key.pem
```

The device endpoint uses port 8788. The desktop stays on port 8787. For temporary testing on a private, trusted network, `npm start -- --lan` exposes the device API on port 8787 over **unencrypted HTTP**. Anyone monitoring that network could read the pairing token, messages and images. Never forward these ports to the internet.

On the computer, open **Pair device** to reveal the address and token. Enter both in the iPhone app. Keep the computer awake with the gateway running. The app attaches a frame only when you tap **Use frame**, then waits for Send.

## Data and control

- Preview is local. Your selected provider receives your prompt, the current attachment and recent text context. Check where a custom server or model routes requests. Browser dictation may send audio to the browser’s speech service.
- API keys entered in Settings live in gateway memory. To set defaults across restarts, copy [`.env.example`](.env.example) to `.env` and restrict file access. Existing environment variables take precedence. Keys stay on the gateway host.
- The gateway retains up to six text turns per conversation in memory. Threads expire after 30 minutes of inactivity. Past images are never replayed. A provider may retain the data it receives under its own policies.
- Use only a trusted personal computer. Local processes on that computer can access the desktop controls. Pairing grants use of the active model, which can incur charges. Revoke access from **Pair device** or restart the gateway.
- Ask permission before photographing others. Verify important details independently. Model output may be inaccurate and should never guide safety-critical decisions.

## Development

See [architecture](ARCHITECTURE.md), [contribution and test instructions](CONTRIBUTING.md) and [security guidance](SECURITY.md). The web client and gateway run without Xcode. The iPhone app requires a separate build.

## Origin and license

Stark Vision is an independent open-source adaptation of [VisionClaude by MR Dula Solutions](https://github.com/mrdulasolutions/visionclaude/tree/a6e9cc37f46b912cee987d068edf13625e1b5998). It replaces the Claude Code channel and desktop tool execution with a provider-neutral gateway, a browser client and a redesigned native app. The original copyright and permission notice are preserved in the [MIT license](LICENSE). Third-party SDKs and services have their own terms.
