# Stark Vision for Android

**Development preview.** Testing with a physical Android phone and Ray-Ban Meta glasses is pending. The debug APK is intended for development testing.

Use your Meta glasses as the camera. The Android 12+ companion manages pairing, shows the preview and contacts your chosen model directly. It runs without a computer. The phone camera stays off unless you select it under **Phone fallback**.

## Start with your glasses

1. Pair your supported glasses in [Meta AI](https://play.google.com/store/apps/details?id=com.facebook.stella) and update their firmware. A development build requires a verified Meta developer account and Developer Mode. Check [Meta setup](META.md) first.
2. Download [StarkVision-debug.apk](https://github.com/joencrypts/stark-vision/releases/download/v0.1.0-glasses-preview.1/StarkVision-debug.apk) and [SHA256SUMS.txt](https://github.com/joencrypts/stark-vision/releases/download/v0.1.0-glasses-preview.1/SHA256SUMS.txt) from the [same preview](https://github.com/joencrypts/stark-vision/releases/tag/v0.1.0-glasses-preview.1). [Check the APK](#verify-the-download) and open it on Android to install. The APK is ready to install without extracting a ZIP. If Android reports a signing conflict, check the build source before proceeding. Debug signing keys can differ between builds.
3. In **Settings**, choose OpenAI, OpenRouter, Claude, Gemini, Grok, Z.AI GLM, Zhipu GLM (China) or an OpenAI-compatible HTTPS service. Enter your vision model ID and your own API key. Check your account’s access and charges before sending. See the [provider catalog](../docs/providers.md#hosted-apis).
4. Wear your glasses. Tap **Connect glasses** and approve Nearby devices and the Meta AI prompts. The preview stays local. **Setup guide** opens Meta AI or Android app settings for troubleshooting.
5. Choose **Ask**, **Describe**, **Read** or **Translate**. To review a still first, tap **Capture frame**. Check the image, add a question or target language and tap **Send**. **Remove photo** discards it. To ask immediately, choose **Capture & send** during a live preview. That shares one new glasses photo and the current prompt with the displayed provider. Both actions end the preview.
6. Ask text-only follow-ups in **Ask** mode or reconnect to take another photo. **Cancel** stops waiting for a response. The provider may already have received the request. **New chat** clears prior turns.

## Verify the download

In the download folder, run the command for your computer.

| System | Command |
| --- | --- |
| macOS | `shasum -a 256 StarkVision-debug.apk` |
| Linux | `sha256sum StarkVision-debug.apk` |
| Windows PowerShell | `(Get-FileHash -Algorithm SHA256 .\StarkVision-debug.apk).Hash` |

Compare all 64 characters with the **StarkVision-debug.apk** entry in `SHA256SUMS.txt`, ignoring letter case. The other entries are for the simulator and web archives. You only need the row for the file you downloaded. Stop if the values differ.

## Voice and fallback

- **Dictate** fills the prompt before connecting or after capture. Review your words before sending. Android selects the recognizer and microphone. Dictation is disabled during a live preview because switching apps stops capture.
- Select your glasses as Android’s media output, then enable **Speak replies** to hear new answers while the app is in the foreground. **Read aloud** plays the last response manually. **Stop** interrupts playback. Android may route audio to the phone if Bluetooth changes. Removing an audio output disables automatic speech.
- If the glasses are unavailable, select **Phone fallback** and choose **Phone camera** or **Choose a saved photo**. This applies to one image. After sending or removing it, **Connect glasses** is the primary action again.

## Data handling

- Named cloud endpoints are fixed. Custom servers must use HTTPS and accept OpenAI Chat Completions with JPEG data URLs. Enter the API root, such as `https://models.example.org/v1`. A bearer token is optional for custom servers. Changing the API root clears the key. Redirects and automatic connection retries are disabled.
- A separate encrypted record holds each provider's credentials and destination. The encryption key lives in Android Keystore. **Remove saved connection** deletes the selected record. To invalidate a provider key, revoke it with the provider. Keep secrets out of the source tree and APK.
- The app re-encodes the selected image as JPEG with a longest side of at most 1,536 pixels, removing source metadata. It sends at most one frame per request. A successful response removes the attachment. The last six text turns are held in memory. Start a new chat before changing topics.
- The phone camera, photo picker, speech recognizer and text-to-speech engine are system services. Their own storage and network policies apply. Dictation requests offline recognition when available. Model requests require network access. The mobile app uses API keys independently of desktop ChatGPT sign-in.
- Check important transcriptions and descriptions against the original. Model output can omit or misread details.

## Build and test

Use JDK 17, Android SDK Platform 37 and Android SDK Build Tools 36.0.0. Open the `android` directory in Android Studio or use its Gradle wrapper. Set `ANDROID_HOME` to your SDK path or use Android Studio's generated `local.properties`. Keep that file private.

```sh
cd android
./gradlew --no-daemon :inference:test :app:testDebugUnitTest :app:assembleDebug
```

The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`. The app targets API 36 with a minimum of 31. The optional Meta settings default to Developer Mode placeholders. Release signing and store submission are separate steps.

The app unit tests check streaming and capture transitions, one-shot consent, interruption, disconnection and preview pixel conversion. The provider JVM tests exercise all eight provider formats, endpoint restrictions, key isolation, bounded text history, image size checks and response parsing using synthetic data. They make no model requests. Run the provider tests without an Android device or SDK using `./gradlew --configure-on-demand :inference:test`.

### Device checks

- Deny Nearby devices. Confirm **Retry connection** appears and the phone camera stays off. Choose **Phone fallback**, then cancel camera capture and photo selection. Confirm no request starts. Select a rotated photo and check orientation, then remove it.
- Dictate a prompt, correct it and send it with a non-sensitive test image. Check that the next turn contains only text. Try stopping speech and cancelling a slow request.
- Switch providers and verify the previous conversation is gone. Edit a custom API root and confirm the old key is cleared.
- Use the [glasses checklist](META.md#device-checks-before-release) to verify capture, teardown and speech on physical hardware.
