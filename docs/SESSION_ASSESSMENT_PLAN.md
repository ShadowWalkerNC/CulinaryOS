> **Superseded Session Brief Banner (2026-11-27):** This Nov 27 Herdr/Cheezies session assessment brief is retained as historical record and is superseded for active execution by [docs/RECONSTRUCTION_EXECUTION_PLAN.md](RECONSTRUCTION_EXECUTION_PLAN.md) (Pilot 1 = Alley Katz `R02b`/Issue #18 on Rust `standalone.rs` + React UI; Cheezies Gourmet secondary at Stage 3.3; `R04` cancelled; `R03` deferred behind telemetry/Stage 3.3 gate with Track B Amber OS design feeder).

# CulinaryOS session assessment and game plan

2026-11-27. The decision for this session is whether to authorize the existing SCN-001 closeout mission and what work can advance alongside it. Success means an evidence-backed plan for one installed pilot station and a clear boundary for what can be claimed publicly.

## Team for this session

Use the [CulinaryOS team skill](../.agents/skills/culinaryos-team/SKILL.md) for briefs, budget checkpoints, and failure handoffs. Codex leads, Antigravity handles operator workflow, and Muse reviews independently. Pi is outside the current roster.

| Role | Owner | Assessment deliverable | Ownership if build is authorized |
|---|---|---|---|
| Session lead | Codex | Reconcile baselines, close ownership gaps, and give the operator a go/hold decision | Shared ledger, sequencing, and final acceptance |
| Pilot workflow and QA | Codex specialist | Map installed POS → KDS → receipt → close and identify the first missing assertion | Herdr's designated tester owns the browser harness and artifacts |
| Release assurance | Codex specialist | Review tenant isolation, payments, offline recovery, CLI parity, tests, and docs in that order | Independent verdict on the exact revision and evidence |
| Hardware and open source | Codex specialist | Identify what can be reproduced digitally, what needs a bench, and what is ready to publish | Hardware bench checklist and Model 1 fit evidence |
| Operator and release owner | Nate | Decide whether to start the Herdr build and confirm the rehearsal site and available equipment | Physical acceptance and release approval |

The three session specialists assess in parallel with no product edits. Herdr Mission 5 has an existing implementation and test split. Its implementation worker owns POS/native settlement and closeout if approved. Its tester owns the harness. The reviewer stays independent. Antigravity can review operator workflow and Muse can independently review the resulting diff and evidence when available, as recorded in [pilot issue #18](https://github.com/ShadowWalkerNC/CulinaryOS/issues/18). Record any unavailable review as open.

## Work order for today

1. **Pin the evidence.** Record the exact installed artifact and source SHA, state directory, test station, and payment mode. At assessment start, `main` was at `610e677` with unrelated edits, while the dedicated SCN-001 worktree and the two Herdr worker branches were at `87103ca`. Use the Herdr worktrees for the proposed closeout. Existing cash/store tests and browser evidence through KDS bump are the baseline. See [SCN-001 closeout](SCN-001_CLOSEOUT_PLAN.md) and the [shared ledger](AI_SHARED_LEDGER.md).
2. **Decide the pilot build.** Herdr Mission 5 has a pending owner approval for the isolated closeout. Run one implementation lane for authoritative cash settlement and manager close. In parallel, the designated QA lane can prepare fixture, capture, and restart assertions. Before calling the scenario passed, verify exact integer cents and one drawer delta under retry, unauthorized close rejection, and one sealed Z-report with stable ID, manager, and totals across reload and restart. Collect a trace, screenshots, and video from disposable state. Rollback consists of dropping only the mission-owned patch in its isolated worktree.
3. **Rehearse the installed station.** Once the browser gate passes, exercise the packaged build with physical receipt and reprint, offline/reconnect, and backup/restore. Record device models, versions, timings, friction, and any physical action that was simulated or unavailable. Keep Square authoritative if rehearsing at Cheezies. A performed, evidenced rehearsal is the pilot exit gate. A documented Floreant comparison can follow or run independently if the equipment is available.
4. **Advance Model 1 in parallel.** Begin with the R0 shell/base fit coupon and actual component measurements to inform R1. Record part IDs, print profile, measured deviations, photos, insertion and removal, cable clearance, and cleaning access. Retention, stability, and USB bench behavior need their own checks as the prototype develops. Publish a reproducible hardware release after the design license, editable sources, BOM, assembly instructions, and acceptance evidence are settled. Treat Models 2 and 3 as design proposals. See the [hardware portfolio](hardware/README.md).
5. **Close with a go/hold.** Release assurance records what passed, the exact build and environment, the highest remaining blocker, and the owner of the next action. The [CI run](https://github.com/ShadowWalkerNC/CulinaryOS/actions/runs/45102664874) and [Vercel workflow](https://github.com/ShadowWalkerNC/CulinaryOS/actions/runs/45102664802) failed at `610e677`. Capture installed verification, disposable-database RLS proof, and live peripheral proof under their actual test conditions. Current source-level checks cover a narrower scope. T3 is the place to run and record session assessments and report-only automation once its clean baseline is established. Herdr remains the owner-approved delivery path for SCN-001.

The company focus for this session is the restaurant and food-truck pilot, with Model 1 as the first original reference device. The [long-term vision](CULINARYOS_LONG_TERM_VISION.md) retains the broader industry roadmap. Public feature status should use observed deployment and workflow evidence for each surface.

## Implementation slices for approval

| Slice | Files and evidence | Estimated agent tokens | Rollback |
|---|---|---:|---|
| Restore required CI in parallel | `pnpm-lock.yaml` only. The required jobs stopped on a missing `packages/agent-center` importer. Reuse the existing local fix on a clean base, verify frozen install and rerun required CI. | 3–6k | Revert the lockfile-only patch |
| SCN-001 cash and closeout | POS payment/report views, native cash/report paths as needed, and `tests/e2e/scn-001-browser.cjs`. Reuse the existing native cash endpoint and operation ID support. | 15–25k | Drop mission-owned worktree patches |
| Hardware bench evidence | Model 1 fit notes and photos under `docs/hardware/model-1/`. Record the fitted revision and mark missing parts explicitly. | 3–6k | Keep R0 CAD and remove only the bench-note patch if superseded |
