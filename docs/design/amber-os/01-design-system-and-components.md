# Amber OS — Master Design System & Component Library (Deliverable 1)

> **Status:** Track B Stage B1 Canonical Specification (Read-Only Design Contract)
> **Target Runtime:** Framework-agnostic native Rust UI (`R03`) — zero React, Electron, CSS, Tailwind, or browser DOM assumptions.
> **Machine-Readable Contract:** `docs/design/amber-os/tokens.json` (`schemaVersion: "1.0.0"`)
> **Legacy Pilot 1 Boundary (D8):** Track A Pilot 1 (`R02b`, Alley Katz) continues running the existing `"CulinaryOS"` React SPAs untouched; Amber OS governs `R03` and unified multi-edition design specs.

---

## 1. Visual Theme & Atmosphere

Amber OS is a **precision industrial hospitality console**: calm, disciplined, glare-resistant, and engineered for zero-hesitation muscle memory under live dinner-rush pressure. Surfaces avoid decorative glassmorphism, heavy drop shadows, or neon clutter. Instead, hierarchy comes from crisp `1dp` structural hairlines, disciplined tonal stepping between canvas and surface planes, tabular numeric alignment (`JetBrains Mono`), and **Warm Amber (`#F59E0B` / `oklch(0.7686 0.1647 70.08)`)** acting as a single high-signal beacon for active focus, primary service commitment, and operational state.

### 1.1 Layered Color Architecture (`design-md` Semantic Mapping)

All color values below match `docs/design/amber-os/tokens.json` with verified `0`-delta OKLCH ↔ sRGB roundtrip fidelity.

#### A. Light Mode (Default: `foh`, `guest_kiosk`)
Engineered for sun-lit dining rooms, patios, handheld order entry, and guest self-service kiosks:
- **Warm Stone Canvas (`#F8F9FA` / `oklch(0.9816 0.0017 247.84)`)** — outer application backdrop separating panels without glare.
- **Crisp Porcelain Surface (`#FFFFFF` / `oklch(1 0 0)`)** — primary interactive cards, order tickets, and workspace panels.
- **Cool Alabaster Subtle Surface (`#F1F3F5` / `oklch(0.9632 0.0034 247.86)`)** — recessed input wells, table header bands, and secondary chip trays.
- **Elevated Porcelain (`#FFFFFF` / `oklch(1 0 0)`)** — modal sheets, popovers, and command palettes bounded by `1dp` hairline borders.
- **Deep Obsidian Ink (`#0F141F` / `oklch(0.1918 0.0238 265.37)`)** — primary headings, menu item titles, prices, and ink on Warm Amber fills (`17.47:1` on canvas, `18.42:1` on surface, `8.58:1` on Warm Amber).
- **Slate Graphite (`#475569` / `oklch(0.4455 0.0374 257.28)`)** — secondary labels, modifier descriptions, and column subtitles (`7.58:1` on surface).
- **Steel Muted Ink (`#526075` / `oklch(0.4854 0.0381 258.36)`)** — timestamps, metadata, and helper captions (`6.39:1` on surface, `5.74:1` on subtle surface).
- **Warm Amber Primary Beacon (`#F59E0B` / `oklch(0.7686 0.1647 70.08)`)** — primary CTA button fills, active workspace selection rings, and attention warnings. **Ink rule:** always pair with Deep Obsidian Ink (`#0F141F`), never white.
- **Burnt Amber Interactive (`#B45309` / `oklch(0.5553 0.1455 49)`)** — amber text links, active rail glyphs, and inline emphasis on light surfaces (`5.02:1` on surface, `4.76:1` on canvas, `4.51:1` on subtle surface), paired with Pure White (`#FFFFFF`) when used as an interactive fill.
- **Service Emerald (`#047857` / `oklch(0.5081 0.1049 165.61)`)** — settled payments, synced offline queues, ready tickets (`5.48:1` on surface, white ink `#FFFFFF`).
- **Signal Crimson (`#B91C1C` / `oklch(0.5054 0.1905 27.52)`)** — destructive voids, 86'd unavailability, allergy alerts, failed hardware (`6.47:1` on surface, `5.82:1` on subtle surface, white ink `#FFFFFF`).
- **Telemetry Cobalt (`#1D4ED8` / `oklch(0.4882 0.2172 264.38)`)** — informational sync notices, PMS/EHR external badges (`6.70:1` on surface, white ink `#FFFFFF`).
- **Hairline Mist (`#CBD5E1` / `oklch(0.869 0.0198 252.89)`)** — passive card dividers (`1dp`).
- **Anchored Slate Border (`#64748B` / `oklch(0.5544 0.0407 257.42)`)** — interactive input outlines, checkboxes, and focus bounds (`4.76:1` on surface, passing `>= 3.0:1` UI component contrast).

