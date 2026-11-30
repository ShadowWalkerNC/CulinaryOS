---
name: ui-design-system
description: Use when maintaining or hardening legacy React Pilot 1 (R02b) CulinaryOS SPAs (apps/pos, apps/kds, apps/admin, apps/web, apps/marketing). Deprecated for Amber OS and R03 native Rust UI — use amber-os-design-system instead.
metadata:
  category: legacy-pilot-ui
  triggers: [culinaryos-pilot, react-pos, react-kds, r02b, legacy-ui]
---

# UI Design System (Legacy React Pilot 1 Only)

> **Scope & Deprecation Notice (D8):** This skill governs **Track A Pilot 1 (`R02b`) legacy React SPAs only** (`apps/pos`, `apps/kds`, `apps/admin`, `apps/web`, `apps/marketing`). For all Amber OS design work, unified native Rust UI (`R03`), or new token specs, **do NOT use this skill** — use `amber-os-design-system` and `docs/design/amber-os/tokens.json`.

## State Check Before Acting

1. Confirm the target file lives inside the legacy React Pilot 1 surfaces (`apps/pos`, `apps/kds`, `apps/admin`, `apps/web`, `apps/marketing`, or `packages/ui`).
2. Keep `"CulinaryOS"` Pilot 1 branding stable during `R02b` (per D8) to avoid mid-pilot churn; do not introduce new `#FF6B35` / Navy Stitch divergences into `R03` design docs.

## Legacy Pilot 1 Brand & Surface Rules

- **Marketing / Docs Floor:** `mint.json` and `apps/marketing` use legacy Ember `#FF6B35` / `#FF8A5B` / `#E63946`.
- **POS / KDS / UI Package Floor:** `packages/ui/src/culinary-theme.css` and `packages/ui/src/components/Button.tsx` enforce `48px` minimum touch targets (`64px` KDS bump), `8px` gaps, `active:scale-[0.97]` press physics, fixed-bounds `isLoading`, and OKLCH tokens.
- **Dark-Mode Amber Caution:** In `packages/ui/src/culinary-theme.css`, never pair white `#FFFFFF` text on `#F59E0B` amber fills — use `#090D16` dark charcoal ink.

## Role Gates & Kitchen-Display Rules

- Owner and manager routes (reports, wages, menu edits, audit exports, cash comps) sit behind session checks plus 4-digit PIN. Never render restricted routes or financial data for cashier, cook, or expo roles.
- POS (`apps/pos`) maintains the desktop dual-pane (`lg:flex`) ticket + canvas and mobile `< 1024px` sticky bottom thumb-zone bar (`fixed bottom-0`, `min-h-[48px]`) with bottom `Sheet` drawers.
- KDS (`apps/kds`) enforces high-contrast scannability (`data-contrast="high-contrast-oled"`), `64px` bump targets, and aging color thresholds from across the kitchen.
- Never display unacknowledged offline cash, comp, or manual-drawer fallback operations as cloud-settled; surface pending/manual-drawer indicators explicitly.

## Validation Loop

1. Run `node cli/dist/index.js doctor ui` (or `pnpm run typecheck`) after modifying any legacy Pilot 1 React UI file.
2. Fix any failing touch-target, thumb-zone, dual-pane, or contrast check without weakening assertions or adding `!important` overrides.
3. Re-run `culinary doctor ui` and `pnpm run typecheck` to confirm green status.

## Limitations

- Applies strictly to React/React Router Pilot 1 SPAs (`R02b`).
- Never use this skill to design `R03` native Rust UI components, Amber OS icon-rail layouts, or `docs/design/amber-os/*`.
