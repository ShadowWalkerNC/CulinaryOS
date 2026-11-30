---
name: culinaryos-team
description: Run CulinaryOS engineering work with bounded roles, budgeted delegation, verified handoffs, and recovery from agent failure.
---

# CulinaryOS Engineering Team & Orchestration Protocol

Load `AGENTS.md`, `docs/AI_SHARED_LEDGER.md`, and `.agents/team-roster.yaml` before launching or assigning multi-agent work. Use `node --import tsx cli/src/index.ts team roster`, `team validate`, `team status`, and `system doctor agents` as live truth checks.

## Canonical Roster (`.agents/team-roster.yaml`)

| Role ID | Mode | Slash | Primary / Fallback | Owned Surface |
|---|---|---|---|---|
| `orchestrator` | `write` | `/teamwork` | `claude` / `codex` | `docs/AI_SHARED_LEDGER.md`, `.agents/{team-roster.yaml,agents/**,workflows/**}` |
| `researcher` | `read-only` | `/research` | `claude` / `gemini` | Read-only codebase, SQL, security & architecture briefs |
| `planner` | `read-only` | `/plan` | `claude` / `codex` | PR-sized implementation plans, rollback & gate checks |
| `rust-backend-dev` | `write` | `/boost` | `codex` / `claude` | `packages/native/**`, `packages/hardware/**`, `apps/desktop/**`, `packages/db/**` |
| `ui-amber-dev` | `write` | `/ui` | `gemini` / `claude` | `apps/pos/**`, `apps/kds/**`, `apps/admin/**`, `apps/display/**`, `packages/ui/**` |
| `saas-cloud-dev` | `write` | `/cloud` | `codex` / `claude` | `apps/web/**`, `apps/marketing/**`, `apps/server/**`, `apps/kitchenkit/**`, `apps/ops/**`, `packages/shared/**`, `cli/**` |
| `qa-verifier` | `write` | `/goal` | `codex` / `muse` | `tests/**`, `dist-installer/**` |
| `security-auditor` | `read-only` | `/audit` | `muse` / `claude` | Independent Rule 10 security & regression review (`BLOCKER`/`RISK`/`NIT`) |

Each role spec lives in `.agents/agents/<role>.md`. Workflow playbooks live in `.agents/workflows/{feature-delivery,r04-repo-split,amber-os-ui-rollout,release-packaging}.md`.

## Dispatch, Ownership & Budget Gates

1. **Validate First:** Run `culinary team validate` and check `docs/AI_SHARED_LEDGER.md` so no two active writers claim overlapping paths.
2. **Bounded Concurrency:** Launch at most `max_parallel_workers: 2` independent writers; keep `max_delegation_depth: 2` and `max_retries: 2`. Estimate `<=50k` tokens per worker PR slice (AGENTS Rule 11).
3. **Budget Gates (`packages/agent-center`):**
   - `60%` (`alert_pct`): log warning in mission ledger (`culinary team budget`).
   - `80%` (`throttle_pct`): pause optional research/delegation; essential delivery only.
   - `90%` (`10%` `reserve_reporting_pct`): reserve remainder strictly for Rule 10 review, recovery checkpoints, and reporting.
   - `100%` (`hard_stop_pct`): stop all automated spend; require explicit operator authorization.
4. **Structured Handoff Contract:** Every completed or failed worker turn must return `task_id`, `role`, `status`, `branch`, `base_commit`, `files_owned`, `files_changed`, `commands_run`, `verification_results`, `open_risks`, and `next_owner`.
5. **Failure Recovery:** On transient failure, persist a checkpoint (`culinary team checkpoint` / `packages/agent-center`) and retry once on the same provider. On quota exhaustion or repeat failure, hand the checkpoint cleanly to the role's `fallback_provider` without dropping independent Rule 10 review.

## Acceptance & Merge Gate

Never merge a PR without:
- Passing `pnpm run typecheck`, relevant workspace/Cargo tests (`--locked --offline`), and CLI doctor checks (`system doctor security`, `system doctor ui`, `system doctor agents`).
- Independent Rule 10 review from `security-auditor` (`BLOCKER: 0`).
- Recorded ownership release and SHA verification in `docs/AI_SHARED_LEDGER.md`.