#### B. Dark Mode (Default: `manager_admin`, `executive`)
Engineered for low-light host stands, evening bars, back-office workstations, and multi-unit command centers:
- **Abyssal Charcoal Canvas (`#090D16` / `oklch(0.1596 0.0203 265.58)`)** — primary frame and icon rail foundation.
- **Midnight Slate Surface (`#121824` / `oklch(0.2091 0.0257 263.78)`)** — primary workspace cards and drawers.
- **Deep Harbor Subtle Surface (`#1A2233` / `oklch(0.2527 0.0344 264.68)`)** — input wells, zebra rows, and collapsed rail hover backing.
- **Elevated Midnight (`#1E283D` / `oklch(0.278 0.0416 264.36)`)** — active modals, command search palette, and floating sheets.
- **Crisp Frost Ink (`#F8FAFC` / `oklch(0.9842 0.0034 247.86)`)** — primary headings and values (`18.57:1` on canvas, `16.98:1` on surface).
- **Silver Slate (`#CBD5E1` / `oklch(0.869 0.0198 252.89)`)** — secondary labels (`11.97:1` on surface).
- **Cool Pewter (`#94A3B8` / `oklch(0.7107 0.0351 256.79)`)** — muted timestamps and metadata (`6.93:1` on surface, `6.20:1` on subtle surface).
- **Warm Amber Primary Beacon (`#F59E0B`) + Luminous Gold Interactive (`#FBBF24` / `oklch(0.8369 0.1644 84.43)`)** — paired with **Abyssal Charcoal Ink (`#090D16`)** (`9.05:1` and `11.64:1`).
- **Dark-Mode Status Accents:** **Vibrant Mint (`#10B981`)**, **Warm Amber (`#F59E0B`)**, **Coral Alert (`#F87171`)** (`6.42:1` on surface, `5.75:1` on subtle surface), and **Sky Cobalt (`#60A5FA`)** (`6.99:1` on surface) — all paired with **Abyssal Charcoal Ink (`#090D16`)** when used as filled badges.
- **Dark Hairline (`#263248`) & Anchored Border (`#64748B`)** (`3.73:1` on surface).

#### C. KDS High-Contrast Mode (Default: `boh_kds`)
Engineered for greasy, steam-heavy hot lines and distant kitchen wallboards requiring `>= 7.0:1` contrast across **every** text, badge, and structural border pair:
- **True Black OLED Canvas (`#000000` / `oklch(0 0 0)`)** and **Obsidian Line Surface (`#0B0E14` / `oklch(0.1635 0.0136 264.09)`)** eliminate halation glare.
- **Pure White Ink (`#FFFFFF`)** (`21.00:1` on canvas, `19.32:1` on surface), **Bright Frost (`#E2E8F0`)** (`15.67:1`), **High-Vis Gold (`#FBBF24`)** (`12.58:1` with `#000000` ink), **Laser Yellow (`#FDE047`)** (`15.93:1`), **Bright Mint (`#34D399`)** (`10.05:1`), **Soft Rose Alert (`#FCA5A5`)** (`10.18:1` on surface, `9.27:1` on subtle surface, `8.29:1` on elevated), **Electric Cyan (`#38BDF8`)** (`9.02:1`), and **High-Vis Steel Border (`#98A6BA` / `oklch(0.7207 0.0332 257.25)`)** (`8.50:1` on canvas, `7.82:1` on surface, `7.12:1` on subtle surface).

### 1.2 Legacy `.cos-btn-primary` Dark-Mode Contrast Bug Fix

In the legacy stylesheet (`packages/ui/src/culinary-theme.css:277`), `.cos-btn-primary` sets `#FFFFFF` text on `--cos-brand`, which switches to `#F59E0B` in dark mode (`~2.14:1` contrast failure). Amber OS resolves this permanently at the token level: **every filled `accentPrimary` (`#F59E0B` / `#FBBF24`) or `statusWarning` surface MUST bind `accentPrimaryText` / `statusWarningText` (`#0F141F` light, `#090D16` dark, `#000000` KDS)** — never white.

