# Amber OS — Interaction, Ergonomics & State Machine Specifications (Deliverable 8)

> **Status:** Track B Stage B2 Canonical Specification (Read-Only Design Contract)
> **Target Runtime:** Framework-agnostic native Rust UI (`R03`) — dimensions in `dp`, colors via `tokens.json` (`schemaVersion: "1.0.0"`), deterministic state transitions independent of React/DOM/CSS.
> **Repo Boundary Alignment (`R04`):** Local station interactions, `LocalStore`, PIN/session guards, and hardware fallbacks execute authoritatively in **Repo 1 (`culinaryos`)**; asynchronous cloud sync (`sync_outbox` -> `/v1/cloud/sync`) bridges to **Repo 2 (`culinaryos-cloud`)**.

---

## 1. Six-State Interactive Physics & Ergonomic Floor

Every interactive control in Amber OS implements all **6 mandatory states** from `tokens.json#interactionStates` plus an optional fixed-bounds terminal **`success`** confirmation state (verified from `packages/ui/src/components/Button.tsx:10-126`):

| State | Visual & Physical Contract | Bounds, Timing & Accessibility Rule |
|---|---|---|
| **`idle`** | Semantic surface/fill + border + verified ink (`>= 4.5:1` light/dark; `>= 7.0:1` KDS). `accentPrimary`/`statusWarning` fills **MUST** pair with `accentPrimaryText`/`statusWarningText` (`#0F141F` light, `#090D16` dark, `#000000` KDS) — banning the legacy `.cos-btn-primary` white-on-amber bug (`culinary-theme.css:277`). | Zero idle pulse or ambient animation. |
| **`hover`** | Tonal step `+8%` toward `surfaceSubtle`/`surfaceElevated` (pointer input only; skipped on pure touch). | Instant or `<= 100ms` linear transition; zero geometry change. |
| **`focus_visible`** | Solid **`2dp`** ring (`focusRingWidthDp: 2`) in `accentPrimary` / `accentInteractive` with **`2dp`** outer offset (`focusRingOffsetDp: 2`). | Mandatory for keyboard, `⌘K`, bump-bar, and TV D-pad focus traversal. |
| **`active`** | Uniform press scale to **`0.97`** (`activeScaleRatio: 0.97`) + `+16%` press tint. | **`75ms–100ms` ease-out** micro-response (reconciling `AGENTS.md` Rule 13 `75ms` & `BumpButton.tsx` `0.96`/`75ms` vs `Button.tsx` `0.97`/`100ms` onto one `0.97` / `75–100ms` floor); never triggers layout reflow. |
| **`loading_fixed_bounds`** | Control locks its exact `idle` width & height (**zero layout shift**); label opacity -> `0` while centered spinner overlays locked bounds; accessible busy flag asserted. | Blocks duplicate submission on Send, Fire, Pay, Void, and Bump; automatically releases on deterministic terminal response or timeout. |
| **`disabled`** | Opacity locked to **`0.5`** (`disabledOpacity: 0.5`), non-interactive, excluded from pointer/tap activation. | Retains exact `idle` bounds; permission-gated controls expose an explicit lock/reason cue rather than failing silently. |
| **`success`** *(terminal, optional)* | Fixed-bounds confirmation: label opacity -> `0`, centered check glyph in `statusSuccess` / `statusSuccessText` for `600–900ms` before returning to `idle` or navigating. | Zero layout shift; mirrors `Button.tsx:91-94,117-121`. |

### 1.1 Touch Target & Spacing Floors (`tokens.json#ergonomics`)

