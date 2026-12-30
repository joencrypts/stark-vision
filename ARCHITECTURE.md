# Architecture

```text
Ray-Ban Meta → Meta AI registration → native iPhone or Android companion ─┐
Display glasses → supported on-device browser → glasses view             ├─ HTTPS → selected model
Other glasses → exposed browser camera or imported photo → web app       ─┘

Optional desktop path
Browser on desktop ── loopback ────┐
                                   ├─ Gateway ── Local model, ChatGPT or hosted API
Paired iPhone or wearable ── TLS ──┘
```

## Standalone mode

[The iOS client](ios/StarkVision) starts with Meta Wearables DAT. Debug uses Bluetooth Classic for personal development. Release uses the Wi-Fi capabilities in Glasses.entitlements. [CaptureFlow](ios/StarkVision/CaptureFlow.swift) keeps camera permission separate from the preview and invalidates callbacks when the source changes. The user can keep one still for review or capture and send it directly via an ephemeral URLSession. Only an explicit fallback opens the iPhone's AVFoundation camera. [DirectProvider](ios/StarkVision/DirectProvider.swift) validates the endpoint and creates the provider request. A single device-only Keychain record stores either a direct connection or an optional gateway pairing. Speech recognition requires on-device support.

[Android](android/app/src/main/java/app/starkvision) starts a foreground Meta DAT session on request. The system photo picker and camera intent stay behind Phone fallback. Capture ends the glasses preview. The [inference module](android/inference/src/main/kotlin/app/starkvision/Vision.kt) accepts one optional JPEG and up to six text turns. Android Keystore protects the encrypted per-provider profiles.

[The web app](web/app.js) uses a selected browser camera or an imported glasses photo. A separate [glasses view](display/display.html) runs on compatible displays. The web client requests camera permission on demand and converts images to JPEG up to 1,600 pixels on the longest side. Hiding the page stops the camera. [The static build](scripts/build-pwa.mjs) selects standalone mode before initialization. The [in-page controller](pwa/standalone.js) calls the shared settings, chat and API modules directly. It disables gateway-only actions, loopback and same-origin model requests. Browser credentials are omitted. Cross-origin API requests require provider CORS support.

[The service worker](pwa/sw.js) caches only allowlisted static assets under a versioned key scoped to the installation URL. It never intercepts model POSTs or queues work. No API credentials, frames or chat history are written to browser storage. GitHub Pages serves the files. A separate static HTTPS host also works.

Direct requests use HTTPS, refuse redirects and bind saved keys to their provider and API root. The camera preview stays local. A user action sends one optional frame and text. Previous images are excluded from conversation history. Each app has its own credentials and chat state.

## Optional desktop gateway

[Startup](src/start.mjs) binds the desktop to IPv4 loopback by default. The optional TLS listener serves only the device API. [HTTP routing](src/server.mjs) checks the loopback peer, exact Host, browser origin and a custom header for desktop controls. Native clients present a separate bearer token. Configuration never arrives through a device message.

[Settings](src/config.mjs) keep one active provider and a connection profile per preset in memory. Provider changes invalidate the previous revision. The desktop receives boolean key-presence indicators. A key is discarded when changing the destination of a custom profile unless explicitly replaced.

[Chat](src/chat.mjs) limits body sizes and concurrency, keeps a bounded text history and cancels work when a client disconnects. The gateway never persists frames or executes tools from a model response. It returns plain text. The web client renders answers as text nodes.

## Inference

[API adapters](src/providers.mjs) convert the same input into Chat Completions, Anthropic Messages or xAI Responses payloads. Hosted endpoints are pinned by preset. The desktop gateway accepts HTTPS and loopback HTTP for custom endpoints. Server responses are size-limited, and failures are mapped to messages without echoing request contents.

[ChatGPT plan access](src/chatgpt.mjs) uses OpenID discovery, authorization code with PKCE, verified identity tokens and scoped Responses API access. Sign-in requires the desktop gateway and local browser interaction. Only registration identifiers and account hashes persist under the user’s home directory. Tokens are held in memory. See [account lifecycle](docs/chatgpt.md).
