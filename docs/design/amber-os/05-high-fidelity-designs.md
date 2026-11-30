# Amber OS — High-Fidelity Annotated Design Specifications (Deliverable 5)

> **Status:** Track B Stage B3 Canonical Specification (Read-Only Design Contract)
> **Target Runtime:** Framework-agnostic native Rust GUI (`R03`) expressed in density-independent pixels (`dp`) and `tokens.json` (`schemaVersion: "1.0.0"`).
> **Legacy Pilot 1 Boundary (D8):** Track A Pilot 1 (`R02b`, Alley Katz Station 1) remains on the existing `"CulinaryOS"` React SPAs + Rust `packages/native/src/standalone.rs` untouched until Stage `3.3` Owner Go/No-Go.
> **Reinstated `R04` Two-Repo Boundary:** Local operational shells (`M01`, `M02`, `M03`, `M10`, `M17`, `M20`) live strictly in **Repo 1 (`culinaryos`)** with zero SaaS secrets; cloud storefronts, billing, and grant issuance (`M22`) live strictly in **Repo 2 (`culinaryos-cloud`)** over the versioned `/v1/cloud/*` (`contractVersion: 1`) bridge.

---

## 1. Global Geometry, Token Parity & Contrast Proof Baseline

All 4 core shells below strictly consume `docs/design/amber-os/tokens.json` (`0`-delta OKLCH ↔ sRGB). Legacy `.cos-btn-primary` white text on Warm Amber (`#FFFFFF` on `#F59E0B` = `2.14:1` fail) is banned across every surface.

| Token Key (`tokens.json`) | `light` Hex / OKLCH | `dark` Hex / OKLCH | `kds_high_contrast` Hex / OKLCH | Verified Contrast Floor |
|---|---|---|---|---|
| `canvas` | `#F8F9FA` / `oklch(0.9816 0.0017 247.84)` | `#090D16` / `oklch(0.1596 0.0203 265.58)` | `#000000` / `oklch(0 0 0)` | Backdrop plane |
| `surface` | `#FFFFFF` / `oklch(1 0 0)` | `#121824` / `oklch(0.2091 0.0257 263.78)` | `#0B0E14` / `oklch(0.1635 0.0136 264.09)` | Primary cards/panels |
| `surfaceSubtle` | `#F1F3F5` / `oklch(0.9632 0.0034 247.86)` | `#1A2233` / `oklch(0.2527 0.0344 264.68)` | `#141923` / `oklch(0.2132 0.0213 263.96)` | Input wells, strips |
| `surfaceElevated` | `#FFFFFF` / `oklch(1 0 0)` | `#1E283D` / `oklch(0.278 0.0416 264.36)` | `#1C2331` / `oklch(0.256 0.0285 263.87)` | Modals, `⌘K`, popovers |
| `textPrimary` | `#0F141F` / `oklch(0.1918 0.0238 265.37)` | `#F8FAFC` / `oklch(0.9842 0.0034 247.86)` | `#FFFFFF` / `oklch(1 0 0)` | `18.42:1` L · `16.98:1` D · `19.32:1` KDS (on `surface`) |
| `textSecondary` | `#475569` / `oklch(0.4455 0.0374 257.28)` | `#CBD5E1` / `oklch(0.869 0.0198 252.89)` | `#E2E8F0` / `oklch(0.9288 0.0126 255.51)` | `7.58:1` L · `11.97:1` D · `15.67:1` KDS |
| `textMuted` | `#526075` / `oklch(0.4854 0.0381 258.36)` | `#94A3B8` / `oklch(0.7107 0.0351 256.79)` | `#CBD5E1` / `oklch(0.869 0.0198 252.89)` | `5.74:1` L · `6.20:1` D · `>= 7.0:1` KDS (on `surfaceSubtle`) |
| `accentPrimary` / `...Text` | `#F59E0B` / `#0F141F` | `#F59E0B` / `#090D16` | `#FBBF24` / `#000000` | `8.58:1` L · `9.05:1` D · `12.58:1` KDS |
| `accentInteractive` / `...Text` | `#B45309` / `#FFFFFF` | `#FBBF24` / `#090D16` | `#FDE047` / `#000000` | `5.02:1` L · `11.64:1` D · `15.93:1` KDS |
| `statusSuccess` / `...Text` | `#047857` / `#FFFFFF` | `#10B981` / `#090D16` | `#34D399` / `#000000` | `5.48:1` L · `>= 7.0:1` D · `10.05:1` KDS |
| `statusWarning` / `...Text` | `#F59E0B` / `#0F141F` | `#F59E0B` / `#090D16` | `#FBBF24` / `#000000` | `8.58:1` L · `9.05:1` D · `12.58:1` KDS |
| `statusDanger` / `...Text` | `#B91C1C` / `#FFFFFF` | `#F87171` / `#090D16` | `#FCA5A5` / `#000000` | `6.47:1` L · `6.42:1` D · `10.18:1` KDS |
| `statusInfo` / `...Text` | `#1D4ED8` / `#FFFFFF` | `#60A5FA` / `#090D16` | `#38BDF8` / `#000000` | `6.70:1` L · `6.99:1` D · `9.02:1` KDS |
| `borderSubtle` | `#CBD5E1` / `oklch(0.869 0.0198 252.89)` | `#263248` / `oklch(0.3167 0.0429 262.14)` | `#475569` / `oklch(0.4455 0.0374 257.28)` | Passive `1dp` dividers |
| `borderStrong` | `#64748B` / `oklch(0.5544 0.0407 257.42)` | `#64748B` / `oklch(0.5544 0.0407 257.42)` | `#98A6BA` / `oklch(0.7207 0.0332 257.25)` | `4.76:1` L · `3.73:1` D · KDS `8.50/7.82/7.12:1` (**banned on `surfaceElevated`**) |

