# Amber OS — Device-Specific & Hardware Interface Specifications (Deliverable 7)

> **Status:** Track B Stage B2 Canonical Specification (Read-Only Design Contract)
> **Target Runtime:** Framework-agnostic native Rust UI (`R03`) expressed in density-independent pixels (`dp`) and `tokens.json` semantic tokens — zero React, DOM, CSS, Electron, or Tauri-WebView internals.
> **Repo Boundary Alignment (`R04`):** Local station hardware, printers, drawers, KDS, signage players, handhelds, and the ARM64 edge daemon belong strictly to **Repo 1 (`culinaryos`: Local Rust Client + Server)**. Public online ordering, customer web, marketing, and SaaS control-plane surfaces belong to **Repo 2 (`culinaryos-cloud`)** via `/v1/cloud/*`.

---

## 1. Unified Breakpoint System & Legacy Reconciliation

Legacy Pilot 1 React apps define three conflicting responsive breakpoints and a hard mobile admin block:

| Legacy Surface | Legacy Breakpoints & Known Defect | Unified Amber OS (`R03`) Standard (`dp`) |
|---|---|---|
| `apps/admin` (`DeviceContext.tsx:16-20`, `ResponsiveShell.tsx:26-215`) | `<768px` **hard-locked** (`"Tablet & Desktop Workstation Only"` despite dormant `MobileBottomNav.tsx` & `MobileQuickActionsSheet.tsx`), `768–1023px` tablet, `>=1024px` desktop (`72px`/`256px` sidebar). | **Mobile `<768dp`** (unlocked; bottom thumb dock + sheet), **Tablet `768–1279dp`** (`64dp` collapsed rail / `240dp` overlay), **Desktop `>=1280dp`** (`64dp`/`240dp` rail + tabs + `⌘K` + `360dp` optional AI drawer). |
| `apps/pos` (`App.tsx:183-278`, `CheckoutView.tsx:584`) | `<1024px` bottom thumb bar + `85vh` sheet; `>=1024px` dual-pane (`320px`/`384px` receipt); `CheckoutView` right column fixed `w-[480px]` with no `<1024px` stacking. | Dual-pane receipt (`320–384dp`) unlocks at `>=1024dp`; `768–1023dp` uses right slide-over sheet; `<768dp` stacks vertically with sticky `>=64dp` bottom tender bar. |
| `packages/ui` (`CompactNavigation.tsx:71,110`) | `<1280px` bottom overflow sheet; `>=1280px` inline rail (`maxPrimary=4`). | Retired in `R03`; replaced by unified collapsible icon rail (`>=768dp`) and Rule 13 thumb dock (`<768dp`). |

---

## 2. All 9 Device Form-Factor Specifications

All dimensions use `dp` and reference `tokens.json#roleDefaults`, `#ergonomics`, and `#typography`:

| # | Form Factor | Viewport & Orientation | Default Theme & Density | Navigation Chrome | Primary Thumb-Zone & Ticket Pattern | Min Target & Gap | Repo & Pilot vs `R03` Delta |
|---|---|---|---|---|---|---|---|
| **1** | **Desktop Workstation** | `>= 1280dp` wide; landscape (`16:9` / `16:10`) | `manager_admin`/`executive` -> `dark` (`balanced`); `foh` -> `light` | Collapsible Left Icon Rail (`64dp` / `240dp`) + Workspace Tabs + `⌘K` Command Search + Notification Center + Right AI Drawer (`360dp`, collapsed by default) | Contextual top-right/inline toolbar + Dual-Pane side-by-side (`320–384dp` ticket/inspector + primary canvas) | `48dp` touch (`44dp` pointer-only dense utility icons), `>= 8dp` gap | `Repo 1 Local` · Pilot 1 runs Axum HTTP server (`apps/desktop/src-tauri/src/main.rs`) + `msedge --app` iframe wrapper; `R03` replaces with single native workspace. |
| **2** | **Tablet (Portable FOH / Manager)** | `768–1279dp`; landscape preferred, portrait supported | Role default (`foh` `light`, `manager_admin` `dark`), `balanced` | `64dp` collapsed Left Icon Rail (expands as `240dp` modal overlay) + Workspace Tabs + `⌘K` trigger | Sticky Bottom Thumb-Zone Action Bar (`>= 64dp`: Send/Fire/Pay/Approve). Dual-pane at `>= 1024dp`; right slide-over sheet (`360–420dp`) at `768–1023dp` | `>= 48×48dp`, `>= 8dp` gap | `Repo 1 Local` · Upgrades legacy `TabletHeaderNav` (`44px` tabs) to `>= 48dp` and upgrades FloorMap mouse-only drag to touch/pointer. |
| **3** | **Touchscreen POS Terminal (`COS Register`)** | Fixed `15"–22"` (`>= 1024dp`–`1920dp`); landscape locked | `foh` -> `light` (`dark` allowed for bar), `balanced` | Locked `64dp` Icon Rail (or Cashier Kiosk mode) + Station Health Strip (TCP `:9100` printer, 24V drawer, HID scanner, paired CFD) | Persistent split-pane itemized ticket (`360–400dp`) + Menu Grid + Fixed Bottom Checkout & Tender Dock (`>= 64dp`) + `56dp` Quick-Tender Keypad (`$5–$100`, `Exact`, Manual Drawer Fallback) | `>= 48×48dp` (`56dp` keypad), `>= 8dp` gap | `Repo 1 Local` · Pilot 1 runs `apps/pos` on `127.0.0.1:3000`; `R03` removes legacy `w-[480px]` checkout overflow and adds honest hardware banners. |
| **4** | **Mobile (Staff / Manager Phone)** | `< 768dp`; portrait primary | Role default (`dark` manager, `light` FOH), `balanced` | Slim top context bar (Back, Site/Shift selector, Offline pill, Menu Drawer trigger replacing side rail) | **Explicitly removes legacy `ResponsiveShell.tsx:169-215` `<768px` Admin workstation lock.** Sticky Bottom Thumb-Zone Bar (`>= 64dp`) for Approvals, Pulse, 86-ing, Schedule & Alerts + swipe-down Bottom Sheet (`<= 85%` viewport height) | `>= 48×48dp`, `>= 8dp` gap | `Repo 1 Local` (staff) / `Repo 2 Cloud/SaaS` (guest web) · Unifies dormant `MobileBottomNav.tsx`/`MobileQuickActionsSheet.tsx` into native mobile shell. |
| **5** | **Dedicated Handheld (Tableside / Runner)** | `4.7"–6.5"` ruggedized iOS/Android (`< 768dp`); portrait locked | `foh` -> `light` (`dark` evening override), `balanced` | Ultra-slim top bar (Table/Seat, Offline Outbox count, Station switch); **zero persistent side rail** | **Mandatory Rule 13 Bottom Thumb-Zone Dock** (`>= 64dp` sticky bar: `View Ticket`, `Send`, `Fire`, `Pay` — zero top-reach primary actions) + swipe-down Bottom Sheet for rapid modifiers & seat checks | `>= 48×48dp` (`56dp` FAB, `>= 72dp` PIN keypad option matching `KeypadPinView.swift` `78pt` ergonomics), `>= 8dp` gap | `Repo 1 Local` · Aligns `apps/CulinaryOSHandheld` SwiftUI (iOS 17+, `50pt` Send bar, `56pt` menu cards) to `>= 48dp`/`64dp` Amber OS floor + `ios-<UUID>` outbox. |
| **6** | **KDS Station Touchscreen / Bump Bar** | `15"–24"` kitchen rail (`>= 1024dp`); landscape | `boh_kds` -> `kds_high_contrast` (`#000000` canvas, `>= 7.0:1`), `kitchen_glare` | Full-bleed unobstructed horizontal/grid ticket board + Top All-Day Batch Bar + Bottom Pacing/Analytics Rail + `60s` Recall Tray; **zero side rails** | Full-width **`>= 64dp`** Bump / Hold / Fire card footer (`320–380dp` card width) + HID Bump-Bar Hotkeys (`Space`/`Enter`, `1–8`, `R`, `S`, Arrows) + `100%/125%/140%` text scaling | **`>= 64dp`** bump height (`>= 48dp` recall/waste chips), `>= 8dp` gap | `Repo 1 Local` · Reconciles `apps/kds/Station.tsx` (touch-only) with `KitchenKdsView` (D-pad) and enforces `borderStrong` surface gate (`08` §2.3). |
| **7** | **Self-Service Kiosk** *(Planned)* | `15"–32"` portrait (`9:16`) or landscape (`16:9`) | `guest_kiosk` -> `light` (`spacious`) | Full-bleed category tabs; Accessibility (wheelchair-reachable lower band) & Language toggles positioned in lower-mid reach zone | **Bottom Sticky Bag & Checkout Bar** (`>= 72dp` height) + Guided Allergen/Modifier Modal + Idle Attract Screen with auto-reset timeout | **`>= 56×56dp`**, **`>= 12dp` gap** | `Repo 1 Local` · **Planned** (`0` operational UIs today; only `tv_kiosk` hardware tag & F11 fullscreen exist). |
| **8** | **Digital Signage / Wall TV** | `1080p` (`1920×1080`) or `4K` (`3840×2160`), `16:9` landscape or `9:16` portrait | `dark` / `kds_high_contrast` (menu/wallboard) or brand light | Non-interactive broadcast; **TV Overscan Safe Margin `>= 32dp` (`~3–5%`)** on all 4 edges (upgrading legacy `DisplayShell.tsx:41-43` `0.5rem`), `FLAG_KEEP_SCREEN_ON`, immersive bars hidden, D-pad `MENU`/`SETTINGS` config overlay only | None (read-only broadcast; **strictly public fields only** — never expose PII, internal cost, or auth tokens on public boards); body typography `>= 24dp` for `3–6m` legibility | D-pad focus highlight `2dp` `accentPrimary` ring (`>= 48dp` pairing/config items) | `Repo 1 Local` · Targets Walmart `onn. 4K` Android TV 14 (`apps/android-tv` `MainActivity.kt` + `BootReceiver.kt`) and `apps/display`. |
| **9** | **Customer-Facing Display (CFD)** | Secondary FOH screen paired with Touchscreen POS (`350–850` dual-display spec; 12-col `7:5` split) | `guest_kiosk` -> `light` (`dark` bar override), `spacious` | Paired read-only secondary display; zero navigation chrome or operator controls | Left 7-col: live itemized cart + subtotal/tax/total (integer cents). Right 5-col: Tip selector (`15%`/`20%`/`25%`/`Custom`/`No Tip`) + Digital/Print receipt choice + Tap/Insert prompt | **`>= 56×56dp`** customer buttons, `>= 12dp` gap | `Repo 1 Local` · **Security Fix:** Explicitly removes legacy `CFDView.tsx:19` hardcoded `0.0825` local tax calculation and `CFDView.tsx:36-44` unchecked-origin `window.postMessage` (`CFD_PAYMENT_SUCCESS`). Amber OS CFD renders **only** authoritative integer-cent projections pushed by the local Rust host over an authenticated local IPC/paired channel. |

