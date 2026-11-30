---
name: culinaryos-plan
description: Produce single-PR, token-budgeted CulinaryOS execution plans grounded in AGENTS.md rules, team roster ownership, CLI parity, and rollback safety.
---

# CulinaryOS Execution Planning Procedure (`/plan`)

Use this skill before any non-trivial implementation or refactor. Every plan converts verified `/research` facts into a deterministic, PR-sized execution sequence.

## Mandatory Plan Structure

1. **Requirement Mapping (Rule 12):** State the exact requirement/backlog item (`docs/RECONSTRUCTION_EXECUTION_PLAN.md`, `docs/OWNER_GATES_BRIEF.md`, `docs/R04_REPO_SPLIT_CONTRACT.md`, or owner directive).
2. **Gate Check:** Confirm whether work crosses an owner gate (`R03` Gate C native Rust GUI, `R04` external repo creation/push, paid fallback). Pause and ask if gated.
3. **File Ownership & Budget (Rule 11):**
   - Split work into single-feature PRs (`<=50k` tokens per worker turn).
   - Assign each stage a role from `.agents/team-roster.yaml` with non-overlapping `owned_paths`.
   - Enforce `max_parallel_workers: 2`.
4. **Exact Edits & Symbols:** Name exact file paths, functions, routes, migrations (`ALTER POLICY`/RLS included), and CLI commands (`cli/src/commands/`). Never bypass `PATCH /v1/orders/:id/send`.
5. **CLI & Test Parity (Rule 8):** Pair every UI/backend behavior change with its `culinary` CLI verb/subcommand and automated `.test.ts` or `cargo test` proof.
6. **Rollback & Re-Plan Triggers:** Define clean `git revert` / branch rollback steps plus concrete conditions that stop execution for re-planning (2 consecutive test failures, lockfile/offline dependency conflict, missing gate).

## Anti-Patterns Blocked

- Bundling multiple features into one mega-PR (Rule 5).
- Planning around frozen Node/Hono routes without checking `packages/native/src/standalone.rs` / `site.rs`.
- Modifying `pnpm-lock.yaml` in offline environments unless explicitly authorized.
- Weakening tests or asserting hardcoded stubs to satisfy CI or doctor checks.
