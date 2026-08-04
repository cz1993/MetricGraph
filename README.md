# MetricGraph

MetricGraph is a business-facing KPI discovery, reconciliation, governance, experimentation, and impact-intelligence application for Microsoft Fabric and Power BI estates. It treats measures as technical evidence—not automatic KPI truth—and keeps the relational registry authoritative while projecting a rebuildable graph for explanation and impact traversal.

The initial product runs end to end with a deterministic synthetic estate and includes a configuration-ready, metadata-only Microsoft Fabric connector. Live tenant validation is pending authorized credentials; no live Fabric test is claimed by this repository.

## Run the product

Prerequisites: Node.js 22 or newer and npm 11 or newer. PostgreSQL 17 is needed only for the persistent worker profile; the complete demo uses an in-memory registry.

```bash
npm install
npm run dev:demo
```

Open [http://127.0.0.1:4311](http://127.0.0.1:4311). The API runs on port `4310`; OpenAPI UI is at [http://127.0.0.1:4310/documentation](http://127.0.0.1:4310/documentation).

For PostgreSQL-backed jobs:

```bash
docker compose -f deploy/local/docker-compose.yml up -d
# Set DATABASE_URL from an ignored local environment file or secret injection.
npm run db:migrate
METRICGRAPH_DEMO_MODE=false npm run dev
```

Demo mode intentionally uses the in-memory registry. With demo mode disabled and `DATABASE_URL` set, the API and worker share the PostgreSQL registry; the worker leases resumable 100-workspace batches and idempotently persists snapshots, workspace/model/report/measure/dimension inventory, dependency evidence, optional report visual-field usage, classifications, review cases, coverage, and the rebuildable graph projection. Docker was not available in the implementation environment, so the Compose runtime itself remains operator-verification pending. The same SQL migrations, upgrade path, worker writes, and runtime reads are exercised with PGlite in automated integration tests. See [Enterprise validation remediation](docs/implementation/ENTERPRISE_VALIDATION_REMEDIATION.md) for the post-deployment corrections and verification boundary.

## What is implemented

- Stable workspace-name resolution with duplicate disambiguation, access/capability preflight, audited stable-ID scope creation, and asynchronous scan progress.
- Synthetic and real replaceable Fabric providers for workspace directory, Admin Scanner inventory, report/semantic definitions, PBIR visual usage, endorsements, lineage, and capability state.
- Entra client-credential and managed-identity token providers, throttling, pagination, `Retry-After`, LRO polling, secret-safe logging, and explicit coverage gaps.
- The complete relational registry schema and repository, temporal KPI contracts/variants, immutable approvals, sandbox trust boundaries, classifications, reconciliation cases, audit history, and database-backed resumable job leases.
- Deterministic classification and reconciliation with human-readable evidence; no opaque model makes governance decisions.
- Bounded graph queries, reachability, blast radius, shortest explanation path, connected components, topological ordering, and cycle detection.
- A responsive Fluent UI business application with dark/light themes, KPI catalog/record, review workbench, sandbox, health, connections, and synchronized 2D/3D/table graph views.
- Keyboard navigation, visible focus, reduced motion, screen-aligned 3D labels, bounded orbit, drag/click separation, and axe-checked WCAG 2.2 AA primary shell.

## Architecture

```text
Studio (React + Fluent UI) -> Fastify API -> relational registry
                                           -> Fabric capability providers
Worker -> PostgreSQL leased scan jobs      -> graph projection
```

| Area                            | Location                                             |
| ------------------------------- | ---------------------------------------------------- |
| Business web app                | `apps/studio`                                        |
| API and local workflow state    | `apps/api`                                           |
| Database-backed worker          | `apps/worker`                                        |
| Canonical contracts and schemas | `packages/contracts`                                 |
| Governance and temporal rules   | `packages/domain`                                    |
| Fabric providers                | `packages/fabric-connector`                          |
| Classification/reconciliation   | `packages/classification`, `packages/reconciliation` |
| Graph algorithms                | `packages/graph`                                     |
| Deterministic estate            | `packages/test-fixtures`                             |
| PostgreSQL migrations           | `db/migrations`                                      |

The canonical product and design decisions remain under `docs/product-design`, `docs/ui-ux`, `docs/integrations`, and `docs/architecture`.

## Configuration

Copy `.env.example` to `.env` and fill values through an approved secret mechanism. Never commit the populated file.

- `METRICGRAPH_FABRIC_PROVIDER=synthetic` is the local default.
- Set `METRICGRAPH_FABRIC_PROVIDER=fabric` plus either Entra client credentials or managed identity variables to activate Microsoft providers.
- `METRICGRAPH_AUTH_MODE=development` grants the explicit local actor every role. Use enterprise mode only with configured Entra issuer/audience values.
- Optional definition providers remain feature-flagged because current Fabric definition APIs require item read/write permission and can be blocked by sensitivity labels.

See [Fabric administrator prerequisites](docs/operations/FABRIC_ADMIN_PREREQUISITES.md) and [workspace onboarding](docs/operations/WORKSPACE_SCOPE_ONBOARDING.md).

## Quality gates

```bash
npm run check
npm run test:e2e
npm run db:verify
npm run verify:secrets
npm audit --audit-level=high
mkdir -p artifacts && npm run sbom
```

The deterministic domain packages enforce at least 80% statement, branch, function, and line coverage. Browser tests cover catalog, onboarding/scan completion, reconciliation, sandbox promotion, graph 2D/3D/table behavior, post-orbit horizontal labels, axe accessibility, keyboard entry, reduced motion, and mobile layout.

Primary visual evidence:

- [Overview](output/playwright/overview-dark.png)
- [2D Graph Explorer](output/playwright/graph-2d-dark.png)
- [Graph after 3D orbit](output/playwright/graph-after-orbit.png)
- [Completed workspace scan](output/playwright/connections-complete.png)
- [Mobile overview](output/playwright/overview-mobile.png)

## Security boundary

MetricGraph stores metadata and governance evidence, never business fact rows. The initial connector is read-only toward production Fabric/Power BI content. It has no DAX, report, semantic-model, certification, endorsement, deletion, or deployment write-back. Human action is required for review decisions, approvals, variant precedence, sandbox promotion, and publication.

Read [SECURITY.md](SECURITY.md) and the [threat model](docs/security/THREAT_MODEL.md) before enterprise deployment.

## Operations and demo

- [End-to-end demo script](docs/DEMO_SCRIPT.md)
- [Scan failure and retry runbook](docs/operations/SCAN_FAILURE_AND_RETRY.md)
- [API guide](docs/api/README.md) and generated [OpenAPI document](docs/api/openapi.json)
- [Azure deployment boundary](deploy/azure/README.md)
- [Fabric hosting profile boundary](deploy/fabric/README.md)
