# Amber OS — 22-Module Screen Catalog (Deliverable 4)

> **Status:** Track B Stage B2 Canonical Specification (Read-Only Design Contract)
> **Target Runtime:** Framework-agnostic native Rust UI (`R03`) — zero React, DOM, CSS, Electron, or Tauri-WebView assumptions.
> **Legacy Pilot 1 Boundary (D8):** Track A Pilot 1 (`R02b`, Alley Katz Station 1) runs existing `"CulinaryOS"` React SPAs + Rust `packages/native/src/standalone.rs` untouched; Amber OS governs `R03` and forward multi-edition surfaces.
> **Reinstated `R04` Two-Repo Boundary (2026-11-29 Directive):** Every screen is tagged to **Repo 1 Local** (`culinaryos`: Public Local Rust Client + Server — `apps/{desktop,pos,kds,admin,display,ops,kitchenkit,android-tv,CulinaryOSHandheld}`, `packages/native`, hardware daemon, 10 calculation engines, CLI), **Repo 2 Cloud/SaaS** (`culinaryos-cloud`: Private SaaS + Marketing Website — `apps/{marketing,web,customer-web,recipeos}`, SaaS control plane, cloud storefront/portal), or **Bridge** (versioned `/v1/cloud/*` sync/inbound contract).
> **Cross-Repo Severance Note:** `apps/desktop/src-tauri` currently bundles `apps/web` under `/menu`; `R04` severs this bundle so `apps/web` lives strictly in **Repo 2 Cloud/SaaS** and exchanges orders/menus via `/v1/cloud/*`.

---

## 1. Truth-Tag Enum & Inventory Baseline

Every catalog row uses strictly **one** verified Truth Tag against `CulinaryOS` `HEAD` (`4aebc3d`):

| Truth Tag | Exact Meaning |
|---|---|
| `Pilot` | Targeted for Track A Pilot 1 (`R02b`, Alley Katz Station 1) cash/KDS/Z-report workflow (existing React UI + Rust `standalone.rs`/`local_store.rs`, hardened in Stage 2.1–2.2). |
| `Live Backend` | Verified UI screen and/or backend route exists in `apps/*`, `standalone.rs`, `site.rs`, `apps/server/src/routes/`, or `apps/server/src/postgres/app.ts` beyond Pilot 1 scope (note: several Admin pages still hold static/sample UI arrays despite live backend routes). |
| `Live Backend — CLI/API only` | Authoritative backend routes and CLI commands exist, with **0 UI callers** across `apps/*`. |
| `Unmounted` | Source file exists on disk with **0 router imports** in its host application. |
| `Planned` | Design & roadmap target only (`02-application-sitemap.md`, `RECONSTRUCTION_REGISTER.md`); **0** operational screens or authoritative routes exist yet (or clinical authority lives externally in `ShorelineOps`). |

### 1.1 Verified Legacy App & Empty-Stub Accounting

- **Cataloged Active Legacy Surfaces:** `apps/pos` (12 views + shell + 3 components), `apps/kds` (`Station.tsx` + 4 components), `apps/admin` (17 mounted + 1 unmounted pages + shell/modals), `apps/desktop` (iframe shell + 2 modals + Rust Axum `main.rs` + 2 Rust `standalone.rs` HTML views), `apps/web` (8 pages), `apps/marketing` (14 Next.js routes), `apps/ops` (6 pages + AI Hub), `apps/kitchenkit` (12 pages + AI Hub), `apps/recipeos` (8 pages + 8 Next.js API routes + 2 auth routes), `apps/display` (13 views incl. 5 Cheezies variants), `apps/android-tv` (`MainActivity.kt` + `BootReceiver.kt`), `apps/CulinaryOSHandheld` (3 SwiftUI views + shell), and `packages/ui` (19 top-level components + 14 Radix primitives + 6 legacy root exports).
- **Empty Boundary Stubs (0 Screens):** `apps/customer-web/` and `apps/mobile/` contain **only** `foundation.boundary.json` (0 source files). Neither is counted as an implemented surface.

---

## 2. Four Structural Gaps Eliminated by Amber OS

The M3.2 audit uncovered **4 structural defects** in legacy `apps/admin` and `apps/*` that Amber OS explicitly eliminates rather than porting forward:

| # | Defect | Exact Legacy Evidence | Amber OS Remediation |
|---|---|---|---|
| **G1** | **Unmounted `CampaignStudio.tsx`** | `apps/admin/src/pages/CampaignStudio.tsx:15` (222 lines; social scheduler + alert stub `/v1/cloud/campaigns:88`) has **0 imports** in `apps/admin/src/App.tsx`. | Consolidated into **M16-01** (`Campaign Studio`, Repo 2 Cloud/SaaS + Bridge) with real mounting and edition gating. |
| **G2** | **`/v1/reservations` CLI/API-Only** | `apps/server/src/routes/reservations.ts`, `standalone.rs:405-407`, `cli/src/commands/reservations.ts` exist; **0 UI callers** across `apps/*`. | Promoted to first-class **M09-02** (`Reservations Book & Waitlist`) integrated directly beside **M09-01** (`2D/3D Floor Map`) under Preserved Decision `#9`. |
| **G3** | **`DesktopSidebar.tsx:51` Mislabel of `/tools`** | `apps/admin/src/components/layout/DesktopSidebar.tsx:51` labels `/tools` as `"Floor Map & Hardware"`, while `apps/admin/src/pages/Tools.tsx:77-78` renders Batch Scaler, Unit Converter, Flyer Builder, Extension Marketplace, Theme Gallery, and Developer Submission (0 floor map or hardware manager). | Split cleanly: Floor Map -> **M09-01**, Hardware & Devices -> **M17-01..M17-04**, Extensions & Theme Marketplace -> **M18-01**, Kitchen Converters -> **M04-02**. |
| **G4** | **Unlinked Admin Routes (`/displays`, `/interagency/consent`)** | Both are mounted in `apps/admin/src/App.tsx:59,62-63` (`DisplaysPage.tsx`, `InteragencyConsentPage.tsx`) with **0 links** in `apps/admin/src/components/layout/`. | Explicitly linked in the unified collapsible icon rail: Displays -> **M10-01**, Interagency Consent -> **M18-03** (and surfaced in **M12-01** when Healthcare edition is active). |

---

## 3. Complete 22-Module Screen Catalog (`M01`–`M22`)

> **Role & Form-Factor Shorthand (aligned with `03-role-and-device-matrix.md`):**
> Roles: `Exec` (Brand Owner/Regional/Auditor), `CommMgr` (Commissary Mgr), `Owner`, `GM` (Manager), `Sup` (Shift Supervisor), `Chef` (Exec Chef), `FOH` (Server/Bartender/Host/Busser/Runner), `BOH` (Line/Prep/Dish), `Guest`, `Concierge` (Guest Services), `DietCoord` (Dietary Coordinator/Tray Checker), `FacTech` (Facility Tech).
> Form Factors: `DT` (Desktop `>=1280dp`), `TB` (Tablet `768–1279dp`), `POS` (Touchscreen POS), `MB` (Mobile `<768dp`), `HH` (Dedicated Handheld), `KDS` (KDS Station), `KSK` (Self-Service Kiosk), `TV` (Digital Signage / Wall TV), `CFD` (Customer-Facing Display).

