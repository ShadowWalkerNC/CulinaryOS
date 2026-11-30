# CulinaryOS Canonical Execution Plan (3-Phase Dual-Track Pilot Plan)

> **Status:** Single Canonical Active Execution Plan (2026-11-29). Supersedes the prior `R01–R05` 45-PR queue, [HYBRID_RELEASE_PLAN.md](HYBRID_RELEASE_PLAN.md), [MASTER_COMPLETION_CHECKPOINT.md](MASTER_COMPLETION_CHECKPOINT.md), [SCN-001_CLOSEOUT_PLAN.md](SCN-001_CLOSEOUT_PLAN.md), [SESSION_ASSESSMENT_PLAN.md](SESSION_ASSESSMENT_PLAN.md), and the `Path B` release-delay framing in [CULINARYOS_LONG_TERM_VISION.md](CULINARYOS_LONG_TERM_VISION.md).
> **Companion Documents:** [MASTER_BLUEPRINT.md](MASTER_BLUEPRINT.md) (target capabilities) and [RECONSTRUCTION_REGISTER.md](RECONSTRUCTION_REGISTER.md) (evidence & handoff log).

---

## Binding Strategic Decisions (Locked)

1. **Pilot 1 = Alley Katz (`R02b` / Issue #18):** Single-station (`127.0.0.1:3000`) whole-check cash settlement + FLSA Z-report closeout on the existing `"CulinaryOS"` React SPAs (`apps/pos`, `apps/kds`, `apps/admin`) + Rust `packages/native/src/standalone.rs` + `local_store.rs`. **Cheezies Gourmet** is secondary (food-truck preset at Stage 3.3).
2. **Desktop Launcher Architecture:** `apps/desktop/src-tauri/src/main.rs` is an **Axum HTTP wrapper** serving compiled React SPAs and launching `msedge --app` (NOT a Tauri WebView binary).
3. **`R04` (Two-Repository Split) — ACTIVE (Reinstated by Owner 2026-11-29):** Split into (a) **Public/Local Client + Server Repo (`culinaryos`)** holding the Rust local server (`packages/native`, `apps/desktop/src-tauri`), hardware daemon, CLI, engines, and local POS/KDS/Admin/UI clients, and (b) **Private SaaS + Marketing Repo (`culinaryos-cloud`)** holding the marketing website, guest/cloud portal, SaaS control plane, Stripe Connect Standard onboarding/fees, and cloud sync/entitlements designed cleanly around the SaaS <-> Rust local connection. Architecture & contract audit runs in parallel now (`R04b`); physical extraction executes cleanly after Pilot 1 (`R02b` `v1.3.2`) is pinned so Alley Katz delivery is not blocked.
4. **Multi-Terminal LAN & Cloud Authority:** Converges post-pilot on **Rust `packages/native/src/site.rs` + PostgreSQL migrations `001–009`** (`packages/db/migrations/`). Legacy Node/Hono backends (`apps/server/src/routes`, `apps/server/src/postgres`) freeze and retire incrementally post-pilot.
5. **`R03` (Native Rust GUI Rewrite) — DEFERRED:** Gated behind live Alley Katz pilot telemetry and the Stage 3.3 owner Go/No-Go gate. No `R03` production Rust GUI code runs during Phases 1–2.
6. **Track B Amber OS Design Package (`docs/design/amber-os/`) — Parallel Read-Only Feeder:** Runs strictly read-only on production code (zero React/Electron/browser assumptions in Deliverable 9) to deliver the 12-deliverable Amber OS specification and `.agents/skills/amber-os-design-system/SKILL.md` feeding deferred `R03` and `R05b–g`, culminating in Deliverable 12 Visual Review Board owner sign-off.
7. **`R05b–g` Parked Behind Post-Pilot Gates:** Hotels/PMS, healthcare/clinical IDDSI, full native payroll, custom hardware Models 2–3, and broader expansion remain parked until Pilot 1–3.2 gates pass and receive explicit owner authorization.
8. **Verification & Tooling Standard:** Independent Muse T3 security/isolation audits gate pilot releases. On Windows, `bun` and `just` are not on `PATH`; run `cargo test --locked --offline -p culinaryos-native`, `cargo check --locked --offline --workspace`, `pnpm run typecheck`, and `node ./scripts/run-all-tests.cjs`. Preserve `dist-installer/CulinaryOS-v1.3.1-Windows-x64.zip` as historical artifact only (`paid_cents = 0` defect documented in `RECONSTRUCTION_REGISTER.md`).

---

## Track A — Engineering Pilot & Stabilization (Phases 1–3)

### Phase 1 — Git Hygiene, Selective Checkpoint & Plan Consolidation (Stages 1.1–1.3)

| Stage | Scope | Exit Criteria | Rollback |
|---|---|---|---|
| **1.1** | Reconcile PR #20 (`610e677..3d692e9`) onto `main`; restore Workstream C duplicates & `.ai/HANDOFF.md`; isolate Workstream E (`feat/agent-center-m3-recovery`) and Workstream D (`feat/hardware-model-1-portfolio`, excluding 29 binary CAD exports + 3 `.pyc`) via temporary worktrees | PR #20 commits applied; E & D cleanly branched; `main` holds only Workstream A + B + preserved CAD binaries | Delete split branches / restore from backup patch |
| **1.2** | Run `cargo test --locked --offline -p culinaryos-native`, `cargo check --locked --offline --workspace`, and `pnpm run typecheck`; selectively stage & commit the 20 Workstream A (`R02`/`R05a` primitives + scrypt PINs + `SCN-001` fixes) files (NEVER `git add -A`) | All Rust + workspace typecheck gates pass; selective checkpoint committed on `main` | `git revert` selective commit |
| **1.3** | Update `.gitignore` (6 explicit non-brace patterns for `docs/hardware/**/exports/*.{3mf,step,stl,pdf,png}` and `__pycache__/`), consolidate plan/ledger docs onto this canonical plan, and commit Workstream B docs | `git status --porcelain -uall` is completely empty on `main`; `v1.3.1` ZIP & 32 CAD/pyc files intact | Revert doc/ignore commit |

### Phase 2 — Certified Single-Station Cash Pilot `R02b` (Alley Katz, Issue #18)

| Stage | Scope | Exit Criteria | Rollback |
|---|---|---|---|
| **2.1** | Extract unified lock-free `verify_pin_off_lock` (`Semaphore(2)` + `spawn_blocking` + per-client backoff) across all 6 PIN sites (`standalone.rs`, `local_store.rs`); fix `finish_pin_login` `409` conflict; require `manager_pin` on `cash_comp`; drop `"1234"` default in `auth_device_token` & `rust-demo-` tokens; auth-protect `GET /v1/admin/staff`; tighten localhost/Tauri CORS | All PIN paths hardened & bounded; negative auth/CORS tests pass (`cargo test`) | Revert `2.1` commit |
| **2.2** | Gate non-pilot/incomplete routes (`501 NOT_IMPLEMENTED` on `/v1/payments/{capture,refund}`, webhooks, `/v1/talent/*`, `/v1/jobs`); replace simulated drawer/print stubs in `standalone.rs` with real TCP `:9100` + explicit `loopback` + honest `unavailable`/manual-drawer fallback + UI indicator in `CheckoutView.tsx` + Rust/Node drawer tests | Real TCP `:9100` / `loopback` / `unavailable` behavior proven in tests; manual-drawer fallback visible in POS | Revert `2.2` commit |
| **2.3** | Independent Muse T3 security & isolation audit over `packages/native/src/{standalone,local_store,pin_verifier}.rs` and `CheckoutView.tsx` `isSeatPreview` guard; fix any `BLOCKER`s | Zero open Muse T3 `BLOCKER`s | Fix findings before packaging |
| **2.4** | Harden `scripts/build-windows-installer.ps1` (preserve `v1.3.1` ZIP, reject dirty git tree, embed git SHA in binary/`/ready`, bump `1.3.2`), build pinned `CulinaryOS-v1.3.2-Windows-x64.zip`, pass automated self-test/loopback E2E + `culinary doctor security` + `culinary doctor ui`, and deliver Alley Katz Station 1 manual rehearsal checklist | Clean pinned `v1.3.2` installer passes automated & loopback cash/Z-report gates; Station 1 physical checklist delivered | Retain `v1.3.1` archive; hold `v1.3.2` promotion |

### Phase 3 — Post-Pilot Increments & `R03` Native UI Gate (Requires Phase 2 + Owner Gate)

| Stage | Scope | Exit Criteria | Rollback |
|---|---|---|---|
| **3.0 / R04** | Define `docs/R04_REPO_SPLIT_CONTRACT.md`, upgrade Rust <-> SaaS bridge (`cloud_bridge.rs`) to asymmetric signatures + versioned delta/grant/menu/online-order wire contracts, sever cross-repo workspace links, and rehearse non-destructive extraction into `culinaryos` (local Rust client/server) + `culinaryos-cloud` (private SaaS/marketing website) | `R04` contract signed off by Muse T3 audit; clean build of both split targets after `v1.3.2` pin | Keep monorepo `main` untouched; abort/discard split branch |
| **3.1** | Wire `R05a` seat-split HTTP (`payment_session.rs` + `CheckoutView.tsx` removing `isSeatPreview` guard only after server balance/receipts + `scn-001-browser.cjs` seat-split assertions) | Multi-seat cash split + manager partial cancellation pass E2E & Muse T3 audit | Re-enable `isSeatPreview` guard |
| **3.2** | Multi-terminal LAN & Cloud authority on **Rust `site.rs` + PG `001–009`** + FLSA tip engine v1 (hardcoded manager exclusion, hours-weighted pool, payroll CSV); freeze/retire Node/Hono (`apps/server`) incrementally | Multi-terminal LAN + PG `001–009` RLS isolation & FLSA tip tests pass; Hono routes frozen | Route traffic back to standalone/prior pinned artifact |
| **3.3** | Stripe Connect Standard + Terminal (`site.rs`), Cheezies Gourmet food-truck preset, and **`R03` Evaluation Gate**: review live Alley Katz telemetry + Track B Deliverable 12 Visual Review Board for owner Go/No-Go on native Rust GUI (`R03a–d`) and post-pilot `R05b–g` slices | Owner Go/No-Go recorded on `R03`; Cheezies preset & Stripe Terminal verified | Keep `"CulinaryOS"` React UI on `site.rs` / `standalone.rs` |

---

## Track B — Amber OS Master Product Design Assignment (Strictly Read-Only Design Track)

Runs in parallel with Track A without touching production code, migrations, or firmware. Staged externally until Track A Phase 1 cleans `main`, then landed under `docs/design/amber-os/`:

| Stage | Scope & Deliverables | Gate / Output |
|---|---|---|
| **B0** | Input consolidation using `ORIGINAL_REQUEST.md` + local repo baseline (`packages/ui`, `docs/screenshots/*`, `public/brand/*`, `MASTER_BLUEPRINT.md`, `CULINARYOS_LONG_TERM_VISION.md`, `RECONSTRUCTION_REGISTER.md`) | Unblocked without restarting owner questionnaire |
| **B1** | **Deliverables 1, 2, 3, 11** + machine-readable `docs/design/amber-os/tokens.json` + **Gap 1** (`.agents/skills/amber-os-design-system/SKILL.md`, scoping `ui-design-system/SKILL.md` to Pilot-1 React only) | Canonical layered OKLCH tokens, 22-module sitemap, role×device matrix, Amber OS wordmark & conflict log |
| **B2** | **Deliverables 4, 7, 8** (22-module screen catalog truth-tagged *Live Backend* / *Pilot* / *Planned*; 8+ device form factors + custom hardware placeholders; 48px touch / 6-state / offline-error specs) | Zero invented backend capabilities; full device & ergonomics coverage |
| **B3** | **Deliverables 5, 6, 12** (hi-fi specs across core shells & role-adaptive themes; visual-only click-through prototype decoupled from Deliverable 9; **Deliverable 12 Visual Review Board**) | Ready for Owner sign-off before any `R03` code begins |
| **B4** | **Deliverables 9, 10** + **Gap 3** (`cli/src/commands/system.ts` `culinary doctor ui` removing `ok: true` stubs and validating `tokens.json` + React Pilot parity without assuming React/CSS for Rust `R03`) | Zero React/Electron/browser assumptions in Deliverable 9; deterministic `culinary doctor ui` parity |

---

## Parked Post-Pilot Scope (`R05b–g` & Broader Roadmap — Gated Behind Phase 3)

The capabilities below remain explicitly **parked** until Phases 1–3.2 complete and receive individual owner/regulatory/acceptance gates (receiving design specs from Track B `docs/design/amber-os/`):

| Group / Workstream | Parked Scope | Entry Gate |
|---|---|---|
| **R05b Kitchen & Supply** | Recipes/costing/nutrition versioning, purchasing/receiving, distributor import & 3-way reconciliation, production/prep, waste & food safety | Phase 3.2 `site.rs` authority + printed/import workflow fixtures |
| **R05c Business Operations** | Scheduling/timekeeping, native payroll, CRM/loyalty, campaigns/reporting, menus/signage schedules, multi-location commissary, catering/events | Qualified payroll/payments acceptance & cross-location RLS proof |
| **R05d Industry Presets** | Food-truck/restaurant presets (`Stage 3.3`), hotels/resorts PMS integration, clinical IDDSI/therapeutic diet/tray workflows (separate clinical authority) | Verified partner API/sandbox; synthetic resident isolation & regulatory acceptance |
| **R05e Optional Intelligence** | Universal collapsible context-aware AI panel (`R05e`) behind off-by-default flags + `ai_prompt_log` audit | Core deterministic workflows work offline with AI disabled |
| **R05f Equipment & Hardware** | Commercial kit verification, Device Manager, firmware/extensions, Model 1 physical bench acceptance & Models 2–3 proposals | Physical bench fit, licensing & safety certification before sale |
| **R05g Release Qualification** | Signed cross-platform installers, accessibility/capacity/outage qualification, multi-device durability & Muse release sign-off | All prerequisite workflow slices & physical hardware acceptance |

Every active or parked slice must prove: (1) tenant isolation / RLS at changed boundaries, (2) integer-cent money + idempotency keys, (3) offline conflict/reconcile determinism, (4) CLI parity, and (5) independent Muse T3 verification before release promotion.
