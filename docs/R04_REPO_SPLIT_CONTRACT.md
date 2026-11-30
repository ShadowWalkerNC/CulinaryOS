# `R04` Two-Repository Split & SaaS-to-Rust Bridge Contract (`v1`)

> **Status:** Active (`R04` Reinstated by Owner Directive 2026-11-29; verified by Muse `R04b` read-only audit at `main` @ `3ef1cfb`)
> **Execution Gate:** Architecture & wire contract defined now in parallel with Phase 2; physical repo extraction runs **after** Pilot 1 (`R02b` `CulinaryOS-v1.3.2-Windows-x64.zip`) is pinned so Alley Katz delivery is never blocked.
> **Companion Docs:** [RECONSTRUCTION_EXECUTION_PLAN.md](RECONSTRUCTION_EXECUTION_PLAN.md), [RECONSTRUCTION_REGISTER.md](RECONSTRUCTION_REGISTER.md), [MASTER_BLUEPRINT.md](MASTER_BLUEPRINT.md)

---

## 1. Repository Partition Manifest

The monorepo splits into two cleanly separated repositories with unidirectional runtime trust (`culinaryos-cloud` integrates against the local Rust bridge contract; the public local repo never imports or embeds private SaaS internals or secrets). Legacy `apps/server` (Node/Hono) freezes and retires post-pilot rather than migrating as-is.

### 1.1 Applications (`apps/*`)

| Workspace | Repo 1: `culinaryos` (Public Local Rust + Client) | Repo 2: `culinaryos-cloud` (Private SaaS + Marketing) | Disposition / Notes |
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
| `apps/mobile` (`mobile/` at root) | **Default YES** *(Owner overrideable)* | — | Expo companion defaults to Repo 1 (LAN-paired); revisit only if moved to cloud consumer portal. |
| `apps/web` | — | **YES** | Guest/storefront QR portal (Vite `:5176`). Sever 7 `workspace:*` deps (`apps/web/package.json:13-19`) + desktop `/menu` mount. |
| `apps/marketing` | — | **YES** | Next.js 15 marketing site + `/studio` (`:5179`). Zero `workspace:*` deps today. |
| `apps/customer-web` | — | **YES** | Consumer ordering/loyalty boundary stub (`foundation.boundary.json`; verify before extraction). |
| `apps/recipeos` | — | **YES** | RecipeOS Next.js + Supabase SSR cloud vault. |
| `apps/server` | — | — | **FREEZE / RETIRE Post-Pilot (`Stage 3.2`).** Do NOT extract to either repo as-is; post-pilot multi-terminal & cloud authority converges on Rust `packages/native/src/site.rs` + `packages/db/migrations/001–009`. |

### 1.2 Packages, Services & Root Directories

