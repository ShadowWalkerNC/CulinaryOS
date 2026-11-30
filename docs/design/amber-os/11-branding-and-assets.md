# Amber OS — Branding, Asset Package & Deprecation Matrix (Deliverable 11)

> **Status:** Track B Stage B1 Canonical Brand Specification (`D8` & `D11`)
> **Brand Mode:** Dark Product / Operator (`brandkit` standard)
> **Tagline:** *"Every station under control."*
> **Pilot 1 Boundary (D8):** Existing Track A Pilot 1 (`R02b`, Alley Katz) React SPAs retain `"CulinaryOS"` untouched to prevent dirty-tree churn; `"Amber OS"` governs all Track B / `R03` native Rust UI deliverables and forward brand surfaces.

---

## 1. Brand Narrative & Visual Concept

**Amber OS** transforms fragmented kitchen, dining-room, hotel, and dietary tools into one calm, high-speed operational instrument. Following the `brandkit` Dark Product / Operator methodology, the mark fuses two concepts:
1. **Construction Geometry (Chamfered Console Frame):** An octagonal chamfered frame in Deep Charcoal (`#090D16` -> `#121824`) stroked with Warm Amber (`#F59E0B` -> `#FBBF24`), evoking a ruggedized touchscreen bezel and modular hospitality tile.
2. **Monogram + Meaning (`A` Beacon & Pass-Through Shelf):** A precision geometric `"A"` apex bridged by a crisp Frost White (`#F8FAFC`) pass-through bar and crowned by a live **Service Emerald (`#10B981`)** operational status node — communicating active readiness at a glance without clipart flames, mascots, or decorative noise.

---

## 2. Canonical Asset Inventory (`docs/design/amber-os/assets/`)

All 4 vector assets are clean, resolution-independent XML SVGs (`viewBox`, semantic `<g id="...">` groups, reusable `<defs><style>`, `role="img"`, `<title>`, `<desc>`), containing **zero** `"CulinaryOS"` strings:

| File | `viewBox` | Intended Context | Palette / Ink Treatment |
|---|---|---|---|
| `assets/amber-os-icon.svg` | `0 0 128 128` | Desktop launcher icon, collapsed `64dp` rail emblem, favicon, splash badge | Charcoal frame (`#090D16`/`#121824`), Amber gradient (`#FBBF24`->`#F59E0B`), Frost pass-bar (`#F8FAFC`), Emerald node (`#10B981`) |
| `assets/amber-os-horizontal.svg` | `0 0 480 120` | App header lockup, installer banner, documentation masthead | Self-contained `#090D16` rounded console card (`rx="16"`), `"Amber"` (`#F8FAFC`) + `"OS"` (`#F59E0B`), `"EVERY STATION UNDER CONTROL"` (`#94A3B8`) |
| `assets/amber-os-vertical.svg` | `0 0 240 240` | Login / PIN screen lockup, Kiosk idle splash, About modal | Centered icon above `"Amber OS"` + `"UNIFIED HOSPITALITY OS"` on `#090D16` card (`rx="20"`) |
| `assets/amber-os-monochrome.svg` | `0 0 128 128` | Thermal receipt headers (ESC/POS 1-bit), hardware bezel embossing, B&W print | Pure 1-bit `#000000` vector paths with `#FFFFFF` negative-space cutouts (zero gradients, zero gray halftones) |

---

## 3. Clear Space, Minimum Sizes & Usage Rules

### 3.1 Clear Space & Scale Floors
- **Clear Space:** Minimum clear margin around any mark equals **`0.5 × icon height`** (`1.0 × icon height` preferred in marketing/editorial headers). Zero text, badges, or borders may enter this exclusion zone.
- **Minimum Sizes:**
  - Icon (`amber-os-icon.svg`): **`24×24dp`** digital minimum (`48×48dp` recommended in interactive rail).
  - Horizontal lockup (`amber-os-horizontal.svg`): **`120×30dp`** minimum (`100dp` width floor per `svg-logo-designer`).
  - Vertical lockup (`amber-os-vertical.svg`): **`96×96dp`** minimum.
  - Monochrome thermal (`amber-os-monochrome.svg`): **`200px`** dot width minimum on 203 DPI thermal paper (avoid sub-2px hairlines).

### 3.2 Do / Do-Not Rules (`svg-logo-designer` & `brandkit`)
- **Do:** Render full-color SVGs on `#090D16`/`#121824` dark panels or light stone `#F8F9FA` (`amber-os-icon.svg` carries its own dark frame for `>= 4.5:1` edge contrast on light canvases).
- **Do:** Use `amber-os-monochrome.svg` for ESC/POS thermal receipts, laser-etched hardware plates, and 1-color stamps (invert `#000000` -> `#FFFFFF` when laser-etching dark anodized aluminum).
- **Do Not:** Stretch, skew, rotate, add drop-shadow/blur filters, swap Warm Amber (`#F59E0B`) for legacy `#FF6B35` Ember or `#38BDF8` Cyan flames, or place unframed `"Amber"` white wordmarks directly onto light backgrounds.
- **Do Not:** Render `"CulinaryOS"` wordmarks inside new Track B / `R03` native Rust UI screens.

---

## 4. Legacy Brand & Token Deprecation / Conflict Matrix

Before Track B, the codebase accumulated **4 conflicting visual baselines** and **5 competing stylesheets**. The table below governs formal deprecation while protecting Track A Pilot 1 (`R02b`):

