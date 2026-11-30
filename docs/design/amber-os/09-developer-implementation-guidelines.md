# Amber OS — Native Rust GUI Implementation Guidelines (Deliverable 9)

> **Status:** Track B Stage B4 Canonical Engineering Contract (`R03` Deferred Native Rust GUI Target)
> **STRICT RUNTIME BOUNDARY (NON-NEGOTIABLE):** Deferred `R03` is a **pure native Rust GUI** architecture. This specification contains **ZERO** React, Electron, Tauri-WebView, browser DOM, HTML, CSS, or Tailwind prescriptions for `R03`.
> **Decoupled Prototype Disclosure:** `06-interactive-prototypes/index.html` is a standalone offline visual click-through mock **only** — it is completely decoupled from `R03` engineering and MUST NOT be embedded, wrapped, or shipped as a runtime shell.
> **Pilot 1 Retention Gate (D8):** Track A Pilot 1 (`R02b`, Alley Katz Station 1) remains on the frozen legacy `"CulinaryOS"` React SPAs served via the Axum/`msedge --app` launcher (`apps/desktop/src-tauri/src/main.rs`) until live pilot telemetry passes and Owner Nathaniel (`ShadowWalkerNC`) records **GO** at Stage `3.3`. Zero `R03` production code executes before Stage `3.3` sign-off.

---

## 1. Strongly Typed Token Ingestion (`docs/design/amber-os/tokens.json`)

The `R03` workspace adds a pure-Rust, zero-browser token crate (`packages/amber-tokens` in **Repo 1 `culinaryos`**) that deserializes and validates `docs/design/amber-os/tokens.json` (`schemaVersion: "1.0.0"`) at build time (`build.rs` or `include_str!`) into immutable `const`/typed structs.