| Path | Disposition | Notes & Cross-Boundary Cuts Required |
|---|---|---|
| `packages/native` | **Repo 1 (`culinaryos`)** | Core Rust server (`standalone.rs`, `site.rs`, `cloud_bridge.rs`, `local_store.rs`, `enrollment.rs`, `payment_session.rs`, `pin_verifier.rs`), `publish = false`. |
| `packages/hardware` (`daemon/` + `src/`) | **Repo 1 (`culinaryos`)** | ESC/POS driver lib + Raspberry Pi 5 edge daemon (`Cargo.toml` standalone). |
| `packages/db` (`migrations/001–009`) | **Repo 1 (`culinaryos`)** | Fresh PostgreSQL schema + native pairing (`issue_native_pairing` / `redeem_native_pairing` in `009`) consumed by `site.rs`. Zero Supabase constructs. |
| 10 calculation engines (`accounting`, `commissary`, `food-cost`, `forecast`, `gastronomy`, `labor`, `loyalty`, `prep`, `ratio`, `waste`) | **Repo 1 (`culinaryos`)** | Deterministic local/shared engines. Note `apps/server` imports them until retired. |
| `packages/shared`, `ui`, `config`, `types`, `contracts`, `events`, `event-bus`, `auth`, `display` | **Repo 1 (`culinaryos`) / Sever Cross-Repo Imports** | Never use pnpm `workspace:*` across repos post-split. Repo 2 (`apps/web`) currently imports `config`, `pdf-tools`, `seo-tools`, `shared`, `template-engine`, `types`, `ui` — vendor/snapshot or publish versioned packages first. Split `packages/shared/src/api-client.ts` local vs SaaS URL handling (`VITE_API_URL`, `VITE_TENANT_ID`). |
| `packages/recipes`, `pdf-tools`, `seo-tools`, `asset-tools`, `template-engine` | **Split / Version by Consumer** | Repo 1 keeps local copies needed by `apps/{kitchenkit,display,pos,admin}`; Repo 2 (`apps/web`) vendors or pins its required build artifacts without depending on Repo 1 checkout paths. |
| `packages/sdk` | **Open Default: Versioned Client Package** | Owner decision at PR-5: publish/version cleanly for Repo 1 & Repo 2 consumers or house source in Repo 1 and consume versioned artifact in Repo 2. |
| `packages/agent-center`, `packages/intelligence` | **Repo 1 (local-scoped `R05e`, off by default)** | Cloud SaaS autopilot orchestration & multi-tenant scheduling live in **Repo 2**. All AI stays off-by-default with `ai_prompt_log`. |
| `packages/cloud-bridge-server` | **Repo 2 (`culinaryos-cloud`)** | SaaS-side grant issuer, delta sync vault, online-order relay, application-fee calculator (`src/index.mjs`). |
| `cli/` | **Repo 1 (`culinaryos`)** | All CLI groups stay in Repo 1; `cli/src/commands/cloud.ts` targets the versioned SaaS bridge contract (`v1`). |
| `mcp/` | **Split by Target** | Local operational MCP servers -> Repo 1; `post-pilot-server.py` & `marketing-python/` -> Repo 2. |
| `services/marketing-python/`, `supabase/` (`V1–V21`) | **Repo 2 (`culinaryos-cloud`)** | **NEVER** include `supabase/migrations/V1–V21` in Repo 1. |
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

- **Current flaw:** `cloud_bridge.rs:70-100` (`sign_entitlement_payload` / verify) uses **symmetric HMAC-SHA256** (`saas_signing_secret`) stored in `InnerState.saas_signing_secret` (`standalone.rs:35`), falling back to a hardcoded string in `apps/desktop/src-tauri/src/main.rs:285-286` (`"6a2693..."`) and matched in `packages/cloud-bridge-server/src/index.mjs:68-108`. Worse, `POST /v1/cloud/demo-enroll` (`standalone.rs:1147-1189`) **self-signs** `saas_pro` grants locally using the local secret copy. In an open-source/distributed Rust binary (`culinaryos`), any extracted symmetric key lets a caller forge arbitrary entitlements.
- **Minimal Ponytail Replacement (Asymmetric Ed25519):** Keep all existing bridge structs and offline-grace behavior; add **one** crate (`ed25519-dalek`) to `packages/native/Cargo.toml`.
  - **Repo 2 (`culinaryos-cloud`)** holds the private Ed25519 signing key strictly in server secrets and emits `keyId` + Ed25519 `signatureHex` (or base64) over canonical serialized `SaasEntitlementPayload_v1`.
  - **Repo 1 (`culinaryos`)** embeds only pinned **public verifying key(s)** indexed by `keyId` (supporting overlapping keys during rotation for `offlineGraceSeconds`). Zero signing secrets ever ship inside Repo 1.
  - Disable `/v1/cloud/demo-enroll` in production release builds (or restrict non-dev tokens to `demo_local_only` rejected by production SaaS receivers).
- **`site.rs` Boundary:** `packages/native/src/site.rs` is the multi-terminal LAN/PG authority (`culinaryos_app` role + `001–009`) and has zero `cloud_bridge.rs` wiring today. Post-pilot (`Stage 3.2`), cloud grant/sync logic either ports cleanly into `site.rs` behind authenticated device/manager sessions or runs via a scoped sync worker — never attach unauthenticated `/v1/cloud/*` handlers to the multi-terminal store.

### 2.2 Versioned Wire Flows (`contractVersion: 1`, JSON `camelCase`)

