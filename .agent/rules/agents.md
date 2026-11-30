# CulinaryOS — Antigravity Rules Mirror & Agent Orchestration Index

> **Canonical Rules Authority:** [AGENTS.md](../../AGENTS.md) — always authoritative. This `.agent/rules/agents.md` mirror is synchronized for Antigravity workspace auto-loading.
> **Shared AI Coordination:** Read [docs/AI_SHARED_LEDGER.md](../../docs/AI_SHARED_LEDGER.md) and [.agents/team-roster.yaml](../../.agents/team-roster.yaml) before work, claim non-overlapping `owned_paths`, and record verification and handoffs.
> **Team Specs, Skills & Workflows:** [.agents/agents/](../../.agents/agents/) · [.agents/skills/](../../.agents/skills/) · [.agents/workflows/](../../.agents/workflows/)
> **Operator:** Nathaniel (`ShadowWalkerNC`) — CEO, developer, marketer, security lead

---

## Active Architecture & Pilot Authority

- **Monorepo:** pnpm workspaces + Turborepo, TypeScript + Rust Cargo workspace (`packages/native`, `packages/hardware/daemon`, `apps/desktop/src-tauri`).
- **Pilot 1 & Native Rust Authority:** Pilot 1 (**Alley Katz**, `R02b`/Issue #18) runs single-station (`127.0.0.1:3000`) whole-check cash + Z-report on `"CulinaryOS"` React UI + Rust `packages/native/src/standalone.rs` (embedded SQLite DB). Post-pilot multi-terminal LAN & Cloud authority is Rust `packages/native/src/site.rs` + PostgreSQL migrations `001–009` (`packages/db/migrations/`). Node/Hono `apps/server` is frozen post-pilot.
- **R04 Two-Repo Split:** Governed by [docs/R04_REPO_SPLIT_CONTRACT.md](../../docs/R04_REPO_SPLIT_CONTRACT.md) — Repo 1 (`culinaryos-local`, public desktop client & server) vs Repo 2 (`culinaryos-saas`, private cloud website & SaaS server).
- **Amber OS Design Track:** [docs/design/amber-os/](../../docs/design/amber-os/) guides React v1.4 layouts and deferred `R03` native Rust GUI (gated behind Owner Gate C in [docs/OWNER_GATES_BRIEF.md](../../docs/OWNER_GATES_BRIEF.md)).

## Multi-Agent Team Orchestration (`.agents/team-roster.yaml`)

- **Roles (8):** `orchestrator` (`/teamwork`), `researcher` (`/research`, read-only), `planner` (`/plan`, read-only), `rust-backend-dev` (`/boost`), `ui-amber-dev` (`/ui`), `saas-cloud-dev` (`/cloud`), `qa-verifier` (`/goal`), `security-auditor` (`/audit`, read-only Rule 10 gate).
- **Concurrency & Budget Gates:** `max_parallel_workers: 2`, `max_delegation_depth: 2`, `max_retries: 2`, `alert_pct: 60`, `throttle_pct: 80`, `reserve_reporting_pct: 10`, `hard_stop_pct: 100`.
- **Verification CLI:** `node --import tsx cli/src/index.ts team roster|validate|status|budget|checkpoint` and `node --import tsx cli/src/index.ts system doctor agents|ui|security`.

## Binding Security, Financial & UI Invariants (Summary — full 15 rules in `AGENTS.md`)

1. **RLS on every tenant-scoped table** (`BLOCKER` otherwise).
2. **`service_role` key never leaves the server** (client apps use anon key + RLS + tenant-claimed JWT only).
3. **Money in integer cents**, Stripe webhook signature verification, and idempotency keys on every payment write.
4. **Zero PAN/CVV persistence or logging** (Stripe Terminal SAQ-A only).
5. **One feature per PR** with Conventional Commits (`feat(scope): ...`).
6. **AI accessories behind off-by-default flags**, logged to `ai_prompt_log`.
7. **Offline-first & idempotent reconciliation** testable headless.
8. **CLI parity** in `cli/src/commands/`.
9. **Hardcoded FLSA tip pool exclusion** for `Owner | Manager | Supervisor`.
10. **Rule 10 Audit Order:** (1) tenant isolation/RLS -> (2) payment integrity -> (3) offline/lock safety -> (4) CLI parity -> (5) tests (never weaken) -> (6) docs drift (`BLOCKER` / `RISK` / `NIT`).
11. **Stage planning** with files touched, token budget (`<=50k`/PR slice), and rollback (`AGENTS.md` Rule 11 & 12).
12. **Jakob's Law & Industrial UI/UX (Rule 13):** `48x48px` minimum touch targets (`>=8px` gap), 6-State Button Engine, OKLCH `>=4.5:1` contrast, bottom thumb-zone actions, `culinary system doctor ui`.
13. **Windows Tooling Caveats:** `bun` and `just` are not on Windows `PATH`; use `pnpm`, `node --import tsx`, `node ./scripts/run-all-tests.cjs`, and `cargo test --locked --offline -p culinaryos-native`.

<!-- DEVKIT_MANAGED_START -->
## Devkit Active Capabilities (dev-master)
- **Deterministic Tools:** rg, fd, git, just, opencode, armada, cursor, gitleaks, cargo
- **Active Skills (Token Capped):** accidental-data-loss-prevention, culinaryos-team, culinaryos-plan, culinaryos-research, amber-os-design-system, mcp-dispatch
- **MCP Facades:** memory, sequential-thinking
- **Token Budget:** Instructions <= 6000 tokens | MCP Schemas <= 2000 tokens
- **Enforcement:** Non-negotiable path containment & command allowlist active via `.devkit/policy.yaml`
<!-- DEVKIT_MANAGED_END -->
