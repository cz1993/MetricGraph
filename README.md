# MetricGraph

In [MetricGraph Studio](docs/implementation/UI_UX_REMASTER_EXECUTION_PLAN.md), use **Overview** to open conflicts, **KPI Catalog** to verify definitions and **Report Designer** to prepare a draft. Press Command or Control plus K to search. Use the help button for review and export guidance.

Studio starts with your device’s light or dark appearance unless you have already picked one. Use the sun or moon in the toolbar to switch. The choice applies to every page and both graph views. It stays in this browser when storage is available. Manrope and the diagram artwork ship with Studio.

MetricGraph is a business-facing KPI discovery, reconciliation, governance, experimentation, and impact-intelligence application for Microsoft Fabric and Power BI estates. It treats measures as technical evidence—not automatic KPI truth—and keeps the relational registry authoritative while projecting a rebuildable graph for explanation and impact traversal.

The initial product runs end to end with a deterministic synthetic estate and includes a configuration-ready, metadata-only Microsoft Fabric connector. Live tenant validation is pending authorized credentials; no live Fabric test is claimed by this repository.

The enterprise increment is now in implementation. Its delivered foundation models the four trust planes, fixes interactive Power BI queries to a delegated-user identity policy, provides an MSAL-backed OBO broker boundary, exposes scope-bound capability diagnostics, and persists identity/capability contracts. It now also includes a disabled-by-default AI-provider harness and a query-scoped DAX preview flow: users may describe a variant when an approved provider is configured or paste mature DAX without any provider. The Report Designer can render a confirmed blueprint into a schema-validated, draft-only PBIP/PBIR project that remains subject to Power BI Desktop review. Live semantic-model execution, `INFO.VIEW` probes, SemPy execution, and report publication remain incomplete and are reported as unavailable rather than simulated as live. Read the canonical [white paper](docs/WHITEPAPER.md), [execution plan](docs/implementation/ENTERPRISE_CONNECTIVITY_AGENTIC_EXECUTION_PLAN.md), and [trust-plane ADR](docs/architecture/ADR-004-enterprise-query-and-agent-trust-planes.md).

## Run the product

Prerequisites: Node.js 22 or newer and npm 11 or newer. PostgreSQL 17 is needed only for the persistent worker profile; the complete demo uses an in-memory registry.

```bash
npm install
npm run dev:demo
```

