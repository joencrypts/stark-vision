# Architecture

```text
Browser camera or file ── loopback ──┐
                                      ├── Gateway ── One selected vision provider
iPhone or Meta DAT ── device token ──┘                    │
                                               Local or hosted inference
```

## Capture

[The web client](web/app.js) requests camera permission on demand. A canvas re-encodes each attachment as a JPEG up to 1,600 pixels on its longest side. Hiding the page stops the camera. Speech recognition creates editable text, and spoken playback is optional.

[The native client](ios/StarkVision) uses AVFoundation for the iPhone camera or Meta Wearables DAT for supported glasses. It keeps a preview locally, freezes one user-selected frame and sends it through an ephemeral URLSession. The pairing secret is held in the iOS Keychain. Speech recognition requires on-device support.

## Gateway

[Startup](src/start.mjs) binds the desktop to IPv4 loopback by default. The optional TLS listener serves only the device API. [HTTP routing](src/server.mjs) checks the loopback peer, exact Host, browser origin and a custom header for desktop controls. Native clients present a separate bearer token. Configuration never arrives through a device message.

[Settings](src/config.mjs) keep one active provider and a connection profile per preset in memory. Provider changes invalidate the previous revision. The desktop receives boolean key-presence indicators. A key is discarded when changing the destination of a custom profile unless explicitly replaced.

[Chat](src/chat.mjs) limits body sizes and concurrency, keeps a bounded text history and cancels work when a client disconnects. The gateway never persists frames or executes tools from a model response. It returns plain text. The web client renders answers as text nodes.

## Inference

[API adapters](src/providers.mjs) convert the same input into Chat Completions, Anthropic Messages or xAI Responses payloads. Hosted endpoints are pinned by preset. Custom endpoints support HTTPS and loopback HTTP. Server responses are size-limited, and failures are mapped to messages without echoing request contents.

[ChatGPT plan access](src/chatgpt.mjs) uses OpenID discovery, authorization code with PKCE, verified identity tokens and scoped Responses API access. Sign-in requires local browser interaction. Only registration identifiers and account hashes persist under the user’s home directory. Tokens are held in memory. See [account lifecycle](docs/chatgpt.md).
