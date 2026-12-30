# Security and privacy

Stark Vision is a personal gateway for a trusted computer. Local processes on that computer can operate the desktop controls. Do not run it on a shared server, in a public notebook, behind an open proxy or on an internet-facing host. No API key, account login or device credential belongs in this repository.

## Use it privately

- Keep the default loopback listener unless a physical device needs access. Prefer TLS with a certificate trusted by the phone. Restrict access with a firewall. Temporary LAN mode exposes unencrypted messages and tokens to the network.
- The device token is shared across paired devices. Anyone with it can spend the active provider's credits. If a device is lost, revoke the token and re-pair trusted devices. Restarting also invalidates the token.
- Protect `.env` and `ios/Local.xcconfig`. Rotate exposed provider keys in the provider console. Forgetting a key in the UI only clears the in-memory copy. Remove the environment entry before restarting.
- Signing in with ChatGPT stores registration metadata under `~/.stark-vision`. Disconnect before leaving the machine. You can also manage connected access in ChatGPT settings.
- A local endpoint can still proxy to a cloud model. For offline inference, verify that the model is downloaded and hosted locally. Use typed input if browser dictation would expose audio.
- Treat text in images and model output as untrusted. Do not use answers for emergency decisions, navigation or hazardous tasks.

## Reporting an issue

Please use GitHub’s private vulnerability reporting option when available. Otherwise, open an issue requesting a private contact channel without posting sensitive details. Include a minimal reproduction with dummy data only.