### Module 01 — Main Application Shell & Dashboard *(Rail: Home / Pulse)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M01-01** Role-Adaptive Home Pulse (POS Shift Home) | `Repo 1 Local` | `apps/pos/src/views/DashboardView.tsx`, `apps/pos/src/App.tsx`, `ConnectionStatus.tsx`; `/health`, `/ready` | `Owner`, `GM`, `Sup`, `FOH` · `DT`, `TB`, `POS`, `MB`, `HH` | `Pilot` | **#11** Shift/day open-close, multi-drawer switcher, quick order start, offline sync pill. |
| **M01-02** Legacy Desktop Workstation Host Shell | `Repo 1 Local` | `apps/desktop/src/App.tsx` (F1–F7 iframe host), `apps/desktop/src-tauri/src/main.rs` (`msedge --app`), `standalone.rs` `STANDALONE_WORKSTATION_HTML` (`/` F8–F11) | `Owner`, `GM`, `Sup`, `FOH` · `DT`, `POS` | `Pilot` | **#11** Pilot 1 launcher & F8 Drawer / F9 Z-Report / F10 Pair / F11 Fullscreen; *severing bundled `apps/web` `/menu` in `R04`*. |
| **M01-03** Management, Ops & KitchenKit Dashboards | `Repo 1 Local` | `apps/admin/src/pages/DashboardPage.tsx` (`/` & `/dashboard`), `apps/ops/src/pages/DashboardPage.tsx` (`/`), `apps/kitchenkit/src/pages/DashboardPage.tsx` (`/dashboard`), `apps/kitchenkit/src/pages/NotFoundPage.tsx` (`*`) | `Exec`, `CommMgr`, `Owner`, `GM`, `Sup`, `Chef` · `DT`, `TB`, `MB` | `Live Backend` | **#11** Consolidated into one role-filtered KPI & shift-notes Home Pulse (replacing mock KPI arrays with live `/v1/reports/*` and `/v1/ops/*`). |
| **M01-04** Shift Checklists & Manager Approvals | `Repo 1 Local` | `apps/admin/src/pages/MobileOperationsPage.tsx` (`/operations` — Opening/HACCP/Mid-Shift/Closing checklists, comp/void/overtime approvals) | `Owner`, `GM`, `Sup`, `Chef` · `DT`, `TB`, `MB` | `Live Backend` | **#11** Unblocked on `<768dp` mobile with bottom thumb-zone approve/reject dock (removes mock banquet overtime row `:247` in favor of live approvals). |
| **M01-05** Unified Native Amber OS Shell (Icon Rail, Tabs, `⌘K`, Notifications) | `Repo 1 Local` | Replaces `DesktopSidebar.tsx`, `TabletHeaderNav.tsx`, `MobileBottomNav.tsx`, `MobileQuickActionsSheet.tsx`, `ResponsiveShell.tsx`, `CompactNavigation.tsx`, `CulinaryAppLauncher.tsx` | All authenticated roles · `DT`, `TB`, `POS`, `MB`, `HH` | `Planned` | **#11** `64dp`/`240dp` collapsible rail (`>=768dp`), bottom thumb dock (`<768dp`, removing `<768px` admin lock), workspace tabs, permission-filtered `⌘K`, slide-over Notification Center. |

### Module 02 — POS, Payments & Order Management *(Rail: Service)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M02-01** Menu Catalog & Modifier Builder | `Repo 1 Local` | `apps/pos/src/views/MenuView.tsx`, `apps/admin/src/pages/Menu.tsx` (`/menu`, `MenuImportModal.tsx`); `GET /v1/admin/menu/items`, `PATCH /v1/admin/menu/items/:id`, `POST /v1/orders/:id/items` | `Owner`, `GM`, `Sup`, `FOH` · `DT`, `TB`, `POS`, `HH` | `Pilot` | **#1** Daypart/edition category grid, seat selector (`activeSeat`), modifier modal, default course, allergen badges (`detectAllergensFromIngredients`), instant 86 disablement. |
| **M02-02** Live Order Ticket & Course Control | `Repo 1 Local` | `apps/pos/src/views/OrderView.tsx`; `PATCH /v1/orders/:id/send`, `PATCH /v1/kds/tickets/:orderId/fire-course`, `/v1/orders/:id/void`, `/v1/orders/:id/items/:itemId/void`, `/v1/orders/drawer/open` | `Owner`, `GM`, `Sup`, `FOH` · `DT`, `TB`, `POS`, `HH` | `Pilot` | **#1** Dual-pane ticket (`>=1024dp`) or bottom sheet (`<1024dp`), `48dp` bottom Send/Fire dock, Manager-PIN-gated void/discount/drawer kick. |
| **M02-03** Whole-Check Cash & Comp Checkout | `Repo 1 Local` | `apps/pos/src/views/CheckoutView.tsx`, `apps/pos/src/components/CheckoutDrawer.tsx`; `/v1/payments/cash`, `/v1/pos/sync-deltas`, `/v1/auth/verify-manager-pin`, `/v1/hardware/kick-drawer`, `/v1/hardware/print` | `Owner`, `GM`, `Sup`, `FOH` · `DT`, `TB`, `POS`, `HH` | `Pilot` | **#1** Integer-cent quick cash tender (`$5–$100`, `Exact`), Manager-PIN comp gate, durable offline `delta-<uuid>` queue (cash/comp only), explicit `Manual Drawer Fallback` & `Uncertain Send — Verify` states. |
| **M02-04** Shift Cash Operations (SOD / Server Checkout / EOD) | `Repo 1 Local` | `apps/pos/src/views/ShiftOperationsView.tsx`; `/v1/drawers/*` | `Owner`, `GM`, `Sup`, `FOH` · `DT`, `TB`, `POS` | `Pilot` | Denomination float counter (`sod`), server shift checkout (`checkout`), End-of-Day close (`eod`) in tabular `JetBrains Mono`. |
| **M02-05** Closed Check Recall & Reprint | `Repo 1 Local` | `apps/pos/src/views/RecallView.tsx`; `mockDb`, `hardwarePrinter`, `/v1/hardware/print` | `Owner`, `GM`, `Sup`, `FOH` · `DT`, `TB`, `POS` | `Pilot` | Search closed/paid/voided/refunded checks and trigger idempotent receipt reprint with honest hardware status. |
| **M02-06** Handheld Tableside Order Entry | `Repo 1 Local` | `apps/CulinaryOSHandheld/Sources/CulinaryOSHandheld/TablesideOrderView.swift` (`APIClient.swift`, `Models.swift`); `POST /v1/orders`, `PATCH /v1/orders/:id/send` | `FOH`, `Sup`, `GM` · `HH`, `MB` | `Live Backend` | **#1** Table/seat/course chips, FDA allergen badges, `Idempotency-Key: ios-<UUID>` offline outbox, sticky bottom `Send to Kitchen` dock. |
| **M02-07** Bar Tabs Manager | `Repo 1 Local` | `apps/pos/src/views/TabsView.tsx`; `/v1/tabs` (`standalone.rs:383-384`, Hono `/v1/tabs`) | `Owner`, `GM`, `Sup`, `FOH` · `DT`, `TB`, `POS`, `HH` | `Live Backend` | Open/switch/transfer bar tabs (replaces legacy mock tab seeding with authoritative local/PG tab store). |
| **M02-08** Customer-Facing Display (CFD) Checkout Mirror | `Repo 1 Local` | `apps/pos/src/views/CFDView.tsx` (legacy `0.0825` local tax & unchecked-origin `postMessage` removed in Amber OS) | `Guest` (paired with `POS`) · `CFD` | `Live Backend` | Host-pushed read-only itemized total/tax (integer cents from Rust host), `>=56dp` tip selector (`15%/20%/25%/Custom`), receipt delivery choice. |
| **M02-09** Seat-Split Check Allocation & Certified Stripe Terminal Checkout | `Repo 1 Local` + `Bridge` | `CheckoutView.tsx` (`isSeatPreview` guard), `CheckoutDrawer.tsx`; `/v1/checks/allocate`, `/v1/payments/checkout`, `/v1/payments/capture`, `/v1/payments/terminal/connection-token` (`501` in Pilot 1) | `Owner`, `GM`, `Sup`, `FOH` · `DT`, `TB`, `POS`, `HH` | `Planned` | Live seat-split allocation (`Stage 3.1`), Stripe Connect Standard + WisePOS E / S700 Terminal SDK SAQ-A card-present & certified offline PaymentIntent queue (`R05`). |