Open the hosted [MetricGraph demo](https://cz1993.github.io/MetricGraph/). This GitHub Pages build uses a representative synthetic metadata sample; its interactions stay in the browser session and never access a tenant or perform production writes.

For local full-stack development, open [http://127.0.0.1:4311](http://127.0.0.1:4311). The API runs on port `4310`; OpenAPI UI is at [http://127.0.0.1:4310/documentation](http://127.0.0.1:4310/documentation).

For PostgreSQL-backed jobs:

```bash
docker compose -f deploy/local/docker-compose.yml up -d
# Set DATABASE_URL from an ignored local environment file or secret injection.
npm run db:migrate
METRICGRAPH_DEMO_MODE=false npm run dev
```

Demo mode intentionally uses the in-memory registry. With demo mode disabled and `DATABASE_URL` set, the API and worker share the PostgreSQL registry; the worker leases resumable 100-workspace batches and idempotently persists snapshots, workspace/model/report/measure/dimension inventory, dependency evidence, optional report visual-field usage, classifications, review cases, coverage, and the rebuildable graph projection. Docker was not available in the implementation environment, so the Compose runtime itself remains operator-verification pending. The same SQL migrations, upgrade path, worker writes, and runtime reads are exercised with PGlite in automated integration tests. See [Enterprise validation remediation](docs/implementation/ENTERPRISE_VALIDATION_REMEDIATION.md) for the post-deployment corrections and verification boundary.

## Connect a workspace or your own AI

Open [Connections](http://127.0.0.1:4311/connections) to inspect Microsoft SSO and device login, review a Fabric CLI or Power BI PowerShell export, and verify workspace IDs. In the [MCP simulation](http://127.0.0.1:4311/connections?method=mcp), select MetricGraph and ask which Power BI visuals depend on Net Revenue. Follow up with “Why is Net Revenue different between Finance and Sales?” Approve the additional reads. MetricGraph explains the definitions and simulated Microsoft Fabric IQ queries supply the totals. Open the supporting evidence in Graph Explorer, then inspect or revoke each provider independently. The [walkthrough](docs/DEMO_SCRIPT.md#let-a-simulated-ai-trace-net-revenue) requires no credentials or AI calls.

For live deployments, follow [Enterprise connections](docs/operations/CONNECTIONS.md). The Studio sign-in, scanner identity, metadata grants, MCP client and optional AI drafting provider have separate controls.

## What is implemented

- Stable workspace-name resolution with duplicate disambiguation, access/capability preflight, audited stable-ID scope creation, and asynchronous scan progress.
- Synthetic and real replaceable Fabric providers for workspace directory, Admin Scanner inventory, report/semantic definitions, PBIR visual usage, endorsements, lineage, and capability state.
- Entra client-credential and managed-identity token providers, throttling, pagination, `Retry-After`, LRO polling, secret-safe logging, and explicit coverage gaps.
- Plane-specific identity-policy contracts, a fixed-scope delegated Power BI OBO broker, user/tenant/scope-partitioned in-memory MSAL caches, saved-scope capability probes, and explicit scanner/query/AI/publisher identity diagnostics.
- A server-only AI-provider framework with Microsoft Foundry/Entra and allowlisted OpenAI-compatible profiles, versioned bounded context and instructions, a minimal skill/tool allowlist, prompt-injection checks, structured-output validation, and a provider-free pasted-DAX path.
- A [governed KPI pilot](docs/implementation/KPI_ONTOLOGY_EXECUTION_PLAN.md) that checks a confirmed model, business date, variant, period and reviewed binding before drafting. Report Designer distinguishes customer region from shipment destination. Optional drift evidence can block a field. Imported ontology terms cannot grant approval. PBIR export rechecks the preview against current metadata and requires Power BI Desktop review.
- Work Queue links retain the selected stage, page and case. Draft & Simulate requires semantic-model confirmation, validates model references and forbidden operations, and returns only ephemeral synthetic demo previews with explicit evidence warnings and no production write.
- The complete relational registry schema and repository, temporal KPI contracts/variants, immutable approvals, sandbox trust boundaries, classifications, reconciliation cases, audit history, and database-backed resumable job leases.
- Deterministic classification and reconciliation with human-readable evidence; no opaque model makes governance decisions.
- Bounded graph queries, reachability, blast radius, shortest explanation path, connected components, topological ordering, and cycle detection.
- MetricGraph provides direct navigation to governance, review and discovery. Explore includes Graph Explorer and the measures inventory and matrix. Create groups Draft & Simulate, Report Designer and Sandbox. Manage contains Connections and Settings. Both themes share the same navigation and keyboard controls.
- Keyboard node finding, visible focus, reduced motion and an axe-checked primary shell.

## Reconcile Net Revenue with Wide World Importers

Open the local [Revenue demo](http://127.0.0.1:4311/revenue). Step from 228,265 invoice lines to Finance Net Revenue of **$167,537,735.10**. Sales omits $848,514.50 in simulated rebates. Filter by month and territory, preview the corrected definition and open the conflict in Work Queue.

The demo ships with the aggregate results. See the [pipeline guide](docs/integrations/wide-world-importers.md) to rebuild the warehouse, run the controls and open the five Power BI projects. The data comes from Microsoft’s public sample and a separate synthetic adjustment register.

## Trace a measure and review a Fabric ontology

Open **Data lineage** and choose **Sales.Invoices**, **WWI Finance** and **Net Revenue**. Select a stage to see table mappings, nested measures, DAX, report pages and visual bindings. The matrix pairs measures with dimensions observed together on one visual.

Select **Review ontology** to explore related entities, propose keys and books of record, and compare a Fabric definition with the scan. Save a local draft before leaving. Use Fabric’s **Generate ontology** action to create a linked ontology. See [Lineage and Fabric ontology](docs/integrations/lineage-and-fabric-ontology.md) for scan setup, evidence limits and the handoff.

## Explore the graph

Graph Explorer starts in **2D**. [Open the combined Net Revenue demo](http://127.0.0.1:4311/graph). Select **+** beside a node to reveal the next connections. Select **−** to fold that branch. Records shared by other open paths stay visible.

- Expand **Gross Sales**, **GrossAmount**, **Sales table**, **Gold · Sales**, **Prepare invoices** and **Sales.Invoices**. Select **WWI invoice register** to inspect the proposed book of record.
- **Net revenue KPI** and **Revenue by territory** use Net Revenue directly. Expand **Net Revenue YTD** for **Cumulative revenue**. Expand a visual to see its grouping dimension.
- Expand **Sales** in the ontology band to see its relationships with **Customer**, **Calendar** and **Product**.

Use **Upstream** or **Downstream** to open an entire direction. Choose **Combined**, **Lineage** or **Ontology** to change the evidence shown. Select a card to inspect it, then use **Details** to jump to the inspector. **Find node** centers a visible record. Choose **Business** for the estate view.

Drag or use arrow keys to pan in **2D**. Choose **3D** to orbit by dragging or using arrow keys. Hold Shift to pan in 3D. Switching views keeps your selection, branches and each view’s camera. In both views, scroll at the pointer or pinch to zoom. With the graph focused, use + or − to zoom, F to fit, Enter to focus and Home to reset. On narrow screens, **Fit graph** shows the entire diagram. **Reset view** restores readable labels.

The static demo traverses one bounded synthetic sample in the browser. The coverage panel lists its limits. A missing connection in that sample cannot establish that no relationship exists.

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
| Power BI evidence/report plans  | `packages/powerbi-integrations`                      |
| Graph algorithms                | `packages/graph`                                     |
| Deterministic estate            | `packages/test-fixtures`                             |
| PostgreSQL migrations           | `db/migrations`                                      |

The canonical product and design decisions remain under `docs/product-design`, `docs/ui-ux`, `docs/integrations`, and `docs/architecture`.

The independent offline PoC evidence, confirmed design choices, hardening lessons, feature proposals,
and phased adoption plan are recorded in
[Offline PoC findings and MetricGraph roadmap](docs/research/offline-poc-findings-and-roadmap.md).
The external evidence handoff and Report Designer safety boundary are documented in
[Power BI report-design evidence integration](docs/integrations/powerbi-report-design-evidence-integration.md).

## Configuration

Copy `.env.example` to `.env` and fill values through an approved secret mechanism. Never commit the populated file.

- `METRICGRAPH_FABRIC_PROVIDER=synthetic` is the local default.
- Live Fabric requires the PostgreSQL worker profile, `METRICGRAPH_AUTH_MODE=entra`, `METRICGRAPH_FABRIC_PROVIDER=fabric` and a configured scanner identity.
- `METRICGRAPH_AUTH_MODE=development` grants the explicit local actor every role. Use enterprise mode only with configured Entra issuer/audience values.
- `METRICGRAPH_ENTRA_API_CLIENT_ID` is the audience for incoming MetricGraph API tokens. `METRICGRAPH_QUERY_OBO_CLIENT_ID` and `METRICGRAPH_QUERY_OBO_CLIENT_SECRET` configure the confidential middle tier for downstream delegated Power BI tokens; inject the secret through an approved server-side secret mechanism.
- Optional definition providers remain feature-flagged because current Fabric definition APIs require item read/write permission and can be blocked by sensitivity labels.
- AI generation is off by default. Configure it only on the API server; never put a model key in Studio, GitHub Pages, source control, or browser storage. Manual pasted DAX remains available while AI is disabled.

See [AI Agent provider setup](docs/operations/AI_AGENT_PROVIDER_SETUP.md), [Fabric administrator prerequisites](docs/operations/FABRIC_ADMIN_PREREQUISITES.md), and [workspace onboarding](docs/operations/WORKSPACE_SCOPE_ONBOARDING.md).

## Quality gates

```bash
npm run check
npm run test:e2e
npm run db:verify
npm run verify:secrets
npm audit --audit-level=high
mkdir -p artifacts && npm run sbom
```

The deterministic domain packages enforce at least 80% statement, branch, function, and line coverage. Browser tests cover catalog, onboarding/scan completion, reconciliation, sandbox promotion, the 2D diagram, 3D orbit, pointer cancellation, two-finger zoom, keyboard node finding, axe accessibility, reduced motion, and mobile layout.

The current browser suite writes captures to each test’s output directory under `test-results/`. These earlier examples show the interface before the Studio redesign.

- [GitHub Pages demo build](output/playwright/github-pages-demo.png)
- [Draft & Simulate pasted-DAX preview](output/playwright/ai-agent-dax-preview.png)
- [Report Designer blueprint before the governed KPI pilot](output/playwright/report-designer-blueprint.png)
- [Schema-validated PBIP download before the governed KPI pilot](output/playwright/report-designer-pbir-validation.png)
- [Overview](output/playwright/overview-dark.png)
- [3D force-directed Graph Explorer](output/playwright/graph-3d-force.png)
- [Completed workspace scan](output/playwright/connections-complete.png)
- [Mobile overview](output/playwright/overview-mobile.png)

## Security boundary

The implemented runtime stores metadata and governance evidence, never business fact rows. Its connector is read-only toward production Fabric/Power BI content. DAX is drafted or accepted only for validation and an explicitly synthetic local preview. PBIP/PBIR archives are generated in memory and reference an existing semantic model read-only; they do not modify or publish a report. There is no live DAX execution, report/semantic-model modification, certification, endorsement, deletion, or deployment write-back. Human action is required for model confirmation, Power BI Desktop artifact review, review decisions, approvals, variant precedence, sandbox promotion, and publication.

The identity foundation preserves that baseline by separating metadata scanning, delegated-user DAX, AI inference, ephemeral result values, and optional publication into independent trust planes and identities. The AI adapter is disabled until a server-side provider passes its configuration gates and is never presented as live-validated from configuration alone. Live query, result, artifact, and publication adapters remain disabled until their own implementation and validation gates pass.

Read [SECURITY.md](SECURITY.md) and the [threat model](docs/security/THREAT_MODEL.md) before enterprise deployment.

## Operations and demo

- [Local portal runbook](docs/operations/LOCAL_PORTAL_RUNBOOK.md)
- [End-to-end demo script](docs/DEMO_SCRIPT.md)
- [Scan failure and retry runbook](docs/operations/SCAN_FAILURE_AND_RETRY.md)
- [AI Agent provider setup](docs/operations/AI_AGENT_PROVIDER_SETUP.md)
- [API guide](docs/api/README.md) and generated [OpenAPI document](docs/api/openapi.json)
- [Azure deployment boundary](deploy/azure/README.md)
- [Fabric hosting profile boundary](deploy/fabric/README.md)
