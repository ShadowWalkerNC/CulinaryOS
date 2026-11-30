# Amber OS — Role, Industry & Device Layout Matrix (Deliverable 3)

> **Status:** Track B Stage B1 Canonical Matrix (Read-Only Design Contract)
> **Scope:** Unifies all 4 codebase role systems, 8 industry editions under Preserved Decision #11 (6 `tokens.json#industryThemes` overlays), 9 device form factors (8 core classes + CFD), custom hardware Models 1–3 placeholders, and the **Collapsible Icon Rail <-> Rule 13 Bottom Thumb-Zone** shell reconciliation.

---

## 1. Unified Role Taxonomy, FLSA Gates & Role-Adaptive Theme Defaults

### 1.1 Reconciling the 4 Existing Codebase Role Lists

`CulinaryOS` currently defines 4 divergent role enumerations across Rust (`local_store.rs:25-50`), PostgreSQL migrations (`V1__tenants.sql:21`, `V17__multi_unit_commissary.sql:42`), Server RBAC (`apps/server/src/routes/auth.ts:286-343` vs `standalone.rs:2265-2318` which omits `host`), and Admin UI (`RolesManagementPage.tsx:34-80` 5 tiers). Amber OS unifies them into one canonical RBAC + FLSA model mapped to `tokens.json#roleDefaults`:

| Canonical Amber OS Role | Reconciled Codebase Sources | FLSA Tip-Pool Eligibility (`29 U.S.C. 203(m)(2)(B)`) | Default Theme (`tokens.json`) | Default Density & Shell | Truth Tag |
|---|---|---|---|---|---|
| **Brand Owner / Org Executive** | `V17`: `brand_owner`, `regional_director`, `franchise_auditor` | **EXCLUDED (Hardcoded)** — hiring/firing & executive authority | `executive` -> `dark` (`light` allowed) | `balanced` · `collapsible_icon_rail_workspace` | **Live Backend** (`V17`) / **Planned** (Multi-unit UI) |
| **Commissary / Multi-Unit Manager** | `V17`: `commissary_manager` | **EXCLUDED (Hardcoded)** — directs work | `manager_admin` -> `dark` (`light` allowed) | `balanced` · `collapsible_icon_rail_workspace` | **Live Backend** (`V17` + `/v1/commissary/*`) |
| **Unit Owner** | `StaffRole::Owner`, `V1` `owner`, `auth.ts` `owner`, UI Tier 1 | **EXCLUDED (Hardcoded)** — statutory owner | `manager_admin` -> `dark` (`light` allowed) | `balanced` · `collapsible_icon_rail_workspace` | **Pilot** |
| **General Manager / Manager** | `StaffRole::Manager`, `V1` `manager`, `auth.ts` `manager`, UI Tier 2 `gm` | **EXCLUDED (Hardcoded)** — hiring/firing authority | `manager_admin` -> `dark` (`light` allowed) | `balanced` · `collapsible_icon_rail_workspace` | **Pilot** |
| **Shift Supervisor / Lead** | `StaffRole::Supervisor`, UI Tier 3 `shift_lead` | **EXCLUDED (Hardcoded)** — directs shift work | `manager_admin` -> `dark` (`light` allowed) | `balanced` · `collapsible_icon_rail_workspace` | **Pilot** (`StaffRole`) / **Live Backend** |
| **Executive Chef** | `V1` `chef`, `auth.ts` `executive_chef` | **EXCLUDED (Hardcoded)** — `hasHiringFiringAuthority: true` | `manager_admin` -> `dark` (`kds_high_contrast` on line) | `balanced` · `collapsible_icon_rail_workspace` | **Live Backend** |
| **Server / Waitstaff** | `StaffRole::Server`, `V1` `server`, `auth.ts` `server`, UI Tier 4 | **Eligible** (FOH pool or full-min-wage FOH+BOH) | `foh` -> `light` (`dark` allowed) | `balanced` · `icon_rail_plus_thumb_dock` | **Pilot** |
| **Bartender / Barista / Sommelier** | `StaffRole::Bartender`, `V1` `bartender`/`barista`/`sommelier`, `auth.ts` `bartender` | **Eligible** | `foh` -> `light` (`dark` allowed for evening bar) | `balanced` · `icon_rail_plus_thumb_dock` | **Pilot** (`Bartender`) / **Live Backend** (`V1`) |
| **Host / Greeter** | `V1` `host`, `auth.ts` `host` *(missing in `standalone.rs` today)* | **Eligible** (FOH) | `foh` -> `light` (`dark` allowed) | `balanced` · `icon_rail_plus_thumb_dock` | **Live Backend** (`auth.ts`) / **Pilot Gap** |
| **Busser / Food Runner** | `StaffRole::Busser`/`Runner`, `V1` `busser`/`food_runner` | **Eligible** | `foh` -> `light` (`dark` allowed) | `balanced` · `icon_rail_plus_thumb_dock` | **Live Backend** |
| **Line Cook / Prep Cook / Dishwasher** | `StaffRole::Cook`/`Prep`/`Dishwasher`, `V1` `line_cook`/`prep_cook`/`dishwasher`, `auth.ts` `line_cook`, UI Tier 5 | **Eligible (BOH)** — FOH+BOH pool **only** when zero tip credit (`AGENTS.md` Rule 9) | `boh_kds` -> `kds_high_contrast` (`dark` allowed) | `kitchen_glare` · `kds_grid_with_bump_bar` (`64dp`) | **Pilot** (KDS station) / **Live Backend** |
| **Guest / Self-Service Diner** | Public `apps/web`, planned Kiosk / Bedside | N/A | `guest_kiosk` -> `light` (`dark` allowed) | `spacious` · `full_bleed_bottom_checkout_bar` (`56dp`) | **Live Backend** (`apps/web`) / **Planned** (Kiosk) |
| **Viewer / Read-Only Auditor** | `V1` `viewer` | **EXCLUDED** (non-tipped observer) | `executive` -> `dark` (`light` allowed) | `balanced` · `collapsible_icon_rail_workspace` | **Live Backend** (`V1`) |
| **Guest Services / Concierge / Room Dispatch** | Edition-scoped (`COS Hospitality` — Module #14) | N/A (non-tipped hotel ops or service charge rules) | `foh` -> `light` (`dark` allowed) | `balanced` · `icon_rail_plus_thumb_dock` | **Planned** |
| **Dietary Coordinator / Tray Checker** | Edition-scoped (`COS Healthcare` / `Senior Living` — Modules #12–#13; **non-prescribing**, consumes `ShorelineOps`) | **EXCLUDED** (non-tipped clinical foodservice) | `foh` -> `light` (`dark` allowed) | `balanced` · `icon_rail_plus_thumb_dock` | **Planned** |
| **Facility / Maintenance Tech** | Edition-scoped (`COS Hospitality` / `Institutional` — Modules #14, #17) | **EXCLUDED** | `manager_admin` -> `dark` (`light` allowed) | `balanced` · `collapsible_icon_rail_workspace` | **Planned** |

> **FLSA Binding Rule (`AGENTS.md` Rule 9):** Management/Supervisor exclusions (`Owner`, `Manager`, `Supervisor`, `Executive Chef`, `Brand Owner`, `Regional Director`, `Commissary Manager`) are enforced in Rust/server validation and **cannot** be toggled off by any tenant setting.

---

## 2. Industry Configuration Matrix (Preserved Decision #11)

Per Preserved Decision #11 (**Hybrid industry configuration**), Amber OS never forks schemas or apps per vertical. One organization enables one or more edition overlays from `tokens.json#industryThemes` and toggles corresponding modules:

| Industry Edition (`CULINARYOS_LONG_TERM_VISION.md`) | Codebase Preset / Pack Mapping (`businessPresets.ts` / `tokens.json`) | Accent Token (`tokens.json#industryThemes`) | Default Mode | Primary Activated Modules (`02-application-sitemap.md`) | Truth Tag |
|---|---|---|---|---|---|
| **COS Restaurant** *(Full-Service, Bar, Café)* | `full-service`, `sports-bar`, `cafe-bakery` (`tokens.json`: `full_service_restaurant`) | `#B45309` (light) / `#F59E0B` (dark) | `light` | `#1` Shell, `#2` POS, `#3` KDS, `#4` Recipes, `#5` Pantry, `#6` Staff/Tips, `#7` Reports, `#9` Tables/Res, `#10` Signage, `#19` AI, `#20` Admin | **Pilot** (`R02b` cash) / **Live Backend** |
| **COS Mobile** *(Food Truck & QSR)* | `food-truck`, `cheezies-gourmet` (`tokens.json`: `food_truck_qsr`) | `#C2410C` (light) / `#FB923C` (dark) | `dark` | `#1`, `#2` Counter POS, `#3` 1–2 Station KDS, `#5` Truck Pantry, `#7` Z-Report, `#8` Online Pickup, `#10` Board Signage, `#17` Devices | **Live Backend** (`cheezies-gourmet` preset) |
| **COS Hospitality** *(Hotels, Resorts, Room Service)* | Edition overlay (`tokens.json`: `hotel_hospitality`) | `#1D4ED8` (light) / `#60A5FA` (dark) | `light` | All Restaurant + `#14` Combined Guest Services & PMS Folios + `#15` Banquets/Events | **Planned** |
| **COS Healthcare** *(Hospital Dietary & Tray Line)* | Edition overlay (`tokens.json`: `healthcare_dietary`) | `#047857` (light) / `#34D399` (dark) | `light` | `#3` Tray Line KDS, `#4` Hybrid Batch Production, `#5` Pantry, `#12` Combined Dietary (`ShorelineOps`), `#13` Tray Checklists, `#17` Devices | **Planned** |
| **COS Senior Living** *(Resident Dining)* | Edition overlay (`tokens.json`: `senior_living_dining`) | `#6D28D9` (light) / `#A78BFA` (dark) | `light` | `#2` Dining Room POS, `#3` KDS, `#4` Batch Prep, `#12` Dietary, `#13` Guided Resident Meal Selection & Tray Checklists | **Planned** |
| **COS Education** *(K-12, Colleges, Campus Dining)* | Composed from `food_truck_qsr` + `healthcare_dietary` allergen/nutrition overlay | Inherits primary org edition (or `#047857` / `#34D399`) | `light` | `#2` Tray/Counter POS, `#3` KDS, `#4` Batch Production, `#10` Menu Boards, `#11` Kiosks, `#12` Allergens | **Planned** |
| **COS Institutional** *(Corporate, Military, Central Kitchens)* | Composed from `food_truck_qsr` + `catering_commissary` / `healthcare_dietary` batch controls | Inherits primary org edition (or `#9F1239` / `#FB7185`) | `dark` | `#2` Counter POS, `#3` KDS, `#4` Batch Production, `#5` Commissary (`V17`), `#10` Menu Boards, `#12` Allergens | **Planned** |
| **COS Events** *(Events, Catering & Commissary)* | Edition overlay (`tokens.json`: `catering_commissary`) | `#9F1239` (light) / `#FB7185` (dark) | `dark` | `#4` Scaled Prep, `#5` Commissary (`V17`), `#6` Event Staffing, `#15` Event Project Workspaces (BEO), `#17` Portable Kit | **Live Backend** (`V17` commissary) / **Planned** (`#15` Events) |

---

## 3. Device Form Factor & Shell Reconciliation Matrix

### 3.1 Reconciling Collapsible Icon Rail vs. Rule 13 Bottom Thumb-Zone Action Bar

Amber OS resolves Conflict C4 (`reconciled_pilot_and_design_plan.md:50`) cleanly by viewport class and input ergonomics — **never** forcing desktop sidebars onto handhelds and **never** locking managers out of `< 768dp` phones (`ResponsiveShell.tsx:169-215` lock is removed):

| Breakpoint / Form Factor | Primary Navigation Chrome | Primary Service Action Zone | Ticket / Inspector Pattern | Minimum Target & Gap |
|---|---|---|---|---|
| **Desktop Workstation** (`>= 1280dp`) | **Collapsible Left Icon Rail** (`64dp` collapsed / `240dp` expanded) + Workspace Tabs + `⌘K` Search + Right AI Drawer (`360dp`, default closed) | Contextual top-right / inline toolbar & Dual-Pane Receipt Footer | Dual-pane side-by-side (`320–384dp` ticket + canvas) | `48dp` touch / `44dp` pointer-only, `8dp` gap |
| **Tablet (Portable FOH / Manager)** (`768–1279dp` portable iPad/Android) | **Collapsible Left Icon Rail** (`64dp` default, expandable overlay `240dp`) + Workspace Tabs | **Bottom Thumb-Zone Action Bar** (`>= 64dp` height) for Send/Pay; Dual-pane when `>= 1024dp` | Dual-pane (`>= 1024dp`) or Right Slide-Over Sheet (`768–1023dp`) | `>= 48×48dp`, `>= 8dp` gap |
| **Touchscreen POS Terminal (Fixed Countertop COS Register)** (`15"–22"` fixed FOH station) | Locked **64dp Icon Rail** (or Shift/Cashier kiosk mode) + Station Health Bar (wired `:9100` printer, 24V cash drawer, USB HID scanner, paired CFD) | Fixed **Bottom Checkout & Tender Dock** (`>= 64dp` height) + Quick-Tender Keypad (`$5–$100`, `Exact`, Manual Drawer Fallback) | Persistent split-pane itemized ticket (`360–400dp`) + menu grid | `>= 48×48dp` (`56dp` tender keys), `>= 8dp` gap |
| **Mobile (Staff / Manager Phone)** (`< 768dp` pocket companion) | Top slim context bar (Back, Site/Shift selector, Offline pill, Drawer menu trigger replacing rail; **legacy `< 768px` admin lock removed**) | **Bottom Thumb-Zone Action Bar** (`>= 64dp`) for Approvals, Pulse, 86-ing, Schedule & Alerts (zero top-reach primary actions) | Swipe-down Bottom Sheet (`Sheet`) for approvals, labor pulse & rail switch | `>= 48×48dp`, `>= 8dp` gap |
| **Dedicated Handheld (Tableside / Runner)** (`4.7"–6.5"` ruggedized e.g. `CulinaryOSHandheld`) | Ultra-slim header (Table/Seat, Offline queue pill, Station switch); zero persistent side rail | **Mandatory Rule 13 Bottom Thumb-Zone Dock** (`>= 64dp` sticky bar: `View Ticket`, `Send`, `Fire`, `Tap-to-Pay` — zero top-reach primary actions) | Swipe-down Bottom Sheet (`Sheet`) for rapid modifier entry & split check | `>= 48×48dp` (`56dp` FAB), `>= 8dp` gap |
| **KDS Station Touchscreen / Bump Bar** (`15"–24"` kitchen rail) | Unobstructed full-bleed grid + Top All-Day Batch Bar + Bottom Pacing/Analytics Rail | **`64dp` KDS Bump Footer** per card + HID Bump-Bar Hotkeys (`Space`/`Enter`, `1–8`, `R`, `S`) | Multi-column aging ticket grid (0 side rails) | `>= 64dp` bump height, `>= 8dp` gap |
| **Self-Service Kiosk** (*Planned* `15"–32"` portrait/landscape guest ordering) | Full-bleed category tabs + Accessibility/Language toggle at reachable mid-lower height | **Bottom Sticky Bag & Checkout Bar** (`>= 72dp` height, `>= 56dp` action buttons) | Guided modifier modal + Idle attract screen | `>= 56×56dp`, `>= 12dp` gap |
| **Digital Signage / Wall TV** (`1080p/4K` 16:9 / 9:16 `apps/display`, `apps/android-tv`) | Non-interactive (D-pad pairing/config only); zero operator chrome | None (read-only broadcast; public fields only) | Daypart menu grid, Pickup status board, Manager wallboard | Readable at `3–6m` distance (`>= 24dp` body) |
| **Customer-Facing Display (CFD)** (secondary FOH screen paired with Touchscreen POS, `CFDView`) | Paired secondary screen (`350–850` dual-display spec) | Tip prompt (`15% / 20% / 25% / Custom`) + Digital receipt choice (`>= 56dp` buttons) | Live itemized cart + subtotal/tax/total | `>= 56×56dp` customer targets |

---

## 4. Hardware Ecosystem & Custom Hardware Placeholders (`docs/CULINARYOS_LONG_TERM_VISION.md` §12, `docs/HARDWARE_BOM.md`, `docs/hardware/model-1/`)

Amber OS separates **certified commercial peripherals**, **13 preserved + 7 proposed software/hardware packages**, and **custom hardware Models 1–3** without assuming unbuilt firmware is ready:

| Category | Reference Hardware / Package | UI Surface in Amber OS (`#17` Device Manager) | Current Reality / Truth Tag |
|---|---|---|---|
| **FOH Receipt & Cash Drawer** | Epson TM-m30III / Star TSP143IV (TCP `:9100` ESC/POS) + RJ11/RJ12 printer-driven 24V drawer | Station Printer/Drawer test, Job Status (`queued`/`confirmed`/`failed`/`uncertain`), Manual Drawer Fallback Banner | **Pilot** (TCP `:9100` + loopback + manual drawer wired in Track A Stage 2.2) |
| **BOH Kitchen Impact & Bump** | Epson TM-U220 / Star SP742 + Programmable USB HID Bump Bar + Zebra DS2208 USB HID Scanner | KDS Station routing, Bump keymap config, Scanner focus indicator | **Pilot** (KDS) / **Live Backend** (HID & hardware routes) |
| **Payment Readers** | Stripe WisePOS E / S700 / S710 (Terminal SDK); Square standalone at Cheezies | Reader Pairing, Firmware/Battery Health, Offline PaymentIntent Queue Count | **Planned** (Stripe Terminal live/offline certification in Phase 3; Square stays independent at Cheezies) |
| **13 Preserved Packages** | `COS Connect`, `Table`, `Mount`, `Kitchen`, `Register`, `Display`, `Sense`, `Inventory`, `Mobile`, `Service`, `Staff`, `Self-Service`, `Equipment` | Unified entries in `#17` Centralized Device Directory grouped by capability class | **Mixed:** POS/KDS/Display/Inventory/Mobile exist partially; `Sense`/Kiosk/Equipment sensors are **Planned** |
| **7 Proposed Future Packages** | `COS Room`, `Facility`, `Dietary`, `Linen`, `Access`, `Dispatch`, `Event` *(not approved for manufacturing)* | Reserved capability slots in `#17` Directory & Editions `#12–#15`; hidden unless edition active | **Planned** (proposal-only, zero manufacturing commitment) |
| **Custom Model 1 (Offline Mono Table Tent)** | Dual monochrome e-paper/LCD enclosure (`docs/hardware/model-1/`, CAD L2 fit-check only) | USB local asset manifest export & slot preview in `#10`/`#17` | **Planned** (CAD L2 fit-check only; zero field units) |
| **Custom Model 2 (Connected Mono Table Tent)** | Model 1 + Wi-Fi provisioning, signed manifest, flash cache, 7-day offline fallback | Provisioning claim, SHA-256 content slot status, stale warning, key revocation in `#17` | **Planned** (`P2`, not built) |
| **Custom Model 3 (USB Color LCD / e-Paper)** | Single/dual USB-powered commercial IPS LCD or color e-paper (no touch in baseline) | Rapid color slide playlist slot & glare/brightness profile in `#10`/`#17` | **Planned** (`P2`, not built) |
