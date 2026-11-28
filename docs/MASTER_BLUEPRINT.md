# CulinaryOS master blueprint

Baseline 2026-11-28 · CulinaryOS `610e677` plus pre-existing working changes · ShorelineOps local ref `b64e788`

This document is the authority for the reconstruction target and its acceptance criteria. The [execution plan](RECONSTRUCTION_EXECUTION_PLAN.md) sets the PR sequence. The [mission register](RECONSTRUCTION_REGISTER.md) records source recovery, current evidence and the next assignment. Earlier plans remain evidence for the revisions and environments they describe.

## 1. Product and release scope

One operator application, with role-based workspaces and configurable modules. The reconstruction target includes presets for restaurants, food trucks, hotels, resorts, hospitals, nursing homes and other foodservice. Start acceptance with the installed restaurant workflow. Presets configure equipment, screens, permissions and workflows against shared contracts. Core stays free and open source. Cloud, managed equipment and support are optional commercial services. Native payroll is a commercial launch requirement, with jurisdiction-specific validation before availability.

## 2. Repository and migration boundaries

Core owns the native desktop, integrated site server, operations, local persistence, network and device management, hardware and firmware, installer and recovery, Chef’s Intelligence harness, tests and documentation. Cloud owns the Rust-first SaaS backend, marketing, web portals, cloud identity, subscriptions, remote administration, sync and external APIs. Core owns versioned shared Rust libraries and contract fixtures consumed by Cloud at pinned releases. Keep deployable legacy components and repositories available until licensing, replacement parity, data migration and rollback are independently accepted. The prior [single-repository checkpoint](MASTER_COMPLETION_CHECKPOINT.md) explains the archived SaaS repository and the current deployment layout.

## 3. Rust-native runtime and interface

Implement first-party local UI, business rules, server and networking in Rust. Existing React/Tauri web surfaces and the Node/Hono server are migration inputs. Browser interfaces may use appropriate web technology. Record each necessary non-Rust dependency, its platform or protocol rationale and its owner. Compare native GUI candidates using the same POS screen, keyboard and screen-reader flow, touch targets, cold-start and memory workload, packaging and maintenance review. Select after measurements on representative Linux, Windows and macOS systems.

## 4. Site topology and synchronization

Default to one managed site server with a durable local database. Use direct Rust calls within the local process and versioned authenticated contracts across device and cloud boundaries. Provide discovery, secure enrollment and revocation, and manual host, address and port configuration. Essential workflows continue during WAN loss. Persist mutation identities and receipts with writes so replays, reconnects and restarts preserve money and operational state. Evaluate Linux first, native Windows and macOS, x86-64 and ARM64, and Chromium for web surfaces. Evaluate redundancy where needed. Stage remote access and VPN after initial launch.

## 5. Operational modules

Cover POS/payments, KDS, online ordering, reservations, catering/events, recipes/costing/nutrition, inventory/purchasing/receiving, distributors and invoice matching, production and prep, waste and food safety, menus/signage/scheduling, staffing/timekeeping/payroll, customer/loyalty, marketing/reporting and multi-location administration. For each port, exercise the workflow from its normal entry point through authoritative persistence, permissions, retry and recovery.

## 6. Hospitality and clinical operations

Cover room/property operations, guest requests, events, inventory and integration with property management systems. Preserve external authority for stays and folios until an independently validated replacement exists. The mission calls for a unified operator experience for census, therapeutic diets, allergies, IDDSI and trays. Preserve ShorelineOps as the current clinical authority, repository, data store and release boundary. A unified experience starts with integration across scoped identity and audited interfaces. Any later move of clinical code or data requires a reviewed design, licensing and migration evidence, and qualified compliance acceptance. Keep protected data out of general operational sync, marketing and AI context. Use deterministic clinical controls and authorized updates. See the [migration matrix](MIGRATION_MATRIX.md).

## 7. Chef’s Intelligence

Provide one optional MCP interface, native skills and tools, external agent compatibility including Muse, role-scoped and screen-aware context, a collapsible assistant panel, configurable instructions and permissions, and authorized actions with audit records. Staff explicitly invoke AI. Alerts, confirmations, safety controls and ordinary operations run locally with AI disabled and without a subscription.

## 8. Hardware and firmware

Start with customer-owned compatible equipment and tested commercial kits. Cover terminals, KDS, customer displays, kiosks, handhelds, signage, receipt and label printers, drawers, scanners, probes, sensors, site servers and gateways. Share device abstractions and a versioned protocol. Stage embedded Rust provisioning, secure communications, diagnostics, signed updates and recovery. Publish designs, manufacturing requirements and BOMs with license and compliance evidence. Require physical acceptance before supported-equipment claims and stable protocols before custom manufacturing.

## 9. System management and recovery

Provide a central Device Manager, diagnostics, health, database maintenance, automatic local backup, optional encrypted cloud backup, recovery wizard, configuration and extension management, install and repair. Require administrator approval for app and firmware updates. Exercise a fresh install, upgrade with prior data, failure recovery and restore on representative hardware without third-party management tools.

## 10. Security and quality

Verify site, cloud, public and clinical trust boundaries with tenant isolation, scoped identity, authorization, encryption, audit, secret handling and tested recovery. Capture reproducible accessibility, performance, offline, concurrent-device, synchronization, integrity and upgrade results with exact revision, workload, platform and hardware. Measure start-up, responsiveness and memory against agreed budgets before release. Obtain qualified compliance acceptance for payroll, payments and healthcare before commercial release.

## 11. Release evidence

Ship tested installers, deployment procedures, migration tools, user and developer documentation and hardware compatibility records. Publish availability claims only for the tested scope. First prove the installed one-station workflow, then expand module and platform coverage through independently reviewed releases. Every accepted assignment records exact revision, checks, observed outcomes, remaining gaps and the reviewer’s result. Preserve a rollback path per release.
