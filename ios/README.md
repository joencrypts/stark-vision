# Stark Vision for iPhone

**Development preview.** Testing with a physical iPhone and Ray-Ban Meta glasses is pending. The simulator archive cannot connect to your glasses. Build and sign the app for your device to try the live camera.

Stark Vision uses your **Meta glasses** as its default camera. The iPhone handles Meta AI registration, shows a preview, runs dictation and sends a single selected frame to your vision model. The iPhone camera stays off unless you explicitly choose it. No computer needs to stay running after you install the native companion.

## First use with Ray-Ban Meta

1. Pair the glasses in Meta AI on the iPhone. Update the glasses and turn on Bluetooth. For this development build, verify your account in the [Wearables Developer Center](https://wearables.developer.meta.com/) and enable **Developer Mode** for your glasses in Meta AI. In Meta AI, go to **Settings → App Info** and tap the **App version number five times**. Choose **Enable**. [Meta's iOS team clarifies the hidden switch](https://github.com/meta/meta-wearables-dat-ios/discussions/279). If the switch is missing, update Meta AI and check [verification](https://wearables.developer.meta.com/docs/develop/verification) with the account linked to the glasses. The iPhone's own Developer Mode is a separate setting for running a development build.
2. [Install a signed iPhone build](#build-the-app). Open Stark Vision and tap **Connect in Meta AI**. Approve the connection and return. Registration needs internet access. **Searching** means the app is registered but hasn't found an eligible device. Put on the glasses, confirm the connection in Meta AI and tap **Check connection**.
3. Tap **Choose provider → Direct → OpenAI**. The default vision model is `gpt-5.4-mini`. Enter your own OpenAI API key in the app and tap **Save provider**. A ChatGPT subscription does not include this API key. You can also try the glasses preview before adding a key.
4. Tap **Start glasses preview**. If prompted, tap **Allow in Meta AI**, approve camera access, return and tap **Start glasses preview** again. The personal development build streams over Bluetooth Classic. A Release build needs Local Network permission and a connection to the glasses’ Wi-Fi network. If an iOS system prompt interrupts the preview, start it again.
5. Aim the glasses at a non-sensitive object. Choose **Read**, **Describe**, **Translate** or **Ask**. Type your question or **Hold to talk**, then check the text. Tap **Capture frame** to review one image before sending with the arrow. **Capture and send** immediately shares one frame and the current question with the selected provider. With no question it uses the selected mode’s default prompt.
6. For spoken answers, select the glasses as the audio output in iOS Control Center, then turn on **Read replies aloud** in the sliders menu. Check the audio output above the microphone button. iOS controls audio routing. The app prefers a matching Bluetooth hands-free microphone when available and shows the active input during dictation. Automatic speech in glasses mode requires a Bluetooth output. The speaker icon plays on the current system output.

If your glasses are unavailable, tap **Use iPhone camera instead → Start iPhone preview** to use the rear camera. Switch back with **Back to Meta glasses**. A timeout, denied permission or disconnection never switches cameras.

## Try the interface in Simulator

Download [StarkVision-simulator.zip](https://github.com/joencrypts/stark-vision/releases/download/v0.1.0-glasses-preview.1/StarkVision-simulator.zip) and [SHA256SUMS.txt](https://github.com/joencrypts/stark-vision/releases/download/v0.1.0-glasses-preview.1/SHA256SUMS.txt) from the [same preview](https://github.com/joencrypts/stark-vision/releases/tag/v0.1.0-glasses-preview.1). On your Mac, run `shasum -a 256 StarkVision-simulator.zip` in the download folder. Compare the digest with the simulator ZIP entry and stop if they differ.

Extract the ZIP and drag `StarkVision.app` onto a running iPhone Simulator. For a live glasses preview, [build for a physical iPhone](#build-the-app).

## Use the glasses with iOS Voice Control

After registration and the first camera approval, you can use [Apple Voice Control](https://support.apple.com/guide/iphone/use-voice-control-iph2c21a3c88/ios) to activate controls while the app stays open on an unlocked phone. In English, try “Tap Start glasses preview” followed by “Tap Capture frame”. To send the reviewed image, say “Tap Send selected photo”. “Tap Capture and send” sends a live frame immediately. Say “Show names” for the controls available on your screen. Voice Control is optional and separate from the built-in Meta assistant. Stark Vision does not listen for a wake word.

## Add a provider on your phone

1. Open **Choose provider** or the sliders in the header. Leave **Direct** selected.
2. Select OpenAI, OpenRouter, Anthropic Claude, Google Gemini, Z.AI GLM, Zhipu GLM (China) or xAI Grok. Keep the suggested model or enter a vision-capable model ID available to your account. Paste the API key issued by that provider. API access and billing are separate from consumer subscriptions.
3. Tap **Save provider**. Saving is local. Tap Send to make the first request. Check the provider and model in the header before attaching anything personal.

For **OpenAI-compatible**, supply an HTTPS API base such as `https://your-service.example/v1`, a model ID and a key if required. The app appends `/chat/completions`. Confirm that you trust the displayed endpoint with your key and content. Changing the endpoint or provider clears the key field. An existing key can be kept for a model edit only on the exact same provider and base URL.

The active connection and credential are saved together in this device’s Keychain and are accessible only while unlocked. Switching provider, model or account clears the chat. Direct mode sends up to six prior text turns for context and only the image attached to the current message. The client blocks redirects and uses ephemeral sessions. **Forget this connection** removes the saved credential and local chat. Revoke a key at its provider if you need to invalidate it.

## Build the app

1. Use a Mac with full Xcode, preferably Xcode 27 with Swift 6.4, and an iPhone running iOS 17.2 or newer. Open `ios/StarkVision.xcodeproj` and select the shared **StarkVision** scheme. Allow Swift Package Manager to resolve [Meta Wearables DAT 1.2.0](https://github.com/meta/meta-wearables-dat-ios/tree/1.2.0).
2. In `ios/`, copy `Local.xcconfig.example` to `Local.xcconfig`. Enter your Apple development team and a unique bundle identifier. The ignored file is included by `Settings.xcconfig` in Debug and Release. Keep the callback scheme and leave the Meta app ID and client token empty for a Debug build using Meta AI Developer Mode. Never enter provider API keys in build settings.
3. For personal development, select **Debug** and choose your **Personal Team** in Signing & Capabilities. The default Debug target uses Bluetooth Classic and does not request paid Wi-Fi capabilities. If upgrading an earlier checkout, remove any old `CODE_SIGN_ENTITLEMENTS` override from `Local.xcconfig`.
4. Choose your iPhone as the destination and run from Xcode. The simulator can check the settings and text chat. Checking live camera, dictation and glasses requires a physical phone.

For first-time provisioning, add your Apple Account in **Xcode → Settings → Apple Accounts**, connect your unlocked iPhone by USB, trust the Mac and select it as the run destination. If prompted on your iPhone, go to **Settings → Privacy & Security → Developer Mode** and follow Apple's restart and confirmation steps. After provisioning, the commands below run from the repository root. They never install a simulator build or register a device with Apple. If several phones are paired, add `--device` and your phone's UDID.

```sh
python3 scripts/iphone.py
python3 scripts/iphone.py --install
```

The first command checks Xcode, the connected iPhone and signing configuration. The second builds, verifies the signature and Bluetooth configuration, then installs and launches the app. Use `--confirm-install` instead of `--install` to confirm before building for the selected phone. A successful launch still needs the Meta AI steps above.

The project is checked in. After changing the source layout or build settings, update `project.yml` and run `xcodegen generate` from this folder. The checked-in project was generated with XcodeGen 2.49.1. Run `swift Tools/Icon.swift` to regenerate the app icon.

### Camera transport and signing

- **Debug** selects [Personal-Info.plist](Personal-Info.plist). Bluetooth LE handles discovery and control. The Bluetooth Classic accessory declaration routes the camera over Classic at low resolution, requesting 7 fps. This is a development setup for an ordinary Apple account. Keep the local network and Bonjour descriptions for DAT and the optional desktop gateway. Meta describes [Personal Team development](https://github.com/meta/meta-wearables-dat-ios/issues/276#issuecomment-6285762564), [the local network settings](https://github.com/meta/meta-wearables-dat-ios/issues/376#issuecomment-7389190086) and [Bluetooth Classic on DAT 1.2.0](https://github.com/meta/meta-wearables-dat-ios/issues/376#issuecomment-8192358849). Do not distribute the Debug build as an App Store build. Classic accessory integrations require separate MFi authorization for that channel.
- **Release** uses [Info.plist](StarkVision/Info.plist) without the Classic accessory declarations. It signs [Glasses.entitlements](Glasses.entitlements) for **Hotspot Configuration** and **Access Wi-Fi Information**. These require a compatible paid Apple team and provisioning profile. Bluetooth LE handles control while the preview requests high resolution at 15 fps over the glasses’ Wi-Fi network. This build follows [Meta's Wi-Fi setup guide](https://github.com/meta/meta-wearables-dat-ios/blob/main/plugins/mwdat-ios/skills/getting-started/SKILL.md#step-2-configure-infoplist) and omits the experimental Wi-Fi Aware pairing flow.

## Optional desktop gateway

On your computer, configure a vision provider in the desktop page and open **Pair device**. A physical phone needs a reachable gateway address. The computer's loopback address works only for clients on that computer, including the simulator. For that setup, use **Pair device → Reveal token** on the desktop with the displayed loopback address.

- For HTTPS, run `npm start -- --cert fullchain.pem --key private-key.pem` from the repository root. By default the phone connects on port 8788. Its address must match the certificate and the iPhone must trust the chain. Certificate validation stays enabled.
- For temporary testing on a trusted private network, run `npm start -- --lan`. Enter a private IPv4 address such as `http://192.168.1.12:8787`. Anyone who can monitor that network can read an unencrypted token, messages and images. Confirm the warning only on a trusted network. Never forward the port to the internet.

On iPhone, choose **Provider and voice → Desktop**, enter the address and pairing token, then **Test and save**. Allow local networking when prompted. Tokens are bound to their origin in the device-only Keychain, accessible while unlocked. HTTP accepts only literal loopback, RFC 1918 or IPv6 unique-local addresses, with localhost normalized to loopback. Requests use an ephemeral session and refuse redirects. Previously saved desktop pairings continue to load. Replacing a connection overwrites its credential.

## Capture and privacy

- **Stop** ends the camera session. Capturing an image also ends the preview. Only one JPEG up to 4 MiB can be attached. A successful turn clears the attachment. Typing a question with the camera off allows a text-only follow-up.
- No live video or DAT audio stream goes to a model. In Direct mode the selected provider receives your message and any attached frame. In Desktop mode the gateway routes the request.
- **Hold to talk** uses Apple's on-device speech recognizer for the current locale. If authorization interrupts the first attempt, hold again. If the language lacks local recognition, type instead.
- Leaving the foreground stops any camera stream and speech and discards an unsent image. During **Allow in Meta AI** only the camera-free device session is retained so a one-time grant can be used on return. Preview never resumes automatically.
- History keeps text for the current chat in memory. **Clear** erases the local chat and, in Desktop mode, requests deletion from the gateway. These actions cannot remove provider records.

## Connect Ray-Ban Meta glasses

Pair compatible glasses in Meta AI on the same iPhone. Use an internet connection for registration and allow Bluetooth and Local Network access. The app declares Bluetooth central support for DAT session setup. It stops capture when the app leaves the foreground.

**Personal testing with Developer Mode.** Verify your Meta developer account in the [Wearables Developer Center](https://wearables.developer.meta.com/). Use the same account with Meta AI and enable **Developer Mode** under **Settings → App Info** in Meta AI. In a Debug build leave `META_APP_ID` and `META_CLIENT_TOKEN` empty. This follows [Meta’s registration guide](https://github.com/meta/meta-wearables-dat-ios/blob/main/plugins/mwdat-ios/skills/permissions-registration/SKILL.md#developer-mode-vs-production). No app-specific Meta client token is needed in this mode. Developer Mode still requires an eligible account, supported device and current firmware.

**Production and release builds.** Register your integration in the Wearables Developer Center. Set your own `META_APP_ID`, `META_CLIENT_TOKEN`, `DEVELOPMENT_TEAM`, unique bundle identifier and callback scheme in `Local.xcconfig`. Match the URL scheme to your registered integration and assign testers to the appropriate Meta release channel. The client token is compiled into the app. Never substitute an app secret or provider API key. Release builds with no credentials retain the phone camera and disable glasses registration.

The native SDK selects an eligible device from Meta AI. Check [Meta’s camera sample](https://github.com/meta/meta-wearables-dat-ios/tree/main/samples/CameraAccess) and [permission flow](https://github.com/meta/meta-wearables-dat-ios/blob/main/plugins/mwdat-ios/skills/permissions-registration/SKILL.md) for supported devices, firmware and app registration. Other brands require their own compatible camera integration.

## Verify

Run `bash ios/Tests/check.sh` from the repository root on macOS with Swift and Python 3. It tests the glasses-first capture state, permission handoff, stale callback handling and timeouts, checks the Debug and Release plist selection, callback settings and entitlement separation, parses Swift, type-checks the gateway, Keychain and chat state, then exercises the URLSession transport against a loopback-only fake gateway with a disposable token. The direct tests use an in-memory URL protocol to intercept every request. They check all eight provider choices with text and images, key isolation, model changes, bounded replies, structured errors and legacy pairing decoding. No hosted provider or real key is needed. The gateway checks cover address policy, authorization, bare JPEG encoding, model revision, follow-ups, deletion and redirect refusal.

With full Xcode, also run this unsigned build from the repository root.

```sh
xcodebuild -project ios/StarkVision.xcodeproj -scheme StarkVision \
  -configuration Debug -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO build
```

Before relying on a device build, check these paths on a physical iPhone.

- Deny registration, recover through Meta AI, then test denying camera permission, a one-time grant and a persistent grant. Verify a fresh tap is required after the permission handoff.
- Frame a sign through the glasses, cover the iPhone camera and confirm the preview still shows the sign. Capture and remove a frame without sending. Then send one test frame and ask a text-only follow-up. Check **Capture and send** separately.
- Disconnect Bluetooth, hide the app or interrupt a preview. On Release, also deny Local Network access. Each failure should stop the camera, keep the glasses selected and allow retry. Check the iPhone fallback separately.
- Verify dictation names the expected input, speech stops on demand, and automatic playback stays silent without a Bluetooth output in glasses mode. If testing the optional gateway, confirm an invalid token and a changed desktop model produce recoverable errors.

The [hosted simulator check](https://github.com/joencrypts/stark-vision/actions/workflows/ios.yml) builds without signing. Provisioning, Bluetooth handoff, real camera frames and audio routing still need physical-device verification.