### Module 03 — Kitchen Display System (KDS) *(Rail: Kitchen)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M03-01** Station Ticket Board, All-Day Bar & Recall Tray | `Repo 1 Local` | `apps/kds/src/pages/Station.tsx` (`/station/:stationId`), `TicketCard.tsx`, `BumpButton.tsx`, `CourseHoldBanner.tsx`, `apps/display/src/views/KitchenKdsView.tsx` (`/kitchen`), `apps/CulinaryOSHandheld/Sources/CulinaryOSHandheld/ActiveTicketsView.swift`; `/v1/kds/*`, `/v1/kds/tickets`, `/v1/ops/waste/quick` | `BOH`, `Chef`, `Sup`, `GM`, `FOH` (expo/runner) · `KDS`, `TV`, `TB`, `HH` | `Pilot` | **#3**, **#7** 6 stations (`expo`, `1` Grill, `2` Cold, `3` Fry, `4` Bar, `all`), `kds_high_contrast` default, `>=64dp` bump footer, `60s` recall tray, HID bump-bar + D-pad hotkeys, unified `<8m`/`8–14m`/`>=15m` aging tiers. |
| **M03-02** 86 Countdown & Stockout Board | `Repo 1 Local` | `apps/kds/src/pages/Station.tsx:669-750` (86 Modal); `/v1/kds/86-items`, `toggle-86`, `set-count` | `BOH`, `Chef`, `Sup`, `GM` · `KDS`, `DT`, `TB`, `MB` | `Pilot` | **#3** Decrement live portions and trigger immediate 86 availability toggle across POS (and auto-propagation to Signage/Kiosk/Online in `M10`/`M11`/`M08`). |
| **M03-03** Kitchen Pacing & Station Analytics Rail | `Repo 1 Local` | `apps/kds/src/components/AnalyticsBar.tsx`, `Station.tsx:422-482`; `/v1/kds/pacing`, `/v1/kds/stations/:id/analytics` | `BOH`, `Chef`, `Sup`, `GM` · `KDS`, `DT`, `TB` | `Live Backend` | **#7** Multi-course held pacing escalation (`>=12m` warn / `>=15m` urgent), Expo station load bar, average ticket time & throughput strip. |

### Module 04 — Recipes & Kitchen Production *(Rail: Kitchen)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M04-01** Master Recipe Book & Detail Costing | `Repo 1 Local` | `apps/kitchenkit/src/pages/RecipesPage.tsx` (`/recipes`, `CreateRecipeModal`, `EditRecipeModal`), `RecipeDetailPage.tsx` (`/recipes/:id`) | `Chef`, `Owner`, `GM`, `BOH` · `DT`, `TB`, `MB` | `Live Backend` | **#1**, **#7** Ingredients, yield, allergens, step methods, live GP margin costing (`JetBrains Mono`), shared source for KDS and batch prep. |
| **M04-02** Batch Recipe Scaler & Unit Converter | `Repo 1 Local` | `apps/kitchenkit/src/pages/RecipeScalerPage.tsx` (`/scale`, `RecipeScalingModal`), `apps/admin/src/pages/Tools.tsx` (Batch Scaler & Unit Converter); `/v1/kitchenkit/recipes/scale`, `/v1/gastronomy/*` | `Chef`, `BOH`, `GM` · `DT`, `TB`, `MB` | `Live Backend` | **#7** Deterministic ratio scaling (`0.5×`..`50×`), baker's percentages, metric/imperial conversions, scaled prep print. |
| **M04-03** Prep Planner, Prep History & Shelf-Life Labels | `Repo 1 Local` | `apps/kitchenkit/src/pages/PrepPlannerPage.tsx` (`/prep`, `StationPrepSheet`, `StationExportModal`), `PrepHistoryPage.tsx` (`/prep/history`), `ShelfLifePage.tsx` (`/shelf-life`, `AdhesiveLabelModal`) | `Chef`, `BOH`, `Sup`, `GM` · `DT`, `TB`, `MB` | `Live Backend` | **#7** Station prep sheets, batch completion logs, FIFO / allergen adhesive thermal label printing. |
| **M04-04** Cloud RecipeOS Consumer/Pro Vault | `Repo 2 Cloud/SaaS` | `apps/recipeos/app/{(marketing)/page.tsx, auth/login/page.tsx, demo/check-email/page.tsx, (app)/vault/page.tsx, (app)/vault/[id]/page.tsx, (app)/pantry/page.tsx, (app)/prep/page.tsx, (app)/scale/page.tsx}` + 8 `/api/*` & 2 `/auth/*` routes | `Chef`, `Owner`, `Guest` (SaaS user) · `DT`, `TB`, `MB` | `Live Backend` | **#7** Standalone cloud Next.js recipe vault, scaler, pantry & shopping-list service bridged to local units via Repo 2 cloud sync. |
| **M04-05** Institutional Batch Production & Tray Line Scheduler | `Repo 1 Local` | None (0 files/routes today) | `Chef`, `CommMgr`, `DietCoord`, `BOH` · `DT`, `TB`, `KDS` | `Planned` | **#7** High-volume batch production runs feeding Healthcare (`M12`/`M13`), Education, Institutional, and Events (`M15`) tray lines from shared `M04-01` recipes. |

