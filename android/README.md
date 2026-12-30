# Stark Vision for Android

Stark Vision runs on Android 12 and newer. It sends questions and selected photos from the phone directly to the model service you choose. It works without a desktop gateway or paired glasses.

## Try it on your phone

1. Install a debug APK built from a trusted checkout, or download **StarkVision-Android-debug** from a successful [Android workflow](https://github.com/joencrypts/stark-vision/actions/workflows/android.yml). Extract the archive and check the APK against its SHA-256 file. This is a development build. Different build machines can use different debug signing keys.
2. Open **Settings**. Choose OpenAI, OpenRouter, Anthropic Claude, Google Gemini, xAI Grok, Z.AI GLM, Zhipu GLM (China) or an OpenAI-compatible HTTPS service. Enter a vision model ID and your own API key. Check your account's access and charges before sending anything. See the [provider catalog](../docs/providers.md#hosted-apis) for model IDs and regional endpoints.
3. Choose **Camera** to open the phone's camera app or **Photos** to select an image. Review the attachment. Select **Ask**, **Describe**, **Read** or **Translate**. For translation, enter the target language. You can also use **Ask** for a text-only follow-up.
4. Tap **Send** to share the selected photo and question with the displayed service. **Cancel** stops waiting for a response. The provider may already have received the request.
5. Use **Read aloud** for audio playback or **New chat** to clear previous turns. **Dictate** fills the text field using the installed speech recognizer. Review the transcription before sending.

**Glasses** starts the Meta connection flow. Use **Capture frame** to select one photo. Capturing ends the preview. The selected frame stays on the phone until you tap Send. Meta requires a compatible device and account. Developer Mode requires developer verification. Follow the [glasses setup guide](META.md) before testing.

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

The JVM tests exercise all eight provider formats, endpoint restrictions, key isolation, bounded text history, image size checks and response parsing using synthetic data. They make no model requests. Run them without an Android device or SDK using `./gradlew --configure-on-demand :inference:test`.

### Device checks

- Cancel camera capture and photo selection. Confirm no request starts. Select a rotated photo and check orientation, then remove it.
- Dictate a prompt, correct it and send it with a non-sensitive test image. Check that the next turn contains only text. Try stopping speech and cancelling a slow request.
- Switch providers and verify the previous conversation is gone. Edit a custom API root and confirm the old key is cleared.
- For glasses, verify preview, capture, stopping, permission denial and reconnecting on physical hardware with Meta AI.
