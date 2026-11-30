# R04 per-repo templates (PR-5)

Drop-in workspace roots consumed by the PR-6 split rehearsal
(`scripts/r04-split-rehearsal.ps1`) and the PR-7 physical cutover.
See `docs/R04_REPO_SPLIT_CONTRACT.md` for the binding partition.

## Partition

| Repo 1 `culinaryos-local` (public) | Repo 2 `culinaryos-saas` (private) |
|---|---|
| `apps/desktop`, `apps/pos`, `apps/kds`, `apps/admin`, `apps/display`, `apps/kitchenkit`, `apps/ops` | `apps/web`, `apps/marketing`, `apps/recipeos`, `apps/customer-web` (stub) |
| `packages/native`, `packages/hardware`, `packages/ui`, `packages/shared`, `packages/config`, `packages/auth`, `packages/display`, all calculation engines, `packages/agent-center`, `packages/db` | `supabase/`, `packages/cloud-bridge-server`, `services/marketing-python/` |
| `cli`, `mcp` (local servers), `mobile`, `tests/cli` | `apps/web/vendor/` (travels with the app); `mcp` post-pilot/marketing servers |

## Rules (enforced at rehearsal)

- Repo 1 builds with zero SaaS secrets and zero `workspace:*` into Repo 2 paths.
- Repo 2 builds with zero Rust toolchain and zero `../` imports into Repo 1.
- `apps/web` carries `vendor/` snapshots; post-split it may swap them for
  registry versions without touching Repo 1.
- The installer (`scripts/build-windows-installer.ps1`) bundles Repo 1 apps
  only; the SaaS console deploys from Repo 2.
