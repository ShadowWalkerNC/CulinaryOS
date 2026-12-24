# Headless role and workflow acceptance review — December 23, 2026

This review is stacked on PR #34 at `b710b7ba4180da9b309e566cdf7583b0970470ad`. The initial baseline was documentation-only. Owner approved a narrow authorization and cash safeguard implementation on December 23; this draft now includes those two source files. No release or LAN pilot is approved.

## Build and identity
- Untouched commit archive, locked offline Rust native server build. SHA-256 `A5118143CC896913E51B84F2C31BE81946373364C528FC1B1B6FD88523C9D452`; runtime health and metadata agree on exact commit and version 1.3.1.
- Separate fresh disposable embedded loopback database, synthetic accounts/order, cloud connection disabled. No payment hardware, real tender or customer data.
- Historical installed package metadata did not agree with its service-reported version; the fresh exact build is the headless review baseline, not a current installer/UI release.

## Verified
- First run verified exact identity, readiness, fresh zero-order/ticket state, synthetic setup and owner sign-in. Staff creation exceeded the harness's 18-second request deadline; no product failure was claimed from that timeout.
- One follow-up run on the *same binary* used a measured 120-second ceiling and new disposable fixture. **26 passing assertions, 0 failed, 1 blocked, 2 untested.** Fixture setup and identity are prerequisites, not five new independent regressions.
- Owner, server and cook login passed. Staff-list manager/owner access passed; guests, server and cook were denied. Owner passed manager PIN verification; cook denied.
- Synthetic server order contained two stations, dispatch produced two unique tickets, identical resend produced no extra tickets. Grill and fry station views each exposed one matching ticket; both bumped successfully.
- Restart rejected stale session; owner signed in again and saved order total matched (integer cents). Bumped ticket state after restart is not proven by the available list.
- This is a multi-role headless flow on one host; not physical multi-device, shared tenant, LAN or payment authorization acceptance.

## Review holds / next gates
1. PR #34 existing CI is not green: native workspace and POS image jobs failed ([CI](https://github.com/ShadowWalkerNC/CulinaryOS/actions/runs/51235857964)). Keep unmerged.
2. Review consistent, server-side role/capability and site/device authorization across all supported operations, including settlement. Existing source review leaves a release hold; never infer role enforcement from positive workflow. No LAN or real tender pilot until independently accepted.
3. Debug-profile authentication was slow (setup/login 9–32s; staff creation 36–40s); account for this in acceptance harness. This is not release-profile latency evidence. Measure optimized artifact independently if changed, without reducing password/PIN security.
4. Confirm status of completed tickets after restart using a supported read; test simulated cash/drawer/shift and secure independent-device pairing only in authorized synthetic follow-up. CLI/MCP must use the same authorized domain services; no unverified feature claims.
5. Preserve exact verified evidence. Do not repeat passing tests unless affected code, dependencies, configuration, schema, adapter, fixture or environment changes. Rerun failed/blocked or previously untested scopes, and smoke each new artifact.

Draft review; no merge or release.

## Approved follow-up: authorization and cash safeguards
- Source: standalone.rs and local_store.rs only; guarded configured local sessions and site header, order/KDS/checkout/report role access, explicit cash tender and operation id, replay conflict when tender changes, no cash side effect on denied/invalid operations. No production auth bypass; direct session fixtures are test-only.
- New candidate source label `b710b7ba4180da9b309e566cdf7583b0970470ad-qa-safeguards`, version `1.3.1-qa-safeguards`, exact debug binary SHA-256 `5D7D2356DCA972BB3468EDC4614CAE9CF14B5049D3A1DFEC2D6B405A3A34A3A1`. Source blob IDs: standalone `eda7d31d07e96c433255858d91e9f78c4cab9a66`, store `7e32f44c71b79e336d4db90fc107b8318774501e`.
- 1 new boundary test passed; 8 affected sibling tests passed on initial run, 3 failed fixture/diagnostic cases corrected and all 3 passed targeted rerun (no repeat of unrelated green tests). The new boundary test verifies role denials, wrong-site rejection, order/KDS, malformed/unsupported cash, exact cash replay, unchanged durable bytes after rejection, and manager report totals. The last adjustments were fixture auth and existing conflict wording preservation.
- **Actual packaged candidate: 12/12 smoke assertions passed** on a new synthetic loopback profile. Verified exact source/version, cloud disabled, fresh state, owner setup/login, guest order denial, owner order creation, guest checkout denial, synthetic cash, identical replay, changed-tender HTTP 409, owner report read. No actual tender or hardware used. No production data or LAN.
- Keep PR #34 and this draft unmerged. Still require UI client auth/explicit tender contract parity, broader ancillary route authorization, real separate-device/tenant pairing with permissions, and CI investigation. Do not infer release readiness from this narrow set. Preserve evidence and rerun only affected or untested scopes.