# Codic 0.2.2 Windows preview

[Unsigned installer](../../codic/desktop/release/Codic%20Setup%200.2.2.exe) · [78 local screenshots](../../codic/desktop/release/preview/index.html) · [Provider setup and workspace guide](windows-preview-0.2.1.md)

SHA-256 e25229bf1ec920188593919ba289bd18fe61837d2f0e2ab05e041ba48681e34f

## Custom API usage

In Settings → Providers, add or edit an OpenAI-compatible endpoint. In Config, select **Sync usage to Codeva** if you want to see its counts on the website. The default is off. Choose the provider's model and send a message. A tool call can cause several model requests in a single turn.

Open **Custom APIs** at /codic/account on the updated site. Totals use UTC and are separate from Codeva credits. The desktop reports provider ID, model ID, request ID and input and output counts. Choose IDs that do not contain sensitive data. The service receiving the original chat still receives the conversation and any selected context.

Reports expire after 90 days. Turn off sync for each provider to stop future reports. **Clear synced usage** removes existing account reports. Offline, interrupted or unreported requests may be missing. If a service rejects stream_options, disable sync. Use your provider's billing records for exact charges.

## Local verification

317 desktop tests, 45 packaged Electron checks, 85 targeted backend tests, 5 database integration checks and 302 frontend tests passed. The account check exercised deduplication and clearing reports independently of the Codeva allowance. The site build emitted bundle-size warnings.

The website and API require deployment together. The local tests used temporary profiles, local model responses and simulated sign-in. Live OAuth, paid endpoints, installed Windows protocol handling and signed update installation remain unverified. See the [verification guide](rea-evidence.md).
