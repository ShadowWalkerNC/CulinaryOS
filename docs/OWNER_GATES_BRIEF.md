# Owner Gates Brief — Station 1 Rehearsal and Deliverable 12 Decisions

> **Decision owner:** Nathaniel (`ShadowWalkerNC`). Agents prepare this brief; only the owner records sign-offs.
> **Sources:** [AI_SHARED_LEDGER.md](AI_SHARED_LEDGER.md) (Stage 2.4 and Phase 3.0 entries), [R04_REPO_SPLIT_CONTRACT.md](R04_REPO_SPLIT_CONTRACT.md), [RECONSTRUCTION_EXECUTION_PLAN.md](RECONSTRUCTION_EXECUTION_PLAN.md), [design/amber-os/12-visual-review-board.md](design/amber-os/12-visual-review-board.md).

## 1. What agents already proved (no owner action needed)

| Evidence | Result |
|---|---|
| Pinned `CulinaryOS-v1.3.2-Windows-x64.zip` (SHA-256 `8F05C02E9977AE0B1758B68288CB78E709C1CEE948154A96868CF6FFCA20AE5D`) | Extracted loopback pass: self-test, `/ready` version and git SHA, PIN login, order → KDS bump → cash settle (`paid_cents == total_cents`), cashier Z-close `403`, manager Z-close `200`, restart report equality |
| Native tests, locked/offline | 32 passed, 0 failed |
| SaaS bridge tests (Node 22) | 9 passed, 0 failed |
| Independent security reviews | Stage 2.3 and Phase 3.0 both approved with no blockers |

Not yet proven: real printer, real cash drawer, a second terminal, and live SaaS verification. Those are what Gate 1 below covers.

## 2. Gate 1 — Alley Katz Station 1 physical rehearsal (about 30 minutes, needs the hardware)

Install `v1.3.2` on Station 1. Back up any existing store first (copy `%APPDATA%\CulinaryOS`). Record version and SHA from `http://127.0.0.1:3000/ready`.

| # | Step | Pass when | Result |
|---|---|---|---|
| 1 | Launch the desktop shortcut | Opens on `127.0.0.1:3000`; first-run setup shows only on a blank store | `[ ]` |
| 2 | Rotate the factory owner PIN | Old PIN rejected, new PIN accepted | `[ ]` |
| 3 | Sign in as a cashier | Cashier cannot reach manager-only actions | `[ ]` |
| 4 | Ring one whole-check cash order, send to kitchen | KDS shows the ticket | `[ ]` |
| 5 | Bump the ticket on KDS | Ticket leaves the board | `[ ]` |
| 6 | Settle in cash | Receipt prints; **drawer physically opens**; paid equals total | `[ ]` |
| 7 | If the drawer does not open | Manual-fallback banner shows and the order is still paid (record which happened) | `[ ]` |
| 8 | Try to close the drawer as cashier | Denied | `[ ]` |
| 9 | Count and close the drawer as manager | Z-report matches the cash taken | `[ ]` |
| 10 | Quit and relaunch | Archived Z-report equals the close result | `[ ]` |
| 11 | Unplug the network, ring one more order | POS, KDS and cash all keep working | `[ ]` |

Known and harmless on `v1.3.2`: the browser console shows `Failed to register a ServiceWorker ... /sw.js ... 404`. The pinned build registers the worker at the wrong scope. It does not affect ordering, KDS or cash. The fix is in PR #21 and ships in the next installer.

Record: date, who ran it, printer and drawer model, any failed row, Z-report totals.

## 3. Gate 2 — Deliverable 12 decisions

The decision table lives in [design/amber-os/12-visual-review-board.md](design/amber-os/12-visual-review-board.md) section 5. Recommendations from the agents:

| Gate | Recommendation | Why |
|---|---|---|
| A — Land the Amber OS design package | **APPROVE** | Already landed; read-only design feeder; independently reviewed with no blockers |
| B — R04 split defaults | **CONFIRM DEFAULTS** | `mobile/` to the local repo; `packages/sdk` source in the local repo, versioned artifact in the SaaS repo; Ed25519 key rotation owned by `ShadowWalkerNC` |
| C — Start the R03 native Rust GUI | **HOLD** | The plan requires live Alley Katz telemetry first, and none exists. Stay on the React UI until Gate 1 passes and the pilot has run |
| D — Hardware manufacturing freeze | **AFFIRM FREEZE** | Custom hardware models stay "not for manufacturing" |

To review the design offline, open `docs/design/amber-os/06-interactive-prototypes/index.html` in a browser.

## 4. Open follow-ups (not gates)

- Physical repo cutover (`PR-7`) happens only after Gate 1 passes and Gate B is confirmed.
- Remove the unused `@culinaryos/db` dependency from `apps/kds` (needs registry access).
- Phase 3.0 audit nits: relay token is site-scoped by provisioning only; receipt maps never compact; no CLI verbs yet for the relay and snapshot routes; retire the HMAC transition secret after acceptance.
