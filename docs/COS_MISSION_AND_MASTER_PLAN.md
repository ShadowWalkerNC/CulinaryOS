# COS Mission & Master Plan — from existing tree to end-state reality

Status: synthesized 2026-12-01 from a 5-area read-only sweep (native-server, clients,
hardware-firmware, cloud-saas-bridge, verification-debt) + this session's verified work.
Correction: the sweep script mis-reported "native-server: no usable result" and an empty plan —
both payloads are present in full and are used below. Suite count corrected to 45/45.

## Mission

Standalone-first CulinaryOS: a verified native Rust server + clients + firmware (COS) with
zero local AI. SaaS/cloud comes later, and only through the signed bridge. Only proven
work gets whitelisted.

## End state (measurable)

1. Native Rust server is the single local authority (standalone single-station now,
   `site.rs` + Postgres `001–009` multi-terminal next).
2. POS and KDS run fully native-backed with zero Supabase; extras (cash/drawer/Z, splits,
   course-fire) proven at the pilot gate, not before.
3. Every user type (FOH, BOH, admin, ops, prep, guest display, tableside) works against
   native REST; nothing local depends on a cloud account.
4. SaaS hosting + bridge ship later: grants, sync, snapshots, order relay — SaaS never
   owns the till.
5. No AI runtime, models, inference deps, or AI endpoints in the COS box. Any AI ever
   built lives SaaS-side, off by default, logged.

## Reality baseline (what exists)

- Native standalone: ~140 live paths (orders/KDS/pantry/ops/drawers/Z/displays/hardware/
  reservations/tables/tabs/settings/cloud/intelligence-routes-live). 14 deliberate 501
  stubs: talent (5), card capture/refund/connect-link (3), Stripe/payment/delivery
  webhooks (6).
- Money/auth enforced in code: integer cents, scrypt PIN + `with_verified_pin` gates on
  drawer/Z/comp/split-cancel/staff, idempotent settle (op dedupe + conflict), FLSA tip
  exclusion hard-coded. Webhook signature verify ABSENT natively (stub-only).
- Clients: admin/display/mobile/handheld already native-only. POS/KDS native-first with
  Supabase realtime + mocks still attached. Ops (6 hooks) + kitchenkit (7 hooks + auth)
  Supabase-DIRECT — the largest remaining lift. TV is a kiosk shell.
- Hardware: ESC/POS encoder + drawer-kick bytes, TCP :9100 + loopback, WebUSB/BLE/Serial,
  `/v1/hardware/print|kick-drawer`, Rust edge spooler `127.0.0.1:8100`, offline
  coordinator, Axum + `msedge --app` launcher (not WebView). Terminal SDK partial:
  connection-token + intents live; `/terminal/process|/split|/tabs/preauth` are 503.
  NO MCU firmware target anywhere in tree; daemon is ARM64-Linux (Pi5/CM5) only.
- Bridge v1 live both sides: grant issue/verify (Ed25519 + HMAC legacy), sync ingest,
  snapshot publish/get/apply, relay queue/drain, billing webhook HMAC + idempotency,
  integer-cent fees, CLI parity (`cloud.ts`).
- This session verified: restart persistence PASS, F-D4 drawer PIN (native test),
  F-D1 void value (native test), F-D3 floor release (10/10 POS tests), suite 45/45,
  POS/CLI typechecks clean. Uncommitted.

## Whitelist (only proven work; re-verify at gate, never assume)

- T0 proven-local: native GET menu/orders/tickets/displays/pantry; admin/display/mobile/
  handheld clients; ESC/POS encoder + drawer bytes; TCP :9100 + loopback; hardware
  print/kick; edge :8100 spooler; offline coordinator; Axum + msedge launcher.
- T1 proven-bridge: grant issue/verify, sync ingest, snapshot publish/get/apply, relay
  queue/drain, billing webhook HMAC + idempotency + fee math, health/ready/public-keys,
  `cloud_bridge.rs` fns, standalone cloud routes, CLI cloud commands.
- T2 pilot-proven (re-verify at gate): native 45/45 + typechecks; QA-01 eyed cases;
  cash/drawer/Z/split/short-tender/comp proofs; restart persistence.
- EXPLICIT NON-WHITELIST: Terminal 503 paths; Terminal demo/mock offline; browser
  `window.print()` fallback; SaaS in-memory vault Maps; `site.rs` cloud wiring (zero);
  R03 GUI (spec-only); `apps/web` vendored copies; any MCU firmware; `:3136` binary
  (stale — must be rebuilt before any claim about it).

## Phases (in order; no phase starts until the prior exit gate holds)

### Phase 0 — Vet / verify / whitelist
Scope: QA campaign, pilot gate, ledger, `run-all-tests.cjs`, turbo + CI gates.
Entry: QA-01 OPEN, QA-02..07 queued, pilot steps 3–10 UNTESTED acknowledged.
Exit: F-D1/D3/D4 committed; `:3136` rebuilt + live-verified; QA-01 repaired + accepted;
pilot steps 3–10 eyed; whitelist above locked into enforced CI (prefix-map gate).
Stays: existing runner + turbo/CI gates. Moves: whitelist into CI. Bridges: none.

