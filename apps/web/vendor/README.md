# apps/web vendored dependencies (R04 PR-5)

Snapshot copies of Repo 1 (`culinaryos-local`) sources that `apps/web`
(a Repo 2 boundary) consumed via `workspace:*`, taken so the storefront
builds, typechecks, and bundles with zero monorepo-relative imports.

- Source: `main@c275038`, all packages at `0.1.0`, copied 2026-11-30.
- Rule: do NOT hand-edit vendored files. Re-vendor from source or, once the
  packages publish versioned artifacts, swap these paths for registry deps.
- License: same repository license as the sources (internal snapshot).

## Contents

| Vendor path | Source package | Symbols consumed by apps/web |
|---|---|---|
| `ui/src/` | `@culinaryos/ui` | `Button`, `Dialog` + parts, `Label`, `Input`, `Badge`, `MarketingHeader`, `ErrorBoundary`, `cn`, 61 lucide icons (via `lucide-react`), `tailwind.preset.js` |
| `shared/src/` | `@culinaryos/shared` | `api-client` (incl. `getSaasApiBase`), `secrets`, `modifiers`, `pricing`, `settings`, `types/{menu,events,reports}` |
| `types/src/` | `@culinaryos/types` | `project`, `template` (type-only) |
| `template-engine/src/` | `@culinaryos/template-engine` | full `src/` minus `__tests__` |
| `seo-tools/src/` | `@culinaryos/seo-tools` | `index` |
| `pdf-tools/src/` | `@culinaryos/pdf-tools` | `index`, `menu-pdf`, `qr`, `zreport-pdf` |

Cross-package imports inside snapshots were rewritten to relative vendor
paths (`.js`-suffixed, bundler resolution). External runtime deps
(`lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority`,
`@radix-ui/react-slot`, `@radix-ui/react-dialog`, `jspdf`, `qrcode`) moved to
`apps/web/package.json` with the exact specifiers the source packages use.
