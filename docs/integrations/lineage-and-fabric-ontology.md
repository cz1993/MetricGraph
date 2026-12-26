# Data lineage and Fabric ontology

## Try a trace

Run `npm run dev:demo` and open [Data lineage](http://127.0.0.1:4311/lineage). The demo uses synthetic metadata. The static site loads each model on demand.

1. Select **Sales ledger** under **Source system**. The model selector now lists connected models in that scan scope. Source impact lists possible downstream uses in the selected model.
2. Select **Finance Model** and **Net Revenue**. Choose **Source** to see which connections feed its input tables. Open **Model fields** for the underlying calculations and **Measure** for DAX and formatting.
3. Select **Power BI** to find the report, page, visual and role. Follow the indirect use through **Net Revenue YTD**. Filter the visual bindings by **Executive Scorecard** to see the dimensions used with each measure.
4. Choose **Review ontology**. Open **Sales**, follow a relationship to **Region**, and inspect its properties. Propose a key only after checking its grain and uniqueness with the owner. Add business definitions and record the proposed book of record with a steward or evidence reference.
5. Choose **Save draft** to keep the review locally. **Open JSON** restores the edits against the same scope, workspace, model and metadata version. After a changed scan, review the new evidence before making proposals again.

Tables without observed properties start excluded from the schema. You can still review measures stored on them. Each related metric identifies its home table, whether the calculation reads the selected entity, and whether its fields occur on the same visual.

A technical connection alone cannot establish a book of record. Drafts have no approval authority. Keep downloaded files in approved storage. They can contain server and database labels, field names, formulas and steward notes. Studio reads imported files locally and sends no ontology changes to Fabric.

## Explore the network

Open **Graph Explorer** from a measure trace or ontology review. The **Lineage & ontology** lens uses the same authorized model snapshot as both pages. The standalone lens starts with the first available measure. Choose a different model or center measure with the selectors. In the [expanded Net Revenue demo](http://127.0.0.1:4311/graph?lens=LINEAGE&scopeId=scope-enterprise-demo&modelId=model-finance&measureId=measure-net-revenue&up=1&down=1), the measure stays in the center while you open either branch.

- **Upstream** follows the calculation back through supporting measures, columns, tables and observed source items. A connection without a table mapping cannot establish a path. The synthetic example includes **Revenue register** as a proposed book of record. Select the amber symbol to see the proposal and evidence. Real connections start unassigned.
- **Downstream** shows where the measure reaches a visual through other measures. Direct visual bindings already appear in the initial view. Select a visual to inspect its report, page, type, roles and dimensions. The view omits downstream measures without an observed path to a visual.
- **Ontology** adds entity proposals, model relationships and visual context. Solid arrows follow data flow. Dashed links describe business context or proposed authority. In the example, Sales has observed relationships to Date and Region. Product groups a visual without an observed Sales-to-Product relationship. Inspect the connection details to tell the two cases apart.

Use **Find node** or the inspector’s **Connections** list to explore. **Center this measure** changes the anchor. Back restores the prior branch selection. Graphs display up to 120 records and 480 links. Check **Coverage limits** for truncation, stale snapshots and missing evidence.

Select **Review ontology** to edit proposals. Studio keeps edits in memory across these pages for the matching model and metadata version. Reloading the tab clears edits. Save a draft before reloading. A graph URL contains the selected IDs and visible branches. It does not carry unsaved edits.

## Scan a configured workspace

Use the [administrator prerequisites](../operations/FABRIC_ADMIN_PREREQUISITES.md) and the [PostgreSQL worker profile](../../README.md#run-the-product). In **Connections**, include the approved workspaces for upstream dataflows, models and reports in the same scan scope. Run a new scan after upgrading. Existing snapshots predate the lineage records.

The reader needs an active scope and a matching tenant and actor in `metadata_scope_grants`. Running a scan does not grant read access. See the [scope access requirements](../implementation/KPI_ONTOLOGY_EXECUTION_PLAN.md).

The worker requests schema, expressions, lineage and source details through the [Power BI Admin Scanner](https://learn.microsoft.com/en-us/rest/api/power-bi/admin/workspace-info-get-scan-result). The optional item-definition providers are off by default. Use them only with approved permissions.

| Evidence | How MetricGraph uses it | Limits |
| --- | --- | --- |
| Source systems | Keeps connector IDs and a restricted set of server and database labels. Follows in-scope dataflows, datamarts and upstream models by ID. | External, ambiguous or inaccessible items, cycles and traversal limits leave gaps. A source can be known only at model level. |
| Table mappings | Matches literal `Sql.Database` endpoints and explicit Power BI or Power Platform dataflow selectors in table expressions to observed model inputs. | No row reads or M execution. Dynamic connections, arbitrary transformations and physical column origins can remain unknown. |
| DAX | Follows static field references, nested measures and common table arguments such as `COUNTROWS(Sales)`. | No DAX execution. Dynamic logic, ambiguous names and unsupported syntax can leave dependencies unresolved. |
| Model relationships | With `METRICGRAPH_SEMANTIC_DEFINITIONS=true`, reads endpoints and active state from `definition/relationships.tmdl`. | These links describe the semantic model. Co-use in a visual does not imply a relationship. |
| Visuals | With `METRICGRAPH_REPORT_DEFINITIONS=true`, reads supported PBIR projections and visual filters. Each measure and its dimensions must occur on the same report, page and visual. | Legacy or missing definitions and unresolved bindings limit coverage. Report and page filters are outside the visual pairing and can cause partial coverage. |

Check **coverage gaps** and **Scan inventory** before using an impact result. A missing path does not prove that a field is unused. Re-scan if Studio marks a snapshot stale. A failed refresh preserves the prior publication. The API checks the actor, tenant, scope grant, revision and workspace membership on each read.

- `GET /api/v1/lineage` lists accessible model snapshots and their source selectors. Use `?scopeId=…` to restrict the list.
- `GET /api/v1/lineage/{modelId}?scopeId=…` returns the model, its upstream items, fields, reports, visual roles and coverage. Use the MetricGraph model ID from the list.

## Work with Microsoft Fabric

For a linked ontology, use the [Generate ontology workflow](https://learn.microsoft.com/en-us/fabric/iq/ontology/concepts-generate) on the semantic model in Fabric. Follow the workspace requirements for this preview. Review entity keys, bindings, relationships and metric descriptions with your draft. Verify the result in Fabric.

For an existing ontology, choose **Open JSON** and supply a generation 2 [Fabric ontology definition](https://learn.microsoft.com/en-us/rest/api/fabric/articles/item-management/definitions/ontology-definition) with InlineBase64 parts, including `.platform` and `database.tmdl`. Studio reads the supported TMDL declarations and compares names, backing tables, properties, keys and measure names. It also lists declared relationships and metrics. Check proposed matches in Fabric. The comparison leaves the draft and the original definition unchanged.

For a new unbound schema, **Download schema** prepares a [Create Ontology request](https://learn.microsoft.com/en-us/rest/api/fabric/ontology/items/create-ontology) with selected entities, properties and proposed keys. It does not submit the request. The file omits data bindings, relationships and DAX metrics. Fabric's definition format cannot preserve all projected metric and enrichment information on a round trip. Keep the review draft and use the native generation workflow for linked metrics.

The separation between generated candidates and steward review draws on [NVIDIA auto-ontology](https://github.com/NVIDIA/auto-ontology). MetricGraph builds candidates from scanned metadata without calling an external model.
