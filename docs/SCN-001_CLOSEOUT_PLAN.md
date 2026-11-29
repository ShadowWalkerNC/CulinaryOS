> **Historical Context Banner (2026-11-27):** Retained for historical provenance. The SCN-001 browser cash settlement + FLSA Z-report closeout baseline was completed and checkpointed in [docs/RECONSTRUCTION_REGISTER.md](RECONSTRUCTION_REGISTER.md) (Stage 1.2). Remaining pilot hardening (`R02b`/Issue #18, Pilot 1 = Alley Katz) is governed by [docs/RECONSTRUCTION_EXECUTION_PLAN.md](RECONSTRUCTION_EXECUTION_PLAN.md); no Herdr build is pending.

# SCN-001 closeout plan

Milestone 4 resumes at cash tender. Existing Chromium evidence covers login, order creation, item addition, kitchen send and the matching KDS bump. The native store cash and drawer regression passed.

1. Codex implementation. Trace POS cash finalization through the authoritative Rust settlement path. Reuse one stable operation ID across retries. Preserve offline queue semantics and prove the exact order becomes paid and the drawer increases once by the expected integer-cent amount.
2. Codex implementation. Align the native Z-report preview and POS rendering. Authenticate the actual manager using the existing staff role policy. Seal under the store lock and return the same persisted report for the same closeout scope after reload and service restart.
3. Codex verification. Exercise wrong and cashier PIN rejection, manager seal, repeated cash and report operations, and restart recovery on disposable state. Run the full real Chromium workflow and capture video, trace and screenshots.
4. Independent review. Ask Muse to verify the changed behavior and evidence. Record unavailable review explicitly.

Use an isolated Herdr worktree. Inventory the existing uncommitted fixes and harness before branching and explicitly carry forward only required changes. Preserve the original checkout. No push, deploy or production data work. Revert only the mission-owned patch if validation fails.

Herdr owner approval is required before its build begins.