### Module 05 — Inventory, Purchasing & Vendors *(Rail: Supply)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M05-01** Pantry Stock & Par Levels | `Repo 1 Local` | `apps/admin/src/pages/Pantry.tsx` (`/pantry`), `apps/kitchenkit/src/pages/ParLevelsPage.tsx` (`/par-levels`, `ParLevelModal`); `/v1/pantry/*` | `Owner`, `GM`, `Chef`, `CommMgr`, `BOH` · `DT`, `TB`, `MB` | `Live Backend` | **#1** Real-time par threshold alerts, barcode HID scan count entry, low-stock feed to KDS/Wallboard. |
| **M05-02** Purchasing Orders & Vendor Directory | `Repo 1 Local` | `apps/admin/src/pages/Purchasing.tsx` (`/purchasing` — 5 tabs: `order-guide`, `suggested`, `catalog`, `orders`, `split-mrp` + `DennisImportModal`), `apps/kitchenkit/src/pages/VendorsPage.tsx` (`/vendors`), `apps/ops/src/pages/VendorPage.tsx` (`/vendor`); `/v1/purchasing/*` | `Owner`, `GM`, `Chef`, `CommMgr` · `DT`, `TB` | `Live Backend` | Order guides, suggested par reorders, CSV/Dennis vendor catalog import, split MRP receiving. |
| **M05-03** Food Cost Variance & Waste Log | `Repo 1 Local` | `apps/ops/src/pages/FoodCostPage.tsx` (`/food-cost`), `apps/ops/src/pages/WastePage.tsx` (`/waste`); `/v1/ops/food-cost/variance`, `/v1/ops/waste/quick` | `Exec`, `Owner`, `GM`, `Chef`, `BOH` · `DT`, `TB`, `MB` | `Live Backend` | Theoretical vs actual food-cost variance, quick line-waste capture linked from KDS `TicketCard`. |
| **M05-04** Multi-Unit Commissary Transfers | `Repo 1 Local` + `Bridge` | `V17__multi_unit_commissary.sql`, `standalone.rs` & Hono `/v1/commissary/*` (no dedicated UI page yet) | `Exec`, `CommMgr`, `Owner`, `GM`, `Chef` · `DT`, `TB` | `Live Backend — CLI/API only` | **#11** Per-unit RLS-isolated transfer orders between central commissary and satellite units. |
| **M05-05** 3-Way Distributor EDI Invoice Matching | `Repo 1 Local` + `Bridge` | None (0 files/routes today) | `Exec`, `Owner`, `GM`, `CommMgr` · `DT`, `TB` | `Planned` | Automated PO ↔ Receiving Slip ↔ Distributor EDI invoice price-variance reconciliation. |

### Module 06 — Employees, Scheduling, Timekeeping & Payroll *(Rail: People)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M06-01** Staff Roster & PIN Provisioning | `Repo 1 Local` | `apps/admin/src/pages/Staff.tsx` (`/staff` roster tab), `V14` `staff_pins`; `/v1/admin/staff*` | `Owner`, `GM`, `Sup` · `DT`, `TB`, `MB` | `Pilot` | Add/deactivate staff, assign canonical Amber OS role, issue/rotate off-lock `scrypt` 4–8 digit PINs (blocks factory `"1234"`/`"5678"`). |
| **M06-02** RBAC Role Matrix & FLSA Tip-Pool Gates | `Repo 1 Local` | `apps/admin/src/pages/RolesManagementPage.tsx` (`/roles`); `/v1/auth/roles`, `/v1/tips/calculate`, `/v1/reports/tip-pool/calculate` | `Exec`, `Owner`, `GM` · `DT`, `TB` | `Live Backend` | **#11** Unifies 4 legacy role enums; displays immutable FLSA `29 U.S.C. 203(m)(2)(B)` exclusion badge for management/supervisors; configures 4 tip distribution methods (`hours-weighted` default, `keep-your-own`, `points`, `% sales`) + 80/20 notice. |
| **M06-03** Shift Scheduling & Labor Costing | `Repo 1 Local` | `apps/admin/src/pages/SchedulingPage.tsx` (`/scheduling`), `apps/ops/src/pages/LaborPage.tsx` (`/labor`) | `Owner`, `GM`, `Sup`, `Chef` · `DT`, `TB`, `MB` | `Live Backend` | Weekly station schedule grid, overtime threshold warnings, live labor % vs sales telemetry (replaces sample shift blocks with live DB backing). |
| **M06-04** Talent Recruiting & Career Portal (ATS) | `Repo 2 Cloud/SaaS` + `Bridge` | `apps/admin/src/pages/Staff.tsx` (ATS jobs/apps tab), `apps/web/src/pages/JobsPage.tsx` (`/jobs`); `/v1/talent/jobs`, `/v1/talent/applications*`, `/v1/jobs` (`501` in Pilot 1) | `Owner`, `GM`, `Guest` (applicant) · `DT`, `TB`, `MB` | `Live Backend` | Job posting management & public applicant intake (disabled/`501` in Pilot 1 standalone; enabled in cloud/multi-unit editions). |
| **M06-05** Native Payroll Processing & Tax Filing | `Repo 2 Cloud/SaaS` + `Bridge` | None (`RECONSTRUCTION_REGISTER.md:36`) | `Exec`, `Owner`, `GM` · `DT` | `Planned` | Consumes verified timecards + FLSA-validated tip pool CSV/ledger for jurisdiction payroll runs. |

### Module 07 — Reporting & Analytics *(Rail: Insights)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M07-01** Shift Close & Cash Z-Report | `Repo 1 Local` | `apps/pos/src/views/ReportsView.tsx`, `standalone.rs` F9 modal; `GET /v1/reports/z-report`, `POST /v1/reports/z-report/close` | `Owner`, `GM`, `Sup` · `DT`, `TB`, `POS` | `Pilot` | Cash expected vs counted variance, tip-pool preview, immutable Z-Report close confirmation + ESC/POS thermal receipt print. |
| **M07-02** Sales Summary, PMIX, Pantry Usage & Tip Export | `Repo 1 Local` | `apps/admin/src/pages/ReportingPage.tsx` (`/reports`); `/v1/reports/*` (`sales-summary`, `pantry-usage`, `tip-pool`) | `Exec`, `Owner`, `GM`, `Chef`, `Viewer` · `DT`, `TB`, `MB` | `Live Backend` | Tabular `JetBrains Mono` PMIX/P&L breakdowns, date-range filters, payroll CSV export (replaces static page mock arrays with live `/v1/reports/*`). |
| **M07-03** Live Manager Wallboard | `Repo 1 Local` | `apps/display/src/views/ManagerWallboardView.tsx` (`/manager`) | `Exec`, `Owner`, `GM`, `Chef` · `TV`, `DT` | `Live Backend` | 6-card KPI strip + 3-column Station Load, `86'd` items, and Low Inventory read-only back-office broadcast. |
| **M07-04** Multi-Property Executive Rollups & Audit Exports | `Repo 2 Cloud/SaaS` + `Bridge` | None (`R05c`, `V17` `organizations`) | `Exec`, `Viewer` · `DT`, `TB` | `Planned` | **#11** Consolidated or per-edition cross-unit P&L, labor, waste, and immutable audit ledger exports. |

