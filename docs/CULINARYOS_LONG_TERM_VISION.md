# CulinaryOS Long-Term Vision

> **Reconciliation Note (2026-11-29):** The 2026-11-24 owner directive below is preserved verbatim as the long-term product and institutional vision. For active execution sequencing, [docs/RECONSTRUCTION_EXECUTION_PLAN.md](RECONSTRUCTION_EXECUTION_PLAN.md) supersedes Section 2's `Path B` Rust-first release-delay and initial-site framing: (1) **Pilot 1 is Alley Katz** (`R02b` / Issue #18) on Rust `standalone.rs` + existing `"CulinaryOS"` React UI (`apps/desktop/src-tauri` Axum + `msedge --app`), with **Cheezies Gourmet** scheduled as secondary food-truck preset at Stage 3.3; (2) **`R03` (native Rust GUI)** is deferred behind live Alley Katz telemetry and Stage 3.3 owner Go/No-Go rather than blocking Pilot 1; (3) **Track B Amber OS Design Package** (`docs/design/amber-os/`) is the active read-only design feeder for `R03` and `R05b–g`; (4) **`R04` (2-repo split) is reinstated per 2026-11-29 owner directive** (splitting Public Local Rust Client/Server `culinaryos` vs Private SaaS/Marketing Website `culinaryos-cloud` via a clean SaaS <-> Rust connection contract after Pilot 1 `v1.3.2` is pinned, with Rust `site.rs` + PG `001–009` as post-pilot multi-terminal/Cloud authority).

> Status: OWNER DIRECTIVE, 2026-11-24 (Nate). Strategic expansion directive and future development plan.
> This document records the expanded vision and the constraints that govern it. It is NOT authorization to build every industry, module, or hardware product described here. Current development priorities are unchanged. Architectural decisions must not unnecessarily prevent future expansion, and scope expansion must not prevent completion of the current restaurant and food truck platform.
> Sources: owner directive dated 2026-11-24, delivered in the CulinaryOS side chat. Requirement sources are labeled below. Owner-approved decisions are labeled OWNER. Proposals, research candidates, and AI recommendations are labeled PROPOSED, RESEARCH, or RECOMMENDATION, and are not validated market commitments. Nothing in this document claims healthcare or regulatory compliance. Integration availability (property management, healthcare, EHR, senior living platforms) is unverified until researched.
> Canonical companions (existing sources of truth, do not duplicate): `docs/ARCHITECTURE.md`, `docs/NATIVE_PLATFORM_PLAN.md`, `docs/RUST_REBUILD_PLAN.md`, `docs/HARDWARE_BOM.md`, `docs/HARDWARE_BOM_MATRIX.md`, `docs/hardware/` portfolio, `docs/architecture/` foundation docs. This document does not replace them. Where this document and an existing doc disagree about current behavior, the existing doc plus verified reports govern current behavior, and the disagreement is an open item for the owner.

## 1. Vision (OWNER)

CulinaryOS (COS) is no longer intended to be limited exclusively to restaurants, bars, cafes, and food trucks. The long-term vision is a comprehensive, modular hospitality, foodservice, and institutional operations ecosystem: integrated software, custom hardware, commercial equipment compatibility, local infrastructure, and cloud services, on one shared technological foundation, serving businesses and institutions of different sizes and operational requirements.

