# CulinaryOS reconstruction execution plan

The [master blueprint](MASTER_BLUEPRINT.md) defines the target. The [reconstruction register](RECONSTRUCTION_REGISTER.md) records evidence and handoff state. This queue defines dependencies and PR boundaries. Candidate paths describe the expected scope. Confirm the nearest project guidance and exact ownership before editing. Estimates are agent tokens per PR, excluding independent review. Split work at workflow boundaries before exceeding 50k tokens.

Codex leads and integrates each slice. Antigravity can rehearse operator flows or analyze dependencies in a separate assignment. Muse reviews requirements, evidence and acceptance independently with read-only access. Every PR names its exact baseline, data and fixture provenance, checks, release impact and rollback. Reviews proceed through isolation, payments, offline behavior, CLI parity, tests and documentation.

## R01 and R02 evidence and pilot

| PR | Dependency and candidate paths | Acceptance | Rollback | Estimate |
|---|---|---|---|---|
| R01a source recovery | Existing register, T3 history and original attachments, GitHub issues and drafts | Index each original chapter by provenance, date and decision. Mark gaps explicitly. Reconcile PRs #19/#20 and issues #14/#15/#18. | Revert index | 12–20k |
| R01b ecosystem inventory | R01a can run in parallel. CulinaryOS manifests, ShorelineOps manifests and archived ecosystem trees, `docs/MIGRATION_MATRIX.md` | Each component has a pinned source revision, implementation entry point, test evidence, data authority, license and destination. Sample real workflows and classify by observed scope. | Revert inventory | 20–35k |
| R02a Windows packaging | Existing ZIP preflight, `scripts/build-windows-installer.ps1`, `tests/installer/` | Fresh disposable Windows profile. Compare installed payload to package, check shortcuts, launch, repair and uninstall. Confirm no changes outside intended scope. | Dispose test profile or revert packaging change | 15–25k |
| R02b installed shift | R02a, `tests/e2e/`, `packages/native/`, issue #18 | Order to kitchen to cash and close. Verify manager authorization, exact cents, duplicate replay, disconnect/reconnect, process replacement and backup restore. Capture real receipt and drawer evidence on a supported kit. | Revert isolated behavior change or restore disposable snapshot | 20–40k |

## R03 Rust-native platform

| PR | Dependency and candidate paths | Acceptance | Rollback | Estimate |
|---|---|---|---|---|
| R03a GUI benchmark contract | R02 workflow definition, `apps/desktop/`, `docs/NATIVE_PLATFORM_PLAN.md` | Pin fixture, hardware, OS, scales, workload, instrumentation, budgets and device clock. Script a menu-to-tender workflow with keyboard, touch and screen reader checks. | Revert benchmark contract | 8–15k |
| R03b GUI prototypes | R03a. One throwaway Rust prototype per PR under `apps/desktop/` | Compare two or more native candidates on identical data. Measure cold-start p95, idle and peak memory, input-to-frame p95, package size, keyboard and screen-reader completion, and touch ergonomics. Run Linux first, then Windows and macOS. Record unsupported OS or architecture combinations. | Remove isolated prototype | 15–25k each |
| R03c native workstation slice | R03b reviewed selection, `apps/desktop/`, `packages/native/` | Native POS flow invokes Rust domain logic directly, preserving totals, KDS contract, retry and accessibility. Run GUI plus CLI parity on a clean package. Record necessary language exceptions. | Retain legacy launcher and revert native opt-in | 25–45k |
| R03d site enrollment and topology | R03c, `packages/native/src/`, `packages/contracts/`, `tests/server/` | Discovery, manual endpoint, pair and revoke, wrong-site rejection, offline queue/reconnect and restart. Exercise concurrency and stale-device handling on Linux x86-64 and ARM64, with Windows/macOS clients. Document redundancy criteria. | Disable discovery and retain manual enrollment path | 20–40k |

## R04 repository reconstruction and Cloud migration

| PR | Dependency and candidate paths | Acceptance | Rollback | Estimate |
|---|---|---|---|---|
| R04a provenance and deployment map | R01b, `LICENSE`, `Cargo.toml`, `pnpm-workspace.yaml`, `docs/DEPLOYMENT.md`, `docs/SAAS_ARCHITECTURE_AND_RAILWAY.md` | Identify build roots, deployed artifacts, endpoints, data stores, secrets by name only, package licenses, redistribution rights and source history. Verify ownership of the archived SaaS repository before any reuse decision. | Revert map | 12–20k |
| R04b contracts and shared Rust library | R04a, `packages/contracts/`, `packages/native/`, root Rust workspace manifest | Pin versioned wire fixtures and shared cents/idempotency types. Test current client compatibility and Rust consumer parity. Publish only after reviewed provenance and distribution decision. | Continue consuming previous contract and crate version | 18–35k |
| R04c Cloud Rust service in shadow | R04b, `apps/server/`, `packages/cloud-bridge-server/`, `apps/marketing/`, customer web and deployment manifests as comparison sources | Stage Rust auth, tenant APIs, billing and signed webhooks, then sync and remote administration as separate PRs. Compare requests and state against fixtures. Shadow checks must avoid duplicate payment, notification or customer writes. Verify browser portals and contract compatibility. | Keep existing routing and stop shadow service | 20–45k each |
| R04d repository and data rehearsal | R04c, deployment workflows, migration fixtures and recovery runbook | Rehearse two clean repository builds from pinned source, preserving history and notices. Rehearse import, checksums/counts, credential rotation, backfill and rollback on copied synthetic data. Document the source of truth during each step. | Restore rehearsal snapshot and existing routing | 20–40k |
| R04e staged cutover | R04d, independent acceptance and production authorization | Capture exact revisions, verified backup, recovery window, traffic health, payment reconciliation and stop conditions. Migrate by cohort. Verify operational parity before retiring any legacy deployment or repository. | Route back within the proven window and reconcile writes | 15–30k |