### 1.3 Role-Adaptive & Hybrid Industry Theme Resolution

Resolution order at runtime (deterministic, zero manual theme hunting during shift):
1. **Role Default (`roleDefaults`)** selects base theme & density:
   - `foh` -> `light`, `balanced` density, `icon_rail_plus_thumb_dock`, `48dp` min target
   - `boh_kds` -> `kds_high_contrast`, `kitchen_glare` density, `kds_grid_with_bump_bar`, `64dp` min target
   - `manager_admin` -> `dark`, `balanced` density, `collapsible_icon_rail_workspace`, `48dp` min target
   - `executive` -> `dark`, `balanced` density, `collapsible_icon_rail_workspace`, `48dp` min target
   - `guest_kiosk` -> `light`, `spacious` density, `full_bleed_bottom_checkout_bar`, `56dp` min target
2. **Industry Accent Overlay (`industryThemes`)** binds strictly outline, module-header, and chip-border accents (`full_service_restaurant`, `food_truck_qsr`, `hotel_hospitality`, `healthcare_dietary`, `senior_living_dining`, `catering_commissary`) unless paired with explicit high-contrast badge ink (`#FFFFFF` on `lightAccent`, verified `>= 5.02:1`; `#090D16` on `darkAccent`, verified `>= 7.14:1`) — preserving core WCAG AA / KDS contrast guarantees without unvalidated filled-chip ink.
3. **User Override (`allowedThemes`)**: Operators may toggle within their role's `allowedThemes` (e.g., an evening FOH bartender switching `light -> dark`, or a KDS line lead switching `kds_high_contrast -> dark`), persisted per device/user preference without affecting sibling terminals.

---

## 2. Typography, Spacing, Geometry & Ergonomics

### 2.1 Typography Pairing
- **Primary UI Sans (`Inter`):** Clean geometric sans for navigation, menu items, modifiers, and workspace controls.
- **Numeric / Telemetry Mono (`JetBrains Mono`):** Mandatory **tabular numerals** (`tabularNums: true`) for all currency totals, cent deltas, ticket timers, table durations, recipe weights, and PIN entry readouts so digits never jitter horizontally as clocks tick.
- **Scale (`dp`):** `xs: 12` (dense metadata only), `sm: 14` (secondary body/table cells), `base: 16` (primary UI copy & inputs), `lg: 18` (section headers & `kdsTimer`), `xl: 20` (panel titles & `kdsHeader`), `2xl: 24` (workspace headers), `3xl: 30` (KPI headlines), `posTotal: 28` (checkout total).

### 2.2 Spatial Grid, Radii & Elevation
- **Base Grid:** Strict `4dp` spatial unit (`4, 8, 12, 16, 20, 24, 32, 40, 48, 64dp`).
- **Touch Target Floor (`ergonomics`):**
  - Standard interactive controls: **`>= 48×48dp`** (`minTouchTargetDp: 48`).
  - Minimum gap between adjacent tap targets: **`>= 8dp`** (`minTouchGapDp: 8`).
  - KDS Bump / Action controls: **`>= 64dp`** height (`kdsBumpMinHeightDp: 64`) for gloved or wet-hand operation.
  - Guest Kiosk controls: **`>= 56dp`** height.
  - Desktop pointer-only secondary dense utility icons (e.g., table column sort): `44dp` minimum (`pointerMinTargetDp: 44`) only when non-touch desktop input is active.
- **Nested Corner Radii (`radiiDp`):** `sm: 4dp` (inline badges/tags), `md: 6dp` (compact chips/inputs inside cards), `lg: 8dp` (buttons, inputs, rail items), `xl: 12dp` (standard cards & ticket containers), `2xl: 16dp` (modal sheets & command palette), `full: 9999dp` (status dots, pills, FABs). Outer containers always carry `>=` the radius of nested items + padding.
- **Elevation & Borders:** Flat structural clarity (`1dp` `borderSubtle` / `borderStrong`) replaces heavy drop shadows. Elevation levels (`flat: 0dp`, `raised: 2dp`, `overlay: 8dp`, `modal: 16dp`) indicate stacking order cleanly across high-DPI native renders and low-power OLED screens.

---

## 3. Six-State Interactive Physics Engine

Every clickable, tappable, or keyboard-focusable control in Amber OS implements all 6 deterministic states from `tokens.json#interactionStates`:

