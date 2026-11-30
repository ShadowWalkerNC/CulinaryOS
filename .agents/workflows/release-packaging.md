# Workflow: Windows Desktop Release Packaging & Smoke QA (`release-packaging`)

Repeatable release pipeline producing signed/hashed `dist-installer/CulinaryOS-vX.Y.Z-Windows-x64.zip` packages without disturbing live operator stations.

## Stages

1. **`clean-build` (`rust-backend-dev` + `ui-amber-dev`)**
   - Build all SPAs (`pnpm build`), verify `pnpm run typecheck`, build release server (`cargo build --release --locked --offline -p culinaryos-desktop`).

2. **`cargo-test-locked` (`qa-verifier`)**
   - Execute `cargo test --locked --offline -p culinaryos-native` and `node -r ./scripts/test-hook.cjs --import tsx tests/cli/doctor-security.test.ts` + `team-agents-doctor.test.ts` + `system doctor ui/security/agents`.

3. **`bundle-zip-hash` (`qa-verifier`)**
   - Run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-windows-installer.ps1 -Version X.Y.Z`.
   - Record exact artifact path, byte count, and SHA-256 checksum. Preserve historical ZIP checksums.

4. **`isolated-port-smoke` (`qa-verifier`)**
   - Extract ZIP into `%TEMP%\cos-vX.Y.Z-verify`, launch with `CULINARYOS_DATA_DIR=%TEMP%\cos-vX.Y.Z-data` on isolated port (`3135+`), verify `--help`, `--self-test`, `/ready`, live ticket timestamps, `/v1/displays/register`, all workspace tabs (`F1–F6`), collapse rail toggle, and `Ctrl+K`. Tear down daemon, preview tab, and `%TEMP%` folders immediately after.

5. **`ledger-and-release` (`orchestrator`)**
   - Document release version, SHA-256, smoke results, and any known deltas in `docs/AI_SHARED_LEDGER.md`.
