# Google Cast Menu Board (Pilot, Phase 1)

Manager casts the published menu board from desktop Chrome to one
Cast-capable TV. The direct browser display remains the supported path for
unattended signage and offline sites.

> **Status: code complete, hardware UNVERIFIED.** Nothing here has touched a
> physical Chromecast / Cast-capable TV. Do not promise Cast operation to a
> venue until the acceptance trial below passes on the restaurant's network.

## What shipped

| Piece | Location |
|---|---|
| Menu feed (`categories[]` grouped from native menu) | `packages/native/src/standalone.rs` → `GET /v1/displays/projection?mode=guest&view=menu` |
| Shared Cast helpers (app-id resolution, pilot flag, receiver URL, SDK loader) | `packages/shared/src/cast.ts` |
| Shared menu-board visual | `apps/display/src/components/MenuBoard.tsx` |
| Receiver page (also a plain browser URL) | `apps/display/src/views/CastReceiverView.tsx` → `/cast/receiver` |
| Sender control (renders only when `VITE_CAST_ENABLED=true`) | `apps/admin/src/components/CastMenuControl.tsx` (Admin → Displays) |
| CLI parity | `culinary display cast --board menu --display-url … [--app-id …]` |
| Tests | `tests/shared/cast.test.ts` + native projection assertions in `standalone.rs` |

Out of scope for Phase 1: pickup board, payments/KDS/wallboards over Cast,
mobile sender SDKs, Cast Connect / installed Android TV apps.

## Setup

1. Host the display app over HTTPS and register the receiver URL with Google
   ([Cast registration](https://developers.google.com/cast/docs/registration)):
   `https://<display-host>/cast/receiver`. Published receivers require HTTPS;
   `localhost` works for development.
2. Register at least one physical test device in the Cast developer console.
3. Set `VITE_CAST_APP_ID=<registered id>` on the admin + display builds and
   `VITE_CAST_ENABLED=true` on the admin build. Without a registered app ID
   both surfaces say so and sessions fail closed.
4. Verify the feed before casting:
   `culinary display cast --board menu --display-url https://<display-host> [--app-id …] [--api …] [--feed-tenant …]`.
   It prints the receiver URL and fails nonzero when the menu feed is empty
   or unreachable. Untrusted sender URLs are rejected: the receiver only
   accepts http(s) feed URLs.

## Physical acceptance trial (mandatory, NOT RUN)

Use desktop Chrome, one Cast-capable TV, and the restaurant's actual staff
network (same-subnet mDNS required):

1. Published menu change (price, 86, new item) appears on the TV within the
   15s poll window, with the updated timestamp advancing.
2. Sender sleep/closure: board keeps rendering; receiver shows direct-display
   state honestly (verify against
   [receiver lifecycle docs](https://developers.google.com/cast/docs/web_receiver/core_features)).
3. Idle timeout, Wi-Fi loss + recovery, TV reboot: board recovers without a
   venue-staff procedure beyond re-casting.
4. Full-shift soak: no freeze, no stale-price drift vs POS.
5. Direct display (`/menu` and `/cast/receiver` in a browser) works with the
   sender SDK blocked (offline simulation) — Cast is accessory, never required.

## Rollback

- Set `VITE_CAST_ENABLED=false` (sender control disappears; nothing else changes).
- Unserve `/cast/receiver` or revert this PR's squash commit; the `/menu`
  direct board is untouched behaviorally (shared visual only).