---

## 3. Verified Commercial Peripheral Protocols & Caveats

Amber OS hardware interfaces reflect verified commercial peripherals in `docs/HARDWARE_BOM.md`, `docs/HARDWARE_BOM_MATRIX.md`, `apps/server/src/routes/hardware.ts`, `packages/hardware/src/drivers/escpos.ts`, `apps/pos/src/lib/hardware-printer.ts`, and `packages/hardware/daemon/src/main.rs`:

### 3.1 FOH & BOH Printers

| Role | Certified Commercial Targets | Transport & Protocol | Mandatory Caveats & Truth Status |
|---|---|---|---|
| **FOH Receipt Printer** | **Epson TM-m30III / TM-T20III** (`80mm` 48-col / `58mm` 32-col)<br>**Star TSP143IV** (USB-C + LAN + WLAN + BT + CloudPRNT) | Native `ESC/POS` over **TCP `:9100`**, USB, or Edge Daemon (`127.0.0.1:8100`). Legacy browser POS (`hardware-printer.ts`) also supports WebUSB, Web Bluetooth (`512-byte` MTU chunking), Web Serial (`9600` baud), and iframe print fallback. | **StarPRNT Caveat (`hardware.ts:38`):** Star `TSP143IV` speaks StarPRNT / CloudPRNT natively — **do not assume raw ESC/POS without enabling ESC/POS emulation mode** on the printer or routing through a StarPRNT driver.<br>**Honest Status Rule:** Legacy `standalone.rs:1998-2049` returned simulated `ok: true` without opening TCP `:9100`. Amber OS (and Track A Stage 2.2) mandates honest transport reporting: `confirmed` (real TCP `:9100`/USB ACK), `loopback` (explicit test mode only), `uncertain` (timeout after write), or `unavailable` (`501`/unreachable).<br>**Thermal Logo:** Use `assets/amber-os-monochrome.svg` (`>= 200px` dot width at `203 DPI`, pure 1-bit `#000000`, zero gradients/halftones). |
| **BOH Kitchen Printer** | **Star SP742** (LAN ESC/POS emulation)<br>**Epson TM-U220B** (Ethernet LAN) | Impact dot-matrix over Ethernet LAN (`TCP :9100`), red/black `RC700BR` ribbon for modifiers/allergens. | **Heat Durability:** Mandatory for hot-line environments **`> 140°F` (`60°C`)** where thermal paper blackens immediately. |

