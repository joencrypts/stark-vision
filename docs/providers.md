# Providers for Stark Vision

Choose a provider in [iPhone Direct mode](../ios/README.md), [Android Settings](../android/README.md) or the [web app](pwa.md). Each can make its own HTTPS requests over Wi-Fi or cellular. The optional desktop gateway adds local inference and ChatGPT plan sign-in. A cloud provider receives the current JPEG, the prompt and recent text turns. A custom proxy receives the same data and any key you configure for it. Check the service's data handling and usage charges before sending a frame.

## Where to add your key

| App | Action | Persistence |
| --- | --- | --- |
| iOS | Choose provider → Direct | One connection in device-only Keychain |
| Android | Settings → Provider | One encrypted connection per provider using Android Keystore |
| Web app | Connect a model | Tab memory, cleared on reload |
| Optional desktop | Settings | Process memory, with optional local environment defaults |

Verify the displayed destination and choose a restricted key with limited spend. The app does not supply a shared key. Billing and model support depend on your API account. A custom endpoint can be used without a token if that service allows anonymous access.

## Local models

In **Settings**, select Ollama or LM Studio and choose **Find local models**. The gateway requests the server’s model list on loopback without generating an answer or loading a photo. Select a model to fill its exact ID, then save. Some servers also list models that accept only text. Check the model card for image support and whether inference is local or proxied. You can always type a model ID manually.

| Provider ID | Default model | API root on the gateway computer |
| --- | --- | --- |
| `ollama` | [`qwen3.5:4b-q4_K_M`](https://ollama.com/library/qwen3.5:4b-q4_K_M) | `http://127.0.0.1:11434/v1` |
| `lmstudio` | [`google/gemma-3-4b`](https://lmstudio.ai/models/google/gemma-3-4b) | `http://127.0.0.1:1234/v1` |

For **Ollama**, run `ollama pull qwen3.5:4b-q4_K_M` once. Start the Ollama app or run `ollama serve` if it is not already running. The adapter uses Ollama's OpenAI-compatible API and requests thinking off for Qwen 3.5 to reduce delays. [Ollama compatibility guide](https://docs.ollama.com/api/openai-compatibility)

For **LM Studio**, download a vision model, load it and start the local server in the Developer tab. Copy its model identifier into Stark Vision if it differs from the default. Use your server's token if authentication is enabled. [LM Studio server setup](https://lmstudio.ai/docs/developer/core/server) · [Chat Completions](https://lmstudio.ai/docs/developer/openai-compat/chat-completions)

The local presets accept `127.0.0.1`, `localhost` and `[::1]`. To use these computer-hosted models on an iPhone, pair it using [Desktop mode](../ios/README.md#optional-desktop-gateway). The standalone apps do not start a local model runtime.

## Hosted APIs

Each entry below requires a provider-issued API key. Model availability depends on the account and region. To change the model, enter an image-capable model ID from that provider's catalog. The OpenAI API key option uses API billing. Stark Vision handles ChatGPT sign-in separately. [OpenAI billing guide](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)

| Provider ID | Default model | Fixed API root | API guide |
| --- | --- | --- | --- |
| `openai` | [`gpt-5.4-mini`](https://developers.openai.com/api/docs/models/gpt-5.4-mini) | `https://api.openai.com/v1` | [Vision](https://developers.openai.com/api/docs/guides/images-vision) · [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create) |
| `anthropic` | [`claude-sonnet-5-6`](https://platform.claude.com/docs/en/models/overview) | `https://api.anthropic.com/v1` | [Claude vision](https://platform.claude.com/docs/en/build-with-claude/vision) · [API versions](https://platform.claude.com/docs/en/api/versioning) |
| `openrouter` | [`openai/gpt-5.4-mini`](https://openrouter.ai/openai/gpt-5.4-mini) | `https://openrouter.ai/api/v1` | [Image input](https://openrouter.ai/docs/guides/overview/multimodal/image-understanding) · [Chat Completions](https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion) |
| `zai` | [`glm-4.6v`](https://docs.z.ai/guides/vlm/glm-4.6v) | `https://api.z.ai/api/paas/v4` | [Z.AI international](https://docs.z.ai/guides/vlm/glm-4.6v) |
| `zhipu` | [`glm-4.6v`](https://docs.bigmodel.cn/cn/guide/models/vlm/glm-4.6v) | `https://open.bigmodel.cn/api/paas/v4` | [Zhipu China](https://docs.bigmodel.cn/cn/api/introduction) |
| `xai` | [`grok-4.7`](https://docs.grok.com/developers/model-capabilities/images/understanding) | `https://api.grok.com/v1` | [Grok Responses API](https://docs.grok.com/developers/model-capabilities/text/generate-text) |
| `gemini` | [`gemini-helium`](https://aistudio.google.com/docs/models/gemini-helium) | `https://generativelanguage.googleapis.com/v1beta/openai` | [Google OpenAI compatibility](https://aistudio.google.com/docs/openai) |

Choose the GLM preset matching the account that issued your key. The international and Chinese services have separate configurations. OpenRouter model IDs include the upstream provider prefix. Grok uses `/responses` with `store: false`. Claude uses `/messages` and the `2026-10-21` API version. The other presets use `/chat/completions`.

## Custom servers

Select `custom`, supply the model ID and enter the API root, for example `https://vision.example.com/v1`. Stark Vision adds `/chat/completions`. The server must accept OpenAI-style `image_url` blocks containing JPEG data URLs and return a nonstreaming assistant message. A supplied key goes in the Bearer authorization header.

Use HTTPS for remote endpoints. Only the optional desktop gateway allows loopback HTTP. Standalone apps require HTTPS. URLs containing credentials, query parameters or fragments are rejected. Redirects fail without forwarding your key or frame.

## Troubleshooting

- **Works in a native app but fails in a browser.** The API must allow cross-origin requests from the web app. GLM and Grok endpoints can block these requests. Use the native app if your provider restricts browser access. Never share credentials with an untrusted proxy.
- **A text prompt works but a photo fails.** Verify image input support for the exact model and endpoint. Try one smaller JPEG.
- **The service rejects a key.** Check the selected region, model access and API balance. Never include a key in the URL or in a bug report.
- **A local model times out.** Load it first or switch to a smaller vision model. The adapter allows 90 seconds per request and up to 1 MiB of response data. It does not retry automatically.

Run `node --test test/providers.test.mjs` to check the adapters with simulated responses. These tests require no network access or credentials and cannot establish live model availability.
