# Workflow: End-to-End PR Feature Delivery (`feature-delivery`)

Canonical 6-stage lifecycle for delivering any single-feature CulinaryOS PR (`<=50k` tokens per worker turn, compliant with `AGENTS.md` Rules 5, 8, 10, 11, 12).

## Stages

1. **`research` (`researcher`, `/research`)**
   - Load `AGENTS.md`, `docs/AI_SHARED_LEDGER.md`, `.agents/skills/culinaryos-research/SKILL.md`.
   - Gather exact `path:line` evidence of existing code, RLS migrations, native Rust handlers, and tests.
   - Output compact read-only brief to `planner`.

2. **`plan` (`planner`, `/plan`)**
   - Load `.agents/skills/culinaryos-plan/SKILL.md` and `.agents/team-roster.yaml`.
   - Map work to backlog requirement (Rule 12), confirm no owner gate block, define non-overlapping `owned_paths`, CLI parity checks, exact test assertions, and rollback steps.

3. **`implement` (`rust-backend-dev` / `ui-amber-dev` / `saas-cloud-dev`, max 2 parallel writers)**
   - `orchestrator` records file claims in `docs/AI_SHARED_LEDGER.md` on a dedicated feature branch.
   - Writers edit ONLY claimed `owned_paths`, pairing every backend/UI capability with its `cli/src/commands/` verb.

4. **`verify` (`qa-verifier` + writer)**
   - Run `pnpm run typecheck`, targeted `node -r ./scripts/test-hook.cjs --import tsx ...`, `cargo test --locked --offline -p culinaryos-native`, and applicable `culinary system doctor {security,ui,agents}` commands.

5. **`rule-10-audit` (`security-auditor`, independent read-only model e.g. Muse)**
   - Inspect `git diff <base>..HEAD` in strict Rule 10 order (Isolation/RLS -> Payments -> Offline/Lock -> CLI Parity -> Tests -> Docs).
   - Remediate all `BLOCKER` and material `RISK` findings before pushing final SHA.

6. **`merge` (`orchestrator`)**
   - Confirm all GitHub CI checks pass, squash-merge PR, release claims + record final verification in `docs/AI_SHARED_LEDGER.md`, delete branch, and sync `main`.
