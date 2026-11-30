---
name: culinaryos-dev-rust
description: Implement and test native Rust standalone, LAN site, SQLite, hardware daemon, and desktop launcher features under CulinaryOS security and money invariants.
---

# CulinaryOS Native Rust Engineering

Use this skill when modifying `packages/native/**`, `packages/hardware/**`, `apps/desktop/**`, or `packages/db/migrations/001–009`.

## Binding Invariants

1. **Lock Discipline:** `LocalStore` mutexes guard in-memory/SQLite state — NEVER run `scrypt` PIN hashing, password KDFs, or blocking network I/O while holding a mutex lock. Snapshot credentials under a short scoped lock, execute `tokio::task::spawn_blocking`, then re-lock only for final state transition.
2. **Money & Tips:** All amounts, tax, discounts, and cash drawer variances MUST stay integer cents (`i64`). FLSA tip pool exclusion of `Owner | Manager | Supervisor` (`is_management_or_supervisor`) is hardcoded and non-configurable.
3. **Fail-Closed Auth & Route Order:** Protect write/admin/settlement endpoints with `require_payment_staff` / `authenticate_bearer_session` + manager PIN where required. Register static subpaths (e.g., `/v1/displays/register`, `/v1/displays/heartbeat`) BEFORE wildcard `{id}` routes in Axum routers.
4. **Bounded Collections:** Cap transient registries (tickets timestamps `<=4096`, unpaired displays `<=256`) and untrusted metadata string lengths (`hardwareModel <= 128`).
5. **Pure `std` ISO-8601 Timestamps:** Keep `unix_secs_to_iso8601` / `utc_now_iso8601` dependency-free unless `chrono` is already locked in `Cargo.lock`.

## Verification Commands (Windows)

```powershell
cargo test --locked --offline -p culinaryos-native
cargo check --locked --offline --workspace
```

Never drop `--locked --offline` silently; escalate if a crate is missing from Cargo's offline cache.
