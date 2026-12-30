# Use a ChatGPT plan with Stark Vision

OpenAI’s [Sign in with ChatGPT quickstart](https://developers.openai.com/siwc/quickstart) describes plan usage for eligible Plus and Pro subscribers. Access depends on the selected account, workspace and available models. Eligible requests can consume your ChatGPT allowance or credits. You can [review usage and app limits](https://chatgpt.com/settings/usage).

## Connect on the gateway computer

1. Run `npm start` and open the local address printed by the gateway, normally `http://127.0.0.1:8787`. Keep the gateway running during sign-in.
2. Open settings and choose **Continue with ChatGPT**. For a first connection, review the app name and permissions on OpenAI’s sign-in page. Choose the workspace whose plan you want to use.
3. Return to Stark Vision after the browser redirects to the gateway. Confirm that the ChatGPT plan and a model name appear before sending a question or a camera frame.
4. To reconnect, select the saved account. To use a different account or workspace, choose the new-account option. Numbered labels distinguish registrations in the order they were added.

Sign in on the same computer that runs the gateway. The callback uses `http://127.0.0.1:<port>/auth/callback`. Opening that URL on another device sends it to that device instead. Treat sign-in and callback URLs as private. Never paste passwords, browser cookies, API keys or existing ChatGPT or Codex tokens into this flow. [OpenAI’s registration guide](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)

## Requests and privacy

The gateway looks up each connected account’s visible models and favors one advertising image support. If the catalog omits modality information, OpenAI decides whether the selected model accepts the input. A request can carry a question, recent text history and one JPEG frame. Text and frames sent through this provider go to OpenAI. Anyone you pair with the gateway can use the selected provider, so share pairing information only with trusted devices.

The gateway sends requests to the public Responses API with streaming enabled and response storage disabled. It returns an answer only after a completion event. This sign-in does not grant access to existing ChatGPT conversations. It does not provide direct audio or video input, transcription or image generation. [Models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) · [Preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)

## Sessions and sign-out

The gateway stores a random host identifier, per-registration client and local IDs, a digest of the verified account identity and consent state in `~/.stark-vision/chatgpt-registrations.json`. On Unix the file is written with owner-only permissions. Keep it private and use one gateway per state directory. Avoid copying this file between devices. The host identifier belongs to one installation.

The gateway verifies OpenAI’s signed identity token against its published keys. Access and refresh tokens stay in process memory. Restarting requires reauthorization. Near access-token expiry, concurrent requests share one refresh and the latest replacement token.

Choose **Disconnect ChatGPT** before closing the gateway to revoke the active renewable session and stop local use. Registration IDs stay available for future sign-ins. Quitting the process alone cannot confirm remote revocation. If revocation fails or you want to remove access entirely, disconnect the app in ChatGPT Settings. [Accounts and sessions](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions)

## Troubleshooting

- If the sign-in tab is stale, start again. Only the newest attempt is valid, for ten minutes and a single exchange.
- If permission was declined, choose the registration again and review the plan permission. An account can sign in without receiving permission for inference.
- If a plan or workspace is ineligible, choose another authorized account or explicitly configure another provider. Failed requests are never silently rerouted to a paid API key.
- If a limit is reached, [check the applicable limit](https://chatgpt.com/settings/usage) before trying again. For a temporary outage or interrupted response, retry later. [Errors and recovery](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery)

## Offline verification

Run `node --test test/chatgpt.test.mjs` after installing the project dependencies. The suite uses temporary state directories, ephemeral signing keys and mock HTTP responses. It exercises both new and returning registrations, rejected identities, plan scopes, token rotation, streamed answers and sign-out. It does not establish a real session or verify eligibility for a particular subscription.