## R05 operational and release increments

Each row is an ordered group of PRs. Slice independently by named workflow and deliver a usable operator path with persistence, role enforcement, retry, CLI/API parity, audit and documented recovery before widening.

| Group | Dependency and candidate paths | Acceptance | Rollback | Estimate per PR |
|---|---|---|---|---|
| R05a restaurant service | R03c–d and R02 evidence. `packages/native/`, `apps/pos/`, `apps/kds/`, `apps/web/`, `packages/contracts/` | POS and KDS, terminal integration and refunds, online orders, reservations, then kitchen and customer displays. Confirm payment-provider records and idempotency. | Disable new workflow per location and retain prior path | 20–45k |
| R05b kitchen and supply | R05a contracts. KitchenKit, RecipeOS, native workspace and prep/cost/waste engines | Recipes, costing and nutrition, stock and purchasing, receiving, distributor and three-way reconciliation, prep planning, waste and food safety. Validate print and import fixtures against representative workflows. | Preserve existing records and route workflow to prior version | 18–40k |
| R05c business operations | R04b and R05a contracts. Native workspace, labor/loyalty engines, ops/admin and Cloud portals | Staff and timekeeping, payroll, CRM/loyalty, marketing/reporting, menu and signage schedules, multi-location, catering and events. Qualified payroll and payments acceptance before commercial release. | Disable feature and reconcile external submissions before rollback | 20–45k |
| R05d industry presets | Stable relevant R05a–c contracts. Template engine, ShorelineOps, native workspace and contracts | Restaurant and food truck presets, then hotels/resorts with PMS authority and guest scoping. Clinical pilot covers synthetic census, authorized diet change, allergy/IDDSI constraints and tray reconciliation. Preserve separate clinical authority and data. Obtain qualified acceptance before commercial healthcare use. | Disable preset or connector and keep source of record operational | 18–45k |
| R05e optional intelligence | R03c context and R05 role contracts. `packages/intelligence/`, `mcp/`, native UI and contracts | Staff-invoked assistant panel, one optional MCP interface, Muse compatibility, scoped screen context, configurable roles and authorized audit trail. Alerts and food safety work offline with AI disabled. | Disable tools and panel without losing native operations | 15–35k |
| R05f equipment and management | R03d and R02b. `packages/hardware/`, `docs/hardware/`, native workspace, packaging and tests | Verify terminals, displays, printers, drawers, scanners, probes and gateways on a commercial kit. Increment Device Manager, diagnostics, backup/restore, repair, extensions, signed administrator-approved updates and firmware scaffolding. Publish compatibility, supply chain and design evidence before custom production. | Disable adapter, restore verified backup or roll back signed build | 18–45k |
| R05g release qualification | Required prior slices accepted. `docs/acceptance/`, `docs/RELEASE_READINESS.md`, workflows and release packaging | Signed packages, fresh install and upgrade, accessible journeys, performance budgets, multi-device durability, recovery and deployment rollback across claimed platforms. Publish accurate availability and support docs. Muse reviews evidence per release. | Hold promotion, retain supported package and execute tested recovery | 15–35k |

## Dispatch and completion

### Broader roadmap carried forward

