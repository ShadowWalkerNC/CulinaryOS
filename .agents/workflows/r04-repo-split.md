# Workflow: R04 Two-Repo Split Execution (`r04-repo-split`)

Tracks `docs/R04_REPO_SPLIT_CONTRACT.md` separation between Repo 1 (`culinaryos-local`, public desktop workstation/LAN) and Repo 2 (`culinaryos-saas`, private cloud SaaS & storefront).

## Stages

1. **`contract-check` (`researcher` + `planner`)**
   - Audit every `workspace:*` dependency across `apps/web`, `apps/marketing`, `apps/kitchenkit`, `apps/ops`, `packages/shared`, and `cli`.
   - Confirm secret segregation (zero `SUPABASE_SERVICE_ROLE_KEY`, Stripe platform secrets, or JWT signing keys inside Repo 1 public artifacts).

2. **`decouple-deps` (`saas-cloud-dev` + `rust-backend-dev`)**
   - Execute `PR-5` decoupling: `packages/shared/src/api-client.ts` same-origin local runtime support (`window.location.origin` instead of hardcoded `:3000`), `/menu` local vs cloud split, and standalone Rust `/v1/kds/stations/:station/analytics` compatibility.

3. **`saas-bridge` (`saas-cloud-dev` + `rust-backend-dev`)**
   - Implement signed HTTPS bridge contracts (`cli/src/commands/cloud.ts`, HMAC/short-lived JWT sync, online order ingest, cloud menu pull) testable offline via mocked endpoints.

4. **`clone-rehearsal` (`qa-verifier`)**
   - Dry-run `PR-6` extraction into two disposable `%TEMP%` clones (`culinaryos-local-rehearsal` and `culinaryos-saas-rehearsal`) verifying independent `pnpm run typecheck`, `pnpm build`, and `cargo check --locked --offline --workspace` with zero cross-repo path errors.

5. **`owner-cutover` (`orchestrator` + Operator Gate)**
   - Confirm target private Repo 2 repository name, GitHub org visibility (`private`), and deployment secrets with Nathaniel BEFORE pushing history (`PR-7`).
