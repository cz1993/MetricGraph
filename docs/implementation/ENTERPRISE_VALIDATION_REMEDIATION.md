# Enterprise validation remediation

The first deployment against a real Fabric estate exposed product gaps that synthetic acceptance data did not reveal. This note records the implemented correction and the remaining deployment evidence boundary.

## Confirmed failures corrected

- The Studio now has a paginated **Measures** screen with the deterministic classification, confidence, explanation state, visual/report usage counts, dependency counts, and explicit separation between KPI candidates and governed KPIs.
- The review API and UI are paginated. There is no UI `slice(0, 12)` and the committed API has no hidden 750-case cap. Page size is bounded to 100 while the response preserves the full `total` and `totalPages`.
- Constant, blank, text-literal, and arithmetic-constant measures are detected as placeholders before reconciliation. They do not generate pairwise duplicate cases. Placeholder acknowledgement is persisted independently from reconciliation decisions.
- Reconciliation candidate generation uses representative cluster pairs instead of comparing every measure with every other measure.
- Admin Scanner tables now persist columns as observed dimensions. DAX references create provenance-bearing dependency observations.
- When the report-definition capability is enabled, PBIR measure and column bindings persist report pages, visuals, measure usage, and dimension usage. The Measures screen exposes a matrix only for measure/dimension bindings observed in the same visual.
- Report-to-model normalization accepts `datasetId`, `semanticModelId`, nested dataset references, and upstream-dataset lineage. Unresolved reports remain visible as coverage gaps.
- The worker rebuilds the registry graph with workspace, semantic model, measure, dimension, and report nodes plus model, dependency, visual-usage, dimension-usage, and reconciliation edges.
- The runtime graph route reads the projected registry graph, resolves either graph IDs or source record IDs, and supports selected-node focus and directional expansion.
- Global search spans governed KPIs, observed measures, and reports.
- Enterprise overview and governance scores are calculated from registry records. Synthetic counts and the fixed `0.94` dependency value are no longer served in database-backed mode.
- Controls without implemented behavior were either wired to a real action or removed. An AST check now finds no rendered `button`/Fluent `Button` without a direct handler in the Studio source.

## Deployment sequence

1. Deploy the API, worker, and Studio from the same commit.
2. Run `npm run db:migrate`. The migration runner skips applied versions and applies `0002_enterprise_evidence` to an existing `0001_initial` registry.
3. Set `METRICGRAPH_REPORT_DEFINITIONS=true` only when the tenant permits the official Fabric Get Report Definition operation. Otherwise MetricGraph records visual usage as unavailable; it does not infer usage from absence.
4. Run a new full scan. Existing scanner snapshots do not contain the newly required dimension and visual-field evidence.
5. Verify `/api/v1/overview`, `/api/v1/measures?page=1&pageSize=25`, `/api/v1/review-cases`, `/api/v1/matrix`, and a graph query focused on a returned measure ID.

## Evidence boundary

The enterprise deployment’s custom live loader and reported 750-case cap were not present on GitHub `main` or any live remote branch when this work began. The committed runtime has been replaced with registry-backed reads and tested with PostgreSQL-compatible integration tests, but the original deployment-specific code cannot be diffed or proven removed until its source, image digest, or deployment commit is supplied.

Report-definition enrichment is capability- and permission-dependent. An empty matrix after this remediation is valid only when the UI also reports that no measure/dimension co-usage was observed or that report-definition coverage was unavailable.