| Control Class | Minimum Size (`dp`) | Minimum Adjacent Gap (`dp`) | Scope |
|---|---|---|---|
| Standard touch buttons, inputs, tabs, list rows | `>= 48 × 48dp` (`minTouchTargetDp: 48`) | `>= 8dp` (`minTouchGapDp: 8`) | All touch/hybrid surfaces |
| Floating Action Buttons (FAB) & Quick-Tender keys | `>= 56 × 56dp` | `>= 8dp` | POS, Tablet, Handheld |
| Guest Kiosk & CFD customer buttons | `>= 56 × 56dp` | `>= 12dp` | Kiosk (`M11`), CFD (`M02-08`) |
| KDS Bump / Hold / Fire card footers | `>= 64dp` height (`kdsBumpMinHeightDp: 64`) | `>= 8dp` | KDS (`M03`) — gloved/wet hands |
| Dedicated Handheld numeric PIN keypad option | `>= 72 × 72dp` circular/rounded keys | `>= 12dp` | Handheld (`M20-01`, aligning with `KeypadPinView.swift` `78pt` ergonomics) |
| Desktop pointer-only dense utility icons | `>= 44 × 44dp` (`pointerMinTargetDp: 44`) | `>= 8dp` | Non-touch desktop tables only |

---

## 2. KDS Bump, Recall, Aging Tiers & Contrast Gate

### 2.1 Unified HID Bump-Bar, Keyboard & Android TV D-Pad Keymap

Legacy `KitchenKdsView.tsx` wired D-pad navigation via `useRemoteDpadNavigation.ts:45-173`, whereas primary touch KDS `apps/kds/src/pages/Station.tsx` had **zero** keyboard/HID bump-bar bindings. Amber OS unifies both into one deterministic KDS input controller:

| Physical Input / Keycode | Action | State & Safety Rule |
|---|---|---|
| `Space` / `Enter` / `DPAD_CENTER (23)` | **Bump focused ticket** (or fire held course if course-hold banner is focused) | Enters `loading_fixed_bounds` on focused card's `64dp` footer; appends bumped ticket to `60s` Recall buffer. |
| `1` – `8` (Top row / HID bump bar slots) | **Direct bump visible ticket slot `#1..#8`** (left-to-right order) | Immediate bump with `active` `0.97` flash; no-op if slot empty. |
| `R` / `Escape` / `Backspace` / `BrowserBack` / `BACK (4)` | **Recall last bumped ticket** | Restores most recent ticket within **`60s` (`RECALL_WINDOW_MS = 60_000`)**; recall ring buffer retains last **`5` tickets** and survives polling ticks (`recallKeepAlive`, matching `Station.tsx:518-550` & `KitchenKdsView.tsx:98`). |
| `S` / `ArrowUp (19)` / `ArrowDown (20)` | **Cycle active KDS station** (`expo`, `1` Grill, `2` Cold, `3` Fry, `4` Bar, `all`) | Preserves active ticket focus index clamped to new station length. |
| `ArrowLeft (21)` / `ArrowRight (22)` | **Move ticket focus** (`selectedIndex - 1` / `+ 1`) | Scrolls focused card into view with `2dp` `accentPrimary` `focus_visible` ring. |
| `ContextMenu` / `MENU (82)` | **Station & Server Config Overlay** | Opens display scale (`100%/125%/140%`), sound, 86 board (`M03-02`), or Android TV server config (`MainActivity.kt:207-210`). |

### 2.2 Canonical KDS Ticket Aging Tiers (Resolving 4 Legacy Mismatches)

Legacy code had **4 conflicting aging thresholds**: (1) `TicketCard.tsx:37-69` badge `<10m / 10–20m / >=20m`, (2) `TicketCard.tsx:114-122` top accent strip `<5m / 5–10m / >=10m`, (3) `TicketCard.tsx:110-111` & `Station.tsx:427` multi-course held pacing `12m / 15m`, and (4) `TvTicketCard.tsx:56-70` `5m / 10m`.

Amber OS locks **one canonical aging scale** (configurable per station in `M17-01`/`M20-02` if a specific concept requires faster QSR SLA):