### 3.2 Cash Drawers (24V Solenoid via Printer DK Port)

- **Certified Models:** **APG Vasario 1616**, **Star CD4-1616** (24V DC solenoid).
- **Wiring Requirement (Non-Negotiable):** Drawer plugs into the **receipt printer's 6-pin POS RJ12 DK (Drawer Kick) port** — **NEVER** a standard 4-pin RJ11 telephone cable (incompatible pinout; risks solenoid/board damage) and never directly into a tablet.
- **Verified ESC/POS Kick Bytes (`packages/hardware/src/drivers/escpos.ts:33-34`):**
  - **Pin 2 Kick:** `1B 70 00 19 FA` (`ESC p 0 25 250`)
  - **Pin 5 Kick:** `1B 70 01 19 FA` (`ESC p 1 25 250`)
- **Explicit Manual Drawer Fallback:** If no physical printer/drawer path succeeds (matching `hardware-printer.ts:351-354` `success: false`), the UI MUST NEVER swallow errors silently (fixing legacy `CheckoutView.tsx:205,266` `.catch(() => {})`). Instead, transition immediately to **`Manual Drawer Fallback`** (see `08-interaction-and-state-specs.md` §5.3).

### 3.3 Payment Terminals (SAQ-A Out-of-Scope)

- **Certified Models:** **Stripe WisePOS E** (countertop Wi-Fi/Ethernet), **Stripe Reader S700** (`S710`/`M2` secondary/future).
- **Protocol:** First-party **Stripe Terminal SDK** (`POST /v1/payments/terminal/connection-token`) paired with Bring-Your-Own-Stripe Connect Standard accounts (`AGENTS.md` §2.1).
- **PCI / Card Data Ban (`AGENTS.md` Rule 4):** **Zero PAN storage, zero CVV ever, zero card data in logs, TLS 1.2+ everywhere.**
- **Offline Card Boundary:** Offline card collection is **disabled** in Pilot 1 (`CARD_OFFLINE_REJECTED`); certified Stripe Terminal offline PaymentIntent capture is scoped to Phase 3 (`R05`). Square hardware at Cheezies stays standalone and independent.

### 3.4 Barcode Scanners

- **Certified Model:** **Zebra DS2208** USB HID keyboard-wedge scanner (Enter-terminated ASCII stream).
- **UI Contract:** Inputs supporting barcode scan (`M02-01`, `M05-01`, `M05-02`) render an explicit `statusInfo` scan-focus indicator and consume Enter-terminated rapid HID bursts without stealing focus from active confirmation modals. Phones/tablets without USB HID fall back to camera scan or manual SKU entry.

### 3.5 KDS Bump Bars & Android TV Remote / D-Pad

- **Hardware Targets:** Programmable **USB HID KDS Bump Bar** (standard keyboard scan codes) and **Walmart `onn. 4K` Android TV 14** (`apps/android-tv/MainActivity.kt`, sideloaded via `ADB`, `BootReceiver.kt` auto-boot, `FLAG_KEEP_SCREEN_ON`, `leanback` + `touchscreen` `required="false"`).
- **Target Size Reconciliation:** Legacy `apps/admin/src/pages/Settings.tsx:976` lists `"Expanded (56px) — High-pace bump bar"`. Amber OS locks KDS bump controls to **`>= 64dp`** (`tokens.json#ergonomics.kdsBumpMinHeightDp: 64`, matching `BumpButton.tsx:38`). Full keymaps are specified in `08-interaction-and-state-specs.md` §2.1.

