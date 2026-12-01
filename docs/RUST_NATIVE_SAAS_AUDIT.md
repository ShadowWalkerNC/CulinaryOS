# Rust-native / SaaS audit — heavy native, SaaS interoperates

Owner directive: everything Rust native, heavily so; the SaaS server must work with it, not around it.
Source baseline: `feat/northern-fixins-pilot` worktree, 2026-12-01. Read-only audit; no behavior changed.

## 1. What Rust already owns

`packages/native/src/standalone.rs`: 159 route registrations, ~140 unique paths. Live (non-stub) coverage:
auth/PIN + sessions, setup, orders full lifecycle (create/items/send/fire-course/pay/void/seat-split),
KDS tickets + 86 + pacing + hold/fire, pantry + purchase orders, ops (food-cost/labor/waste),
reports (sales/pantry/tips/Z open+close), drawers, displays + launcher-config, hardware print/kick,
reservations, tables (seat/merge/transfer), tabs, settings + templates, menu snapshots,
intelligence skills/routing/approvals, interagency grants, autopilot forecast/status,
commissary transfers, dayparts, gastronomy calculators, marketplace, purchasing, jobs list,
system/resilience, cloud (`connect/demo-enroll/inbound-orders/status/sync`), saas/tiers.

`packages/native/src/site.rs`: real multi-terminal LAN authority over Postgres (`PgPool`,
`SiteService`, station map, `001–009` migrations incl. native pairing in `009`). Zero
`cloud_bridge` wiring today (see §4 gap 1).

## 2. Native stubs (14 paths) — deliberate pilot gaps

- Talent: `/v1/talent/applications`, `/{id}/stage`, `/{id}/hire`, `/v1/talent/jobs`, `/v1/jobs`
- Networked money: `/v1/payments/capture`, `/refund`, `/connect/link`, `/v1/payments/webhook`,
  `/v1/webhooks/stripe`, `/v1/webhooks/delivery/{provider}`, `/endpoints`, `/events`, `/events/{id}/replay`
- Pilot is whole-check cash + comp; card capture/refund + Stripe webhooks live only in Node today.

## 3. Node/SaaS-only surface (no native equivalent)

| Prefix | Home | Disposition |
|---|---|---|
| `/v1/online-orders` | `apps/server` | REPLACE with bridge relay → native `/v1/cloud/inbound-orders` (types already in `cloud_bridge.rs`) |
| `/v1/marketing` | `apps/server` + `apps/marketing` | KEEP in SaaS (Repo 2). No local_runtime need |
| `/v1/integrations/square`, `/toast` | `apps/server` | KEEP in SaaS; deliver results over the bridge, never direct to LAN |
| SaaS product billing (plans/checkout/portal) | `apps/server/routes/billing.ts` + `cloud-bridge-server` | KEEP in SaaS; restaurant money stays native |
| RecipeOS cloud vault | `apps/recipeos` (Next + Supabase SSR) | KEEP in SaaS; local prep reads native `/v1/kitchenkit/recipes/scale` + pantry |

## 4. Supabase dependencies still in the tree

HARD (breaks without Supabase):
- `apps/server`: `withSupabase` middleware + ~20 route files. Disposition: FREEZE/RETIRE post-pilot
  per `docs/R04_REPO_SPLIT_CONTRACT.md` — do not port as-is.
- `apps/recipeos`: fully Supabase SSR. Disposition: stays SaaS (Repo 2).
- `apps/kitchenkit`: 9 hooks import supabase directly. Disposition: MOVE to native
  (`/v1/pantry`, `/v1/kitchenkit/recipes/scale` already exist) — biggest client move left.
- `apps/ops`: 6 hooks import supabase directly. Disposition: MOVE to native `/v1/ops/*`.
- `mobile/`, `mcp/kds-server`, `packages/event-bus` realtime-bridge: MOVE to native poll/SSE + outbox.

SOFT (degrades cleanly):
- `apps/pos`: `lib/supabase.ts` + realtime hook, but native-first with mock/offline fallback. Dead
  realtime path should be cut over to native order refresh, not fed by Supabase.
- `apps/kds`: 2 realtime hooks; same treatment as POS.

CLEAN: `apps/admin` (zero supabase refs), `packages/native` (zero), `cli` (except `system.ts` mention).

## 5. The interop contract (already defined — use it, don't reinvent it)

- `docs/R04_REPO_SPLIT_CONTRACT.md` §2: unidirectional trust — SaaS integrates against the local
  Rust bridge contract; local never imports SaaS internals or secrets.
- `packages/native/src/cloud_bridge.rs` (`contractVersion: 1`): Ed25519 entitlement grants
  (`SaasAddon`: autopilot, storage sync, managed Connect, commissary, online ordering),
  `CloudSyncEnvelope` event batches, `RelayedOnlineOrder`, `MenuSnapshotPayload`. All money in
  integer cents, zero PAN/CVV.
- SaaS side: `packages/cloud-bridge-server` (`index.mjs`, `server.mjs`) — grant issuer, delta
  vault, order relay, fee calculator. CLI parity: `cli/src/commands/cloud.ts`.

## 6. Gaps that block "SaaS works with it"

1. `site.rs` has no cloud wiring — port grant/sync behind authenticated device/manager sessions
   or a scoped sync worker (R04 §2.1). Never unauthenticated `/v1/cloud/*` on the LAN store.
2. Stripe webhook verification lives only in Node (`routes/stripe-webhook.ts`). Decide: SaaS-side
   webhook → bridge event into native, or native webhook with raw-body verify. No card-money
   logic may straddle both.
3. `apps/server` still mounted in dev/CI paths; freeze needs a dated owner sign-off or it rots.
4. KDS `package.json` → `@culinaryos/db` browser dep and desktop `/menu` mount of `apps/web/dist`
   (R04 §1.3) still couple the local runtime to SaaS/DB tooling.

## 7. Move plan (PR-sized, native-first)

1. Cut KDS/kitchenkit/ops direct-Supabase reads to native endpoints (native routes exist; client
   rewiring only). KitchenKit first — 9 hooks, all pantry/prep shaped.
2. POS/KDS realtime: replace Supabase push with native refresh (poll exists; SSE optional later).
3. SaaS relay: Node `/v1/online-orders` → publishes `RelayedOnlineOrder` to native inbound;
   delete the dual-write path the day the relay proves idempotent.
4. Stripe webhook decision (§6.2) + implement on the chosen side only.
5. `site.rs` cloud port behind auth (post-pilot, Stage 3.2).
6. Freeze `apps/server` (owner sign-off), then R04 physical extraction per the split manifest.