| Elapsed Ticket Age | Canonical Tier | `kds_high_contrast` Token Pair (`>= 7.0:1`) | Escalation Behavior |
|---|---|---|---|
| **`< 8 min`** (`0–479s`) | `ON_PACE` | `statusSuccess` (`#34D399`) + `statusSuccessText` (`#000000`, `10.05:1`) | Steady `JetBrains Mono` tabular timer; zero animation. |
| **`8–14 min`** (`480–899s`) | `WARNING` | `statusWarning` (`#FBBF24`) + `statusWarningText` (`#000000`, `12.58:1`) | High-vis amber header band; surfaced in Expo station counter. |
| **`>= 15 min`** (`>= 900s`) | `CRITICAL` | `statusDanger` (`#FCA5A5`) + `statusDangerText` (`#000000`, `10.18:1` on surface) | High-vis danger header band + optional audio chime + Expo priority flag. |
| **Course-Hold Pacing** | `HOLD_WARN` (`>= 12m`) / `HOLD_URGENT` (`>= 15m`) | `accentInteractive` (`#FDE047`) -> `statusDanger` (`#FCA5A5`) + `#000000` ink | Pins course-fire banner at top of station board (`/v1/kds/pacing`) until next course fires. |

### 2.3 Mandatory M3.1 Contrast Gate (`kds_high_contrast` `borderStrong`)

From `tokens.json:55-78, 314-316` and `01-design-system-and-components.md:51`:
- **`borderStrong` (`#98A6BA`)** in `kds_high_contrast` is **ALLOWED ONLY** against:
  - `canvas` (`#000000` -> **`8.50:1`** PASS `>= 7.0:1`)
  - `surface` (`#0B0E14` -> **`7.82:1`** PASS `>= 7.0:1`)
  - `surfaceSubtle` (`#141923` -> **`7.12:1`** PASS `>= 7.0:1`)
- **`borderStrong` (`#98A6BA`) is STRICTLY FORBIDDEN on `surfaceElevated` (`#1C2331`)** because its contrast drops to **`6.37:1` (`< 7.0:1`)**.
- **Enforcement:** KDS ticket cards render on `surface` (`#0B0E14`) over `canvas` (`#000000`) with `1dp` `borderStrong` outlines. Any KDS modal or popover drawn on `surfaceElevated` (`#1C2331`) MUST outline interactive controls using `textPrimary` (`#FFFFFF`), `accentPrimary` (`#FBBF24`), or `accentInteractive` (`#FDE047`) — never `borderStrong`.

---

## 3. 2D/3D Floor Map & Global Command Palette (`Cmd/Ctrl+K`)

### 3.1 2D & 3D Floor Map Interaction Contract (`M09-01`)

Reconciles `FloorMap2D.tsx`, `FloorMap3D.tsx`, and `TablesView.tsx` while replacing legacy mouse-only (`onMouseDown`/`mousemove`/`mouseup`) handlers with unified **Pointer + Touch + Keyboard** ergonomics:

| Mode / Dimension | Verified Coordinate & Lock Rules | Input Contract (Pointer, Touch & Keyboard) |
|---|---|---|
| **2D Floor Map** | 5 statuses (`available`, `occupied`, `paying`, `reserved`, `dirty`); sections (`all`, `main`, `bar`, `patio`, `vip`, `rooftop`); shapes (`square`, `round`, `booth`, `banquet`, `bar`). Edit Mode: **`4%` magnetic grid snap**, clamped to **`x: [5..93]`**, **`y: [8..90]`**; **`90°`** rotation; ±1 capacity; delete. | Tap/Click selects table (opens order or inspector). Drag via unified Pointer/Touch event with `48dp` hit slop; **Keyboard Edit Nudge:** `Arrow` keys move `4%` (1 snap step), `R` rotates `90°`, `Enter` commits, `Escape` cancels drag. |
| **3D Floor Map** | Ground plane `y = 0`; floor themes (`minimal`, `hardwood`, `marble`, `slate`, `deck`); orbit (`theta`/`phi`), zoom (`radius: 14..65`), 3D/2D top-down/reset controls (`>= 48dp`). Edit Mode: **`0.5m` grid snap** (`round(pos * 2) / 2`) with live `X / Z` `JetBrains Mono` badge; **`45°`** rotation. | 1-finger/primary drag orbits camera (or moves table in Edit Mode); 2-finger pinch / scroll wheel zooms; raycast hit test selects table; **Keyboard Edit Nudge:** `Arrow` moves `0.5m`, `R` rotates `45°`. |
| **Sync & Seat Lock** | 2D and 3D positions stay bidirectionally synchronized. Opening an order on a table acquires a **`120_000ms` (2-minute)** optimistic seat lock (`acquireTableSeatLock`), visible to sibling stations with lock holder & remaining countdown. | Conflict displays non-destructive takeover prompt (Manager/Server override or view-only) rather than silently overwriting active seats. |

