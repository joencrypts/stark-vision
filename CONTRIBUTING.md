# Contributing to Stark Vision

Bug reports, camera compatibility notes and model adapters are welcome. Check existing issues and pull requests before starting a large change. Describe the device, operating system, app or gateway version, provider and exact model. Use a generated or public-domain test image. Remove credentials, private frames, sign-in URLs and transcripts.

## Run the checks

Install Node.js 22.13 or newer. From the project root, run

```sh
npm ci --ignore-scripts
npm run check
npx playwright install chromium webkit
npm run test:browser
npm run test:pwa -- --webkit
node test/display.mjs
```

Unit and integration tests use mock providers and loopback HTTP. Browser checks use a synthetic camera and never upload a frame to an external provider. No account is required. To verify actual model behavior, use your own local model and an image of a printed word and a colored shape. Try reading it, describing it and asking a follow-up after closing the image.

The [static app test](test/pwa.mjs) checks the camera, simulated direct calls, custom endpoint changes, offline reopening and browser key handling. Keep preset changes synchronized across the web, Swift and Kotlin adapters.

For Android, see [Android setup](android/README.md). Run `./gradlew --no-daemon :inference:test :app:testDebugUnitTest :app:assembleDebug` inside `android/`. Include the [physical glasses checks](android/META.md#device-checks-before-release) for changes involving Meta capture.

For iOS, see [native setup](ios/README.md). Run `bash ios/Tests/check.sh` and `python3 -B test/iphone_test.py` on macOS and build the shared scheme in Xcode. Document any missing device checks.

## Send a change

Keep the patch focused and add regression coverage. Provider adapters need request and response fixtures covering an image, a text-only follow-up, cancellation and errors. Avoid printing provider payloads. For camera changes, explain when capture starts and stops and exactly when a frame leaves the device.

In the pull request, include the original behavior, the change, how you verified it and any remaining platform limitations. Respect the [code of conduct](CODE_OF_CONDUCT.md).