The [long-term vision](CULINARYOS_LONG_TERM_VISION.md) and [draft company and hospitality blueprint](https://github.com/ShadowWalkerNC/CulinaryOS/pull/19) record additional work beyond the first release sequence. Carry these items into R01 source reconciliation and retain their proposed status until their gates are met.

| Workstream | Scope to retain | Entry gate |
|---|---|---|
| Property operations | Room service and PMS integration, followed by guest requests, housekeeping, linen and laundry, maintenance dispatch, facilities and amenities. Evaluate native PMS and folios separately. | Verified operator demand and partner API or sandbox. Preserve partner authority for stays and folios. |
| Institutional foodservice | Senior living, hospital cafeterias, schools and universities, corporate dining, and large production kitchens. Include meal distribution and approved dietary workflows where applicable. | Validate institution-specific workflow, approved data scope, clinical authority where applicable, and regulatory readiness. |
| Open hardware portfolio | Preserve the 13 existing package families and track seven proposed additions. Keep Table Tent Models 1–3 visible. Model 1 has digital engineering artifacts and still needs fit and bench evidence. Models 2 and 3 are proposals. | Commercial-kit pilot, protocol stability, physical validation, design licensing, repair documentation and applicable certification before sale. |
| Company and community | Reconcile public website and download claims, community contribution routes, open hardware publishing, optional hosting and support, and equipment and industry package strategy. | Published claims trace to tested availability. Review license and redistribution rights before publishing artifacts. Evaluate commercial packaging before pricing commitments. |

Within R05, use the following PR boundaries. Paths, rollback and per-PR estimates inherit from the group above. Each listed check is in addition to the common acceptance criteria.

| Group | PR sequence and checks |
|---|---|
| R05a | A1 POS and KDS cash shift, with exact totals and kitchen acknowledgement. A2 terminal tender and refunds, with provider reconciliation and duplicate replay. A3 online orders, with acceptance/rejection and repeat delivery. A4 reservations, with concurrent capacity updates. A5 customer and kitchen displays, with reconnect and stale-state handling. |
| R05b | B1 recipe, cost and nutrition versioning, with reproducible calculations. B2 purchasing, inventory and receiving, with partial receipts and unit conversion. B3 distributor import and invoice reconciliation, with repeat import and price exceptions. B4 production/prep, with yield and task completion. B5 waste and food safety, with immutable audit and exception workflows. |
| R05c | C1 staff, scheduling and timekeeping, with approvals and corrections. C2 native payroll, with jurisdiction fixtures and reconciliation. C3 customer and loyalty, with reversals and scoped access. C4 campaigns and reporting, with approval and source reconciliation. C5 menus and signage schedules, with timezone and offline playback. C6 multi-location administration, with cross-location isolation and transfers. C7 catering and events, with quote-to-event and cancellation. |
| R05d | D1 restaurant and food-truck presets, with customization surviving upgrades. D2 hotel and resort integrations, with scoped guest and PMS reconciliation. D3 clinical connector and isolation proof. D4 authorized census and therapeutic diet workflows. D5 IDDSI, allergy and tray lifecycle with synthetic residents and qualified acceptance. |
| R05e | E1 role-scoped context and screen-aware panel. E2 native tools and one opt-in MCP surface with Muse interoperability. E3 authorization and audit across read/write tools, with deterministic functions operating when AI is off. |
| R05f | F1 device abstraction and protocol fixtures. F2 workstation and display clients, including kiosk and handheld. F3 printer, label, drawer and scanner adapters with physical evidence. F4 probes, sensors and gateways with stale-data and disconnect checks. F5 Device Manager, diagnostics and configuration. F6 backup, repair and recovery. F7 extension permissions and signed app updates. F8 firmware provision, signed update, recovery and manufacturing documentation. |
| R05g | G1 reproducible platform package and upgrades. G2 accessibility, capacity and outage qualification against explicit budgets. G3 operator, developer, migration and hardware documentation. G4 release rehearsal, commercial approvals and independent sign-off. |

The next active evidence work remains R01a/R01b and R02. R03a can reuse the R02 fixture design while hardware access is pending. R04a is read-only and can run in parallel once source ownership is clear. Production cutover, clinical migration, regulated commercial availability and hardware procurement require their own decisions and evidence.

Antigravity's T3 review identified conflicting scope statements in the historical checkpoint, deployment guide and migration matrix. R04a must label those statements with their baseline and distinguish current deployment topology from the two-repository target. Preserve current traffic routing during shadow tests. For each persistence change, rehearse restore and forward recovery and prove how writes made after cutover will be reconciled before routing back. For the installed pilot, include a two-hour disconnected workload and reconcile duplicate orders, tenders and drawer totals. Record physical printer and drawer results separately from the load test.

Muse independently reviewed the plan at `8ec292e`. Apply its findings as dispatch gates:

- R02b establishes the legacy package baseline. A1 reruns the same fixture on the native entry point and supplies the replacement acceptance evidence. A1 also delivers a site-scoped rollout and rollback switch before any replacement workflow is enabled.
- R04a identifies the exact Cloud source manifests and web entry points for R04c. R04d produces a timed rollback record with the maximum tested recovery window, data-loss bound, stop conditions and post-cutover write reconciliation.
- Every workflow PR proves tenant isolation at each changed boundary and names the existing or proposed CLI verb in its acceptance brief. Its smoke check must cover that verb. Use integer cents and test idempotent replay for every financial write, including payroll adjustments, loyalty reversals and catering deposits or refunds.

An assignment is complete when its scoped implementation or research artifact is committed, verified at the pinned revision, reviewed by Muse, corrected where necessary and recorded in the register. A grouped row closes only after all its workflow PRs pass their gates.