Company description (OWNER, Nate's words, 2026-11-24, filed verbatim):

> CulinaryOS (COS) is a company and technology platform that aims to make running restaurants, food trucks, hotels, hospitals and nursing homes easier and more affordable. We develop software and equipment for taking orders, managing kitchens, tracking inventory, organizing employees, displaying digital menus and much more. Our core software and hardware designs are open-source, meaning anyone can use, modify or build them themselves. Businesses can use their own equipment, buy equipment from us, or build their own using our instructions. We also offer affordable online services, setup and technical support. Our goal is to give businesses everything they need in one connected system without expensive contracts, unnecessary fees or being locked into one company's equipment.

Summary: one shared platform, multiple industry editions, configurable software modules, reusable hardware platforms, open commercial equipment compatibility, local and cloud infrastructure, modular, repairable, practical products. Every module and device must solve a genuine operational problem.

Today: restaurants and food trucks. Next: catering, events, and hotel foodservice. Expansion: senior living and institutional dining. Future: hotel operations, healthcare foodservice, and facility management.

Model 1 remains the first original CulinaryOS hardware reference product (OWNER). Cheezies Gourmet remains the proposed initial real-world restaurant and food truck reference installation (OWNER). Build for the immediate customer while preserving the ability to serve future industries.

## 2. Current foundation, Phase 1 (OWNER, verified state at 2026-11-24)

Continue current work. Do not delay these projects to implement hotel or healthcare functionality.

- CulinaryOS restaurant software, food truck operations, POS, KDS, inventory, local-first infrastructure, commercial equipment compatibility, custom hardware development, Model 1, Model 2, and Model 3 digital table tents, shared device management, Cheezies Gourmet reference installation.
- Rust rewrite, Path B (owner decision 2026-11-13): rewrite the core in Rust first, delaying release. Core scope approved 2026-11-14: Rust site service plus versioned API on PostgreSQL, enrollment plus per-device identity, core restaurant workflow proven against the banked 104/104b bar, native POS plus KDS one station each, hardware daemon reuse. Rust Stage 1 (private Rust site service plus enrollment contract) finished 2026-11-14 and was collected and structurally verified 2026-11-15. Cross-tenant denial and no-duplicate-effects gates stay held.
- 104 slice banked as the Rust acceptance bar. 104 Codex review done 2026-11-15, Muse verdict accepted: tenant isolation PASS (scoped), idempotency NEEDS-FOLLOW-UP (concurrent final-bump risk), cent conservation NEEDS-FOLLOW-UP (no payment-to-drawer reconciliation proof), CLI parity FAIL. CulinaryOS stays not release-certified.
- Ownership: Antigravity owns the CulinaryOS project (owner decision 2026-11-15). Codex retains the reviewer role in maker-checker (Codex reviews, Muse gives the final verdict). Gates never move: sends, public posts, merges, spending, contracts, pricing, and bookings need the owner's explicit approval in direct chat. One writer per repo area. No new features until P0 money integrity and security work is closed (standing research-phase rule, carried forward).
- Money and security gates carried into every future edition: integer minor units for money, no float financial math, append-only financial history, cross-tenant denial, no duplicate effects, per-device revocable credentials, role and station scoped authorization, audit logging. These gates live in the shared core, not in per-edition copies (RECOMMENDATION, consistent with the standing rule).

## 3. Future industries and operating environments (PROPOSED)

CulinaryOS should eventually be capable of supporting the environments below. This is a capability direction, not a build order and not a market commitment. Research additional adjacent markets where the existing architecture, software, and hardware could provide meaningful operational value. Do not expand into unrelated industries merely because it is technically possible.

Restaurants and commercial foodservice: full-service, quick-service, fast-casual, bars and pubs, cafes and coffee shops, bakeries, breweries, ghost kitchens, commissary kitchens, commercial food production facilities, multi-location restaurant groups, franchise operations.

Mobile foodservice: food trucks, food trailers, catering businesses, mobile bars, pop-up restaurants, temporary foodservice operations, festival vendors, mobile concession operations.

Hospitality: hotels, motels, resorts, inns, bed-and-breakfast establishments, vacation properties, conference centers, casinos and entertainment resorts, cruise and travel hospitality where justified.

Healthcare foodservice and nonclinical operations: hospitals, rehabilitation facilities, healthcare cafeterias, institutional dietary departments, healthcare food production facilities, nonclinical facility operations. See Section 9 for mandatory boundaries.

Senior living: nursing homes, assisted living communities, independent living communities, continuing care retirement communities, residential care facilities.

Education: elementary and secondary schools, colleges, universities, campus dining facilities, boarding schools, educational cafeterias.

Institutional operations: corporate cafeterias, government facilities, military dining facilities (subject to applicable requirements), correctional foodservice (subject to applicable requirements), central production kitchens, large institutional food distribution operations.

Events and entertainment: stadiums, arenas, concert venues, convention centers, wedding venues, banquet halls, theme parks, festivals, event catering operations.

## 4. Industry editions (PROPOSED)

Investigate organizing CulinaryOS into configurable industry editions: COS Restaurant, COS Mobile, COS Hospitality, COS Healthcare, COS Senior Living, COS Education, COS Institutional, COS Events.

Editions must NOT become separate, independently maintained codebases. They share the same foundational platform while enabling industry-specific modules, configurations, interfaces, workflows, and permissions. An organization must be able to operate multiple industry configurations simultaneously. Example (owner directive): a hotel may operate restaurants, bars, room service, retail stores, event catering, housekeeping, and maintenance within one CulinaryOS organization.

## 5. Unified CulinaryOS Core (PROPOSED, evaluate against existing architecture)

The shared platform should eventually support reusable services for: organizations, properties, locations, facilities, buildings, departments, operational stations, users, employees, roles and permissions, customers, guests, residents, service locations, products, ingredients, inventory, purchasing, suppliers, assets, tasks, workflows, orders, service requests, notifications, reporting, analytics, scheduling, device management, hardware integration, auditing, security, local data processing, cloud synchronization, offline operation, backup and recovery.

Evaluate existing CulinaryOS architecture against these future requirements. Do not rewrite functioning systems simply to generalize their terminology. Where appropriate, establish extensible data models, interfaces, and module boundaries that allow future industry expansion without a complete architectural redesign.

## 6. Organization and location hierarchy (PROPOSED)

Investigate a configurable operational hierarchy: Organization, Region, Property or facility, Building, Floor, Department, Operational station, Service location, Device.

Not every organization requires every level. A food truck may require only an organization, a location, and several devices. A hospital may require multiple buildings, departments, kitchens, cafeterias, floors, and meal distribution locations. A resort may require guest rooms, restaurants, bars, retail shops, banquet facilities, housekeeping departments, and maintenance operations. The architecture must remain practical for small businesses while scaling to complex organizations.

Current constraint to respect (verified): Rust Stage 1 supports a single site UUID, no company or location hierarchy, no manager approval workflow, no entitlement checks. That is a Stage 1 limit, not a target architecture. See Section 13 for low-cost preparations.

## 7. Shared software module families (PROPOSED)

Investigate organizing capabilities into reusable, independently configurable module families, reusable across industry editions:

Foodservice: POS, online ordering, menus, recipes, ingredient management, food costing, kitchen display systems, production planning, preparation workflows, food safety, dietary meal fulfillment, catering, meal distribution.

Commerce: sales, checkout, billing, payments, retail, loyalty, promotions, customer accounts, gift cards, discounts, refunds.

Hospitality and property operations: reservations, guest profiles, check-in and checkout, room assignments, room availability, room status, room service, guest requests, housekeeping, laundry, amenities, event reservations, property reporting.

Facilities and maintenance: work orders, preventative maintenance, asset management, equipment monitoring, cleaning schedules, inspections, sanitation, environmental monitoring, supply management, service requests.

Institutional dietary operations: authorized dietary requirements, meal preferences, institutional menu planning, nutrition information, allergen information, therapeutic diet fulfillment, tray assembly, meal verification, meal delivery, batch production, food temperature monitoring. Clinical dietary decisions must originate from authorized professionals and appropriate external systems. CulinaryOS must not independently prescribe therapeutic diets.

Workforce: employee scheduling, time clocks, department assignments, task management, training, internal communication, operational checklists, maintenance requests, employee permissions.

Infrastructure and devices: device registration, local restaurant and facility servers, hardware compatibility, network configuration, firmware management, device monitoring, sensors, digital signage, peripheral integration, diagnostics, security, offline operation.

## 8. Hospitality expansion (PROPOSED, integration first)

For hotels, resorts, and other hospitality establishments, investigate future support for: property management, reservations, guest check-in and checkout, room status, guest room information, room service ordering, guest requests, housekeeping assignments, cleaning verification, linen inventory, laundry operations, maintenance dispatch, equipment monitoring, guest amenities, banquets, conferences, event catering, minibar inventory, gift shops, restaurant and bar operations, guest billing integration, multi-property reporting.

Initially prioritize integrations with established property management systems rather than attempting to immediately replace mature hotel software. Investigate interoperability with products such as Oracle OPERA, Mews, and Cloudbeds. A native CulinaryOS property management system may become a future product if market research and engineering feasibility justify it. Do not assume any API, partnership, or interoperability is available without verification (RESEARCH).

## 9. Healthcare and senior living expansion (PROPOSED, bounded)

Initially focus on institutional foodservice and nonclinical operational workflows. Potential capabilities: hospital cafeteria operations, resident dining, patient meal selection, approved dietary requirement synchronization, authorized allergy and dietary information, meal production, tray assembly, tray identification, meal verification, food distribution, meal cart coordination, food temperature monitoring, ingredient purchasing, inventory, sanitation, environmental services, housekeeping, laundry, facilities maintenance, staff assignments, activities and event information, non-emergency service requests.

Investigate integrations with established healthcare and institutional systems. Relevant competitors and integration candidates may include Computrition, CBORD, MealSuite, and appropriate electronic health record or senior living platforms. Do not assume their APIs, partnerships, or interoperability are available without verification (RESEARCH).

Mandatory healthcare boundaries (OWNER): CulinaryOS must not initially attempt to replace electronic health records, clinical decision-making systems, medication administration systems, clinical patient monitoring, life-support equipment, emergency nurse-call systems, medical devices, clinical dietary prescription systems, or emergency and life safety systems. A CulinaryOS resident service button must not be represented as an emergency nurse-call replacement. Research applicable HIPAA obligations, business associate agreements, healthcare security requirements, data retention, audit logging, access restrictions, and institutional regulations before implementing workflows involving protected health information. Clinical information must be limited to what is necessary for authorized operational functions. Do not claim healthcare or regulatory compliance without supporting evidence.

## 10. Data architecture and interoperability (PROPOSED, evaluate)

Review whether existing data models can support broader operational contexts. Avoid unnecessary assumptions such as: every organization is a restaurant, every location is a dining establishment, every service destination is a table, every order originates from a customer, every inventory item is an ingredient, every operational screen is a POS or KDS, every task belongs to a kitchen, every user is a restaurant employee.

Investigate more reusable domain concepts while preserving existing restaurant-specific behavior. Support configurable service destinations such as dining tables, guest rooms, resident rooms, authorized patient meal delivery locations, pickup counters, departments, event spaces, buildings, and production stations. Keep industry-specific entities and safety rules appropriately separated. Do not force all workflows into one overly generic data model if doing so would reduce correctness or maintainability.

## 11. Security and organizational isolation (PROPOSED, investigate)

Future expansion must account for different organizational and regulatory requirements. Investigate: tenant isolation, property-level permissions, department-level permissions, role-based access, industry-specific access policies, sensitive information separation, encryption, device identity, secure provisioning, audit logging, data retention, backup and recovery, secure firmware updates, network segmentation, integration authentication, organizational data ownership.

Healthcare, hospitality, education, and institutional data may have different privacy and legal obligations. Do not mix sensitive patient, guest, employee, or student information into unrestricted shared operational systems. Existing verified baseline: per-device credentials, role and station scoped authorization, and the held cross-tenant denial gate from Rust Stage 1. Those must be preserved and extended, not re-implemented per edition.

## 12. Hardware portfolio (OWNER: 13 preserved, 7 proposed)

### 12.1 Preserved packages 1 to 13 (OWNER)

Preserve the existing 13 CulinaryOS hardware packages: 1. COS Connect (local infrastructure, networking, hardware connectivity). 2. COS Table (digital tabletop devices). 3. COS Mount (custom stands, housings, mounting systems, accessories). 4. COS Kitchen (kitchen displays, bump bars, timers, production equipment). 5. COS Register (POS stations, checkout equipment). 6. COS Display (digital signage, information displays). 7. COS Sense (temperature and environmental monitoring). 8. COS Inventory (inventory, labeling, scanning, preparation equipment). 9. COS Mobile (mobile and food truck infrastructure). 10. COS Service (customer service and dining-room devices). 11. COS Staff (employee and management equipment). 12. COS Self-Service (ordering kiosks, customer-operated stations). 13. COS Equipment (equipment monitoring, commercial appliance integration).

Note: package names above are as stated in the owner directive. The existing peripheral BOM in `HARDWARE.md` and the portfolio in `docs/hardware/` describe device classes and the Model 1 program; reconciling package names against those artifacts is an open verification item, not a reason to rename anything now.

### 12.2 Proposed future packages 14 to 20 (PROPOSED, NOT approved manufacturing)

Investigate adding seven future packages. Record all proposed devices below WITHOUT treating them as approved manufacturing projects. No device below is approved to manufacture, prototype for production, or sell on the basis of this document.

Package 14, COS Room (guest, resident, and room technology): electronic room numbers, digital door signs, guest information displays, room service tablets, bedside information displays, Do Not Disturb indicators, housekeeping status panels, non-emergency guest service buttons, room environmental monitors, in-room television controllers, guest information kiosks, room-specific digital menus. Reuse COS Table, COS Display, COS Sense, and COS Service hardware where possible. Purchase and integrate commercial thermostats, smart locks, and safety-critical equipment rather than manufacturing them.

Package 15, COS Facility (housekeeping, cleaning, maintenance, facility operations): housekeeping workstations, cleaning status panels, maintenance request buttons, inspection terminals, cleaning cart tablet mounts, restroom service request buttons, electronic cleaning checklists, supply cabinet monitoring, water leak detectors, environmental sensors, facility equipment gateways, asset identification tags, maintenance status displays. Integrate existing building management and life safety systems through approved interfaces where appropriate.

Package 16, COS Dietary (institutional food production and meal distribution): dietary workstations, tray assembly displays, tray verification stations, barcode verification devices, commercial label printer integration, portion weighing workstations, meal cart displays, electronic tray identification tags, food holding temperature monitors, meal delivery terminals, nutrition information displays, institutional production dashboards. Reuse POS, KDS, inventory, display, sensor, and mounting platforms. Clinical and dietary verification requirements must be independently reviewed before deployment in healthcare settings.

Package 17, COS Linen (laundry, linen, uniform, textile management): laundry workstations, linen inventory stations, commercial RFID reader integration, barcode scanning stations, electronic storage labels, laundry cart displays, uniform checkout stations, linen delivery terminals, laundry equipment monitoring. Use existing commercial readers, washers, dryers, and industrial equipment. Develop software, mounting solutions, controllers, and integrations only where they provide a meaningful benefit.

Package 18, COS Access (integration with commercial access-control systems): guest room access, employee access cards, commercial smart locks, locker management, equipment checkout, authorized restricted-area access, access event logging. Use established commercial security hardware. Do not manufacture original security-critical door locks, emergency exit controllers, or life safety systems.

Package 19, COS Dispatch (internal service request and task coordination): reusable dispatch platform inspired by the existing KDS architecture. Workflows: room service delivery, housekeeping dispatch, maintenance requests, meal delivery, laundry distribution, supply replenishment, guest service requests, nonclinical staff assistance, internal equipment transportation, catering delivery, facility task assignments. Hardware: dispatch displays, staff handheld devices, physical bump bars, notification beacons, task confirmation buttons, department workstations, portable service terminals. Investigate whether the existing KDS event and task processing architecture can be generalized without compromising foodservice workflows.

Package 20, COS Event (portable and temporary hospitality infrastructure): portable POS stations, temporary network installation kits, portable local servers, portable digital signage, event check-in terminals, catering production displays, mobile ordering stations, portable notification devices, equipment transport cases, temporary service stations, modular concession installations. Reuse COS Mobile, Register, Kitchen, Display, and Mount hardware wherever possible.

### 12.3 Hardware reuse requirements (OWNER)

The expansion must not create dozens of unnecessary independent hardware platforms. Continue using shared engineering foundations: COS Micro (embedded microcontroller devices, sensors, timers, buttons, low-power displays), COS Display (embedded computers, Android devices, signage players, display applications), COS Compute (professional POS systems, touchscreens, workstations, high-performance terminals), COS Edge (local servers, gateways, synchronization, infrastructure), COS Mount (reusable enclosures, stands, adapters, brackets, equipment mounting systems). Develop additional shared platforms only when technical requirements justify them.

Cross-industry reuse examples (PROPOSED): restaurant table tent to hotel room service display, e-paper table number to electronic hotel room number, kitchen display to housekeeping dispatch display, KDS bump bar to department task completion controller, restaurant temperature monitor to institutional food storage monitor, restaurant service button to non-emergency hotel guest service button, restaurant inventory terminal to linen and facility supply inventory, digital menu controller to hotel information and institutional signage, POS workstation to host desk or department workstation, Edge Hub to local facility operations server. Prefer different software modes and modular accessories over unnecessary new electronic designs.

### 12.4 Manufacturing strategy (OWNER, preserve)

Preserve the established build-versus-buy strategy. Manufacture original devices when justified: electronic table tents, room information displays, timers, physical control panels, low-voltage sensors, non-emergency service buttons, electronic labels, notification devices, custom enclosures, mechanical accessories. Assemble systems using proven commercial components: POS stations, KDS terminals, local servers, institutional workstations, guest information terminals, digital signage controllers, inventory stations, dispatch stations. Purchase and integrate commercial equipment: printers, scanners, payment terminals, routers, network switches, Wi-Fi access points, cellular networking equipment, UPS equipment, touchscreens, commercial televisions, RFID readers, commercial scales, smart locks, commercial thermostats, laundry equipment, industrial controllers, safety-critical systems. Every original product must provide a measurable or clearly demonstrable benefit. Do not manufacture equipment simply because it is possible.

### 12.5 Engineering documentation requirements (OWNER, for approved custom hardware)

All approved custom hardware follows the established CulinaryOS engineering standards. Required artifacts where applicable: editable parametric CAD, individual component models, full assemblies, exploded assemblies, STEP files, STL files, 3MF files, mechanical drawings, electrical schematics, PCB source files, wiring diagrams, bills of materials, assembly instructions, manufacturing instructions, firmware, integration contracts, validation records, service and repair documentation. Use the established CulinaryOS blueprint appearance: dark charcoal background, white technical linework, safety-orange callouts, numbered components, clear dimensions, professional title blocks, exploded assembly views, illustrated construction steps. Only use real product photographs, verified manufacturer drawings, original CulinaryOS drafts, actual CAD-derived renders, or physical prototype photographs. Do not use generic industrial inspiration images or present generated product imagery as validated engineering.

## 13. Architecture decisions that could block expansion, and low-cost preparations (RECOMMENDATION)

The following are AI recommendations for the owner and for Codex and Antigravity to evaluate during current development. They are not owner decisions and they authorize no rewrite. Each preparation is intended to cost little or nothing during Phase 1 work already in progress.

A. Single-site assumption in Rust Stage 1. Risk: new Rust records and APIs assume one site UUID, which would make Region, Property, Building, and Department levels a later redesign. Preparation: keep tenant and site identifiers on every new record and API payload, even while only one site exists. Do not hardcode a single site in new code paths. Do not build the hierarchy now.

B. Restaurant-only naming in the existing domain. Risk: Organization to Restaurant, tableId, and kitchen-only task language would force renames later. Preparation: do NOT rename existing fields or rewrite functioning systems. In NEW Rust models only, prefer service destination and operational station concepts alongside the existing table concept, and keep destination and origin as extensible string codes rather than closed enums. Preserve existing restaurant behavior exactly.

C. KDS treated as kitchen-only. Risk: a kitchen-specific event core cannot be reused for dispatch, housekeeping, or meal delivery. Preparation: keep the KDS event, receipt, and state-transition core free of foodservice-specific rules, and keep foodservice rules in a kitchen layer above it. This is the same separation that would let COS Dispatch reuse the architecture without compromising foodservice workflows. Evaluate, do not refactor working KDS code to prove it.

D. Device identity tied to one station type. Risk: per-device credentials scoped only to KDS stations would not cover room, facility, dietary, or dispatch stations. Preparation: keep the Stage 1 credential scope model (site, role, station) and keep station type extensible. No new device platform is needed for this.

E. Money, tenant, and duplicate-effect gates duplicated per module. Risk: each new edition re-implements conservation and isolation differently. Preparation: keep integer cents, cross-tenant denial, receipt-backed replay, and audit logging in the shared core, and require new modules to use them rather than copying them.

F. Sensitive data mixed into operational records. Risk: patient, guest, resident, employee, or student identifiers in KDS, order, or dispatch records would create privacy and regulatory exposure before any HIPAA or institutional research is done. Preparation: keep operational records free of clinical and other sensitive identifiers. No PHI flows until the Section 9 research is complete and the owner approves a bounded workflow.

G. Assumed integrations. Risk: building against assumed OPERA, Mews, Cloudbeds, Computrition, CBORD, MealSuite, or EHR APIs that do not exist or are not available. Preparation: no integration code until the research register (Section 15) records a verified API, partnership path, or sandbox. Research first, code second.

H. Terminology generalization by rewrite. Risk: a generalization rewrite would stall Phase 1. Preparation: none. The directive explicitly forbids rewriting functioning systems simply to generalize terminology. New code follows B and C above; old code stays.

## 14. Future commercial strategy (PROPOSED)

Retain established principles (OWNER): accessible core software, fair hosted service pricing, modular functionality, customer ownership of equipment, compatibility with existing hardware, optional assembled COS equipment, DIY hardware options where appropriate, repairability, reduced vendor lock-in, optional installation and support services. Investigate industry-specific commercial packages (PROPOSED): COS Restaurant Starter, COS Food Truck, COS Quick Service, COS Full Service, COS Kitchen Pro, COS Catering, COS Hotel Foodservice, COS Hotel Operations, COS Senior Living Dining, COS Healthcare Foodservice, COS Education Dining, COS Institutional Production, COS Events, COS Enterprise. Do not require a customer to purchase functionality or equipment irrelevant to its operations. No pricing in this document is approved.

## 15. Development phases (OWNER order, PROPOSED contents)

Phase 1, current foundation: Section 2. Do not delay for hotel or healthcare functionality. Phase 2, adjacent hospitality expansion, investigate: catering, event venues, banquet operations, hotel restaurants, hotel bars, room service, guest information displays, existing property management system integrations. Phase 3, institutional foodservice, investigate: senior living dining, assisted living dining, institutional production kitchens, corporate dining, school cafeterias, university dining, large-scale meal production, meal distribution, authorized dietary workflows. Phase 4, broader property and facility operations, investigate: housekeeping, laundry, maintenance, guest service dispatch, facility tasks, room information systems, asset management, property operations, multi-department coordination. Phase 5, healthcare foodservice and enterprise operations, investigate: hospital dietary operations, patient meal fulfillment, validated healthcare integrations, institutional meal verification, multi-facility deployments, enterprise security, advanced compliance requirements, large-scale organizational management. Phase 6, advanced hospitality ecosystem, evaluate: native property management, enterprise facility operations, advanced commercial equipment integrations, large-scale hospitality groups, additional related industries. Expansion phases must be based on verified demand, existing platform maturity, available resources, engineering feasibility, and regulatory readiness.

## 16. Research program (RESEARCH, not commitments)

Conduct future research into: hospitality technology markets, restaurant technology markets, hotel property management systems, senior living dining systems, hospital foodservice systems, institutional meal production, education dining technology, housekeeping software, maintenance management, facility management, commercial hardware, industry interoperability standards, applicable regulations, market gaps, competitor strengths and weaknesses, integration opportunities, hardware manufacturing feasibility, business and support requirements. Distinguish verified research from proposed future opportunities. Do not assume every market or proposed feature is commercially viable.

Research register (to be filled only with verified findings, with source and date):

| Topic | Status | Verified finding | Source and date |
|---|---|---|---|
| Oracle OPERA interoperability | Not started | None | None |
| Mews interoperability | Not started | None | None |
| Cloudbeds interoperability | Not started | None | None |
| Computrition / CBORD / MealSuite interoperability | Not started | None | None |
| EHR / senior living platform interoperability | Not started | None | None |
| HIPAA obligations, BAAs, retention, audit, access | Not started | None | None |
| Healthcare / institutional regulations by setting | Not started | None | None |
| Hospitality, senior living, education market demand | Not started | None | None |

## 17. Industry expansion register

| Item | Status | Phase | Evidence needed before build |
|---|---|---|---|
| COS Restaurant, COS Mobile (current platform) | Current | 1 | None, in progress |
| Catering, events, hotel foodservice, PMS integrations | Proposed | 2 | Verified demand, verified PMS API or sandbox |
| Senior living / institutional dining, dietary workflows | Proposed | 3 | Verified demand, dietary workflow review, regulatory research |
| Housekeeping, laundry, maintenance, dispatch, room systems | Proposed | 4 | Verified demand, reuse proof for KDS and device platforms |
| Hospital dietary, patient meal fulfillment, validated healthcare integrations | Proposed | 5 | HIPAA and regulatory research complete, verified integration, clinical review |
| Native PMS, enterprise facility operations | Proposed | 6 | Market research, engineering feasibility, Phase 2 to 5 maturity |
| Hardware packages 14 to 20 and all listed devices | Proposed, NOT approved to manufacture | 2 to 6 | Reuse proof, build-vs-buy case, measurable benefit, owner approval per device |
| Clinical systems, EHR replacement, nurse-call, life safety | Excluded, do not build | None | None, see Section 9 |

## 18. Documentation map (no duplicate docs created by this directive)

The owner directive listed thirteen document equivalents. They are mapped here to existing or single-source locations instead of being created as thirteen separate files. Split a section into its own document only when its content outgrows this document and the owner approves the split.

CULINARYOS_LONG_TERM_VISION.md: this document. INDUSTRY_EXPANSION_ROADMAP.md: Sections 3, 4, 15, and 17 of this document. PLATFORM_ARCHITECTURE.md: Sections 5, 6, 10, 11, and 13 of this document, plus `docs/ARCHITECTURE.md`, `docs/NATIVE_PLATFORM_PLAN.md`, and `docs/RUST_REBUILD_PLAN.md` for current architecture. SOFTWARE_MODULE_CATALOG.md: Section 7 of this document. HARDWARE_PACKAGE_CATALOG.md: Section 12 of this document, plus `docs/HARDWARE_BOM.md`, `docs/HARDWARE_BOM_MATRIX.md`, and `docs/hardware/` for current hardware. INDUSTRY_COMPATIBILITY_MATRIX.md: Sections 3, 4, and 17 of this document, to be filled only with verified compatibility findings. FUTURE_HARDWARE_BACKLOG.md: Section 12.2 of this document. BUILD_VS_BUY_STRATEGY.md: Sections 12.4 and 12.5 of this document. HOSPITALITY_INTEGRATION_RESEARCH.md: Sections 8 and 16 of this document. HEALTHCARE_BOUNDARIES.md: Section 9 of this document. REGULATORY_RESEARCH_REGISTER.md: Sections 9 and 16 of this document. ARCHITECTURE_DECISIONS.md: Section 13 of this document; record owner decisions here as they are made, with date and source. DEVELOPMENT_PRIORITIES.md: Sections 2 and 15 of this document, plus the existing release and execution plans for current work.

## 19. Immediate assignment, status

Owner assignment from the 2026-11-24 directive, with status at the time this document was filed: (1) Review current architecture and project documentation: done for the purpose of this document from `docs/ARCHITECTURE.md`, `docs/NATIVE_PLATFORM_PLAN.md`, `docs/RUST_REBUILD_PLAN.md`, `docs/HARDWARE_BOM.md`, `HARDWARE.md`, `docs/hardware/`, and verified Stage 1 and 104 reports; a deeper architecture review by Codex and Antigravity remains open. (2) Recover previous decisions and long-term plans: done from memory, verified reports, and the docs above; no separate recovery pass was run. (3) Document the expanded vision: this document. (4) Identify blocking architectural decisions: Section 13. (5) Recommend low-cost preparations: Section 13. (6) Identify reusable modules: Sections 5, 7, 12.3, and 13. (7) Establish the expansion register: Section 17. (8) Update the hardware portfolio to recognize seven proposed packages: Section 12.2, recorded as proposed only. (9) Record proposed devices without treating them as approved manufacturing: Section 12.2. (10) Separate current, future, research, and deferred: throughout, by status label. (11) Dependencies, risks, regulatory requirements: Sections 9, 11, 13, 15, and 16. (12) Preserve current priorities: Section 2 and Section 15. (13) Share with project agents: this document lives in `docs/` in the repo, the location Codex and Antigravity already work from; a read-only notice to the available Codex seat is the sharing step, with no code changes requested. (14) No redundant repositories, services, or orchestration platforms created: none created by this document. (15) Continue current implementation work: unchanged, see Section 2.

Open items for the owner: confirm the Section 13 preparations are acceptable as guidance for new code (no rewrite authorized); confirm whether the native PMS and healthcare work stays in research only until Phase 2 and Phase 5 triggers are met; confirm the package-name reconciliation item in Section 12.1.
