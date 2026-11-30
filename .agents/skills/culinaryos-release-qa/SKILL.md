---
name: culinaryos-release-qa
description: Package Windows x64 release builds, run full TypeScript/Rust/CLI suites, and live-verify extracted binaries on isolated ports before delivery.
---

# CulinaryOS Release Packaging & Empirical QA (`/goal`)

Use this skill to certify release candidates (`dist-installer/CulinaryOS-vX.Y.Z-Windows-x64.zip`) and multi-surface upgrades.

## Packaging & Smoke Protocol

1. **Pre-Build Gate:** Ensure `git status` clean, `pnpm run typecheck` passes, `pnpm build` succeeds, `cargo test --locked --offline -p culinaryos-native` passes, and `node --import tsx cli/src/index.ts system doctor security/ui/agents` all pass.
2. **Package Installer:** Run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows-installer.ps1 -Version X.Y.Z` (never delete prior released SHA-256 history unless pruned by owner). Record exact byte size and SHA-256 hash.
3. **Isolated Runtime Verification:**
   - Never stop or mutate the operator's running `:3000` binary.
   - Extract the ZIP to `%TEMP%\cos-verify-*`, set `CULINARYOS_DATA_DIR=%TEMP%\cos-verify-data`, `CULINARYOS_APPS_DIR=<extracted>\apps`, run `--help`, `--self-test`, and start headless on an unused port (e.g. `3135`).
4. **Browser & API Probe:**
   - Complete setup (`/v1/setup/complete`), verify `GET /ready` version matches tag, test `POST /v1/orders` -> `PATCH /v1/orders/:id/send` -> `GET /v1/kds/tickets` ISO-8601 UTC timestamps, and verify `/v1/displays/register`.
   - Load every rail surface (`F1` POS, `F2` KDS, `F3` Admin, `F4` KitchenKit, `F5` Storefront, `F6` Wallboard), toggle rail collapse, open `Ctrl+K` quick-switch, and verify `48px` touch targets + zero unintended console errors.
5. **Mandatory Cleanup:** Close temporary preview tabs, kill the isolated background server process, and remove `%TEMP%\cos-verify-*` directories before finishing.