---

## 2. Surface 1 — POS Terminal (`M02`: Dark Workstation & Light Daylight)

**Repo Ownership:** `Repo 1 Local` (`culinaryos`).
**Role Theme Binding:** `foh` defaults to `light` (daylight patio/dining room), allows toggle to `dark` (evening bar / low-light counter); `manager_admin` defaults to `dark`.
**Reconciliation Notes:** Replaces legacy `CheckoutView.tsx:584` fixed `w-[480px]` non-stacking right rail and silent `.catch(() => {})` drawer kick swallowing (`CheckoutView.tsx:205,266`).

### 2.1 Annotated `dp` Layout Geometry

#### A. Desktop & Countertop Touchscreen POS (`>= 1280dp` and `1024–1279dp` Dual-Pane)
```
┌────┬───────────────────────────────────────────────────────────────┬───────────────────────────────┐
│Rail│ TOP UTILITY BAR (56dp height · surface · 1dp borderSubtle)    │ STATION STATUS & TICKET HEAD  │
│64dp│ [Tabs: Floor | T-14 | Bar-03] [⌘K Search 240dp] [Bell] [AI]   │ [Table 14 · 4 Guests] [Seat▼] │
│(or ├───────────────────────────────────────────────────────────────┼───────────────────────────────┤
│240 │ CATEGORY STRIP (56dp · horizontal 48dp chips · 8dp gap)       │ ⚠ SEAT PREVIEW BANNER (44dp)  │
│dp  │ [All] [Starters] [Mains*] [Drinks] [Desserts] [86'd: 2]       │ (ONLY when isSeatPreview=true)│
│exp)├───────────────────────────────────────────────────────────────┤ "Viewing Seat 2 only —        │
│    │                                                               │  Whole-Check Settle Active"   │
│[A] │ MENU GRID CANVAS (canvas · 16dp outer pad · 12dp grid gap)    │ [Show All Seats (48dp)]       │
│Home│ ┌─────────────┐ ┌─────────────┐ ┌─────────────┐              ├───────────────────────────────┤
│POS*│ │ Smash Burger│ │ Ribeye 14oz │ │ Truffle Fry │              │ ITEMIZED TICKET (360–400dp)   │
│Tab │ │ $16.50 mono │ │ $44.00 mono │ │ 86'd Badge  │              │ S1 · C1  Smash Burger   16.50 │
│KDS │ │ [Allergens] │ │ [Mod req]   │ │ (disabled)  │              │   + No Onion, Med Rare        │
│Z-R │ │ min 96x88dp │ │ min 96x88dp │ │ opacity 0.5 │              │ S2 · C1  Calamari       14.00 │
│Dev │ └─────────────┘ └─────────────┘ └─────────────┘              │ ───────────────────────────── │
│    │                                                               │ Subtotal    $30.50 (mono)     │
│─── │                                                               │ Tax (8.0%)   $2.44 (mono)     │
│PIN │                                                               │ TOTAL       $32.94 (28dp mono)│
│Lock├───────────────────────────────────────────────────────────────┼───────────────────────────────┤
│    │ HARDWARE / OFFLINE STATUS STRIP (36dp · surfaceSubtle)        │ STICKY TENDER & ACTION DOCK   │
│    │ ● Printer :9100 OK · ● Drawer RJ12 · ● Local Sync (0 queued)  │ [Send (48dp)] [Hold] [Comp*]  │
│    │ (or ⚠ Manual Cash Drawer Fallback / Offline Queue N pending)  │ [CASH TENDER $32.94 (56dp)]   │
└────┴───────────────────────────────────────────────────────────────┴───────────────────────────────┘
```

