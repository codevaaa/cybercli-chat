# Codic device sessions

## Browser return on 0.0.1

Start sign-in from Codic. In production the identity service accepts
`https://cybermindcli.info/auth/callback` with the handoff parameters. The
apex site must preserve that path and query when forwarding to www, where
the browser saved its PKCE verifier. Keep the callback and reset-password
paths in the [Supabase redirect list](https://supabase.com/docs/guides/auth/redirect-urls).
An unrecognized callback can silently land on the homepage and lose the
desktop challenge.

Codic listens temporarily on a random IPv4 loopback port. The www page sends
one opaque ticket and waits for confirmation that the requesting window saved
the matching encrypted session. Chrome may ask to connect to the local device.
If the browser blocks local connections or the app restarted, compare all eight
characters in Codic and the browser. Only choose **Connect this computer** if
you started the request and the codes match. The browser can then publish a
short-lived encrypted ticket for the original desktop verifier to collect.
The website waits for acknowledgment after local encrypted storage succeeds.
The request expires after 15 minutes and the ticket expires after two minutes.
If no code is available in this tab, use **Open Codic**
or **Copy sign-in link** followed by **Paste sign-in link** in the waiting app.
Keep the link private. If it expires, start again from the desktop.

For an optional Windows integration check, run
`node scripts/verify-auth-resume.mjs --installer --published-web` from
`codic/desktop` after building the installer and installing the backend test
dependencies. It needs Chrome, Edge, 7-Zip and the local MongoDB test binary.
It extracts the Windows payload into a disposable profile, loads the deployed
web application in Chrome, simulates Google and the token exchange, verifies
PKCE, and uses a local API and the desktop listener. It grants the test browser
local-network permission. Add `--email` to test the email form with a simulated identity.
Add `--relay` to either method to exercise the blocked return.

Run the separate [production account check](../../.github/workflows/codic-production-canary.yml) with a dedicated account. Store its email, password and account ID as `CODIC_CANARY_EMAIL`, `CODIC_CANARY_PASSWORD` and `CODIC_CANARY_USER_ID` in GitHub’s `codic-canary` environment. The check signs in, exercises the relay and save receipt protocol, renews the session, runs one billable title request and verifies usage and device revocation. It cannot verify an interactive Google account or local disk persistence.

## Rollout

1. Deploy the API before the desktop client. Keep the handoff key stable across all API instances. Configure CODEVA_CODIC_HANDOFF_KEY as a server-only Base64 value encoding 32 bytes. Changing the effective key invalidates outstanding tickets and sealed refresh credentials.
2. Ensure the CodicDevice collection has the unique indexes declared in backend/src/models/CodicDevice.js. The partial index on user_id and session_ids prevents moving a session between devices. Existing records with no binding migrate on authenticated registration or refresh. An already revoked record requires a fresh browser sign-in.
3. Verify the new POST /api/v1/codic/session/refresh route rejects an empty body with 400. Check that the response is not cached. An HTML page or 404 indicates the API is not ready.
4. Exercise a separate account on two machines. Remove one from the website, try to resume that machine and confirm the second machine retains access. Complete a new browser handoff before retrying the removed machine. A browser used for the handoff should retain its independent website session.

## What changes

The website starts a separate Supabase login for desktop. The server binds the verified session ID to the desktop installation when redeeming the single-use ticket. The desktop receives a sealed refresh credential. A legacy token can migrate once the provider proves the account and session. A provider outage keeps the existing credential available for a retry.

The main process shares refresh across windows and checks for account changes before storing the response. Removal denies subsequent authenticated API calls and refresh for the bound session. This is a Codeva API control. It does not erase offline files, interrupt an already running local task or revoke an independent login with another provider. A legacy session that has never been bound cannot be identified from a historical device name.

## Regression checks

Run the Codic stack integration test under backend, the session refresh tests under codic/desktop, then build Codic and run node scripts/verify-auth-resume.mjs there. The local fixtures simulate the identity provider. Repeat real account verification before promoting installers.

## Recover unsent text

After a permanent refresh expiry, Codic can offer **Restore draft** or **Discard** in an empty composer in the same window. Check the project before sending. Restoration verifies the signed-in account with the server. It never sends a message automatically.

Only the visible, enabled composer's text (up to 64,000 characters) is kept for up to 30 minutes in encrypted main-process memory. Attachments, project settings and other tabs are excluded. Restarting the app, explicit sign-out, device revocation or unavailable secure storage prevents recovery. The Windows Electron test exercises expiry, website handoff, an incomplete account response and one-time restoration with a local fixture.

## Device history and signing out other desktops

Open the Codic account page and select **Review device activity**. It shows the latest check-in and removal times from up to 50 recently updated installations, capped at 20 displayed entries. Signing in again on a removed device replaces its latest state. This is a current device summary, not an immutable audit log.

**Sign out all desktops** requires confirmation. It preserves the requesting session, normally the browser, and removes the active Codic device bindings for that account. Other web sessions, pending links and local files are unaffected. Use **Review sign-in links** to cancel unused links separately.
