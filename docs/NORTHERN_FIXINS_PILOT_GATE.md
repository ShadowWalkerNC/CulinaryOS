# Northern Fixins Pilot Gate (R02b)

Pilot venue: **Northern Fixins Food Truck** (Bangor, Maine). Single station.
Nothing below counts as done until the operator SEES it work in the running app
and marks it PASS. Test claims without human eyes are NOT DONE.

Owner directive 2026-11-30: real Rust application functions first. AI is
DEFERRED. SaaS/cloud is SECONDARY. Gate everything else out of the pilot.

## Scope fence

IN (pilot must prove these against the native Rust server on `:3000`):

- First-run setup with Northern Fixins default
- POS: PIN login, menu, order, send to kitchen, course fire, cash settle
- KDS: live rail, held-course hiding, fire, bump
- Drawer close + Z-report with honest variance
- Receipt print + drawer kick against real hardware (or honest failure)

DEFERRED (do not work, do not demo as done):

- AI/autopilot/intelligence features — all of it, until pilot passes
- SaaS console, marketing site, cloud bridge resume/scale
- Tabs, reservations, talent, marketplace, delivery, loyalty
- Multi-terminal LAN (`site.rs`), second device, Expo/mobile writes
- Track B Amber design package (read-only feeder, unchanged)

## How to run the pilot stack

```powershell
$env:CULINARYOS_DATA_DIR = "$env:TEMP\culinaryos-demo-nf"
cargo run --locked --offline -p culinaryos-native --bin culinaryos-server
pnpm --filter @culinaryos/app-pos dev      # http://127.0.0.1:5172/pos/
pnpm --filter @culinaryos/app-kds dev      # http://127.0.0.1:5173/kds/
```

Demo PINs: owner `1234`, server `5678` (native seed).

## Human visual acceptance checklist

| # | Step (do it with your own eyes) | Expects | Status |
|---|---|---|---|
| 1 | Open `:3000/setup`, complete setup | Venue defaults to Northern Fixins Food Truck | UNTESTED |
| 2 | POS login with owner PIN | Lands on menu, no console errors | UNTESTED |
| 3 | POS menu items + prices | Match native `GET /v1/menu`, not mocks | UNTESTED |
| 4 | New order, course-1 item + course-2 item, send | Send succeeds; course 1 fires | UNTESTED |
| 5 | KDS rail after send | Course-1 ticket visible; course 2 hidden | UNTESTED |
| 6 | POS "Fire Course 2" | KDS shows course-2 ticket within seconds | UNTESTED |
| 7 | KDS bump both tickets | Rail clears; no errors | UNTESTED |
| 8 | POS cash settle with change due | Correct change, receipt data shown | UNTESTED |
| 9 | Drawer close + Z-report | Counts, variance, and totals reconcile | UNTESTED |
| 10 | Restart server, reopen KDS | Held/fired/bumped states reconstruct | UNTESTED |

Verdict line (operator fills): PASS / FAIL + date + notes.

## Known drift (honest, not hidden)

- Older docs still say Alley Katz (vision, reconstruction, onboarding guides).
  Runtime + AGENTS.md + bootstrap say Northern Fixins. Docs follow later.
- `businessPresets.ts` keeps fictional template venues (Alley Katz taproom,
  Joe's Tacos, Benjamins). Nothing in the pilot path reads them.
- `GET /v1/kds/pacing` returns summary shape, not the per-order pacing table
  the CLI prints. CLI `kds pacing` errors honestly until the projection lands.
- POS re-firing an already-fired course returns honest 404 (matches Node
  reference). Buttons stay visible; UX follow-up, not a backend bug.
