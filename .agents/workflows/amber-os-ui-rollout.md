# Workflow: Amber OS React v1.4 Layout & Ergonomics Rollout (`amber-os-ui-rollout`)

Upgrades React workstation SPAs (`apps/pos`, `apps/admin`, `apps/kds`, `apps/display`) toward `docs/design/amber-os/` layouts while keeping native Rust GUI (`R03`) gated behind Owner Gate C.

## Stages

1. **`token-parity` (`researcher` + `ui-amber-dev`)**
   - Cross-check `docs/design/amber-os/tokens.json` (Obsidian Canvas `#090D16`, Steel `#121824`, Amber `#F59E0B` with `#090D16` ink, KDS `#000000`/`#0B0E14`, WCAG `>=4.5:1`) and `packages/ui/src/culinary-theme.css`.

2. **`shell-layout` (`ui-amber-dev` + `rust-backend-dev`)**
   - Harden collapsible left icon rail, `Ctrl+K` command switcher, same-origin `postMessage` switching, and responsive `<768px` viewport drawer sheets with zero horizontal overflow.

3. **`surface-upgrade` (`ui-amber-dev`)**
   - Single-feature PRs: POS split dual-pane / bottom thumb-zone bar -> Admin G1-G4 navigation/table ergonomics (without lowering RBAC) -> KDS `<8m / 8-14m / >=15m` aging tiers & keyboard/HID bump hotkeys.

4. **`doctor-ui-and-browser` (`qa-verifier`)**
   - Run `node --import tsx cli/src/index.ts system doctor ui`, `tests/e2e/ui-ergonomics.test.ts`, plus live preview screenshots across desktop (`1280x800`) and mobile (`390x844`) viewports.

5. **`rule-10-audit` (`security-auditor`)**
   - Confirm zero regression to Pilot 1 cash/Z-report workflows, `isSeatPreview` / `manual-drawer-fallback`, fail-closed auth gates, and `PATCH /v1/orders/:id/send`.