| State | Visual & Physical Behavior | Timing / Bounds Rule |
|---|---|---|
| `idle` | Base semantic surface/border + accessible label contrast (`>= 4.5:1`, KDS `>= 7.0:1`). | Zero ambient pulse or distraction. |
| `hover` | Subtle tonal step toward `surfaceSubtle`/`surfaceElevated` (`+8%` state tint); pointer feedback without shifting layout. | Instant or `<= 100ms` linear transition. |
| `focus_visible` | Crisp `2dp` solid `accentPrimary` / `accentInteractive` outline with `2dp` outer offset (`focusRingWidthDp: 2`, `focusRingOffsetDp: 2`). | Required for keyboard/bump-bar navigation (`Tab`, `⌘K`, arrow keys). |
| `active` | Tactile press compression to **`0.97` scale ratio** (`activeScaleRatio: 0.97`), subtle `+16%` press tint. | Snappy `75ms–100ms` ease-out micro-response; never triggers layout reflow. |
| `loading_fixed_bounds` | Control retains exact `idle` width & height (**zero layout shift**); label opacity drops to `0` while centered spinner renders inside locked bounds. | Prevents accidental double-taps on Send/Pay/Bump; disables duplicate submission. |
| `disabled` | Opacity locked to **`0.5`** (`disabledOpacity: 0.5`), non-interactive, cursor/focus skipped (or explicit tooltip/reason if permission-gated). | Never alters dimensions. |

---

## 4. Unified Shell & Navigation Primitives

Amber OS replaces fragmented top bars and blocked mobile screens with one cohesive shell architecture:

1. **Collapsible Left Icon Rail (Desktop & Tablet `>= 768dp`):**
   - Collapsed width: **`64dp`** (`iconRailCollapsedWidthDp`); Expanded width: **`240dp`** (`iconRailExpandedWidthDp`) via rail toggle or shortcut.
   - Displays role-filtered workspace icons + Amber OS beacon mark at top + active station/location badge + user PIN/shift footer.