### 3.6 Edge Hardware Daemon (ARM64 Appliance)

- **Source:** `packages/hardware/daemon/src/main.rs:14-77` targeting **Raspberry Pi 5 / CM5 ARM64 Linux**.
- **Interface:** Listens on local **TCP `127.0.0.1:8100`** and forwards raw ESC/POS byte frames to `/dev/usb/lp0`.
- **Honest Failure Rule:** If `/dev/usb/lp0` is unmounted, the daemon MUST return an explicit `unavailable` status to the local Rust server rather than silently confirming print jobs (upgrading legacy `Simulation Mode` log-only behavior).

---

## 4. Planned / Unapproved Hardware Placeholders

> **WARNING — NOT FOR MANUFACTURING / PLANNED ONLY:**
> Per `docs/CULINARYOS_LONG_TERM_VISION.md` §12.2 (`lines 126–142, 213`), **no proposed package (`14–20`) or custom hardware model (`Models 1–3`) below is approved to manufacture, prototype for production, or sell.** Amber OS reserves UI capability slots in **M17-04** (`Centralized Device Directory`) strictly as hidden/edition-gated placeholders until engineering approval.

### 4.1 13 Preserved Hardware Packages vs. 7 Proposed Future Packages

| Group | Packages | Truth Tag & UI Visibility Rule |
|---|---|---|
| **13 Preserved Packages (`1–13`)** | `1. COS Connect`, `2. COS Table`, `3. COS Mount`, `4. COS Kitchen`, `5. COS Register`, `6. COS Display`, `7. COS Sense`, `8. COS Inventory`, `9. COS Mobile`, `10. COS Service`, `11. COS Staff`, `12. COS Self-Service`, `13. COS Equipment` *(open §12.1 verification item: reconcile names against `HARDWARE.md` & `docs/hardware/`)* | **Mixed:** Register/Kitchen/Display/Inventory/Mobile have partial commercial-hardware backing (`Pilot` / `Live Backend`); `COS Sense`, `COS Self-Service`, `COS Equipment` sensors are **Planned**. |
| **7 Proposed Future Packages (`14–20`)** | `14. COS Room`, `15. COS Facility`, `16. COS Dietary`, `17. COS Linen`, `18. COS Access`, `19. COS Dispatch`, `20. COS Event` | **Planned — NOT FOR MANUFACTURING.** Hidden by default in `M17-04`; rendered only as reserved schema slots when corresponding industry edition (`COS Hospitality`, `COS Healthcare`, `COS Events`) is enabled. |

### 4.2 Custom Hardware Models `1–3` (NOT FOR MANUFACTURING / PLANNED ONLY)

| Model | Scope & Verified Repo Reality | Reserved Amber OS UI Placeholder (`M10` / `M17-04`) | Status |
|---|---|---|---|
| **Model 1** *(Offline Mono Table Tent)* | Dual monochrome e-paper/LCD enclosure. `docs/hardware/model-1/exports/` contains **CAD/print/blueprint fit-check artifacts only** (`base-coupon.{3mf,step,stl}`, `shell.{3mf,step,stl}`, `fit-assembly.step`, `blueprint-A..I.png`, `blueprint.pdf`, `print-A..I.png`, `print.pdf`, `slicer-preview.png/.pdf`, plus 3 `.pyc` files in `__pycache__/`). **Zero firmware, zero PCB schematics, zero wiring diagrams, zero UI integration exist.** | USB local 1-bit asset manifest export & slot preview. | **Planned — NOT FOR MANUFACTURING** |
| **Model 2** *(Connected Mono Table Tent)* | Model 1 concept + Wi-Fi provisioning, signed manifest, local flash cache, 7-day offline fallback. **0 repo artifacts.** | Provisioning claim, SHA-256 content slot state, stale-sync warning, key revocation. | **Planned (`P2`) — NOT FOR MANUFACTURING** |
| **Model 3** *(USB Color LCD / e-Paper)* | Single/dual USB-powered commercial IPS LCD or color e-paper (no touch in baseline). **0 repo artifacts.** | Color slide playlist slot & ambient glare/brightness profile. | **Planned (`P2`) — NOT FOR MANUFACTURING** |
