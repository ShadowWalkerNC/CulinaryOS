# Amber OS — Visual Review Board & Owner Sign-Off Gate (Deliverable 12)

> **Status:** Track B Stage B3–B4 Executive Consolidation & Owner Sign-Off Board
> **Decision Owner:** Nathaniel (`ShadowWalkerNC`) — CEO, Developer, Marketer & Security Lead
> **Scope:** Consolidates all 12 Amber OS deliverables (`01`–`12`), `tokens.json`, 4 vector brand SVGs, offline click-through prototype (`06-interactive-prototypes/index.html`), and reinstated `R04` two-repo boundaries for Pilot-1 safety verification and Stage `3.3` `R03` Native Rust GUI Go/No-Go sign-off.

---

## 1. Consolidated 12-Deliverable Package Index (`docs/design/amber-os/`)

All files below are staged cleanly outside the production repo until Track A Phase 1/2 sign-off lands them under `docs/design/amber-os/` (read-only design feeder; zero production code modified):

| # | File Path (relative to `docs/design/amber-os/`) | Size (Bytes) | Stage | Purpose & Primary Verification Role |
|---|---|---|---|---|
| **01** | [01-design-system-and-components.md](./01-design-system-and-components.md) | `18,750` | B1 | Master design system: `light`/`dark`/`kds_high_contrast` OKLCH layers, role-adaptive defaults, `4dp` grid, 6-state physics, unified shell & core widgets. |
| **02** | [02-application-sitemap.md](./02-application-sitemap.md) | `17,845` | B1 | All 22 Amber OS modules + 11 preserved workflow decisions truth-tagged (`Pilot`, `Live Backend`, `CLI/API only`, `Planned`). |
| **03** | [03-role-and-device-matrix.md](./03-role-and-device-matrix.md) | `15,817` | B1 | Reconciles 4 legacy role enums into canonical RBAC + hardcoded FLSA exclusions, 8 industry editions, 9 device classes, and Icon Rail ↔ Rule 13 Thumb Dock rules. |
| **04** | [04-screen-catalog.md](./04-screen-catalog.md) | `46,991` | B2 | Complete 22-module screen catalog (`M01`–`M22`) with `R04` repo tags, legacy file crosswalks, empty-stub audit, and structural gaps `G1–G4`. |
| **05** | [05-high-fidelity-designs.md](./05-high-fidelity-designs.md) | `38,297` | B3 | Annotated `dp` layout blueprints, token/hex/OKLCH contrast proofs, `isSeatPreview` vs whole-check settle, Manual Drawer Fallback, KDS OLED `#98A6BA` guard, Admin/Devices, Handheld, Signage/CFD, and `R04` Cloud Bridge (`402`). |
| **06** | [06-interactive-prototypes/index.html](./06-interactive-prototypes/index.html) | `74,257` | B3 | 100% offline single-file visual click-through prototype (zero external URLs, decoupled from Deliverable 9) with theme switcher, 5 interactive screens, `⌘K` palette, responsive viewport toggle, 6-state physics, Manual Drawer Fallback, and KDS Bump + `60s` Recall. |
| **07** | [07-device-specific-specs.md](./07-device-specific-specs.md) | `17,153` | B2 | Unified `<768dp`/`768–1279dp`/`>=1280dp` breakpoints, all 9 device specs, commercial peripheral protocols (`:9100`, StarPRNT caveat, RJ12 24V pinout, WisePOS E, Zebra DS2208, `onn. 4K`, Pi5 `:8100`), and `NOT FOR MANUFACTURING` Models `1–3` / Packages `14–20`. |
| **08** | [08-interaction-and-state-specs.md](./08-interaction-and-state-specs.md) | `21,800` | B2 | 6-state widget physics, KDS HID/D-pad keymap + unified aging tiers + `#98A6BA` surface gate, 2D/3D Floor Map pointer/touch/keyboard contract, live `⌘K`, offline idempotency/data-safety state machine, off-lock `scrypt` PIN/session & hardware fallback state machines. |
| **09** | [09-developer-implementation-guidelines.md](./09-developer-implementation-guidelines.md) | `18,091` | B4 | Strictly native Rust GUI (`R03`) engineering contract — **ZERO** React/Electron/DOM/CSS/WebView prescriptions; typed `tokens.json` ingestion, compile-time `48dp`/`64dp` & `#98A6BA` guards, 6-state reducer, direct `LocalStore`/`PaymentSessions`/`SiteService`/`TcpStream :9100` bindings, and `R04` Ed25519 hygiene. |
| **10** | [10-implementation-checklist.md](./10-implementation-checklist.md) | `15,947` | B4 | Ordered verification gates across Pilot 1 `v1.3.2` (`M2` + `scn-001-browser.cjs`), `R04` split (`PR-1..PR-7`), deterministic `culinary doctor ui`, Stage `3.3` `R03` Go/No-Go entry/exit gates, and `R05b–g` certification. |
| **11** | [11-branding-and-assets.md](./11-branding-and-assets.md) | `7,790` | B1 | Amber OS brand narrative, clear-space/minimum-size rules, 1-bit thermal logo spec, and 6-row legacy brand/token conflict deprecation matrix. |
| **12** | [12-visual-review-board.md](./12-visual-review-board.md) | *(this doc)* | B3–B4 | Executive review board, Pilot-1 vs `R03` boundary, resolved legacy defects ledger, `R04` two-repo visual/code split summary, and Owner Go/No-Go sign-off table. |
| **—** | [tokens.json](./tokens.json) | `20,878` | B1 | Machine-readable canonical design token contract (`schemaVersion: "1.0.0"`, `0`-delta OKLCH ↔ sRGB, `contrastPairs`, `roleDefaults`, `industryThemes`, `ergonomics`). |
| **—** | [assets/amber-os-icon.svg](./assets/amber-os-icon.svg) | `1,798` | B1 | `128×128` chamfered console icon emblem (zero `"CulinaryOS"` strings). |
| **—** | [assets/amber-os-horizontal.svg](./assets/amber-os-horizontal.svg) | `2,146` | B1 | `480×120` horizontal wordmark lockup (`"EVERY STATION UNDER CONTROL"`). |
| **—** | [assets/amber-os-vertical.svg](./assets/amber-os-vertical.svg) | `2,187` | B1 | `240×240` stacked PIN/splash lockup (`"UNIFIED HOSPITALITY OS"`). |
| **—** | [assets/amber-os-monochrome.svg](./assets/amber-os-monochrome.svg) | `1,027` | B1 | `128×128` pure 1-bit `#000000`/`#FFFFFF` ESC/POS thermal & bezel etching vector. |

