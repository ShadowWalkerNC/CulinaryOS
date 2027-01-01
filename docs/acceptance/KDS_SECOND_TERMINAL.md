# KDS lock and second-terminal acceptance

**HOLD · NOT RUN**. Use this checklist for an approved packaged candidate on an isolated test network. A headless browser run with service workers blocked cannot close this gate.

## Record before testing

| Evidence | Value |
|---|---|
| Candidate Git SHA and package SHA-256 | Pending |
| Site host A, OS, server version, test HTTPS origin | Pending |
| Separate physical KDS terminal B, OS and browser version | Pending |
| Manifest URL, start URL, controlling worker script, scope and revision | Pending |
| Clean profile and upgrade profile, timestamps and operator initials | Pending |
| Results, redacted evidence location and defects | Pending |

Use disposable profiles and a temporary site with fictional staff only. Use a server-role POS operator and a cook. Seed one unpaid 1,516-cent check with one active kitchen ticket and a 20,000-cent opening drawer. Capture initial counts on the site host. Keep real drawers, printers, customers, payment providers and production networks disconnected. Record request paths, status codes, counts and worker versions only. Do not export headers, PINs, tokens, request bodies or raw network archives.

## Run each case on the package

| ID | Procedure | Required observation | Result |
|---|---|---|---|
| K1 | On B open A's trusted HTTPS origin at `/kds/`, follow the redirect and reopen `/kds/station/all`. Check the browser's network and application panels. | Expo opens by default. Direct links retain their station. Assets and `/v1/` calls resolve to A. No localhost fallback on B. No board or KDS requests before sign-in. | NOT RUN |
| K2 | Verify a secure context, the manifest and worker registration. Reload until controlled. Record the active worker's script, scope and asset revision. Repeat with an approved prior-version profile after its worker updates. | Start URL and worker scope are `/kds/`. The candidate controls the page after activation. No stale bundle or API response survives the upgrade into a signed-out board. | NOT RUN |
| K3 | Keep POS active on A. On B verify the counter role is denied. Sign in as cook. Open an independent cook session in another disposable profile. | The counter sees no tickets. Both cook sessions see the single ticket. Each has a separate identity token. No KDS credential is written to POS storage. | NOT RUN |
| K4 | With the site reachable, choose **Lock kitchen** on B. Inspect the request status without recording credentials. Refresh, use Back, then reopen the station. | The board disappears immediately. Only an acknowledged POST to `/v1/kds/session/revoke` may display server sign-out confirmed. A private test harness verifies the old bearer gets 401 for ticket read and bump. POS and the other cook remain authorized. No order, outbox or cash change. | NOT RUN |
| K5 | Sign in again. Disconnect WAN while keeping the site LAN available and lock. Separately repeat with the path to A blocked before pressing Lock. | A reachable site can confirm without WAN. A blocked site shows local lock and unconfirmed server sign-out. The old session may still be valid. The UI offers no board, queues no revoke and never claims success after reconnect. End the orphaned test session on the isolated server before disposal. | NOT RUN |
| K6 | With the worker controlling the page, inspect Cache Storage including `api-cache`, HTTP cache and offline reloads after K4 and K5. Switch profiles and test a denied role. | Only public shell assets may reappear. No cached login, authorization decision, ticket, 86 list, pacing, analytics or revoke response can grant access or display another session's data. A worker update cannot restore a locked board. | NOT RUN |
| K7 | Use the surviving cook to bump once. Check POS and the site report. Restart the isolated site server, then reauthenticate both roles and inspect the original check and outbox. | Exactly one bump, no active ticket, 1,516 cents total and zero paid. Cash sales remain zero and expected drawer stays 20,000 cents. Prior server sessions expire on restart. No payment or duplicate event. | NOT RUN |

Stop on any identity crossover, stale protected data, duplicate bump, unexpected cash change, or false confirmation. Preserve only redacted evidence. Mark skipped prerequisites HOLD. Isolate failed test profiles and return to the previously approved test package. No release approval is implied.

The current [KDS Vite configuration](../../apps/kds/vite.config.ts) declares a NetworkFirst API cache rule. Verify actual generated behavior and cache contents. The source rule alone proves neither protection nor exposure. The [beta checklist](./RELEASE_BETA_OPERATOR_CHECKLIST.md) covers broader release requirements.
