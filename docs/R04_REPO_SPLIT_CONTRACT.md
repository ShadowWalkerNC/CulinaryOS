# `R04` Two-Repository Split & SaaS-to-Rust Bridge Contract (`v1`)

> **Status:** Active (`R04` Reinstated by Owner Directive 2026-11-29; verified by Muse `R04b` read-only audit at `main` @ `3ef1cfb`)
> **Execution Gate:** Phase 3.0 prepares the architecture and wire contract. Physical extraction (PR-7) and the R03 native GUI remain gated on Deliverable 12 owner sign-off. The Alley Katz Pilot 1 (`R02b` `CulinaryOS-v1.3.2-Windows-x64.zip`) release stays pinned.
> **Companion Docs:** [RECONSTRUCTION_EXECUTION_PLAN.md](RECONSTRUCTION_EXECUTION_PLAN.md), [RECONSTRUCTION_REGISTER.md](RECONSTRUCTION_REGISTER.md), [MASTER_BLUEPRINT.md](MASTER_BLUEPRINT.md)

---

## 1. Repository Partition Manifest

The monorepo splits into two cleanly separated repositories with unidirectional runtime trust (`culinaryos-saas` integrates against the local Rust bridge contract; the public local repo never imports or embeds private SaaS internals or secrets). Legacy `apps/server` (Node/Hono) freezes and retires post-pilot rather than migrating as-is.

### 1.1 Applications (`apps/*`)

| Workspace | Repo 1: `culinaryos-local` (Public Local Rust + Client) | Repo 2: `culinaryos-saas` (Private SaaS + Marketing) | Disposition / Notes |
|---|---|---|---|
| `apps/pos` | **YES** | — | Pilot-1 POS terminal (Vite `:5172`). Keeps `VITE_API_URL`; intra-repo `@culinaryos/*` workspace deps stay in Repo 1. |
| `apps/kds` | **YES** | — | Kitchen Display Station (Vite `:5173`). Sever direct `@culinaryos/db` browser dependency. |
| `apps/admin` | **YES** | — | Local back-office (Vite `:5174`). |
| `apps/desktop` + `apps/desktop/src-tauri` | **YES** | — | Desktop shell (`:5180`) + Axum/`msedge --app` Rust binary (`culinaryos-desktop`). Must sever `/menu` bundle mount of `apps/web/dist` (`main.rs:296-340`, line `303`). |
| `apps/display` | **YES** | — | 10-ft TV web display (`:5181`). |
| `apps/ops` | **YES** | — | Local BOH ops views (`:5177`). |
| `apps/kitchenkit` | **YES** | — | Local prep & recipe scaling (`:5175`). |
| `apps/android-tv` | **YES** | — | Android TV kiosk APK (`MainActivity.kt`), LAN-paired. Keep release signing keys out of public repo. |
| `apps/CulinaryOSHandheld` | **YES** | — | Native Swift/`xtool` iOS tableside app. |
| `apps/mobile` (`mobile/` at root) | **YES** | — | LAN-paired Expo companion lives in Repo 1 (`culinaryos-local`). |
| `apps/web` | — | **YES** | Guest/storefront QR portal (Vite `:5176`). Sever 7 `workspace:*` deps (`apps/web/package.json:13-19`) + desktop `/menu` mount. |
| `apps/marketing` | — | **YES** | Next.js 15 marketing site + `/studio` (`:5179`). Zero `workspace:*` deps today. |
| `apps/customer-web` | — | **YES** | Consumer ordering/loyalty boundary stub (`foundation.boundary.json`; verify before extraction). |
| `apps/recipeos` | — | **YES** | RecipeOS Next.js + Supabase SSR cloud vault. |
| `apps/server` | — | — | **FREEZE / RETIRE Post-Pilot (`Stage 3.2`).** Do NOT extract to either repo as-is; post-pilot multi-terminal & cloud authority converges on Rust `packages/native/src/site.rs` + `packages/db/migrations/001–009`. |

### 1.2 Packages, Services & Root Directories