### 1.1 Core Rust Token Schema

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ThemeMode {
    Light,
    Dark,
    KdsHighContrast,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RoleProfile {
    Foh,
    BohKds,
    ManagerAdmin,
    Executive,
    GuestKiosk,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum IndustryOverlay {
    FullServiceRestaurant,
    FoodTruckQsr,
    HotelHospitality,
    HealthcareDietary,
    SeniorLivingDining,
    CateringCommissary,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ColorSrgb {
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub a: u8,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OklchColor {
    pub l: f32,
    pub c: f32,
    pub h: f32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TokenColor {
    pub srgb: ColorSrgb,
    pub oklch: OklchColor,
}

#[derive(Debug, Clone, Copy)]
pub struct SemanticTokens {
    pub canvas: TokenColor,
    pub surface: TokenColor,
    pub surface_subtle: TokenColor,
    pub surface_elevated: TokenColor,
    pub text_primary: TokenColor,
    pub text_secondary: TokenColor,
    pub text_muted: TokenColor,
    pub text_inverse: TokenColor,
    pub accent_primary: TokenColor,
    pub accent_primary_text: TokenColor,
    pub accent_interactive: TokenColor,
    pub accent_interactive_text: TokenColor,
    pub status_success: TokenColor,
    pub status_success_text: TokenColor,
    pub status_warning: TokenColor,
    pub status_warning_text: TokenColor,
    pub status_danger: TokenColor,
    pub status_danger_text: TokenColor,
    pub status_info: TokenColor,
    pub status_info_text: TokenColor,
    pub border_subtle: TokenColor,
    pub border_strong: TokenColor,
}

#[derive(Debug, Clone, Copy)]
pub struct SpacingDp(pub f32);

#[derive(Debug, Clone, Copy)]
pub struct ContrastPairSpec {
    pub theme: ThemeMode,
    pub name: &'static str,
    pub min_ratio: f64,
}
```

### 1.2 Role-Adaptive Resolution Function

Runtime theme resolution is deterministic and zero-allocation:

```rust
pub fn resolve_theme(
    role: RoleProfile,
    user_override: Option<ThemeMode>,
) -> ThemeMode {
    let (default_mode, allowed): (ThemeMode, &[ThemeMode]) = match role {
        RoleProfile::Foh => (ThemeMode::Light, &[ThemeMode::Light, ThemeMode::Dark]),
        RoleProfile::BohKds => (ThemeMode::KdsHighContrast, &[ThemeMode::KdsHighContrast, ThemeMode::Dark]),
        RoleProfile::ManagerAdmin | RoleProfile::Executive => (ThemeMode::Dark, &[ThemeMode::Light, ThemeMode::Dark]),
        RoleProfile::GuestKiosk => (ThemeMode::Light, &[ThemeMode::Light, ThemeMode::Dark]),
    };
    match user_override {
        Some(mode) if allowed.contains(&mode) => mode,
        _ => default_mode,
    }
}
```

- **Typography Contract:** Bundle `Inter` (UI sans) and `JetBrains Mono` (tabular numerals `tnum` feature flag enabled at font-shaper level) directly as static font binaries in Repo 1 — zero remote font loading. Every currency (`i64` integer cents), delta, weight, PIN readout, and elapsed ticket timer MUST shape with `JetBrains Mono` + tabular figures.

---

## 2. Compile-Time & Unit-Test Ergonomic & Contrast Invariants

Amber OS converts design rules into **unbypassable Rust type guarantees** verified by `cargo test --locked --offline` and `culinary doctor ui`.

### 2.1 Touch Target & Gap Newtype Guards

```rust
pub struct TouchTargetDp {
    width: f32,
    height: f32,
}

impl TouchTargetDp {
    pub const MIN_STANDARD: f32 = 48.0;
    pub const MIN_KIOSK_OR_KEYPAD: f32 = 56.0;
    pub const MIN_KDS_BUMP: f32 = 64.0;
    pub const MIN_POINTER_ONLY: f32 = 44.0;
    pub const MIN_GAP: f32 = 8.0;

    pub const fn standard(width: f32, height: f32) -> Self {
        assert!(width >= Self::MIN_STANDARD && height >= Self::MIN_STANDARD);
        Self { width, height }
    }

    pub const fn kds_bump(width: f32, height: f32) -> Self {
        assert!(width >= Self::MIN_STANDARD && height >= Self::MIN_KDS_BUMP);
        Self { width, height }
    }
}
```

### 2.2 KDS `borderStrong` (`#98A6BA`) Surface Invariant & Ink Pairing Guard

To make the `6.37:1` KDS `surfaceElevated` contrast defect and legacy white-on-amber defect **unrepresentable in Rust**:

```rust
/// Surfaces where KDS borderStrong (#98A6BA) meets >= 7.0:1:
/// Canvas (8.50:1), Surface (7.82:1), SurfaceSubtle (7.12:1).
/// SurfaceElevated (#1C2331 -> 6.37:1) is intentionally excluded.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KdsBorderStrongSurface {
    Canvas,
    Surface,
    SurfaceSubtle,
}

/// Elevated modals/popovers on SurfaceElevated (#1C2331) MUST pick from
/// high-luminance border tokens (>= 7.0:1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KdsElevatedBorderToken {
    TextPrimary,       // #FFFFFF
    AccentPrimary,     // #FBBF24
    AccentInteractive, // #FDE047
}

/// Filled semantic buttons bind fill + ink as an atomic pair, making
/// white-on-amber impossible.
#[derive(Debug, Clone, Copy)]
pub struct PairedFill {
    pub background: TokenColor,
    pub foreground: TokenColor,
}

impl SemanticTokens {
    pub const fn primary_amber_fill(&self) -> PairedFill {
        PairedFill {
            background: self.accent_primary,
            foreground: self.accent_primary_text,
        }
    }
}
```

### 2.3 Build-Time & `culinary doctor ui` Validation

- `packages/amber-tokens` unit tests parse `docs/design/amber-os/tokens.json` and compute exact WCAG 2.1 relative luminance for every entry in `contrastPairs` (`light`, `dark`, `kds_high_contrast`), failing CI if any ratio drops below `minRatio` (`4.5`, `3.0` non-text border, or `7.0` KDS) or if OKLCH ↔ sRGB roundtrip exceeds `0` sRGB channel delta.
- `culinary doctor ui` (`cli/src/commands/system.ts`) validates `docs/design/amber-os/tokens.json` mathematically (zero `ok: true` stubs) and checks ergonomic constants (`minTouchTargetDp == 48`, `kdsBumpMinHeightDp == 64`, `minTouchGapDp == 8`, `activeScaleRatio == 0.97`, `disabledOpacity == 0.5`).

---

## 3. Deterministic Six-State Widget Physics State Machine

Every interactive widget in `R03` shares one pure-Rust state reducer independent of the underlying GPU rendering crate:

```rust
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SizeDp {
    pub width: f32,
    pub height: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DisabledReason {
    PermissionRequired,
    FlsaExcluded,
    Item86d,
    CardOfflineRejected,
    AutoRekickBlocked,
    SeatSplitGated,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum WidgetState {
    Idle,
    Hover,
    FocusVisible,
    Active { elapsed_ms: u16 },
    LoadingFixedBounds { locked_size: SizeDp },
    Disabled { reason: Option<DisabledReason> },
    SuccessFlash { locked_size: SizeDp, remaining_ms: u16 },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum WidgetEvent {
    PointerEnter,
    PointerLeave,
    FocusGained,
    FocusLost,
    PressDown,
    PressCommit { measured_size: SizeDp },
    AsyncOk { flash_ms: u16 },
    AsyncErr,
    Tick { dt_ms: u16 },
    SetDisabled(Option<DisabledReason>),
}
```

### 3.1 Physics & Rendering Rules
1. **`Active` Scale Transform:** Render a centered uniform affine scale transform of **`0.97`** (`activeScaleRatio`) interpolated over **`75ms–100ms` ease-out** in the GPU scene graph without mutating layout geometry (`SizeDp` stays constant -> zero sibling reflow).
2. **`FocusVisible` Ring:** Paint a solid **`2.0dp`** stroke in `accent_primary` / `accent_interactive` inset/outset by **`2.0dp`** (`focusRingOffsetDp`) on keyboard, `⌘K`, HID bump-bar, and TV D-pad focus.
3. **`LoadingFixedBounds` Anti-Double-Submit:** On `PressCommit`, snapshot `measured_size: SizeDp`, lock layout box to `locked_size`, set label alpha `0.0`, draw centered spinner, and ignore all subsequent `PressDown` / `PressCommit` events until `AsyncOk` or `AsyncErr`.
4. **`Disabled` Opacity:** Render at `0.5` alpha (`disabledOpacity`), keep exact `Idle` bounds, and surface `DisabledReason` in accessible metadata / status caption (never silently swallow taps).

---

## 4. Breakpoints, Shell Topology & Input Abstraction

Native layout passes consume physical framebuffer size divided by OS DPI scale factor (`logical_dp = physical_px / scale_factor`):

| `ViewportClass` (`dp`) | Shell Layout Geometry | Ticket / Inspector Pattern | Input Priority |
|---|---|---|---|
| `Mobile` (`< 768.0dp`) | Slim `48–56dp` top header + **unlocked** sticky `>= 64dp` Bottom Navigation / Rule 13 Thumb Dock (zero side rail) | Stacked vertical feed + `<= 85%` swipe-down bottom sheet | Touch primary |
| `Handheld` (`< 768.0dp`, `M02-HH`) | Ultra-slim `44dp` context header + mandatory `>= 68dp` Bottom Thumb-Zone Dock (`View Ticket`, `Send`, `Fire`, `Pay`) | Bottom sheet modifiers; `>= 72dp` optional PIN keypad | Single-thumb touch |
| `Tablet` (`768.0..1280.0dp`) | `64dp` collapsed left icon rail (expands as `240dp` modal overlay) + Workspace Tabs + `⌘K` | `>= 1024dp`: dual-pane (`360dp` ticket); `768–1023dp`: right slide-over sheet | Touch + pointer |
| `Desktop` (`>= 1280.0dp`) | `64dp`/`240dp` collapsible left rail + Workspace Tabs + `⌘K` + Notifications + optional `360dp` right AI drawer (collapsed/OFF by default) | Dual-pane (`360–400dp` ticket/inspector) + inline toolbar | Pointer + keyboard + touch |
| `KdsRail` (`M03`, `>= 1024.0dp`) | Zero side rails; `56dp` All-Day bar + horizontal card grid (`320–380dp` cards, `64dp` bump footer) + `64dp` Pacing & `60s` Recall tray | Multi-column aging grid | Gloved touch + USB HID Bump Bar (`Space`/`1–8`/`R`/`S`) |
| `SignageTv` (`M10`, `1080p/4K`) | Full-bleed read-only with mandatory `>= 32dp` overscan safe margin | Public fields only; D-pad `MENU (82)` overlay | Android TV D-pad |

- **Unified Input Event Enum:** Normalize pointer, multi-touch, keyboard, USB HID barcode wedge (Enter-terminated burst buffer with `statusInfo` focus indicator), HID bump bar, and TV D-pad into one `AmberInputEvent` stream so 2D/3D Floor Maps (`M09-01`, `4%` 2D / `0.5m` 3D grid snap, `120s` optimistic seat lock) and KDS work seamlessly without mouse-only handlers.

---

## 5. Direct Bindings to Rust Core (`packages/native`)

`R03` binds directly to the authoritative Rust domain crates in **Repo 1 (`culinaryos`)** — zero Node/Hono runtime dependency (`apps/server` freezes/retires post-pilot at Stage `3.2`).

### 5.1 Persistence, Locking & Offline Outbox (`local_store.rs` & `site.rs`)
1. **Single-Station Authority (`LocalStore`):**
   - `culinaryos.db` persists `{ sha256, state }` atomically via `NamedTempFile` -> `sync_all()` -> `persist()`.
   - Guarded by exclusive OS file lock `culinaryos.db.lock` (`try_lock()`; contention surfaces structured `409 Conflict` UI error).
   - Every mutation passes a pre-allocated idempotency key (`delta-<uuid>` / `ios-<UUID>`) recorded in `applied_operations`, `cash_operation_orders`, `seat_cash_receipts`, and `seat_split_cancellations`; conflicting payloads return `409 Conflict`.
   - Money is strictly `i64` integer cents across every model, widget formatter, receipt line, and Z-Report total.
2. **Multi-Terminal LAN Authority (`SiteService`, `packages/native/src/site.rs` + PG `001–009`):**
   - Connects under least-privilege `culinaryos_app` PostgreSQL role with per-tenant RLS active on every table.
   - Uses `cs_` 12-hour sessions and `009` pairing RPCs (`issue_native_pairing` / `redeem_native_pairing`).
   - Appends committed domain events (`order.created`, `kds.ticket.bumped`, `payment.cash.settled`, `drawer.closed`) to `sync_outbox` for asynchronous cloud relay.
3. **Offline Safety Rules:**
   - Only transport failures (unreachable LAN hub) enter the partitioned offline queue; server `4xx`/`5xx` responses never enqueue offline.
   - Offline card attempts or any payload containing PAN/CVV/track1/track2/magstripe/emv_tag abort immediately with `CARD_OFFLINE_REJECTED`.

### 5.2 PIN Auth, Sessions & FLSA Gates (`pin_verifier.rs`, `payment_session.rs`)
- **Off-Lock `scrypt` Verification:** Run `pin_verifier` (`N = 2^14, r = 8, p = 1`, constant-time `ct_eq`) inside `tokio::task::spawn_blocking` gated by `PIN_LOGIN_VERIFY_SEMAPHORE` (`Semaphore::new(2)`). Enforce 5-fail/30s `429 PIN_RETRY_LIMIT` backoff and reject factory PINs (`"1234"`, `"5678"`) on payment/admin actions.
- **`PaymentSessions`:** In-memory `900s` (`15m`) per-device payment session invalidated immediately on restart, `pin_digest` change, role change, site change, or device revocation. BOH roles (`Cook`, `Prep`, `Dishwasher`) are rejected unconditionally.
- **Hardcoded FLSA Exclusion (`AGENTS.md` Rule 9):** `is_tip_pool_eligible(role)` returns `false` unconditionally for `Owner`, `Manager`, `Supervisor`, `ExecutiveChef`, `BrandOwner`, `RegionalDirector`, and `CommissaryManager` — non-configurable in UI and storage.

### 5.3 Hardware Peripheral Adapter (`tokio::net::TcpStream` `:9100` & Edge Daemon `:8100`)
- **Direct ESC/POS Transport:** Native Rust opens `tokio::net::TcpStream::connect_timeout` to `<printer_ip>:9100` (or `127.0.0.1:8100` for Raspberry Pi 5 ARM64 `/dev/usb/lp0` daemon) and emits verified bytes:
  - Pin 2 Drawer Kick: `[0x1B, 0x70, 0x00, 0x19, 0xFA]`
  - Pin 5 Drawer Kick: `[0x1B, 0x70, 0x01, 0x19, 0xFA]`
  - Star `TSP143IV` profiles require explicit `EscPosEmulation` or `StarPrnt` driver selection before dispatch.
  - Thermal receipt header rasterizes `assets/amber-os-monochrome.svg` at 1-bit `>= 200px` (`203 DPI`).
- **Typed Honest Result Enum:**
  ```rust
  pub enum HardwareDispatchResult {
      Confirmed,
      LoopbackOk,
      ManualFallback { reason: String },
      UncertainSend { bytes_written: usize },
  }
  ```
  - `ManualFallback` renders the persistent `Manual Cash Drawer Fallback` banner while keeping the cash sale settled (`drawer_kick_status=manual_fallback`).
  - `UncertainSend` renders `Uncertain Send — Verify Hardware` and sets `DisabledReason::AutoRekickBlocked` so the cash drawer is never popped twice automatically.
- **CFD Authoritative Push (`M02-CFD`):** Local Rust POS pushes read-only integer-cent `CfdProjection { line_items, subtotal_cents, tax_cents, total_cents }` over an authenticated local IPC channel — CFD never computes tax locally and never accepts unverified cross-process messages.

---

## 6. `R04` Two-Repository Hygiene & Security Boundaries

Per `docs/R04_REPO_SPLIT_CONTRACT.md`, `R03` enforces strict unidirectional trust between **Repo 1 (`culinaryos`)** and **Repo 2 (`culinaryos-cloud`)**:

| Boundary Concern | Repo 1 (`culinaryos` — Public Local Rust + GUI) | Repo 2 (`culinaryos-cloud` — Private SaaS + Marketing) |
|---|---|---|
| **Runtime Scope** | Native Rust GUI (`R03`), `packages/native`, `packages/hardware`, `packages/db/migrations/001–009`, 10 calculation engines, `cli/`, local MCP | Marketing site, guest storefront (`apps/web`, severed from desktop `/menu` mount), `apps/recipeos`, `apps/customer-web`, `packages/cloud-bridge-server`, `supabase/migrations/V1–V21` |
| **Grant Cryptography (`cloud_bridge.rs`)** | `ed25519-dalek` **pinned public verifying keys ONLY** indexed by `keyId` (supporting rotation overlap). Zero private keys, zero HMAC `saas_signing_secret`, production `demo-enroll` disabled. | Private Ed25519 signing key in server secret vault; issues `SignedSaasGrant_v1` (`contractVersion: 1`, `Cache-Control: no-store`). |
| **Wire Bridge (`/v1/cloud/*`)** | Pushes `CloudSyncEnvelope_v1` (`batchId`, `payloadSha256`), pulls `GET /v1/menu/snapshot` (`contentSha256` verified atomically), validates Bearer relay + `externalOrderId` dedupe + local menu repricing on `/v1/cloud/inbound-orders`. | Verifies Ed25519 grant + `customerId` tenant match + `batchId` first-write-wins dedupe; hosts Stripe Connect Standard platform billing. |
| **Failure Autonomy** | Expired/revoked/unreachable SaaS returns `402 SAAS_GRANT_EXPIRED` **only** on cloud bridge actions; local POS, KDS, cash, drawer, and Z-Report stay **100% operational**. | Never blocks local station transactions. |
| **Forbidden Secrets in Repo 1** | CI secret scan (`gitleaks`) MUST fail if `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, Ed25519 private keys, HMAC `CULINARYOS_SAAS_SIGNING_SECRET`, `ANTHROPIC_API_KEY`, or signing keystores appear in Repo 1. | Stored strictly in encrypted SaaS environment/secret vault. |
| **AI Feature Flag (`AGENTS.md` Rule 6)** | Right `360dp` AI drawer (`M19-02`) compiles behind an **off-by-default** feature flag; every invocation logs token counts to `ai_prompt_log`. | Cloud autopilot orchestration & billing tiers live in Repo 2. |
