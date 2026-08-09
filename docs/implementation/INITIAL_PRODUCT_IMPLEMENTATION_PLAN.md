# MetricGraph Initial Product Implementation Plan

> **Status:** Delivered baseline and historical implementation record. Current product direction for live DAX, INFO metadata, SemPy, AI providers, generated documentation/Skill/MCP artifacts, and simulation is defined in the [white paper](../WHITEPAPER.md) and [enterprise execution plan](ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md). Requirements in this file such as the former multi-renderer graph plan do not override the current 3D-only product.

## Objective

Deliver one production-shaped vertical slice that runs locally with deterministic synthetic data, exposes a configuration-ready read-only Microsoft Fabric connector, and proves workspace onboarding, scanning, classification, reconciliation, KPI governance, sandbox lifecycle, graph projection/query, and accessible business workflows.

The relational registry is authoritative. Graph data is a rebuildable projection. Fabric APIs are capability providers, not domain-model dependencies. No business fact rows are collected or stored.

## Delivery architecture

### Repository and runtime

- TypeScript npm-workspace monorepo on the current LTS Node runtime.
- `apps/studio`: React, Vite, Fluent UI React v9, React Router, TanStack Query, React Three Fiber/Three.js, and a true orthographic 2D renderer.
- `apps/api`: Fastify HTTP service with Zod-backed OpenAPI, registry/workflow endpoints, graph queries, connector orchestration, and development authentication.
- `apps/worker`: database-backed scan, retry, classification, graph projection, and sandbox-expiry jobs. PostgreSQL row locking is the initial queue; Redis is not required.
- `packages/contracts`: canonical schemas, API request/response types, and OpenAPI generation.
- `packages/domain`: KPI, contract-version, projection, variant, scope, binding, sandbox, approval, audit, and temporal-resolution rules.
- `packages/fabric-connector`: replaceable capability providers, synthetic provider, Entra client-credential/managed-identity token support, Fabric/Power BI REST clients, pagination, LRO polling, throttling, redaction, and coverage reporting.
- `packages/classification`: deterministic explainable measure-role classifier.
- `packages/reconciliation`: normalized formula, name, dependency, and context comparison.
- `packages/graph`: deterministic projection plus bounded neighborhood, reachability, blast radius, path, component, topological-order, cycle, and temporal queries.
- `packages/ui`: design tokens and shared business components.
- `packages/test-fixtures`: deterministic multi-workspace Fabric/Power BI estate with partial coverage and external boundaries.
- PostgreSQL schema and SQL migrations in `db/`; Docker Compose and local scripts in `deploy/local/`.

### Persistence

- Model every required entity from the execution specification with stable UUID/string source identities, source snapshots, provenance, confidence, evidence/coverage state, first/last observed time, parser/API version, and audit fields.
- Represent valid time and system time on KPI contract versions and governed variants.
- Use immutable approved contract-version records and fail-closed overlap/precedence validation.
- Persist database-backed jobs with stage, attempts, lease, retry time, cancellation, watermarks, error details, and resumability.
- Store graph nodes/edges as a projection with source record/version and checkpoint. Rebuild from authoritative records and observations.
- Do not create fact-row tables, query result caches containing business data, or unrestricted raw-token logs.

### API and trust boundaries

- Development auth is explicit and fixture-only; enterprise auth validates Entra bearer tokens and application roles.
- Browser calls MetricGraph APIs only. Tenant credentials remain server-side.
- Roles: viewer, steward, business owner, technical reviewer, approver, administrator.
- Human-only actions: KPI approval, conflict decision, variant precedence, sandbox promotion, and publication.
- Fabric endorsement, KPI approval, implementation conformance, technical validation, ontology linkage, and AI readiness remain separate fields and UI badges.

## Current Microsoft capability decisions

Implementation-time verification: 2026-08-04.