### 3.2 Global Command Palette (`Cmd/Ctrl+K`) Specification (`M01-05`)

Legacy `ResponsiveShell.tsx:52-65` rendered a visual-only `<kbd>⌘K</kbd>` chip with **0 `keydown` listeners** and omitted Tablet/Mobile triggers. Amber OS implements a complete native Command Palette:

- **Triggers:** `Cmd+K` (macOS) / `Ctrl+K` (Windows/Linux) globally (ignored while PIN lock screen `M20-01` is active); clickable search bar in Desktop/Tablet top chrome (`>= 48dp` touch height); search trigger inside Mobile Quick Actions sheet (`< 768dp`).
- **Permission & Edition Filtering (Non-Negotiable):** Every result set is filtered strictly by active operator `role` (`03-role-and-device-matrix.md`) and enabled `industryThemes` editions before ranking. Unauthorized financial, payroll, audit, or manager-only actions **never appear** in autocomplete or preview snippets.
- **Scoped Categories:** `Navigate` (`M01..M22` screens), `Open Checks & Tables` (by check # / table / guest), `Menu & 86 Toggle` (quick 86 jump for authorized roles), `Staff & Shifts`, `Devices & Printers` (`M17`), and `Safe Actions` (`New Ticket`, `Lock Station`, `Toggle Theme`). Destructive actions (Void, Comp, Z-Report Close, Device Revoke) open their confirmation + Manager-PIN modal — never execute directly on Enter from search.
- **Keyboard Flow:** `ArrowUp`/`ArrowDown` moves `2dp` focus highlight; `Enter` executes/navigates; `Escape` closes modal and restores focus cleanly to the previously focused element.

---

## 4. Offline Queue, Idempotency & Data Safety State Machine

Codifies verified invariants across `packages/shared/src/offline-store.ts`, `offline-pos-commands.ts`, `apps/CulinaryOSHandheld/APIClient.swift`, and `packages/native/src/local_store.rs`:

```
[IDLE]
  │  Operator commits action (pre-allocates orderId=<uuid>, operationId=delta-<uuid> | ios-<UUID>)
  ▼
[VALIDATING_LOCAL]
  ├─ Offline card attempt OR payload contains PAN/CVV/track1/track2/magstripe/emv_tag
  │     └──► [REJECTED_CARD_OFFLINE] (throws CARD_OFFLINE_REJECTED; 0 writes)
  ▼
[SUBMITTING_NETWORK]  (button in loading_fixed_bounds)
  ├─ HTTP 2xx ──────────────────────────► [COMMITTED_ONLINE] (mark synced=true)
  ├─ HTTP 4xx / 5xx (server responded) ─► [SERVER_ERROR] (NEVER enqueue offline; show actionable error)
  └─ Transport throw (no HTTP response) ─► [OFFLINE_QUEUED]
                                             │  Persist in partitioned queue:
                                             │  culinaryos_offline_queue_v2:<tenantId>:<deviceId>
                                             │  (or iOS UserDefaults culinaryos_ios_offline_outbox)
                                             │  UI displays "Offline Mode — Local Queue Active (N pending)"
                                             │  & "Pending Local Sync" badge (NEVER "Cloud Settled")
                                             ▼  (Connectivity restored / manual retry)
                                          [REPLAYING_FIFO]  (same pre-allocated operationId)
                                             ├─ 2xx / idempotent replay OK ─► [SYNCED] (synced=true; retained for audit)
                                             └─ 409 Conflict (amount/order mismatch) ─► [CONFLICT_HOLD] (Notification Center alert)
```

### 4.1 Hard Data-Safety Invariants

1. **Allowed Offline Actions (9 Verbs):** `create_order`, `add_line_item`, `void_line_item`, `apply_discount`, `finalize_payment` (`cash` or `comp` **only**), `void_order`, `lock_table`, `transfer_table`, `fire_course`.
   - *Verified Legacy Replay Gap (to close in `R03`/Phase 3):* `void_line_item` currently lacks a replay handler in `apps/server/src/routes/pos-sync.ts`, and `standalone.rs:1796-1832` (`sync_deltas_handler`) currently replays only `finalize_payment` with `method == "cash"` (`sync-<delta_id>`). Amber OS requires full idempotent replay coverage for all 9 verbs.
2. **Network-Throw-Only Enqueue Rule:** Only an unreachable transport error (no HTTP status received) enters `OFFLINE_QUEUED`. HTTP `400`, `401`, `403`, `404`, `409`, `422`, and `5xx` responses **never** fall back into the offline queue.
3. **Hard Offline Card Prohibition:** Card-like tenders offline throw `CARD_OFFLINE_REJECTED` before any local mutation. Any payload containing `pan`, `card_number`, `cvv`, `track1`, `track2`, `magstripe`, or `emv_tag` is rejected unconditionally.
4. **Rust `LocalStore` Persistence & Replay Binding (`local_store.rs`):**
   - `culinaryos.db` wraps state in `{ sha256, state }`, written atomically via `NamedTempFile` -> `sync_all()` -> `persist()`.
   - Protected by exclusive OS lock `culinaryos.db.lock` (`try_lock()`; concurrent open returns `409 Conflict`).
   - Idempotency ledgers (`applied_operations`, `cash_operation_orders`, `seat_cash_receipts`, `seat_split_cancellations`) guarantee duplicate replays return the original receipt idempotently while conflicting replays (different order or cent amount for same `operation_id`) fail hard with **`409 Conflict`**.
   - Synced records are marked `synced: true` and retained for audit — never silently purged on ACK.
5. **`sync_outbox` & `R04` Bridge Readiness:** Local domain commits append structured events (`order.created`, `kds.ticket.bumped`, `payment.cash.settled`, `payment.cash.seat_settled`, `payment.cash.split_cancelled`, `drawer.closed`) to `sync_outbox` for ordered delivery to **Repo 2 (`culinaryos-cloud`)** via `/v1/cloud/sync`.

---

## 5. PIN Auth, Session Lifecycle, Recovery & Hardware Fallbacks

### 5.1 PIN Verification & Session State Machine (`M20-01`)

```
[LOCKED] ──(4–8 digit PIN)──► [VERIFYING_SCRYPT] (off-lock spawn_blocking, Semaphore(2))
                                 ├─ Invalid PIN (<5 fails) ─► [LOCKED] + inline statusDanger error
                                 ├─ 5 consecutive fails ────► [BACKOFF_30S] (429 PIN_RETRY_LIMIT) ──► [LOCKED]
                                 ├─ Factory PIN ("1234"|"5678") on sensitive/payment action ─► [DENIED_FACTORY_PIN]
                                 └─ Valid PIN ──────────────► [AUTHENTICATED] (cos_sess_* / SiteService 12h)
                                                                 │
                                        ┌────────────────────────┼────────────────────────┐
                                        ▼                        ▼                        ▼
                              [PAYMENT_SESSION]        [MANUAL_LOCK / IDLE]     [REVOCATION_EVENT]
                              (15m / 900s in-mem;      ("Lock" button or        (restart, PIN/role/
                               FOH/Mgr only;            configurable idle        site change, or
                               BOH roles denied)        timeout -> [LOCKED])     device revoke -> [LOCKED])
```

- **Cryptographic & Concurrency Contract (`pin_verifier.rs`, `standalone.rs:40-67`):** `scrypt` (`N = 2^14`, `r = 8`, `p = 1`, 16-byte random salt, constant-time `ct_eq`), executed via snapshot-verify-finish under `PIN_LOGIN_VERIFY_SEMAPHORE` (`Semaphore::new(2)`) + `tokio::task::spawn_blocking` so hashing never stalls the store lock or Tokio runtime.
- **Session Lifetimes & Hardening (`payment_session.rs:10-129`, `site.rs:240-250`):**
  - **Operator Session:** `cos_sess_*` (replacing legacy `standalone.rs:815` non-expiring `rust-demo-<uuid>`) and PostgreSQL `SiteService` `cs_` tokens expire after **`12 hours`**.
  - **Payment Session (`PaymentSessions`):** In-memory, per-device **`15 minutes` (`900s`)** expiry; **invalidated immediately** on process restart, `pin_digest` rotation, `role` change, `site` change, or device revocation.
  - **Hard Exclusions:** Factory PINs (`"1234"`, `"5678"`) and BOH roles (`Cook`, `Prep`, `Dishwasher`) are denied payment session issuance and staff writes. Comp (`cash_comp_handler`) and device-token provisioning (`auth_device_token_handler`) require an explicit verified Manager PIN (closing legacy `HEAD` gaps where `manager_pin` was optional or defaulted to `"1234"`).
  - **Inactivity Auto-Lock:** Legacy `apps/pos/src/lib/store.ts` has no client inactivity timer; Amber OS adds a configurable per-station idle auto-lock (`default: 5m` FOH POS, `disabled` on KDS/TV) alongside instant manual `Lock`.

### 5.2 First-Run Setup (`/setup`) & CLI Recovery Flows (`M21-01`, `M21-03`)

1. **First-Run Wizard (`/setup`):** When `!setup_completed`, `/` and the desktop launcher redirect unconditionally to the 5-step setup wizard (`Venue & Preset` -> `Floor & FLSA` -> `ESC/POS Hardware` -> `SaaS Cloud Bridge` -> `Launch`). Completing setup requires a non-default 4–8 digit `ownerPin`; once `setup_completed == true`, `/v1/setup/complete` is permanently locked (**`409 Conflict`**).
2. **Factory PIN Rotation (`--rotate-factory-owner-pin`):** Must run standalone while the server is stopped (acquires exclusive `culinaryos.db.lock`), reads the new non-default 4–8 digit PIN strictly from **redirected stdin** (rejecting interactive TTY to prevent terminal echo/history capture), verifies the factory `"1234"` owner credential, and upgrades the stored digest via `pin_verifier::create`.
3. **Factory Reset (`--fresh-install` / `--reset`):** Acquires exclusive `.lock` and invokes `reset_for_first_run()`, reverting atomically if disk persistence fails (`local_store.rs:2936-2945`).

### 5.3 Hardware Print & Cash Drawer Fallback State Machine (`M02-03`, `M17-01`)

Replaces silent `.catch(() => {})` error swallowing in legacy `CheckoutView.tsx:205,266`:

```
[IDLE] ──(Print / Kick Drawer)──► [DISPATCHING] (loading_fixed_bounds; TCP :9100 / USB / Daemon :8100)
                                     ├─ Physical ACK ──────────────────► [CONFIRMED] (statusSuccess chip)
                                     ├─ Explicit Loopback Config ──────► [LOOPBACK_OK] (statusInfo "Loopback Mode")
                                     ├─ Connection Refused / Offline ──► [MANUAL_DRAWER_FALLBACK]
                                     │                                     • Persistent statusWarning "Manual Cash Drawer Fallback" banner
                                     │                                     • Cash sale still settles cleanly
                                     │                                     • Audit records drawer_kick_status=manual_fallback
                                     │                                     • Actions: "Open Manually (Confirm)" | "Retry Printer"
                                     └─ Timeout / Drop After Write ────► [UNCERTAIN_SEND_VERIFY]
                                                                           • Badge: "Uncertain Send — Verify Hardware"
                                                                           • AUTOMATIC DRAWER RE-KICK IS BLOCKED
                                                                           • Actions: "Drawer Opened (Confirm)" | "Manual Drawer Fallback" | "Confirmed Reprint"
```

- **Double-Kick Protection:** Once a drawer kick enters `UNCERTAIN_SEND_VERIFY`, the UI **blocks** automatic retry so an already-opened cash drawer is never popped twice or spammed with duplicate receipts. Every hardware fault appends a timestamped entry to the top-right **Notification Center** (`M01-05`) with direct jump to `M17-01` (`Hardware Settings`).
