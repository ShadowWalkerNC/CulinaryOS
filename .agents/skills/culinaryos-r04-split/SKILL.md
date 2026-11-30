---
name: culinaryos-r04-split
description: Execute R04 two-repository separation (Repo 1 culinaryos-local Desktop/LAN vs Repo 2 culinaryos-saas Cloud/Marketing) without breaking contracts or leaking secrets.
---

# CulinaryOS R04 Two-Repo Split Execution

Use this skill for work on `apps/web`, `apps/marketing`, `packages/shared`, `cli/src/commands/cloud.ts`, or `docs/R04_REPO_SPLIT_CONTRACT.md` separation PRs (`PR-5`..`PR-7`).

## Partition Authority

- **Repo 1 (`culinaryos-local`, public OS/workstation):** `packages/native`, `packages/hardware`, `apps/desktop`, `apps/pos`, `apps/kds`, `apps/admin`, `apps/display`, `packages/ui`, local/shared types (`packages/shared`), `cli`, `packages/agent-center`, `tests/cli`.
- **Repo 2 (`culinaryos-saas`, private cloud SaaS & storefront):** `apps/web`, `apps/marketing`, `apps/kitchenkit`, `apps/ops`, cloud migrations `V1–V17` + `001–009`, hosted control-plane SaaS server/functions.
- **Standalone EXE Scope Check:** `culinaryos-desktop.exe` binds `127.0.0.1:3000` with embedded SQLite. Client SPAs served inside it must resolve same-origin (`window.location.origin`) on localhost/LAN instead of hardcoding `:3000`.

## Hard Security & Coupling Rules

1. **Zero `workspace:*` across repos:** `apps/web` and SaaS packages must declare semantic versioned or clean contract dependencies before extraction.
2. **Secret containment:** Repo 1 public bundles NEVER contain `SUPABASE_SERVICE_ROLE_KEY`, Stripe Connect platform secrets, internal webhook secrets, or cloud admin keys.
3. **Signed Bridge Contract:** Any local-to-cloud sync (`cli/src/commands/cloud.ts`, SaaS telemetry, online order webhook ingest) uses explicitly versioned HTTPS schemas + HMAC signatures / short-lived JWTs.
4. **Owner Confirmation Gate:** Never push to remote Repo 2 or rewrite shared history outside a dry-run `/temp` rehearsal without explicit operator sign-off on repository name and visibility (`private`).