- **Left Icon Rail:** `64dp` collapsed (`tokens.json#ergonomics.iconRailCollapsedWidthDp`), expands to `240dp` (`iconRailExpandedWidthDp`) on desktop (`>=1280dp`) or as `240dp` modal overlay on `1024–1279dp` tablets. Every rail item is `>= 48×48dp` with `8dp` vertical spacing and `8dp` radius.
- **Right Ticket / Checkout Pane:** `360dp` at `1024–1279dp`; `384–400dp` at `>=1280dp` (never hardcoded `480px` without responsive collapse). Background `surface`, separated from `canvas` by `1dp` `borderSubtle`.
- **Checkout Modal / Slide-Over Keypad (`M02-03`):**
  - Quick-tender bills row (`Exact`, `$5`, `$10`, `$20`, `$50`, `$100`): `>= 56×56dp` targets (`8dp` gap) in `JetBrains Mono` (`tabularNums: true`, `18dp` bold).
  - Change-due readout: `posTotal` (`28dp` `JetBrains Mono`) inside `surfaceSubtle` well with `1dp` `borderStrong`.
  - Primary **Settle Whole Check (Cash)** CTA: `56dp` height, `accentPrimary` (`#F59E0B`) fill + `accentPrimaryText` (`#0F141F` light `8.58:1` / `#090D16` dark `9.05:1`), implementing full 6-state button physics (`active: 0.97`, `loading_fixed_bounds`).
  - **Comp / Void** trigger: `48dp` height `destructive` (`statusDanger` + `statusDangerText`), strictly gated by Manager-PIN modal (`M20-01`).

#### B. Tablet (`768–1023dp`) & Mobile (`< 768dp`) Responsive Degradation
- **`768–1023dp`:** `64dp` collapsed left rail + full-width menu grid; ticket opens as a `360–400dp` right slide-over sheet triggered from a sticky `64dp` bottom thumb bar (`View Ticket ($32.94)` + `Send` + `Pay`).
- **`< 768dp`:** Zero left rail; slim `48dp` top context header (`Table 14`, Offline pill, Menu drawer trigger). Menu categories & items stack in a 2-column grid (`>= 88dp` tile height). Primary checkout & Send actions lock into a sticky **`64dp` Rule 13 Bottom Thumb-Zone Bar** (`View Bag (3)` `48dp` + `Pay $32.94` `48dp`, `8dp` gap). Tapping `Pay` raises an `<= 85%` viewport height swipe-down bottom sheet containing the `56dp` cash keypad and whole-check total.

### 2.2 Explicit `isSeatPreview` vs Whole-Check Settlement Separation

To prevent cashier confusion while `R05a` server seat-split HTTP remains gated until Stage `3.1`:
1. **Seat Filter Active (`isSeatPreview == true`):**
   - Renders a persistent `44dp` `statusInfo` banner at the top of the ticket pane (`#1D4ED8` / `#FFFFFF` `6.70:1` light; `#60A5FA` / `#090D16` `6.99:1` dark): *"Seat 2 Preview Only — Cash settles full table check ($32.94)"*.
   - Displays an explicit `>= 48dp` **`Show All Seats`** button (`secondary_surface` + `borderStrong`) inline.
   - The **Settle Cash** button label explicitly prints the **whole-check integer-cent total** (`Settle Full Check $32.94`), never the filtered seat subtotal, and disables partial-seat tender submission until Stage `3.1` activates `/v1/checks/allocate`.
2. **All Seats Active (`isSeatPreview == false`):**
   - Banner disappears; all seats render grouped (`S1`, `S2`, ...) with exact whole-check integer-cent subtotal, tax, and total.

### 2.3 Manual Cash Drawer Fallback Paid Banner (`!kicked` State)

When `/v1/payments/cash` succeeds (`paid_cents == total_cents`) **and** `/v1/hardware/kick-drawer` fails (`!kicked`, connection refused, or printer unconfigured):
- **Never** revert the settled sale and **never** swallow the drawer failure silently.
- Display a persistent `surfaceElevated` confirmation card crowned by a full-width `statusWarning` banner (`#F59E0B` fill, `#0F141F` light / `#090D16` dark text, `>= 8.58:1`):
  - **Headline (`18dp` bold):** `CHECK PAID ($32.94) — MANUAL CASH DRAWER FALLBACK`
  - **Subtext (`14dp` `textPrimary`):** `Cash sale settled (#CHK-1042) · Change Due: $7.06 (mono). Printer 192.168.1.50:9100 unreachable — open cash drawer manually with key.`
  - **Audit Chip (`28dp`):** `drawer_kick_status: manual_fallback`
  - **Actions (`>= 48dp` height, `8dp` gap):**
    1. Primary (`primary_amber`): **`Drawer Opened Manually (Confirm)`** — logs operator confirmation and closes checkout.
    2. Secondary (`outline` + `borderStrong`): **`Retry Printer / Kick`** — attempts one clean TCP `:9100` retry.
- **Ambiguous Hardware Timeout (`UNCERTAIN_SEND_VERIFY`):**
  - Banner uses `statusDanger` outline + `statusWarning` badge: **`UNCERTAIN SEND — VERIFY HARDWARE (Auto Re-Kick Blocked)`**.
  - Automatic re-kick is **disabled** (`disabledOpacity: 0.5` with explicit caption) to guarantee zero double-kick or duplicate receipt spam; operator chooses `Drawer Opened (Confirm)`, `Manual Drawer Fallback`, or `Confirmed Reprint`.

### 2.4 POS Complete State Matrix