### Phase 1 — Native server authority
Scope: `standalone.rs` → `site.rs` + `001–009`.
Entry: cloud routes live, release demo-enroll disabled.
Exit: `site.rs` passes tenant-isolation (pgTAP leak tests that fail if a policy drops),
idempotency, and offline-reconcile proofs. Never unauthenticated `/v1/cloud/*`.
Stays: grant verify, sync, snapshot, relay, billing webhook, fee math.
Moves: server truth off `apps/server`. Bridges: SaaS vault Maps → durable store later.

### Phase 2 — Native POS + KDS (+ extras only after parity)
Scope: `apps/pos` queries/supabase/hardware-printer, KDS realtime hooks.
Entry: native-first paths + fallbacks characterized (done by sweep).
Exit: native paths forced; 3 hook-local Supabase clients + shared realtime sub deleted;
native poll/SSE in place; `@supabase/supabase-js` + `VITE_SUPABASE_*` dropped from
pos/kds; human visual acceptance per pilot gate.
Extras after parity: course-fire, split/comp proofs re-verified. R03 pure-Rust GUI
stays spec-only until pilot D8 + Stage 3.3 GO.

### Phase 3 — Full system, all roles
Scope: ops + kitchenkit (Supabase-DIRECT), mobile orphan `lib/supabase.ts`.
Entry: hook + auth inventory complete (6 + 7 hooks).
Exit: all `.from()` CRUD + OTP → `/v1/*` + PIN/device-token auth (new Rust routes as
needed); Expo Supabase env dropped; orphan deleted; TV stays kiosk shell.
Stays: admin/display/mobile/handheld native paths. Recipe vault stays SaaS; local
prep via `/v1/kitchenkit/recipes/scale`.

### Phase 4 — Standalone COS hardware (box sells with no cloud/AI)
Scope: hardware drivers, daemon, offline coordinator, desktop launcher.
Entry: print/kick transports + spooler + offline queue proven (done).
Exit: Pi5/CM5 edge cert (Star/Epson + APG drawer + WisePOS E/S700 + onn TV),
`verify-hardware.ts` + `tests/hardware` green on isolated ports.
Moves: server hardware/payments bridge logic into Rust/daemon post-pilot.
Known ceilings: cash-only offline until Terminal store-and-forward is built+tested;
Star TSP143IV is CloudPRNT-family (raw-socket-only spooler risks incompatibility);
no GPIO-direct drawer actuation; headless has no print fallback.

### Phase 5 — Later SaaS + bridge (never owns the till)
Scope: billing, online-orders, marketing, square/toast, recipeos, web, cloud-bridge-server.
Entry: contract v1 live (done) + freeze-blocker accepted.
Exit: tenant-admin identity + grant refresh + snapshot polling/dayparts + durable vault
+ Stripe-webhook-home decided (money logic on ONE side only) + `site.rs` grant/sync
ported behind auth.
Stays SaaS-only: billing, marketing studio, square/toast sync, recipe vault, QR portal.
Moves: online-orders POST → bridge relay (`queueOnlineOrderForSite`, externalOrderId
dedupe). Freeze: `apps/server` retired post-pilot, never ported (hard Supabase coupling).

## No-local-AI consequences (concrete)

- Remove or hard-gate the live native `/v1/intelligence/*` routes (skills, routing,
  approvals) — they contradict the mission as shipped. Owner decision required.
- `ai_prompt_log` + token-count + off-by-default pattern stays SaaS-only, if ever built.
- Autopilot/86-ing/prep suggestions deferred. Acceptance never depends on AI. Edge/Pi
  image excludes AI libs.

## Firmware target gap (owner decision required)

No MCU target exists (zero firmware/esp32/arduino/platformio/RP2040/stm32 files).
Any drawer-controller / sensor-node / KDS-display MCU is greenfield: toolchain, OTA,
provisioning all missing. Name the boards before Phase 4 planning, or scope COS
firmware to Pi5/CM5 Linux + peripherals only.

## Top 3 regret-if-skipped

1. Tenant-isolation proof (pgTAP leak tests) before multi-terminal — else cross-restaurant
   data exposure.
2. Money integrity single-homed (integer cents, webhook verify, idempotency incl.
   `processedWebhookEvents`) before payment/relay work — else double-charge/lost webhook.
3. Freeze discipline + verification-debt payoff (QA-01 close, QA-02..07, pilot 3–10,
   restart/Z-reconcile, `:3136` retest, hardware cert) — else SaaS coupling re-enters
   and acceptance stays eyed-not-proven.

## Carried gaps (honest unknowns)

- Billing checkout remainder, stripe-webhook post-verify order-marking, inbound-order
  auth path: partially read; conclusions rest on contract + route-header evidence.
- Terminal offline store-and-forward: unconfirmed (only online intents + mocks + 503s seen).
- Desktop launcher ↔ edge daemon (`:8100`) / USB passthrough wiring: unconfirmed.
- Shared realtime helper body: not fully read; exact replacement surface unconfirmed.
- No fresh full-suite runs by sweep children; pilot operator verdict blank; hardware
  cert missing.