### Module 08 — Online Ordering & Customer Accounts *(Rail: Channels)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M08-01** Public Storefront Menu & Guest Checkout | `Repo 2 Cloud/SaaS` + `Bridge` | `apps/web/src/pages/MenuPage.tsx` (`/menu/:slug`, `/demo`, `MenuSection`, `ItemCard`, `ItemModal`, `CartDrawer`, `CheckoutDrawer`); `GET /v1/menu/:slug`, `POST /v1/online-orders`, `/v1/cloud/inbound-orders` | `Guest` · `DT`, `TB`, `MB` | `Live Backend` | **#1**, **#3** Dietary/allergen filtering, modular daypart pricing, PDF/QR export; *severed from `apps/desktop/src-tauri` `/menu` in `R04`*. |
| **M08-02** Tableside QR Order, Pay & Call Server | `Repo 2 Cloud/SaaS` + `Bridge` | `apps/web/src/pages/TablesidePage.tsx` (`/table/:slug/:tableNumber` — `view`, `pay`, `order` modes); `/v1/tables/:tableNumber/assistance` | `Guest` · `MB`, `TB` | `Live Backend` | **#1**, **#3** Daypart price resolution (`resolveEffectivePrice`), allergen badges, guest assistance ping to POS floor map. |
| **M08-03** Live Order Status Tracker | `Repo 2 Cloud/SaaS` + `Bridge` | `apps/web/src/pages/OrderStatusPage.tsx` (`/order-status/:orderId`, `OrderStatusTracker.tsx`) | `Guest` · `MB`, `DT` | `Live Backend` | Real-time prep/ready milestone tracker synced from KDS bump events via `/v1/cloud/*`. |
| **M08-04** Persistent Customer Accounts, Saved Addresses & Reorder | `Repo 2 Cloud/SaaS` | `apps/customer-web/` (**empty stub** — `foundation.boundary.json` only, 0 screens) | `Guest` · `MB`, `DT`, `TB` | `Planned` | **#1** Authenticated guest profile, order history, allergen preferences, one-tap reorder, loyalty balance (`M16-03`). |

### Module 09 — Reservations & Table Management *(Rail: Service)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M09-01** Interactive 2D/3D Floor Plan & Table Status | `Repo 1 Local` | `apps/pos/src/views/TablesView.tsx`, `apps/pos/src/components/FloorMap2D.tsx`, `packages/ui/src/components/FloorMap3D.tsx`; `/v1/tables/*`, `/v1/tables/merge`, `/v1/tables/transfer`, `/v1/tables/assistance/active`, `/v1/orders/:id/split` | `Owner`, `GM`, `Sup`, `FOH` · `DT`, `TB`, `POS`, `HH` | `Live Backend` | **#1**, **#9** 5 statuses (`available`/`occupied`/`paying`/`reserved`/`dirty`), `4%` 2D / `0.5m` 3D edit snap, `120s` seat lock, merge/transfer, pointer + touch + keyboard nudge (resolves G3 `/tools` mislabel). |
| **M09-02** Reservations Book, Waitlist & Host Pacing *(Gap G2)* | `Repo 1 Local` + `Bridge` | `apps/server/src/routes/reservations.ts`, `standalone.rs:405-407`, `cli/src/commands/reservations.ts` (**0 UI callers today**) | `Owner`, `GM`, `Sup`, `FOH` (Host) · `DT`, `TB`, `MB` | `Live Backend — CLI/API only` | **#9** Party booking, SMS/walk-in waitlist, turn-time estimates, direct table assignment onto `M09-01` (also surfaces missing `Host` role in `standalone.rs`). |

### Module 10 — Digital Signage & Menu Studio *(Rail: Channels)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M10-01** Display Fleet Manager & Pairing *(Gap G4)* | `Repo 1 Local` | `apps/admin/src/pages/DisplaysPage.tsx` (`/displays` — **unlinked** in `DesktopSidebar.tsx`), `apps/display/src/views/PairingView.tsx` (`/pair`), `DisplayRouter.tsx` (`/`); `/v1/displays/*` | `Owner`, `GM`, `Sup` · `DT`, `TB`, `TV` | `Live Backend` | **#2**, **#4** 6-digit + QR TV pairing, mode assignment, Walmart `onn. 4K` ADB sideload workflow, linked explicitly in Amber OS icon rail. |
| **M10-02** Digital Menu, Pickup, Staff & Android TV Runtime | `Repo 1 Local` | `apps/display/src/views/DigitalMenuView.tsx`, `PickupStatusView.tsx`, `StaffView.tsx`, 5 Cheezies views (`CheeziesOpsView.tsx`, `CheeziesOwnerView.tsx`, `CheeziesMenuView.tsx`, `CheeziesPickupView.tsx`, `CheeziesPromoView.tsx`), `apps/android-tv/MainActivity.kt`, `BootReceiver.kt`; `/v1/displays/*`, `/v1/dayparts` | Public (`TV`) / Staff (`StaffView`) · `TV` | `Live Backend` | **#1**, **#2** `1080p`/`4K` 16:9 & 9:16 broadcast, `FLAG_KEEP_SCREEN_ON`, `BootReceiver`, D-pad server config overlay, public-fields-only. |
| **M10-03** Unified Hybrid Signage Studio, Daypart Scheduler & Auto-86 Push | `Repo 1 Local` + `Bridge` | None (current views are hardcoded templates; no auto-86 removal push) | `Owner`, `GM`, `Exec` · `DT`, `TB` | `Planned` | **#2**, **#3** Visual template/playlist authoring, daypart scheduling, automatic hiding or `SOLD OUT` swap triggered directly by `M03-02` KDS 86 toggles. |

