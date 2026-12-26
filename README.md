[![MetricGraph — KPI lineage and reconciliation for Microsoft Fabric and Power BI](docs/assets/portfolio/metricgraph.svg)](https://cz1993.github.io/MetricGraph/)

**[Open the live demo](https://cz1993.github.io/MetricGraph/)** · [Trace Net Revenue](https://cz1993.github.io/MetricGraph/#/graph) · [Try the MCP conversation](https://cz1993.github.io/MetricGraph/#/connections?method=mcp) · [Run locally](#run-the-product)

MetricGraph helps finance teams, analysts and data stewards answer three questions about a KPI. How is it calculated? Why do two reports disagree? Which Power BI visuals would change if we fixed it?

## Why does Sales report $848,514.50 more than Finance?

Both teams start with the same **70,510 invoices** from Microsoft’s Wide World Importers sample. Both subtract returns and discounts. Only Finance subtracts customer rebates. Open the [revenue comparison](https://cz1993.github.io/MetricGraph/#/revenue) to check the arithmetic or preview the effect of applying the Finance rule to Sales.

| Net Revenue · Jan 2013 to May 2016 |                 USD |
| ---------------------------------- | ------------------: |
| Sales                              |     $168,386,249.60 |
| Less simulated rebates             |        −$848,514.50 |
| Finance                            | **$167,537,735.10** |

[Open the expanded graph](https://cz1993.github.io/MetricGraph/#/graph?up=1&down=1) to follow the calculation from the invoice register to four Power BI visuals. Solid lines show dependencies. Dashed lines connect the measure and visuals to proposed business entities.

<a href="https://cz1993.github.io/MetricGraph/#/graph?up=1&amp;down=1">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/portfolio/lineage-dark.png">
    <img alt="Expanded Graph Explorer showing invoice and adjustment sources, Finance Net Revenue, dependent measures, four Power BI visuals and the draft ontology" src="docs/assets/portfolio/lineage.png" width="100%">
  </picture>
</a>

## Try it in the browser

The [public demo](https://cz1993.github.io/MetricGraph/) runs without sign-in. It combines public sample aggregates with synthetic returns, discounts, rebates and governance records. No credentials, tenant connection or AI service are required.

1. **[Reconcile one month](https://cz1993.github.io/MetricGraph/#/revenue?period=2016-05&territory=Southwest).** In May 2016, Southwest has a $2,478.28 gap. Select **Apply rebates to Sales**. The difference falls to zero in the preview.
2. **[Trace the source](https://cz1993.github.io/MetricGraph/#/graph).** Start with Net Revenue and its immediate connections. Expand **Gross Sales** with **+** or choose **Upstream** to reach the proposed book of record. Use **−** to fold one branch.
3. **[Check the impact](https://cz1993.github.io/MetricGraph/#/graph?down=1).** The KPI card and territory chart reference Net Revenue directly. Cumulative revenue and Monthly results depend on other measures. Select a visual and choose **Inspect report binding** to check its page, measures and dimensions.
4. **[Review the ontology](https://cz1993.github.io/MetricGraph/#/ontology).** Inspect the proposed entity keys, relationships and sources. A steward can save a local draft and review it before generating an ontology in Fabric. Switch between **2D** and [3D](https://cz1993.github.io/MetricGraph/#/graph?view=3d) in Graph Explorer without losing the selected branches.

<details>
<summary>See the revenue comparison and check the sample pipeline</summary>

[![Revenue comparison, calculation breakdown and monthly revenue chart](docs/assets/portfolio/revenue.png)](https://cz1993.github.io/MetricGraph/#/revenue)

The [data pipeline](https://cz1993.github.io/MetricGraph/#/revenue?tab=pipeline) transforms 228,265 invoice lines and runs [28 reconciliation checks](https://cz1993.github.io/MetricGraph/#/revenue?tab=controls). The build generates three semantic models with 71 DAX measures and reads 44 visual definitions back from five Power BI projects. The four Net Revenue dependencies above belong to the Finance report.

The demo uses SQL totals and parsed report bindings. Power BI Desktop refresh, visual rendering and DAX execution still need independent validation. The [pipeline guide](docs/integrations/wide-world-importers.md) covers pinned sources, rebuilds, test data and the [Microsoft sample license](tools/wwi/LICENSE-WWI.txt).

</details>

## Ask one AI client to check both models

In the [Model Context Protocol (MCP) walkthrough](https://cz1993.github.io/MetricGraph/#/connections?method=mcp), select **MetricGraph MCP** and grant demo access. Ask **“Which Power BI visuals depend on Net Revenue?”** Follow up with **“Why is Net Revenue different between Finance and Sales?”**

Choose **Allow comparison** to add Sales metadata and simulated Microsoft Fabric IQ queries. MetricGraph traces the rebate dependency. Fabric IQ supplies a sample total for each model. Open **Compare in Graph Explorer**, then inspect the activity and revoke access to either provider.

[![Simulated conversation showing the rebate difference, separate MetricGraph and Fabric IQ evidence and a log of six reads](docs/assets/portfolio/mcp.png)](https://cz1993.github.io/MetricGraph/#/connections?method=mcp)

The browser uses a local question interpreter and packaged responses. Grants and revocation illustrate consent over public sample files. For a real client, the [MetricGraph MCP server](docs/operations/CONNECTIONS.md#connect-an-mcp-client) exposes eight read-only evidence tools. The client connects to Microsoft independently.

## Run the product

Use Node.js 22 or later and npm 11 or later. The demo includes the aggregate snapshot and uses an in-memory registry.

```bash
npm ci
npm run dev:demo
```

Open [Studio](http://127.0.0.1:4311), [Net Revenue](http://127.0.0.1:4311/revenue) or the [API reference](http://127.0.0.1:4310/documentation). Restart the demo to reset the registry. The [demo script](docs/DEMO_SCRIPT.md) also covers KPI governance, the work queue and Report Designer.

<details>
<summary>Run persistent scan jobs with PostgreSQL 17</summary>

```bash
docker compose -f deploy/local/docker-compose.yml up -d
# Inject DATABASE_URL from your local secret store before migration.
npm run db:migrate
METRICGRAPH_DEMO_MODE=false npm run dev
```

The API and worker share a PostgreSQL registry. The worker leases resumable scan batches. Use the [database runbook](deploy/local/README.md) and [scan recovery guide](docs/operations/SCAN_FAILURE_AND_RETRY.md). Automated migration tests use PGlite.

</details>

<details>
<summary>Run the checks and reproduce the portfolio screenshots</summary>

```bash
npx playwright install chromium
npm run check
npm run db:verify
npm run verify:secrets
npm audit --audit-level=high
mkdir -p artifacts && npm run sbom
npm run test:e2e
npm run demo:build
npm run demo:verify
```

The browser suite starts a separate sample API on port `4320` and a compiled Studio on `4321`. You can leave the local demo running.

The final check serves the GitHub Pages build under `/MetricGraph/` and exercises the tour with Chromium. Run `npm run demo:verify -- --capture` to refresh the [portfolio screenshots](docs/assets/portfolio) from that build. See the [pipeline guide](docs/integrations/wide-world-importers.md#rebuild-the-pipeline) for the separate warehouse and Power BI project tests.

</details>

## Architecture and trust

[Studio](apps/studio) calls the [Fastify API](apps/api). The [worker](apps/worker) writes scan evidence to a [relational registry](db/migrations). The [graph](packages/graph) is a rebuildable view of those records. [Governance rules](packages/domain) keep observed measures separate from approved KPI definitions.

The [Fabric connector](packages/fabric-connector) reads scoped metadata. It requests no business fact rows and publishes no changes. Incomplete scan coverage can hide dependencies. A steward reviews conflicts, approvals and ontology proposals. Report Designer exports draft projects for Power BI Desktop review.

Studio sign-in, the scanner, scoped MCP access and optional AI drafting have separate controls. AI drafting is off by default. Live tenant validation is pending. Keep development authentication on isolated sample installations and inject credentials only on the server.

| Task                   | Guide                                                                                                                                                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connect to Microsoft   | [SSO, device login, Fabric CLI and Power BI PowerShell](docs/operations/CONNECTIONS.md) · [Administrator prerequisites](docs/operations/FABRIC_ADMIN_PREREQUISITES.md) · [Workspace scope](docs/operations/WORKSPACE_SCOPE_ONBOARDING.md)      |
| Review metric evidence | [Lineage and Fabric ontology](docs/integrations/lineage-and-fabric-ontology.md) · [Report design](docs/integrations/powerbi-report-design-evidence-integration.md)                                                                             |
| Evaluate security      | [Security policy](SECURITY.md) · [Threat model](docs/security/THREAT_MODEL.md) · [Identity boundaries](docs/architecture/ADR-004-enterprise-query-and-agent-trust-planes.md) · [AI provider setup](docs/operations/AI_AGENT_PROVIDER_SETUP.md) |
| Develop and operate    | [Local runbook](docs/operations/LOCAL_PORTAL_RUNBOOK.md) · [API](docs/api/README.md) · [OpenAPI](docs/api/openapi.json) · [Azure](deploy/azure/README.md) · [Fabric hosting](deploy/fabric/README.md)                                          |
| Read the design        | [White paper](docs/WHITEPAPER.md) · [Product design](docs/product-design) · [Architecture decisions](docs/architecture) · [Research and roadmap](docs/research/offline-poc-findings-and-roadmap.md)                                            |