| State | Visual Contract & Token Binding | Operator Recovery / Next Action |
|---|---|---|
| **Empty (0 items)** | Centered `12dp` radius card on `surface`, `textSecondary` copy *"No items on check — tap a menu tile or press `⌘K`"*, `48dp` `Quick Item` CTA. | Tap any menu item or press `⌘K`. |
| **Loading** | Menu grid shows geometric skeleton tiles (`surfaceSubtle`, exact `96×88dp` bounds, zero layout shift); active submit button locks in `loading_fixed_bounds`. | Duplicate tap blocked until deterministic response. |
| **Error (HTTP `4xx`/`5xx`)** | Inline `statusDanger` alert strip (`6.47:1` L / `6.42:1` D) with server error code (`409 CONFLICT`, `422 INVALID_INPUT`). **Never** enqueues into offline queue. | Operator corrects input or retries. |
| **Offline Queued** | Top strip switches to `statusWarning` (`#F59E0B` + dark ink): `Offline Mode — Local Queue Active (N pending)`. Settled cash/comp ticket shows **`Pending Local Sync`** badge (never `Cloud Settled`). Card buttons disabled with `CARD_OFFLINE_REJECTED` notice. | Auto-replays FIFO on reconnect using pre-allocated `delta-<uuid>`. |
| **Manual Drawer Fallback** | Persistent `statusWarning` paid banner + `manual_fallback` audit chip + `Open Manually (Confirm)` CTA (§2.3). | Confirm manual key open or retry `:9100`. |

---

## 3. Surface 2 — KDS OLED Station (`M03`: High-Contrast OLED)

**Repo Ownership:** `Repo 1 Local` (`culinaryos`).
**Role Theme Binding:** `boh_kds` defaults strictly to `kds_high_contrast` (`#000000` OLED canvas, `>= 7.0:1` everywhere); allows toggle to `dark` only. Zero side rails, zero decorative shadows.

