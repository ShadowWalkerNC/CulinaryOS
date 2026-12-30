# Recipe cost preview

This change covers R05b Kitchen & Supply and the formula-v1 handoff. The same Rust module serves the standalone workstation and PostgreSQL site routers. The desktop client can use the HTTP endpoints directly. The MCP adapters forward requests to those endpoints. The TypeScript food-cost package provides reference tests only. No new server, model, persistent job, webhook or data migration is required.

## Session and scope

Open **Recipe cost** in the Rust workstation rail or visit `/recipe-cost` on the configured site origin. Shared servers require a site ID. Sign in with an owner or manager PIN. The page exchanges the staff session for a preview grant and keeps the grant in memory. Choose a JSON file containing only the `book` object, select a recipe, confirm serving size, unit and target, then choose **Calculate cost**. Unresolved prices display as unknown. Expand the review list to check the selected recipe and contributing components. Lock clears the file, credentials and visible output. Locking the page does not revoke the server session.

The CLI accepts the complete version 1 request, including `schemaVersion`. Run `culinary recipe-preview request.json` with the same three private environment settings as the scoped MCP client below. Successful commands print the server data as JSON. Keep input files outside version control.

Send POST requests under `/v1/kitchenkit/recipes/` with one `Authorization: Bearer …` and one `X-Tenant-Id` matching the authenticated site. Use TLS outside loopback. The header asserts the expected site and cannot select another tenant. The standalone service requires completed setup, a current staff session and manager or owner role. The site service resolves the current session, tenant membership and role via `public.resolve_identity`. Never pass a staff session to MCP.

| Endpoint | Body | Success data |
| --- | --- | --- |
| `preview-grant` | Empty, full staff session only | `token`, `expiresIn` seconds, scope `recipes:preview` |
| `convert` | JSON with `schemaVersion` 1, `amount`, `from_unit`, `to_unit` | Original measurement and `converted_amount` |
| `cost-preview` | JSON with `schemaVersion` 1, `book`, `recipeId`, `serving` | `batches`, `portion`, `targetBps`, optional `scenario` |

Success uses `{"ok":true,"data":…}`. Bad envelopes, unknown fields and tenant overrides are rejected. Rejected input returns 400 or 422. Missing authorization, denied role and mismatched site return 401 or 403. No business writes occur. Preview retries recompute from the supplied book. Grant retries reuse the same credential for its remaining life. A grant expires after ten minutes at most, cannot issue grants and is rechecked against the parent session. The registry holds at most 128 grants per router and clears on restart. Keep requests on the same instance for this preview. Horizontal routing and distributed quotas require separate release review.

For a scoped stdio client, supply only `CULINARY_RECIPE_URL` (origin), `CULINARY_RECIPE_TENANT_ID` and `CULINARY_RECIPE_PREVIEW_TOKEN` through the host's private environment. Use the recipe entry point or the unified server in scoped mode. Both expose `convert_units`, `get_recipe_cost` and its alias `cost_recipe_preview`. They add schema version 1. No tool accepts tenant selection. `get_recipe_cost` requires the submitted book. No stored lookup is implemented. The dedicated recipe server no longer exposes sample catalog or scaling data. The separate legacy scale route and unscoped unified tools are outside this preview.

## Measurements and cost policy

For the MCP conversion check, send `{"amount":16,"from_unit":"oz","to_unit":"lb"}`. The result is 1. Weight, US volume and count require explicit bridges across dimensions. Conversion accepts `density_g_per_ml`, `grams_per_each` or `ml_per_each`. Within a book use camelCase under `bridges`. Line values take precedence over pack values.

The complete tool schema is in [recipe-preview.ts](../mcp/src/recipe-preview.ts). The book uses the reference recipe, output, line, decision and pack shapes with the following wire rules.