### Module 11 — Self-Service Kiosks *(Rail: Channels)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M11-01** Kiosk Idle Attract & Accessibility Launcher | `Repo 1 Local` | None (`tv_kiosk` tag in `hardware.ts:16,66` & F11 fullscreen only — 0 UIs) | `Guest` · `KSK` | `Planned` | **#1** Full-bleed attract loop, reachable mid-lower height wheelchair/accessibility & language toggles (`>=56dp` targets, `>=12dp` gap). |
| **M11-02** Guided Kiosk Menu, Allergen Filter & Modifier Flow | `Repo 1 Local` | None (0 files/routes) | `Guest` · `KSK` | `Planned` | **#1**, **#3** `guest_kiosk` spacious light theme, automatic removal of KDS `86'd` items, allergen filter chips, sticky `>=72dp` bottom bag & checkout bar. |
| **M11-03** Kiosk Card Reader Checkout & Order Pickup Slip | `Repo 1 Local` | None (0 files/routes) | `Guest` · `KSK` | `Planned` | Stripe Terminal SAQ-A tap/insert prompt, thermal pickup number print or SMS order status link (`M08-03`), auto-reset idle timeout. |

### Module 12 — Healthcare & Dietary Management *(Rail: Care)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M12-01** Combined Dietary & Allergen Workspace | `Repo 1 Local` + `Bridge` | None (0 clinical routes; only `InteragencyConsentPage.tsx` consent token in M18; clinical authority stays externally in `ShorelineOps`/EHR) | `DietCoord`, `Chef`, `GM` · `DT`, `TB` | `Planned` | **#5**, **#11** Read-only consumption of authorized diet orders from `ShorelineOps`/EHR (zero PHI storage or clinical prescribing inside Amber OS); activated by Healthcare / Senior Living editions. |
| **M12-02** IDDSI Texture/Fluid Matrix & Allergy Cross-Check | `Repo 1 Local` | None (0 files/routes) | `DietCoord`, `Chef`, `BOH` · `DT`, `TB`, `KDS` | `Planned` | **#5**, **#7** Maps menu/recipe items to IDDSI levels (`0–7`), flags unsafe allergens deterministically before meal selection or tray printing. |

### Module 13 — Resident Meal Selection & Tray Management *(Rail: Care)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M13-01** Guided Resident / Patient Bedside Meal Selection | `Repo 1 Local` | None (0 files/routes) | `DietCoord`, `FOH` (dining aide), `Guest` (resident) · `TB`, `HH` | `Planned` | **#6**, **#11** Auto-filters menu strictly by `M12-01` authorized diet/IDDSI/allergy profile; large-type spacious controls (`>=56dp`). |
| **M13-02** Individual Tray Assembly Checklist & Cart Dispatch | `Repo 1 Local` | None (0 files/routes) | `DietCoord`, `BOH`, `Chef` · `KDS`, `TB`, `HH` | `Planned` | **#7**, **#8** Per-tray ticket verification (resident ID match, IDDSI texture check, hot/cold temperature check, allergen sign-off) before cart dispatch. |

### Module 14 — Hotels, Guest Services & Room Service *(Rail: Hospitality)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M14-01** Combined Guest Services Desk (Room Service & Dispatch) | `Repo 1 Local` | None (0 files/routes; only `room_service` icon in `Station.tsx:40`) | `Concierge`, `FOH`, `FacTech`, `Sup`, `GM` · `DT`, `TB`, `HH` | `Planned` | **#9**, **#11** Unified queue for Room Service F&B orders (routed to `M03` KDS), guest requests, and housekeeping/maintenance dispatch. |
| **M14-02** PMS Folio Lookup & Room-Charge Posting | `Repo 1 Local` + `Bridge` | None (0 files/routes) | `Concierge`, `FOH`, `GM` · `DT`, `TB`, `POS` | `Planned` | **#9** Integration-first guest/room lookup and check posting to OPERA / Mews / Cloudbeds (never replaces full property PMS). |

### Module 15 — Events & Catering *(Rail: Events)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M15-01** Event Project Workspace & Banquet Event Order (BEO) | `Repo 1 Local` + `Bridge` | None (`FloorMap2D.tsx` banquet shape preset & `MobileOperationsPage.tsx:247` mock row only) | `Owner`, `GM`, `Chef`, `Concierge` · `DT`, `TB` | `Planned` | **#10**, **#11** Client brief, timeline, menu package, tasting notes, banquet floor layout (`M09-01`), deposit & invoicing ledger. |
| **M15-02** Scaled Event Prep, Staffing & Portable Kit Checklist | `Repo 1 Local` | None (0 files/routes) | `Chef`, `GM`, `Sup`, `CommMgr` · `DT`, `TB`, `MB` | `Planned` | **#7**, **#10** Links BEO headcount to `M04-02` batch scaler, `M06-03` event staffing, and portable `COS Event` hardware packing manifest (`M17`). |

### Module 16 — Marketing & Customer Engagement *(Rail: Channels)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M16-01** Admin Campaign Studio *(Gap G1)* | `Repo 2 Cloud/SaaS` + `Bridge` | `apps/admin/src/pages/CampaignStudio.tsx` (**unmounted** in `admin/src/App.tsx`; alert stub `/v1/cloud/campaigns:88`) | `Exec`, `Owner`, `GM` · `DT`, `TB` | `Unmounted` | **#1**, **#2** Mounted cleanly in Amber OS Channels group; replaces alert stub with real Repo 2 cloud campaign publishing & brand tone guard. |
| **M16-02** Website Studio, Marketing AI Studio & Promo Display | `Repo 2 Cloud/SaaS` (Studio) / `Repo 1 Local` (TV Promo) | `apps/web/src/pages/WebsiteStudioPage.tsx` (`/studio`, `/builder`), `apps/marketing/src/app/{studio,campaigns}/page.tsx`, `apps/display/src/views/MarketingPromoView.tsx` (`/promo`) | `Exec`, `Owner`, `GM` · `DT`, `TB`, `TV` | `Live Backend` | **#2** Multi-template public website builder (Schema.org + menu QR/PDF), campaign copy generator, and in-venue timed promo/QR TV slides. |
| **M16-03** Native Loyalty Points, Postcards & CRM | `Repo 2 Cloud/SaaS` + `Bridge` | None (`ops.ts` in-memory mock only; absent in `standalone.rs`) | `Exec`, `Owner`, `GM`, `Guest` · `DT`, `TB`, `MB` | `Planned` | **#1** Unified guest points ledger, automated bounce-back postcards, and CRM segments synced to `M08-04` and `M02-08` CFD. |