| Path | Disposition | Notes & Cross-Boundary Cuts Required |
|---|---|---|
| `packages/native` | **Repo 1 (`culinaryos-local`)** | Core Rust server (`standalone.rs`, `site.rs`, `cloud_bridge.rs`, `local_store.rs`, `enrollment.rs`, `payment_session.rs`, `pin_verifier.rs`), `publish = false`. |
| `packages/hardware` (`daemon/` + `src/`) | **Repo 1 (`culinaryos-local`)** | ESC/POS driver lib + Raspberry Pi 5 edge daemon (`Cargo.toml` standalone). |
| `packages/db` (`migrations/001–009`) | **Repo 1 (`culinaryos-local`)** | Fresh PostgreSQL schema + native pairing (`issue_native_pairing` / `redeem_native_pairing` in `009`) consumed by `site.rs`. Zero Supabase constructs. |
| 10 calculation engines (`accounting`, `commissary`, `food-cost`, `forecast`, `gastronomy`, `labor`, `loyalty`, `prep`, `ratio`, `waste`) | **Repo 1 (`culinaryos-local`)** | Deterministic local/shared engines. Note `apps/server` imports them until retired. |
| `packages/shared`, `ui`, `config`, `types`, `contracts`, `events`, `event-bus`, `auth`, `display` | **Repo 1 (`culinaryos-local`) / Sever Cross-Repo Imports** | Never use pnpm `workspace:*` across repos post-split. Repo 2 (`apps/web`) currently imports `config`, `pdf-tools`, `seo-tools`, `shared`, `template-engine`, `types`, `ui` — vendor/snapshot or publish versioned packages first. Split `packages/shared/src/api-client.ts` local vs SaaS URL handling (`VITE_API_URL`, `VITE_TENANT_ID`). |
| `packages/recipes`, `pdf-tools`, `seo-tools`, `asset-tools`, `template-engine` | **Split / Version by Consumer** | Repo 1 keeps local copies needed by `apps/{kitchenkit,display,pos,admin}`; Repo 2 (`apps/web`) vendors or pins its required build artifacts without depending on Repo 1 checkout paths. |
| `packages/sdk` | **Repo 1 source** | Repo 2 consumes a published, pinned versioned artifact. |
| `packages/agent-center`, `packages/intelligence` | **Repo 1 (local-scoped `R05e`, off by default)** | Cloud SaaS autopilot orchestration & multi-tenant scheduling live in **Repo 2**. All AI stays off-by-default with `ai_prompt_log`. |
| `packages/cloud-bridge-server` | **Repo 2 (`culinaryos-saas`)** | SaaS-side grant issuer, delta sync vault, online-order relay, application-fee calculator (`src/index.mjs`). |
| `cli/` | **Repo 1 (`culinaryos-local`)** | All CLI groups stay in Repo 1; `cli/src/commands/cloud.ts` targets the versioned SaaS bridge contract (`v1`). |
| `mcp/` | **Split by Target** | Local operational MCP servers -> Repo 1; `post-pilot-server.py` & `marketing-python/` -> Repo 2. |
| `services/marketing-python/`, `supabase/` (`V1–V21`) | **Repo 2 (`culinaryos-saas`)** | **NEVER** include `supabase/migrations/V1–V21` in Repo 1. |
| `pnpm-workspace.yaml`, `turbo.json`, `docker-compose.yml`, `.github/` | **Per-Repo Split Files** | Replace root workspace/Turbo/Compose/CI files with clean independent configs per repo (`apps/server` Dockerfiles retire post-pilot; Rust Cargo workspace remains wholly in Repo 1). |
| `docs/`, `scripts/`, `tests/` | **Split by Domain Target** | Pilot/Rust/hardware/POS-KDS docs & tests -> Repo 1; SaaS/pricing/Stripe/marketing docs & tests -> Repo 2; keep canonical plan/register/ledger mirrored during transition. |
| `dist-installer/CulinaryOS-v1.3.1-Windows-x64.zip` | **Historical Artifact Only** | Do NOT rebuild or redistribute (`paid_cents = 0` defect documented in `RECONSTRUCTION_REGISTER.md`). |

### 1.3 Sharpest Cross-Boundary Couplings Currently in Monorepo

1. `apps/desktop/src-tauri/src/main.rs:296-340` (`main.rs:303`): mounts `apps/web/dist` at `/menu` inside the local Rust desktop binary — remove `/menu` from Repo 1 binary or decouple behind explicit versioned static bundle.
2. `apps/web/package.json:13-19`: 7 `workspace:*` references into packages moving to Repo 1 (`@culinaryos/{config,pdf-tools,seo-tools,shared,template-engine,types,ui}`).
3. `apps/kds/package.json:14-17`: depends directly on `@culinaryos/db` — sever from browser bundle so PG/Supabase server tooling never leaks client-side.
4. `packages/shared/src/api-client.ts:5-58`: couples `VITE_API_URL` / `VITE_TENANT_ID` resolution across local LAN vs cloud origins (`docker-compose.yml`, `cli`, `display-client`).
5. `pnpm-workspace.yaml:1-6` + `turbo.json` + `apps/admin`/`apps/web`/`apps/server` build scripts calling `pnpm --filter @culinaryos/config build`, plus `apps/server/package.json` `dev:rust`/`build:rust` shelling to `cargo -p culinaryos-native`.

