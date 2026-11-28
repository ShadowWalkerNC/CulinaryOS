# Reconstruction task register and handoff

## R01 source recovery

Codex owns this register and the [master blueprint](MASTER_BLUEPRINT.md) as a documentation slice. Preserve the dirty `main` tree at `610e677`, the separate SCN-001 worktrees at `87103ca` and the PR #20 checkout at `3d692e9`. Existing product edits are outside this claim.

| Source | Recovered evidence | Remaining work |
|---|---|---|
| CulinaryOS, Nov 24–28 | [Shared ledger](AI_SHARED_LEDGER.md), [session assessment](SESSION_ASSESSMENT_PLAN.md), [SCN-001 closeout](SCN-001_CLOSEOUT_PLAN.md), [long-term vision](CULINARYOS_LONG_TERM_VISION.md) and [hardware index](hardware/README.md) | Recover full planning conversations and original 11 chapters. The local Nov 24 vision has 19 sections. The new blueprint has 11 sections derived from the mission. |
| [Draft PR #19](https://github.com/ShadowWalkerNC/CulinaryOS/pull/19) | Head `2a756af`, hospitality proposal and public-site changes | Reconcile product claims and review overlapping site edits before adoption |
| [Draft PR #20](https://github.com/ShadowWalkerNC/CulinaryOS/pull/20) | Head `3d692e9`, all returned check runs succeeded | Carry exact reviewed CI changes into release baseline |
| [Issue #18](https://github.com/ShadowWalkerNC/CulinaryOS/issues/18), [#15](https://github.com/ShadowWalkerNC/CulinaryOS/issues/15), [#14](https://github.com/ShadowWalkerNC/CulinaryOS/issues/14) | Installed pilot and two CulinaryOps satellite items open | Review comments and reconcile satellite work with unified optional MCP |
| ShorelineOps | Local ref `b64e788`, core and platform blueprints, legacy web/server and Rust desktop client, core and facility host manifests | Inspect commit-scoped implementation, tests, issues, installation artifacts and license provenance |
| Archived ecosystem | GitHub inventory confirmed CulinaryOS-SaaS, KitchenKit, RecipeOS, CulinaryOps, Post-Pilot, Plated, RestRevive-AI, culinaryos-kitchen-tools, Joes-Tacos and Benjamins archived | Map source revisions, licenses, migrated contracts and missing behavior. Review ForgeSatchel interfaces and any related active projects. |

## Initial component classification

Each row describes the evidence scope. Repository-level classifications and release acceptance remain open.

| Component or workflow | Classification | Evidence and remaining acceptance |
|---|---|---|
| Cash order, send, KDS bump and close in disposable browser workflow | Verified working | Antigravity’s [ledger entry](AI_SHARED_LEDGER.md) records six screenshots, trace, video and HTTP results. This is historical evidence for that working tree. |
| Native cash replay, authorization and sealed report through restart | Verified working | Codex reran the Rust regression on the dirty baseline. Muse reviewed the record. Independent execution, installed app and hardware checks remain open. |
| Installed POS, KDS, receipt, physical drawer and shift recovery | Incomplete | Issue #18 acceptance still open |
| Existing desktop and client surfaces, device enrollment and local database | Implemented but unverified | Rust and legacy entrypoints exist. Inventory install, pairing, manual fallback, concurrent devices, offline and upgrade behavior per revision. |
| Standalone printing and drawer handlers that return simulated success | Incomplete | Physical output and error propagation require acceptance |
| Hono and Rust local route implementations | Duplicated | Compare business semantics and migrate one vertical at a time |
| Cloud web, marketing, bridge, auth and billing | Implemented but unverified | Existing source and historical checks. Rust-first replacement and exact deployed behavior remain open. |
| Native Rust GUI, platform matrix and Core/Cloud library distribution | Planned | Prototype and measure before framework selection or repository moves |
| Online ordering, reservations, CRM/loyalty, marketing and reporting | Implemented but unverified | Source candidates exist. Verify complete workflows and persistence. |
| Catering and events | Planned | Templates and skills are design inputs. A complete operational implementation has yet to be identified. |
| Recipes/costing/nutrition, inventory/purchasing/receiving, prep, waste and food safety | Implemented but unverified | Candidate engines and client surfaces in Core and ShorelineOps. Verify authoritative writes and complete operator workflows. |
| Distributor integration and invoice matching | Implemented but unverified | ShorelineOps candidate workflows. Verify actual import, receiving, reconciliation and retry. |
| Menus, signage and scheduling | Implemented but unverified | Display clients and contracts exist. Verify scheduling, publish, offline recovery and display playback. |
| Staff management, scheduling, timekeeping and multi-location | Implemented but unverified | Existing labor and commissary surfaces. Verify full workflows and authorization. |
| Native payroll | Planned | Implement and validate before commercial release |
| Healthcare census, diet/allergy, IDDSI and trays | Implemented but unverified | ShorelineOps source candidates. Verify clinical workflow and isolation independently using synthetic residents. |
| Hotel and resort operations | Planned | PR #19 includes property, PMS and workflow design inputs |
| Chef’s Intelligence | Incomplete | Skills and MCP components exist. Prove one optional staff-invoked, scoped and auditable native integration. |
| Firmware, Model 1 and broader hardware portfolio | Incomplete | Digital drawings and host decoder evidence. Embedded and physical verification remain open. |
| Device Manager, diagnostics, backup, maintenance, recovery, extensions and admin-approved updates | Incomplete | Inventory implemented management paths and exercise signed updates, repair and restore |
| T3 read access and direct Muse document review | Verified working | Approved T3 access returned local threads. Approved Muse provider access returned an independent document review. Native T3-to-Muse dispatch and independent test execution remain open. |
| Prior mandate to keep SaaS and Core in one repository | Obsolete | Latest owner direction specifies two primary repositories. Existing deployable layout remains the migration baseline. |

## Continuation

### Active orchestration checkpoint

This Codex chat coordinates the mission. Use T3 Code and local CLIs for dispatch, review and recovery. Codex is the writer and integrator. Antigravity and Muse have read-only ownership for the assignments below. At a pause, record the exact revision, thread IDs, provider acknowledgement, results, changed paths and the next action here and in the shared ledger. Resume existing threads before dispatching duplicate work.

| Assignment | Owner and T3 thread | Baseline and next action |
|---|---|---|
| R01a original planning provenance | Muse `mcp:43bf61b9-a440-4715-a1f3-4177da87c001` | Audit completed and acknowledged at `2c5c61d`. Muse confirmed the 19-section vision and the hardware brief references are distinct from the 11-section synthesis. Codex verified that the locally available PR #19 blueprint is a separate four-section document. Continue recovery through original attachments and planning threads. |
| R02a Windows installation evidence | Antigravity `mcp:f1bb117c-3963-4df7-844a-88b2381400c5` | Dispatched at the same baseline. Poll the existing thread and collect the isolated installer design. Run its first safe verification slice after checking ownership. |
| R04a deployment provenance | Codex | Local manifest inventory started. Compare provider build roots, active revisions, data authority and licensing before proposing a repository move. |

R04a source inventory at `2c5c61d`: `apps/server/Dockerfile` starts the Node server, while `apps/server/Dockerfile.rust` starts the distinct Rust server. `Dockerfile.cloud-bridge` runs the Node bridge. Marketing and Admin use separate Node runners. The storefront has an nginx image. The runbook describes Railway and references a shared root `railway.toml`, but the tracked tree contains only `apps/pos/railway.toml`. Verify provider-side build and start settings before mapping any deployed service to a source revision. Cloud PostgreSQL migrations 001–009 are under `packages/db/migrations/`. The root software license is MIT. Artifact-level provenance and redistribution rights still require review.

The [execution plan](RECONSTRUCTION_EXECUTION_PLAN.md) expands R01–R05 into owned PR slices with dependencies, candidate paths, estimates, rollback and acceptance. Codex integrated the read-only Antigravity migration analysis and independent Muse review delivered through T3 threads `mcp:6c0dbfb5-58ed-4a36-b0e3-6ae280f0fe19` and `mcp:72766efd-b131-4654-9471-79d2bc1889c7`. Provider token use and spend were unavailable. Continue with R01 source recovery, R02 pilot evidence and R04a provenance and deployment mapping as ownership allows.

Fresh baseline check on Windows against `610e677` and the preserved working changes: `cargo test --locked --offline -p culinaryos-native` passed 12/12. This includes native enrollment, cash replay and shift close, and simulated SaaS bridge coverage. The run did not exercise an installed client, physical equipment or production systems.

Muse acknowledged the two documents and cross-checked repository evidence. Review findings narrowed suite and browser claims to their observed environments, identified catering as planned, and prompted clearer release sequencing and clinical boundaries. PR #20 CI applies to its exact draft head. Main and deployed health require independent checks. T3's imported November 24 thread recovered the hardware marketing handoff, while the original full chapter set remains open.

| Assignment | Dependency and exit evidence |
|---|---|
| R01 complete source recovery | Original chapter sources, issue/PR decisions, full commit-scoped component and license inventory, Muse evidence review |
| R02 installed pilot acceptance | Issue #18 rehearsal on a pinned clean build with physical receipt and drawer, durable shift replay, negative authorization, offline/reconnect and backup/restore. Use synthetic data and preserve existing work. |
| R03 native GUI comparison | Same workflow, platform, workload and accessibility checks across prototypes. Record measurements and reviewer sign-off before selection. |
| R04 repository migration rehearsal | License and dependency mapping, deployment and data parity, independently tested rollback |
| R05 module and release increments | Implement and verify each blueprint workflow, ending with platform, compliance, installer, migration and production release acceptance |

The next evidence dependency is identifying the original planning threads and closing the installed pilot gap. No cutover, legacy retirement or clinical data migration is authorized by this checkpoint.

### R02 Windows package preflight

The existing v1.3.1 Windows x64 ZIP matched the SHA-256 recorded in the historical completion checkpoint. The extracted executable returned `CULINARYOS_DESKTOP_READY` and exit 0 from its packaged self-test. A separate headless launch from a fresh extraction used disposable profile directories and a loopback port. POS, KDS and Admin each returned HTTP 200, and their initial JavaScript assets returned HTTP 200 with a JavaScript content type. The process initialized a disposable embedded database and was stopped after the checks.

The package installer writes Desktop and Start Menu shortcuts through Windows shell folders. The preflight used extraction to preserve the current profile. Clean-profile installation, interactive browser transactions, offline/restart and restore, receipt, drawer and independent Muse execution remain open.
