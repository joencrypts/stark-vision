# Connect Meta glasses on Android

The installed Android app talks to your glasses through [Meta Wearables DAT 1.2.0](https://github.com/meta/meta-wearables-dat-android). No computer or Stark Vision gateway needs to stay running. Registration needs internet access. Asking a cloud model also needs internet access and your own provider API key.

**The default APK is a developer build.** Meta requires a [verified Wearables developer account](https://developers.meta.com/blog/submissions-open-ai-glasses/) even for Developer Mode. Use **Setup guide → Open Meta AI** to open the companion app or its [Google Play page](https://play.google.com/store/apps/details?id=com.facebook.stella).

## First connection

1. On Android 12 or later, update the Meta AI app, sign in, pair your supported glasses in Meta AI and install any firmware updates. Turn on Bluetooth and put on the glasses.
2. Review [Meta's developer terms](https://wearables.developer.meta.com/terms) and [acceptable use policy](https://wearables.developer.meta.com/acceptable-use-policy). Complete verification in the [Wearables Developer Center](https://wearables.developer.meta.com/). In the Meta AI app go to **Settings → App Info**, tap the app version number five times and choose **Enable** for Developer Mode. This is separate from Android's developer options.
3. Open Stark Vision and tap **Connect glasses**. Allow **Nearby devices** on Android. Follow the prompts in Meta AI to connect Stark Vision and grant glasses camera access. Registration and camera permission are separate steps. [Meta's registration guide](https://github.com/meta/meta-wearables-dat-android/blob/main/plugins/mwdat-android/skills/permissions-registration/SKILL.md) explains both.
4. Wait for the first live frame, then tap **Capture frame**. Check the attached photo. Tap **Remove photo** to discard it or **Send** to share it with your selected model provider. Use **Stop preview** to end a session without taking a photo.
5. For a faster question, set up the provider in **Settings** first. Select a mode and compose your prompt, then choose **Capture & send** during a live preview. It sends a single new still immediately. A pause, failed capture or disconnect clears that choice. Reconnecting never sends a photo.

If the connection stalls, check that Meta AI can see the glasses. Tap **Stop preview** and **Connect glasses**. After a denial or disconnect choose **Retry connection**. To fix a denied Android permission, use **Setup guide → App settings → Permissions → Nearby devices**. If a photo is already attached, remove it before reconnecting. A failure never switches cameras. **Phone fallback** offers a one-off phone photo or a saved image only when you choose it.

For spoken answers, select your glasses as Android’s media output, then enable **Speak replies**. **Dictate** uses Android’s chosen microphone and speech service before preview or after capture. The app does not request Meta’s [experimental microphone stream](https://github.com/meta/meta-wearables-dat-android/blob/main/plugins/mwdat-android/skills/audio-streaming/SKILL.md).

## What happens to images

The adapter requests a low-resolution, 7 fps preview for the phone screen. It does not forward the continuous stream to the AI provider. Capture takes one [in-stream photo](https://github.com/meta/meta-wearables-dat-android/blob/main/plugins/mwdat-android/skills/camera-streaming/SKILL.md), corrects HEIC orientation and creates a JPEG in memory. The app ends the preview on successful capture, when stopped or when the activity pauses. Only **Send** or **Capture & send** shares a photo with a provider. Stop ends the session and leaves the Meta AI registration in place.

Only capture and share images you have permission to use. The manifest opts out of DAT analytics. [Meta's SDK documentation](https://github.com/meta/meta-wearables-dat-android#developer-terms) describes information Meta may still collect. The model provider's own data practices apply when you send a request.

## Developer setup

The Android project resolves `mwdat-core` and `mwdat-camera` from Maven Central. [Meta's setup guide](https://github.com/meta/meta-wearables-dat-android/blob/main/plugins/mwdat-android/skills/getting-started/SKILL.md) allows both app attestation values to be `0` for Developer Mode. Those defaults require no credentials in the repository.

For a registered build, configure the Android app with package `app.starkvision` and callback scheme `starkvision` in the Wearables Developer Center. Put the assigned `mwdat_application_id` and `mwdat_client_token` in the ignored `android/local.properties`, one `key=value` pair per line, then rebuild. These values go into the APK manifest. Never use a model API key or an app secret there. Follow Meta's release-channel and review requirements before distributing a build.

## Device checks before release

The SDK integration needs validation on a physical phone with paired glasses. A successful build alone cannot verify pairing, image orientation or camera shutdown.

- Deny Nearby devices, cancel Meta AI registration and deny camera access in separate attempts. Confirm no preview starts. Retry and allow access.
- Preview a non-sensitive object with readable text. Check orientation and colors, capture once, and verify that the preview stops and one image appears. Remove it without sending.
- Restart the preview, switch apps, return and verify that the camera stays stopped until you reconnect. Repeat with Bluetooth disconnected, then restore it and reconnect.
- With a provider and vision model configured, capture a test image and tap **Send**. Verify that the answer corresponds to the selected still.
- With a non-sensitive object and a configured model, test **Capture & send**. Verify exactly one new request. Interrupt the capture by pausing the stream or switching apps, then verify no late photo is sent.
- Select the glasses for media playback. Check **Speak replies**, stop the voice and disconnect the glasses. Verify automatic playback is turned off when Android reports removal of that audio output.