---

## 2. SaaS <-> Rust Local Connection Contract (`v1`)

### 2.1 Critical Symmetric-Secret Audit Finding (`packages/native/src/cloud_bridge.rs`)

- **Pre-PR-2 finding:** The standalone verifier previously used symmetric HMAC-SHA256 with a bundled fallback shared across the desktop and SaaS. The workstation could use that fallback to self-sign a `saas_pro` grant via `POST /v1/cloud/demo-enroll`. Anyone who recovered the symmetric key from a distributed binary could forge entitlements. PR-2 removed the bundled fallbacks and disabled release-mode self-signing.
- **Minimal Ponytail Replacement (Asymmetric Ed25519):** Keep all existing bridge structs and offline-grace behavior; add **one** crate (`ring` 0.17, already in the offline Cargo cache) to `packages/native/Cargo.toml`.
  - **Repo 2 (`culinaryos-saas`)** holds the private Ed25519 signing key strictly in server secrets and emits `keyId` + Ed25519 `signatureHex` (or base64) over canonical serialized `SaasEntitlementPayload_v1`.
  - **Repo 1 (`culinaryos-local`)** embeds only pinned **public verifying key(s)** indexed by `keyId` (supporting overlapping keys during rotation for `offlineGraceSeconds`). Zero signing secrets ever ship inside Repo 1.
  - Standalone loads `CULINARYOS_SAAS_ED25519_PUBKEYS` from a JSON map or comma-separated `keyId=hex64` entries. Pin the keys through trusted operator configuration. The SaaS `GET /v1/cloud/public-keys` response provides public inventory for operator review and rotation.
  - SaaS signing uses Node 22 with `CULINARYOS_SAAS_ED25519_KEY_ID` and `CULINARYOS_SAAS_ED25519_PRIVATE_KEY` (PEM). Its optional `CULINARYOS_SAAS_ED25519_PUBKEYS` JSON map retains previous public keys during their grant grace periods. `ShadowWalkerNC` owns rotation approval and the trust root.
  - Ed25519 signs UTF-8 `culinaryos:grant:v1:<keyId>:<canonical JSON payload>`, with payload fields in wire order and sorted unique add-ons. Presence of `keyId` selects Ed25519 exclusively. An explicitly configured `CULINARYOS_SAAS_SIGNING_SECRET` enables legacy HMAC during transition.
  - Release builds disable `/v1/cloud/demo-enroll` and self-signed enrollment at setup. Debug builds require explicit `CULINARYOS_DEV_CLOUD_DEMO=1` and a transition secret.
- **`site.rs` Boundary:** `packages/native/src/site.rs` is the multi-terminal LAN/PG authority (`culinaryos_app` role + `001–009`) and has zero `cloud_bridge.rs` wiring today. Post-pilot (`Stage 3.2`), cloud grant/sync logic either ports cleanly into `site.rs` behind authenticated device/manager sessions or runs via a scoped sync worker — never attach unauthenticated `/v1/cloud/*` handlers to the multi-terminal store.

### 2.2 Versioned Wire Flows (`contractVersion: 1`, JSON `camelCase`)

**Global Invariants:**
- All payloads include `contractVersion: 1`; timestamps in Unix seconds (`u64`); money strictly in integer cents (`i64`); zero PAN/CVV anywhere (Stripe Terminal SDK only).
- Grant-bearing responses use `Cache-Control: no-store`.
- Local autonomy is non-negotiable: expired/revoked/unreachable SaaS returns `402 SAAS_GRANT_EXPIRED` or addon errors **only** on cloud-bridge operations while local POS, KDS, cash settlement, drawer, and Z-report paths remain 100% operational.

1. **Grant Issuance & Offline-Grace Refresh (`Repo 2` SaaS -> `Repo 1` Rust)**
   - SaaS issuance uses `POST /v1/cloud/grants/issue` or `POST /v1/cloud/issue-grant` and requires `X-SaaS-Admin-Key` matching `CULINARYOS_SAAS_ADMIN_KEY`. Tenant-admin identity integration and `POST /v1/cloud/grants/refresh` remain follow-up work.
   - Payload `SignedSaasGrant_v1`: `{ contractVersion: 1, keyId, payload: { grantId, customerId, siteId, planTier, addons[], cloudEndpoint, issuedAtUnix, expiresAtUnix, offlineGraceSeconds }, signatureHex }`.
   - Rust verifies Ed25519 signature against `pinned_pubkeys[keyId]`, checks `payload.siteId == local.site_id` (`WrongSite`), and checks `now <= expiresAtUnix + offlineGraceSeconds` (`GrantExpired` -> `402`).