1. Workspace directory uses `GET https://api.fabric.microsoft.com/v1/workspaces`, follows `continuationToken`/`continuationUri`, requests `Workspace.Read.All`, and supports user, service-principal, or managed-identity callers.
2. Broad inventory uses the Power BI Admin Scanner sequence: modified workspaces, `workspaces/getInfo`, scan-status polling, and scan-result retrieval. Batches contain at most 100 workspace IDs, no more than 16 scans run simultaneously, and polling respects the documented 30–60 second guidance.
3. Scanner service-principal mode requires the read-only Admin API tenant setting plus detailed-metadata and DAX/mashup enhancement settings. The app registration used for this service-principal path must not carry Power BI admin-consent-required permissions.
4. Fabric report `getDefinition` is an optional enrichment provider because it currently requires read and write item permission, uses an LRO contract, can return `429` with `Retry-After`, and is blocked for encrypted sensitivity labels.
5. Fabric semantic-model `getDefinition` is also optional for the same least-privilege reason. Broad read-only scanner metadata remains the primary semantic source.
6. PBIR/Git and approved specialist exports are replaceable visual-usage providers. Missing enrichment produces explicit partial/unknown coverage and never means “not a KPI.”
7. Fabric Graph has a preview GQL query API. The initial portable product uses the relational graph projection; a Fabric Graph provider boundary is documented and feature-flagged rather than made mandatory.
8. Fabric Apps/Rayfin is preview, tenant/capacity/region dependent, and supports static React hosting. The initial PR provides a documented adapter/package boundary and portable Azure/container profile; it will not claim a tested Fabric App deployment without an authorized Fabric workspace.

Official sources:

- <https://learn.microsoft.com/en-us/rest/api/fabric/core/workspaces/list-workspaces>
- <https://learn.microsoft.com/en-us/fabric/governance/metadata-scanning-run>
- <https://learn.microsoft.com/en-us/fabric/admin/metadata-scanning-setup>
- <https://learn.microsoft.com/en-us/rest/api/fabric/report/items/get-report-definition>
- <https://learn.microsoft.com/en-us/rest/api/fabric/semanticmodel/items/get-semantic-model-definition>
- <https://learn.microsoft.com/en-us/rest/api/fabric/articles/long-running-operation>
- <https://learn.microsoft.com/en-us/power-bi/developer/projects/projects-report>
- <https://learn.microsoft.com/en-us/fabric/graph/gql-query-api>
- <https://learn.microsoft.com/en-us/fabric/apps/overview>
- <https://learn.microsoft.com/en-us/fabric/apps/hosting>

## Milestones and gates

### Milestone 1 — Foundation

- Scaffold workspaces, shared configuration, CI-thrift local gate, database, migrations, fixture estate, auth modes, API/OpenAPI foundation, and Docker Compose.
- Preserve the canonical design package and validate its relative links.
- Implement the complete required schema and repository layer.
- Gate: format, lint, type-check, unit tests, migration up/down, repository integration tests, and deterministic seed pass.

### Milestone 2 — Fabric scope and scanning

- Implement exact-name workspace resolution, duplicate disambiguation, inaccessible/not-found states, stable ID scope persistence, rename stability, and audited revisions.
- Implement every named provider interface plus synthetic and real Microsoft providers.
- Implement pagination, scanner batching, LRO polling, `Retry-After`, exponential backoff with jitter, partial results, resumability, cancellation, idempotent upserts, snapshots, hashes, and watermarks.
- Inventory every accessible semantic model, report, and measure or store a specific error. Treat external models as bounded evidence only.
- Gate: contract tests for pagination, throttling, ambiguity, permissions, partial coverage, external models, resume, cancellation, and redaction.

### Milestone 3 — Governance and graph core

- Implement explainable deterministic classification and every required class/evidence link.
- Implement reconciliation cases for exact, normalized, name/formula conflict, near duplicate, projection, and helper relationships.
- Implement KPI concept/version/projection/slice/variant/binding/approval workflows, valid/system time, overlap detection, fail-closed precedence, and immutable approvals.
- Implement sandbox TTL, expiry, archive/dispose, and promotion to governed draft only.
- Build deterministic graph projection and all required algorithms with provenance-rich edges and relational fallback behavior.
- Gate: domain/algorithm tests with at least 80% statement and branch coverage for deterministic core packages.

