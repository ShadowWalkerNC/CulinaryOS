---
name: amber-os-design-system
description: Use when designing, reviewing, or implementing Amber OS / R03 native Rust UI screens, tokens, collapsible icon-rail shells, role-adaptive themes, or design specs. Do NOT use for legacy React Pilot 1 SPAs (use ui-design-system).
metadata:
  category: design-system
  triggers: [amber-os, tokens.json, native-rust-ui, icon-rail, role-adaptive, kds-high-contrast]
---

# Amber OS Design System

Canonical framework-agnostic design contract for Amber OS (`R03` native Rust UI and Track B design deliverables). Zero React, Electron, CSS, Tailwind, or browser DOM assumptions.

## State Check Before Acting

1. Confirm target scope: if modifying Track A Pilot 1 (`R02b`) React SPAs (`apps/pos`, `apps/kds`, `apps/admin`, `apps/web`, `apps/marketing`), stop and switch to `ui-design-system`.
2. Read the machine-readable token contract at `docs/design/amber-os/tokens.json` before specifying any color, spacing, touch target, role default, or shell layout.

## Core Design Contract

### 1. Brand & Layered OKLCH Tokens
- Brand identity is **Amber OS** (`docs/design/amber-os/assets/amber-os-*.svg`). Never introduce `"CulinaryOS"`, `"Sovereign Flame & Plate"`, `#FF6B35` Ember, Navy Stitch (`#0b1c30`), or decorative `presets.ts` themes into Amber OS specs.
- Use only the 22 semantic tokens per theme (`light`, `dark`, `kds_high_contrast`) defined in `docs/design/amber-os/tokens.json`.
- **Amber Ink Rule:** On `accentPrimary` (`#F59E0B` / `#FBBF24`) or `statusWarning` fills, ALWAYS use dark charcoal `accentPrimaryText` (`#0F141F` light, `#090D16` dark, `#000000` KDS) — never white. On light canvases/surfaces, amber text/icons MUST use `accentInteractive` (`#B45309`).
- **Contrast Floors:** Light and dark text/accent/status pairs `>= 4.5:1`; non-text strong UI borders `>= 3.0:1`; all `kds_high_contrast` pairs (including `borderStrong`) `>= 7.0:1`.

### 2. Role-Adaptive & Industry Theme Resolution
- Resolve theme and density from `roleDefaults` in `docs/design/amber-os/tokens.json`:
  - `foh`: `light`, `balanced`, `icon_rail_plus_thumb_dock`, `48dp` min target
  - `boh_kds`: `kds_high_contrast`, `kitchen_glare`, `kds_grid_with_bump_bar`, `64dp` min target
  - `manager_admin` / `executive`: `dark`, `balanced`, `collapsible_icon_rail_workspace`, `48dp` min target
  - `guest_kiosk`: `light`, `spacious`, `full_bleed_bottom_checkout_bar`, `56dp` min target
- Overlay industry accent tokens from `industryThemes` per Preserved Decision #11 without breaking `contrastPairs` or forking schemas.

### 3. Unified Shell, Ergonomics & 6-State Physics
- **Desktop & Tablet (`>= 768dp`):** Collapsible left Icon Rail (`64dp` collapsed / `240dp` expanded), Workspace Tabs, `⌘K` Command Search, Notification Center, and universal collapsible right-side AI Panel (`360dp`, **collapsed by default** per `AGENTS.md` Rule 6).
- **Handheld & Mobile (`< 1024dp` touch):** Never render desktop side rails or `< 768dp` admin locks. Anchor primary service actions (`Send`, `Fire`, `View Ticket`, `Pay`, `Bump`) in a sticky Rule 13 **Bottom Thumb-Zone Action Bar** (`>= 64dp` bar height, `>= 48×48dp` targets, `>= 8dp` gap) with bottom sheets.
- **6 Mandatory Interaction States:** Every control implements `idle`, `hover`, `focus_visible` (`2dp` ring + `2dp` offset), `active` (`0.97` scale compression), `loading_fixed_bounds` (zero layout shift), and `disabled` (`0.5` opacity).
- **Truth & Offline Honesty:** Tag every capability honestly (*Pilot*, *Live Backend*, *Planned*); never display unacknowledged offline tenders or uncertain printer/drawer jobs as settled.
- **FLSA Hard Gate:** Management/supervisor exclusions from tip pools (`Owner`, `Manager`, `Supervisor`, `Executive Chef`) are hardcoded and non-configurable.

## Validation Loop

Run after any token, component, or spec change:
1. Verify token/spec parity: `node cli/dist/index.js doctor ui` (or `pnpm --dir cli dev -- doctor ui`).
2. Fix any reported contrast ratio failure (`< 4.5:1`, `< 3.0:1` UI border, or `< 7.0:1` KDS), missing interaction state, or ergonomic floor violation in `docs/design/amber-os/tokens.json`.
3. Re-run `culinary doctor ui` until all Amber OS checks pass and `R03` Rust parity reports cleanly (`NOT RUN` until native Rust UI crate exists).

## Composition & Boundaries

- Pairs with `culinaryos-team` (stage governance), `ponytail` (YAGNI minimal implementation), and `ui-a11y` (accessibility verification).
- Consult `docs/design/amber-os/01-design-system-and-components.md`, `docs/design/amber-os/02-application-sitemap.md`, `docs/design/amber-os/03-role-and-device-matrix.md`, and `docs/design/amber-os/11-branding-and-assets.md` for full specifications.
- **Failure Modes:** Do not substitute `ui-design-system` Ember `#FF6B35` values; do not invent unbuilt healthcare/hotel/kiosk backends as live; do not embed CSS/Tailwind/React APIs into native Rust UI contracts.