- Use integer `priceCents` in place of dollar-valued `price`. Send null for missing inputs. Drop private notes and source-row metadata before transport. Keep the original mapping outside the request.
- Require explicit provenance of proposed, observed or verified. This is caller-supplied evidence for preview only. IDs are local references with up to 80 ASCII letters, digits, periods, underscores or hyphens. One selected offer per ingredient. Component IDs must resolve in an acyclic graph.
- AP uses purchased size directly. EP and as-served require a usable yield fraction greater than zero and at most one. A component uses its declared batch output. Unresolved costs stay null, with issues attached to the batch. Missing output prevents portioning. Missing packaging leaves independently known food cost available. Invalid conversions never use assumed density.
- Serving requires positive quantity and unit. The target defaults to 3000 basis points. Checked ratios carry fractional cents across components. Displayed cents round at the end and target prices round upward. Line displays may differ by a cent from the rounded batch total.
- For the solo daily calculation supply `fixedPerDayCents`, `feeBps`, `volume`, optional `profitPerDayCents` and optional `menuPriceCents` under `scenario`. The all-cost floor uses rounded serving amounts. The food target uses the same unrounded ingredient cost as the portion calculation. The suggested price is the higher of the two. Missing required inputs leave daily results null. Invalid supplied values fail validation even in an incomplete book.
- For a menu-only price check, add `scenario.menuPriceCents` to the same preview request. The response echoes that price and reports `foodBudgetCents`, the largest whole-cent food budget within the target. It excludes packaging. `withinFoodTarget` compares the exact food cost against the target and remains null for missing food cost or a zero menu price. A budget alone cannot establish profitability or approval.

## R05b release checklist

| Gate | Evidence and next check | State |
| --- | --- | --- |
| Authenticated preview | PR #39 at `86b0949` passed CI and bridge sync. Local standalone and PostgreSQL checks covered PIN login, replay, site mismatch, revocation, expiry and role changes. | Passed for that preview revision |
| Price review | Exercise incomplete offers, zero prices and fractional-cent boundaries. The standalone router regression checks both staff and scoped credentials, provisional provenance, invalid prices, rejection of an approval flag and unchanged storage. Repeat on the packaged workstation when the release slot opens. | Source tests only |
| Supplier evidence | Reconcile a current selected purchase offer per tenant and SKU with supplier, evidence reference, date, pack price, quantity and unit. Distinguish explicit free items from missing quotes. Exclude retail proxies and test rows. Verify EP yields, measured outputs, cross-unit conversions and optional decisions. | Blocked pending evidence |
| Stored approval | Native migrations 001–009 contain recipe references but no authoritative recipe revision or selected-offer records. Caller-supplied provenance is insufficient. Review schema and isolation before enabling writes. | Blocked pending storage review |
| Installed operation | Verify the exact package on the target device and record the operator result in the [acceptance checklist](acceptance/RELEASE_BETA_OPERATOR_CHECKLIST.md). | Not run |

Dated benchmarks are provisional. Keep their date and source with the private evidence and use proposed or observed provenance in previews. A positive target comparison does not authorize production use. Require verified supplier quotes and measured usable yields before approval.

Approval must bind a current authorized actor and site to an immutable version of the entire selected recipe, component revisions, yield measurements, offers and separately costed packaging. Resolve those records and calculate the snapshot in one transaction. Reject a stale version, changed offer, missing evidence, wrong site or delegated preview credential. Verify forced RLS, idempotent retries and the unchanged approved snapshot after a later quote change or restart. Keep approval outside the preview endpoint.

## Bounds and verification

Each router limits traffic to eight concurrent requests and 60 calls per authenticated site/user per minute across sessions and grants. Requests have a three-second deadline, a 64 KiB body limit and no detached work. The MCP timeout is four seconds with caller cancellation and redirects disabled. Graphs are bounded to 128 packs, 48 recipes and 512 lines. Status 408 signals deadline expiry, 413 size rejection and 429 quota exhaustion.

Run targeted checks with `cargo test --locked --offline -p culinaryos-native --lib recipe_` and build and test `@culinaryos/food-cost-engine`. The opt-in `tests/server/rust-site-enrollment.test.ts` requires the existing dedicated bootstrap test cluster, site executable and local TLS certificate configuration. It exercises the actual site PIN endpoint, replay, tenant mismatch, expired sessions and revocation. Keep the regular standalone tests isolated from existing stores. Verify installed desktop packaging and operator acceptance separately. No stored book import, MCP registration or production deployment is part of this patch.
