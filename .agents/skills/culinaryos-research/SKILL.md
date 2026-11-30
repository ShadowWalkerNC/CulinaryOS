---
name: culinaryos-research
description: Perform read-only architectural, RLS, API contract, and codebase research across CulinaryOS TypeScript and Rust workspaces with exact file-line evidence.
---

# CulinaryOS Research Procedure (`/research`)

Use this skill whenever investigating a bug, auditing an architectural boundary, preparing a `/plan`, or verifying legacy vs native Rust code paths.

## Core Principles

1. **Locate before reading:** Run `rg -n` or `fd` to pinpoint exact symbol definitions and call sites before calling `read_file`. Read bounded `<=150`-line slices.
2. **Distinguish live vs frozen authority:**
   - **Pilot 1 / Local Single-Station Authority:** `packages/native/src/standalone.rs`, `packages/native/src/local_store.rs`, `apps/pos`, `apps/kds`, `apps/admin`, `apps/display`.
   - **Multi-Terminal LAN & Cloud Authority:** `packages/native/src/site.rs`, PostgreSQL migrations `001–009`, Supabase `V1–V17`, `apps/web`, `apps/marketing`, `apps/kitchenkit`. `apps/server` is frozen/legacy post-pilot.
   - **Design feeder:** `docs/design/amber-os/` feeds React v1.4 layouts and deferred native GUI `R03` (gated behind Gate C).
3. **Read-only guarantee:** Never edit files, run installs, or trigger mutating HTTP calls against user runtime ports (`:3000`) during research.
4. **Windows command discipline:** Use PowerShell (`; if ($LASTEXITCODE -ne 0)`), `rg`, `git`, `pnpm`, `node --import tsx`, `cargo test --locked --offline`. Never invoke `bun` or `just` on Windows.

## Research Checklist

1. Read `AGENTS.md` + `docs/AI_SHARED_LEDGER.md` latest entry.
2. Identify whether target spans Repo 1 (`culinaryos-local`) or Repo 2 (`culinaryos-saas`) per `docs/R04_REPO_SPLIT_CONTRACT.md`.
3. Trace auth/tenant boundaries (`X-Tenant-Id`, Bearer session, RLS policies, manager PIN) and payment boundaries (integer cents, idempotency keys).
4. Return structured output: Verified Facts (`path:line`), Unknowns/Inferred items, Risks (`BLOCKER`/`RISK`/`NIT`), and Recommended Next Role (`planner`).