### 3.1 Annotated `dp` Layout Geometry (`15"–24"` Kitchen Rail, `>= 1024dp`)

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│ TOP ALL-DAY BATCH STRIP (56dp · surface #0B0E14 · bottom 1dp borderStrong #98A6BA [7.82:1])     │
│ [Station: GRILL (S)] [ALL-DAY: 6× Burger · 4× Ribeye · 3× Salmon] [86 Board (2)] [125% Scale]   │
├─────────────────────────────────────────────────────────────────────────────────────────────────┤
│ COURSE-HOLD ESCALATION BANNER (48dp · ONLY when held >=12m · #FDE047 [15.93:1] / #FCA5A5 >=15m) │
│ ⚠ TABLE 14 COURSE 2 HELD 13:20 (mono) — MAINS READY TO FIRE        [FIRE COURSE 2 (48dp)]       │
├─────────────────────────────────────────────────────────────────────────────────────────────────┤
│ HORIZONTAL TICKET GRID (canvas #000000 · 16dp pad · 12dp gap · 320–380dp card width)            │
│ ┌────────────────────────────┐ ┌────────────────────────────┐ ┌────────────────────────────┐   │
│ │ [1] DINE-IN · T-14   04:18 │ │ [2] TAKEOUT · #882   11:42 │ │ [3] BAR · TAB-9      16:05 │   │
│ │ bg #34D399 / #000000 10.05 │ │ bg #FBBF24 / #000000 12.58 │ │ bg #FCA5A5 / #000000 10.18 │   │
│ ├────────────────────────────┤ ├────────────────────────────┤ ├────────────────────────────┤   │
│ │ Card body: surface #0B0E14 │ │ Card body: surface #0B0E14 │ │ Card body: surface #0B0E14 │   │
│ │ 1dp borderStrong #98A6BA   │ │ 1dp borderStrong #98A6BA   │ │ 2dp statusDanger #FCA5A5   │   │
│ │                            │ │                            │ │                            │   │
│ │ 2× Smash Burger      (20dp)│ │ 1× Ribeye 14oz       (20dp)│ │ 1× Pan Salmon        (20dp)│   │
│ │   ★ MED RARE · NO ONION    │ │   ★ ALLERGY: SHELLFISH     │ │   ★ EXTRA CRISPY           │   │
│ │   (#FDE047 on #0B0E14)     │ │   (#FCA5A5 on #0B0E14)     │ │   (#FDE047 on #0B0E14)     │   │
│ │ 1× Truffle Fries           │ │ 2× Caesar Salad (C1 FIRED) │ │                            │   │
│ │                            │ │                            │ │                            │   │
│ ├────────────────────────────┤ ├────────────────────────────┤ ├────────────────────────────┤   │
│ │ BUMP TICKET [Space / 1]    │ │ BUMP TICKET [2]            │ │ BUMP PRIORITY [3]          │   │
│ │ height >= 64dp · #34D399   │ │ height >= 64dp · #FBBF24   │ │ height >= 64dp · #FCA5A5   │   │
│ │ ink #000000 · 18dp Bold    │ │ ink #000000 · 18dp Bold    │ │ ink #000000 · 18dp Bold    │   │
│ └────────────────────────────┘ └────────────────────────────┘ └────────────────────────────┘   │
├─────────────────────────────────────────────────────────────────────────────────────────────────┤
│ BOTTOM PACING & 60s RECALL TRAY (64dp · surface #0B0E14 · top 1dp borderStrong #98A6BA)         │
│ [Avg Ticket: 07:40 mono] [Load: 9 Active] │ RECALL (R): [↩ #880 T-08 (42s left) 48dp] [↩ #879]  │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Canonical Aging Tiers, Course Hold & `borderStrong` Surface Invariant

1. **Unified Ticket Aging Tiers (`08-interaction-and-state-specs.md` §2.2):**
   - **`< 8 min` (`0–479s`) `ON_PACE`:** Header & Bump fill `statusSuccess` (`#34D399` / `oklch(0.7729 0.1535 163.22)`) + `#000000` ink (**`10.05:1`**).
   - **`8–14 min` (`480–899s`) `WARNING`:** Header & Bump fill `statusWarning` (`#FBBF24` / `oklch(0.8369 0.1644 84.43)`) + `#000000` ink (**`12.58:1`**).
   - **`>= 15 min` (`>= 900s`) `CRITICAL`:** Header & Bump fill `statusDanger` (`#FCA5A5` / `oklch(0.8077 0.1035 19.57)`) + `#000000` ink (**`10.18:1`** on `surface`) + `2dp` `#FCA5A5` card outline + Expo priority chime.
   - **Course-Hold Escalation:** `>= 12 min` `HOLD_WARN` (`#FDE047` / `#000000` **`15.93:1`**) -> `>= 15 min` `HOLD_URGENT` (`#FCA5A5` / `#000000`).
2. **HARD `borderStrong` (`#98A6BA`) SURFACE INVARIANT (M3.1 Contrast Gate):**
   - `borderStrong` (`#98A6BA` / `oklch(0.7207 0.0332 257.25)`) is **PERMITTED ONLY** on:
     - `canvas` (`#000000` -> **`8.50:1`** PASS `>= 7.0:1`)
     - `surface` (`#0B0E14` -> **`7.82:1`** PASS `>= 7.0:1`)
     - `surfaceSubtle` (`#141923` -> **`7.12:1`** PASS `>= 7.0:1`)
   - **`borderStrong` (`#98A6BA`) is STRICTLY FORBIDDEN on `surfaceElevated` (`#1C2331`)** because contrast falls to **`6.37:1` (`< 7.0:1` FAIL)**.
   - **Mandatory Substitute on `surfaceElevated` Modals/Overlays (e.g., 86 Countdown Modal `M03-02`, Station Config Overlay):** Outline containers and interactive controls using **`textPrimary` (`#FFFFFF`)**, **`accentPrimary` (`#FBBF24`)**, or **`accentInteractive` (`#FDE047`)** — zero `borderStrong` strokes on `surfaceElevated`.
3. **Gloved/Wet-Hand & HID Ergonomics:**
   - Bump footer minimum height: **`64dp`** (`kdsBumpMinHeightDp: 64`); adjacent tap gap `>= 8dp`.
   - Focused card renders a **`2dp`** `accentPrimary` (`#FBBF24`) ring with `2dp` outer offset driven by HID Bump Bar (`1–8`, `Space`/`Enter`, `R` recall, `S` station cycle, `ArrowLeft`/`ArrowRight`).
   - `60s` Recall Tray pins up to **5** recently bumped tickets with ticking `JetBrains Mono` countdown (`42s left`) surviving background polling ticks.

### 3.3 KDS State Matrix

| State | Visual Contract | Behavior |
|---|---|---|
| **Empty Board** | True black `#000000` canvas, centered `#0B0E14` status plate (`1dp` `#98A6BA`), `textPrimary` `#FFFFFF` *"ALL CLEAR — 0 ACTIVE TICKETS ON GRILL"*. | Keeps All-Day bar and active `60s` Recall Tray visible. |
| **Loading** | Skeleton ticket columns (`#0B0E14` card, `#141923` bars, `64dp` footer lock). | Zero grid reflow on ticket hydration. |
| **Error / Offline Local** | Top strip `statusWarning` (`#FBBF24` + `#000000`): *"Local LAN Polling Degraded — Local Station Cache Active"*. | Existing tickets remain bumpable; Recall ring buffer preserved. |
| **86 Board Overlay (`M03-02`)** | Modal on `surfaceElevated` (`#1C2331`) framed with **`2dp` `#FBBF24`** border (**never** `#98A6BA`). Each menu item row `>= 56dp` height with live count stepper & `86 ITEM` toggle. | Propagates immediately to POS (`M02-01`) and Signage/Online (`M10`/`M08`). |

---

## 4. Surface 3 — Admin Operations & Centralized Device Directory (`M01`, `M17`, `M20`)

**Repo Ownership:** `Repo 1 Local` (`culinaryos`) for station ops, local RBAC, and device directory; `Bridge` to `Repo 2` (`culinaryos-cloud`) for `CampaignStudio` (`M16-01`) and fleet licensing.
**Role Theme Binding:** `manager_admin` / `executive` defaults to `dark` (`#090D16` canvas / `#121824` surface), allows `light`.

### 4.1 Annotated `dp` Layout Geometry & Legacy Rail Reconciliation

- **Desktop Collapsible Left Icon Rail (`>= 1280dp`):**
  - **Canonical `tokens.json#ergonomics` widths:** **`64dp` collapsed / `240dp` expanded** (`iconRailCollapsedWidthDp: 64`, `iconRailExpandedWidthDp: 240`), deliberately superseding legacy `apps/admin` `DesktopSidebar.tsx` (`72px`/`256px`) to lock onto the strict `4dp`/`16dp` Amber OS spatial grid while keeping `>= 48×48dp` icon targets centered with `8dp` horizontal padding.
  - **Explicit Structural Fixes (G1–G4 from `04-screen-catalog.md`):**
    1. **G1 Mounted `CampaignStudio` (`M16-01`):** Rail group `Channels -> Campaigns` mounts Campaign Studio with Repo 2 bridge status (removing dead unmounted file & alert stub).
    2. **G2 First-Class `Reservations` (`M09-02`):** Rail group `Service -> Floor & Reservations` exposes `/v1/reservations` alongside `M09-01` 2D/3D Floor Map.
    3. **G3 Fixed `/tools` Label (`M18-01`):** Rail group `System -> Extensions & Marketplace` replaces mislabeled `"Floor Map & Hardware"`; Floor Map routes to `M09-01`, Hardware routes to `M17`.
    4. **G4 Linked `/displays` (`M10-01`) & `/interagency/consent` (`M18-03`):** Explicitly linked under `Channels -> Displays` and `System -> Integrations / Consent` (and `Care -> Dietary` when Healthcare edition is active).
- **Right Context-Aware AI Drawer (`M19-02`):** `360dp` width (`aiPanelWidthDp: 360`), **collapsed & OFF by default** (`AGENTS.md` Rule 6). Displays per-tenant `ai_prompt_log` token meter when enabled.
- **Unified `< 768dp` Unlocked Mobile Admin Shell (`M01-05`):**
  - **Permanently removes legacy `ResponsiveShell.tsx:169-215` `< 768px` lockout screen.**
  - Top `56dp` context header (`Site Selector`, `Offline/Online Pill`, `⌘K` icon button `48×48dp`, `Notifications` `48×48dp`).
  - Sticky **`64dp` Bottom Navigation Bar** (`5` `>= 48×48dp` targets: `Pulse`, `Approvals`, `86/Menu`, `Devices`, `More` swipe-down sheet containing full role-filtered rail).

### 4.2 Centralized Device Directory (`M17-04`) Layout Blueprint

```
┌──────┬───────────────────────────────────────────────────────────────────────────────────────┐
│ Rail │ TOP BAR (56dp): [Tabs: Home Pulse | Devices* | RBAC/FLSA] [⌘K Search] [Bell] [AI Off] │
│ 64dp ├───────────────────────────────────────────────────────────────────────────────────────┤
│ /240 │ HEADER (64dp · 16dp pad): "Centralized Device Directory"  [+ Pair LAN Device (48dp)]  │
│      │ FILTER CHIPS (48dp · 8dp gap): [All (9)] [Printers] [Drawers] [Readers] [TVs] [Future]│
│      ├───────────────────────────────────────────────────────────────────────────────────────┤
│      │ SECTION A — ACTIVE COMMERCIAL PERIPHERALS (Repo 1 Local · Live/Pilot)                 │
│      │ ┌───────────────────────────────────────────────────────────────────────────────────┐ │
│      │ │ Device & Model           │ Transport        │ Status Pill     │ Actions (48dp)    │ │
│      │ ├──────────────────────────┼──────────────────┼─────────────────┼───────────────────┤ │
│      │ │ FOH-PRT-1 Epson TM-m30III│ TCP :9100        │ ● Confirmed     │ [Test] [Kick]     │ │
│      │ │ FOH-PRT-2 Star TSP143IV  │ LAN (ESC/POS*)   │ ⚠ StarPRNT Note │ [Test] [Config]   │ │
│      │ │ BOH-IMP-1 Star SP742     │ LAN :9100 Impact │ ● Confirmed     │ [Test]            │ │
│      │ │ DRW-1 APG Vasario 1616   │ Printer DK RJ12  │ ● Manual Ready  │ [Kick Pin 2]      │ │
│      │ │ RDR-1 Stripe WisePOS E   │ Terminal SDK     │ ○ Planned Ph.3  │ [Details]         │ │
│      │ │ SCN-1 Zebra DS2208       │ USB HID Wedge    │ ● Ready         │ [Scan Test]       │ │
│      │ │ TV-1 Walmart onn. 4K     │ LAN Paired (ADB) │ ● Online 4K     │ [Identify] [Revoke│ │
│      │ │ EDGE-1 Pi5 Daemon        │ 127.0.0.1:8100   │ ● Mounted lp0   │ [Diagnostics]     │ │
│      │ └───────────────────────────────────────────────────────────────────────────────────┘ │
│      ├───────────────────────────────────────────────────────────────────────────────────────┤
│      │ SECTION B — PLANNED / UNAPPROVED HARDWARE PLACEHOLDERS (NOT FOR MANUFACTURING)        │
│      │ [Collapsible Banner · statusInfo border · hidden unless edition/flag enabled]         │
│      │ • Custom Model 1 (Offline Mono Table Tent): CAD L2 fit-check only · 0 firmware/PCB    │
│      │ • Custom Model 2 (Connected Mono Table Tent): Planned P2 · 0 repo artifacts           │
│      │ • Custom Model 3 (USB Color LCD/e-Paper): Planned P2 · 0 repo artifacts               │
│      │ • Proposed Packages 14–20 (COS Room, Facility, Dietary, Linen, Access, Dispatch,Event)│
│      │   Tag: [PLANNED / UNAPPROVED — NOT FOR MANUFACTURING] (disabledOpacity 0.5)           │
└──────┴───────────────────────────────────────────────────────────────────────────────────────┘
```

- **StarPRNT Caveat Badge:** Star `TSP143IV` displays an inline `statusWarning` tooltip/note: *"Requires ESC/POS emulation mode or StarPRNT driver — do not send blind raw ESC/POS"*.
- **24V RJ12 Pinout Guard:** Cash drawer config drawer displays a mandatory warning icon: *"Connect 6-pin POS RJ12 to printer DK port only — never 4-pin phone cable"*.
- **FLSA Role Gate Panel (`M06-02`):** In adjacent RBAC/Tip Pool settings, management/supervisor roles (`Owner`, `Manager`, `Supervisor`, `Executive Chef`, `Brand Owner`, `Regional Director`, `Commissary Manager`) render a locked `statusInfo` badge: **`EXCLUDED — FLSA 29 U.S.C. 203(m)(2)(B) (Non-Configurable)`** with toggle permanently disabled (`0.5` opacity).

### 4.3 Admin & Device Directory State Matrix

| State | Visual Contract | Behavior |
|---|---|---|
| **Empty (0 Paired Devices)** | `12dp` card on `surface` with `Pair LAN Device` primary amber CTA (`M17-03`) and `Configure Manual Drawer` secondary outline CTA. | Guides single-station or LAN enrollment cleanly. |
| **Loading** | `48dp` skeleton table rows matching final column widths; `JetBrains Mono` numeric placeholders. | Zero horizontal jitter. |
| **Hardware Fault / Daemon Unmounted** | Row highlights with `1dp` `statusDanger` left accent + `Unavailable` badge (fixing legacy daemon silent simulation); pushes timestamped entry to top-right Notification Center. | Action opens `M17-02` Diagnostics & Port Healer. |
| **Permission / PIN Gate** | Unauthorized staff accessing financial/RBAC/device-revoke views see a clean centered `M20-01` Manager PIN prompt with **zero** underlying table data rendered in memory/UI tree. | Releases upon valid off-lock `scrypt` Manager PIN. |

---

## 5. Surface 4 — Dedicated Handheld (`M02-HH`), Signage & CFD (`M10`, `M02-CFD`), and `R04` Cloud Bridge Portal (`M22`)

### 5.1 Dedicated Handheld (`M02-HH` — `4.7"–6.5"` Ruggedized Tableside)
- **Repo Ownership:** `Repo 1 Local` (`culinaryos`).
- **Geometry (`< 768dp`, portrait locked, zero persistent side rail):**
  - **Top Context Strip (`44dp` height · `surface`):** Back (`48×48dp` hit slop), `T-14 · Seat 2`, Station switch pill, Outbox badge (`0 queued` or `statusWarning` `2 pending · ios-<UUID>`).
  - **Seat & Course Ribbon (`48dp` height · `surfaceSubtle`):** Horizontal scrollable `48dp` chips (`S1`, `S2`, `S3`, `C1 Apps`, `C2 Mains`).
  - **Menu & Modifier Feed (`canvas` · `12dp` pad):** `>= 56dp` row/card height, FDA allergen pills (`28dp` height, icon + text), inline `86'd` disabled state (`0.5` opacity).
  - **Mandatory Rule 13 Bottom Thumb-Zone Dock (`68dp` height · `surfaceElevated` · top `1dp` `borderStrong`):**
    - Left: `View Ticket (4 · $42.50)` (`48dp` height, `JetBrains Mono` price, opens `<= 85%` swipe-down bottom sheet).
    - Center/Right: **`Send to Kitchen`** (`52dp` height, `accentPrimary` `#F59E0B` + `#0F141F`/`#090D16` ink) or **`Fire Course`** / **`Pay`**, minimum `8dp` gap. Zero primary actions in top 30% of screen.
  - **PIN Lock Overlay (`M20-01`):** Optional `>= 72×72dp` circular keypad grid (`12dp` gap) aligning with `KeypadPinView.swift` (`78pt`) thumb ergonomics.

### 5.2 Digital Signage (`M10`) & Customer-Facing Display (`M02-CFD`)
- **Digital Signage / Wall TV (`M10-02` — `1080p` / `4K`, `16:9` or `9:16`, `Repo 1 Local`):**
  - **TV Overscan Safe Margin:** Mandatory **`>= 32dp`** (`~3–5%`) inset padding on all 4 edges (replaces legacy `DisplayShell.tsx:41-43` `0.5rem`).
  - **Legibility Floor:** Item titles `>= 28dp` bold (`Inter`), prices `>= 28dp` (`JetBrains Mono` tabular), descriptions `>= 24dp` for `3–6m` distance readability.
  - **Auto-86 Propagation (Preserved Decision #3):** Listening to `M03-02` stockout events hides unavailable items or overlays a high-contrast `SOLD OUT` pill automatically with zero template edits.
  - **Public-Fields-Only Rule:** Never renders staff names, internal costs, table locks, or auth tokens. D-pad `MENU (82)` opens a `48dp`-row pairing/config overlay with `2dp` `accentPrimary` focus rings.
- **Customer-Facing Display (`M02-CFD` — 12-Col `7:5` Split, `Repo 1 Local`):**
  - **Left 7 Columns (`surface`):** Store mark (`amber-os-horizontal.svg` or venue logo), live itemized list (`18dp` copy), Subtotal / Tax / Total (`28dp` `posTotal` `JetBrains Mono`) rendered **strictly from host-pushed integer cents** (eliminates legacy `CFDView.tsx:19` `0.0825` hardcoded local tax and `CFDView.tsx:36-44` unchecked-origin `window.postMessage`).
  - **Right 5 Columns (`surfaceSubtle`, `16dp` pad):** Tip selector (`15%`, `20%`, `25%`, `Custom`, `No Tip`) and Receipt choice (`Print`, `SMS`, `Email`, `None`) with **`>= 56×56dp`** touch targets and **`>= 12dp`** gaps.

### 5.3 `R04` Private SaaS Cloud Bridge Portal & Local Connection State (`M22`)

**Repo Ownership:** Cloud Control Plane, Marketing, & Grant Issuer live in **Repo 2 (`culinaryos-cloud`)**; Local Bridge Status panel & Ed25519 verifier live in **Repo 1 (`culinaryos`)** (`packages/native/src/cloud_bridge.rs` / `site.rs`).

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│ CLOUD BRIDGE STATUS PANEL (M22-02 · Repo 1 Local View of Repo 2 Connection)                     │
├─────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ⚠ 402 SAAS_GRANT_EXPIRED — CLOUD SYNC PAUSED (Local POS, KDS, Cash & Z-Report 100% ACTIVE)      │
│ [Banner: statusWarning #F59E0B · ink #090D16 (9.05:1) · ONLY when grant expired/revoked/offline]│
├───────────────────────────────────────────────────┬─────────────────────────────────────────────┤
│ ASYMMETRIC GRANT VERIFICATION (Ed25519 · v1)      │ BRIDGE PIPELINES (contractVersion: 1)       │
│ • Contract Version:  1 (JSON camelCase)           │ 1. Outbox Delta Push (/v1/cloud/sync)       │
│ • Signing Key ID:    keyId: "ed25519-2026-q4-a"   │    Batch: sync-9a4f... · 14 events pending  │
│ • Verifier Trust:    Pinned Public Key ONLY       │    Addon: CLOUD_STORAGE_SYNC [402 Paused]   │
│                      (Zero signing secret in R1)  │ 2. Menu Snapshot Pull (/v1/menu/snapshot)   │
│ • Site Binding:      siteId == local.site_id (OK) │    Last Verified SHA-256: e3b0c44... (2h)   │
│ • Plan / Addons:     saas_pro · [SYNC, ONLINE]    │ 3. Inbound Order Relay (/v1/cloud/inbound)  │
│ • Expiry + Grace:    expiresAt + offlineGraceSec  │    Relay Auth: Bearer + externalOrderId     │
│                      EXPIRED (grace elapsed)      │    Local Menu Repricing: ENFORCED           │
│                                                   │                                             │
│ [Refresh Grant from culinaryos-cloud (48dp)]      │ [Verify Local Autonomy Self-Check (48dp)]   │
└───────────────────────────────────────────────────┴─────────────────────────────────────────────┘
```

- **Unidirectional Trust Visualized:** UI explicitly displays the active `keyId` and confirms `Pinned Public Key Only` (proving legacy HMAC `saas_signing_secret` & production self-signing `/v1/cloud/demo-enroll` are removed per `docs/R04_REPO_SPLIT_CONTRACT.md` §2.1).
- **Non-Blocking `402 SAAS_GRANT_EXPIRED` Behavior:**
  - When the SaaS grant expires past `offlineGraceSeconds`, is revoked, or `culinaryos-cloud` is unreachable, **only** cloud-bridge operations (`sync`, `snapshot pull`, `inbound online orders`) display the `402 SAAS_GRANT_EXPIRED` notice.
  - Local POS order entry (`M02`), KDS station bumping (`M03`), whole-check cash settlement (`M02-03`), drawer operations, and FLSA Z-Reports (`M07-01`) display a green `Local Station Autonomous` indicator and remain **100% operational**.
  - `Cache-Control: no-store` applies to all grant payloads; zero Stripe/Supabase/Anthropic secrets ever appear in Repo 1 client or server state.