2. **Idempotent Outbox Delta Push (`Repo 1` Rust -> `Repo 2` SaaS)**
   - SaaS endpoint: `POST /v1/cloud/sync` (Bearer base64url-encoded signed grant JSON, requires `CLOUD_STORAGE_SYNC` addon). The original `/v1/cloud/storage/ingest` body format remains available.
   - Body `CloudSyncEnvelope_v1`: `{ contractVersion: 1, batchId: "sync-<32hex>", siteId, customerId, eventCount, payloadSha256, events[] }`.
   - SaaS verifies grant signature, `customerId == grant.customerId` (`CROSS_TENANT_DENIED`), recomputes `SHA-256(events)` (`422 PAYLOAD_CHECKSUM_MISMATCH`), and enforces **first-write-wins idempotency** on `batchId` -> `200 { batchId, storedEventsCount, deduplicated }` for the original payload and `409` for a different payload under that ID.

3. **Menu & Config Snapshot Pull (`Repo 2` SaaS -> `Repo 1` Rust — Additive)**
   - The SaaS publisher calls `POST /v1/menu/snapshot/publish` with `X-SaaS-Admin-Key` and `{ customerId, snapshot }`. The pull endpoint is `GET /v1/menu/snapshot?since=<unix>&siteId=<uuid>` with Bearer base64url-encoded signed grant JSON for the same site and customer and the `CLOUD_STORAGE_SYNC` addon. The SaaS returns `204` once the caller is current and `402` when the grant and its grace period have expired.
   - Snapshot wire shape is `{ contractVersion: 1, siteId, snapshotId, issuedAt, baseSince, items: [{ menuItemId, name, priceCents, station, available, revision }], removedIds, contentSha256 }`. `issuedAt` is the monotonic cursor per site, and `baseSince` is zero for a baseline or the preceding cursor for a delta. The checksum is lowercase SHA-256 of UTF-8 JSON for the item array in supplied order, with item fields in the order shown.
   - A local manager or owner submits the fetched payload to `POST /v1/menu/snapshot/apply`. The workstation validates its site, checksum, revision, and all items before committing the menu, receipt, cursor, and `menu.snapshot.applied` outbox record together. Items change through explicit upserts and removals. Other local items and existing ticket prices persist. Identical retries return the prior acknowledgment. Stale snapshots and conflicting reuse of a snapshot ID return `409`.
   - This step implements the pull and apply endpoints. A caller orchestrates the two requests. Background polling and daypart application remain follow-ups. The SaaS vault remains in-memory.

4. **Inbound Online-Order Relay (`Repo 2` SaaS -> `Repo 1` Rust `/v1/cloud/inbound-orders`)**
   - The workstation admits either a site-scoped, separately provisioned `CULINARYOS_CLOUD_RELAY_TOKEN` as a Bearer credential or a valid manager/owner `cos_sess_` Bearer session. The token path fails closed when unset. Both paths require the local site’s active `ONLINE_ORDERING_BRIDGE` grant. Site enrollment provisions separate relay tokens for each site.
   - Request shape is `{ contractVersion: 1, externalOrderId, idempotencyKey, customerName, fulfillmentMode, placedAtUnix, items: [{ menuItemId, quantity }] }`. During transition, the external ID serves as the idempotency key when clients omit `idempotencyKey`, and legacy item tuples still decode.
   - The first valid write returns `201`. Identical retries return the persisted original order and tickets with `200` and `deduplicated: true`, including across restart. A mismatched retry returns `409`. Empty items, non-positive quantities, and unknown menu IDs return `422`. Repricing uses local menu cents. Order `online-<external>`, KDS tickets, the outbox record, and the retry receipt share one atomic save.

---

## 3. Security, Secret & License Boundary Checklist

Must **NEVER** be committed to or bundled inside **Repo 1 (`culinaryos-local`)**:

- `SUPABASE_SERVICE_ROLE_KEY` and production `SUPABASE_URL` / server policies (`supabase/migrations/V1–V21`, especially `V10`, `V16–V21`, and `apps/server` `adminSupabase`).
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_BILLING_WEBHOOK_SECRET`, Stripe Connect platform credentials, and `STRIPE_PRICE_*` SaaS SKUs.
- Private Ed25519 grant signing keys and the value of any transition HMAC secret (`CULINARYOS_SAAS_SIGNING_SECRET`). Test fixtures use clearly labeled synthetic keys.
- `ANTHROPIC_API_KEY`, `AXOMAI_API_KEY`, `RECIPEOS_JWT_SECRET`, `RECIPEOS_MCP_URL` bridge credentials, `INTERNAL_API_KEY` / `DEVICE_API_KEY` server tenant bindings.
- Distribution signing keys (Android keystore, Apple/TestFlight certs) and `dist-installer/*.zip`.
- Unvetted third-party or clinical assets: keep ShorelineOps (HIPAA/clinical) strictly out; audit MIT compatibility of absorbed satellites (`KitchenKit`, `RecipeOS`, `CulinaryOps`, `Post-Pilot`, `Plated`, `RestRevive-AI`, `culinaryos-kitchen-tools`, `Joes-Tacos`, `Benjamins`); keep gitignored binary CAD exports (`docs/hardware/**/exports/*.{3mf,step,stl,pdf,png}`) and `.pyc` files out of public VCS unless explicitly licensed; scrub root `.env`, test DB cluster directories, `dev-dist/`, and scratch outputs.

---

## 4. Non-Destructive Split Execution Sequence (Runs Post-`v1.3.2` Pin)

Every step is PR-sized and reversible without rewriting `main` history:

1. **PR-1 (`3.0a` Contract — Complete in this doc):** Land `docs/R04_REPO_SPLIT_CONTRACT.md` + JSON fixture schemas (`SignedSaasGrant_v1`, `CloudSyncEnvelope_v1`).
2. **PR-2 (`3.0b` Asymmetric Auth Compatibility) implemented** at `79a79fbe3a323c990c1fdf08116cd437f1c09e39`. Rust verifies pinned Ed25519 keys with `ring`, Node issues and verifies them, and both support explicitly configured HMAC during transition. HMAC removal follows transition acceptance.
3. **PR-3 (`3.0c` Relay Auth & Sync Dedupe) implemented** at `465c854fa283bcaab27ee7a8af531293aa9645de`. The relay requires authorization, persists first-write receipts, and validates items. SaaS sync validates checksums and deduplicates batches.
4. **PR-4 (`3.0d` Additive Snapshot Pull) implemented** at `465c854fa283bcaab27ee7a8af531293aa9645de`. SaaS publication and pull are site-scoped, and Rust applies verified menu updates atomically.
5. **PR-5 (`3.0e` Workspace & Asset Decoupling):** KDS dependency removal was attempted in this documentation checkpoint. Offline pnpm exited 1 with `ERR_PNPM_NO_OFFLINE_META` on `@types/react@18.3.31` in `apps/admin`. Both KDS manifest and lockfile were restored, and KDS typecheck passed afterward. Remaining work covers the desktop `/menu` mount, cross-repo `apps/web` imports, and independent workspace, Turbo, Compose, and CI configurations.
6. **PR-6 (`3.0f` Scratch Split Rehearsal):** Test `git subtree split` (or `git filter-repo` in a disposable clone) targeting `culinaryos-local` + `culinaryos-saas` preserving commit attribution; prove clean `cargo build --locked --offline`, `cargo test --locked --offline`, `culinaryos-desktop --self-test`, `pnpm run typecheck`, and `pnpm build` independently in **each** split checkout.
7. **PR-7 (`3.0g` Cutover & Verification):** Execute cutover only after Deliverable 12 owner sign-off and the Pilot 1 `v1.3.2` Station 1 checklist. Verify Repo 1 runs 100% offline (expired/absent SaaS -> `402` only on cloud endpoints, POS/KDS/cash/Z-report green) and Repo 2 builds with zero Rust toolchain dependency.

**Locked owner defaults**

- Keep `mobile/` in Repo 1 (`culinaryos-local`).
- Keep `packages/sdk` source in Repo 1 and consume a published versioned artifact in Repo 2 (`culinaryos-saas`).
- `ShadowWalkerNC` owns the Ed25519 `keyId` rotation trust root.

Before a live cloud rollout, back up the workstation store. Applying a menu snapshot or accepting a relayed order writes new receipt fields into the checksummed store. Roll back with the pre-activation backup under owner supervision or use a forward fix that preserves new records.