**Global Invariants:**
- All payloads include `contractVersion: 1`; timestamps in Unix seconds (`u64`); money strictly in integer cents (`i64`); zero PAN/CVV anywhere (Stripe Terminal SDK only).
- Grant-bearing responses use `Cache-Control: no-store`.
- Local autonomy is non-negotiable: expired/revoked/unreachable SaaS returns `402 SAAS_GRANT_EXPIRED` or addon errors **only** on cloud-bridge operations while local POS, KDS, cash settlement, drawer, and Z-report paths remain 100% operational.

1. **Grant Issuance & Offline-Grace Refresh (`Repo 2` SaaS -> `Repo 1` Rust)**
   - SaaS endpoints: `POST /v1/cloud/grants/issue` (authenticated tenant Admin) & `POST /v1/cloud/grants/refresh` (bearer prior grant + `siteId`).
   - Payload `SignedSaasGrant_v1`: `{ contractVersion: 1, keyId, payload: { grantId, customerId, siteId, planTier, addons[], cloudEndpoint, issuedAtUnix, expiresAtUnix, offlineGraceSeconds }, signatureHex }`.
   - Rust verifies Ed25519 signature against `pinned_pubkeys[keyId]`, checks `payload.siteId == local.site_id` (`WrongSite`), and checks `now <= expiresAtUnix + offlineGraceSeconds` (`GrantExpired` -> `402`).

2. **Idempotent Outbox Delta Push (`Repo 1` Rust -> `Repo 2` SaaS)**
   - SaaS endpoint: `POST /v1/cloud/sync` (Bearer active grant, requires `CLOUD_STORAGE_SYNC` addon).
   - Body `CloudSyncEnvelope_v1`: `{ contractVersion: 1, batchId: "sync-<32hex>", siteId, customerId, eventCount, payloadSha256, events[] }`.
   - SaaS verifies grant signature, `customerId == grant.customerId` (`CROSS_TENANT_DENIED`), recomputes `SHA-256(events)` (`422 PAYLOAD_CHECKSUM_MISMATCH`), and enforces **first-write-wins idempotency** on `batchId` -> `200 { batchId, storedEventsCount, deduplicated }`.

3. **Menu & Config Snapshot Pull (`Repo 2` SaaS -> `Repo 1` Rust — Additive)**
   - SaaS endpoint: `GET /v1/menu/snapshot?since=<unix>&siteId=<uuid>` (Bearer active grant).
   - Response: `{ contractVersion: 1, snapshotId, issuedAt, baseSince, items: [{ menuItemId, name, priceCents, station, available, revision }], removedIds: [], dayparts?, contentSha256 }`.
   - Rust applies changes atomically only after `contentSha256` verification, retains last good snapshot on failure, and logs `snapshotId` in outbox for audit.

4. **Inbound Online-Order Relay (`Repo 2` SaaS -> `Repo 1` Rust `/v1/cloud/inbound-orders`)**
   - Fixes current gap where `cloud_inbound_order` (`standalone.rs:1201-1218`) accepts unauthenticated local calls.
   - Request requires SaaS-issued Bearer relay token bound to `siteId` + active grant + `ONLINE_ORDERING_BRIDGE` addon:
     `{ contractVersion: 1, externalOrderId, idempotencyKey, customerName, fulfillmentMode, placedAtUnix, items: [{ menuItemId, quantity }] }`.
   - Rust enforces first-write-wins dedupe per `externalOrderId` -> returns existing order (`200`/`201`) on identical retry, `409 CONFLICT` on mismatched retry payload, `422 INVALID_INPUT` on unknown `menuItemId` or non-positive qty, reprices authoritatively from local menu cents (never trusts caller prices), sets `order_id = "online-<external>"` (`seat=1, course=1`), and dispatches KDS tickets in the same atomic transaction.

---

## 3. Security, Secret & License Boundary Checklist

Must **NEVER** be committed to or bundled inside **Repo 1 (`culinaryos`)**:

- `SUPABASE_SERVICE_ROLE_KEY` and production `SUPABASE_URL` / server policies (`supabase/migrations/V1–V21`, especially `V10`, `V16–V21`, and `apps/server` `adminSupabase`).
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_BILLING_WEBHOOK_SECRET`, Stripe Connect platform credentials, and `STRIPE_PRICE_*` SaaS SKUs.
- Private Ed25519 grant signing keys, legacy HMAC `CULINARYOS_SAAS_SIGNING_SECRET` / `main.rs:285-286` fallback, and `cloud_bridge.rs:232` production-looking test key string (rename to clear `TEST_ONLY_*` and restrict to unit tests).
- `ANTHROPIC_API_KEY`, `AXOMAI_API_KEY`, `RECIPEOS_JWT_SECRET`, `RECIPEOS_MCP_URL` bridge credentials, `INTERNAL_API_KEY` / `DEVICE_API_KEY` server tenant bindings.
- Distribution signing keys (Android keystore, Apple/TestFlight certs) and `dist-installer/*.zip`.
- Unvetted third-party or clinical assets: keep ShorelineOps (HIPAA/clinical) strictly out; audit MIT compatibility of absorbed satellites (`KitchenKit`, `RecipeOS`, `CulinaryOps`, `Post-Pilot`, `Plated`, `RestRevive-AI`, `culinaryos-kitchen-tools`, `Joes-Tacos`, `Benjamins`); keep gitignored binary CAD exports (`docs/hardware/**/exports/*.{3mf,step,stl,pdf,png}`) and `.pyc` files out of public VCS unless explicitly licensed; scrub root `.env`, test DB cluster directories, `dev-dist/`, and scratch outputs.

---

## 4. Non-Destructive Split Execution Sequence (Runs Post-`v1.3.2` Pin)

Every step is PR-sized and reversible without rewriting `main` history:

1. **PR-1 (`3.0a` Contract — Complete in this doc):** Land `docs/R04_REPO_SPLIT_CONTRACT.md` + JSON fixture schemas (`SignedSaasGrant_v1`, `CloudSyncEnvelope_v1`).
2. **PR-2 (`3.0b` Asymmetric Auth Compatibility):** Add `ed25519-dalek` to `packages/native/Cargo.toml`, add `keyId` + `contractVersion`, verify Ed25519 + legacy HMAC during transition window in `culinaryos`, mint Ed25519 in `packages/cloud-bridge-server`. Remove HMAC verification and production `demo-enroll` self-signing in a separate follow-up PR only after verification (`cargo test --locked --offline -p culinaryos-native` & `saas-cloud-bridge` suite).
3. **PR-3 (`3.0c` Relay Auth & Sync Dedupe):** Authenticate `POST /v1/cloud/inbound-orders`, enforce `externalOrderId` dedupe + `422` item validation, verify SaaS `POST /v1/cloud/sync` `batchId` dedupe & checksum checks.
4. **PR-4 (`3.0d` Additive Snapshot Pull):** Implement SaaS `GET /v1/menu/snapshot` + atomic Rust snapshot application without touching Pilot-1 cash/KDS routes.
5. **PR-5 (`3.0e` Workspace & Asset Decoupling):** Remove `/menu` -> `apps/web/dist` mount in `apps/desktop/src-tauri/src/main.rs`, cut `@culinaryos/db` from `apps/kds`, replace cross-repo `workspace:*` references in `apps/web`, split `pnpm-workspace.yaml` / `turbo.json` / `docker-compose.yml` / `.github/workflows`.
6. **PR-6 (`3.0f` Scratch Split Rehearsal):** Test `git subtree split` (or `git filter-repo` in a disposable clone) targeting `culinaryos` + `culinaryos-cloud` preserving commit attribution; prove clean `cargo build --locked --offline`, `cargo test --locked --offline`, `culinaryos-desktop --self-test`, `pnpm run typecheck`, and `pnpm build` independently in **each** split checkout.
7. **PR-7 (`3.0g` Cutover & Verification):** Execute push after Pilot 1 `v1.3.2` + Station-1 checklist completion. Verify Repo 1 runs 100% offline (expired/absent SaaS -> `402` only on cloud endpoints, POS/KDS/cash/Z-report green) and Repo 2 builds with zero Rust toolchain dependency.

**Open Owner Defaults (Overridable before PR-5/PR-6):** `mobile/` + `apps/mobile` -> Repo 1; `packages/sdk` -> source in Repo 1, consumed as versioned artifact in Repo 2; Ed25519 `keyId` rotation ownership -> Operator (`ShadowWalkerNC`).
