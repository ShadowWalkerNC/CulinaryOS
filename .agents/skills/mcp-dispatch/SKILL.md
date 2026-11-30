---
name: mcp-dispatch
description: Route a CulinaryOS task to the right MCP surface: the local unified server, the hosted food-intelligence servers, or plain REST when MCP is unavailable.
---

# MCP dispatch

The MCP layer is strictly additive. Every operation below also exists as a REST endpoint or web UI, so if no MCP server answers, fall back to the API. Start the API first: `pnpm --filter @culinaryos/server dev`.

## Local unified server

One entry point from the repo root: `pnpm mcp`. It bundles KitchenKit, CulinaryOps, RecipeOS, POS, KDS, Pantry, Settings, and Post-Pilot. Requires `CULINARY_API_URL` (default `http://localhost:3000`) and a tenant id (`VITE_TENANT_ID`).

Pick tools by domain: `culinaryops` for waste, labor, food cost, vendors, and purchase orders; `recipe` for recipes, scaling, costing, and pantry; `kds` for tickets, courses, prep plans, and par levels; `pos` for orders, voids (manager role), and loyalty; `inventory` for stock, audit counts, and low-stock alerts; `prep` for mise en place lists; `post-pilot` for loyalty campaigns.

## Hosted food-intelligence servers

Use the `chef_intelligence` and `kitchen-tools` servers for dish costing, HACCP, margins, and vendor intelligence, and `axomai` for chef workflows. These are remote and need no local setup.

## Comms and fallback

Use `resend` for transactional email. When an MCP tool is missing or its server is down, do the same operation through the REST API or the matching app UI instead of stalling. Never invent a tool name; check the server's tool list first.
