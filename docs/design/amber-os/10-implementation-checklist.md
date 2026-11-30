# Amber OS — Ordered Implementation & Verification Checklist (Deliverable 10)

> **Status:** Track B Stage B4 Canonical Verification Gate List
> **Sequencing Authority:** Aligned strictly with `docs/RECONSTRUCTION_EXECUTION_PLAN.md` (3-Phase Dual-Track Plan) and `docs/R04_REPO_SPLIT_CONTRACT.md` (`v1`).
> **Rule:** Never weaken a test or bypass a gate to turn CI green. Every stage below must record explicit command evidence and independent Muse T3 verification before advancing.

---

## Gate 1 — Pilot 1 (`R02b` `v1.3.2`) Handoff Prerequisites (Track A Phase 2)

> **Scope Boundary:** Pilot 1 (Alley Katz Station 1, Issue #18) remains on the frozen `"CulinaryOS"` React SPAs + Rust `packages/native/src/standalone.rs` / `local_store.rs`. Zero Amber OS rebranding or `R03` Rust GUI code enters Gate 1.

### 1.1 Stage 2.1 — Auth, PIN Concurrency & CORS Hardening (`M2`)
- [ ] Extract unified lock-free `verify_pin_off_lock` (`PIN_LOGIN_VERIFY_SEMAPHORE = Semaphore::new(2)` + `tokio::task::spawn_blocking` + per-client 5-fail/30s `429 PIN_RETRY_LIMIT` backoff) across all 6 PIN verification sites (`standalone.rs`, `local_store.rs`).
- [ ] Fix `finish_pin_login` `409 Conflict` race condition under concurrent logins.
- [ ] Require verified `manager_pin` on `cash_comp_handler` (close optional-PIN bypass).
- [ ] Drop hardcoded `"1234"` default in `auth_device_token_handler` and retire non-expiring `rust-demo-*` tokens in favor of expiring `cos_sess_*` sessions.
- [ ] Auth-protect `GET /v1/admin/staff` and tighten localhost / desktop launcher CORS allowlist.
- [ ] Verify negative auth, lockout, factory-PIN denial, and CORS tests pass via `cargo test --locked --offline -p culinaryos-native`.

### 1.2 Stage 2.2 — Honest TCP `:9100` Hardware, `501` Gates & `CheckoutView` Fallback (`M2`)
- [ ] Return explicit `501 NOT_IMPLEMENTED` on non-pilot / incomplete routes (`/v1/payments/capture`, `/v1/payments/refund`, webhooks, `/v1/talent/*`, `/v1/jobs`).
- [ ] Replace simulated `ok: true` print/drawer stubs in `standalone.rs` with real `TcpStream` `:9100` transport, explicit `loopback` test mode, honest `unavailable` status, and `uncertain` timeout tracking (auto re-kick blocked).
- [ ] Remove silent `.catch(() => {})` drawer-kick error swallowing in `apps/pos/src/views/CheckoutView.tsx` and render the explicit **Manual Cash Drawer Fallback** paid banner (`!kicked` state) while preserving settled cash receipts.
- [ ] Confirm `CheckoutView.tsx` `isSeatPreview` guard cleanly separates read-only seat preview (`Show All Seats` banner) from authoritative whole-check cash settlement.
- [ ] Prove real TCP `:9100` / `loopback` / `unavailable` behavior in automated Rust and Node drawer tests.

### 1.3 Stage 2.3–2.4 — Muse T3 Audit, Pinned `v1.3.2` Package & E2E Proof
- [ ] Independent **Muse T3 security & isolation audit** completes over `packages/native/src/{standalone,local_store,pin_verifier}.rs` and `CheckoutView.tsx` with **0 open `BLOCKER`s**.
- [ ] Harden `scripts/build-windows-installer.ps1`: preserve historical `dist-installer/CulinaryOS-v1.3.1-Windows-x64.zip` untouched, reject dirty git worktree, embed git commit SHA in binary and `/ready`, bump version to `1.3.2`.
- [ ] Build pinned `CulinaryOS-v1.3.2-Windows-x64.zip` from clean `main`.
- [ ] Pass all automated verification commands on Windows:
  - `cargo test --locked --offline -p culinaryos-native`
  - `cargo check --locked --offline --workspace`
  - `pnpm run typecheck`
  - `node ./scripts/run-all-tests.cjs`
  - `scn-001-browser.cjs` (whole-check cash, Z-report close, manual-drawer fallback assertions)
  - `culinaryos-desktop --self-test`
  - `culinary doctor security` and `culinary doctor ui` (Gate 3)
- [ ] Deliver and complete the Alley Katz Station 1 physical rehearsal checklist (printer `:9100`, 24V RJ12 drawer kick, manual key fallback, cash Z-report close).

---

## Gate 2 — `R04` Two-Repository Split Execution Gates (`PR-1..PR-7`)

> **Execution Timing:** Runs strictly **after** Pilot 1 (`v1.3.2`) is pinned (`docs/R04_REPO_SPLIT_CONTRACT.md` §4). Every PR is reversible without rewriting `main` history.

- [ ] **PR-1 (`3.0a` Contract):** `docs/R04_REPO_SPLIT_CONTRACT.md` + canonical JSON fixture schemas (`SignedSaasGrant_v1`, `CloudSyncEnvelope_v1`) reviewed and approved.
- [ ] **PR-2 (`3.0b` Asymmetric Auth Compatibility):**
  - Add `ed25519-dalek` to `packages/native/Cargo.toml`; add `keyId` and `contractVersion: 1` to grant payloads.
  - Embed **only** pinned Ed25519 public verifying key(s) in **Repo 1 (`culinaryos`)**; mint Ed25519 signatures strictly in **Repo 2 (`packages/cloud-bridge-server`)**.
  - Transition window passes `cargo test --locked --offline -p culinaryos-native` and `saas-cloud-bridge` suite; follow-up PR removes legacy HMAC `saas_signing_secret` (`main.rs:285-286` fallback), renames test keys to `TEST_ONLY_*`, and disables production `/v1/cloud/demo-enroll` self-signing.
- [ ] **PR-3 (`3.0c` Relay Auth & Sync Dedupe):**
  - Authenticate `POST /v1/cloud/inbound-orders` with site-scoped Bearer relay token + `ONLINE_ORDERING_BRIDGE` addon; enforce first-write-wins `externalOrderId` dedupe (`200`/`201` identical retry, `409` conflict, `422` invalid item/qty) and authoritative local menu cent repricing.
  - Verify SaaS `POST /v1/cloud/sync` enforces Ed25519 grant, `customerId` match (`CROSS_TENANT_DENIED`), `SHA-256(events)` check (`422 PAYLOAD_CHECKSUM_MISMATCH`), and `batchId` first-write-wins idempotency.
- [ ] **PR-4 (`3.0d` Additive Snapshot Pull):** Implement `GET /v1/menu/snapshot?since=<unix>&siteId=<uuid>` with atomic `contentSha256` verification and rollback retention on failure, without altering Pilot-1 cash/KDS routes.
- [ ] **PR-5 (`3.0e` Workspace & Asset Decoupling):**
  - Sever `/menu` -> `apps/web/dist` static mount in `apps/desktop/src-tauri/src/main.rs:296-340` (`line 303`).
  - Cut direct `@culinaryos/db` browser dependency from `apps/kds/package.json:14-17`.
  - Replace all 7 cross-repo `workspace:*` references in `apps/web/package.json:13-19` with clean vendored/versioned packages; split `packages/shared/src/api-client.ts` local vs SaaS origins.
  - Split `pnpm-workspace.yaml`, `turbo.json`, `docker-compose.yml`, and `.github/workflows` per target repository; confirm owner defaults (`apps/mobile`, `packages/sdk`, `keyId` rotation).
- [ ] **PR-6 (`3.0f` Disposable-Clone Split Rehearsal):** (disposable clones; not the design-staging workspace)
  - Rehearse non-destructive split in disposable clones for `culinaryos` (Repo 1) and `culinaryos-cloud` (Repo 2) preserving commit attribution.
  - Prove clean independent builds: Repo 1 passes `cargo build --locked --offline`, `cargo test --locked --offline`, `culinaryos-desktop --self-test`, `pnpm run typecheck`, `pnpm build`; Repo 2 passes `pnpm run typecheck` and `pnpm build` with **zero Rust toolchain dependency**.
  - Pass full secret & license audit (`gitleaks` clean; zero `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `ANTHROPIC_API_KEY`, Ed25519 private keys, Android/Apple signing certs, `supabase/migrations/V1–V21`, `dist-installer/*.zip`, or unvetted CAD binaries in Repo 1).
- [ ] **PR-7 (`3.0g` Cutover & Autonomy Verification):**
  - Execute repository split cutover after Pilot 1 `v1.3.2` + Station-1 checklist completion.
  - Prove Repo 1 runs **100% offline**: expired/revoked/unreachable SaaS returns `402 SAAS_GRANT_EXPIRED` **only** on `/v1/cloud/*` bridge endpoints while local POS, KDS, cash settlement, drawer, and Z-report remain green.

---

## Gate 3 — Deterministic `culinary doctor ui` Validation Criteria (Track B Gap 3)

> **Target File:** `cli/src/commands/system.ts` (`culinary doctor ui` / `culinary system doctor ui`). Must validate **both** frozen Pilot-1 React guardrails and Amber OS `tokens.json` parity without imposing React/CSS assumptions on native Rust `R03`.

- [ ] **Remove All `ok: true` Stubs:** Eliminate every placeholder or hardcoded passing check in `culinary doctor ui`; every check must execute real file/AST/token assertions and return non-zero exit code on failure.
- [ ] **Amber OS `tokens.json` Mathematical Parity Checks:**
  - Validate `docs/design/amber-os/tokens.json` parses cleanly with `schemaVersion === "1.0.0"`.
  - Recompute sRGB ↔ OKLCH roundtrip for every token across `light`, `dark`, `kds_high_contrast`, and `industryThemes` (`0`-delta channel match).
  - Recompute WCAG 2.1 contrast ratio for every entry in `tokens.json#contrastPairs`: assert `>= 4.5:1` for `light`/`dark` text, `>= 3.0:1` for `light`/`dark` `borderStrong`, and `>= 7.0:1` for **all** `kds_high_contrast` pairs (note: `light`/`dark` modal borders on `surfaceElevated` `#64748B` in Deliverable 6 are visual-only prototype styling outside `tokens.json#contrastPairs`).
  - Assert **M3.1 Surface Gate:** `kds_high_contrast.borderStrong` (`#98A6BA`) is explicitly paired only with `canvas`, `surface`, and `surfaceSubtle` — fail if paired with `surfaceElevated` (`#1C2331`, `6.37:1 < 7.0:1`).
  - Assert `accentPrimaryText` / `statusWarningText` never equals `#FFFFFF` on `#F59E0B` / `#FBBF24` (blocking legacy `.cos-btn-primary` contrast bug).
  - Assert `ergonomics` invariants: `minTouchTargetDp === 48`, `minTouchGapDp === 8`, `kdsBumpMinHeightDp === 64`, `pointerMinTargetDp === 44`, `focusRingWidthDp === 2`, `focusRingOffsetDp === 2`, `activeScaleRatio === 0.97`, `disabledOpacity === 0.5`, `iconRailCollapsedWidthDp === 64`, `iconRailExpandedWidthDp === 240`, `aiPanelWidthDp === 360`.
- [ ] **Brand Asset Hygiene Checks:**
  - Verify all 4 files exist in `docs/design/amber-os/assets/` (`amber-os-{icon,horizontal,vertical,monochrome}.svg`), parse as valid SVG with `viewBox`, `role="img"`, `<title>`, and contain **0** occurrences of `"CulinaryOS"`.
  - Verify `amber-os-monochrome.svg` uses strictly 1-bit `#000000` / `#FFFFFF` fills (zero gradients/opacity halftones).
- [ ] **Pilot-1 React Safety Parity Checks (While Legacy UI Active):**
  - Flag any `.cos-btn-primary` white-on-amber regression (`#fff` / `#ffffff` text on `#f59e0b`).
  - Verify `CheckoutView.tsx` retains `isSeatPreview` guard (until Stage `3.1`) and non-silent manual-drawer fallback handling.
  - Verify `09-developer-implementation-guidelines.md` stays free of React/Electron/DOM/CSS/WebView prescriptions for `R03`.

---

## Gate 4 — Stage `3.3` `R03` Native Rust GUI Go/No-Go Entry & Exit Criteria

> **Hard Production Freeze:** **ZERO** `R03` production Rust GUI code may be written or merged before ALL Entry Criteria below pass.

### 4.1 Entry Criteria (Required Before Starting `R03`)
- [ ] Alley Katz Station 1 (`v1.3.2`) has completed live service telemetry collection with stable cash/KDS/Z-report operation.
- [ ] **Stage `3.1` (`R05a` Seat-Split HTTP)** complete: `payment_session.rs` + server balance/receipts wired, `isSeatPreview` guard retired safely, `scn-001-browser.cjs` seat-split + manager partial-cancellation assertions green, Muse T3 audit passed.
- [ ] **Stage `3.2` (Multi-Terminal LAN `site.rs` + PG `001–009` + FLSA Tip Engine v1)** complete: per-tenant RLS leak tests fail red when any policy drops, hardcoded FLSA manager exclusion (`29 U.S.C. 203(m)(2)(B)`) + hours-weighted pool + payroll CSV verified, Node/Hono `apps/server` frozen/retired.
- [ ] **Stage `3.0` (`R04` Two-Repo Split)** complete (`Gate 2` PR-1..PR-7 green).
- [ ] **Deliverable 12 (`12-visual-review-board.md`)** reviewed and explicitly signed **GO** by Owner Nathaniel (`ShadowWalkerNC`).

### 4.2 Exit Criteria (Required to Promote `R03` Native Rust GUI Over Legacy React)
- [ ] `packages/amber-tokens` compiles `docs/design/amber-os/tokens.json` into typed Rust structs with passing unit tests for all `contrastPairs`, `TouchTargetDp` (`48dp`/`56dp`/`64dp`), and `KdsBorderStrongSurface` compile-time guard.
- [ ] Deterministic 6-state widget physics (`idle`, `hover`, `focus_visible`, `active 0.97 / 75–100ms`, `loading_fixed_bounds`, `disabled 0.5`) verified in unit/integration tests with zero layout shift.
- [ ] All legacy UX & structural defects permanently eliminated in `R03`:
  - `< 768dp` mobile admin unlocked with bottom thumb dock (`ResponsiveShell.tsx` lock retired).
  - `G1` (`CampaignStudio` mounted), `G2` (`Reservations` UI live), `G3` (`/tools` fixed to `Extensions & Marketplace`), `G4` (`/displays` & `/interagency/consent` linked).
  - Live `Cmd/Ctrl+K` command palette with strict role & edition filtering.
  - KDS unified `<8m`/`8–14m`/`>=15m` aging tiers, course-hold escalation, `64dp` bump, `60s` 5-ticket recall tray, and USB HID bump-bar / D-pad hotkeys.
  - 2D/3D Floor Maps upgraded to unified pointer + touch + keyboard nudge (`4%` / `0.5m` snap, `120s` seat lock).
  - CFD (`M02-CFD`) renders host-pushed authoritative integer cents over authenticated local IPC (zero local `0.0825` tax or unchecked-origin `postMessage`).
  - Honest `TcpStream` `:9100` hardware states (`Confirmed`, `LoopbackOk`, `ManualFallback`, `UncertainSend` blocking auto re-kick).
- [ ] Zero React, Electron, Tauri-WebView, DOM, CSS, or browser runtime dependencies exist in `R03` binary dependency tree (`cargo tree` audit).
- [ ] Independent Muse T3 security, tenant-isolation, and offline conflict audit passes with **0 `BLOCKER`s**.

---

## Gate 5 — Post-Pilot `R05b–g` Design-Packet Handoff & Hardware / A11y Certification

> **Parked Scope Gate:** Each slice enters only after Gates 1–4 prerequisites and explicit owner/regulatory authorization.

- [ ] **`R05b` Kitchen & Supply (`M04`, `M05`):** Shared recipes feed both à-la-carte KDS (`M03`) and batch scaling (`M04-02`/`M04-05`), verified 3-way distributor EDI invoice matching (`M05-05`), multi-unit `V17` commissary RLS proof (`M05-04`).
- [ ] **`R05c` Business Operations (`M06`, `M07`, `M10`, `M15`, `M16`):** Unified Hybrid Signage Studio + auto-86 push (`M10-03`), Event BEO workspaces (`M15`), native loyalty/CRM in Repo 2 (`M16-03`), multi-property executive rollups (`M07-04`), and qualified native payroll (`M06-05`).
- [ ] **`R05d` Industry Presets (`M12`, `M13`, `M14`, `M20-04`):**
  - Cheezies Gourmet (`food_truck_qsr`) preset certified at Stage `3.3` (Square remains standalone).
  - `COS Hospitality` (`M14`) verified against partner PMS sandbox (OPERA/Mews/Cloudbeds — integration-first).
  - `COS Healthcare` / `Senior Living` (`M12`/`M13`) proven to consume authorized IDDSI/diet orders read-only from `ShorelineOps`/EHR with **zero PHI prescribing** inside Amber OS and synthetic resident isolation tests passing.
- [ ] **`R05e` Optional Intelligence (`M19-02`):** Right `360dp` collapsible AI drawer ships **OFF by default**, logs 100% of calls/tokens to `ai_prompt_log`, and proves every core workflow operates 100% offline with AI disabled.
- [ ] **`R05f` Commercial Hardware & Unapproved Placeholder Certification (`M17`):**
  - Commercial blessed kit end-to-end bench certification: Epson `TM-m30III` / Star `TSP143IV` (with StarPRNT / ESC-POS emulation guard), BOH impact `Star SP742` / `Epson TM-U220B` (`>140°F`), 24V APG/Star RJ12 Pin 2/5 drawer kick + Manual Fallback, Stripe WisePOS E / S700 SAQ-A live & offline PaymentIntent capture (zero PAN/CVV), Zebra DS2208 USB HID scan wedge, Walmart `onn. 4K` (`>= 32dp` overscan, `BootReceiver`), Raspberry Pi 5 ARM64 `:8100` daemon (honest `/dev/usb/lp0` failure reporting).
  - **Manufacturing Gate:** Custom Models `1–3` and Proposed Packages `14–20` remain tagged **`PLANNED / UNAPPROVED — NOT FOR MANUFACTURING`** in `M17-04` until separate physical bench fit, PCB/firmware, electrical safety, and licensing sign-offs complete.
- [ ] **`R05g` Accessibility, Resilience & Release Qualification:**
  - Full WCAG 2.1 AA (`light`/`dark`) and `>= 7.0:1` OLED (`kds_high_contrast`) audit across all 9 device form factors (`07-device-specific-specs.md`).
  - 2-hour offline dinner-rush simulation passing all 9 offline verbs (`08-interaction-and-state-specs.md` §4.1) with zero lost orders, zero double charges, and deterministic `409` conflict surfacing.
  - Signed cross-platform installers, CLI parity across 100% of routes (`AGENTS.md` Rule 8), and final independent Muse T3 release sign-off.