> **Companion Staged Skills:** `.agents/skills/amber-os-design-system/SKILL.md` (`4,908` bytes — governs Track B / `R03` / `R05b–g`) and scoped `.agents/skills/ui-design-system/SKILL.md` (`3,078` bytes — scoped strictly to frozen Pilot-1 `"CulinaryOS"` React SPAs).

---

## 2. Pilot-1 `"CulinaryOS"` React Retention vs. Amber OS `R03` Transition Boundary

| Dimension | Track A Pilot 1 (`R02b` `v1.3.2` — Alley Katz) | Track B / Stage `3.3` Native Rust GUI (`R03`) |
|---|---|---|
| **Brand & Visual Assets** | Retains existing `"CulinaryOS"` React branding & `public/brand/` untouched (`D8`) to prevent pilot churn. | Adopts `"Amber OS"` wordmark, `docs/design/amber-os/assets/amber-os-*.svg`, and `tokens.json` v1.0.0. |
| **Frontend Runtime** | Existing React SPAs (`apps/pos`, `apps/kds`, `apps/admin`) served by Axum HTTP wrapper launching `msedge --app` (`apps/desktop/src-tauri/src/main.rs`). | **Pure Native Rust GUI** (`Deliverable 9`) — zero React, Electron, Tauri-WebView, DOM, CSS, or browser runtime. |
| **Backend Authority** | Single-station Rust `standalone.rs` + `local_store.rs` (`127.0.0.1:3000`, whole-check cash + Z-report, hardened in Stage `2.1–2.2`). | Multi-terminal LAN Rust `site.rs` + PG `001–009` + direct in-process `LocalStore` / `TcpStream :9100` (Node/Hono `apps/server` retired at Stage `3.2`). |
| **Production Code Gate** | Active now in Track A Phase 2 (pinned `CulinaryOS-v1.3.2-Windows-x64.zip`). | **HARD FREEZE:** Zero `R03` production code until live Alley Katz telemetry + Stage `3.0–3.2` + Owner **GO** in §5 below. |

---

## 3. Ledger of Resolved Legacy UX, Navigation, Contrast & Safety Flaws

Every verified defect audited across `CulinaryOS` `HEAD` is explicitly resolved in the Amber OS design & engineering package:

| # | Legacy Flaw & Verified Source | Amber OS Resolution | Verified In |
|---|---|---|---|
| **1** | **Hard `<768px` Mobile Admin Lockout** (`apps/admin/src/components/layout/ResponsiveShell.tsx:169-215`) | Permanently removed. `<768dp` renders unlocked mobile shell with `>=64dp` Bottom Navigation Bar + swipe-down Quick Actions sheet. | `03`, `05`, `06`, `07`, `09` |
| **2** | **CFD Hardcoded `0.0825` Local Tax & Unchecked-Origin `postMessage`** (`apps/pos/src/views/CFDView.tsx:19,36-44`) | Eliminated. `M02-CFD` renders read-only integer-cent totals pushed authoritatively from the local Rust host over authenticated local IPC (`>=56dp` tip/receipt buttons). | `04`, `05`, `07`, `09`, `10` |
| **3** | **4 Structural Admin Navigation & Route Defects (`G1–G4`)** (`CampaignStudio.tsx` unmounted; `/v1/reservations` 0 UI callers; `DesktopSidebar.tsx:51` `/tools` mislabeled; `/displays` & `/interagency/consent` unlinked) | All 4 fixed: `CampaignStudio` mounted (`M16-01`), `Reservations Book` promoted (`M09-02`), `/tools` corrected to `Extensions & Marketplace` (`M18-01`) with Floor Map (`M09-01`) & Devices (`M17`) separated, `/displays` (`M10-01`) & `/interagency/consent` (`M18-03`) explicitly linked. | `04`, `05`, `06`, `10` |
| **4** | **4 Conflicting KDS Aging Scales & Missing Touch KDS Hotkeys** (`TicketCard.tsx` `<10/10-20/>=20` vs `<5/5-10/>=10` vs `12/15m` vs `TvTicketCard.tsx`; 0 keyboard bindings in `Station.tsx`) | Unified onto canonical **`<8m` (`#34D399`) / `8–14m` (`#FBBF24`) / `>=15m` (`#FCA5A5`)** + `>=12m`/`>=15m` course-hold banner + unified HID Bump Bar / D-pad keymap (`Space`/`1–8`/`R`/`S`/Arrows) + `64dp` Bump + `60s` 5-ticket Recall tray. | `05`, `06`, `08`, `09` |
| **5** | **Contrast Regressions (`.cos-btn-primary` Dark White-on-Amber `2.14:1` & KDS `#98A6BA` on `surfaceElevated` `6.37:1`)** (`culinary-theme.css:277`, `tokens.json`) | Atomic `PairedFill` binds dark ink (`#0F141F`/`#090D16`/`#000000`) to every amber fill (`>=8.58:1`). KDS `borderStrong` (`#98A6BA`) is compile-time/doctor restricted to `canvas`/`surface`/`surfaceSubtle` (`>=7.12:1`) — forbidden on `surfaceElevated` (`#1C2331`), where `#FFFFFF`/`#FBBF24`/`#FDE047` apply. | `01`, `05`, `06`, `08`, `09`, `10` |
| **6** | **Mouse-Only 2D/3D Floor Map Drag** (`FloorMap2D.tsx`, `FloorMap3D.tsx`) | Upgraded to unified Pointer + Multi-Touch + Keyboard Nudge (`Arrow` `4%` 2D / `0.5m` 3D snap, `R` rotate, `120s` optimistic seat lock with non-destructive conflict prompt). | `04`, `08`, `09` |
| **7** | **Dead Visual-Only `<kbd>⌘K</kbd>` Chip** (`ResponsiveShell.tsx:52-65`) | Implemented as live `Cmd/Ctrl+K` Global Command Palette (`M01-05`) with strict role + edition filtering, keyboard navigation, and mobile trigger; destructive commands route to Manager-PIN confirmation. | `05`, `06`, `08`, `10` |
| **8** | **Silent Cash Drawer Swallowing & Simulated `ok: true` Hardware Stubs** (`CheckoutView.tsx:205,266`, `standalone.rs:1998-2049`, `daemon/src/main.rs`) | Replaced with honest `TcpStream :9100` / `:8100` states (`Confirmed`, `LoopbackOk`, `Manual Cash Drawer Fallback` paid banner with `drawer_kick_status=manual_fallback`, and `Uncertain Send — Verify Hardware` blocking auto re-kick). | `05`, `06`, `07`, `08`, `09`, `10` |
| **9** | **Unapproved Custom Hardware Misrepresentation Risk** (`docs/hardware/model-1/`, `CULINARYOS_LONG_TERM_VISION.md` §12.2) | Explicitly isolated in `M17-04` under collapsible **`PLANNED / UNAPPROVED — NOT FOR MANUFACTURING`** tags for Models `1–3` & Packages `14–20` alongside honest commercial BOM caveats (StarPRNT emulation, RJ12 24V wiring). | `03`, `05`, `06`, `07`, `10` |

---

## 4. Reinstated `R04` Two-Repository Visual, Brand & Code Ownership Boundary

Aligned with `docs/R04_REPO_SPLIT_CONTRACT.md` (Owner Directive 2026-11-29; executes post-`v1.3.2` pin):