### Module 17 — Device Management & Diagnostics *(Rail: System)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M17-01** Local Hardware Settings, Printer & Drawer Test | `Repo 1 Local` | `apps/pos/src/views/SettingsView.tsx` (`hardware`, `pricing`, `store`, `routing`, `display` tabs); `/v1/hardware/*`, `/v1/settings` | `Owner`, `GM`, `Sup` · `DT`, `TB`, `POS` | `Pilot` | **#4** TCP `:9100` / USB / loopback printer config, honest test print & 24V RJ12 drawer kick status (`confirmed`/`loopback`/`unavailable`), Manual Drawer Fallback toggle. |
| **M17-02** Station Diagnostics, Port Healer & System Health | `Repo 1 Local` | `apps/desktop/src/components/DiagnosticsModal.tsx` (`:5188/api/diagnostics`), `apps/admin/src/pages/SystemHealthPage.tsx` (`/health`); `/api/diagnostics`, `/api/heal-ports`, `/v1/system/resilience` | `Owner`, `GM`, `FacTech` · `DT`, `TB`, `MB` | `Pilot` | **#4** Live port/service probe, DB SHA-256 lock health, offline outbox queue depth, one-tap diagnostics bundle export. |
| **M17-03** LAN Site Device Enrollment & Pairing | `Repo 1 Local` | `apps/desktop/src/components/PairingModal.tsx` (`:5188/api/pairing-qr`), `packages/native/src/site.rs` (`/v1/sites/{site}/pairings`, `/pairings/redeem`, `/devices/{device}`) | `Owner`, `GM`, `FacTech` · `DT`, `TB`, `POS`, `HH` | `Live Backend` | **#4** Short-lived QR/code LAN device enrollment, active token inspection, immediate device revocation (invalidates `PaymentSessions`). |
| **M17-04** Centralized Device Directory & Custom Models 1–3 | `Repo 1 Local` + `Bridge` | None (`R05f`; `docs/hardware/model-1/` CAD-only) | `Exec`, `Owner`, `GM`, `FacTech` · `DT`, `TB` | `Planned` | **#4**, **#2** Unified fleet inventory (POS, KDS, printers, drawers, readers, scanners, TVs, scales, sensors, Models 1–3 desired/applied config, SHA-256 slots, stale alerts, revocation). |

### Module 18 — Extensions & Integrations *(Rail: System)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M18-01** Extensions Marketplace, Themes & Utility Tools *(Gap G3)* | `Repo 1 Local` + `Bridge` | `apps/admin/src/pages/Tools.tsx` (`/tools` — `tools`, `marketplace`, `themes`, `developer` tabs; mislabeled in `DesktopSidebar.tsx:51`); `/v1/marketplace/extensions`, `/v1/marketplace/themes` | `Owner`, `GM`, `Exec` · `DT`, `TB` | `Live Backend` | Correctly titled `Extensions & Marketplace`; separates extension catalog from Floor Map (`M09-01`) and Hardware (`M17`). |
| **M18-02** Processor Migration Bridges & Webhooks | `Repo 1 Local` + `Bridge` | `apps/admin/src/pages/Integrations.tsx` (`/integrations`); `/v1/integrations/square/*`, `/v1/integrations/toast/*`, `/v1/webhooks/*` | `Owner`, `GM`, `Exec` · `DT`, `TB` | `Live Backend` | Stripe Connect Standard onboarding, Square/Toast catalog import bridges, signed webhook endpoints. |
| **M18-03** Interagency Data Consent Manager *(Gap G4)* | `Repo 1 Local` + `Bridge` | `apps/admin/src/pages/InteragencyConsentPage.tsx` (`/interagency/consent`, `/integrations/interagency` — **unlinked** in `DesktopSidebar.tsx`); `/v1/interagency/grants`, `/authorize`, `/revoke` | `Owner`, `GM`, `Exec`, `DietCoord` · `DT`, `TB` | `Live Backend` | **#5** Scoped consent grant issuance & instant revocation; linked in System rail and surfaced from `M12-01`. |
| **M18-04** Certified PMS & Clinical (`ShorelineOps`/HL7/FHIR) Adapters | `Bridge` | None (0 certified connectors today) | `Exec`, `Owner`, `GM`, `DietCoord` · `DT` | `Planned` | **#5**, **#9** Certified adapter configuration, health telemetry, and dead-letter retry queues for OPERA/Mews/Cloudbeds and `ShorelineOps`. |

### Module 19 — Chef's Intelligence *(Shell: Right AI Panel)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M19-01** Deterministic Culinary Engines & 121-Skill Hub | `Repo 1 Local` + `Bridge` | `packages/ui/src/components/ChefsIntelligenceHub.tsx` (4 tabs: `costing`, `allergens`, `rota-flsa`, `catalog-tiers`), `apps/admin/src/pages/ChefsIntelligencePage.tsx`, `apps/kitchenkit` & `apps/ops` `/chefs-intelligence`; `/v1/intelligence/*`, `/v1/autopilot/*`, `mcp/` | `Exec`, `Owner`, `GM`, `Chef` · `DT`, `TB` | `Live Backend` | Deterministic 72% GP dish costing, 14-allergen matrix, FLSA rota checks, catalog tiers + flagged autopilot suggestions logged to `ai_prompt_log`. |
| **M19-02** Universal Collapsible Context-Aware AI Drawer | `Repo 1 Local` + `Bridge` | None (legacy Hub is full-page only) | Role-gated per active module · `DT`, `TB`, `MB` (sheet) | `Planned` | `360dp` right drawer, **OFF / collapsed by default** (`AGENTS.md` Rule 6); adapts suggestions to active module (`#1–#10`) + per-tenant `ai_prompt_log` token budget meter; never blocks manual workflows. |

### Module 20 — Administration, Permissions & Security *(Rail: System)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M20-01** PIN Lock Screen & Operator Authentication | `Repo 1 Local` | `apps/pos/src/views/StaffView.tsx`, `apps/CulinaryOSHandheld/Sources/CulinaryOSHandheld/ContentView.swift`, `KeypadPinView.swift`, `apps/admin/src/components/AdminLoginView.tsx`, `AuthGate.tsx`, `apps/ops/src/pages/LoginPage.tsx`, `apps/kitchenkit/src/pages/LoginPage.tsx`, `AuthCallbackPage.tsx`; `POST /v1/auth/pin-login` | All staff roles · `DT`, `TB`, `POS`, `MB`, `HH` | `Pilot` | 4–8 digit masked PIN keypad (`>=56dp` desktop/POS, `>=72dp` handheld option), off-lock `scrypt` verification, 5-fail/30s `429` lockout, instant `Lock` clear. |
| **M20-02** Unit Settings, Theme & Business Presets | `Repo 1 Local` | `apps/admin/src/pages/Settings.tsx` (`/settings` — 6 tabs: `company`, `routing`, `receipts`, `display`, `delivery`, `theme`), `packages/ui/src/components/ThemeCustomizer.tsx`, `businessPresets.ts`; `/v1/settings` | `Owner`, `GM` · `DT`, `TB`, `MB` | `Pilot` | **#11** Unit identity, tax/receipt headers, role-allowed theme override (`light`/`dark`/`kds_high_contrast`), replaces 6 decorative legacy presets & `!important` dark-lock. |
| **M20-03** Bulk Data Management & Audit Console | `Repo 1 Local` | `apps/admin/src/pages/DataManagementPage.tsx` (`/data`), `apps/admin/src/components/BackupRecoveryCenter.tsx` (audit log tab) | `Exec`, `Owner`, `GM` · `DT`, `TB` | `Live Backend` | Bulk menu price/par adjustments, CSV import/export, immutable operator & PIN audit trail. |
| **M20-04** Multi-Level Org/Property/Dept RBAC & Hybrid Edition Switcher | `Repo 1 Local` + `Bridge` | None (`V17` `organizations` + static `businessPresets.ts` only) | `Exec`, `Owner` · `DT`, `TB` | `Planned` | **#11** Toggle multiple industry editions (`COS Restaurant`, `Mobile`, `Hospitality`, `Healthcare`, `Senior Living`, `Education`, `Institutional`, `Events`) concurrently on one shared core without schema forks. |

