# Security and privacy

## Standalone apps

- A glasses preview stays on the device. **Capture frame** attaches one still for review. **Capture and send** sends it immediately with your prompt to the selected service. Neither app opens the phone camera on its own if the glasses disconnect. Check the audio output before playing a private answer aloud.
- The personal iPhone build uses Bluetooth Classic for development. The Release build uses the glasses’ Wi-Fi connection and requires a provisioned app. Meta developer verification happens in Meta’s own service. Stark Vision never needs your identity documents or Apple password.

- Use a separate, revocable provider key with minimum privileges and a spending limit where available. Never embed a shared key in code, APKs, application bundles or static files. An API key allows spending on its owner's account. Removing a local connection does not revoke a key at its provider.
- The web app holds keys in tab memory until reload or page exit. Browser extensions, compromised site code or another user of the unlocked device could access a key. Only enter credentials in a trusted build on a private device. Check the URL and provider's guidance first. For high-value credentials, use a backend you control with separate limited access for each device.
- The iPhone app uses a device-only Keychain record available while unlocked. Android encrypts profiles using a key in Android Keystore. Neither protects against a compromised runtime. Install only builds from trusted sources. Debug builds are intended for testing with disposable keys.
- Named providers have fixed destinations. Only enter a custom URL you trust with your credential, images and text. A direct connection sends requests to that provider. The provider may retain the data. A speech service, system camera app or the Meta integration may process data under its own terms.
- Keep Meta settings in ignored files such as `ios/Local.xcconfig` and `android/local.properties`. App identifiers and client tokens included in distributed binaries are readable. Never substitute app secrets or model keys for them.

## Optional desktop gateway

Local processes on the gateway computer can operate the desktop controls. Do not run the gateway on a shared server, in a public notebook, behind an open proxy or on an internet-facing host.

- Keep the default loopback listener unless a physical device needs access. Prefer TLS with a certificate trusted by the phone. Restrict access with a firewall. Temporary LAN mode exposes unencrypted messages and tokens to the network.
- The device token is shared across paired devices. Anyone with it can spend the active provider's credits. If a device is lost, revoke the token and re-pair trusted devices. Restarting also invalidates the token.
- Protect `.env` and `ios/Local.xcconfig`. Rotate exposed provider keys in the provider console. Forgetting a key in the desktop UI only clears the in-memory copy. Remove the environment entry before restarting.
- Signing in with ChatGPT stores registration metadata under `~/.stark-vision`. Disconnect before leaving the machine. You can also manage connected access in ChatGPT settings.
- A local endpoint can still proxy to a cloud model. For offline inference, verify that the model is downloaded and hosted locally. Use typed input if browser dictation would expose audio.
- Treat text in images and model output as untrusted. Do not use answers for emergency decisions, navigation or hazardous tasks.

## Reporting an issue

Please use GitHub’s private vulnerability reporting option when available. Otherwise, open an issue requesting a private contact channel without posting sensitive details. Include a minimal reproduction with dummy data only.
