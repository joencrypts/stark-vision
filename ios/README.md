# Stark Vision for iPhone

The native client pairs with the [Stark Vision desktop gateway](https://github.com/joencrypts/stark-vision). You can type or dictate a message, attach one camera frame, review the current conversation and hear replies. The provider, account and model are managed on the computer.

## Build the app

1. Use a Mac with full Xcode, preferably Xcode 27 with Swift 6.4, and an iPhone running iOS 17.2 or newer. Open `ios/StarkVision.xcodeproj` and select the shared **StarkVision** scheme. Allow Swift Package Manager to resolve [Meta Wearables DAT 1.2.0](https://github.com/meta/meta-wearables-dat-ios/tree/1.2.0).
2. In `ios/`, copy `Local.xcconfig.example` to `Local.xcconfig`. Enter your Apple development team and a unique bundle identifier. The ignored file is included by `Settings.xcconfig` in Debug and Release. Leave the Meta settings empty for phone-only use.
3. Choose your iPhone as the destination and run from Xcode. The simulator can check pairing and text chat. Checking live camera, dictation and glasses requires a physical phone.

The project is checked in. After changing the source layout or build settings, update `project.yml` and run `xcodegen generate` from this folder. The checked-in project was generated with XcodeGen 2.49.1. Run `swift Tools/Icon.swift` to regenerate the app icon.

## Pair with the gateway

On your computer, configure a vision provider in the desktop page and open **Pair device**. A physical phone needs a reachable gateway address. The computer's loopback address works only for clients on that computer, including the simulator. For that setup, use **Pair device → Reveal token** on the desktop with the displayed loopback address.

- For HTTPS, run `npm start -- --cert fullchain.pem --key private-key.pem` from the repository root. By default the phone connects on port 8788. Its address must match the certificate and the iPhone must trust the chain. Certificate validation stays enabled.
- For temporary testing on a trusted private network, run `npm start -- --lan`. Enter a private IPv4 address such as `http://192.168.1.12:8787`. Anyone who can monitor that network can read an unencrypted token, messages and images. Confirm the warning only on a trusted network. Never forward the port to the internet.

Tap **Pair this iPhone**, enter the address and pairing token, then **Test and save**. Allow local networking when prompted. Tokens are bound to their origin in the device-only Keychain, accessible while unlocked. HTTP accepts only literal loopback, RFC 1918 or IPv6 unique-local addresses, with localhost normalized to loopback. Requests use an ephemeral session and refuse redirects. An expired token can be replaced under **Connection**.

## Use the cameras and voice

- Select **Ask**, **Describe**, **Read** or **Translate**. Type a target language for translation if needed. Send text on its own or select a camera and tap **Start preview**.
- **Use frame** stops the preview and attaches one JPEG, up to 4 MiB. Remove it or tap the arrow to send. Preview frames are never uploaded automatically. A successful turn clears the attachment. The gateway may send the text and frame to the provider shown in the header.
- **Hold to talk** uses Apple's on-device speech recognizer for the current locale. Release, check the text, then tap Send. If authorization interrupts the first attempt, hold again. If the language lacks local recognition, type instead. Enable **Read replies aloud** or use a reply's speaker control.
- Leaving the foreground stops capture and speech and discards an unsent image. A system permission prompt or a trip to Meta AI may require another tap on Start preview. Capture never resumes automatically.
- History keeps text for the current chat in memory. **Clear** sends a deletion request to the gateway. **Forget** removes the local connection and history only. Clearing gateway history cannot remove records already retained by an external provider.

## Connect Ray-Ban Meta glasses

1. Pair compatible glasses in Meta AI and use an authorized app and test account in the [Wearables Developer Center](https://wearables.developer.meta.com/). Check [Meta's camera sample](https://github.com/meta/meta-wearables-dat-ios/tree/main/samples/CameraAccess) for current firmware, provisioning and regional requirements.
2. Set `META_APP_ID`, `META_CLIENT_TOKEN` and a unique `META_CALLBACK_SCHEME` in your local file. Register the matching callback, for example `starkvision://`, with Meta. Supply the scheme without punctuation in the file. The client token is compiled into the app's Meta configuration. Never use an app secret, gateway token or provider key there.
3. Configure the Hotspot Configuration, Access Wi-Fi Information and Wi-Fi Aware subscriber capabilities supported by your team and device. Enable the example `CODE_SIGN_ENTITLEMENTS` line when the profile supports the supplied `Glasses.entitlements`. The app uses foreground capture and leaves optional Wi-Fi Aware pairing to the SDK's fallback. Keep the desktop reachable during glasses streaming.
4. Choose **Ray-Ban Meta**, tap **Connect in Meta AI**, approve registration and return. Put the glasses on, start preview and approve the camera permission. If the system switches apps, return and start preview again. A denied camera request never starts the stream. The app uses DAT's actual device session, camera stream and video-frame publisher without glasses-audio capture.

## Verify

Run `bash ios/Tests/check.sh` from the repository root on macOS with Swift and Python 3. It parses Swift, validates plists, type-checks the gateway, Keychain and chat state, then exercises the URLSession transport against a loopback-only fake gateway with a disposable token. The checks cover address policy, authorization, bare JPEG encoding, model revision, follow-ups, deletion, structured errors and redirect refusal.

With full Xcode, also run this unsigned build from the repository root.

```sh
xcodebuild -project ios/StarkVision.xcodeproj -scheme StarkVision \
  -configuration Debug -destination 'generic/platform=iOS Simulator' \
  CODE_SIGNING_ALLOWED=NO build
```

For device verification, pair and refresh, send text, test each camera with a removable frame, deny permission once, background the app and confirm capture stops. Verify dictation stays in the composer, speech stops on demand, follow-ups keep context, and clearing removes the conversation. Confirm an invalid token and a changed desktop model produce recoverable errors.

The [hosted simulator check](https://github.com/joencrypts/stark-vision/actions/workflows/checks.yml) builds without signing. Provisioning, Bluetooth handoff, real camera frames and audio routing still need physical-device verification.