### Milestone 4 — Business UI

- Build every required route and navigation destination with realistic fixture-backed workflows, not static screenshots.
- Implement business-first KPI records, review/reconciliation, approval readiness, sandbox lifecycle, governance health, and Connections onboarding/progress/error states.
- Implement the five graph lenses, synchronized 3D, true 2D, relationship table, inspector, explanation paths, focus/fit/reset/upstream/downstream/clear controls, deterministic bounded layouts, and reduced motion.
- Use camera-facing sprites or screen-space overlays so glyphs, node labels, badges, tooltips, and edge labels remain horizontal after orbit. Enforce drag-versus-click threshold and bounded orbit angles.
- Gate: component/a11y tests plus Playwright desktop, keyboard, reduced-motion, 2D/table, partial-coverage, and graph-orbit screenshot evidence.

### Milestone 5 — Hardening and handoff

- Complete Docker/local/Azure/Fabric-profile documentation, administrator prerequisites, onboarding guide, scan runbook, API docs, threat model, security assumptions, demo script, and screenshots.
- Add dependency audit, secret scan, SBOM generation, import sanitization, and secret-safe logging verification.
- Run performance checks against a synthetic estate large enough to exercise pagination and graph reduction.
- State live Fabric validation as pending unless authorized tenant credentials are actually present and a bounded read-only smoke test runs.
- Gate: the documented local gate is fully green and the working tree contains no credentials, fact data, revision-history noise, copied prototype source, or unlicensed material.

## Risk register

| Risk | Required mitigation |
|---|---|
| Fabric report/semantic definitions require write permission | Keep them optional, separately governed capability providers; prefer Admin Scanner and PBIR/Git; surface coverage gaps. |
| Admin Scanner identity can see tenant-wide metadata | Persist only explicit scope IDs and bounded dependencies; document tenant risk; audit scope and scans; keep metadata-only storage. |
| API/preview capability drift | Capability registry, feature flags, versioned parsers, contract fixtures, provider interfaces, and implementation-date source links. |
| Graph UI becomes decorative or inaccessible | Ship algorithms and task queries first; bounded neighborhoods; true 2D and relationship table; graph failure never blocks registry workflows. |
| Variant or version ambiguity | Valid/system time, explicit changed clauses, precedence, overlap checks, and fail-closed resolution. |
| Synthetic demo overstates integration readiness | Distinct fixture/real provider banners; never label fixture evidence as live; final report explicitly states tenant-test status. |
| Scope exceeds one practical PR | Preserve full vertical workflow while keeping integrations provider-shaped and portable; do not implement non-goals or production write-back. |
| Hosted CI waste | Complete and record the full local gate before the single batched push; do not use hosted CI for debugging. |

## Final acceptance checklist

- Locally runnable product and deterministic synthetic end-to-end journey.
- Configuration-ready read-only Fabric provider with official endpoints and honest untested-live status where applicable.
- Stable workspace-ID scope, complete-or-explicit-error inventory, visual coverage semantics, retry/cancel/resume, and audited scope changes.
- Explainable classification that distinguishes measures, candidates, projections, comparisons, helpers, and unresolved objects.
- Working KPI concepts, immutable versions, projections, slices, variants, bindings, approvals, sandbox lifecycle, and temporal resolution.
- Rebuildable graph projection plus impact, path, dependency, component, topological, cycle, and bounded-neighborhood behavior.
- Polished required screens with keyboard, reduced-motion, high-contrast-compatible, 2D, and relationship-table alternatives.
- Automated orientation evidence shows labels and glyphs remain screen-aligned after orbit/drag.
- Tests, coverage, build, format, lint, type-check, migration, dependency, secret, SBOM, accessibility, and visual checks pass.
- All commits, push/PR actions, and merge actions use `cz1993`; no co-author trailers or other GitHub identities.
- Independent Sol review records design, architecture, security, testing, and rendered-UI findings before the single PR is merged.