| Domain | Repo 1: `culinaryos` (Public Local Rust + Client) | Repo 2: `culinaryos-cloud` (Private SaaS + Marketing) | Bridge Contract (`/v1/cloud/*`, `contractVersion: 1`) |
|---|---|---|---|
| **UI & Modules Owned** | Local station apps (`M01–M07`, `M09–M15`, `M17–M21`), `apps/{desktop,pos,kds,admin,display,ops,kitchenkit,android-tv,CulinaryOSHandheld}`, `R03` native Rust GUI, `packages/amber-tokens` | Public marketing (`M22-01`), storefront & QR ordering (`M08` `apps/web`, severed from desktop `/menu`), `apps/customer-web`, `apps/recipeos` (`M04-04`), `CampaignStudio` (`M16-01`), Loyalty (`M16-03`), Cloud Control Plane (`M22-02..03`) | Unidirectional trust: Repo 1 never embeds Repo 2 source, `workspace:*` refs, or `supabase/migrations/V1–V21`. |
| **Brand & Design Feeder** | Authoritative host of `docs/design/amber-os/` (`tokens.json`, `assets/amber-os-*.svg`, `01–12` specs). | Consumes versioned Amber OS brand marks & `tokens.json` contract for web/SaaS consistency without depending on Rust toolchain. | Versioned static artifact sync only. |
| **Auth & Secrets Hygiene** | Embeds **pinned Ed25519 public verifying keys ONLY** (`keyId`, `ed25519-dalek`). Zero signing keys, zero HMAC `saas_signing_secret`, zero `SUPABASE_SERVICE_ROLE_KEY`, zero `STRIPE_SECRET_KEY`, zero `ANTHROPIC_API_KEY`. | Holds private Ed25519 signing key, Stripe Connect Standard platform billing keys, Supabase service role, and LLM provider keys strictly in server secret vault. | `SignedSaasGrant_v1` (`Cache-Control: no-store`), `CloudSyncEnvelope_v1` (`batchId` dedupe + SHA-256), `GET /v1/menu/snapshot`, authenticated `/v1/cloud/inbound-orders` (local repricing). |
| **Offline Autonomy Guarantee** | Expired/revoked/offline SaaS triggers `402 SAAS_GRANT_EXPIRED` **strictly on cloud-bridge features**; local POS, KDS, cash settlement, 24V drawer, and FLSA Z-Reports remain **100% operational**. | Cloud outage never halts live dining-room service. | Verified in `R04` `PR-7` and interactive prototype `Cloud Bridge Status` tab. |

---

## 5. Owner Sign-Off & Stage `3.3` Go/No-Go Decision Table

**Reviewer / Approver:** Nathaniel (`ShadowWalkerNC`)
**Review Protocol:** Inspect `06-interactive-prototypes/index.html` offline in a browser (verify Dark/Light/OLED themes, POS Manual Drawer Fallback, KDS Bump + `60s` Recall, `Cmd/Ctrl+K`, Mobile `<768dp` unlock, and Cloud `402` autonomy), then record binding decisions below.

| Decision Gate | Scope Covered | Decision (`[ ]` Check One) | Owner Initials & Date | Notes / Conditions |
|---|---|---|---|---|
| **Gate A — Track B Design Package Landing** | Approve landing `docs/design/amber-os/` (`01–12`, `tokens.json`, `assets/*.svg`) + `.agents/skills/amber-os-design-system/SKILL.md` as canonical read-only design feeder (Pilot 1 untouched). | `[ ] APPROVE` / `[ ] REVISE` | `_________` | |
| **Gate B — `R04` Two-Repo Split Defaults** | Confirm post-`v1.3.2` defaults before `PR-5`/`PR-6`: (1) `apps/mobile` -> Repo 1, (2) `packages/sdk` -> source in Repo 1 / versioned in Repo 2, (3) Ed25519 `keyId` rotation owned by `ShadowWalkerNC`. | `[ ] CONFIRM DEFAULTS` / `[ ] OVERRIDE` | `_________` | |
| **Gate C — Stage `3.3` `R03` Native Rust GUI Go/No-Go** | **Only after Alley Katz `v1.3.2` live telemetry + Stages `3.0–3.2` pass:** Authorize starting `R03` pure native Rust GUI implementation per Deliverable 9 & Gate 4 (`10-implementation-checklist.md`). | `[ ] GO (Start R03)` / `[ ] HOLD (Stay on Pilot React)` / `[ ] DEFER` | `_________` | *Requires Pilot 1 telemetry attached* |
| **Gate D — Post-Pilot `R05b–g` & Hardware Manufacturing Freeze** | Reaffirm Custom Models `1–3` & Proposed Packages `14–20` remain **NOT FOR MANUFACTURING** and `R05b–g` slices remain individually gated. | `[ ] AFFIRM FREEZE` / `[ ] AUTHORIZE SPECIFIC SLICE` | `_________` | |
