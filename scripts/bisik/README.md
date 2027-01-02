# Bisik

Open `/bisik` from the privacy section of `/tools`. The interface supports English, Indonesian, Dutch and French. It defaults to English and honors a previously selected SolShield language. The standalone file starts in English and never persists preferences. Switching languages changes examples and advice while preserving user input. Local detection checks all four languages regardless of the selected interface language. The local checker scans nine types of language, cites redacted excerpts, and offers a suggested reply. It never connects to a wallet, follows a link, or posts a reply. False positives and missed signals are possible.

## Local checks

Run the usual SolShield development server. Local checks need no credentials. For a downloadable single-file edition or automated tests, use Node 24.22.1 or newer from the project root.

```sh
npm run bisik:build
node --test scripts/bisik/checks.mjs
node scripts/bisik/offline.mjs /tmp/Bisik.html
```

The HTML file embeds the page, font and logo. Its content security policy blocks network connections and only allows the bundled script and stylesheet by hash. It cannot use Venice. The tests seal synthetic data using the real SDK and mock the provider network calls.

## Optional Venice analysis

The relay is off by default. Set these server-side variables for a deployment and run `npm run build`. For development run `npm run bisik:build` before `npm run dev`.

- `BISIK_VENICE_MODEL` selects a Venice model advertising `near-v4`. This must also be present at build time to bundle the browser SDK.
- `BISIK_VENICE_API_KEY` is a separate server-only provider credential. Set a provider spending limit. Because prompts are encrypted, a modified client can change the inner prompt and token count. The relay can only limit calls, the model and envelope size.
- Use the existing SolShield session signing configuration (`SOLSHIELD_API_SECRET`) and shared Upstash quota configuration. Set `BISIK_DAILY_CHECKS` to override the default of 100 calls per day. The per-address limit is eight per day. Without Upstash the counters apply per server instance.

The opt-in flow previews a masked excerpt. Names, credentials and other details can escape automatic masking. Review before sending. The browser checks the gateway and worker evidence, including GPU evidence, with the NEAR AI SDK. The SDK may contact Intel and NVIDIA to verify evidence. The browser seals the request, the relay forwards the exact envelope and the browser verifies the receipt before displaying findings. A stale key permits one re-attestation and retry. Verification failure stops AI analysis. The user can still check locally. Model output can only add known labels and valid line numbers. All advice and replies come from the local dictionary.

The page keeps chat in memory for edits until reset or navigation. It has no chat history, analytics, or prompt logging. This does not clear the system clipboard, extensions or browser-managed state. The relay and hosting infrastructure see request metadata, encrypted payloads and rate-limit identifiers. The model sees the reviewed text inside the attested environment. Disable request body logging in deployment infrastructure.

Before enabling publicly, check an example on the target HTTPS deployment in a browser with access to attestation services. Verify the session, encrypted completion and receipt succeed. Confirm that cancelling, blocking attestation, or receiving an invalid receipt produces no AI verdict. Use only fictional text for this smoke test.

[Venice sealed E2EE migration guide](https://docs.venice.ai/guides/features/e2ee-migration)