| Legacy Artifact / Baseline | Exact Repo Locations | Conflicting Values / Behavior | Amber OS Replacement (`docs/design/amber-os/tokens.json`) | Deprecation / Migration Rule |
|---|---|---|---|---|
| **1. `"CulinaryOS"` & `"Sovereign Flame & Plate"`** | `public/brand/BRAND_GUIDELINES.md`, `public/brand/culinaryos-{icon,horizontal,vertical,monochrome}.svg`, `apps/pos/src/App.tsx`, `apps/kds/src/pages/Station.tsx:345`, `DesktopSidebar.tsx:91` | `"CulinaryOS — OPEN RESTAURANT SYSTEM"`, flame hex `#EA580C`, `#F97316`, `#FDE047`, `#38BDF8` | `"Amber OS"` wordmark + `docs/design/amber-os/assets/amber-os-*.svg` (`#F59E0B`, `#090D16`, `#F8FAFC`, `#10B981`) | **Keep untouched in Pilot 1 (`R02b`) per D8.** Deprecate upon `R03` native Rust UI cutover; archive `public/brand/` post-migration. |
| **2. `#FF6B35` Ember React / Docs Baseline** | `.agents/skills/ui-design-system/SKILL.md:12`, `mint.json:9-13`, `apps/marketing/src/app/icon.svg:4-5`, `packages/native/src/standalone.rs:3553` | Primary `#FF6B35`, light `#FF8A5B`, dark `#E63946` | Warm Amber `accentPrimary` (`#F59E0B`) + Burnt Amber `accentInteractive` (`#B45309` light) | Scoped to legacy React Pilot 1 (`ui-design-system/SKILL.md`); forbidden in `R03` / `amber-os-design-system/SKILL.md`. |
| **3. Navy Stitch Drift (`#f8f9ff` / `#0b1c30` / `oklch(0.25 0.05 260)`)** | `apps/pos/src/index.css:4`, `apps/pos/tailwind.config.js:14`, `apps/kds/tailwind.config.js:14`, `docs/UI_UX_DESIGN_DOSSIER.md:104-127` | Hardcoded light-only `#f8f9ff` / `#0b1c30`, `brand: #0f172a`, mismatched OKLCH coordinates | Unified 0-delta `tokens.json` (`light` `#F8F9FA`/`#0F141F`, `dark` `#090D16`/`#F8FAFC`, `kds_high_contrast` `#000000`/`#FFFFFF`) | Preserve functional workflows (dual-pane POS, thumb dock) while replacing Navy Stitch colors with `tokens.json`. |
| **4. Admin `!important` Dark-Lock & 6 Manual `presets.ts` Themes** | `apps/admin/src/index.css:5-59`, `packages/ui/src/theme/presets.ts:3-233`, `apps/admin/src/main.tsx:11` | `!important` overrides on `.bg-white`/`.text-slate-*` breaking `classic-light`; 6 uncoordinated themes (`cyberpunk-neon`, `bordeaux-wine`, etc.) | Role-adaptive `roleDefaults` + `industryThemes` + user `allowedThemes` (`light`, `dark`, `kds_high_contrast`) | Deprecate decorative `cyberpunk-neon` / `bordeaux-wine` presets in `R03`; remove `!important` blockers cleanly. |
| **5. `.cos-btn-primary` Dark-Mode Contrast Bug** | `packages/ui/src/culinary-theme.css:277` (`color: #fff` on `var(--cos-brand)` = `#f59e0b` in `.dark`) | White `#FFFFFF` on Warm Amber `#F59E0B` (`~2.14:1`, fails WCAG AA) | `accentPrimaryText` (`#0F141F` light = `8.58:1`, `#090D16` dark = `9.05:1`, `#000000` KDS = `12.58:1`) | Strictly banned in Amber OS; verified mathematically by `tokens.json#contrastPairs` & `culinary doctor ui`. |
| **6. Legacy React Shells & Mobile Block** | `DesktopSidebar.tsx`, `TabletHeaderNav.tsx`, `CompactNavigation.tsx`, `ResponsiveShell.tsx:169-215` (`<768px` lock), static `ChefsIntelligenceHub.tsx` | Multiple disconnected shells + mobile admin block + full-page-only AI | Unified Collapsible Icon Rail (`64/240dp`) + Rule 13 Thumb Dock + Universal Collapsible AI Drawer (`360dp`, default closed) | Pilot 1 React shells stay frozen for `R02b`; replaced wholly by unified Amber OS shell in `R03`. |
| **7. Concept 1 `Plate + C + Power` (owner sign-off 2026-11-30)** | `public/brand/concept-1/c1-{a-primary,b-app,c-ring,mono}.svg`, `apps/{pos,kds}/public/{icons/*,favicon.svg,manifest.json,apple-touch-icon.png}`, `apps/{pos,kds}/vite.config.ts` | Charcoal `#1A1A1A`, Amber `#F59E0B`, Cream `#F9F6EF`, Slate `#4B5563`; C-gap + power geometry supersedes octagon/flame marks at icon scope | Amber `#F59E0B` already equals `tokens.json#accentPrimary`; `#1A1A1A` / `#F9F6EF` / `#4B5563` pending token-alias review | **Adopted for PWA/manifest/favicon scope only** (missing-icon fix + `/sw.js` 404). Full `R03` mark swap awaits Deliverable 12 re-review; `public/brand/culinaryos-*.svg` and `amber-os-*.svg` untouched. |