### Module 21 — Installation, Onboarding & Recovery *(Rail: Setup / Boot)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M21-01** First-Run Station Setup Wizard (`/setup`) | `Repo 1 Local` | `packages/native/src/standalone.rs:4214-4449` (`first_run_installer_ui`), `apps/desktop/src-tauri/src/main.rs:424-428`; `/setup`, `/v1/setup/*` | `Owner` (bootstrap) · `DT`, `POS` | `Pilot` | **#11** Mandatory boot redirect when `!setup_completed`: 5 steps (Venue & Preset -> Floor & FLSA -> ESC/POS Hardware -> SaaS Cloud Bridge -> Launch); strictly one-time (`409` after completion), requires non-default 4–8 digit `ownerPin`. |
| **M21-02** Guided Multi-Step Onboarding & Local Backup Export | `Repo 1 Local` | `apps/admin/src/components/GuidedOnboardingWizard.tsx` (5 steps), `apps/admin/src/components/BackupRecoveryCenter.tsx` (JSON export) | `Owner`, `GM` · `DT`, `TB` | `Live Backend` | **#11** Post-install preset bootstrapping (`<5` min) and manual local store snapshot export. |
| **M21-03** CLI Recovery, Encrypted Cloud Backup, Hub Epoch & Linux Appliance | `Repo 1 Local` + `Bridge` | CLI flags live in `main.rs` (`--rotate-factory-owner-pin`, `--fresh-install`, `--self-test`); UI recovery wizard, encrypted cloud backup, hub epoch & Linux appliance (`R05f`) unbuilt | `Owner`, `FacTech` · `DT`, `POS` | `Planned` | Guided hub-epoch failover wizard, signed updates, encrypted local/cloud backup restore, and headless Linux appliance provisioning. |

### Module 22 — SaaS Portal & Public Marketing Website *(External / Cloud)*

| Screen ID & Canonical Name | Repo Boundary | Legacy Source File(s) & Backend Route(s) | Allowed Roles & Form Factors | Truth Tag | Preserved Decision(s) & Target Interactions |
|---|---|---|---|---|---|
| **M22-01** Public Marketing Site, Pricing, Blog & Legal Pages | `Repo 2 Cloud/SaaS` | `apps/marketing/src/app/` (`page.tsx`, `features/page.tsx`, `pricing/page.tsx`, `download/page.tsx`, `signup/page.tsx`, `blog/page.tsx`, `blog/[slug]/page.tsx`, `careers/page.tsx`, `privacy/page.tsx`, `recipeos/page.tsx`, `team/page.tsx`, `terms/page.tsx`), `apps/web/src/pages/LandingPage.tsx`, `TeamPage.tsx`, `NotFoundPage.tsx`; `signup.ts` | `Guest` (prospect) · `DT`, `TB`, `MB` | `Live Backend` | Public acquisition funnel, flat per-location pricing calculator, installer downloads, tenant signup. |
| **M22-02** SaaS Tiers, Subscription Billing & Cloud Bridge Status | `Repo 2 Cloud/SaaS` + `Bridge` | `apps/server/src/routes/billing.ts`, `saasTiers.ts`, `cloud-bridge-server`, `standalone.rs` `/v1/billing/*`, `/v1/cloud/*`, `/v1/saas/tiers` | `Exec`, `Owner` · `DT`, `TB` | `Live Backend` | **#11** Subscription tier & edition-pack entitlements bridged down to local Repo 1 hubs via `/v1/cloud/*`. |
| **M22-03** Production-Certified Rust Cloud Control Plane & Fleet Licensing | `Repo 2 Cloud/SaaS` + `Bridge` | None (`R04c` / `HYB-02`) | `Exec`, `Owner`, `FacTech` · `DT`, `TB` | `Planned` | **#11** Native cloud tenant directory, license keys, remote fleet health rollups, and versioned `/v1/cloud/*` sync broker. |

---

## 4. Shared `packages/ui` Primitives Crosswalk (`R03` Native Replacement)

All legacy React components in `packages/ui/src/` map to framework-agnostic native Amber OS primitives specified in `01-design-system-and-components.md` and `08-interaction-and-state-specs.md`:

| Legacy `packages/ui` Component(s) | Target Amber OS Primitive / Owning Module | Migration Rule |
|---|---|---|
| `Button.tsx`, `CulinaryButton.tsx` | 6-State Button Engine (`08-interaction-and-state-specs.md` §1) | Enforce `accentPrimaryText` dark ink on amber fills; ban `.cos-btn-primary` white-on-amber. |
| `CompactNavigation.tsx`, `CulinaryAppLauncher.tsx`, `CulinaryHeader.tsx`, `MarketingHeader.tsx` | Unified Shell (`M01-05`: Collapsible Rail + Tabs + `⌘K` + Bottom Thumb Dock) | Retire disconnected top bars in `R03`. |
| `ChefsIntelligenceHub.tsx` | `M19-01` Engine + `M19-02` Collapsible Right AI Drawer (`360dp`, default closed) | Keep deterministic math engines in Repo 1 Rust; gate LLM calls off by default. |
| `FloorMap3D.tsx` | `M09-01` 2D/3D Floor Plan Canvas | Upgrade mouse-only drag to pointer + touch + keyboard nudge. |
| `KeypadModal.tsx` | `M20-01` PIN Keypad & `M02-03` Cash Tender Keypad | `>=56dp` standard / `>=72dp` handheld circular key targets, `JetBrains Mono`. |
| `ThemeCustomizer.tsx` | `M20-02` Role-Allowed Theme Selector (`tokens.json`) | Deprecate decorative `cyberpunk-neon`/`bordeaux-wine` presets. |
| `Dialog.tsx`, `Sheet.tsx`, `Card.tsx`, `Table.tsx`, `Tabs.tsx`, `Badge.tsx`, `Input.tsx`, `Label.tsx`, `Progress.tsx`, `Separator.tsx`, `Skeleton.tsx`, `Toast.tsx`, `ErrorBoundary.tsx`, + 14 `components/ui/*` Radix primitives | Native Rust UI core widgets bound strictly to `tokens.json` (`dp` scale, `radiiDp`, `elevation`, `contrastPairs`) | Zero React/Radix/DOM leakage into `R03`. |
