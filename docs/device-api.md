# Connect another camera

Use this interface from a trusted native app, command line or wearable bridge. The gateway expects a still JPEG and optional text. It does not expose a continuous stream. Browser access from other websites is blocked.

Start the [gateway](../README.md#connect-an-iphone-or-glasses), choose a provider and open **Pair device**. Treat the token like a password. It grants access to the selected provider and its billing allowance. Each gateway launch creates a new token. **Revoke all device access** invalidates it and clears conversations.

## Requests

Include `Authorization: Bearer <pairing token>` in every request. Use the exact address you paired with, verify TLS and refuse redirects. Never put tokens in query strings.

| Request | Result |
| --- | --- |
| `GET /health` | `status`, `configured`, `provider`, `model` and integer `revision`. This checks gateway configuration only. It never makes a billable test request. |
| `POST /chat` | A JSON answer containing `text`, `conversation_id`, `provider` and `model`. |
| `DELETE /conversations/<id>` | 204. Removes gateway history and cancels in-flight work for that conversation. |

Send `Content-Type: application/json`. Provide a prompt or one frame. Capture the model revision when displaying the provider to the user, and send it with the message. An outdated revision returns 409 so the device can confirm a new destination before transmitting another frame.

```json
{
  "text": "Which platform is shown on the sign?",
  "images": [],
  "mode": "ask",
  "revision": 1
}
```

- `text` accepts up to 8,000 UTF-16 code units.
- `images` accepts zero or one **raw base64** string without a data URL prefix. Strip metadata, rotate upright and use a JPEG up to 4 MiB. The entire request is limited to 6 MiB.
- `mode` is one of `ask`, `describe`, `read` or `translate`. Include the target language in the prompt when needed.
- Omit `conversation_id` on the first request. For follow-ups, send the ID from the last successful response. Only text carries over. Include a fresh frame to inspect the scene again.

## Try a single image

This Node.js example reads a JPEG from disk. Set `GATEWAY_URL` to your trusted HTTPS address and load `PAIR_TOKEN` from a secret store. Save the code as `frame.mjs`, then run `node frame.mjs sample.jpg`.

```js
import { readFile } from 'node:fs/promises';

const root = new URL(process.env.GATEWAY_URL);
if (root.protocol !== 'https:' || !process.env.PAIR_TOKEN) throw new Error('Pair with an HTTPS gateway first.');
const headers = { Authorization: 'Bearer ' + process.env.PAIR_TOKEN };
async function call(path, options = {}) {
  const response = await fetch(new URL(path, root), { headers, redirect: 'error', ...options });
  if (!response.ok) throw new Error('Gateway returned HTTP ' + response.status);
  return response.json();
}
const health = await call('/health');
if (!health.configured) throw new Error('Configure the desktop provider.');
const data = await readFile(process.argv[2]);
headers['Content-Type'] = 'application/json';
const answer = await call('/chat', {
  method: 'POST',
  body: JSON.stringify({
    mode: 'read', images: [data.toString('base64')], revision: health.revision
  })
});
console.log(answer.text);
```

## Error handling

An error response has an `error` string. A 401 means the pairing or session may have expired. On 409, refresh health, confirm the active connection and start a fresh conversation. A 413 means the body or image is too large. A 429 indicates a busy conversation or a rate limit. The gateway accepts at most three simultaneous requests and 30 requests per minute across paired clients. Do not retry a billable request without checking what happened.