2. **Workspace Tabs:**
   - Horizontal strip at top of the active workspace allowing operators to keep concurrent contexts open (e.g., *Floor Map*, *Bar Tab #14*, *86'd Items*, *Shift Close*) with `48dp` touch-safe tab targets on touch tablets.
3. **Global Command Search (`⌘K` / `Ctrl+K`):**
   - Universal command bar in top shell header launching instant jumps across screens, menu items, active checks, staff, devices, and actions (permission-filtered).
4. **Notification Center:**
   - Top-right bell trigger opening a non-blocking slide-over feed for 86'd item alerts, offline sync conflicts, printer paper-out / drawer-uncertain warnings, kitchen pacing thresholds, and approval requests.
5. **Rule 13 Bottom Thumb-Zone Action Dock (Handheld & Mobile `< 1024dp` Touch):**
   - Primary service workflows (*Send to Kitchen*, *Fire Course*, *View Ticket*, *Pay*, *Bump*) anchor in a sticky bottom dock (`min-height: 64dp`, buttons `>= 48×48dp`, `>= 8dp` gap) paired with swipe-down bottom sheets for ticket inspection and section switching. Desktop/tablet icon rail collapses into a bottom sheet/menu trigger on narrow viewports rather than locking managers out.
6. **Universal Collapsible Context-Aware AI Panel (`Chef's Intelligence`):**
   - Right-side dockable drawer (**`360dp`** width, `aiPanelWidthDp: 360`), **collapsed by default** (`AGENTS.md` Rule 6: AI ships behind flags, off by default; every AI invocation logs tokens to `ai_prompt_log`).
   - Adapts suggestions to the active workspace (e.g., POS: allergy cross-check / 86 substitute; KDS: prep bottleneck alert; Recipes: 72% GP margin sensitivity; Inventory: par-level reorder draft; Dietary: non-prescribing IDDSI texture cross-check). Never blocks primary manual workflows.

---

## 5. Core Component Specifications (Framework-Agnostic)

### 5.1 Buttons & Action Triggers
- **Variants:** `primary_amber` (`accentPrimary` fill + `accentPrimaryText` charcoal ink), `secondary_surface` (`surfaceSubtle` + `borderStrong` + `textPrimary`), `outline` (transparent + `borderStrong`), `ghost` (transparent + `hover` tint), `destructive` (`statusDanger` + `statusDangerText`), `success` (`statusSuccess` + `statusSuccessText`), `kds_bump` (`64dp` min height, high-contrast status fill, hotkey badge).
- **Sizes:** `touch_standard` (`>= 48dp` height/width), `fab` (`56×56dp`), `kds_bump` (`>= 64dp` height), `compact_pointer` (`44dp`, desktop pointer-only tables).

### 5.2 Inputs, Keypads & Search
- **Text / Numeric Fields:** Minimum `48dp` height, `1dp` `borderStrong` outline, `8dp` corner radius, clear persistent top label (no placeholder-only labels), `16dp` horizontal padding, explicit inline error message below field in `statusDanger`.
- **Touch Keypads (PIN & Cash Tender):** `3×4` or `4×4` grid of `>= 56×56dp` keys with `>= 8dp` gaps, masked dots for 4–6 digit staff PINs, quick-tender currency bills (`$5`, `$10`, `$20`, `$50`, `$100`, `Exact`) in `JetBrains Mono`.
- **Barcode / Scanner Input:** Explicit scan-focus indicator (`statusInfo` border) supporting USB HID Enter-terminated scans without stealing focus from active modals.

### 5.3 Tables & DataGrids
- **Row Height:** `>= 48dp` (Balanced density) or `>= 56dp` (Touch/Tablet), `>= 40dp` (dense desktop audit tables with pointer input).
- **Formatting:** Left-aligned text labels, right-aligned `JetBrains Mono` tabular figures (cents, percentages, quantities, timestamps), sticky column headers, keyboard arrow row navigation, explicit empty/filter-zero states.

### 5.4 Cards (Ticket, KPI, Modifier, Tray)
- **Structure:** `12dp` outer corner radius, `1dp` `borderSubtle` (or `borderStrong` in KDS), `16dp` internal padding.
- **KDS Ticket Card:** Header band showing order type, table/guest, course, and live `JetBrains Mono` elapsed timer (Green `< 8m`, Amber `8–14m`, Danger `>= 15m`), modifier callouts in bold high-contrast accent, and full-width `64dp` Bump/Hold footer.

### 5.5 Dialogs, Confirmation Modals & Sheets
- **Desktop/Tablet:** Centered modal (`16dp` radius, max `560dp` width) for critical confirmations (Manager PIN void/comp, Z-Report close, device revocation) and right/left `360–420dp` slide-over sheets for inspector details.
- **Handheld/Mobile:** Bottom sheet (`16dp` top corners, drag handle, `>= 48dp` close/confirm targets anchored at bottom).
- **Safety Rule:** Destructive or irreversible actions (cash comp, void, drawer close, device revoke) require explicit confirmation + PIN/reason — never single-tap auto-fire.

### 5.6 Status Chips & Hardware Telemetry Badges
- Compact `28–32dp` height pills (`4dp` or `9999dp` radius) with icon + text (never color alone): `Settled`, `Offline Queued`, `Uncertain Send — Verify`, `86'd`, `Held`, `Fired`, `Allergy Alert`, `Manual Drawer Fallback`.

---

## 6. System & Edge States

1. **Offline Queue & Reconciliation State:**
   - Top status strip shows `Offline Mode — Local Queue Active (N pending)` in `accentPrimary` / `statusWarning` with `accentPrimaryText` ink.
   - Offline cash/comp tenders display explicit **`Pending Local Sync`** badge — **never** masquerade as cloud-settled.
   - Ambiguous printer/drawer sends display **`Uncertain — Verify Hardware`** and block automatic drawer re-kick.
2. **Loading State:**
   - Skeleton placeholders match final card/row geometry to prevent layout jump; buttons enter `loading_fixed_bounds`.
3. **Error & Hardware Fallback State:**
   - Actionable message + cause + explicit operator recovery path (e.g., *"Printer unreachable on :9100 — Switch to Manual Drawer / Retry Reprint"*).
4. **Permission & FLSA Gate State:**
   - Restricted routes never leak underlying financial/wage/audit data; present clean lock screen requesting authorized 4-digit/6-digit Manager PIN, or display deterministic FLSA `29 U.S.C. 203(m)(2)(B)` exclusion badge explaining why management roles cannot join tip pools.
5. **Empty State:**
   - Explains why the view is empty (no open checks, no 86'd items, filter matched 0 rows) with one clear primary action (`New Ticket`, `Clear Filters`, `Pair Device`).
